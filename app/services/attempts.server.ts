import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { AppDatabase } from "../db";
import {
  attempt,
  attemptAnswer,
  attemptItemResult,
  attemptSectionResult,
  idempotencyReceipt,
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
  ruleProfile,
  ruleSection,
  user,
} from "../db/schema";
import { ServiceError } from "./errors.server";
import {
  evaluateAttemptScores,
  type EvaluationMode,
  type ScoreMode,
  type SectionCode,
} from "./scoring.server";
import { serializeActiveAttempt, type AttemptView } from "./serializers.server";
import { createLogger } from "~/lib/logger.server";

const log = createLogger("attempts");

export type ClockFn = () => Promise<Date>;

export interface AttemptServiceOptions {
  clock?: ClockFn;
}

type Tx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
type DbOrTx = AppDatabase | Tx;
type AttemptRow = typeof attempt.$inferSelect;

export interface PublishedPackageSummary {
  packageKey: string;
  packageVersionId: string;
  semver: string;
  title: string;
  description: string;
  examYear: number;
  regulationCode: string;
  publishedAt: string | null;
  totalItems: number;
  sectionCounts: Record<SectionCode, number>;
}

export interface RuleProfileSummary {
  id: string;
  examYear: number;
  code: string;
  revision: number;
  label: string;
  evaluationMode: EvaluationMode;
  standardDurationSeconds: number;
  extendedDurationSeconds: number;
  totalMin: number | null;
  authorityCode: string;
  authorityUrl: string;
  note: string | null;
  sections: Array<{
    section: SectionCode;
    itemCount: number;
    scoreMode: ScoreMode;
    blankPoints: number;
    correctPoints: number | null;
    wrongPoints: number | null;
    sectionMin: number | null;
  }>;
}

export interface ActiveAttemptSummary {
  id: string;
  packageKey: string;
  packageVersionId: string;
  packageTitle: string;
  ruleProfileCode: string;
  ruleProfileLabel: string;
  extendedTime: boolean;
  durationSeconds: number;
  startedAt: string;
  deadlineAt: string;
}

export interface ListPublishedPackagesResult {
  packages: PublishedPackageSummary[];
  ruleProfiles: RuleProfileSummary[];
  activeAttempt: ActiveAttemptSummary | null;
  serverNow: string;
}

export interface StartAttemptInput {
  userId: string;
  packageKey: string;
  ruleProfileCode: string;
  extendedTime: boolean;
  idempotencyKey: string;
}

export interface StartAttemptResult {
  statusCode: 201 | 200;
  attempt: AttemptView;
}

export interface SaveAnswerInput {
  userId: string;
  attemptId: string;
  questionId: string;
  selectedOptionKey: string | null;
  isFlagged: boolean;
  expectedItemRevision: number;
  idempotencyKey: string;
}

export interface SaveAnswerResult {
  questionId: string;
  selectedOptionKey: string | null;
  isFlagged: boolean;
  itemRevision: number;
  attemptRevision: number;
  serverNow: string;
}

export interface SubmitAttemptInput {
  userId: string;
  attemptId: string;
  expectedAttemptRevision: number;
  idempotencyKey: string;
}

export interface SubmitAttemptResult {
  attemptId: string;
  resultId: string;
  state: "COMPLETED";
  reason: "MANUAL" | "TIME_EXPIRED";
  completedAt: string;
}

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

async function getServerNow(tx: DbOrTx, clock?: ClockFn): Promise<Date> {
  if (clock) {
    return await clock();
  }
  const result = await tx.execute<{ now: Date | string }>(
    sql`SELECT clock_timestamp() AS now`
  );
  const raw = result.rows[0]?.now;
  return raw instanceof Date ? raw : new Date(String(raw));
}

async function getIdempotencyReceipt(
  tx: Tx,
  userId: string,
  scope: string,
  idempotencyKey: string
) {
  const [receipt] = await tx
    .select()
    .from(idempotencyReceipt)
    .where(
      and(
        eq(idempotencyReceipt.userId, userId),
        eq(idempotencyReceipt.scope, scope),
        eq(idempotencyReceipt.idempotencyKey, idempotencyKey)
      )
    )
    .limit(1);
  return receipt ?? null;
}

async function storeIdempotencyReceipt(
  tx: Tx,
  params: {
    userId: string;
    scope: string;
    idempotencyKey: string;
    requestHash: string;
    statusCode: number;
    responseJson: unknown;
  }
) {
  await tx
    .insert(idempotencyReceipt)
    .values({
      userId: params.userId,
      scope: params.scope,
      idempotencyKey: params.idempotencyKey,
      requestHash: params.requestHash,
      statusCode: params.statusCode,
      responseJson: params.responseJson,
    })
    .onConflictDoNothing();
}

