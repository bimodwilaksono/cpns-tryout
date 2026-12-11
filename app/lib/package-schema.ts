import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export const TWK_TOPIC_CODES = [
  "twk_nasionalisme",
  "twk_integritas",
  "twk_bela_negara",
  "twk_empat_konsensus",
  "twk_bahasa_indonesia",
] as const;

export const TIU_TOPIC_CODES = [
  "tiu_verbal_silogisme",
  "tiu_verbal_induktif",
  "tiu_verbal_analitis",
  "tiu_numerik_berhitung",
  "tiu_numerik_deret",
  "tiu_numerik_perbandingan",
  "tiu_numerik_soal_cerita",
  "tiu_figural_serial",
  "tiu_figural_analogi",
  "tiu_figural_matriks",
] as const;

export const TKP_TOPIC_CODES = [
  "tkp_pelayanan_publik",
  "tkp_jejaring_kerja",
  "tkp_sosial_budaya",
  "tkp_adaptasi_tik",
  "tkp_profesionalisme",
  "tkp_anti_radikalisme",
] as const;

export const ALL_TOPIC_CODES = [
  ...TWK_TOPIC_CODES,
  ...TIU_TOPIC_CODES,
  ...TKP_TOPIC_CODES,
] as const;

export const SECTION_TOPIC_MAP: Record<"TWK" | "TIU" | "TKP", readonly string[]> = {
  TWK: TWK_TOPIC_CODES,
  TIU: TIU_TOPIC_CODES,
  TKP: TKP_TOPIC_CODES,
};

export const OPTION_KEYS = ["A", "B", "C", "D", "E"] as const;

const PLACEHOLDER_TOKENS = ["MISSING_IN_SOURCE"];

function hasPlaceholderToken(text: string): boolean {
  const upper = text.toUpperCase();
  return PLACEHOLDER_TOKENS.some((tok) => upper.includes(tok));
}

export const ImageAssetRefSchema = z.object({
  assetId: z.string().min(1),
  path: z.string().min(1),
  mimeType: z.enum(["image/svg+xml", "image/png", "image/webp"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  altText: z.string().trim().min(1, "altText must be non-empty"),
  caption: z.string().nullable().optional(),
});

export const QuestionOptionSchema = z
  .object({
    key: z.enum(OPTION_KEYS),
    text: z.string(),
    image: ImageAssetRefSchema.nullable(),
    points: z.number().int().min(0).max(5),
  })
  .superRefine((opt, ctx) => {
    if (opt.text.trim().length === 0 && opt.image === null) {
      ctx.addIssue({
        code: "custom",
        message: `Option ${opt.key} must have non-empty text or a non-null image`,
      });
    }
  });

export const QuestionExplanationSchema = z.object({
  summary: z
    .string()
    .trim()
    .min(1, "explanation.summary must be non-empty")
    .refine((v) => !hasPlaceholderToken(v), {
      message: "explanation.summary contains placeholder token",
    }),
  rationale: z
    .string()
    .trim()
    .min(1, "explanation.rationale must be non-empty")
    .refine((v) => !hasPlaceholderToken(v), {
      message: "explanation.rationale contains placeholder token",
    }),
  optionRationales: z.record(z.string(), z.string()).nullable().optional(),
  references: z.array(z.string()).default([]),
  images: z.array(ImageAssetRefSchema).default([]),
});

export const QuestionProvenanceSchema = z.object({
  originType: z.enum([
    "original_authored",
    "rewritten_from_reference",
    "licensed_source",
    "raw_source_sample",
  ]),
  sourceFile: z.string().nullable(),
  sourceSha256: z.string().nullable(),
  sourcePage: z.number().int().nullable().optional(),
  sourceQuestionNumber: z.string().nullable().optional(),
  referenceNotes: z.string(),
});

export const PublicationEligibilitySchema = z.object({
  status: z.enum([
    "cleared_original",
    "cleared_licensed",
    "needs_legal_review",
    "internal_dev_only",
    "blocked_copyright",
  ]),
  licenseBasis: z.enum([
    "original_work",
    "written_license",
    "cc_by_sa",
    "unknown",
    "third_party_restricted",
  ]),
  attributionRequired: z.boolean(),
  attributionText: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  notes: z.string(),
});

export const QualityReviewSchema = z.object({
  status: z.enum(["draft", "in_review", "approved", "archived"]),
  kisiKisi2026Aligned: z.boolean(),
  factCheckedBy: z.string().nullable(),
  factCheckedAt: z.string().nullable(),
  dedupNormalizedHash: z.string().trim().min(1),
  defects: z.array(z.string()).default([]),
});

export const PackageQuestionSchema = z
  .object({
    id: z.string().trim().min(1),
    questionVersion: z.number().int().positive(),
    displayOrder: z.number().int().positive(),
    section: z.enum(["TWK", "TIU", "TKP"]),
    topicCode: z.enum(ALL_TOPIC_CODES),
    subtopicLabel: z.string().trim().min(1),
    difficulty: z.enum(["mudah", "sedang", "sulit"]),
    mathFormat: z.enum(["plain", "latex_inline"]),
    stimulusGroupId: z.string().nullable().optional(),
    stem: z.string().trim().min(1),
    stemImages: z.array(ImageAssetRefSchema).default([]),
    options: z.array(QuestionOptionSchema).length(5),
    explanation: QuestionExplanationSchema,
    provenance: QuestionProvenanceSchema,
    publicationEligibility: PublicationEligibilitySchema,
    qualityReview: QualityReviewSchema,
  })
  .superRefine((q, ctx) => {
    // 1. Canonical 2026 topicCode must match section
    const allowedTopics = SECTION_TOPIC_MAP[q.section];
    if (!allowedTopics.includes(q.topicCode)) {
      ctx.addIssue({
        code: "custom",
        path: ["topicCode"],
        message: `topicCode '${q.topicCode}' is not valid for section '${q.section}'`,
      });
    }

    // 2. Options must be A, B, C, D, E in exact order
    const keys = q.options.map((o) => o.key);
    for (let i = 0; i < OPTION_KEYS.length; i++) {
      if (keys[i] !== OPTION_KEYS[i]) {
        ctx.addIssue({
          code: "custom",
          path: ["options", i, "key"],
          message: `Option at index ${i} must have key '${OPTION_KEYS[i]}', got '${keys[i]}'`,
        });
      }
    }

    // 3. Points distribution check
    const sortedPoints = [...q.options.map((o) => o.points)].sort((a, b) => a - b);
    const expectedPoints =
      q.section === "TKP" ? [1, 2, 3, 4, 5] : [0, 0, 0, 0, 5];
    if (
      sortedPoints.length !== expectedPoints.length ||
      sortedPoints.some((p, idx) => p !== expectedPoints[idx])
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: `Section ${q.section} options must have points sorted as [${expectedPoints.join(",")}], got [${sortedPoints.join(",")}]`,
      });
    }
  });

