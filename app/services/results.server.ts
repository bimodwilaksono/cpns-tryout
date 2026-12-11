import { and, asc, desc, eq, inArray, lt, or } from "drizzle-orm";
import type { AppDatabase } from "~/db";
import {
  attempt,
  attemptItemResult,
  attemptSectionResult,
  packageVersion,
  questionOption,
  questionVersion,
  ruleProfile,
  user,
} from "~/db/schema";

export type SectionCode = "TWK" | "TIU" | "TKP";
export type AttemptStatus = "IN_PROGRESS" | "COMPLETED";
export type FinishReason = "MANUAL" | "TIME_EXPIRED";
export type AssessmentStatus = "MET" | "NOT_MET" | "NOT_APPLICABLE";
export type EvaluationMode = "static" | "dynamic_not_evaluable";
export type MathFormat = "plain" | "latex_inline";

export interface ResultSectionSummary {
  section: SectionCode;
  score: number;
  maxScore: number;
  threshold: number | null;
  thresholdMet: boolean | null;
  answeredCount: number;
  correctCount: number | null;
  wrongCount: number | null;
  blankCount: number;
}

export interface TopicBreakdownItem {
  section: SectionCode;
  topicCode: string;
  subtopicLabel: string;
  itemCount: number;
  answeredCount: number;
  correctCount: number | null;
  awardedPoints: number;
  maxPoints: number;
}

export interface ResultSummary {
  attemptId: string;
  shortId: string;
  participantName: string;
  participantEmail: string;
  packageKey: string;
  packageTitle: string;
  packageSemver: string;
  ruleProfileCode: string;
  ruleProfileLabel: string;
  regulationCode: string;
  evaluationMode: EvaluationMode;
  ruleNote: string | null;
  extendedTime: boolean;
  durationSeconds: number;
  startedAt: string;
  completedAt: string;
  finishReason: FinishReason;
  totalScore: number;
  maxTotalScore: number;
  totalThreshold: number | null;
  totalThresholdMet: boolean | null;
  assessment: AssessmentStatus;
  sections: ResultSectionSummary[];
  topicBreakdown: TopicBreakdownItem[];
}

export interface HistoryListItem {
  attemptId: string;
  shortId: string;
  packageKey: string;
  packageTitle: string;
  packageSemver: string;
  ruleProfileCode: string;
  ruleProfileLabel: string;
  status: AttemptStatus;
  isActive: boolean;
  extendedTime: boolean;
  durationSeconds: number;
  startedAt: string;
  deadlineAt: string;
  completedAt: string | null;
  finishReason: FinishReason | null;
  totalScore: number | null;
  maxTotalScore: number | null;
  totalThreshold: number | null;
  totalThresholdMet: boolean | null;
  assessment: AssessmentStatus | null;
  sections: ResultSectionSummary[];
}

export interface HistoryListResponse {
  items: HistoryListItem[];
  nextCursor: string | null;
}

export interface ReviewOption {
  key: string;
  text: string;
  imageAssetId: string | null;
  imageAltText: string | null;
  points: number;
}

export interface ReviewExplanation {
  summary: string;
  rationale: string;
  optionRationales: Record<string, string> | null;
  references: unknown[];
  images: unknown[];
}

export interface ReviewItem {
  questionId: string;
  position: number;
  section: SectionCode;
  topicCode: string;
  subtopicLabel: string;
  difficulty: string;
  mathFormat: MathFormat;
  stem: string;
  stemImages: unknown[];
  options: ReviewOption[];
  selectedOptionKey: string | null;
  isFlagged: boolean;
  awardedPoints: number;
  maxPoints: number;
  bestOptionKey: string;
  explanation: ReviewExplanation;
}

export interface ReviewResponse {
  attemptId: string;
  shortId: string;
  packageKey: string;
  packageTitle: string;
  packageSemver: string;
  completedAt: string;
  items: ReviewItem[];
}

export class ResultsServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ResultsServiceError";
    this.status = status;
    this.code = code;
  }
}

