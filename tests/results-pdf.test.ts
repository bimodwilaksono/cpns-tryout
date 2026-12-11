import crypto from "node:crypto";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PDFParse } from "pdf-parse";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type AppDatabase } from "../app/db";
import {
  attempt,
  attemptItemResult,
  attemptSectionResult,
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
  ruleProfile,
  user,
} from "../app/db/schema";
import { generateResultPdfBuffer } from "../app/services/pdf.server";
import {
  getResultReview,
  getResultSummary,
  listUserResults,
  ResultsServiceError,
} from "../app/services/results.server";
import { publishPackage } from "../scripts/publish-package";
import { seedRules2026 } from "../scripts/seed-rules-2026";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

const runId = crypto.randomUUID().slice(0, 8);
const USER_A_ID = `res-user-a-${runId}`;
const USER_B_ID = `res-user-b-${runId}`;
const PKG_KEY = `skd-2026-res-${runId}`;

function buildSyntheticPackagePayload(opts: {
  version: string;
  title: string;
  twkRevision: number;
  tiuRevision: number;
  tkpRevision: number;
  twkCorrectKey?: "A" | "B";
  tkpCPoints?: number;
  stemPrefix?: string;
  explanationPrefix?: string;
}) {
  const stemPrefix = opts.stemPrefix ?? "";
  const explanationPrefix = opts.explanationPrefix ?? "";
  const twkCorrectKey = opts.twkCorrectKey ?? "A";
  const tkpCPoints = opts.tkpCPoints ?? 4;

  const baseProvenance = {
    originType: "original_authored",
    sourceFile: null,
    sourceSha256: null,
    referenceNotes: "Slice 4A test fixture",
  };
  const baseEligibility = {
    status: "cleared_original",
    licenseBasis: "original_work",
    attributionRequired: false,
    attributionText: null,
    reviewedBy: "qa-system",
    reviewedAt: "2026-12-11T00:00:00Z",
    notes: "Original synthetic test item.",
  };

  return {
    $schema: "https://tryoutcpns.local/schemas/skd-package.v1.json",
    schemaVersion: "1.0.0",
    package: {
      packageId: PKG_KEY,
      version: opts.version,
      title: opts.title,
      description: "Paket uji Slice 4A untuk verifikasi hasil, pembahasan, dan PDF.",
      language: "id",
      status: "published",
      regulationRef: {
        code: "KEPMENPANRB-674-2026",
        title: "KepmenPANRB Nomor 674 Tahun 2026",
        effectiveDate: "2026-11-20",
        sourceUrl:
          "https://data-jdih.menpan.go.id/dokumen/2026kepmenpanrb674.pdf",
      },
      timing: {
        standardMinutes: 100,
        visualImpairmentMinutes: 130,
      },
      sectionQuotas: { TWK: 1, TIU: 1, TKP: 1 },
      scoringRules: {
        TWK: { correct: 5, wrong: 0, unanswered: 0, maxScore: 5 },
        TIU: { correct: 5, wrong: 0, unanswered: 0, maxScore: 5 },
        TKP: {
          minOptionPoints: 1,
          maxOptionPoints: 5,
          unanswered: 0,
          maxScore: 5,
        },
        maxTotal: 15,
      },
      thresholdProfiles: [
        {
          id: "umum",
          label: "Kebutuhan Umum",
          mode: "static",
          minTwk: 65,
          minTiu: 80,
          minTkp: 166,
          minTotal: null,
        },
      ],
    },
    questions: [
      {
        id: `${PKG_KEY}-twk-001`,
        questionVersion: opts.twkRevision,
        displayOrder: 1,
        section: "TWK",
        topicCode: "twk_empat_konsensus",
        subtopicLabel: "Empat Konsensus Kebangsaan",
        difficulty: "mudah",
        mathFormat: "plain",
        stimulusGroupId: null,
        stem: `${stemPrefix}Peraturan tepat di bawah UUD NRI Tahun 1945 adalah ....`,
        stemImages: [],
        options: [
          {
            key: "A",
            text: "Ketetapan MPR",
            image: null,
            points: twkCorrectKey === "A" ? 5 : 0,
          },
          {
            key: "B",
            text: "Peraturan Pemerintah",
            image: null,
            points: twkCorrectKey === "B" ? 5 : 0,
          },
          { key: "C", text: "Peraturan Presiden", image: null, points: 0 },
          { key: "D", text: "Undang-Undang", image: null, points: 0 },
          { key: "E", text: "Perda Provinsi", image: null, points: 0 },
        ],
        explanation: {
          summary: `${explanationPrefix}Jawaban benar adalah ${twkCorrectKey}.`,
          rationale: `${explanationPrefix}Pasal 7 ayat (1) UU Nomor 12 Tahun 2011 mengatur hierarki peraturan.`,
          optionRationales: {
            A: "Ketetapan MPR berada tepat di bawah UUD 1945.",
            B: "Peraturan Pemerintah berada di bawah UU/Perpu.",
          },
          references: ["UU Nomor 12 Tahun 2011 Pasal 7 ayat (1)"],
          images: [],
        },
        provenance: baseProvenance,
        publicationEligibility: baseEligibility,
        qualityReview: {
          status: "approved",
          kisiKisi2026Aligned: true,
          factCheckedBy: "qa-system",
          factCheckedAt: "2026-12-11T00:00:00Z",
          dedupNormalizedHash: `${PKG_KEY}-twk-v${opts.twkRevision}`,
          defects: [],
        },
      },
      {
        id: `${PKG_KEY}-tiu-001`,
        questionVersion: opts.tiuRevision,
        displayOrder: 2,
        section: "TIU",
        topicCode: "tiu_numerik_berhitung",
        subtopicLabel: "Berhitung Sederhana",
        difficulty: "mudah",
        mathFormat: "plain",
        stimulusGroupId: null,
        stem: `${stemPrefix}Hasil dari 12 × 5 + 15 adalah ....`,
        stemImages: [],
        options: [
          { key: "A", text: "65", image: null, points: 0 },
          { key: "B", text: "75", image: null, points: 5 },
          { key: "C", text: "80", image: null, points: 0 },
          { key: "D", text: "85", image: null, points: 0 },
          { key: "E", text: "90", image: null, points: 0 },
        ],
        explanation: {
          summary: `${explanationPrefix}Jawaban benar adalah B (75).`,
          rationale: `${explanationPrefix}12 × 5 = 60, lalu 60 + 15 = 75.`,
          optionRationales: null,
          references: [],
          images: [],
        },
        provenance: baseProvenance,
        publicationEligibility: baseEligibility,
        qualityReview: {
          status: "approved",
          kisiKisi2026Aligned: true,
          factCheckedBy: "qa-system",
          factCheckedAt: "2026-12-11T00:00:00Z",
          dedupNormalizedHash: `${PKG_KEY}-tiu-v${opts.tiuRevision}`,
          defects: [],
        },
      },
      {
        id: `${PKG_KEY}-tkp-001`,
        questionVersion: opts.tkpRevision,
        displayOrder: 3,
        section: "TKP",
        topicCode: "tkp_pelayanan_publik",
        subtopicLabel: "Pelayanan Publik",
        difficulty: "sedang",
        mathFormat: "plain",
        stimulusGroupId: null,
        stem: `${stemPrefix}Saat pemohon layanan datang menjelang jam tutup loket, sikap Anda adalah ....`,
        stemImages: [],
        options: [
          {
            key: "A",
            text: "Menolak langsung karena loket tutup.",
            image: null,
            points: tkpCPoints === 1 ? 4 : 1,
          },
          {
            key: "B",
            text: "Melayani dengan ramah hingga tuntas sesuai prosedur.",
            image: null,
            points: 5,
          },
          {
            key: "C",
            text: "Mencatat keperluannya dan memproses jika memungkinkan.",
            image: null,
            points: tkpCPoints,
          },
          { key: "D", text: "Meminta datang esok pagi.", image: null, points: 3 },
          { key: "E", text: "Menyuruh mengantre ke petugas lain.", image: null, points: 2 },
        ],
        explanation: {
          summary: `${explanationPrefix}Opsi B memperoleh poin tertinggi (5).`,
          rationale: `${explanationPrefix}Pelayanan publik menuntut profesionalisme dan orientasi pada solusi.`,
          optionRationales: {
            B: "Skor 5: Pelayanan prima dan tuntas.",
            C: `Skor ${tkpCPoints}: Cukup responsif namun belum tuntas.`,
          },
          references: [],
          images: [],
        },
        provenance: baseProvenance,
        publicationEligibility: baseEligibility,
        qualityReview: {
          status: "approved",
          kisiKisi2026Aligned: true,
          factCheckedBy: "qa-system",
          factCheckedAt: "2026-12-11T00:00:00Z",
          dedupNormalizedHash: `${PKG_KEY}-tkp-v${opts.tkpRevision}`,
          defects: [],
        },
      },
    ],
  };
}