export const ThresholdProfileJsonSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  mode: z.enum(["static", "dynamic_not_evaluable"]),
  minTwk: z.number().int().nullable(),
  minTiu: z.number().int().nullable(),
  minTkp: z.number().int().nullable(),
  minTotal: z.number().int().nullable(),
  note: z.string().nullable().optional(),
});

export const PackageMetadataSchema = z.object({
  packageId: z.string().trim().min(1),
  version: z.string().trim().min(1),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  language: z.literal("id"),
  status: z.enum(["draft", "published", "withdrawn"]),
  regulationRef: z.object({
    code: z.string().min(1),
    title: z.string().min(1),
    effectiveDate: z.string().min(1),
    sourceUrl: z.string().min(1),
  }),
  timing: z.object({
    standardMinutes: z.number().int().positive(),
    visualImpairmentMinutes: z.number().int().positive(),
  }),
  sectionQuotas: z.object({
    TWK: z.number().int().nonnegative(),
    TIU: z.number().int().nonnegative(),
    TKP: z.number().int().nonnegative(),
  }),
  scoringRules: z.object({
    TWK: z.object({
      correct: z.number().int(),
      wrong: z.number().int(),
      unanswered: z.number().int(),
      maxScore: z.number().int(),
    }),
    TIU: z.object({
      correct: z.number().int(),
      wrong: z.number().int(),
      unanswered: z.number().int(),
      maxScore: z.number().int(),
    }),
    TKP: z.object({
      minOptionPoints: z.number().int(),
      maxOptionPoints: z.number().int(),
      unanswered: z.number().int(),
      maxScore: z.number().int(),
    }),
    maxTotal: z.number().int(),
  }),
  thresholdProfiles: z.array(ThresholdProfileJsonSchema).min(1),
});

export const SkdPackageSchema = z.object({
  $schema: z.string().optional(),
  schemaVersion: z.string().min(1),
  package: PackageMetadataSchema,
  questions: z.array(PackageQuestionSchema).min(1),
});

export type SkdPackage = z.infer<typeof SkdPackageSchema>;
export type PackageQuestion = z.infer<typeof PackageQuestionSchema>;
export type ImageAssetRef = z.infer<typeof ImageAssetRefSchema>;

export interface ValidatePackageOptions {
  allowSyntheticQuotas?: boolean;
  assetsBaseDir?: string;
}

export interface PackageValidationResult {
  valid: boolean;
  errors: string[];
  data?: SkdPackage;
}