export async function finalizeAttemptTx(
  tx: Tx,
  lockedAttempt: AttemptRow,
  reason: "MANUAL" | "TIME_EXPIRED",
  effectiveCompletedAt: Date,
  persistedAt: Date
): Promise<AttemptRow> {
  if (lockedAttempt.status === "COMPLETED") {
    return lockedAttempt;
  }

  const [profile] = await tx
    .select()
    .from(ruleProfile)
    .where(eq(ruleProfile.id, lockedAttempt.ruleProfileId))
    .limit(1);

  if (!profile) {
    throw new ServiceError(
      404,
      "RULE_PROFILE_NOT_FOUND",
      "Profil ambang batas tidak ditemukan."
    );
  }

  const sections = await tx
    .select()
    .from(ruleSection)
    .where(eq(ruleSection.profileId, profile.id));

  const pkgItems = await tx
    .select({
      questionId: packageItem.questionId,
      position: packageItem.position,
      section: questionVersion.section,
    })
    .from(packageItem)
    .innerJoin(questionVersion, eq(packageItem.questionId, questionVersion.id))
    .where(eq(packageItem.packageVersionId, lockedAttempt.packageVersionId))
    .orderBy(asc(packageItem.position));

  const questionIds = pkgItems.map((i) => i.questionId);

  const options =
    questionIds.length > 0
      ? await tx
          .select({
            questionId: questionOption.questionId,
            optionKey: questionOption.optionKey,
            points: questionOption.points,
          })
          .from(questionOption)
          .where(inArray(questionOption.questionId, questionIds))
      : [];

  const optionsByQuestion = new Map<
    string,
    Array<{ optionKey: string; points: number }>
  >();
  for (const opt of options) {
    let list = optionsByQuestion.get(opt.questionId);
    if (!list) {
      list = [];
      optionsByQuestion.set(opt.questionId, list);
    }
    list.push({ optionKey: opt.optionKey, points: opt.points });
  }

  const answers = await tx
    .select({
      questionId: attemptAnswer.questionId,
      selectedOptionKey: attemptAnswer.selectedOptionKey,
      isFlagged: attemptAnswer.isFlagged,
    })
    .from(attemptAnswer)
    .where(eq(attemptAnswer.attemptId, lockedAttempt.id));

  const evaluation = evaluateAttemptScores({
    profile: {
      evaluationMode: profile.evaluationMode as EvaluationMode,
      totalMin: profile.totalMin,
    },
    sections: sections.map((s) => ({
      section: s.section as SectionCode,
      scoreMode: s.scoreMode as ScoreMode,
      blankPoints: s.blankPoints,
      correctPoints: s.correctPoints,
      wrongPoints: s.wrongPoints,
      sectionMin: s.sectionMin,
    })),
    items: pkgItems.map((item) => ({
      questionId: item.questionId,
      position: item.position,
      section: item.section as SectionCode,
      options: optionsByQuestion.get(item.questionId) ?? [],
    })),
    answers,
  });

  if (evaluation.itemResults.length > 0) {
    await tx
      .insert(attemptItemResult)
      .values(
        evaluation.itemResults.map((ir) => ({
          attemptId: lockedAttempt.id,
          questionId: ir.questionId,
          position: ir.position,
          section: ir.section,
          selectedOptionKey: ir.selectedOptionKey,
          isFlagged: ir.isFlagged,
          awardedPoints: ir.awardedPoints,
        }))
      )
      .onConflictDoNothing();
  }

  if (evaluation.sectionResults.length > 0) {
    await tx
      .insert(attemptSectionResult)
      .values(
        evaluation.sectionResults.map((sr) => ({
          attemptId: lockedAttempt.id,
          section: sr.section,
          score: sr.score,
          maxScore: sr.maxScore,
          threshold: sr.threshold,
          thresholdMet: sr.thresholdMet,
          answeredCount: sr.answeredCount,
          correctCount: sr.correctCount,
          wrongCount: sr.wrongCount,
          blankCount: sr.blankCount,
        }))
      )
      .onConflictDoNothing();
  }

  const [updated] = await tx
    .update(attempt)
    .set({
      status: "COMPLETED",
      completedAt: effectiveCompletedAt,
      persistedResultAt: persistedAt,
      finishReason: reason,
      totalScore: evaluation.totalScore,
      maxTotalScore: evaluation.maxTotalScore,
      totalThreshold: evaluation.totalThreshold,
      totalThresholdMet: evaluation.totalThresholdMet,
      assessment: evaluation.assessment,
    })
    .where(eq(attempt.id, lockedAttempt.id))
    .returning();

  return updated;
}

