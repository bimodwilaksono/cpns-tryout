import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, eq } from "drizzle-orm";
import { createDb, type AppDatabase } from "../app/db";
import {
  asset,
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
} from "../app/db/schema";
import {
  validatePackageData,
  type ImageAssetRef,
  type PackageQuestion,
  type SkdPackage,
  type ValidatePackageOptions,
} from "../app/lib/package-schema";

export interface PublishPackageOptions extends ValidatePackageOptions {
  examYear?: number;
}

export interface PublishPackageResult {
  packageVersionId: string;
  status: "created" | "idempotent_reuse";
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
        stemImages: q.stemImages,
        options: q.options,
        explanation: q.explanation,
        provenance: q.provenance,
        publicationEligibilityStatus: q.publicationEligibility.status,
        dedupNormalizedHash: q.qualityReview.dedupNormalizedHash,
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
    .update(
      stableJson({
        id: q.id,
        questionVersion: q.questionVersion,
        section: q.section,
        topicCode: q.topicCode,
        subtopicLabel: q.subtopicLabel,
        difficulty: q.difficulty,
        mathFormat: q.mathFormat,
        stimulusGroupId: q.stimulusGroupId ?? null,
        stem: q.stem,
        stemImages: q.stemImages,
        options: q.options,
        explanation: q.explanation,
        provenance: q.provenance,
        publicationEligibilityStatus: q.publicationEligibility.status,
        dedupNormalizedHash: q.qualityReview.dedupNormalizedHash,
      })
    )
    .digest("hex");
}

function resolveAssetSha256(
  img: ImageAssetRef,
  assetsBaseDir?: string
): string {
  if (assetsBaseDir) {
    const resolved = path.isAbsolute(img.path)
      ? img.path
      : path.resolve(assetsBaseDir, img.path);
    if (fs.existsSync(resolved)) {
      return crypto.createHash("sha256").update(fs.readFileSync(resolved)).digest("hex");
    }
  }
  return crypto
    .createHash("sha256")
    .update(`${img.assetId}:${img.path}:${img.mimeType}`)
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
                stemImages: q.stemImages,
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
                  images: q.explanation.images,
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

      return {
        packageVersionId: existingPkg.id,
        status: "idempotent_reuse" as const,
      };
    }

    // Helper to upsert an asset and return its UUID
    const assetIdByStorageKey = new Map<string, string>();
    const ensureAsset = async (
      img: ImageAssetRef,
      isCleared: boolean
    ): Promise<string> => {
      const cached = assetIdByStorageKey.get(img.path);
      if (cached) return cached;

      const sha256 = resolveAssetSha256(img, options.assetsBaseDir);
      const rightsStatus = isCleared ? "display_cleared" : "restricted";
      const [row] = await tx
        .insert(asset)
        .values({
          sha256,
          storageKey: img.path,
          mediaType: img.mimeType,
          width: img.width,
          height: img.height,
          altText: img.altText,
          rightsStatus,
          rightsEvidence: `assetId:${img.assetId}`,
        })
        .onConflictDoUpdate({
          target: asset.storageKey,
          set: {
            altText: img.altText,
            width: img.width,
            height: img.height,
          },
        })
        .returning({ id: asset.id });

      assetIdByStorageKey.set(img.path, row.id);
      return row.id;
    };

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

      for (const img of q.stemImages) {
        await ensureAsset(img, isCleared);
      }
      for (const img of q.explanation.images) {
        await ensureAsset(img, isCleared);
      }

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
            stemImagesJson: q.stemImages,
            explanationSummary: q.explanation.summary,
            explanationRationale: q.explanation.rationale,
            optionRationalesJson: q.explanation.optionRationales ?? null,
            explanationReferencesJson: q.explanation.references,
            explanationImagesJson: q.explanation.images,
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
