import fs from "node:fs";
import path from "node:path";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "~/db";
import {
  asset,
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
  ruleProfile,
  ruleSection,
} from "~/db/schema";
import {
  validatePackageData,
  type ImageAssetRef,
  type PackageQuestion,
  type SkdPackage,
} from "~/lib/package-schema";
import {
  getS3Config,
  getS3Object,
  isS3Configured,
  putS3Object,
} from "~/lib/s3.server";
import { createLogger } from "~/lib/logger.server";
import { ServiceError } from "~/services/errors.server";
import { publishPackage } from "../../scripts/publish-package";

const log = createLogger("admin.packages");

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_EXAM_YEAR = 2026;
const SCHEMA_VERSION = "1.0.0";
const SCHEMA_URI = "https://tryoutcpns.local/schemas/skd-package.v1.json";

/** SKD defaults, used only when no `rule_profile` row matches the package. */
const FALLBACK_STANDARD_MINUTES = 100;
const FALLBACK_VISUAL_IMPAIRMENT_MINUTES = 130;
const FALLBACK_KEYED_CORRECT_POINTS = 5;
const FALLBACK_TKP_MIN_POINTS = 1;
const FALLBACK_TKP_MAX_POINTS = 5;

export interface AdminPackageVersionRow {
  id: string;
  packageKey: string;
  semver: string;
  title: string;
  description: string;
  examYear: number;
  regulationCode: string;
  status: "draft" | "published" | "withdrawn";
  publishedAt: string | null;
  createdAt: string;
  totalItems: number;
  sectionCounts: { TWK: number; TIU: number; TKP: number };
}

interface SectionCounts {
  TWK: number;
  TIU: number;
  TKP: number;
}

function emptySectionCounts(): SectionCounts {
  return { TWK: 0, TIU: 0, TKP: 0 };
}

function requirePackageVersionId(packageVersionId: string): string {
  const trimmed = packageVersionId.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new ServiceError(
      404,
      "PACKAGE_NOT_FOUND",
      "Versi paket tidak ditemukan."
    );
  }
  return trimmed;
}

async function loadSectionCounts(
  db: AppDatabase,
  packageVersionIds: string[]
): Promise<Map<string, SectionCounts>> {
  const countsByVersion = new Map<string, SectionCounts>();
  for (const id of packageVersionIds) {
    countsByVersion.set(id, emptySectionCounts());
  }
  if (packageVersionIds.length === 0) return countsByVersion;

  const rows = await db
    .select({
      packageVersionId: packageItem.packageVersionId,
      section: questionVersion.section,
      total: count(),
    })
    .from(packageItem)
    .innerJoin(questionVersion, eq(packageItem.questionId, questionVersion.id))
    .where(inArray(packageItem.packageVersionId, packageVersionIds))
    .groupBy(packageItem.packageVersionId, questionVersion.section);

  for (const row of rows) {
    const bucket = countsByVersion.get(row.packageVersionId);
    if (!bucket) continue;
    if (row.section === "TWK" || row.section === "TIU" || row.section === "TKP") {
      bucket[row.section] = Number(row.total);
    }
  }

  return countsByVersion;
}

function toAdminRow(
  version: typeof packageVersion.$inferSelect,
  sectionCounts: SectionCounts
): AdminPackageVersionRow {
  return {
    id: version.id,
    packageKey: version.packageKey,
    semver: version.semver,
    title: version.title,
    description: version.description,
    examYear: version.examYear,
    regulationCode: version.regulationCode,
    status: version.status as AdminPackageVersionRow["status"],
    publishedAt: version.publishedAt ? version.publishedAt.toISOString() : null,
    createdAt: version.createdAt.toISOString(),
    totalItems: sectionCounts.TWK + sectionCounts.TIU + sectionCounts.TKP,
    sectionCounts,
  };
}

