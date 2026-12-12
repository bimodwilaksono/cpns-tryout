import crypto from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "~/db";
import {
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
  ruleProfile,
  ruleSection,
} from "~/db/schema";
import type {
  ListPublishedPackagesResult,
  PublishedPackageSummary,
  RuleProfileSummary,
} from "~/services/attempts.server";
import { ServiceError } from "~/services/errors.server";
import {
  evaluateAttemptScores,
  type EvaluationMode,
  type ScoreMode,
  type SectionCode,
} from "~/services/scoring.server";
import {
  serializeActiveAttempt,
  type ActiveAttemptView,
} from "~/services/serializers.server";
import type {
  FinishReason,
  MathFormat,
  ResultSectionSummary,
  ResultSummary,
  ReviewItem,
  ReviewResponse,
  TopicBreakdownItem,
} from "~/services/results.server";

interface GuestImageAsset {
  assetId: string;
  path: string;
  mimeType: string;
  width: number;
  height: number;
  altText: string;
  caption: string | null;
}

export const GUEST_COOKIE_NAME = "tryout_guest";

/**
 * Guest preview limits: exposes a small representative subset of each section
 * (including a TIU Figural SVG) so guests experience the full UI without
 * exposing the full 110-question curated bank.
 */
export const GUEST_PREVIEW_QUOTAS: Record<SectionCode, number> = {
  TWK: 4,
  TIU: 5,
  TKP: 6,
};
export const GUEST_PREVIEW_TOTAL_ITEMS =
  GUEST_PREVIEW_QUOTAS.TWK +
  GUEST_PREVIEW_QUOTAS.TIU +
  GUEST_PREVIEW_QUOTAS.TKP; // 15
export const GUEST_PREVIEW_STANDARD_SECONDS = 15 * 60; // 15 minutes
export const GUEST_PREVIEW_EXTENDED_SECONDS = 20 * 60; // 20 minutes

function getGuestSigningSecret(): string {
  return (
    process.env.BETTER_AUTH_SECRET ||
    "dev-only-secret-change-in-production-32chars"
  );
}

export function isGuestRequest(request: Request): boolean {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return false;
  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === GUEST_COOKIE_NAME && rest.join("=") === "1") {
      return true;
    }
  }
  return false;
}

