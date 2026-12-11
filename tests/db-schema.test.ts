import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
import { publishPackage } from "../scripts/publish-package";
import { seedRules2026 } from "../scripts/seed-rules-2026";
import type { Pool } from "pg";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

const SYNTHETIC_FIXTURE_PATH = path.resolve(
  process.cwd(),
  "tests/fixtures/synthetic-package.json"
);

describe("Slice 1 — PostgreSQL Schema, Rules Seed & Package Publisher", () => {
  let db: AppDatabase;
  let pool: Pool;

  beforeAll(async () => {
    const conn = createDb(TEST_DATABASE_URL);
    db = conn.db;
    pool = conn.pool;

    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    // Clean tables in FK-safe order
    await db.delete(attemptItemResult);
    await db.delete(attemptSectionResult);
    await db.delete(idempotencyReceipt);
    await db.delete(attemptAnswer);
    await db.delete(attempt);
    await db.delete(packageItem);
    await db.delete(packageVersion);
    await db.delete(questionOption);
    await db.delete(questionVersion);
    await db.delete(ruleSection);
    await db.delete(ruleProfile);
    await db.delete(user);
  });

  it("seeds all 6 2026 rule profiles and 18 rule sections accurately and idempotently", async () => {
    const first = await seedRules2026(db);
    expect(first.profilesSeeded).toBe(6);
    expect(first.sectionsSeeded).toBe(18);

    // Idempotent second run
    const second = await seedRules2026(db);
    expect(second.profilesSeeded).toBe(6);
    expect(second.sectionsSeeded).toBe(18);

    const profiles = await db.select().from(ruleProfile);
    expect(profiles).toHaveLength(6);

    const codes = profiles.map((p) => p.code).sort();
    expect(codes).toEqual([
      "cumlaude",
      "diaspora",
      "disabilitas",
      "olahragawan",
      "papua",
      "umum",
    ]);

    for (const p of profiles) {
      expect(p.examYear).toBe(2026);
      expect(p.standardDurationSeconds).toBe(6000);
      expect(p.extendedDurationSeconds).toBe(7800);
    }

    const sections = await db.select().from(ruleSection);
    expect(sections).toHaveLength(18);

    const umum = profiles.find((p) => p.code === "umum")!;
    expect(umum.evaluationMode).toBe("static");
    expect(umum.totalMin).toBeNull();
    const umumSections = sections.filter((s) => s.profileId === umum.id);
    expect(umumSections.find((s) => s.section === "TWK")?.sectionMin).toBe(65);
    expect(umumSections.find((s) => s.section === "TIU")?.sectionMin).toBe(80);
    expect(umumSections.find((s) => s.section === "TKP")?.sectionMin).toBe(166);

    const olahragawan = profiles.find((p) => p.code === "olahragawan")!;
    expect(olahragawan.evaluationMode).toBe("dynamic_not_evaluable");
  });

  it("publishes synthetic-package idempotently and rejects conflicting content with same semver", async () => {
    const pkgJson = JSON.parse(fs.readFileSync(SYNTHETIC_FIXTURE_PATH, "utf-8"));

    const first = await publishPackage(db, pkgJson, {
      allowSyntheticQuotas: true,
    });
    expect(first.status).toBe("created");

    const second = await publishPackage(db, pkgJson, {
      allowSyntheticQuotas: true,
    });
    expect(second.status).toBe("idempotent_reuse");
    expect(second.packageVersionId).toBe(first.packageVersionId);

    // Mutate title while keeping same (packageId, version)
    const conflicting = structuredClone(pkgJson);
    conflicting.package.title = "Modified Conflicting Title";

    await expect(
      publishPackage(db, conflicting, { allowSyntheticQuotas: true })
    ).rejects.toThrow(/Conflict/);

    // Original title preserved (rolled back)
    const [stored] = await db
      .select()
      .from(packageVersion)
      .where(eq(packageVersion.id, first.packageVersionId));
    expect(stored.title).toBe(pkgJson.package.title);
  });

  it("enforces partial unique index attempt_one_active_per_user_idx", async () => {
    await seedRules2026(db);
    const pkgJson = JSON.parse(fs.readFileSync(SYNTHETIC_FIXTURE_PATH, "utf-8"));
    const { packageVersionId } = await publishPackage(db, pkgJson, {
      allowSyntheticQuotas: true,
    });
    const [umum] = await db
      .select()
      .from(ruleProfile)
      .where(eq(ruleProfile.code, "umum"));

    await db.insert(user).values({
      id: "user-1",
      name: "Peserta Satu",
      email: "peserta1@example.com",
      emailVerified: true,
    });

    const now = new Date();
    const deadline = new Date(now.getTime() + 6000 * 1000);

    const [firstAttempt] = await db
      .insert(attempt)
      .values({
        userId: "user-1",
        packageVersionId,
        ruleProfileId: umum.id,
        extendedTime: false,
        durationSeconds: 6000,
        status: "IN_PROGRESS",
        startedAt: now,
        deadlineAt: deadline,
      })
      .returning();

    // Second concurrent IN_PROGRESS attempt for same user must fail
    await expect(
      db.insert(attempt).values({
        userId: "user-1",
        packageVersionId,
        ruleProfileId: umum.id,
        extendedTime: false,
        durationSeconds: 6000,
        status: "IN_PROGRESS",
        startedAt: now,
        deadlineAt: deadline,
      })
    ).rejects.toThrow();

    // Mark first attempt COMPLETED -> second IN_PROGRESS attempt is now allowed
    await db
      .update(attempt)
      .set({
        status: "COMPLETED",
        completedAt: new Date(),
        finishReason: "MANUAL",
      })
      .where(eq(attempt.id, firstAttempt.id));

    const [secondAttempt] = await db
      .insert(attempt)
      .values({
        userId: "user-1",
        packageVersionId,
        ruleProfileId: umum.id,
        extendedTime: false,
        durationSeconds: 6000,
        status: "IN_PROGRESS",
        startedAt: now,
        deadlineAt: deadline,
      })
      .returning();

    expect(secondAttempt.status).toBe("IN_PROGRESS");
  });

  it("enforces composite FKs on attempt_answer and allows null selected_option_key", async () => {
    await seedRules2026(db);
    const pkgJson = JSON.parse(fs.readFileSync(SYNTHETIC_FIXTURE_PATH, "utf-8"));
    const { packageVersionId } = await publishPackage(db, pkgJson, {
      allowSyntheticQuotas: true,
    });
    const [umum] = await db
      .select()
      .from(ruleProfile)
      .where(eq(ruleProfile.code, "umum"));

    await db.insert(user).values({
      id: "user-2",
      name: "Peserta Dua",
      email: "peserta2@example.com",
      emailVerified: true,
    });

    const now = new Date();
    const deadline = new Date(now.getTime() + 6000 * 1000);
    const [att] = await db
      .insert(attempt)
      .values({
        userId: "user-2",
        packageVersionId,
        ruleProfileId: umum.id,
        extendedTime: false,
        durationSeconds: 6000,
        status: "IN_PROGRESS",
        startedAt: now,
        deadlineAt: deadline,
      })
      .returning();

    const items = await db
      .select()
      .from(packageItem)
      .where(eq(packageItem.packageVersionId, packageVersionId));
    const validQuestionId = items[0].questionId;

    // 1. Rejects wrong question_id (not in package)
    await expect(
      db.insert(attemptAnswer).values({
        attemptId: att.id,
        packageVersionId,
        questionId: "00000000-0000-0000-0000-000000000999",
        selectedOptionKey: "A",
        isFlagged: false,
        itemRevision: 1,
        savedAt: now,
      })
    ).rejects.toThrow();

    // 2. Rejects invalid selected_option_key (e.g. 'Z' or non-existent option)
    await expect(
      db.insert(attemptAnswer).values({
        attemptId: att.id,
        packageVersionId,
        questionId: validQuestionId,
        selectedOptionKey: "Z",
        isFlagged: false,
        itemRevision: 1,
        savedAt: now,
      })
    ).rejects.toThrow();

    // 3. Accepts selected_option_key: null (cleared / flagged-only)
    const [saved] = await db
      .insert(attemptAnswer)
      .values({
        attemptId: att.id,
        packageVersionId,
        questionId: validQuestionId,
        selectedOptionKey: null,
        isFlagged: true,
        itemRevision: 1,
        savedAt: now,
      })
      .returning();

    expect(saved.selectedOptionKey).toBeNull();
    expect(saved.isFlagged).toBe(true);
  });
});
