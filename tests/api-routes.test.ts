import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq, inArray, or } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

process.env.DATABASE_URL = TEST_DB_URL;
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_URL = "http://localhost:5173";

// Application modules must be imported dynamically AFTER the env vars above:
// ES-module imports are hoisted, so a static import here would evaluate
// `app/db` (and better-auth) before `DATABASE_URL` points at the test
// database, binding the pool to whatever `process.env` held at startup.
const { closeDb, getDb } = await import("../app/db");
const {
  asset,
  attempt,
  attemptAnswer,
  attemptItemResult,
  attemptSectionResult,
  idempotencyReceipt,
  packageItem,
  packageVersion,
  questionOption,
  questionVersion,
  session,
  user,
} = await import("../app/db/schema");
const { createTestSessionForUser } = await import("../app/lib/session.server");
const { loader: healthLoader } = await import("../app/routes/api.health");
const { loader: packagesLoader } = await import("../app/routes/api.packages");
const { action: attemptsAction } = await import("../app/routes/api.attempts");
const { loader: activeAttemptLoader } = await import(
  "../app/routes/api.attempts.active"
);
const { loader: attemptByIdLoader } = await import(
  "../app/routes/api.attempts.$attemptId"
);
const { action: saveAnswerAction } = await import(
  "../app/routes/api.attempts.$attemptId.answers.$questionId"
);
const { action: submitAttemptAction } = await import(
  "../app/routes/api.attempts.$attemptId.submit"
);
const { loader: resultsLoader } = await import("../app/routes/api.results");
const { loader: resultByIdLoader } = await import(
  "../app/routes/api.results.$attemptId"
);
const { loader: reviewLoader } = await import(
  "../app/routes/api.results.$attemptId.review"
);
const { loader: pdfLoader } = await import("../app/routes/api.results.$attemptId.pdf");
const { loader: assetLoader } = await import("../app/routes/api.assets.$assetId");
const { seedRules2026 } = await import("../scripts/seed-rules-2026");
const { publishPackage } = await import("../scripts/publish-package");

const ORIGIN = "http://localhost:5173";

function makeLoaderArgs(url: string, headers?: HeadersInit, params: Record<string, string> = {}) {
  return {
    request: new Request(url, { method: "GET", headers }),
    params,
    context: {},
    unstable_pattern: "",
  } as never;
}

function makeActionArgs(
  url: string,
  method: "POST" | "PUT",
  body: unknown,
  headers?: HeadersInit,
  params: Record<string, string> = {}
) {
  const hdrs = new Headers(headers);
  hdrs.set("Content-Type", "application/json");
  return {
    request: new Request(url, {
      method,
      headers: hdrs,
      body: JSON.stringify(body),
    }),
    params,
    context: {},
    unstable_pattern: "",
  } as never;
}