const SECTION_ORDER: readonly SectionCode[] = ["TWK", "TIU", "TKP"];
const SECTION_RANK: Record<SectionCode, number> = {
  TWK: 0,
  TIU: 1,
  TKP: 2,
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function toShortId(attemptId: string): string {
  return attemptId.slice(0, 8).toUpperCase();
}

function encodeCursor(startedAt: Date, id: string): string {
  const payload = JSON.stringify({
    startedAt: startedAt.toISOString(),
    id,
  });
  return Buffer.from(payload, "utf-8").toString("base64url");
}

function decodeCursor(cursor: string): { startedAt: Date; id: string } {
  if (!cursor || typeof cursor !== "string") {
    throw new ResultsServiceError(400, "INVALID_REQUEST", "Cursor tidak valid.");
  }

  // Reject characters outside base64 / base64url alphabet
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(cursor)) {
    throw new ResultsServiceError(400, "INVALID_REQUEST", "Cursor tidak valid.");
  }

  let parsed: unknown;
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf-8");
    parsed = JSON.parse(decoded);
  } catch {
    throw new ResultsServiceError(400, "INVALID_REQUEST", "Cursor tidak valid.");
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as { startedAt?: unknown }).startedAt !== "string" ||
    typeof (parsed as { id?: unknown }).id !== "string"
  ) {
    throw new ResultsServiceError(400, "INVALID_REQUEST", "Cursor tidak valid.");
  }

  const { startedAt, id } = parsed as { startedAt: string; id: string };
  const timestamp = Date.parse(startedAt);
  if (Number.isNaN(timestamp) || !isUuid(id)) {
    throw new ResultsServiceError(400, "INVALID_REQUEST", "Cursor tidak valid.");
  }

  return { startedAt: new Date(timestamp), id };
}

function sortSections(sections: ResultSectionSummary[]): ResultSectionSummary[] {
  return [...sections].sort(
    (a, b) => SECTION_RANK[a.section] - SECTION_RANK[b.section]
  );
}

export async function listUserResults(
  db: AppDatabase,
  params: {
    userId: string;
    cursor?: string | null;
    limit?: number;
  }
): Promise<HistoryListResponse> {
  const { userId, cursor, limit = 20 } = params;

  if (!Number.isFinite(limit) || limit < 1) {
    throw new ResultsServiceError(
      400,
      "INVALID_REQUEST",
      "Parameter limit tidak valid."
    );
  }
  const safeLimit = Math.min(Math.trunc(limit), 100);

  const decodedCursor =
    cursor !== undefined && cursor !== null && cursor !== ""
      ? decodeCursor(cursor)
      : null;

  const whereCondition = decodedCursor
    ? and(
        eq(attempt.userId, userId),
        or(
          lt(attempt.startedAt, decodedCursor.startedAt),
          and(
            eq(attempt.startedAt, decodedCursor.startedAt),
            lt(attempt.id, decodedCursor.id)
          )
        )
      )
    : eq(attempt.userId, userId);

  const rows = await db
    .select({
      attemptId: attempt.id,
      packageKey: packageVersion.packageKey,
      packageTitle: packageVersion.title,
      packageSemver: packageVersion.semver,
      ruleProfileCode: ruleProfile.code,
      ruleProfileLabel: ruleProfile.label,
      status: attempt.status,
      extendedTime: attempt.extendedTime,
      durationSeconds: attempt.durationSeconds,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt,
      completedAt: attempt.completedAt,
      finishReason: attempt.finishReason,
      totalScore: attempt.totalScore,
      maxTotalScore: attempt.maxTotalScore,
      totalThreshold: attempt.totalThreshold,
      totalThresholdMet: attempt.totalThresholdMet,
      assessment: attempt.assessment,
    })
    .from(attempt)
    .innerJoin(packageVersion, eq(attempt.packageVersionId, packageVersion.id))
    .innerJoin(ruleProfile, eq(attempt.ruleProfileId, ruleProfile.id))
    .where(whereCondition)
    .orderBy(desc(attempt.startedAt), desc(attempt.id))
    .limit(safeLimit + 1);

  const hasMore = rows.length > safeLimit;
  const pageRows = hasMore ? rows.slice(0, safeLimit) : rows;

  const attemptIds = pageRows.map((r) => r.attemptId);
  const sectionsByAttempt = new Map<string, ResultSectionSummary[]>();

  if (attemptIds.length > 0) {
    const sectionRows = await db
      .select({
        attemptId: attemptSectionResult.attemptId,
        section: attemptSectionResult.section,
        score: attemptSectionResult.score,
        maxScore: attemptSectionResult.maxScore,
        threshold: attemptSectionResult.threshold,
        thresholdMet: attemptSectionResult.thresholdMet,
        answeredCount: attemptSectionResult.answeredCount,
        correctCount: attemptSectionResult.correctCount,
        wrongCount: attemptSectionResult.wrongCount,
        blankCount: attemptSectionResult.blankCount,
      })
      .from(attemptSectionResult)
      .where(inArray(attemptSectionResult.attemptId, attemptIds));

    for (const s of sectionRows) {
      const list = sectionsByAttempt.get(s.attemptId) ?? [];
      list.push({
        section: s.section as SectionCode,
        score: s.score,
        maxScore: s.maxScore,
        threshold: s.threshold,
        thresholdMet: s.thresholdMet,
        answeredCount: s.answeredCount,
        correctCount: s.correctCount,
        wrongCount: s.wrongCount,
        blankCount: s.blankCount,
      });
      sectionsByAttempt.set(s.attemptId, list);
    }
  }

  const items: HistoryListItem[] = pageRows.map((r) => ({
    attemptId: r.attemptId,
    shortId: toShortId(r.attemptId),
    packageKey: r.packageKey,
    packageTitle: r.packageTitle,
    packageSemver: r.packageSemver,
    ruleProfileCode: r.ruleProfileCode,
    ruleProfileLabel: r.ruleProfileLabel,
    status: r.status as AttemptStatus,
    isActive: r.status === "IN_PROGRESS",
    extendedTime: r.extendedTime,
    durationSeconds: r.durationSeconds,
    startedAt: r.startedAt.toISOString(),
    deadlineAt: r.deadlineAt.toISOString(),
    completedAt: r.completedAt ? r.completedAt.toISOString() : null,
    finishReason: (r.finishReason as FinishReason | null) ?? null,
    totalScore: r.totalScore,
    maxTotalScore: r.maxTotalScore,
    totalThreshold: r.totalThreshold,
    totalThresholdMet: r.totalThresholdMet,
    assessment: (r.assessment as AssessmentStatus | null) ?? null,
    sections: sortSections(sectionsByAttempt.get(r.attemptId) ?? []),
  }));

  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeCursor(lastRow.startedAt, lastRow.attemptId) : null;

  return { items, nextCursor };
}