async function buildAttemptViewTx(
  tx: Tx,
  att: AttemptRow,
  serverNow: Date
): Promise<AttemptView> {
  const [pkg] = await tx
    .select({
      packageKey: packageVersion.packageKey,
      title: packageVersion.title,
    })
    .from(packageVersion)
    .where(eq(packageVersion.id, att.packageVersionId))
    .limit(1);

  const [profile] = await tx
    .select({
      code: ruleProfile.code,
      label: ruleProfile.label,
    })
    .from(ruleProfile)
    .where(eq(ruleProfile.id, att.ruleProfileId))
    .limit(1);

  if (!pkg || !profile) {
    throw new ServiceError(404, "NOT_FOUND", "Data sesi tryout tidak ditemukan.");
  }

  if (att.status === "COMPLETED") {
    return serializeActiveAttempt({
      attempt: att,
      packageVersion: pkg,
      ruleProfile: profile,
      serverNow,
    });
  }

  // Strictly select only allowlisted columns for IN_PROGRESS items
  const pkgItems = await tx
    .select({
      id: questionVersion.id,
      position: packageItem.position,
      section: questionVersion.section,
      topicCode: questionVersion.topicCode,
      subtopicLabel: questionVersion.subtopicLabel,
      mathFormat: questionVersion.mathFormat,
      stem: questionVersion.stem,
      stemImagesJson: questionVersion.stemImagesJson,
    })
    .from(packageItem)
    .innerJoin(questionVersion, eq(packageItem.questionId, questionVersion.id))
    .where(eq(packageItem.packageVersionId, att.packageVersionId))
    .orderBy(asc(packageItem.position));

  const questionIds = pkgItems.map((i) => i.id);

  // Strictly exclude `points` from questionOption query
  const options =
    questionIds.length > 0
      ? await tx
          .select({
            questionId: questionOption.questionId,
            position: questionOption.position,
            optionKey: questionOption.optionKey,
            body: questionOption.body,
            imageAssetId: questionOption.imageAssetId,
            imageAltText: questionOption.imageAltText,
          })
          .from(questionOption)
          .where(inArray(questionOption.questionId, questionIds))
          .orderBy(asc(questionOption.position))
      : [];

  const optionsByQuestion = new Map<
    string,
    Array<{
      position: number;
      optionKey: string;
      body: string;
      imageAssetId: string | null;
      imageAltText: string | null;
    }>
  >();
  for (const opt of options) {
    let list = optionsByQuestion.get(opt.questionId);
    if (!list) {
      list = [];
      optionsByQuestion.set(opt.questionId, list);
    }
    list.push({
      position: opt.position,
      optionKey: opt.optionKey,
      body: opt.body,
      imageAssetId: opt.imageAssetId,
      imageAltText: opt.imageAltText,
    });
  }

  const answers = await tx
    .select({
      questionId: attemptAnswer.questionId,
      selectedOptionKey: attemptAnswer.selectedOptionKey,
      isFlagged: attemptAnswer.isFlagged,
      itemRevision: attemptAnswer.itemRevision,
    })
    .from(attemptAnswer)
    .where(eq(attemptAnswer.attemptId, att.id));

  const answerByQuestion = new Map(answers.map((a) => [a.questionId, a]));

  return serializeActiveAttempt({
    attempt: att,
    packageVersion: pkg,
    ruleProfile: profile,
    serverNow,
    items: pkgItems.map((item) => {
      const ans = answerByQuestion.get(item.id);
      return {
        id: item.id,
        position: item.position,
        section: item.section as SectionCode,
        topicCode: item.topicCode,
        subtopicLabel: item.subtopicLabel,
        mathFormat: item.mathFormat as "plain" | "latex_inline",
        stem: item.stem,
        stemImagesJson: item.stemImagesJson,
        options: optionsByQuestion.get(item.id) ?? [],
        selectedOptionKey: ans?.selectedOptionKey ?? null,
        isFlagged: ans?.isFlagged ?? false,
        itemRevision: ans?.itemRevision ?? 0,
      };
    }),
  });
}

