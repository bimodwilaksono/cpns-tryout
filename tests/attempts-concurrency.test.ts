import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type AppDatabase } from "../app/db";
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
} from "../app/db/schema";
import {
  getActiveAttempt,
  getAttemptById,
  listPublishedPackages,
  saveAnswer,
  startAttempt,
  submitAttempt,
  sweepExpiredAttempts,
} from "../app/services/attempts.server";
import { ServiceError } from "../app/services/errors.server";
import { publishPackage } from "../scripts/publish-package";
import { seedRules2026 } from "../scripts/seed-rules-2026";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

const SYNTHETIC_FIXTURE_PATH = path.resolve(
  process.cwd(),
  "tests/fixtures/synthetic-package.json"
);

describe("Slice 3A — Attempt Engine, Concurrency, Anti-Leakage & Expiry", () => {
  let db: AppDatabase;
  let pool: Pool;

  const runId = randomUUID().slice(0, 8);
  const testPackageKey = `skd-2026-test-${runId}`;
  const testProfileCode = `test-60s-${runId}`;

  const createdUserIds: string[] = [];
  let testPackageVersionId = "";
  let testQuestionIds: string[] = [];
  let test60sProfileId = "";

  async function createTestUser(label: string): Promise<string> {
    const id = `test-user-${runId}-${label}-${randomUUID().slice(0, 6)}`;
    await db.insert(user).values({
      id,
      name: `Test User ${label}`,
      email: `${id}@example.test`,
      emailVerified: true,
    });
    createdUserIds.push(id);
    return id;
  }

  beforeAll(async () => {
    const conn = createDb(TEST_DATABASE_URL);
    db = conn.db;
    pool = conn.pool;

    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    });

    await seedRules2026(db);

    // Create an isolated 60s rule profile for deterministic 59.999 / 60.000 / 60.001 boundary tests
    const [prof60] = await db
      .insert(ruleProfile)
      .values({
        examYear: 2026,
        code: testProfileCode,
        revision: 1,
        label: "Test 60s Profile",
        evaluationMode: "static",
        standardDurationSeconds: 60,
        extendedDurationSeconds: 90,
        totalMin: 5,
        authorityCode: "TEST-60S",
        authorityUrl: "https://example.test/60s",
      })
      .returning();
    test60sProfileId = prof60.id;

    const sectionsToInsert: Array<typeof ruleSection.$inferInsert> = [
      {
        profileId: prof60.id,
        section: "TWK",
        itemCount: 1,
        scoreMode: "keyed",
        blankPoints: 0,
        correctPoints: 5,
        wrongPoints: 0,
        sectionMin: 5,
        allowedTkpPoints: null,
      },
      {
        profileId: prof60.id,
        section: "TIU",
        itemCount: 1,
        scoreMode: "keyed",
        blankPoints: 0,
        correctPoints: 5,
        wrongPoints: 0,
        sectionMin: null,
        allowedTkpPoints: null,
      },
      {
        profileId: prof60.id,
        section: "TKP",
        itemCount: 1,
        scoreMode: "weighted",
        blankPoints: 0,
        correctPoints: null,
        wrongPoints: null,
        sectionMin: 3,
        allowedTkpPoints: [1, 2, 3, 4, 5],
      },
    ];
    await db.insert(ruleSection).values(sectionsToInsert);

    // Publish an isolated synthetic package for this test run
    const baseFixture = JSON.parse(
      fs.readFileSync(SYNTHETIC_FIXTURE_PATH, "utf-8")
    );
    baseFixture.package.packageId = testPackageKey;
    baseFixture.questions = baseFixture.questions.map(
      (q: { id: string }, idx: number) => ({
        ...q,
        id: `${testPackageKey}-q-${idx + 1}`,
      })
    );

    const pub = await publishPackage(db, baseFixture, {
      allowSyntheticQuotas: true,
    });
    testPackageVersionId = pub.packageVersionId;

    const pkgItems = await db
      .select({ questionId: packageItem.questionId })
      .from(packageItem)
      .where(eq(packageItem.packageVersionId, testPackageVersionId));
    testQuestionIds = pkgItems.map((i) => i.questionId);
  });

  afterAll(async () => {
    try {
      if (createdUserIds.length > 0) {
        const userAttempts = await db
          .select({ id: attempt.id })
          .from(attempt)
          .where(inArray(attempt.userId, createdUserIds));
        const attemptIds = userAttempts.map((a) => a.id);

        if (attemptIds.length > 0) {
          await db
            .delete(attemptItemResult)
            .where(inArray(attemptItemResult.attemptId, attemptIds));
          await db
            .delete(attemptSectionResult)
            .where(inArray(attemptSectionResult.attemptId, attemptIds));
          await db
            .delete(attemptAnswer)
            .where(inArray(attemptAnswer.attemptId, attemptIds));
          await db.delete(attempt).where(inArray(attempt.id, attemptIds));
        }

        await db
          .delete(idempotencyReceipt)
          .where(inArray(idempotencyReceipt.userId, createdUserIds));
        await db.delete(user).where(inArray(user.id, createdUserIds));
      }

      if (testPackageVersionId) {
        await db
          .delete(packageItem)
          .where(eq(packageItem.packageVersionId, testPackageVersionId));
        await db
          .delete(packageVersion)
          .where(eq(packageVersion.id, testPackageVersionId));
      }

      if (testQuestionIds.length > 0) {
        await db
          .delete(questionOption)
          .where(inArray(questionOption.questionId, testQuestionIds));
        await db
          .delete(questionVersion)
          .where(inArray(questionVersion.id, testQuestionIds));
      }

      if (test60sProfileId) {
        await db
          .delete(ruleSection)
          .where(eq(ruleSection.profileId, test60sProfileId));
        await db
          .delete(ruleProfile)
          .where(eq(ruleProfile.id, test60sProfileId));
      }
    } finally {
      await pool.end();
    }
  });

  it("enforces exact deadline boundary: 59.999s accepted, 60.000s rejected & finalized as TIME_EXPIRED, 60.001s rejected", async () => {
    const userId = await createTestUser("boundary");
    const t0 = new Date("2026-12-01T10:00:00.000Z");

    const started = await startAttempt(
      db,
      {
        userId,
        packageKey: testPackageKey,
        ruleProfileCode: testProfileCode,
        extendedTime: false,
        idempotencyKey: `start-${randomUUID()}`,
      },
      { clock: async () => t0 }
    );

    expect(started.statusCode).toBe(201);
    expect(started.attempt.state).toBe("IN_PROGRESS");
    if (started.attempt.state !== "IN_PROGRESS") throw new Error("Expected IN_PROGRESS");
    const q1 = started.attempt.items[0].id;
    const q2 = started.attempt.items[1].id;

    // 59.999s -> accepted
    const t59999 = new Date(t0.getTime() + 59_999);
    const saved = await saveAnswer(
      db,
      {
        userId,
        attemptId: started.attempt.id,
        questionId: q1,
        selectedOptionKey: "A",
        isFlagged: false,
        expectedItemRevision: 0,
        idempotencyKey: `save-59999-${randomUUID()}`,
      },
      { clock: async () => t59999 }
    );
    expect(saved.itemRevision).toBe(1);

    // 60.000s -> rejected with ATTEMPT_COMPLETED and atomically finalized as TIME_EXPIRED
    const t60000 = new Date(t0.getTime() + 60_000);
    await expect(
      saveAnswer(
        db,
        {
          userId,
          attemptId: started.attempt.id,
          questionId: q2,
          selectedOptionKey: "B",
          isFlagged: false,
          expectedItemRevision: 0,
          idempotencyKey: `save-60000-${randomUUID()}`,
        },
        { clock: async () => t60000 }
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "ATTEMPT_COMPLETED",
      details: {
        attemptId: started.attempt.id,
        resultId: started.attempt.id,
        reason: "TIME_EXPIRED",
        completedAt: new Date(t0.getTime() + 60_000).toISOString(),
      },
    });

    // Verify DB committed the TIME_EXPIRED finalization despite throwing ServiceError
    const [stored] = await db
      .select()
      .from(attempt)
      .where(eq(attempt.id, started.attempt.id));
    expect(stored.status).toBe("COMPLETED");
    expect(stored.finishReason).toBe("TIME_EXPIRED");

    // 60.001s -> rejected with ATTEMPT_COMPLETED
    const t60001 = new Date(t0.getTime() + 60_001);
    await expect(
      saveAnswer(
        db,
        {
          userId,
          attemptId: started.attempt.id,
          questionId: q2,
          selectedOptionKey: "B",
          isFlagged: false,
          expectedItemRevision: 0,
          idempotencyKey: `save-60001-${randomUUID()}`,
        },
        { clock: async () => t60001 }
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "ATTEMPT_COMPLETED",
    });
  });

  it("enforces start idempotency replay, key-reuse conflict, and 409 ACTIVE_ATTEMPT", async () => {
    const userId = await createTestUser("start-idem");
    const key1 = `start-idem-${randomUUID()}`;

    const first = await startAttempt(db, {
      userId,
      packageKey: testPackageKey,
      ruleProfileCode: "umum",
      extendedTime: false,
      idempotencyKey: key1,
    });
    expect(first.statusCode).toBe(201);

    // Same key + same payload -> 200 replay with identical attemptId & deadlineAt
    const replay = await startAttempt(db, {
      userId,
      packageKey: testPackageKey,
      ruleProfileCode: "umum",
      extendedTime: false,
      idempotencyKey: key1,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.attempt.id).toBe(first.attempt.id);
    expect(replay.attempt.deadlineAt).toBe(first.attempt.deadlineAt);

    // Same key + different payload -> 409 IDEMPOTENCY_KEY_REUSED
    await expect(
      startAttempt(db, {
        userId,
        packageKey: testPackageKey,
        ruleProfileCode: "cumlaude",
        extendedTime: true,
        idempotencyKey: key1,
      })
    ).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED",
    });

    // Different key while attempt is IN_PROGRESS -> 409 ACTIVE_ATTEMPT
    await expect(
      startAttempt(db, {
        userId,
        packageKey: testPackageKey,
        ruleProfileCode: "umum",
        extendedTime: false,
        idempotencyKey: `start-other-${randomUUID()}`,
      })
    ).rejects.toMatchObject({
      status: 409,
      code: "ACTIVE_ATTEMPT",
      details: { activeAttemptId: first.attempt.id },
    });

    // listPublishedPackages also surfaces activeAttempt
    const listing = await listPublishedPackages(db, userId);
    expect(listing.activeAttempt?.id).toBe(first.attempt.id);
    expect(listing.packages.some((p) => p.packageKey === testPackageKey)).toBe(
      true
    );
  });

  it("handles concurrent multi-device saves, revision conflicts, dropped-reply retries, and clear+flag", async () => {
    const userId = await createTestUser("concurrency");
    const started = await startAttempt(db, {
      userId,
      packageKey: testPackageKey,
      ruleProfileCode: "umum",
      extendedTime: false,
      idempotencyKey: `start-${randomUUID()}`,
    });
    if (started.attempt.state !== "IN_PROGRESS") throw new Error("Expected IN_PROGRESS");

    const q1 = started.attempt.items[0].id;
    const q2 = started.attempt.items[1].id;

    // 1. Concurrent saves on disjoint questions both persist
    const [res1, res2] = await Promise.all([
      saveAnswer(db, {
        userId,
        attemptId: started.attempt.id,
        questionId: q1,
        selectedOptionKey: "A",
        isFlagged: false,
        expectedItemRevision: 0,
        idempotencyKey: `disjoint-1-${randomUUID()}`,
      }),
      saveAnswer(db, {
        userId,
        attemptId: started.attempt.id,
        questionId: q2,
        selectedOptionKey: "B",
        isFlagged: true,
        expectedItemRevision: 0,
        idempotencyKey: `disjoint-2-${randomUUID()}`,
      }),
    ]);

    expect(res1.itemRevision).toBe(1);
    expect(res2.itemRevision).toBe(1);

    // 2. Concurrent saves on the SAME question: one succeeds, stale revision gets 409 ITEM_REVISION_CONFLICT
    const devAKey = `devA-${randomUUID()}`;
    const devBKey = `devB-${randomUUID()}`;
    const settled = await Promise.allSettled([
      saveAnswer(db, {
        userId,
        attemptId: started.attempt.id,
        questionId: q1,
        selectedOptionKey: "C",
        isFlagged: false,
        expectedItemRevision: 1,
        idempotencyKey: devAKey,
      }),
      saveAnswer(db, {
        userId,
        attemptId: started.attempt.id,
        questionId: q1,
        selectedOptionKey: "D",
        isFlagged: true,
        expectedItemRevision: 1,
        idempotencyKey: devBKey,
      }),
    ]);

    const fulfilled = settled.filter((s) => s.status === "fulfilled");
    const rejected = settled.filter((s) => s.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const winner = fulfilled[0].value;
    const conflictErr = rejected[0].reason as ServiceError;
    expect(conflictErr).toBeInstanceOf(ServiceError);
    expect(conflictErr.status).toBe(409);
    expect(conflictErr.code).toBe("ITEM_REVISION_CONFLICT");
    expect(conflictErr.details?.itemRevision).toBe(2);
    expect(conflictErr.details?.selectedOptionKey).toBe(winner.selectedOptionKey);

    // 3. Clear answer (selectedOptionKey: null) + isFlagged: true persists
    const cleared = await saveAnswer(db, {
      userId,
      attemptId: started.attempt.id,
      questionId: q1,
      selectedOptionKey: null,
      isFlagged: true,
      expectedItemRevision: 2,
      idempotencyKey: `clear-${randomUUID()}`,
    });
    expect(cleared.selectedOptionKey).toBeNull();
    expect(cleared.isFlagged).toBe(true);
    expect(cleared.itemRevision).toBe(3);

    // 4. Dropped-reply retry of devAKey replays original outcome even after newer edits
    const winnerKey =
      winner.selectedOptionKey === "C" ? devAKey : devBKey;
    const retryWinner = await saveAnswer(db, {
      userId,
      attemptId: started.attempt.id,
      questionId: q1,
      selectedOptionKey: winner.selectedOptionKey,
      isFlagged: winner.isFlagged,
      expectedItemRevision: 1,
      idempotencyKey: winnerKey,
    });
    expect(retryWinner.itemRevision).toBe(2);
    expect(retryWinner.selectedOptionKey).toBe(winner.selectedOptionKey);

    // Verify DB still holds the latest cleared state (itemRevision 3)
    const active = await getActiveAttempt(db, userId);
    expect(active?.state).toBe("IN_PROGRESS");
    if (active?.state === "IN_PROGRESS") {
      const q1View = active.items.find((i) => i.id === q1)!;
      expect(q1View.selectedOptionKey).toBeNull();
      expect(q1View.isFlagged).toBe(true);
      expect(q1View.itemRevision).toBe(3);
    }
  });

  it("interleaved final save + manual submit + sweepExpiredAttempts produces exactly 1 completed result", async () => {
    const userId = await createTestUser("interleave");
    const t0 = new Date("2026-12-01T12:00:00.000Z");

    const started = await startAttempt(
      db,
      {
        userId,
        packageKey: testPackageKey,
        ruleProfileCode: testProfileCode,
        extendedTime: false,
        idempotencyKey: `start-${randomUUID()}`,
      },
      { clock: async () => t0 }
    );
    if (started.attempt.state !== "IN_PROGRESS") throw new Error("Expected IN_PROGRESS");
    const q1 = started.attempt.items[0].id;

    // Interleave save, manual submit, and expiry sweep at/past deadline
    const tPast = new Date(t0.getTime() + 65_000);
    await Promise.allSettled([
      saveAnswer(
        db,
        {
          userId,
          attemptId: started.attempt.id,
          questionId: q1,
          selectedOptionKey: "A",
          isFlagged: false,
          expectedItemRevision: 0,
          idempotencyKey: `save-${randomUUID()}`,
        },
        { clock: async () => tPast }
      ),
      submitAttempt(
        db,
        {
          userId,
          attemptId: started.attempt.id,
          expectedAttemptRevision: 0,
          idempotencyKey: `submit-${randomUUID()}`,
        },
        { clock: async () => tPast }
      ),
      sweepExpiredAttempts(db, { clock: async () => tPast }),
    ]);

    const itemResults = await db
      .select()
      .from(attemptItemResult)
      .where(eq(attemptItemResult.attemptId, started.attempt.id));
    const sectionResults = await db
      .select()
      .from(attemptSectionResult)
      .where(eq(attemptSectionResult.attemptId, started.attempt.id));
    const [storedAttempt] = await db
      .select()
      .from(attempt)
      .where(eq(attempt.id, started.attempt.id));

    expect(storedAttempt.status).toBe("COMPLETED");
    expect(itemResults).toHaveLength(3);
    expect(sectionResults).toHaveLength(3);

    // Repeating submit returns the same canonical completed outcome
    const repeatSubmit = await submitAttempt(db, {
      userId,
      attemptId: started.attempt.id,
      expectedAttemptRevision: 99,
      idempotencyKey: `submit-repeat-${randomUUID()}`,
    });
    expect(repeatSubmit.state).toBe("COMPLETED");
    expect(repeatSubmit.resultId).toBe(started.attempt.id);
  });

  it("strictly prevents leakage of points, explanations, rationales, and provenance in IN_PROGRESS AttemptView", async () => {
    const userId = await createTestUser("anti-leakage");
    const started = await startAttempt(db, {
      userId,
      packageKey: testPackageKey,
      ruleProfileCode: "umum",
      extendedTime: false,
      idempotencyKey: `start-${randomUUID()}`,
    });

    const jsonStr = JSON.stringify(started.attempt);
    const forbiddenKeys = [
      "points",
      "isCorrect",
      "explanation",
      "rationale",
      "provenance",
    ];
    for (const forbidden of forbiddenKeys) {
      expect(jsonStr.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
  });

  it("enforces ownership isolation: User B receives 404 NOT_FOUND on User A attempt read, save, and submit", async () => {
    const userA = await createTestUser("owner-A");
    const userB = await createTestUser("intruder-B");

    const started = await startAttempt(db, {
      userId: userA,
      packageKey: testPackageKey,
      ruleProfileCode: "umum",
      extendedTime: false,
      idempotencyKey: `start-${randomUUID()}`,
    });
    if (started.attempt.state !== "IN_PROGRESS") throw new Error("Expected IN_PROGRESS");
    const q1 = started.attempt.items[0].id;

    await expect(
      getAttemptById(db, { userId: userB, attemptId: started.attempt.id })
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    await expect(
      saveAnswer(db, {
        userId: userB,
        attemptId: started.attempt.id,
        questionId: q1,
        selectedOptionKey: "A",
        isFlagged: false,
        expectedItemRevision: 0,
        idempotencyKey: `intruder-save-${randomUUID()}`,
      })
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    await expect(
      submitAttempt(db, {
        userId: userB,
        attemptId: started.attempt.id,
        expectedAttemptRevision: 0,
        idempotencyKey: `intruder-submit-${randomUUID()}`,
      })
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