export async function listAllPackageVersions(
  db: AppDatabase
): Promise<AdminPackageVersionRow[]> {
  const versions = await db
    .select()
    .from(packageVersion)
    .orderBy(
      desc(packageVersion.createdAt),
      asc(packageVersion.packageKey),
      asc(packageVersion.semver)
    );

  const countsByVersion = await loadSectionCounts(
    db,
    versions.map((version) => version.id)
  );

  const sortedVersions = [...versions].sort((a, b) => {
    const byKey = a.packageKey.localeCompare(b.packageKey, "en", {
      numeric: true,
      sensitivity: "base",
    });
    if (byKey !== 0) return byKey;
    // Show newer semver first within the same packageKey
    const bySemver = b.semver.localeCompare(a.semver, "en", {
      numeric: true,
      sensitivity: "base",
    });
    if (bySemver !== 0) return bySemver;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  return sortedVersions.map((version) =>
    toAdminRow(version, countsByVersion.get(version.id) ?? emptySectionCounts())
  );
}

export async function setPackageVersionStatus(
  db: AppDatabase,
  input: { packageVersionId: string; status: "published" | "withdrawn" }
): Promise<AdminPackageVersionRow> {
  const packageVersionId = requirePackageVersionId(input.packageVersionId);

  const [existing] = await db
    .select()
    .from(packageVersion)
    .where(eq(packageVersion.id, packageVersionId))
    .limit(1);

  if (!existing) {
    throw new ServiceError(
      404,
      "PACKAGE_NOT_FOUND",
      "Versi paket tidak ditemukan."
    );
  }

  const publishedAt =
    input.status === "published" ? (existing.publishedAt ?? new Date()) : existing.publishedAt;

  const [updated] = await db
    .update(packageVersion)
    .set({
      status: input.status,
      publishedAt,
      withdrawnAt: input.status === "withdrawn" ? new Date() : null,
    })
    .where(eq(packageVersion.id, packageVersionId))
    .returning();

  log.info("package.status_updated", {
    packageVersionId: updated.id,
    packageKey: updated.packageKey,
    semver: updated.semver,
    status: updated.status,
  });

  const countsByVersion = await loadSectionCounts(db, [updated.id]);

  return toAdminRow(updated, countsByVersion.get(updated.id) ?? emptySectionCounts());
}

function parseExamYear(effectiveDate: string | undefined): number {
  const year = Number((effectiveDate ?? "").slice(0, 4));
  return Number.isInteger(year) && year > 1900 ? year : DEFAULT_EXAM_YEAR;
}

function formatRegulationTitle(code: string): string {
  const match = /^([A-Za-z]+)-(\d+)-(\d{4})$/.exec(code);
  if (!match) return code;
  const [, prefix, number, year] = match;
  return `${prefix.charAt(0).toUpperCase()}${prefix.slice(1).toLowerCase()} Nomor ${number} Tahun ${year}`;
}

function licenseBasisFor(
  status: string
): PackageQuestion["publicationEligibility"]["licenseBasis"] {
  switch (status) {
    case "cleared_original":
      return "original_work";
    case "cleared_licensed":
      return "written_license";
    case "blocked_copyright":
      return "third_party_restricted";
    default:
      return "unknown";
  }
}

type AssetRow = typeof asset.$inferSelect;
const ALLOWED_MEDIA_TYPES: ReadonlySet<string> = new Set([
  "image/svg+xml",
  "image/png",
  "image/webp",
]);

/**
 * Finds the `asset` row backing a question image reference: symbolic
 * `assetId` evidence first, then the exact storage key, then a file-stem match.
 */
async function findAssetRow(
  db: AppDatabase,
  img: { assetId: string; path?: string | null },
  cache: Map<string, AssetRow | null>
): Promise<AssetRow | null> {
  const cached = cache.get(img.assetId);
  if (cached !== undefined) return cached;

  let row: AssetRow | undefined = (
    await db
      .select()
      .from(asset)
      .where(eq(asset.rightsEvidence, `assetId:${img.assetId}`))
      .limit(1)
  )[0];

  if (!row && img.path) {
    row = (
      await db.select().from(asset).where(eq(asset.storageKey, img.path)).limit(1)
    )[0];
  }

  if (!row && img.path) {
    // Last resort: match the file stem of the reference against storage keys.
    const stem = path
      .basename(img.path)
      .replace(/\.[^.]+$/, "")
      .toLowerCase();
    const candidates = await db.select().from(asset);
    row = candidates.find(
      (candidate) =>
        path
          .basename(candidate.storageKey)
          .replace(/\.[^.]+$/, "")
          .toLowerCase() === stem
    );
  }

  cache.set(img.assetId, row ?? null);
  return row ?? null;
}

/**
 * Resolves the UTF-8 text of an asset row.
 * Waterfall: RustFS object -> `asset.inline_content` -> legacy disk file.
 */
async function loadAssetTextFromRow(
  row: AssetRow,
  cache: Map<string, string | null>
): Promise<string | null> {
  const cached = cache.get(row.id);
  if (cached !== undefined) return cached;

  const remember = (text: string | null): string | null => {
    cache.set(row.id, text);
    return text;
  };

  const config = getS3Config();
  if (row.storageProvider === "s3" && config) {
    try {
      const object = await getS3Object({ key: row.storageKey, config });
      if (object && object.bytes.length > 0) {
        const bytes = Buffer.from(object.bytes);
        const text = bytes.toString("utf8");
        if (Buffer.from(text, "utf8").equals(bytes)) {
          return remember(text);
        }
      }
    } catch (err) {
      log.error("package.admin.asset_fetch_failed", {
        storageKey: row.storageKey,
        error: err,
      });
    }
  }

  if (row.inlineContent !== null && row.inlineContent.length > 0) {
    return remember(row.inlineContent);
  }

  const diskPath = path.isAbsolute(row.storageKey)
    ? row.storageKey
    : path.resolve(process.cwd(), row.storageKey);
  try {
    if (fs.statSync(diskPath).isFile()) {
      const bytes = fs.readFileSync(diskPath);
      const text = bytes.toString("utf8");
      return remember(Buffer.from(text, "utf8").equals(bytes) ? text : null);
    }
  } catch {
    // Missing on disk — nothing else to try.
  }

  return remember(null);
}

/**
 * Rebuilds an image reference for an option, whose metadata only lives on the
 * `asset` row (`question_option` stores the id and alt text).
 */
function imageRefFromAssetRow(row: AssetRow, altText: string | null): ImageAssetRef | null {
  if (!ALLOWED_MEDIA_TYPES.has(row.mediaType)) return null;
  return {
    assetId: row.id,
    path: row.storageKey,
    mimeType: row.mediaType as ImageAssetRef["mimeType"],
    width: row.width ?? 1,
    height: row.height ?? 1,
    altText: altText ?? row.altText,
  };
}

/**
 * Reconstructs a self-contained package bundle: every image ref gets inline
 * `svgContent` when its bytes can be resolved, so the exported JSON can be
 * imported into any environment without the repository `content/` tree.
 */
export async function exportPackageBundle(
  db: AppDatabase,
  packageVersionId: string
): Promise<SkdPackage> {
  const id = requirePackageVersionId(packageVersionId);

  const [version] = await db
    .select()
    .from(packageVersion)
    .where(eq(packageVersion.id, id))
    .limit(1);

  if (!version) {
    throw new ServiceError(
      404,
      "PACKAGE_NOT_FOUND",
      "Versi paket tidak ditemukan."
    );
  }

  const items = await db
    .select({
      position: packageItem.position,
      question: questionVersion,
    })
    .from(packageItem)
    .innerJoin(questionVersion, eq(packageItem.questionId, questionVersion.id))
    .where(eq(packageItem.packageVersionId, id))
    .orderBy(asc(packageItem.position));

  const assetRowCache = new Map<string, AssetRow | null>();
  const assetTextCache = new Map<string, string | null>();

  /** Embeds inline `svgContent` whenever the bytes can still be resolved. */
  const embedAsset = async (img: ImageAssetRef): Promise<ImageAssetRef> => {
    if (img.mimeType !== "image/svg+xml") return img;
    const row = await findAssetRow(db, img, assetRowCache);
    if (!row) return img;
    const text = await loadAssetTextFromRow(row, assetTextCache);
    return text ? { ...img, svgContent: text } : img;
  };

  const questions: PackageQuestion[] = [];
  const actualCounts = emptySectionCounts();

  for (const item of items) {
    const qv = item.question;
    const optionRows = await db
      .select()
      .from(questionOption)
      .where(eq(questionOption.questionId, qv.id))
      .orderBy(asc(questionOption.position), asc(questionOption.optionKey));

    const options: PackageQuestion["options"] = [];
    for (const opt of optionRows) {
      let image: ImageAssetRef | null = null;
      if (opt.imageAssetId) {
        const row = await findAssetRow(
          db,
          { assetId: opt.imageAssetId },
          assetRowCache
        );
        if (row) {
          const ref = imageRefFromAssetRow(row, opt.imageAltText);
          image = ref ? await embedAsset(ref) : null;
        }
      }

      options.push({
        key: opt.optionKey as PackageQuestion["options"][number]["key"],
        text: opt.body,
        image,
        points: opt.points,
      });
    }

    const stemImages = await Promise.all(
      ((qv.stemImagesJson ?? []) as ImageAssetRef[]).map((img) =>
        embedAsset(img)
      )
    );
    const explanationImages = await Promise.all(
      ((qv.explanationImagesJson ?? []) as ImageAssetRef[]).map((img) =>
        embedAsset(img)
      )
    );

    const publicationEligibilityStatus =
      qv.publicationEligibilityStatus as PackageQuestion["publicationEligibility"]["status"];

    questions.push({
      id: qv.questionKey,
      questionVersion: qv.revision,
      displayOrder: item.position,
      section: qv.section as PackageQuestion["section"],
      topicCode: qv.topicCode as PackageQuestion["topicCode"],
      subtopicLabel: qv.subtopicLabel,
      difficulty: qv.difficulty as PackageQuestion["difficulty"],
      mathFormat: qv.mathFormat as PackageQuestion["mathFormat"],
      stimulusGroupId: qv.stimulusGroupId,
      stem: qv.stem,
      stemImages,
      options,
      explanation: {
        summary: qv.explanationSummary,
        rationale: qv.explanationRationale,
        optionRationales:
          (qv.optionRationalesJson as Record<string, string> | null) ?? null,
        references: (qv.explanationReferencesJson ?? []) as string[],
        images: explanationImages,
      },
      provenance:
        qv.provenanceJson as unknown as PackageQuestion["provenance"],
      publicationEligibility: {
        status: publicationEligibilityStatus,
        licenseBasis: licenseBasisFor(qv.publicationEligibilityStatus),
        attributionRequired: false,
        attributionText: null,
        reviewedBy: null,
        reviewedAt: null,
        // Not stored on `question_version`; reconstructed on export.
        notes: "",
      },
      qualityReview: {
        // `question_version` does not store the review record: published
        // packages re-export as approved, anything else as in-review.
        status: version.status === "published" ? "approved" : "in_review",
        kisiKisi2026Aligned: version.status === "published",
        factCheckedBy: null,
        factCheckedAt: null,
        dedupNormalizedHash: qv.dedupNormalizedHash,
        defects: [],
      },
    });

    if (qv.section === "TWK" || qv.section === "TIU" || qv.section === "TKP") {
      actualCounts[qv.section] += 1;
    }
  }

  const examYear = version.examYear;

  const profiles = await db
    .select()
    .from(ruleProfile)
    .where(
      and(
        eq(ruleProfile.examYear, examYear),
        eq(ruleProfile.authorityCode, version.regulationCode)
      )
    )
    .orderBy(desc(ruleProfile.revision));

  // Any profile carries the same section scoring rules; prefer `umum` for the
  // headline scoring block, and expose every profile as a threshold option.
  const scoringProfile =
    profiles.find((profile) => profile.code === "umum") ?? profiles[0] ?? null;

  const sections = scoringProfile
    ? await db
        .select()
        .from(ruleSection)
        .where(eq(ruleSection.profileId, scoringProfile.id))
    : [];

  const thresholdsByProfileId = new Map<
    string,
    { TWK: number | null; TIU: number | null; TKP: number | null }
  >();
  if (profiles.length > 0) {
    const allSections = await db
      .select()
      .from(ruleSection)
      .where(
        inArray(
          ruleSection.profileId,
          profiles.map((profile) => profile.id)
        )
      );
    for (const profile of profiles) {
      const mine = allSections.filter(
        (section) => section.profileId === profile.id
      );
      thresholdsByProfileId.set(profile.id, {
        TWK: mine.find((s) => s.section === "TWK")?.sectionMin ?? null,
        TIU: mine.find((s) => s.section === "TIU")?.sectionMin ?? null,
        TKP: mine.find((s) => s.section === "TKP")?.sectionMin ?? null,
      });
    }
  }

  const sectionOf = (code: "TWK" | "TIU" | "TKP") =>
    sections.find((section) => section.section === code);

  const twkSection = sectionOf("TWK");
  const tiuSection = sectionOf("TIU");
  const tkpSection = sectionOf("TKP");

  const twkCorrect = twkSection?.correctPoints ?? FALLBACK_KEYED_CORRECT_POINTS;
  const tiuCorrect = tiuSection?.correctPoints ?? FALLBACK_KEYED_CORRECT_POINTS;
  const tkpMinPoints =
    tkpSection?.allowedTkpPoints && tkpSection.allowedTkpPoints.length > 0
      ? Math.min(...tkpSection.allowedTkpPoints)
      : FALLBACK_TKP_MIN_POINTS;
  const tkpMaxPoints =
    tkpSection?.allowedTkpPoints && tkpSection.allowedTkpPoints.length > 0
      ? Math.max(...tkpSection.allowedTkpPoints)
      : FALLBACK_TKP_MAX_POINTS;

  const scoringRules = {
    TWK: {
      correct: twkCorrect,
      wrong: twkSection?.wrongPoints ?? 0,
      unanswered: twkSection?.blankPoints ?? 0,
      maxScore: (twkSection?.itemCount ?? actualCounts.TWK) * twkCorrect,
    },
    TIU: {
      correct: tiuCorrect,
      wrong: tiuSection?.wrongPoints ?? 0,
      unanswered: tiuSection?.blankPoints ?? 0,
      maxScore: (tiuSection?.itemCount ?? actualCounts.TIU) * tiuCorrect,
    },
    TKP: {
      minOptionPoints: tkpMinPoints,
      maxOptionPoints: tkpMaxPoints,
      unanswered: tkpSection?.blankPoints ?? 0,
      maxScore: (tkpSection?.itemCount ?? actualCounts.TKP) * tkpMaxPoints,
    },
    maxTotal: 0,
  };
  scoringRules.maxTotal =
    scoringRules.TWK.maxScore +
    scoringRules.TIU.maxScore +
    scoringRules.TKP.maxScore;

  const thresholdProfiles =
    profiles.length > 0
      ? profiles
          .map((profile) => {
            const mins = thresholdsByProfileId.get(profile.id) ?? {
              TWK: null,
              TIU: null,
              TKP: null,
            };
            return {
              id: profile.code,
              label: profile.label,
              mode: profile.evaluationMode as "static" | "dynamic_not_evaluable",
              minTwk: mins.TWK,
              minTiu: mins.TIU,
              minTkp: mins.TKP,
              minTotal: profile.totalMin,
              ...(profile.note ? { note: profile.note } : {}),
            };
          })
          .sort((a, b) => a.id.localeCompare(b.id))
      : [
          {
            id: "umum",
            label: "Ambang Batas Belum Terkonfigurasi",
            mode: "dynamic_not_evaluable" as const,
            minTwk: null,
            minTiu: null,
            minTkp: null,
            minTotal: null,
            note: `Profil aturan untuk ${version.regulationCode} (${examYear}) belum tersedia di basis data.`,
          },
        ];

  const standardSeconds =
    scoringProfile?.standardDurationSeconds ?? FALLBACK_STANDARD_MINUTES * 60;
  const extendedSeconds =
    scoringProfile?.extendedDurationSeconds ??
    FALLBACK_VISUAL_IMPAIRMENT_MINUTES * 60;

  const bundle: SkdPackage = {
    $schema: SCHEMA_URI,
    schemaVersion: SCHEMA_VERSION,
    package: {
      packageId: version.packageKey,
      version: version.semver,
      title: version.title,
      description: version.description,
      language: "id",
      status: version.status as "draft" | "published" | "withdrawn",
      regulationRef: {
        code: version.regulationCode,
        title: formatRegulationTitle(version.regulationCode),
        // `package_version` does not store the regulation effective date; the
        // exam year is the only reliable anchor available for a re-import.
        effectiveDate: `${examYear}-01-01`,
        sourceUrl:
          scoringProfile?.authorityUrl ??
          "https://data-jdih.menpan.go.id/",
      },
      timing: {
        standardMinutes: Math.round(standardSeconds / 60),
        visualImpairmentMinutes: Math.round(extendedSeconds / 60),
      },
      // Quotas mirror the actual package contents so the export always
      // round-trips (synthetic/dev packages included).
      sectionQuotas: { ...actualCounts },
      scoringRules,
      thresholdProfiles,
    },
    questions,
  };

  const totalItems = actualCounts.TWK + actualCounts.TIU + actualCounts.TKP;
  const allowSyntheticQuotas = totalItems !== 110;
  const validation = validatePackageData(bundle, { allowSyntheticQuotas });

  if (validation.valid && validation.data) {
    log.info("package.exported", {
      packageVersionId,
      packageKey: bundle.package.packageId,
      version: bundle.package.version,
      questionCount: bundle.questions.length,
    });
    return validation.data;
  }

  // `question_version` cannot prove a question was approved/cleared, so a
  // version that was flipped to `published` through the ledger toggle may fail
  // the publish gate. Re-tag that content as a draft instead of failing hard, so
  // the export stays a valid, re-importable bundle.
  const draftBundle: SkdPackage = {
    ...bundle,
    package: { ...bundle.package, status: "draft" },
  };
  const draftValidation = validatePackageData(draftBundle, {
    allowSyntheticQuotas,
  });

  if (draftValidation.valid && draftValidation.data) {
    log.warn("package.export_draft_fallback", {
      packageVersionId: version.id,
      packageKey: version.packageKey,
      semver: version.semver,
      status: version.status,
    });
    return draftValidation.data;
  }

  throw new ServiceError(
    500,
    "PACKAGE_EXPORT_FAILED",
    `Bundle paket tidak dapat direkonstruksi: ${validation.errors[0] ?? "tidak valid"}`,
    { errors: validation.errors }
  );
}

/**
 * Non-fatal cross-check: bundles are self-contained (they carry their own
 * threshold profiles), so an unknown profile id only warrants a warning.
 */
async function warnOnUnknownRuleProfiles(
  db: AppDatabase,
  bundle: SkdPackage
): Promise<void> {
  const examYear = parseExamYear(bundle.package.regulationRef.effectiveDate);
  const known = await db
    .select({ code: ruleProfile.code })
    .from(ruleProfile)
    .where(eq(ruleProfile.examYear, examYear));
  const knownCodes = new Set(known.map((row) => row.code));

  if (knownCodes.size === 0) {
    log.warn("package.admin.no_rule_profiles", {
      examYear,
      packageKey: bundle.package.packageId,
    });
    return;
  }

  for (const profile of bundle.package.thresholdProfiles) {
    if (!knownCodes.has(profile.id)) {
      log.warn("package.admin.unknown_threshold_profile", {
        packageKey: bundle.package.packageId,
        profileId: profile.id,
        examYear,
      });
    }
  }
}

export async function importPackageBundle(
  db: AppDatabase,
  input: {
    packageData: unknown;
    inlineAssetsByPath?: Record<string, string>;
    allowSyntheticQuotas?: boolean;
  }
): Promise<{
  packageVersionId: string;
  status: "created" | "idempotent_reuse";
  packageId: string;
  version: string;
  title: string;
}> {
  const validation = validatePackageData(input.packageData, {
    allowSyntheticQuotas: input.allowSyntheticQuotas,
    inlineAssetsByPath: input.inlineAssetsByPath,
  });

  if (!validation.valid || !validation.data) {
    throw new ServiceError(
      400,
      "INVALID_PACKAGE_BUNDLE",
      validation.errors[0] ?? "Bundle paket tidak valid.",
      { errors: validation.errors }
    );
  }

  const bundle = validation.data;
  await warnOnUnknownRuleProfiles(db, bundle);

  let published: Awaited<ReturnType<typeof publishPackage>>;
  try {
    published = await publishPackage(db, bundle, {
      allowSyntheticQuotas: input.allowSyntheticQuotas,
      inlineAssetsByPath: input.inlineAssetsByPath,
    });
  } catch (err) {
    if (err instanceof ServiceError) throw err;

    const message = err instanceof Error ? err.message : String(err);
    if (
      message.startsWith("Invalid package payload") ||
      message.startsWith("Conflict:")
    ) {
      throw new ServiceError(400, "INVALID_PACKAGE_BUNDLE", message, {
        errors: message
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.startsWith("-"))
          .map((line) => line.replace(/^-\s*/, "")),
      });
    }

    throw err;
  }

  const res = {
    packageVersionId: published.packageVersionId,
    status: published.status,
    packageId: bundle.package.packageId,
    version: bundle.package.version,
    title: bundle.package.title,
  };

  // Mirror the freshly imported version into RustFS as a portable bundle so a
  // fresh environment can bootstrap packages without the repository `content/`
  // tree. RustFS is optional infrastructure: an unavailable object store must
  // never fail an import that already committed to Postgres.
  if (isS3Configured()) {
    try {
      const exported = await exportPackageBundle(db, res.packageVersionId);
      await putS3Object({
        key: `bundles/${res.packageId}-v${res.version}.bundle.json`,
        body: JSON.stringify(exported, null, 2),
        contentType: "application/json; charset=utf-8",
      });
    } catch (err) {
      log.warn("package.s3_bundle_upload_skipped", {
        packageVersionId: res.packageVersionId,
        error: err,
      });
    }
  }

  log.info("package.imported", {
    packageVersionId: res.packageVersionId,
    packageId: res.packageId,
    version: res.version,
    status: res.status,
  });

  return res;
}