async function reconcileUserOverdueAttemptTx(
  tx: Tx,
  userId: string,
  now: Date
): Promise<AttemptRow | null> {
  const [active] = await tx
    .select()
    .from(attempt)
    .where(and(eq(attempt.userId, userId), eq(attempt.status, "IN_PROGRESS")))
    .for("update")
    .limit(1);

  if (!active) {
    return null;
  }

  if (now.getTime() >= active.deadlineAt.getTime()) {
    await finalizeAttemptTx(tx, active, "TIME_EXPIRED", active.deadlineAt, now);
    return null;
  }

  return active;
}

export async function listPublishedPackages(
  db: AppDatabase,
  userId: string,
  opts?: AttemptServiceOptions
): Promise<ListPublishedPackagesResult> {
  return await db.transaction(async (tx) => {
    const now = await getServerNow(tx, opts?.clock);
    const active = await reconcileUserOverdueAttemptTx(tx, userId, now);

    const publishedRows = await tx
      .select()
      .from(packageVersion)
      .where(eq(packageVersion.status, "published"))
      .orderBy(
        desc(packageVersion.publishedAt),
        desc(packageVersion.createdAt)
      );

    // Keep latest published version per packageKey
    const latestByKey = new Map<string, typeof packageVersion.$inferSelect>();
    for (const row of publishedRows) {
      if (!latestByKey.has(row.packageKey)) {
        latestByKey.set(row.packageKey, row);
      }
    }

    const latestPackages = Array.from(latestByKey.values()).sort((a, b) =>
      a.packageKey.localeCompare(b.packageKey, "en", {
        numeric: true,
        sensitivity: "base",
      })
    );
    const packageIds = latestPackages.map((p) => p.id);

    const countRows =
      packageIds.length > 0
        ? await tx
            .select({
              packageVersionId: packageItem.packageVersionId,
              section: questionVersion.section,
            })
            .from(packageItem)
            .innerJoin(
              questionVersion,
              eq(packageItem.questionId, questionVersion.id)
            )
            .where(inArray(packageItem.packageVersionId, packageIds))
        : [];

    const countsMap = new Map<string, Record<SectionCode, number>>();
    for (const pkgId of packageIds) {
      countsMap.set(pkgId, { TWK: 0, TIU: 0, TKP: 0 });
    }
    for (const row of countRows) {
      const counts = countsMap.get(row.packageVersionId);
      if (counts) {
        const sec = row.section as SectionCode;
        counts[sec] = (counts[sec] ?? 0) + 1;
      }
    }

    const packages: PublishedPackageSummary[] = latestPackages.map((pkg) => {
      const sectionCounts = countsMap.get(pkg.id) ?? {
        TWK: 0,
        TIU: 0,
        TKP: 0,
      };
      const totalItems =
        sectionCounts.TWK + sectionCounts.TIU + sectionCounts.TKP;
      return {
        packageKey: pkg.packageKey,
        packageVersionId: pkg.id,
        semver: pkg.semver,
        title: pkg.title,
        description: pkg.description,
        examYear: pkg.examYear,
        regulationCode: pkg.regulationCode,
        publishedAt: pkg.publishedAt ? pkg.publishedAt.toISOString() : null,
        totalItems,
        sectionCounts,
      };
    });

    const profiles = await tx
      .select()
      .from(ruleProfile)
      .where(eq(ruleProfile.examYear, 2026))
      .orderBy(asc(ruleProfile.code), desc(ruleProfile.revision));

    const latestProfileByCode = new Map<
      string,
      typeof ruleProfile.$inferSelect
    >();
    for (const p of profiles) {
      if (!latestProfileByCode.has(p.code)) {
        latestProfileByCode.set(p.code, p);
      }
    }

    const profileList = Array.from(latestProfileByCode.values());
    const profileIds = profileList.map((p) => p.id);

    const sectionRows =
      profileIds.length > 0
        ? await tx
            .select()
            .from(ruleSection)
            .where(inArray(ruleSection.profileId, profileIds))
        : [];

    const sectionsByProfile = new Map<
      string,
      Array<typeof ruleSection.$inferSelect>
    >();
    for (const sr of sectionRows) {
      let list = sectionsByProfile.get(sr.profileId);
      if (!list) {
        list = [];
        sectionsByProfile.set(sr.profileId, list);
      }
      list.push(sr);
    }

    const ruleProfiles: RuleProfileSummary[] = profileList.map((p) => ({
      id: p.id,
      examYear: p.examYear,
      code: p.code,
      revision: p.revision,
      label: p.label,
      evaluationMode: p.evaluationMode as EvaluationMode,
      standardDurationSeconds: p.standardDurationSeconds,
      extendedDurationSeconds: p.extendedDurationSeconds,
      totalMin: p.totalMin,
      authorityCode: p.authorityCode,
      authorityUrl: p.authorityUrl,
      note: p.note,
      sections: (sectionsByProfile.get(p.id) ?? []).map((s) => ({
        section: s.section as SectionCode,
        itemCount: s.itemCount,
        scoreMode: s.scoreMode as ScoreMode,
        blankPoints: s.blankPoints,
        correctPoints: s.correctPoints,
        wrongPoints: s.wrongPoints,
        sectionMin: s.sectionMin,
      })),
    }));

    let activeAttempt: ActiveAttemptSummary | null = null;
    if (active) {
      const [pkg] = await tx
        .select({
          packageKey: packageVersion.packageKey,
          title: packageVersion.title,
        })
        .from(packageVersion)
        .where(eq(packageVersion.id, active.packageVersionId))
        .limit(1);
      const [prof] = await tx
        .select({
          code: ruleProfile.code,
          label: ruleProfile.label,
        })
        .from(ruleProfile)
        .where(eq(ruleProfile.id, active.ruleProfileId))
        .limit(1);

      if (pkg && prof) {
        activeAttempt = {
          id: active.id,
          packageKey: pkg.packageKey,
          packageVersionId: active.packageVersionId,
          packageTitle: pkg.title,
          ruleProfileCode: prof.code,
          ruleProfileLabel: prof.label,
          extendedTime: active.extendedTime,
          durationSeconds: active.durationSeconds,
          startedAt: active.startedAt.toISOString(),
          deadlineAt: active.deadlineAt.toISOString(),
        };
      }
    }

    return {
      packages,
      ruleProfiles,
      activeAttempt,
      serverNow: now.toISOString(),
    };
  });
}