export async function getResultSummary(
  db: AppDatabase,
  params: {
    userId: string;
    attemptId: string;
  }
): Promise<ResultSummary | null> {
  const { userId, attemptId } = params;
  if (!isUuid(attemptId)) {
    return null;
  }

  const [row] = await db
    .select({
      attemptId: attempt.id,
      participantName: user.name,
      participantEmail: user.email,
      packageKey: packageVersion.packageKey,
      packageTitle: packageVersion.title,
      packageSemver: packageVersion.semver,
      regulationCode: packageVersion.regulationCode,
      ruleProfileCode: ruleProfile.code,
      ruleProfileLabel: ruleProfile.label,
      evaluationMode: ruleProfile.evaluationMode,
      ruleNote: ruleProfile.note,
      extendedTime: attempt.extendedTime,
      durationSeconds: attempt.durationSeconds,
      startedAt: attempt.startedAt,
      completedAt: attempt.completedAt,
      finishReason: attempt.finishReason,
      totalScore: attempt.totalScore,
      maxTotalScore: attempt.maxTotalScore,
      totalThreshold: attempt.totalThreshold,
      totalThresholdMet: attempt.totalThresholdMet,
      assessment: attempt.assessment,
    })
    .from(attempt)
    .innerJoin(user, eq(attempt.userId, user.id))
    .innerJoin(packageVersion, eq(attempt.packageVersionId, packageVersion.id))
    .innerJoin(ruleProfile, eq(attempt.ruleProfileId, ruleProfile.id))
    .where(
      and(
        eq(attempt.id, attemptId),
        eq(attempt.userId, userId),
        eq(attempt.status, "COMPLETED")
      )
    )
    .limit(1);

  if (!row || !row.completedAt || !row.finishReason || !row.assessment) {
    return null;
  }

  const sectionRows = await db
    .select({
      section: attemptSectionResult.section,
      score: attemptSectionResult.score,
      maxScore: attemptSectionResult.maxScore,
      threshold: attemptSectionResult.threshold,
      thresholdMet: attemptSectionResult.thresholdMet,
      answeredCount: attemptSectionResult.answeredCount,
      correctCount: attemptSectionResult.correctCount,
      wrongCount: attemptSectionResult.wrongCount,
      blankCount: attemptSectionResult.blankCount,
    })
    .from(attemptSectionResult)
    .where(eq(attemptSectionResult.attemptId, attemptId));

  const sections = sortSections(
    sectionRows.map((s) => ({
      section: s.section as SectionCode,
      score: s.score,
      maxScore: s.maxScore,
      threshold: s.threshold,
      thresholdMet: s.thresholdMet,
      answeredCount: s.answeredCount,
      correctCount: s.correctCount,
      wrongCount: s.wrongCount,
      blankCount: s.blankCount,
    }))
  );

  // Aggregate per-subtopic breakdown from frozen attempt_item_result + pinned question_version
  const itemRows = await db
    .select({
      questionId: attemptItemResult.questionId,
      position: attemptItemResult.position,
      section: attemptItemResult.section,
      selectedOptionKey: attemptItemResult.selectedOptionKey,
      awardedPoints: attemptItemResult.awardedPoints,
      topicCode: questionVersion.topicCode,
      subtopicLabel: questionVersion.subtopicLabel,
    })
    .from(attemptItemResult)
    .innerJoin(
      questionVersion,
      eq(attemptItemResult.questionId, questionVersion.id)
    )
    .where(eq(attemptItemResult.attemptId, attemptId))
    .orderBy(asc(attemptItemResult.position));

  const maxPointsByQuestion = new Map<string, number>();
  if (itemRows.length > 0) {
    const qIds = itemRows.map((i) => i.questionId);
    const optRows = await db
      .select({
        questionId: questionOption.questionId,
        points: questionOption.points,
      })
      .from(questionOption)
      .where(inArray(questionOption.questionId, qIds));

    for (const o of optRows) {
      const current = maxPointsByQuestion.get(o.questionId) ?? 0;
      if (o.points > current) {
        maxPointsByQuestion.set(o.questionId, o.points);
      }
    }
  }

  const topicMap = new Map<string, TopicBreakdownItem>();
  for (const item of itemRows) {
    const section = item.section as SectionCode;
    const key = `${section}::${item.topicCode}::${item.subtopicLabel}`;
    const itemMax = maxPointsByQuestion.get(item.questionId) ?? 0;
    const isAnswered = item.selectedOptionKey !== null;
    const isCorrect =
      section !== "TKP" && itemMax > 0 && item.awardedPoints === itemMax;

    const existing = topicMap.get(key);
    if (existing) {
      existing.itemCount += 1;
      existing.answeredCount += isAnswered ? 1 : 0;
      if (existing.correctCount !== null) {
        existing.correctCount += isCorrect ? 1 : 0;
      }
      existing.awardedPoints += item.awardedPoints;
      existing.maxPoints += itemMax;
    } else {
      topicMap.set(key, {
        section,
        topicCode: item.topicCode,
        subtopicLabel: item.subtopicLabel,
        itemCount: 1,
        answeredCount: isAnswered ? 1 : 0,
        correctCount: section === "TKP" ? null : isCorrect ? 1 : 0,
        awardedPoints: item.awardedPoints,
        maxPoints: itemMax,
      });
    }
  }

  const topicBreakdown = [...topicMap.values()].sort(
    (a, b) => SECTION_RANK[a.section] - SECTION_RANK[b.section]
  );

  return {
    attemptId: row.attemptId,
    shortId: toShortId(row.attemptId),
    participantName: row.participantName,
    participantEmail: row.participantEmail,
    packageKey: row.packageKey,
    packageTitle: row.packageTitle,
    packageSemver: row.packageSemver,
    ruleProfileCode: row.ruleProfileCode,
    ruleProfileLabel: row.ruleProfileLabel,
    regulationCode: row.regulationCode,
    evaluationMode: row.evaluationMode as EvaluationMode,
    ruleNote: row.ruleNote,
    extendedTime: row.extendedTime,
    durationSeconds: row.durationSeconds,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt.toISOString(),
    finishReason: row.finishReason as FinishReason,
    totalScore: row.totalScore ?? 0,
    maxTotalScore: row.maxTotalScore ?? 0,
    totalThreshold: row.totalThreshold,
    totalThresholdMet: row.totalThresholdMet,
    assessment: row.assessment as AssessmentStatus,
    sections,
    topicBreakdown,
  };
}