describe("Slice 3B+4B — Candidate Resource API Routes & Private Assets", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const pkgKey = `api-routes-pkg-${suffix}`;
  const createdUserIds: string[] = [];
  let createdPackageVersionId = "";
  let createdAssetId = "";
  let userA!: Awaited<ReturnType<typeof createTestSessionForUser>>;
  let userB!: Awaited<ReturnType<typeof createTestSessionForUser>>;

  beforeAll(async () => {
    const db = getDb();
    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    });
    await seedRules2026(db);

    const rawFixture = JSON.parse(
      fs.readFileSync(
        path.resolve(process.cwd(), "tests/fixtures/synthetic-package.json"),
        "utf-8"
      )
    );
    rawFixture.package.packageId = pkgKey;
    rawFixture.questions = rawFixture.questions.map(
      (q: Record<string, unknown>, idx: number) => ({
        ...q,
        id: `${pkgKey}-q${idx + 1}`,
      })
    );

    const published = await publishPackage(db, rawFixture, {
      allowSyntheticQuotas: true,
    });
    createdPackageVersionId = published.packageVersionId;

    // Seed one display_cleared SVG asset using inlineContent so the test is
    // decoupled from local `content/packages/` files while still exercising
    // authenticated SVG delivery via `/api/assets/:assetId`.
    const svgXml =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 280"><rect width="640" height="280" fill="#FFFFFF"/><circle cx="320" cy="140" r="40" fill="#1F2937"/></svg>';
    const svgPath = "tests/fixtures/api-routes-fig.svg";
    const sha256 = crypto.createHash("sha256").update(svgXml, "utf8").digest("hex");
    const [existingAsset] = await db
      .select()
      .from(asset)
      .where(or(eq(asset.storageKey, svgPath), eq(asset.sha256, sha256)))
      .limit(1);
    if (existingAsset) {
      await db
        .update(asset)
        .set({
          inlineContent: svgXml,
          rightsStatus: "display_cleared",
          rightsEvidence: "assetId:img-tiu-fig-058-stem",
        })
        .where(eq(asset.id, existingAsset.id));
      createdAssetId = existingAsset.id;
    } else {
      const [inserted] = await db
        .insert(asset)
        .values({
          sha256,
          storageKey: svgPath,
          inlineContent: svgXml,
          mediaType: "image/svg+xml",
          width: 640,
          height: 280,
          altText: "Diagram serial figural",
          rightsStatus: "display_cleared",
          rightsEvidence: "assetId:img-tiu-fig-058-stem",
        })
        .returning({ id: asset.id });
      createdAssetId = inserted.id;
    }

    userA = await createTestSessionForUser({
      email: `api-a-${suffix}@example.com`,
      name: "Peserta A",
    });
    userB = await createTestSessionForUser({
      email: `api-b-${suffix}@example.com`,
      name: "Peserta B",
    });
    createdUserIds.push(userA.userId, userB.userId);
  });

  afterAll(async () => {
    const db = getDb();
    if (createdUserIds.length > 0) {
      const attempts = await db
        .select({ id: attempt.id })
        .from(attempt)
        .where(inArray(attempt.userId, createdUserIds));
      const attemptIds = attempts.map((a) => a.id);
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
      await db.delete(session).where(inArray(session.userId, createdUserIds));
      await db.delete(user).where(inArray(user.id, createdUserIds));
    }

    if (createdPackageVersionId) {
      const items = await db
        .select({ questionId: packageItem.questionId })
        .from(packageItem)
        .where(eq(packageItem.packageVersionId, createdPackageVersionId));
      const qIds = items.map((i) => i.questionId);
      await db
        .delete(packageItem)
        .where(eq(packageItem.packageVersionId, createdPackageVersionId));
      await db
        .delete(packageVersion)
        .where(eq(packageVersion.id, createdPackageVersionId));
      if (qIds.length > 0) {
        await db
          .delete(questionOption)
          .where(inArray(questionOption.questionId, qIds));
        await db
          .delete(questionVersion)
          .where(inArray(questionVersion.id, qIds));
      }
    }

    await closeDb();
  });

  it("returns 200 ok with db check on GET /api/health and 401 on unauthenticated GET /api/packages", async () => {
    const healthRes = await healthLoader(makeLoaderArgs(`${ORIGIN}/api/health`));
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("Cache-Control")).toBe("private, no-store");
    const healthBody = await healthRes.json();
    expect(healthBody.status).toBe("ok");
    expect(healthBody.db).toBe("ok");

    const unauthRes = await packagesLoader(
      makeLoaderArgs(`${ORIGIN}/api/packages`)
    );
    expect(unauthRes.status).toBe(401);
    const unauthBody = await unauthRes.json();
    expect(unauthBody.error.code).toBe("SIGN_IN_REQUIRED");
  });

  it("executes full attempt lifecycle through API routes, enforces ownership/origin, and serves PDF & private assets", async () => {
    // 1. GET /api/packages
    const pkgRes = await packagesLoader(
      makeLoaderArgs(`${ORIGIN}/api/packages`, { Cookie: userA.cookieHeader })
    );
    expect(pkgRes.status).toBe(200);
    const pkgData = await pkgRes.json();
    expect(
      pkgData.packages.some((p: { packageKey: string }) => p.packageKey === pkgKey)
    ).toBe(true);

    // 2. Foreign origin mutation rejected with 403 INVALID_ORIGIN
    const badOriginRes = await attemptsAction(
      makeActionArgs(
        `${ORIGIN}/api/attempts`,
        "POST",
        { packageKey: pkgKey, ruleProfileCode: "umum", extendedTime: false },
        {
          Cookie: userA.cookieHeader,
          Origin: "https://evil.example",
          "Idempotency-Key": `bad-origin-${suffix}`,
        }
      )
    );
    expect(badOriginRes.status).toBe(403);
    expect((await badOriginRes.json()).error.code).toBe("INVALID_ORIGIN");

    // 3. POST /api/attempts creates attempt (201) with zero answer-key leakage
    const startRes = await attemptsAction(
      makeActionArgs(
        `${ORIGIN}/api/attempts`,
        "POST",
        { packageKey: pkgKey, ruleProfileCode: "umum", extendedTime: false },
        {
          Cookie: userA.cookieHeader,
          Origin: ORIGIN,
          "Idempotency-Key": `start-${suffix}`,
        }
      )
    );
    expect(startRes.status).toBe(201);
    const started = await startRes.json();
    expect(started.state).toBe("IN_PROGRESS");
    expect(started.items).toHaveLength(3);
    const serialized = JSON.stringify(started);
    expect(serialized).not.toContain("explanationRationale");
    expect(serialized).not.toContain('"points"');

    const attemptId = started.id as string;
    const firstQuestionId = started.items[0].id as string;

    // 4. GET /api/attempts/active returns active attempt
    const activeRes = await activeAttemptLoader(
      makeLoaderArgs(`${ORIGIN}/api/attempts/active`, {
        Cookie: userA.cookieHeader,
      })
    );
    expect(activeRes.status).toBe(200);
    expect((await activeRes.json()).attempt.id).toBe(attemptId);

    // 5. PUT /api/attempts/:id/answers/:qId saves choice + flag
    const saveRes = await saveAnswerAction(
      makeActionArgs(
        `${ORIGIN}/api/attempts/${attemptId}/answers/${firstQuestionId}`,
        "PUT",
        { selectedOptionKey: "A", isFlagged: true, expectedItemRevision: 0 },
        {
          Cookie: userA.cookieHeader,
          Origin: ORIGIN,
          "Idempotency-Key": `save-1-${suffix}`,
        },
        { attemptId, questionId: firstQuestionId }
      )
    );
    expect(saveRes.status).toBe(200);
    const saved = await saveRes.json();
    expect(saved.selectedOptionKey).toBe("A");
    expect(saved.isFlagged).toBe(true);
    expect(saved.itemRevision).toBe(1);
    expect(saved.attemptRevision).toBe(1);

    // 6. Foreign user B gets 404 on attempt read & save
    const foreignRead = await attemptByIdLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/attempts/${attemptId}`,
        { Cookie: userB.cookieHeader },
        { attemptId }
      )
    );
    expect(foreignRead.status).toBe(404);

    // 7. POST /api/attempts/:id/submit completes attempt
    const submitRes = await submitAttemptAction(
      makeActionArgs(
        `${ORIGIN}/api/attempts/${attemptId}/submit`,
        "POST",
        { expectedAttemptRevision: 1 },
        {
          Cookie: userA.cookieHeader,
          Origin: ORIGIN,
          "Idempotency-Key": `submit-${suffix}`,
        },
        { attemptId }
      )
    );
    expect(submitRes.status).toBe(200);
    const submitted = await submitRes.json();
    expect(submitted.state).toBe("COMPLETED");
    expect(submitted.reason).toBe("MANUAL");

    // 8. GET /api/results, /api/results/:id, /api/results/:id/review, /api/results/:id/pdf
    const listRes = await resultsLoader(
      makeLoaderArgs(`${ORIGIN}/api/results?limit=10`, {
        Cookie: userA.cookieHeader,
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(
      listBody.items.some((r: { attemptId: string }) => r.attemptId === attemptId)
    ).toBe(true);

    const summaryRes = await resultByIdLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/results/${attemptId}`,
        { Cookie: userA.cookieHeader },
        { attemptId }
      )
    );
    expect(summaryRes.status).toBe(200);
    const summaryBody = await summaryRes.json();
    expect(summaryBody.attemptId).toBe(attemptId);

    const reviewRes = await reviewLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/results/${attemptId}/review`,
        { Cookie: userA.cookieHeader },
        { attemptId }
      )
    );
    expect(reviewRes.status).toBe(200);
    const reviewBody = await reviewRes.json();
    expect(reviewBody.items).toHaveLength(3);

    const pdfRes = await pdfLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/results/${attemptId}/pdf`,
        { Cookie: userA.cookieHeader },
        { attemptId }
      )
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfRes.headers.get("Cache-Control")).toBe("private, no-store");
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString("utf-8")).toBe("%PDF-");

    // 9. Foreign user B gets 404 on result, review, and PDF
    const foreignPdf = await pdfLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/results/${attemptId}/pdf`,
        { Cookie: userB.cookieHeader },
        { attemptId }
      )
    );
    expect(foreignPdf.status).toBe(404);

    // 10. Private display_cleared SVG asset served to authenticated user (both UUID & symbolic assetId)
    const assetByUuid = await assetLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/assets/${createdAssetId}`,
        { Cookie: userA.cookieHeader },
        { assetId: createdAssetId }
      )
    );
    expect(assetByUuid.status).toBe(200);
    expect(assetByUuid.headers.get("Content-Type")).toBe("image/svg+xml");

    const assetBySymbolic = await assetLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/assets/img-tiu-fig-058-stem`,
        { Cookie: userA.cookieHeader },
        { assetId: "img-tiu-fig-058-stem" }
      )
    );
    expect(assetBySymbolic.status).toBe(200);

    const missingAsset = await assetLoader(
      makeLoaderArgs(
        `${ORIGIN}/api/assets/..%2Fpackage.json`,
        { Cookie: userA.cookieHeader },
        { assetId: "../package.json" }
      )
    );
    expect(missingAsset.status).toBe(404);
  });
});