export async function startAttempt(
  db: AppDatabase,
  input: StartAttemptInput,
  opts?: AttemptServiceOptions
): Promise<StartAttemptResult> {
  const scope = "start_attempt";
  const requestHash = hashPayload({
    packageKey: input.packageKey,
    ruleProfileCode: input.ruleProfileCode,
    extendedTime: input.extendedTime,
  });

  type TxOutcome =
    | { kind: "ok"; result: StartAttemptResult }
    | { kind: "throw"; error: ServiceError };

  const outcome: TxOutcome = await db.transaction(async (tx) => {
    const [lockedUser] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, input.userId))
      .for("update")
      .limit(1);

    if (!lockedUser) {
      return {
        kind: "throw",
        error: new ServiceError(404, "NOT_FOUND", "Pengguna tidak ditemukan."),
      };
    }

    const now = await getServerNow(tx, opts?.clock);

    const existingReceipt = await getIdempotencyReceipt(
      tx,
      input.userId,
      scope,
      input.idempotencyKey
    );
    if (existingReceipt) {
      if (existingReceipt.requestHash !== requestHash) {
        return {
          kind: "throw",
          error: new ServiceError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "Idempotency-Key telah digunakan untuk permintaan berbeda."
          ),
        };
      }
      const replayedView = existingReceipt.responseJson as AttemptView;
      return {
        kind: "ok",
        result: {
          statusCode: 200,
          attempt: {
            ...replayedView,
            serverNow: now.toISOString(),
          },
        },
      };
    }

    const active = await reconcileUserOverdueAttemptTx(tx, input.userId, now);
    if (active) {
      return {
        kind: "throw",
        error: new ServiceError(
          409,
          "ACTIVE_ATTEMPT",
          "Anda masih memiliki sesi tryout yang sedang berlangsung.",
          { activeAttemptId: active.id }
        ),
      };
    }

    const [pkg] = await tx
      .select()
      .from(packageVersion)
      .where(
        and(
          eq(packageVersion.packageKey, input.packageKey),
          eq(packageVersion.status, "published")
        )
      )
      .orderBy(
        desc(packageVersion.publishedAt),
        desc(packageVersion.createdAt)
      )
      .limit(1);

    if (!pkg) {
      return {
        kind: "throw",
        error: new ServiceError(
          404,
          "PACKAGE_NOT_FOUND",
          "Paket tryout tidak ditemukan atau belum diterbitkan."
        ),
      };
    }

    const [profile] = await tx
      .select()
      .from(ruleProfile)
      .where(
        and(
          eq(ruleProfile.examYear, 2026),
          eq(ruleProfile.code, input.ruleProfileCode)
        )
      )
      .orderBy(desc(ruleProfile.revision))
      .limit(1);

    if (!profile) {
      return {
        kind: "throw",
        error: new ServiceError(
          404,
          "RULE_PROFILE_NOT_FOUND",
          "Profil ambang batas tidak ditemukan."
        ),
      };
    }

    const durationSeconds = input.extendedTime
      ? profile.extendedDurationSeconds
      : profile.standardDurationSeconds;
    const startedAt = now;
    const deadlineAt = new Date(startedAt.getTime() + durationSeconds * 1000);

    const [inserted] = await tx
      .insert(attempt)
      .values({
        userId: input.userId,
        packageVersionId: pkg.id,
        ruleProfileId: profile.id,
        extendedTime: input.extendedTime,
        durationSeconds,
        status: "IN_PROGRESS",
        attemptRevision: 0,
        startedAt,
        deadlineAt,
      })
      .returning();

    const view = await buildAttemptViewTx(tx, inserted, now);

    await storeIdempotencyReceipt(tx, {
      userId: input.userId,
      scope,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      statusCode: 201,
      responseJson: view,
    });

    return {
      kind: "ok",
      result: {
        statusCode: 201,
        attempt: view,
      },
    };
  });

  if (outcome.kind === "throw") {
    throw outcome.error;
  }
  log.info("attempt.started", {
    attemptId: outcome.result.attempt.id,
    packageKey: input.packageKey,
    ruleProfileCode: input.ruleProfileCode,
    reused: outcome.result.statusCode === 200,
  });
  return outcome.result;
}

