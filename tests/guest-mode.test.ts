import fs from "node:fs";
import path from "node:path";
import { count } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

process.env.DATABASE_URL = TEST_DB_URL;
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_URL = "http://localhost:5173";

import { closeDb, getDb } from "../app/db";
import { attempt, attemptAnswer, user } from "../app/db/schema";
import {
  GUEST_PREVIEW_QUOTAS,
  GUEST_PREVIEW_TOTAL_ITEMS,
  verifyGuestToken,
} from "../app/lib/guest.server";
import { action as enterGuestAction } from "../app/routes/api.guest.enter";
import { action as exitGuestAction } from "../app/routes/api.guest.exit";
import { action as startGuestAction } from "../app/routes/api.guest.start";
import { action as gradeGuestAction } from "../app/routes/api.guest.grade";
import { action as guestPdfAction } from "../app/routes/api.guest.pdf";
import { seedRules2026 } from "../scripts/seed-rules-2026";
import { publishPackage } from "../scripts/publish-package";

const ORIGIN = "http://localhost:5173";

function makePostArgs(url: string, body?: unknown, headers?: HeadersInit) {
  const hdrs = new Headers(headers);
  hdrs.set("Origin", ORIGIN);
  if (body !== undefined) {
    hdrs.set("Content-Type", "application/json");
  }
  return {
    request: new Request(url, {
      method: "POST",
      headers: hdrs,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    params: {},
    context: {},
    unstable_pattern: "",
  } as never;
}

describe("Guest Mode (Mode Tamu) — Limited Preview & Zero Persistence", () => {
  beforeAll(async () => {
    const db = getDb();
    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    });
    await seedRules2026(db);

    const fixturePath = path.resolve(
      process.cwd(),
      "tests/fixtures/synthetic-package.json"
    );
    const baseFixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));
    const [baseTwk, baseTiu, baseTkp] = baseFixture.questions;
    const inlineSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 280"><rect width="640" height="280" fill="#FFFFFF"/><rect x="280" y="100" width="80" height="80" fill="#1F2937"/></svg>';
    const questions = [
      ...Array.from({ length: 5 }, (_, i) => ({
        ...baseTwk,
        id: `guest-fixture-twk-${i + 1}`,
        displayOrder: i + 1,
        stem: `${baseTwk.stem} (Sampel TWK ${i + 1})`,
        qualityReview: {
          ...baseTwk.qualityReview,
          dedupNormalizedHash: `guest-fixture-twk-hash-${i + 1}`,
        },
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        ...baseTiu,
        id: `guest-fixture-tiu-${i + 1}`,
        displayOrder: 5 + i + 1,
        stem: `${baseTiu.stem} (Sampel TIU ${i + 1})`,
        qualityReview: {
          ...baseTiu.qualityReview,
          dedupNormalizedHash: `guest-fixture-tiu-hash-${i + 1}`,
        },
        stemImages:
          i < 2
            ? [
                {
                  assetId: `guest-fixture-fig-${i + 1}`,
                  path: `tests/fixtures/guest-fig-${i + 1}.svg`,
                  mimeType: "image/svg+xml",
                  width: 640,
                  height: 280,
                  altText: `Diagram figural sampel ${i + 1}`,
                  svgContent: inlineSvg,
                },
              ]
            : [],
      })),
      ...Array.from({ length: 7 }, (_, i) => ({
        ...baseTkp,
        id: `guest-fixture-tkp-${i + 1}`,
        displayOrder: 11 + i + 1,
        stem: `${baseTkp.stem} (Sampel TKP ${i + 1})`,
        qualityReview: {
          ...baseTkp.qualityReview,
          dedupNormalizedHash: `guest-fixture-tkp-hash-${i + 1}`,
        },
      })),
    ];
    const pkgJson = {
      ...baseFixture,
      package: {
        ...baseFixture.package,
        packageId: "skd-2026-p1",
        version: "1.0.99",
        title: "Simulasi SKD CPNS 2026 — Guest Fixture",
        sectionQuotas: { TWK: 5, TIU: 6, TKP: 7 },
        scoringRules: {
          ...baseFixture.package.scoringRules,
          TWK: { ...baseFixture.package.scoringRules.TWK, maxScore: 25 },
          TIU: { ...baseFixture.package.scoringRules.TIU, maxScore: 30 },
          TKP: { ...baseFixture.package.scoringRules.TKP, maxScore: 35 },
          maxTotal: 90,
        },
      },
      questions,
    };
    await publishPackage(db, pkgJson, { allowSyntheticQuotas: true });
  });

  afterAll(async () => {
    await closeDb();
  });

  it("caps Guest Preview to 15 questions (4 TWK, 5 TIU incl. SVG, 6 TKP), leaks zero keys, writes zero DB rows, and serves PDF", async () => {
    const db = getDb();
    const [{ value: usersBefore }] = await db.select({ value: count() }).from(user);
    const [{ value: attemptsBefore }] = await db
      .select({ value: count() })
      .from(attempt);
    const [{ value: answersBefore }] = await db
      .select({ value: count() })
      .from(attemptAnswer);

    // 1. Enter guest mode → sets HttpOnly session-only cookie
    const enterRes = await enterGuestAction(
      makePostArgs(`${ORIGIN}/api/guest/enter`)
    );
    expect(enterRes.status).toBe(200);
    const setCookie = enterRes.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("tryout_guest=1");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).not.toContain("Max-Age=");

    const guestCookie = "tryout_guest=1";

    // 2. Start guest attempt without guest cookie is rejected (401)
    const unauthStart = await startGuestAction(
      makePostArgs(`${ORIGIN}/api/guest/start`, {
        packageKey: "skd-2026-p1",
        ruleProfileCode: "umum",
        extendedTime: false,
      })
    );
    expect(unauthStart.status).toBe(401);

    // 3. Start guest attempt with guest cookie → strictly limited to 15 items (4/5/6)
    const startRes = await startGuestAction(
      makePostArgs(
        `${ORIGIN}/api/guest/start`,
        {
          packageKey: "skd-2026-p1",
          ruleProfileCode: "umum",
          extendedTime: false,
        },
        { Cookie: guestCookie }
      )
    );
    expect(startRes.status).toBe(200);
    const started = await startRes.json();
    expect(typeof started.guestToken).toBe("string");
    expect(started.attempt.durationSeconds).toBe(15 * 60);
    expect(started.attempt.items).toHaveLength(GUEST_PREVIEW_TOTAL_ITEMS);

    const bySection = { TWK: 0, TIU: 0, TKP: 0 };
    let tiuWithImage = 0;
    for (const item of started.attempt.items) {
      bySection[item.section as keyof typeof bySection] += 1;
      if (item.section === "TIU" && item.stemImages.length > 0) {
        tiuWithImage += 1;
      }
    }
    expect(bySection).toEqual(GUEST_PREVIEW_QUOTAS);
    expect(tiuWithImage).toBeGreaterThanOrEqual(1);

    // Anti-leakage check
    const rawStart = JSON.stringify(started);
    expect(rawStart).not.toContain('"points"');
    expect(rawStart).not.toContain("explanationRationale");

    // 4. Tampered guest token is rejected
    const tamperedToken = `${started.guestToken.slice(0, -2)}AA`;
    expect(() => verifyGuestToken(tamperedToken)).toThrow();
    const badGradeRes = await gradeGuestAction(
      makePostArgs(
        `${ORIGIN}/api/guest/grade`,
        { guestToken: tamperedToken, reason: "MANUAL", answers: [] },
        { Cookie: guestCookie }
      )
    );
    expect(badGradeRes.status).toBe(400);

    // 5. Grade guest answers (answer Q1 TWK + Q10 TKP, leave rest blank)
    const firstTwk = started.attempt.items[0];
    const firstTkp = started.attempt.items.find(
      (i: { section: string }) => i.section === "TKP"
    );
    const answers = [
      { questionId: firstTwk.id, selectedOptionKey: "A", isFlagged: true },
      { questionId: firstTkp.id, selectedOptionKey: "B", isFlagged: false },
    ];

    const gradeRes = await gradeGuestAction(
      makePostArgs(
        `${ORIGIN}/api/guest/grade`,
        { guestToken: started.guestToken, reason: "MANUAL", answers },
        { Cookie: guestCookie }
      )
    );
    expect(gradeRes.status).toBe(200);
    const graded = await gradeRes.json();
    expect(graded.summary.assessment).toBe("NOT_APPLICABLE");
    expect(graded.summary.maxTotalScore).toBe(75); // 4*5 + 5*5 + 6*5
    expect(graded.review.items).toHaveLength(GUEST_PREVIEW_TOTAL_ITEMS);
    expect(graded.review.items[0].explanation.rationale.length).toBeGreaterThan(10);

    // 6. On-demand PDF for guest
    const pdfRes = await guestPdfAction(
      makePostArgs(
        `${ORIGIN}/api/guest/pdf`,
        { guestToken: started.guestToken, reason: "MANUAL", answers },
        { Cookie: guestCookie }
      )
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuf.subarray(0, 5).toString("utf-8")).toBe("%PDF-");

    // 7. Exit guest mode clears cookie
    const exitRes = await exitGuestAction(
      makePostArgs(`${ORIGIN}/api/guest/exit`)
    );
    expect(exitRes.status).toBe(200);
    expect(exitRes.headers.get("Set-Cookie")).toContain("Max-Age=0");

    // 8. Assert ZERO rows were inserted into user, attempt, or attempt_answer!
    const [{ value: usersAfter }] = await db.select({ value: count() }).from(user);
    const [{ value: attemptsAfter }] = await db
      .select({ value: count() })
      .from(attempt);
    const [{ value: answersAfter }] = await db
      .select({ value: count() })
      .from(attemptAnswer);

    expect(usersAfter).toBe(usersBefore);
    expect(attemptsAfter).toBe(attemptsBefore);
    expect(answersAfter).toBe(answersBefore);
  });
});
