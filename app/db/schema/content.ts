import { sql } from "drizzle-orm";
import {
  check,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const asset = pgTable("asset", {
  id: uuid("id").defaultRandom().primaryKey(),
  sha256: text("sha256").notNull().unique(),
  storageKey: text("storage_key").notNull().unique(),
  storageProvider: text("storage_provider").notNull().default("db"),
  inlineContent: text("inline_content"),
  mediaType: text("media_type").notNull(),
  width: integer("width"),
  height: integer("height"),
  altText: text("alt_text").notNull(),
  rightsStatus: text("rights_status").notNull(),
  rightsEvidence: text("rights_evidence").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const ruleProfile = pgTable(
  "rule_profile",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    examYear: smallint("exam_year").notNull(),
    code: text("code").notNull(),
    revision: integer("revision").notNull(),
    label: text("label").notNull(),
    evaluationMode: text("evaluation_mode").notNull(),
    standardDurationSeconds: integer("standard_duration_seconds").notNull(),
    extendedDurationSeconds: integer("extended_duration_seconds").notNull(),
    totalMin: integer("total_min"),
    authorityCode: text("authority_code").notNull(),
    authorityUrl: text("authority_url").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique("rule_profile_year_code_rev_uidx").on(t.examYear, t.code, t.revision),
    check(
      "rule_profile_evaluation_mode_chk",
      sql`${t.evaluationMode} IN ('static', 'dynamic_not_evaluable')`
    ),
  ]
);

export const ruleSection = pgTable(
  "rule_section",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => ruleProfile.id, { onDelete: "restrict" }),
    section: text("section").notNull(),
    itemCount: integer("item_count").notNull(),
    scoreMode: text("score_mode").notNull(),
    blankPoints: integer("blank_points").notNull(),
    correctPoints: integer("correct_points"),
    wrongPoints: integer("wrong_points"),
    sectionMin: integer("section_min"),
    allowedTkpPoints: integer("allowed_tkp_points").array(),
  },
  (t) => [
    primaryKey({ columns: [t.profileId, t.section] }),
    check("rule_section_section_chk", sql`${t.section} IN ('TWK', 'TIU', 'TKP')`),
    check("rule_section_score_mode_chk", sql`${t.scoreMode} IN ('keyed', 'weighted')`),
  ]
);

export const packageVersion = pgTable(
  "package_version",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    packageKey: text("package_key").notNull(),
    semver: text("semver").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    examYear: smallint("exam_year").notNull(),
    regulationCode: text("regulation_code").notNull(),
    status: text("status").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique("package_version_key_semver_uidx").on(t.packageKey, t.semver),
    check(
      "package_version_status_chk",
      sql`${t.status} IN ('draft', 'published', 'withdrawn')`
    ),
  ]
);

export const questionVersion = pgTable(
  "question_version",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    questionKey: text("question_key").notNull(),
    revision: integer("revision").notNull(),
    section: text("section").notNull(),
    topicCode: text("topic_code").notNull(),
    subtopicLabel: text("subtopic_label").notNull(),
    difficulty: text("difficulty").notNull(),
    mathFormat: text("math_format").notNull(),
    stimulusGroupId: text("stimulus_group_id"),
    stem: text("stem").notNull(),
    stemImagesJson: jsonb("stem_images_json").notNull().default([]),
    explanationSummary: text("explanation_summary").notNull(),
    explanationRationale: text("explanation_rationale").notNull(),
    optionRationalesJson: jsonb("option_rationales_json"),
    explanationReferencesJson: jsonb("explanation_references_json").notNull().default([]),
    explanationImagesJson: jsonb("explanation_images_json").notNull().default([]),
    provenanceJson: jsonb("provenance_json").notNull(),
    publicationEligibilityStatus: text("publication_eligibility_status").notNull(),
    dedupNormalizedHash: text("dedup_normalized_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique("question_version_key_rev_uidx").on(t.questionKey, t.revision),
    check("question_version_section_chk", sql`${t.section} IN ('TWK', 'TIU', 'TKP')`),
    check(
      "question_version_math_format_chk",
      sql`${t.mathFormat} IN ('plain', 'latex_inline')`
    ),
  ]
);

export const questionOption = pgTable(
  "question_option",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => questionVersion.id, { onDelete: "restrict" }),
    position: smallint("position").notNull(),
    optionKey: text("option_key").notNull(),
    body: text("body").notNull(),
    imageAssetId: uuid("image_asset_id").references(() => asset.id, {
      onDelete: "restrict",
    }),
    imageAltText: text("image_alt_text"),
    points: smallint("points").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.position] }),
    unique("question_option_qid_key_uidx").on(t.questionId, t.optionKey),
    check("question_option_position_chk", sql`${t.position} BETWEEN 1 AND 5`),
    check(
      "question_option_key_chk",
      sql`${t.optionKey} IN ('A', 'B', 'C', 'D', 'E')`
    ),
    check("question_option_points_chk", sql`${t.points} BETWEEN 0 AND 5`),
  ]
);

export const packageItem = pgTable(
  "package_item",
  {
    packageVersionId: uuid("package_version_id")
      .notNull()
      .references(() => packageVersion.id, { onDelete: "restrict" }),
    position: smallint("position").notNull(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questionVersion.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.packageVersionId, t.position] }),
    unique("package_item_pkg_qid_uidx").on(t.packageVersionId, t.questionId),
    check("package_item_position_chk", sql`${t.position} BETWEEN 1 AND 110`),
  ]
);