export async function getActiveAttempt(
  db: AppDatabase,
  userId: string,
  opts?: AttemptServiceOptions
): Promise<AttemptView | null> {
  return await db.transaction(async (tx) => {
    const now = await getServerNow(tx, opts?.clock);
    const active = await reconcileUserOverdueAttemptTx(tx, userId, now);
    if (!active) {
      return null;
    }
    return await buildAttemptViewTx(tx, active, now);
  });
}

export async function getAttemptById(
  db: AppDatabase,
  params: { userId: string; attemptId: string },
  opts?: AttemptServiceOptions
): Promise<AttemptView> {
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(attempt)
      .where(eq(attempt.id, params.attemptId))
      .for("update")
      .limit(1);

    if (!existing || existing.userId !== params.userId) {
      throw new ServiceError(404, "NOT_FOUND", "Sesi tryout tidak ditemukan.");
    }

    const now = await getServerNow(tx, opts?.clock);

    let current = existing;
    if (
      current.status === "IN_PROGRESS" &&
      now.getTime() >= current.deadlineAt.getTime()
    ) {
      current = await finalizeAttemptTx(
        tx,
        current,
        "TIME_EXPIRED",
        current.deadlineAt,
        now
      );
    }

    return await buildAttemptViewTx(tx, current, now);
  });
}

