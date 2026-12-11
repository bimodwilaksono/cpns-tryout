import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import {
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
  ruleProfile,
} from "./content";

export const attempt = pgTable(
  "attempt",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    packageVersionId: uuid("package_version_id")
      .notNull()
      .references(() => packageVersion.id, { onDelete: "restrict" }),
    ruleProfileId: uuid("rule_profile_id")
      .notNull()
      .references(() => ruleProfile.id, { onDelete: "restrict" }),
    extendedTime: boolean("extended_time").notNull().default(false),
    durationSeconds: integer("duration_seconds").notNull(),
    status: text("status").notNull(),
    attemptRevision: integer("attempt_revision").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    persistedResultAt: timestamp("persisted_result_at", { withTimezone: true }),
    finishReason: text("finish_reason"),
    totalScore: integer("total_score"),
    maxTotalScore: integer("max_total_score"),
    totalThreshold: integer("total_threshold"),
    totalThresholdMet: boolean("total_threshold_met"),
    assessment: text("assessment"),
  },
  (t) => [
    uniqueIndex("attempt_one_active_per_user_idx")
      .on(t.userId)
      .where(sql`${t.status} = 'IN_PROGRESS'`),
    unique("attempt_id_pkg_uidx").on(t.id, t.packageVersionId),
    index("attempt_user_started_idx").on(
      t.userId,
      t.startedAt.desc(),
      t.id.desc()
    ),
    index("attempt_in_progress_deadline_idx")
      .on(t.deadlineAt, t.id)
      .where(sql`${t.status} = 'IN_PROGRESS'`),
    check(
      "attempt_status_chk",
      sql`${t.status} IN ('IN_PROGRESS', 'COMPLETED')`
    ),
    check(
      "attempt_finish_reason_chk",
      sql`${t.finishReason} IS NULL OR ${t.finishReason} IN ('MANUAL', 'TIME_EXPIRED')`
    ),
    check(
      "attempt_assessment_chk",
      sql`${t.assessment} IS NULL OR ${t.assessment} IN ('MET', 'NOT_MET', 'NOT_APPLICABLE')`
    ),
  ]
);

export const attemptAnswer = pgTable(
  "attempt_answer",
  {
    attemptId: uuid("attempt_id").notNull(),
    packageVersionId: uuid("package_version_id").notNull(),
    questionId: uuid("question_id").notNull(),
    selectedOptionKey: text("selected_option_key"),
    isFlagged: boolean("is_flagged").notNull().default(false),
    itemRevision: integer("item_revision").notNull().default(0),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.questionId] }),
    foreignKey({
      columns: [t.attemptId, t.packageVersionId],
      foreignColumns: [attempt.id, attempt.packageVersionId],
      name: "attempt_answer_attempt_pkg_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.packageVersionId, t.questionId],
      foreignColumns: [packageItem.packageVersionId, packageItem.questionId],
      name: "attempt_answer_pkg_item_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.questionId, t.selectedOptionKey],
      foreignColumns: [questionOption.questionId, questionOption.optionKey],
      name: "attempt_answer_question_option_fk",
    }).onDelete("restrict"),
    check(
      "attempt_answer_option_key_chk",
      sql`${t.selectedOptionKey} IS NULL OR ${t.selectedOptionKey} IN ('A', 'B', 'C', 'D', 'E')`
    ),
  ]
);

export const attemptSectionResult = pgTable(
  "attempt_section_result",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempt.id, { onDelete: "restrict" }),
    section: text("section").notNull(),
    score: integer("score").notNull(),
    maxScore: integer("max_score").notNull(),
    threshold: integer("threshold"),
    thresholdMet: boolean("threshold_met"),
    answeredCount: integer("answered_count").notNull(),
    correctCount: integer("correct_count"),
    wrongCount: integer("wrong_count"),
    blankCount: integer("blank_count").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.section] }),
    check(
      "attempt_section_result_section_chk",
      sql`${t.section} IN ('TWK', 'TIU', 'TKP')`
    ),
  ]
);

export const attemptItemResult = pgTable(
  "attempt_item_result",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempt.id, { onDelete: "restrict" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questionVersion.id, { onDelete: "restrict" }),
    position: smallint("position").notNull(),
    section: text("section").notNull(),
    selectedOptionKey: text("selected_option_key"),
    isFlagged: boolean("is_flagged").notNull(),
    awardedPoints: smallint("awarded_points").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.questionId] }),
    check(
      "attempt_item_result_section_chk",
      sql`${t.section} IN ('TWK', 'TIU', 'TKP')`
    ),
  ]
);

export const idempotencyReceipt = pgTable(
  "idempotency_receipt",
  {
    userId: text("user_id").notNull(),
    scope: text("scope").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: smallint("status_code").notNull(),
    responseJson: jsonb("response_json").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.scope, t.idempotencyKey] }),
  ]
);