export async function getResultReview(
  db: AppDatabase,
  params: {
    userId: string;
    attemptId: string;
  }
): Promise<ReviewResponse | null> {
  const { userId, attemptId } = params;
  if (!isUuid(attemptId)) {
    return null;
  }

  const [attemptRow] = await db
    .select({
      attemptId: attempt.id,
      packageKey: packageVersion.packageKey,
      packageTitle: packageVersion.title,
      packageSemver: packageVersion.semver,
      completedAt: attempt.completedAt,
    })
    .from(attempt)
    .innerJoin(packageVersion, eq(attempt.packageVersionId, packageVersion.id))
    .where(
      and(
        eq(attempt.id, attemptId),
        eq(attempt.userId, userId),
        eq(attempt.status, "COMPLETED")
      )
    )
    .limit(1);

  if (!attemptRow || !attemptRow.completedAt) {
    return null;
  }

  const itemRows = await db
    .select({
      questionId: attemptItemResult.questionId,
      position: attemptItemResult.position,
      section: attemptItemResult.section,
      selectedOptionKey: attemptItemResult.selectedOptionKey,
      isFlagged: attemptItemResult.isFlagged,
      awardedPoints: attemptItemResult.awardedPoints,
      topicCode: questionVersion.topicCode,
      subtopicLabel: questionVersion.subtopicLabel,
      difficulty: questionVersion.difficulty,
      mathFormat: questionVersion.mathFormat,
      stem: questionVersion.stem,
      stemImagesJson: questionVersion.stemImagesJson,
      explanationSummary: questionVersion.explanationSummary,
      explanationRationale: questionVersion.explanationRationale,
      optionRationalesJson: questionVersion.optionRationalesJson,
      explanationReferencesJson: questionVersion.explanationReferencesJson,
      explanationImagesJson: questionVersion.explanationImagesJson,
    })
    .from(attemptItemResult)
    .innerJoin(
      questionVersion,
      eq(attemptItemResult.questionId, questionVersion.id)
    )
    .where(eq(attemptItemResult.attemptId, attemptId))
    .orderBy(asc(attemptItemResult.position));

  const optionsByQuestion = new Map<string, ReviewOption[]>();
  if (itemRows.length > 0) {
    const qIds = itemRows.map((i) => i.questionId);
    const optRows = await db
      .select({
        questionId: questionOption.questionId,
        position: questionOption.position,
        optionKey: questionOption.optionKey,
        body: questionOption.body,
        imageAssetId: questionOption.imageAssetId,
        imageAltText: questionOption.imageAltText,
        points: questionOption.points,
      })
      .from(questionOption)
      .where(inArray(questionOption.questionId, qIds))
      .orderBy(asc(questionOption.questionId), asc(questionOption.position));

    for (const o of optRows) {
      const list = optionsByQuestion.get(o.questionId) ?? [];
      list.push({
        key: o.optionKey,
        text: o.body,
        imageAssetId: o.imageAssetId,
        imageAltText: o.imageAltText,
        points: o.points,
      });
      optionsByQuestion.set(o.questionId, list);
    }
  }

  const items: ReviewItem[] = itemRows.map((row) => {
    const options = optionsByQuestion.get(row.questionId) ?? [];
    let maxPoints = 0;
    let bestOptionKey = options[0]?.key ?? "A";
    for (const opt of options) {
      if (opt.points > maxPoints) {
        maxPoints = opt.points;
        bestOptionKey = opt.key;
      }
    }

    const stemImages = Array.isArray(row.stemImagesJson)
      ? row.stemImagesJson
      : [];
    const references = Array.isArray(row.explanationReferencesJson)
      ? row.explanationReferencesJson
      : [];
    const images = Array.isArray(row.explanationImagesJson)
      ? row.explanationImagesJson
      : [];
    const optionRationales =
      row.optionRationalesJson &&
      typeof row.optionRationalesJson === "object" &&
      !Array.isArray(row.optionRationalesJson)
        ? (row.optionRationalesJson as Record<string, string>)
        : null;

    return {
      questionId: row.questionId,
      position: row.position,
      section: row.section as SectionCode,
      topicCode: row.topicCode,
      subtopicLabel: row.subtopicLabel,
      difficulty: row.difficulty,
      mathFormat: row.mathFormat as MathFormat,
      stem: row.stem,
      stemImages,
      options,
      selectedOptionKey: row.selectedOptionKey,
      isFlagged: row.isFlagged,
      awardedPoints: row.awardedPoints,
      maxPoints,
      bestOptionKey,
      explanation: {
        summary: row.explanationSummary,
        rationale: row.explanationRationale,
        optionRationales,
        references,
        images,
      },
    };
  });

  return {
    attemptId: attemptRow.attemptId,
    shortId: toShortId(attemptRow.attemptId),
    packageKey: attemptRow.packageKey,
    packageTitle: attemptRow.packageTitle,
    packageSemver: attemptRow.packageSemver,
    completedAt: attemptRow.completedAt.toISOString(),
    items,
  };
}