export function createGuestCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  // Session-only cookie (no Max-Age/Expires)
  return `${GUEST_COOKIE_NAME}=1; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

export function clearGuestCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${GUEST_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export interface GuestAttemptTokenPayload {
  v: 1;
  packageVersionId: string;
  packageKey: string;
  ruleProfileId: string;
  ruleProfileCode: string;
  extendedTime: boolean;
  durationSeconds: number;
  questionIds: string[];
  startedAt: string;
  deadlineAt: string;
}

export function signGuestToken(payload: GuestAttemptTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf-8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", getGuestSigningSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifyGuestToken(token: string): GuestAttemptTokenPayload {
  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new ServiceError(
      400,
      "INVALID_GUEST_TOKEN",
      "Token sesi tamu tidak valid."
    );
  }
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getGuestSigningSecret())
    .update(body)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf-8");
  const expBuf = Buffer.from(expectedSig, "utf-8");
  if (
    sigBuf.length !== expBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expBuf)
  ) {
    throw new ServiceError(
      400,
      "INVALID_GUEST_TOKEN",
      "Token sesi tamu tidak valid."
    );
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf-8")
    ) as GuestAttemptTokenPayload;
    if (
      parsed.v !== 1 ||
      typeof parsed.packageVersionId !== "string" ||
      typeof parsed.ruleProfileId !== "string" ||
      typeof parsed.startedAt !== "string" ||
      typeof parsed.deadlineAt !== "string" ||
      typeof parsed.durationSeconds !== "number" ||
      !Array.isArray(parsed.questionIds) ||
      parsed.questionIds.length === 0 ||
      parsed.questionIds.length > GUEST_PREVIEW_TOTAL_ITEMS
    ) {
      throw new Error("Malformed payload");
    }
    return parsed;
  } catch {
    throw new ServiceError(
      400,
      "INVALID_GUEST_TOKEN",
      "Token sesi tamu tidak valid."
    );
  }
}

export interface GuestAnswerInput {
  questionId: string;
  selectedOptionKey: "A" | "B" | "C" | "D" | "E" | null;
  isFlagged?: boolean;
}

/**
 * Deterministically picks up to GUEST_PREVIEW_QUOTAS per section (4 TWK, 5 TIU
 * including at least 1 figural item with an SVG if available, 6 TKP).
 * Works cleanly for both 110-item packages and smaller synthetic fixtures.
 */
function selectGuestPreviewItems<
  T extends { questionId: string; section: string; stemImagesJson: unknown },
>(allItems: T[]): T[] {
  const twk = allItems
    .filter((i) => i.section === "TWK")
    .slice(0, GUEST_PREVIEW_QUOTAS.TWK);

  const allTiu = allItems.filter((i) => i.section === "TIU");
  const figuralTiu = allTiu.find(
    (i) => Array.isArray(i.stemImagesJson) && i.stemImagesJson.length > 0
  );
  const tiuLimit = GUEST_PREVIEW_QUOTAS.TIU;
  let tiu: T[];
  if (figuralTiu && allTiu.length > tiuLimit) {
    const nonFigural = allTiu
      .filter((i) => i.questionId !== figuralTiu.questionId)
      .slice(0, tiuLimit - 1);
    tiu = [...nonFigural, figuralTiu];
  } else {
    tiu = allTiu.slice(0, tiuLimit);
  }

  const tkp = allItems
    .filter((i) => i.section === "TKP")
    .slice(0, GUEST_PREVIEW_QUOTAS.TKP);

  return [...twk, ...tiu, ...tkp];
}

export async function listPublishedPackagesForGuest(
  db: AppDatabase
): Promise<ListPublishedPackagesResult> {
  const publishedRows = await db
    .select()
    .from(packageVersion)
    .where(eq(packageVersion.status, "published"))
    .orderBy(desc(packageVersion.publishedAt), desc(packageVersion.createdAt));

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
  const pkgIds = latestPackages.map((p) => p.id);

  const sectionCountsByPkg = new Map<string, Record<SectionCode, number>>();
  for (const id of pkgIds) {
    sectionCountsByPkg.set(id, { TWK: 0, TIU: 0, TKP: 0 });
  }

  if (pkgIds.length > 0) {
    const itemRows = await db
      .select({
        packageVersionId: packageItem.packageVersionId,
        section: questionVersion.section,
      })
      .from(packageItem)
      .innerJoin(questionVersion, eq(packageItem.questionId, questionVersion.id))
      .where(inArray(packageItem.packageVersionId, pkgIds));

    for (const row of itemRows) {
      const counts = sectionCountsByPkg.get(row.packageVersionId);
      const sec = row.section as SectionCode;
      if (counts && sec in counts) {
        counts[sec] += 1;
      }
    }
  }

  const packages: PublishedPackageSummary[] = latestPackages.map((pkg) => {
    const rawCounts = sectionCountsByPkg.get(pkg.id) ?? {
      TWK: 0,
      TIU: 0,
      TKP: 0,
    };
    const guestCounts: Record<SectionCode, number> = {
      TWK: Math.min(rawCounts.TWK, GUEST_PREVIEW_QUOTAS.TWK),
      TIU: Math.min(rawCounts.TIU, GUEST_PREVIEW_QUOTAS.TIU),
      TKP: Math.min(rawCounts.TKP, GUEST_PREVIEW_QUOTAS.TKP),
    };
    return {
      packageKey: pkg.packageKey,
      packageVersionId: pkg.id,
      semver: pkg.semver,
      title: pkg.title,
      description: pkg.description,
      examYear: pkg.examYear,
      regulationCode: pkg.regulationCode,
      publishedAt: pkg.publishedAt ? pkg.publishedAt.toISOString() : null,
      totalItems: guestCounts.TWK + guestCounts.TIU + guestCounts.TKP,
      sectionCounts: guestCounts,
    };
  });

  const allProfiles = await db
    .select()
    .from(ruleProfile)
    .where(eq(ruleProfile.examYear, 2026))
    .orderBy(asc(ruleProfile.code), desc(ruleProfile.revision));

  const latestProfilesByCode = new Map<string, typeof ruleProfile.$inferSelect>();
  for (const p of allProfiles) {
    if (!latestProfilesByCode.has(p.code)) {
      latestProfilesByCode.set(p.code, p);
    }
  }

  const orderedCodes = [
    "umum",
    "cumlaude",
    "diaspora",
    "disabilitas",
    "papua",
    "olahragawan",
  ];
  const latestProfiles = Array.from(latestProfilesByCode.values()).sort(
    (a, b) => {
      const ia = orderedCodes.indexOf(a.code);
      const ib = orderedCodes.indexOf(b.code);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.code.localeCompare(b.code);
    }
  );

  const profileIds = latestProfiles.map((p) => p.id);
  const allSections =
    profileIds.length > 0
      ? await db
          .select()
          .from(ruleSection)
          .where(inArray(ruleSection.profileId, profileIds))
      : [];

  const sectionsByProfile = new Map<string, typeof allSections>();
  for (const s of allSections) {
    const list = sectionsByProfile.get(s.profileId) ?? [];
    list.push(s);
    sectionsByProfile.set(s.profileId, list);
  }

  const ruleProfiles: RuleProfileSummary[] = latestProfiles.map((p) => ({
    id: p.id,
    examYear: p.examYear,
    code: p.code,
    revision: p.revision,
    label: p.label,
    evaluationMode: p.evaluationMode as EvaluationMode,
    standardDurationSeconds: GUEST_PREVIEW_STANDARD_SECONDS,
    extendedDurationSeconds: GUEST_PREVIEW_EXTENDED_SECONDS,
    totalMin: p.totalMin,
    authorityCode: p.authorityCode,
    authorityUrl: p.authorityUrl,
    note: p.note,
    sections: (sectionsByProfile.get(p.id) ?? []).map((s) => ({
      section: s.section as SectionCode,
      itemCount: Math.min(
        s.itemCount,
        GUEST_PREVIEW_QUOTAS[s.section as SectionCode] ?? s.itemCount
      ),
      scoreMode: s.scoreMode as ScoreMode,
      blankPoints: s.blankPoints,
      correctPoints: s.correctPoints,
      wrongPoints: s.wrongPoints,
      sectionMin: s.sectionMin,
    })),
  }));

  return {
    packages,
    ruleProfiles,
    activeAttempt: null,
    serverNow: new Date().toISOString(),
  };
}

export async function startGuestAttempt(
  db: AppDatabase,
  input: {
    packageKey: string;
    ruleProfileCode: string;
    extendedTime: boolean;
  }
): Promise<{ guestToken: string; attempt: ActiveAttemptView }> {
  const [pkg] = await db
    .select()
    .from(packageVersion)
    .where(
      and(
        eq(packageVersion.packageKey, input.packageKey),
        eq(packageVersion.status, "published")
      )
    )
    .orderBy(desc(packageVersion.publishedAt), desc(packageVersion.createdAt))
    .limit(1);

  if (!pkg) {
    throw new ServiceError(
      404,
      "PACKAGE_NOT_FOUND",
      "Paket tryout tidak ditemukan atau tidak tersedia."
    );
  }

  const [profile] = await db
    .select()
    .from(ruleProfile)
    .where(
      and(
        eq(ruleProfile.examYear, pkg.examYear),
        eq(ruleProfile.code, input.ruleProfileCode)
      )
    )
    .orderBy(desc(ruleProfile.revision))
    .limit(1);

  if (!profile) {
    throw new ServiceError(
      404,
      "RULE_PROFILE_NOT_FOUND",
      "Profil aturan ambang batas tidak ditemukan."
    );
  }

  const allPkgItems = await db
    .select({
      position: packageItem.position,
      questionId: packageItem.questionId,
      section: questionVersion.section,
      topicCode: questionVersion.topicCode,
      subtopicLabel: questionVersion.subtopicLabel,
      mathFormat: questionVersion.mathFormat,
      stem: questionVersion.stem,
      stemImagesJson: questionVersion.stemImagesJson,
    })
    .from(packageItem)
    .innerJoin(questionVersion, eq(packageItem.questionId, questionVersion.id))
    .where(eq(packageItem.packageVersionId, pkg.id))
    .orderBy(asc(packageItem.position));

  // Enforce strict Guest Mode preview subset (max 15 questions: 4 TWK, 5 TIU, 6 TKP)
  const previewItems = selectGuestPreviewItems(allPkgItems);
  const qIds = previewItems.map((i) => i.questionId);

  const options =
    qIds.length > 0
      ? await db
          .select({
            questionId: questionOption.questionId,
            position: questionOption.position,
            optionKey: questionOption.optionKey,
            body: questionOption.body,
            imageAssetId: questionOption.imageAssetId,
            imageAltText: questionOption.imageAltText,
          })
          .from(questionOption)
          .where(inArray(questionOption.questionId, qIds))
          .orderBy(asc(questionOption.position))
      : [];

  const optionsByQ = new Map<string, typeof options>();
  for (const opt of options) {
    const list = optionsByQ.get(opt.questionId) ?? [];
    list.push(opt);
    optionsByQ.set(opt.questionId, list);
  }

  const durationSeconds = input.extendedTime
    ? GUEST_PREVIEW_EXTENDED_SECONDS
    : GUEST_PREVIEW_STANDARD_SECONDS;
  const startedAt = new Date();
  const deadlineAt = new Date(startedAt.getTime() + durationSeconds * 1000);

  const guestToken = signGuestToken({
    v: 1,
    packageVersionId: pkg.id,
    packageKey: pkg.packageKey,
    ruleProfileId: profile.id,
    ruleProfileCode: profile.code,
    extendedTime: input.extendedTime,
    durationSeconds,
    questionIds: qIds,
    startedAt: startedAt.toISOString(),
    deadlineAt: deadlineAt.toISOString(),
  });

  const view = serializeActiveAttempt({
    attempt: {
      id: "tamu",
      packageVersionId: pkg.id,
      extendedTime: input.extendedTime,
      durationSeconds,
      status: "IN_PROGRESS",
      attemptRevision: 0,
      startedAt,
      deadlineAt,
      completedAt: null,
      finishReason: null,
    },
    packageVersion: {
      packageKey: pkg.packageKey,
      title: `${pkg.title} (Pratinjau Tamu)`,
    },
    ruleProfile: {
      code: profile.code,
      label: profile.label,
    },
    serverNow: startedAt,
    items: previewItems.map((item, idx) => ({
      id: item.questionId,
      position: idx + 1, // Contiguous 1..15 inside Guest Preview
      section: item.section as SectionCode,
      topicCode: item.topicCode,
      subtopicLabel: item.subtopicLabel,
      mathFormat: (item.mathFormat === "latex_inline"
        ? "latex_inline"
        : "plain") as MathFormat,
      stem: item.stem,
      stemImagesJson: item.stemImagesJson,
      options: (optionsByQ.get(item.questionId) ?? []).map((o) => ({
        position: o.position,
        optionKey: o.optionKey,
        body: o.body,
        imageAssetId: o.imageAssetId,
        imageAltText: o.imageAltText,
      })),
      selectedOptionKey: null,
      isFlagged: false,
      itemRevision: 0,
    })),
  }) as ActiveAttemptView;

  return { guestToken, attempt: view };
}

function parseImages(raw: unknown): GuestImageAsset[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is Record<string, unknown> => typeof v === "object" && v !== null)
    .map((e) => ({
      assetId: String(e.assetId ?? ""),
      path: String(e.path ?? ""),
      mimeType: String(e.mimeType ?? ""),
      width: Number(e.width ?? 0),
      height: Number(e.height ?? 0),
      altText: String(e.altText ?? ""),
      caption:
        e.caption === undefined || e.caption === null ? null : String(e.caption),
    }));
}

function parseReferences(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => String(v));
}

function parseOptionRationales(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export async function gradeGuestAttempt(
  db: AppDatabase,
  input: {
    guestToken: string;
    answers: GuestAnswerInput[];
    reason: FinishReason;
  }
): Promise<{ summary: ResultSummary; review: ReviewResponse }> {
  const token = verifyGuestToken(input.guestToken);

  const [pkg] = await db
    .select()
    .from(packageVersion)
    .where(eq(packageVersion.id, token.packageVersionId))
    .limit(1);

  if (!pkg) {
    throw new ServiceError(
      404,
      "PACKAGE_NOT_FOUND",
      "Paket tryout tidak ditemukan."
    );
  }

  const [profile] = await db
    .select()
    .from(ruleProfile)
    .where(eq(ruleProfile.id, token.ruleProfileId))
    .limit(1);

  if (!profile) {
    throw new ServiceError(
      404,
      "RULE_PROFILE_NOT_FOUND",
      "Profil aturan ambang batas tidak ditemukan."
    );
  }

  const ruleSections = await db
    .select()
    .from(ruleSection)
    .where(eq(ruleSection.profileId, profile.id));

  // Load ONLY the pinned preview questionIds signed inside guestToken
  const fetchedItems = await db
    .select({
      questionId: packageItem.questionId,
      section: questionVersion.section,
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
    .from(packageItem)
    .innerJoin(questionVersion, eq(packageItem.questionId, questionVersion.id))
    .where(
      and(
        eq(packageItem.packageVersionId, pkg.id),
        inArray(packageItem.questionId, token.questionIds)
      )
    );

  const byId = new Map(fetchedItems.map((i) => [i.questionId, i]));
  const orderedItems = token.questionIds
    .map((id) => byId.get(id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i));

  const qIds = orderedItems.map((i) => i.questionId);
  const allOptions =
    qIds.length > 0
      ? await db
          .select()
          .from(questionOption)
          .where(inArray(questionOption.questionId, qIds))
          .orderBy(asc(questionOption.position))
      : [];

  const optionsByQ = new Map<string, typeof allOptions>();
  for (const opt of allOptions) {
    const list = optionsByQ.get(opt.questionId) ?? [];
    list.push(opt);
    optionsByQ.set(opt.questionId, list);
  }

  const answerByQ = new Map<string, GuestAnswerInput>();
  for (const ans of input.answers) {
    answerByQ.set(ans.questionId, ans);
  }

  // Count actual items per section in this preview subset
  const previewCountBySec: Record<SectionCode, number> = {
    TWK: 0,
    TIU: 0,
    TKP: 0,
  };
  for (const item of orderedItems) {
    previewCountBySec[item.section as SectionCode] += 1;
  }

  // Official 110-question passing grades do not apply to a 15-question preview;
  // evaluate pure scores with dynamic_not_evaluable so threshold status is honest.
  const evaluated = evaluateAttemptScores({
    profile: {
      evaluationMode: "dynamic_not_evaluable",
      totalMin: null,
    },
    sections: ruleSections.map((s) => ({
      section: s.section as SectionCode,
      itemCount: previewCountBySec[s.section as SectionCode],
      scoreMode: s.scoreMode as ScoreMode,
      blankPoints: s.blankPoints,
      correctPoints: s.correctPoints,
      wrongPoints: s.wrongPoints,
      sectionMin: null,
      allowedTkpPoints: s.allowedTkpPoints,
    })),
    items: orderedItems.map((item, idx) => ({
      questionId: item.questionId,
      position: idx + 1,
      section: item.section as SectionCode,
      options: (optionsByQ.get(item.questionId) ?? []).map((o) => ({
        optionKey: o.optionKey,
        points: o.points,
      })),
    })),
    answers: orderedItems.map((item) => {
      const a = answerByQ.get(item.questionId);
      return {
        questionId: item.questionId,
        selectedOptionKey: a?.selectedOptionKey ?? null,
        isFlagged: Boolean(a?.isFlagged),
      };
    }),
  });

  const now = new Date();
  const deadlineDate = new Date(token.deadlineAt);
  const effectiveReason: FinishReason =
    now >= deadlineDate || input.reason === "TIME_EXPIRED"
      ? "TIME_EXPIRED"
      : "MANUAL";
  const completedAt =
    effectiveReason === "TIME_EXPIRED"
      ? deadlineDate.toISOString()
      : now.toISOString();

  const itemResultMap = new Map(
    evaluated.itemResults.map((it) => [it.questionId, it])
  );
  const topicMap = new Map<string, TopicBreakdownItem>();
  const reviewItems: ReviewItem[] = [];

  for (let idx = 0; idx < orderedItems.length; idx++) {
    const item = orderedItems[idx];
    const opts = optionsByQ.get(item.questionId) ?? [];
    const scored = itemResultMap.get(item.questionId);
    const awardedPoints = scored?.awardedPoints ?? 0;
    const selectedOptionKey = scored?.selectedOptionKey ?? null;
    const isFlagged = scored?.isFlagged ?? false;

    let maxPoints = 0;
    let bestOptionKey = "A";
    for (const o of opts) {
      if (o.points > maxPoints) {
        maxPoints = o.points;
        bestOptionKey = o.optionKey;
      }
    }

    const sec = item.section as SectionCode;
    const topicKey = `${sec}:${item.topicCode}`;
    const existingTopic = topicMap.get(topicKey) ?? {
      section: sec,
      topicCode: item.topicCode,
      subtopicLabel: item.subtopicLabel,
      itemCount: 0,
      answeredCount: 0,
      correctCount: sec === "TKP" ? null : 0,
      awardedPoints: 0,
      maxPoints: 0,
    };
    existingTopic.itemCount += 1;
    if (selectedOptionKey !== null) existingTopic.answeredCount += 1;
    if (sec !== "TKP" && awardedPoints === maxPoints && maxPoints > 0) {
      existingTopic.correctCount = (existingTopic.correctCount ?? 0) + 1;
    }
    existingTopic.awardedPoints += awardedPoints;
    existingTopic.maxPoints += maxPoints;
    topicMap.set(topicKey, existingTopic);

    reviewItems.push({
      questionId: item.questionId,
      position: idx + 1,
      section: sec,
      topicCode: item.topicCode,
      subtopicLabel: item.subtopicLabel,
      difficulty: item.difficulty,
      mathFormat: (item.mathFormat === "latex_inline"
        ? "latex_inline"
        : "plain") as MathFormat,
      stem: item.stem,
      stemImages: parseImages(item.stemImagesJson),
      options: opts.map((o) => ({
        key: o.optionKey,
        text: o.body,
        imageAssetId: o.imageAssetId,
        imageAltText: o.imageAltText,
        points: o.points,
      })),
      selectedOptionKey,
      isFlagged,
      awardedPoints,
      maxPoints,
      bestOptionKey,
      explanation: {
        summary: item.explanationSummary,
        rationale: item.explanationRationale,
        optionRationales: parseOptionRationales(item.optionRationalesJson),
        references: parseReferences(item.explanationReferencesJson),
        images: parseImages(item.explanationImagesJson),
      },
    });
  }

  const sectionOrder: SectionCode[] = ["TWK", "TIU", "TKP"];
  const orderedSections: ResultSectionSummary[] = sectionOrder
    .map((code) => evaluated.sectionResults.find((s) => s.section === code))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => ({
      section: s.section,
      score: s.score,
      maxScore: s.maxScore,
      threshold: null,
      thresholdMet: null,
      answeredCount: s.answeredCount,
      correctCount: s.correctCount,
      wrongCount: s.wrongCount,
      blankCount: s.blankCount,
    }));

  const previewTitle = `${pkg.title} (Pratinjau Mode Tamu · ${orderedItems.length} Soal)`;

  const summary: ResultSummary = {
    attemptId: "tamu",
    shortId: "TAMU",
    participantName: "Peserta Tamu",
    participantEmail: "Mode Tamu (tidak tersimpan)",
    packageKey: pkg.packageKey,
    packageTitle: previewTitle,
    packageSemver: pkg.semver,
    ruleProfileCode: profile.code,
    ruleProfileLabel: `${profile.label} (Pratinjau ${orderedItems.length} Soal)`,
    regulationCode: pkg.regulationCode,
    evaluationMode: "dynamic_not_evaluable",
    ruleNote: `Ini adalah pratinjau Mode Tamu (${orderedItems.length} dari 110 soal). Evaluasi nilai ambang batas resmi KepmenPANRB 674/2026 dan penyimpanan riwayat tersedia setelah Anda masuk ke akun.`,
    extendedTime: token.extendedTime,
    durationSeconds: token.durationSeconds,
    startedAt: token.startedAt,
    completedAt,
    finishReason: effectiveReason,
    totalScore: evaluated.totalScore,
    maxTotalScore: evaluated.maxTotalScore,
    totalThreshold: null,
    totalThresholdMet: null,
    assessment: "NOT_APPLICABLE",
    sections: orderedSections,
    topicBreakdown: Array.from(topicMap.values()),
  };

  return {
    summary,
    review: {
      attemptId: "tamu",
      shortId: "TAMU",
      packageKey: pkg.packageKey,
      packageTitle: previewTitle,
      packageSemver: pkg.semver,
      completedAt,
      items: reviewItems,
    },
  };
}