export function validatePackageData(
  input: unknown,
  options: ValidatePackageOptions = {}
): PackageValidationResult {
  const parsed = SkdPackageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`
      ),
    };
  }

  const pkg = parsed.data;
  const errors: string[] = [];
  const allowSynthetic = options.allowSyntheticQuotas ?? false;

  // 1. Quota & contiguous displayOrder check
  const counts = { TWK: 0, TIU: 0, TKP: 0 };
  for (const q of pkg.questions) {
    counts[q.section]++;
  }

  if (!allowSynthetic) {
    if (
      counts.TWK !== 30 ||
      counts.TIU !== 35 ||
      counts.TKP !== 45 ||
      pkg.questions.length !== 110
    ) {
      errors.push(
        `Production package must have exact quotas TWK=30, TIU=35, TKP=45 (110 total); got TWK=${counts.TWK}, TIU=${counts.TIU}, TKP=${counts.TKP} (${pkg.questions.length} total)`
      );
    }
    if (
      pkg.package.sectionQuotas.TWK !== 30 ||
      pkg.package.sectionQuotas.TIU !== 35 ||
      pkg.package.sectionQuotas.TKP !== 45
    ) {
      errors.push(
        `package.sectionQuotas must be { TWK: 30, TIU: 35, TKP: 45 } for production packages`
      );
    }
  } else {
    if (
      counts.TWK !== pkg.package.sectionQuotas.TWK ||
      counts.TIU !== pkg.package.sectionQuotas.TIU ||
      counts.TKP !== pkg.package.sectionQuotas.TKP
    ) {
      errors.push(
        `Question counts (TWK=${counts.TWK}, TIU=${counts.TIU}, TKP=${counts.TKP}) do not match package.sectionQuotas`
      );
    }
  }

  // Contiguous displayOrder 1..N, unique id, unique dedupNormalizedHash
  const seenIds = new Set<string>();
  const seenHashes = new Set<string>();
  const seenOrders = new Set<number>();

  for (const q of pkg.questions) {
    if (seenIds.has(q.id)) {
      errors.push(`Duplicate question id: '${q.id}'`);
    }
    seenIds.add(q.id);

    if (seenHashes.has(q.qualityReview.dedupNormalizedHash)) {
      errors.push(
        `Duplicate dedupNormalizedHash '${q.qualityReview.dedupNormalizedHash}' on question '${q.id}'`
      );
    }
    seenHashes.add(q.qualityReview.dedupNormalizedHash);

    if (seenOrders.has(q.displayOrder)) {
      errors.push(`Duplicate displayOrder ${q.displayOrder} on question '${q.id}'`);
    }
    seenOrders.add(q.displayOrder);
  }

  for (let i = 1; i <= pkg.questions.length; i++) {
    if (!seenOrders.has(i)) {
      errors.push(`Missing contiguous displayOrder ${i}`);
    }
  }

  // 2. Publication eligibility gate when status === "published"
  if (pkg.package.status === "published") {
    for (const q of pkg.questions) {
      if (q.qualityReview.status !== "approved") {
        errors.push(
          `Question '${q.id}' cannot be published: qualityReview.status is '${q.qualityReview.status}' (expected 'approved')`
        );
      }
      if (!q.qualityReview.kisiKisi2026Aligned) {
        errors.push(
          `Question '${q.id}' cannot be published: qualityReview.kisiKisi2026Aligned must be true`
        );
      }
      if (
        q.publicationEligibility.status !== "cleared_original" &&
        q.publicationEligibility.status !== "cleared_licensed"
      ) {
        errors.push(
          `Question '${q.id}' cannot be published: publicationEligibility.status is '${q.publicationEligibility.status}'`
        );
      }
    }
  }

  // 3. Asset file existence check when assetsBaseDir is provided
  if (options.assetsBaseDir) {
    const baseDir = options.assetsBaseDir;
    const checkAsset = (asset: ImageAssetRef, context: string) => {
      const resolved = path.isAbsolute(asset.path)
        ? asset.path
        : path.resolve(baseDir, asset.path);
      if (!fs.existsSync(resolved)) {
        errors.push(
          `Missing asset file for ${context} (${asset.assetId}): ${resolved}`
        );
      }
    };

    for (const q of pkg.questions) {
      for (const img of q.stemImages) {
        checkAsset(img, `question ${q.id} stemImages`);
      }
      for (const opt of q.options) {
        if (opt.image) {
          checkAsset(opt.image, `question ${q.id} option ${opt.key}`);
        }
      }
      for (const img of q.explanation.images) {
        checkAsset(img, `question ${q.id} explanation.images`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? pkg : undefined,
  };
}