export async function saveAnswer(
  db: AppDatabase,
  input: SaveAnswerInput,
  opts?: AttemptServiceOptions
): Promise<SaveAnswerResult> {
  const scope = `save_answer:${input.attemptId}:${input.questionId}`;
  const requestHash = hashPayload({
    attemptId: input.attemptId,
    questionId: input.questionId,
    selectedOptionKey: input.selectedOptionKey,
    isFlagged: input.isFlagged,
    expectedItemRevision: input.expectedItemRevision,
  });

  type TxOutcome =
    | { kind: "ok"; result: SaveAnswerResult }
    | { kind: "throw"; error: ServiceError };

  const outcome: TxOutcome = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(attempt)
      .where(eq(attempt.id, input.attemptId))
      .for("update")
      .limit(1);

    if (!existing || existing.userId !== input.userId) {
      return {
        kind: "throw",
        error: new ServiceError(
          404,
          "NOT_FOUND",
          "Sesi tryout tidak ditemukan."
        ),
      };
    }

    const now = await getServerNow(tx, opts?.clock);

    const existingReceipt = await getIdempotencyReceipt(
      tx,
      input.userId,
      scope,
      input.idempotencyKey
    );
    if (existingReceipt) {
      if (existingReceipt.requestHash !== requestHash) {
        return {
          kind: "throw",
          error: new ServiceError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "Idempotency-Key telah digunakan untuk permintaan berbeda."
          ),
        };
      }
      const replayed = existingReceipt.responseJson as SaveAnswerResult;
      return {
        kind: "ok",
        result: {
          ...replayed,
          serverNow: now.toISOString(),
        },
      };
    }

    if (existing.status === "COMPLETED") {
      return {
        kind: "throw",
        error: new ServiceError(
          409,
          "ATTEMPT_COMPLETED",
          "Sesi tryout telah selesai.",
          {
            attemptId: existing.id,
            resultId: existing.id,
            reason: existing.finishReason,
            completedAt: existing.completedAt?.toISOString() ?? null,
          }
        ),
      };
    }

    if (now.getTime() >= existing.deadlineAt.getTime()) {
      const completed = await finalizeAttemptTx(
        tx,
        existing,
        "TIME_EXPIRED",
        existing.deadlineAt,
        now
      );
      return {
        kind: "throw",
        error: new ServiceError(
          409,
          "ATTEMPT_COMPLETED",
          "Waktu tryout telah habis.",
          {
            attemptId: completed.id,
            resultId: completed.id,
            reason: completed.finishReason,
            completedAt: completed.completedAt?.toISOString() ?? null,
          }
        ),
      };
    }

    // Validate question belongs to this attempt's package_version
    const [pkgItem] = await tx
      .select({ questionId: packageItem.questionId })
      .from(packageItem)
      .where(
        and(
          eq(packageItem.packageVersionId, existing.packageVersionId),
          eq(packageItem.questionId, input.questionId)
        )
      )
      .limit(1);

    if (!pkgItem) {
      return {
        kind: "throw",
        error: new ServiceError(
          422,
          "INVALID_SELECTION",
          "Soal tidak terdaftar pada paket tryout ini."
        ),
      };
    }

    if (input.selectedOptionKey !== null) {
      const [validOpt] = await tx
        .select({ optionKey: questionOption.optionKey })
        .from(questionOption)
        .where(
          and(
            eq(questionOption.questionId, input.questionId),
            eq(questionOption.optionKey, input.selectedOptionKey)
          )
        )
        .limit(1);

      if (!validOpt) {
        return {
          kind: "throw",
          error: new ServiceError(
            422,
            "INVALID_SELECTION",
            "Pilihan jawaban tidak valid."
          ),
        };
      }
    }

    const [existingAnswer] = await tx
      .select()
      .from(attemptAnswer)
      .where(
        and(
          eq(attemptAnswer.attemptId, existing.id),
          eq(attemptAnswer.questionId, input.questionId)
        )
      )
      .for("update")
      .limit(1);

    const currentItemRevision = existingAnswer?.itemRevision ?? 0;
    if (input.expectedItemRevision !== currentItemRevision) {
      return {
        kind: "throw",
        error: new ServiceError(
          409,
          "ITEM_REVISION_CONFLICT",
          "Jawaban pada soal ini telah diperbarui di sesi atau perangkat lain.",
          {
            selectedOptionKey: existingAnswer?.selectedOptionKey ?? null,
            isFlagged: existingAnswer?.isFlagged ?? false,
            itemRevision: currentItemRevision,
            attemptRevision: existing.attemptRevision,
            serverNow: now.toISOString(),
          }
        ),
      };
    }

    const nextItemRevision = currentItemRevision + 1;
    const nextAttemptRevision = existing.attemptRevision + 1;

    await tx
      .insert(attemptAnswer)
      .values({
        attemptId: existing.id,
        packageVersionId: existing.packageVersionId,
        questionId: input.questionId,
        selectedOptionKey: input.selectedOptionKey,
        isFlagged: input.isFlagged,
        itemRevision: nextItemRevision,
        savedAt: now,
      })
      .onConflictDoUpdate({
        target: [attemptAnswer.attemptId, attemptAnswer.questionId],
        set: {
          selectedOptionKey: input.selectedOptionKey,
          isFlagged: input.isFlagged,
          itemRevision: nextItemRevision,
          savedAt: now,
        },
      });

    await tx
      .update(attempt)
      .set({ attemptRevision: nextAttemptRevision })
      .where(eq(attempt.id, existing.id));

    const result: SaveAnswerResult = {
      questionId: input.questionId,
      selectedOptionKey: input.selectedOptionKey,
      isFlagged: input.isFlagged,
      itemRevision: nextItemRevision,
      attemptRevision: nextAttemptRevision,
      serverNow: now.toISOString(),
    };

    await storeIdempotencyReceipt(tx, {
      userId: input.userId,
      scope,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      statusCode: 200,
      responseJson: result,
    });

    return { kind: "ok", result };
  });

  if (outcome.kind === "throw") {
    throw outcome.error;
  }
  return outcome.result;
}