describe("Slice 4A — Results Service, Immutable Review & On-Demand PDFKit Export", () => {
  let db: AppDatabase;
  let pool: Pool;

  const createdAttemptIds: string[] = [];
  const createdPackageVersionIds: string[] = [];
  const createdQuestionIds: string[] = [];

  let completedAttemptV1Id = "";
  let olderCompletedAttemptId = "";
  let activeAttemptId = "";

  const LONG_INDONESIAN_TITLE =
    "Simulasi Intensif Seleksi Kompetensi Dasar CPNS Tahun 2026 — Paket Khusus Evaluasi Ketahanan Teks Panjang dan Pembungkus Baris Otomatis Tanpa Pemotongan";

  beforeAll(async () => {
    const conn = createDb(TEST_DATABASE_URL);
    db = conn.db;
    pool = conn.pool;

    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    });

    await seedRules2026(db);

    await db.insert(user).values([
      {
        id: USER_A_ID,
        name: "Budi Santoso",
        email: `budi.${runId}@example.com`,
        emailVerified: true,
      },
      {
        id: USER_B_ID,
        name: "Siti Rahma",
        email: `siti.${runId}@example.com`,
        emailVerified: true,
      },
    ]);

    const profiles = await db.select().from(ruleProfile);
    const umumProfile = profiles.find((p) => p.code === "umum")!;

    // Publish v1.0.0 with a long Indonesian title
    const v1Res = await publishPackage(
      db,
      buildSyntheticPackagePayload({
        version: "1.0.0",
        title: LONG_INDONESIAN_TITLE,
        twkRevision: 1,
        tiuRevision: 1,
        tkpRevision: 1,
        twkCorrectKey: "A",
        tkpCPoints: 4,
      }),
      { allowSyntheticQuotas: true }
    );
    createdPackageVersionIds.push(v1Res.packageVersionId);

    const v1Items = await db
      .select()
      .from(packageItem)
      .where(inArray(packageItem.packageVersionId, [v1Res.packageVersionId]));
    for (const item of v1Items) {
      createdQuestionIds.push(item.questionId);
    }

    const qTwk = v1Items.find((i) => i.position === 1)!.questionId;
    const qTiu = v1Items.find((i) => i.position === 2)!.questionId;
    const qTkp = v1Items.find((i) => i.position === 3)!.questionId;

    // Seed older completed attempt (for pagination test)
    const olderStart = new Date("2026-12-10T02:00:00.000Z");
    const olderEnd = new Date("2026-12-10T02:30:00.000Z");
    const [olderAttempt] = await db
      .insert(attempt)
      .values({
        userId: USER_A_ID,
        packageVersionId: v1Res.packageVersionId,
        ruleProfileId: umumProfile.id,
        extendedTime: false,
        durationSeconds: 6000,
        status: "COMPLETED",
        attemptRevision: 1,
        startedAt: olderStart,
        deadlineAt: new Date(olderStart.getTime() + 6000 * 1000),
        completedAt: olderEnd,
        persistedResultAt: olderEnd,
        finishReason: "TIME_EXPIRED",
        totalScore: 5,
        maxTotalScore: 15,
        totalThreshold: null,
        totalThresholdMet: null,
        assessment: "NOT_MET",
      })
      .returning();
    olderCompletedAttemptId = olderAttempt.id;
    createdAttemptIds.push(olderAttempt.id);

    await db.insert(attemptSectionResult).values([
      {
        attemptId: olderAttempt.id,
        section: "TWK",
        score: 5,
        maxScore: 5,
        threshold: 65,
        thresholdMet: false,
        answeredCount: 1,
        correctCount: 1,
        wrongCount: 0,
        blankCount: 0,
      },
      {
        attemptId: olderAttempt.id,
        section: "TIU",
        score: 0,
        maxScore: 5,
        threshold: 80,
        thresholdMet: false,
        answeredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        blankCount: 1,
      },
      {
        attemptId: olderAttempt.id,
        section: "TKP",
        score: 0,
        maxScore: 5,
        threshold: 166,
        thresholdMet: false,
        answeredCount: 0,
        correctCount: null,
        wrongCount: null,
        blankCount: 1,
      },
    ]);

    // Seed primary completed attempt v1.0.0: TWK=5 (A), TIU=0 (blank), TKP=4 (C) => total 9/15
    const v1Start = new Date("2026-12-11T07:00:00.000Z");
    const v1End = new Date("2026-12-11T08:15:30.000Z");
    const [completedV1] = await db
      .insert(attempt)
      .values({
        userId: USER_A_ID,
        packageVersionId: v1Res.packageVersionId,
        ruleProfileId: umumProfile.id,
        extendedTime: false,
        durationSeconds: 6000,
        status: "COMPLETED",
        attemptRevision: 3,
        startedAt: v1Start,
        deadlineAt: new Date(v1Start.getTime() + 6000 * 1000),
        completedAt: v1End,
        persistedResultAt: v1End,
        finishReason: "MANUAL",
        totalScore: 9,
        maxTotalScore: 15,
        totalThreshold: null,
        totalThresholdMet: null,
        assessment: "NOT_MET",
      })
      .returning();
    completedAttemptV1Id = completedV1.id;
    createdAttemptIds.push(completedV1.id);

    await db.insert(attemptSectionResult).values([
      {
        attemptId: completedV1.id,
        section: "TWK",
        score: 5,
        maxScore: 5,
        threshold: 65,
        thresholdMet: false,
        answeredCount: 1,
        correctCount: 1,
        wrongCount: 0,
        blankCount: 0,
      },
      {
        attemptId: completedV1.id,
        section: "TIU",
        score: 0,
        maxScore: 5,
        threshold: 80,
        thresholdMet: false,
        answeredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        blankCount: 1,
      },
      {
        attemptId: completedV1.id,
        section: "TKP",
        score: 4,
        maxScore: 5,
        threshold: 166,
        thresholdMet: false,
        answeredCount: 1,
        correctCount: null,
        wrongCount: null,
        blankCount: 0,
      },
    ]);

    await db.insert(attemptItemResult).values([
      {
        attemptId: completedV1.id,
        questionId: qTwk,
        position: 1,
        section: "TWK",
        selectedOptionKey: "A",
        isFlagged: false,
        awardedPoints: 5,
      },
      {
        attemptId: completedV1.id,
        questionId: qTiu,
        position: 2,
        section: "TIU",
        selectedOptionKey: null,
        isFlagged: true,
        awardedPoints: 0,
      },
      {
        attemptId: completedV1.id,
        questionId: qTkp,
        position: 3,
        section: "TKP",
        selectedOptionKey: "C",
        isFlagged: false,
        awardedPoints: 4,
      },
    ]);

    // Seed an IN_PROGRESS attempt for User A (most recent startedAt)
    const activeStart = new Date("2026-12-11T10:00:00.000Z");
    const [activeAtt] = await db
      .insert(attempt)
      .values({
        userId: USER_A_ID,
        packageVersionId: v1Res.packageVersionId,
        ruleProfileId: umumProfile.id,
        extendedTime: true,
        durationSeconds: 7800,
        status: "IN_PROGRESS",
        attemptRevision: 0,
        startedAt: activeStart,
        deadlineAt: new Date(activeStart.getTime() + 7800 * 1000),
      })
      .returning();
    activeAttemptId = activeAtt.id;
    createdAttemptIds.push(activeAtt.id);

    // Publish v1.0.1 of the SAME package with mutated stems, points, and explanations
    const v2Res = await publishPackage(
      db,
      buildSyntheticPackagePayload({
        version: "1.0.1",
        title: "Paket Revisi v1.0.1",
        twkRevision: 2,
        tiuRevision: 2,
        tkpRevision: 2,
        twkCorrectKey: "B",
        tkpCPoints: 1,
        stemPrefix: "[REVISI v1.0.1] ",
        explanationPrefix: "[PEMBAHASAN BARU v1.0.1] ",
      }),
      { allowSyntheticQuotas: true }
    );
    createdPackageVersionIds.push(v2Res.packageVersionId);

    const v2Items = await db
      .select()
      .from(packageItem)
      .where(inArray(packageItem.packageVersionId, [v2Res.packageVersionId]));
    for (const item of v2Items) {
      createdQuestionIds.push(item.questionId);
    }
  });

  afterAll(async () => {
    if (createdAttemptIds.length > 0) {
      await db
        .delete(attemptItemResult)
        .where(inArray(attemptItemResult.attemptId, createdAttemptIds));
      await db
        .delete(attemptSectionResult)
        .where(inArray(attemptSectionResult.attemptId, createdAttemptIds));
      await db
        .delete(attempt)
        .where(inArray(attempt.id, createdAttemptIds));
    }
    if (createdPackageVersionIds.length > 0) {
      await db
        .delete(packageItem)
        .where(inArray(packageItem.packageVersionId, createdPackageVersionIds));
      await db
        .delete(packageVersion)
        .where(inArray(packageVersion.id, createdPackageVersionIds));
    }
    if (createdQuestionIds.length > 0) {
      await db
        .delete(questionOption)
        .where(inArray(questionOption.questionId, createdQuestionIds));
      await db
        .delete(questionVersion)
        .where(inArray(questionVersion.id, createdQuestionIds));
    }
    await db.delete(user).where(inArray(user.id, [USER_A_ID, USER_B_ID]));
    await pool.end();
  });

  it("preserves immutable v1.0.0 scores, stems, options, and explanations after v1.0.1 publication", async () => {
    const summary = await getResultSummary(db, {
      userId: USER_A_ID,
      attemptId: completedAttemptV1Id,
    });
    expect(summary).not.toBeNull();
    expect(summary!.packageSemver).toBe("1.0.0");
    expect(summary!.packageTitle).toBe(LONG_INDONESIAN_TITLE);
    expect(summary!.totalScore).toBe(9);
    expect(summary!.maxTotalScore).toBe(15);
    expect(summary!.assessment).toBe("NOT_MET");
    expect(summary!.sections.map((s) => s.section)).toEqual([
      "TWK",
      "TIU",
      "TKP",
    ]);
    expect(summary!.sections[0]).toMatchObject({
      section: "TWK",
      score: 5,
      correctCount: 1,
      wrongCount: 0,
      blankCount: 0,
    });
    expect(summary!.sections[1]).toMatchObject({
      section: "TIU",
      score: 0,
      correctCount: 0,
      wrongCount: 0,
      blankCount: 1,
    });
    expect(summary!.sections[2]).toMatchObject({
      section: "TKP",
      score: 4,
      answeredCount: 1,
      correctCount: null,
      wrongCount: null,
      blankCount: 0,
    });
    expect(summary!.topicBreakdown).toHaveLength(3);

    const review = await getResultReview(db, {
      userId: USER_A_ID,
      attemptId: completedAttemptV1Id,
    });
    expect(review).not.toBeNull();
    expect(review!.packageSemver).toBe("1.0.0");
    expect(review!.items).toHaveLength(3);

    // TWK item still has v1.0.0 stem, key A=5, and original explanation
    const twkItem = review!.items[0];
    expect(twkItem.stem).not.toContain("[REVISI v1.0.1]");
    expect(twkItem.selectedOptionKey).toBe("A");
    expect(twkItem.awardedPoints).toBe(5);
    expect(twkItem.bestOptionKey).toBe("A");
    expect(twkItem.options.find((o) => o.key === "A")?.points).toBe(5);
    expect(twkItem.explanation.summary).not.toContain("[PEMBAHASAN BARU v1.0.1]");

    // Unanswered TIU blank is included with full pembahasan and flag preserved
    const tiuBlankItem = review!.items[1];
    expect(tiuBlankItem.section).toBe("TIU");
    expect(tiuBlankItem.selectedOptionKey).toBeNull();
    expect(tiuBlankItem.isFlagged).toBe(true);
    expect(tiuBlankItem.awardedPoints).toBe(0);
    expect(tiuBlankItem.bestOptionKey).toBe("B");
    expect(tiuBlankItem.explanation.summary).toContain("B (75)");

    // TKP item still has original C=4 points (not v1.0.1 C=1)
    const tkpItem = review!.items[2];
    expect(tkpItem.selectedOptionKey).toBe("C");
    expect(tkpItem.awardedPoints).toBe(4);
    expect(tkpItem.maxPoints).toBe(5);
    expect(tkpItem.bestOptionKey).toBe("B");
    expect(tkpItem.options.find((o) => o.key === "C")?.points).toBe(4);
  });

  it("enforces owner-only access and blocks IN_PROGRESS summary/review", async () => {
    // Foreign user B gets null
    const foreignSummary = await getResultSummary(db, {
      userId: USER_B_ID,
      attemptId: completedAttemptV1Id,
    });
    expect(foreignSummary).toBeNull();

    const foreignReview = await getResultReview(db, {
      userId: USER_B_ID,
      attemptId: completedAttemptV1Id,
    });
    expect(foreignReview).toBeNull();

    // Owner requesting IN_PROGRESS attempt gets null (zero premature pembahasan leakage)
    const activeSummary = await getResultSummary(db, {
      userId: USER_A_ID,
      attemptId: activeAttemptId,
    });
    expect(activeSummary).toBeNull();

    const activeReview = await getResultReview(db, {
      userId: USER_A_ID,
      attemptId: activeAttemptId,
    });
    expect(activeReview).toBeNull();

    // Malformed attemptId returns null cleanly
    const malformedSummary = await getResultSummary(db, {
      userId: USER_A_ID,
      attemptId: "not-a-uuid",
    });
    expect(malformedSummary).toBeNull();
  });

  it("paginates user history with active attempt at top and rejects malformed cursors", async () => {
    const page1 = await listUserResults(db, {
      userId: USER_A_ID,
      limit: 2,
    });
    expect(page1.items).toHaveLength(2);
    expect(page1.items[0].attemptId).toBe(activeAttemptId);
    expect(page1.items[0].isActive).toBe(true);
    expect(page1.items[0].status).toBe("IN_PROGRESS");
    expect(page1.items[1].attemptId).toBe(completedAttemptV1Id);
    expect(page1.items[1].isActive).toBe(false);
    expect(page1.items[1].totalScore).toBe(9);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await listUserResults(db, {
      userId: USER_A_ID,
      cursor: page1.nextCursor,
      limit: 2,
    });
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0].attemptId).toBe(olderCompletedAttemptId);
    expect(page2.nextCursor).toBeNull();

    // User B sees empty list
    const userBHistory = await listUserResults(db, { userId: USER_B_ID });
    expect(userBHistory.items).toEqual([]);
    expect(userBHistory.nextCursor).toBeNull();

    // Malformed cursors throw 400 INVALID_REQUEST
    await expect(
      listUserResults(db, { userId: USER_A_ID, cursor: "invalid!cursor" })
    ).rejects.toMatchObject({
      status: 400,
      code: "INVALID_REQUEST",
    });

    const badPayloadCursor = Buffer.from(
      JSON.stringify({ startedAt: "not-a-date", id: "bad-id" }),
      "utf-8"
    ).toString("base64url");

    try {
      await listUserResults(db, { userId: USER_A_ID, cursor: badPayloadCursor });
      expect.fail("Expected ResultsServiceError for malformed cursor payload");
    } catch (err) {
      expect(err).toBeInstanceOf(ResultsServiceError);
      expect((err as ResultsServiceError).status).toBe(400);
      expect((err as ResultsServiceError).code).toBe("INVALID_REQUEST");
    }
  });

  it("generates a valid single-page A4 Indonesian PDF with exact scores, WIB label, and disclaimer", async () => {
    const summary = await getResultSummary(db, {
      userId: USER_A_ID,
      attemptId: completedAttemptV1Id,
    });
    expect(summary).not.toBeNull();

    const pdfBuffer = await generateResultPdfBuffer(summary!);
    expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
    expect(pdfBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const parser = new PDFParse({ data: pdfBuffer });
    try {
      const parsed = await parser.getText();
      expect(parsed.total).toBe(1);
      expect(parsed.pages).toHaveLength(1);

      const text = parsed.text;
      expect(text).toContain("TryoutCPNS");
      expect(text).toContain("RINGKASAN HASIL TRYOUT SKD");
      expect(text).toContain("Budi Santoso");
      expect(text).toContain("KepmenPANRB 674/2026");
      expect(text).toContain("WIB");
      expect(text).toContain("SKOR TOTAL: 9 / 15");
      expect(text).toContain("Belum Memenuhi Ambang Batas Latihan");
      expect(text).toContain("5 / 5");
      expect(text).toContain("0 / 5");
      expect(text).toContain("4 / 5");
      expect(text).toContain("Simulasi Intensif Seleksi Kompetensi Dasar");
      expect(text).toContain("bukan dokumen resmi instansi");
      expect(text).toContain("kuota 3x formasi");
      expect(text).toContain("Riwayat Tryout");
    } finally {
      await parser.destroy();
    }
  });
});
