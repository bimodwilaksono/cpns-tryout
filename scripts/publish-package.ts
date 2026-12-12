import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, eq, sql } from "drizzle-orm";
import { createDb, type AppDatabase } from "../app/db";
import {
  asset,
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
} from "../app/db/schema";
import {
  findInlineAssetContent,
  resolveAssetFileOnDisk,
  validatePackageData,
  type ImageAssetRef,
  type PackageQuestion,
  type SkdPackage,
  type ValidatePackageOptions,
} from "../app/lib/package-schema";
import { getS3Config, putS3Object, type S3Config } from "../app/lib/s3.server";

export interface PublishPackageOptions extends ValidatePackageOptions {
  examYear?: number;
  /**
   * Explicit RustFS/S3 credentials. `undefined` (the default) reads the `S3_*`
   * environment variables via `getS3Config()`; `null` disables S3 entirely,
   * forcing byte storage into `asset.inline_content`.
   */
  s3Config?: S3Config | null;
}

export interface PublishPackageResult {
  packageVersionId: string;
  status: "created" | "idempotent_reuse";
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Removes inline `svgContent` from image refs.
 *
 * Self-contained bundles carry raw SVG markup for transport only. Stripping it
 * before fingerprinting and before writing `question_version.stem_images_json` /
 * `explanation_images_json` keeps published JSONB lean AND guarantees that the
 * same question imported from a bundle produces byte-identical fingerprints and
 * JSONB rows as the same question imported from a disk-based package (so
 * re-imports stay idempotent).
 */
export function stripInlineSvgContent<T extends ImageAssetRef>(
  images: readonly T[]
): T[] {
  return images.map((img) => {
    if (img.svgContent === undefined) return img;
    const clone = { ...img };
    delete (clone as { svgContent?: string }).svgContent;
    return clone;
  });
}

const MIME_EXTENSIONS: Record<ImageAssetRef["mimeType"], string> = {
  "image/svg+xml": ".svg",
  "image/png": ".png",
  "image/webp": ".webp",
};

function resolveS3Key(sha256: string, img: ImageAssetRef): string {
  const ext = path.extname(img.path).toLowerCase() || MIME_EXTENSIONS[img.mimeType];
  return `assets/sha256/${sha256}${ext}`;
}

/**
 * Returns the UTF-8 text form of `bytes` only when it round-trips exactly
 * (`asset.inline_content` must reproduce the identical bytes on the way out).
 */
export function toInlineContent(bytes: Buffer): string | null {
  const text = bytes.toString("utf8");
  return Buffer.from(text, "utf8").equals(bytes) ? text : null;
}

export type AssetPayloadSource =
  | "svgContent"
  | "inlineAssetsByPath"
  | "disk"
  | "metadata";

export interface ResolvedAssetPayload {
  /** Raw bytes, or `null` when nothing resolvable was supplied. */
  bytes: Buffer | null;
  sha256: string;
  source: AssetPayloadSource;
  inlineContent: string | null;
}

/**
 * Resolves the bytes for an image reference in priority order:
 * 1. inline `img.svgContent` (self-contained bundle),
 * 2. `options.inlineAssetsByPath` (multi-file bundle upload),
 * 3. a real file under `options.assetsBaseDir` (disk-based content repo).
 */
export function resolveAssetPayload(
  img: ImageAssetRef,
  options: {
    assetsBaseDir?: string;
    inlineAssetsByPath?: Record<string, string>;
  } = {}
): ResolvedAssetPayload {
  const fromText = (
    raw: string,
    source: AssetPayloadSource
  ): ResolvedAssetPayload => {
    const bytes = Buffer.from(raw, "utf8");
    return {
      bytes,
      source,
      sha256: sha256Hex(bytes),
      inlineContent: toInlineContent(bytes),
    };
  };

  if (typeof img.svgContent === "string" && img.svgContent.length > 0) {
    return fromText(img.svgContent, "svgContent");
  }

  const inline = findInlineAssetContent(options.inlineAssetsByPath, img.path);
  if (inline !== null) {
    return fromText(inline, "inlineAssetsByPath");
  }

  const diskPath = resolveAssetFileOnDisk(options.assetsBaseDir, img.path);
  if (diskPath) {
    const bytes = fs.readFileSync(diskPath);
    return {
      bytes,
      source: "disk",
      sha256: sha256Hex(bytes),
      inlineContent: toInlineContent(bytes),
    };
  }

  // No bytes available (schema-only publish). Preserve the historical
  // deterministic metadata hash and store no binary content.
  return {
    bytes: null,
    source: "metadata",
    sha256: sha256Hex(`${img.assetId}:${img.path}:${img.mimeType}`),
    inlineContent: null,
  };
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`)
    .join(",")}}`;
}

/**
 * Canonical question projection shared by the package/question fingerprints.
 * Inline `svgContent` is stripped here so bundle and disk imports converge.
 */
function canonicalQuestionForFingerprint(
  q: PackageQuestion
): Record<string, unknown> {
  return {
    id: q.id,
    questionVersion: q.questionVersion,
    section: q.section,
    topicCode: q.topicCode,
    subtopicLabel: q.subtopicLabel,
    difficulty: q.difficulty,
    mathFormat: q.mathFormat,
    stimulusGroupId: q.stimulusGroupId ?? null,
    stem: q.stem,
    stemImages: stripInlineSvgContent(q.stemImages),
    options: q.options.map((opt) => ({
      ...opt,
      image: opt.image ? stripInlineSvgContent([opt.image])[0] : null,
    })),
    explanation: {
      ...q.explanation,
      images: stripInlineSvgContent(q.explanation.images),
    },
    provenance: q.provenance,
    publicationEligibilityStatus: q.publicationEligibility.status,
    dedupNormalizedHash: q.qualityReview.dedupNormalizedHash,
  };
}

function computePackageFingerprint(pkg: SkdPackage): string {
  const canonical = {
    package: {
      packageId: pkg.package.packageId,
      version: pkg.package.version,
      title: pkg.package.title,
      description: pkg.package.description,
      regulationCode: pkg.package.regulationRef.code,
      status: pkg.package.status,
    },
    questions: [...pkg.questions]
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((q) => ({
        displayOrder: q.displayOrder,
        ...canonicalQuestionForFingerprint(q),
      })),
  };
  return crypto
    .createHash("sha256")
    .update(stableJson(canonical))
    .digest("hex");
}

function computeQuestionFingerprint(q: PackageQuestion): string {
  return crypto
    .createHash("sha256")
    .update(stableJson(canonicalQuestionForFingerprint(q)))
    .digest("hex");
}

export async function publishPackage(
  db: AppDatabase,
  pkgInput: unknown,
  options: PublishPackageOptions = {}
): Promise<PublishPackageResult> {
  const validation = validatePackageData(pkgInput, options);
  if (!validation.valid || !validation.data) {
    throw new Error(
      `Invalid package payload:\n${validation.errors.map((e) => `- ${e}`).join("\n")}`
    );
  }

  const pkg = validation.data;
  const examYear = options.examYear ?? 2026;

  return db.transaction(async (tx) => {
    const s3Config: S3Config | null =
      options.s3Config === undefined ? getS3Config() : (options.s3Config ?? null);

    const uploadToS3 = async (
      img: ImageAssetRef,
      payload: ResolvedAssetPayload,
      s3Key: string
    ): Promise<boolean> => {
      if (!s3Config || !payload.bytes) return false;
      try {
        await putS3Object({
          key: s3Key,
          body: payload.bytes,
          contentType: img.mimeType,
          config: s3Config,
        });
        return true;
      } catch (err) {
        // RustFS is optional infrastructure: never lose the package because the
        // object store is unreachable — the bytes stay in `asset.inline_content`.
        console.warn(
          `[publish-package] RustFS upload failed for ${s3Key}; keeping asset bytes in Postgres: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
        return false;
      }
    };

    // Upserts an `asset` row (keyed by content hash) and returns its UUID.
    const assetIdByStorageKey = new Map<string, string>();
    const ensureAsset = async (
      img: ImageAssetRef,
      isCleared: boolean
    ): Promise<string> => {
      const cached = assetIdByStorageKey.get(img.path);
      if (cached) return cached;

      const payload = resolveAssetPayload(img, {
        assetsBaseDir: options.assetsBaseDir,
        inlineAssetsByPath: options.inlineAssetsByPath,
      });
      const s3Key = resolveS3Key(payload.sha256, img);
      const rightsStatus = isCleared ? "display_cleared" : "restricted";
      const rightsEvidence = `assetId:${img.assetId}`;

      const [existingBySha] = await tx
        .select()
        .from(asset)
        .where(eq(asset.sha256, payload.sha256))
        .limit(1);

      if (existingBySha) {
        const patch: Partial<typeof asset.$inferInsert> = {
          altText: img.altText,
          width: img.width,
          height: img.height,
        };

        // Backfill inline content for rows published before bundle support.
        if (existingBySha.inlineContent === null && payload.inlineContent !== null) {
          patch.inlineContent = payload.inlineContent;
        }

        // Promote an existing DB-backed row to RustFS once S3 is configured.
        if (existingBySha.storageProvider !== "s3") {
          if (await uploadToS3(img, payload, s3Key)) {
            patch.storageProvider = "s3";
            patch.storageKey = s3Key;
          }
        }

        await tx.update(asset).set(patch).where(eq(asset.id, existingBySha.id));
        assetIdByStorageKey.set(img.path, existingBySha.id);
        return existingBySha.id;
      }

      const storedInS3 = await uploadToS3(img, payload, s3Key);

      const [row] = await tx
        .insert(asset)
        .values({
          sha256: payload.sha256,
          // RustFS objects are content-addressed; DB-backed rows keep the
          // human-readable source path so the legacy disk fallback still works.
          storageKey: storedInS3 ? s3Key : img.path,
          storageProvider: storedInS3 ? "s3" : "db",
          inlineContent: payload.inlineContent,
          mediaType: img.mimeType,
          width: img.width,
          height: img.height,
          altText: img.altText,
          rightsStatus,
          rightsEvidence,
        })
        .onConflictDoUpdate({
          target: asset.storageKey,
          set: {
            // Same path, changed bytes: refresh the hash + bytes, but never
            // overwrite known-good content with an empty (metadata-only) payload.
            sha256: payload.bytes ? payload.sha256 : sql`${asset.sha256}`,
            storageProvider: storedInS3 ? "s3" : asset.storageProvider,
            inlineContent:
              payload.inlineContent !== null
                ? payload.inlineContent
                : sql`${asset.inlineContent}`,
            altText: img.altText,
            width: img.width,
            height: img.height,
          },
        })
        .returning({ id: asset.id });

      assetIdByStorageKey.set(img.path, row.id);
      return row.id;
    };

    const ensureQuestionAssets = async (q: PackageQuestion): Promise<void> => {
      const isCleared =
        q.publicationEligibility.status === "cleared_original" ||
        q.publicationEligibility.status === "cleared_licensed";
      for (const img of q.stemImages) {
        await ensureAsset(img, isCleared);
      }
      for (const img of q.explanation.images) {
        await ensureAsset(img, isCleared);
      }
      for (const opt of q.options) {
        if (opt.image) {
          await ensureAsset(opt.image, isCleared);
        }
      }
    };

    const [existingPkg] = await tx
      .select()
      .from(packageVersion)
      .where(
        and(
          eq(packageVersion.packageKey, pkg.package.packageId),
          eq(packageVersion.semver, pkg.package.version)
        )
      );

    if (existingPkg) {
      // Load existing items + questions + options to verify idempotency vs conflict
      const existingItems = await tx
        .select()
        .from(packageItem)
        .where(eq(packageItem.packageVersionId, existingPkg.id))
        .orderBy(asc(packageItem.position));

      const existingCanonicalQuestions = [];
      for (const item of existingItems) {
        const [qv] = await tx
          .select()
          .from(questionVersion)
          .where(eq(questionVersion.id, item.questionId));
        if (!qv) {
          throw new Error(
            `Corrupt existing package_version ${existingPkg.id}: missing question ${item.questionId}`
          );
        }
        const opts = await tx
          .select()
          .from(questionOption)
          .where(eq(questionOption.questionId, qv.id))
          .orderBy(asc(questionOption.position));

        existingCanonicalQuestions.push({
          id: qv.questionKey,
          questionVersion: qv.revision,
          displayOrder: item.position,
          section: qv.section,
          topicCode: qv.topicCode,
          subtopicLabel: qv.subtopicLabel,
          difficulty: qv.difficulty,
          mathFormat: qv.mathFormat,
          stimulusGroupId: qv.stimulusGroupId,
          stem: qv.stem,
          stemImages: qv.stemImagesJson,
          options: opts.map((o) => ({
            key: o.optionKey,
            text: o.body,
            image: o.imageAssetId
              ? {
                  assetId: o.imageAssetId,
                  altText: o.imageAltText,
                }
              : null,
            points: o.points,
          })),
          explanation: {
            summary: qv.explanationSummary,
            rationale: qv.explanationRationale,
            optionRationales: qv.optionRationalesJson,
            references: qv.explanationReferencesJson,
            images: qv.explanationImagesJson,
          },
          provenance: qv.provenanceJson,
          publicationEligibilityStatus: qv.publicationEligibilityStatus,
          dedupNormalizedHash: qv.dedupNormalizedHash,
        });
      }

      const existingFingerprint = crypto
        .createHash("sha256")
        .update(
          stableJson({
            package: {
              packageId: existingPkg.packageKey,
              version: existingPkg.semver,
              title: existingPkg.title,
              description: existingPkg.description,
              regulationCode: existingPkg.regulationCode,
              status: existingPkg.status,
            },
            questions: existingCanonicalQuestions,
          })
        )
        .digest("hex");

      // Compare using option-image normalized form when no option images exist
      const incomingNormalized = crypto
        .createHash("sha256")
        .update(
          stableJson({
            package: {
              packageId: pkg.package.packageId,
              version: pkg.package.version,
              title: pkg.package.title,
              description: pkg.package.description,
              regulationCode: pkg.package.regulationRef.code,
              status: pkg.package.status,
            },
            questions: [...pkg.questions]
              .sort((a, b) => a.displayOrder - b.displayOrder)
              .map((q) => ({
                id: q.id,
                questionVersion: q.questionVersion,
                displayOrder: q.displayOrder,
                section: q.section,
                topicCode: q.topicCode,
                subtopicLabel: q.subtopicLabel,
                difficulty: q.difficulty,
                mathFormat: q.mathFormat,
                stimulusGroupId: q.stimulusGroupId ?? null,
                stem: q.stem,
                stemImages: stripInlineSvgContent(q.stemImages),
                options: q.options.map((o) => ({
                  key: o.key,
                  text: o.text,
                  image: o.image
                    ? {
                        assetId: o.image.assetId,
                        altText: o.image.altText,
                      }
                    : null,
                  points: o.points,
                })),
                explanation: {
                  summary: q.explanation.summary,
                  rationale: q.explanation.rationale,
                  optionRationales: q.explanation.optionRationales ?? null,
                  references: q.explanation.references,
                  images: stripInlineSvgContent(q.explanation.images),
                },
                provenance: q.provenance,
                publicationEligibilityStatus: q.publicationEligibility.status,
                dedupNormalizedHash: q.qualityReview.dedupNormalizedHash,
              })),
          })
        )
        .digest("hex");

      if (existingFingerprint !== incomingNormalized) {
        throw new Error(
          `Conflict: package_version (${pkg.package.packageId}, ${pkg.package.version}) already exists with different content (incoming hash ${computePackageFingerprint(pkg).slice(0, 12)})`
        );
      }

      // Idempotent path still refreshes assets: this is what lets
      // `npx tsx scripts/bootstrap-db.ts` backfill `inline_content` for
      // already-published packages (e.g. Paket 1–5) and upload them to RustFS
      // the moment S3 credentials appear, without republishing any version.
      for (const q of pkg.questions) {
        await ensureQuestionAssets(q);
      }

      return {
        packageVersionId: existingPkg.id,
        status: "idempotent_reuse" as const,
      };
    }

    const [insertedPkg] = await tx
      .insert(packageVersion)
      .values({
        packageKey: pkg.package.packageId,
        semver: pkg.package.version,
        title: pkg.package.title,
        description: pkg.package.description,
        examYear,
        regulationCode: pkg.package.regulationRef.code,
        status: pkg.package.status,
        publishedAt: pkg.package.status === "published" ? new Date() : null,
      })
      .returning({ id: packageVersion.id });

    for (const q of pkg.questions) {
      const isCleared =
        q.publicationEligibility.status === "cleared_original" ||
        q.publicationEligibility.status === "cleared_licensed";

      await ensureQuestionAssets(q);

      const [existingQ] = await tx
        .select()
        .from(questionVersion)
        .where(
          and(
            eq(questionVersion.questionKey, q.id),
            eq(questionVersion.revision, q.questionVersion)
          )
        );

      let questionId: string;
      if (existingQ) {
        const existingOpts = await tx
          .select()
          .from(questionOption)
          .where(eq(questionOption.questionId, existingQ.id))
          .orderBy(asc(questionOption.position));

        const existingQHash = crypto
          .createHash("sha256")
          .update(
            stableJson({
              id: existingQ.questionKey,
              questionVersion: existingQ.revision,
              section: existingQ.section,
              topicCode: existingQ.topicCode,
              subtopicLabel: existingQ.subtopicLabel,
              difficulty: existingQ.difficulty,
              mathFormat: existingQ.mathFormat,
              stimulusGroupId: existingQ.stimulusGroupId,
              stem: existingQ.stem,
              stemImages: existingQ.stemImagesJson,
              options: existingOpts.map((o) => ({
                key: o.optionKey,
                text: o.body,
                image: o.imageAssetId ? { assetId: o.imageAssetId } : null,
                points: o.points,
              })),
              explanation: {
                summary: existingQ.explanationSummary,
                rationale: existingQ.explanationRationale,
                optionRationales: existingQ.optionRationalesJson,
                references: existingQ.explanationReferencesJson,
                images: existingQ.explanationImagesJson,
              },
              provenance: existingQ.provenanceJson,
              publicationEligibilityStatus: existingQ.publicationEligibilityStatus,
              dedupNormalizedHash: existingQ.dedupNormalizedHash,
            })
          )
          .digest("hex");

        if (existingQHash !== computeQuestionFingerprint(q)) {
          throw new Error(
            `Conflict: question_version (${q.id}, rev ${q.questionVersion}) already exists with different content`
          );
        }
        questionId = existingQ.id;
      } else {
        const [insertedQ] = await tx
          .insert(questionVersion)
          .values({
            questionKey: q.id,
            revision: q.questionVersion,
            section: q.section,
            topicCode: q.topicCode,
            subtopicLabel: q.subtopicLabel,
            difficulty: q.difficulty,
            mathFormat: q.mathFormat,
            stimulusGroupId: q.stimulusGroupId ?? null,
            stem: q.stem,
            // Inline SVG source is never persisted: bytes live in `asset`
            // (RustFS or `inline_content`), keeping JSONB lean and imports
            // idempotent across bundle/disk sources.
            stemImagesJson: stripInlineSvgContent(q.stemImages),
            explanationSummary: q.explanation.summary,
            explanationRationale: q.explanation.rationale,
            optionRationalesJson: q.explanation.optionRationales ?? null,
            explanationReferencesJson: q.explanation.references,
            explanationImagesJson: stripInlineSvgContent(q.explanation.images),
            provenanceJson: q.provenance,
            publicationEligibilityStatus: q.publicationEligibility.status,
            dedupNormalizedHash: q.qualityReview.dedupNormalizedHash,
          })
          .returning({ id: questionVersion.id });

        questionId = insertedQ.id;

        for (let idx = 0; idx < q.options.length; idx++) {
          const opt = q.options[idx];
          let imageAssetId: string | null = null;
          if (opt.image) {
            imageAssetId = await ensureAsset(opt.image, isCleared);
          }
          await tx.insert(questionOption).values({
            questionId,
            position: idx + 1,
            optionKey: opt.key,
            body: opt.text,
            imageAssetId,
            imageAltText: opt.image?.altText ?? null,
            points: opt.points,
          });
        }
      }

      await tx.insert(packageItem).values({
        packageVersionId: insertedPkg.id,
        position: q.displayOrder,
        questionId,
      });
    }

    return {
      packageVersionId: insertedPkg.id,
      status: "created" as const,
    };
  });
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = process.argv.slice(2);
  let filePath: string | null = null;
  let allowSyntheticQuotas = false;
  let assetsBaseDir: string | undefined = process.cwd();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--synthetic") {
      allowSyntheticQuotas = true;
    } else if (arg === "--no-asset-check") {
      assetsBaseDir = undefined;
    } else if (arg === "--assets-dir" && args[i + 1]) {
      assetsBaseDir = path.resolve(args[++i]);
    } else if (!arg.startsWith("--") && !filePath) {
      filePath = arg;
    }
  }

  if (!filePath) {
    console.error(
      "Usage: tsx scripts/publish-package.ts <package.json> [--synthetic] [--assets-dir <dir>] [--no-asset-check]"
    );
    process.exit(1);
  }

  const resolvedPath = path.resolve(filePath);
  const raw = JSON.parse(fs.readFileSync(resolvedPath, "utf-8"));
  const { db, pool } = createDb();

  publishPackage(db, raw, { allowSyntheticQuotas, assetsBaseDir })
    .then((res) => {
      console.log(
        `Publish result: ${res.status} (packageVersionId=${res.packageVersionId})`
      );
    })
    .catch((err) => {
      console.error("Failed to publish package:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