export async function submitAttempt(
  db: AppDatabase,
  input: SubmitAttemptInput,
  opts?: AttemptServiceOptions
): Promise<SubmitAttemptResult> {
  const scope = `submit_attempt:${input.attemptId}`;
  const requestHash = hashPayload({
    attemptId: input.attemptId,
    expectedAttemptRevision: input.expectedAttemptRevision,
  });

  type TxOutcome =
    | { kind: "ok"; result: SubmitAttemptResult }
    | { kind: "throw"; error: ServiceError };

  const outcome: TxOutcome = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(attempt)
      .where(eq(attempt.id, input.attemptId))
      .for("update")
      .limit(1);

    if (!existing || existing.userId !== input.userId) {
      return {
        kind: "throw",
        error: new ServiceError(
          404,
          "NOT_FOUND",
          "Sesi tryout tidak ditemukan."
        ),
      };
    }

    const now = await getServerNow(tx, opts?.clock);

    const existingReceipt = await getIdempotencyReceipt(
      tx,
      input.userId,
      scope,
      input.idempotencyKey
    );
    if (existingReceipt) {
      if (existingReceipt.requestHash !== requestHash) {
        return {
          kind: "throw",
          error: new ServiceError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "Idempotency-Key telah digunakan untuk permintaan berbeda."
          ),
        };
      }
      return {
        kind: "ok",
        result: existingReceipt.responseJson as SubmitAttemptResult,
      };
    }

    if (existing.status === "COMPLETED") {
      const canonical: SubmitAttemptResult = {
        attemptId: existing.id,
        resultId: existing.id,
        state: "COMPLETED",
        reason:
          existing.finishReason === "TIME_EXPIRED" ? "TIME_EXPIRED" : "MANUAL",
        completedAt: (existing.completedAt ?? existing.deadlineAt).toISOString(),
      };
      await storeIdempotencyReceipt(tx, {
        userId: input.userId,
        scope,
        idempotencyKey: input.idempotencyKey,
        requestHash,
        statusCode: 200,
        responseJson: canonical,
      });
      return { kind: "ok", result: canonical };
    }

    if (now.getTime() >= existing.deadlineAt.getTime()) {
      const completed = await finalizeAttemptTx(
        tx,
        existing,
        "TIME_EXPIRED",
        existing.deadlineAt,
        now
      );
      const canonical: SubmitAttemptResult = {
        attemptId: completed.id,
        resultId: completed.id,
        state: "COMPLETED",
        reason: "TIME_EXPIRED",
        completedAt: (completed.completedAt ?? completed.deadlineAt).toISOString(),
      };
      await storeIdempotencyReceipt(tx, {
        userId: input.userId,
        scope,
        idempotencyKey: input.idempotencyKey,
        requestHash,
        statusCode: 200,
        responseJson: canonical,
      });
      return { kind: "ok", result: canonical };
    }

    if (input.expectedAttemptRevision !== existing.attemptRevision) {
      return {
        kind: "throw",
        error: new ServiceError(
          409,
          "ATTEMPT_REVISION_CONFLICT",
          "Revisi sesi tryout telah berubah.",
          {
            attemptRevision: existing.attemptRevision,
            serverNow: now.toISOString(),
          }
        ),
      };
    }

    const completed = await finalizeAttemptTx(
      tx,
      existing,
      "MANUAL",
      now,
      now
    );

    const canonical: SubmitAttemptResult = {
      attemptId: completed.id,
      resultId: completed.id,
      state: "COMPLETED",
      reason: "MANUAL",
      completedAt: (completed.completedAt ?? now).toISOString(),
    };

    await storeIdempotencyReceipt(tx, {
      userId: input.userId,
      scope,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      statusCode: 200,
      responseJson: canonical,
    });

    return { kind: "ok", result: canonical };
  });

  if (outcome.kind === "throw") {
    throw outcome.error;
  }
  log.info("attempt.submitted", {
    attemptId: outcome.result.attemptId,
    reason: outcome.result.reason,
  });
  return outcome.result;
}

export async function sweepExpiredAttempts(
  db: AppDatabase,
  options: { batchSize?: number; clock?: ClockFn } = {}
): Promise<number> {
  const batchSize = options.batchSize ?? 50;

  const finalized = await db.transaction(async (tx) => {
    const now = await getServerNow(tx, options.clock);

    const dueRows = await tx
      .select()
      .from(attempt)
      .where(
        and(
          eq(attempt.status, "IN_PROGRESS"),
          lte(attempt.deadlineAt, now)
        )
      )
      .orderBy(asc(attempt.deadlineAt), asc(attempt.id))
      .limit(batchSize)
      .for("update", { skipLocked: true });

    let finalizedCount = 0;
    for (const row of dueRows) {
      await finalizeAttemptTx(tx, row, "TIME_EXPIRED", row.deadlineAt, now);
      finalizedCount += 1;
    }

    return finalizedCount;
  });

  if (finalized > 0) {
    log.info("attempt.expired_sweep", { finalized });
  }
  return finalized;
}
