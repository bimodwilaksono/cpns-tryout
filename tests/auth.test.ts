import crypto from "node:crypto";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.NODE_ENV = "test";

import { closeDb, getDb } from "../app/db";
import { user } from "../app/db/schema";
import {
  assertSameOrigin,
  errorJson,
  privateJson,
  sanitizeReturnTo,
} from "../app/lib/http.server";
import {
  createTestSessionForUser,
  requireApiUser,
  requirePageUser,
} from "../app/lib/session.server";

describe("Slice 2 — Authentication, Guards & HTTP Helpers", () => {
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    const db = getDb();
    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    });
  });

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      const db = getDb();
      await db.delete(user).where(inArray(user.id, createdUserIds));
      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await closeDb();
  });

  it("sanitizeReturnTo blocks open redirects and accepts safe relative paths", () => {
    expect(sanitizeReturnTo("//evil.com")).toBe("/paket");
    expect(sanitizeReturnTo("https://evil.com")).toBe("/paket");
    expect(sanitizeReturnTo("http://evil.com/paket")).toBe("/paket");
    expect(sanitizeReturnTo("javascript:alert(1)")).toBe("/paket");
    expect(sanitizeReturnTo("/\\evil.com")).toBe("/paket");
    expect(sanitizeReturnTo("/masuk")).toBe("/paket");
    expect(sanitizeReturnTo("/masuk?next=/paket")).toBe("/paket");
    expect(sanitizeReturnTo("")).toBe("/paket");
    expect(sanitizeReturnTo(null)).toBe("/paket");

    expect(sanitizeReturnTo("/tryout/abc")).toBe("/tryout/abc");
    expect(sanitizeReturnTo("/paket/skd-2026-p1?tab=info")).toBe(
      "/paket/skd-2026-p1?tab=info"
    );
  });

  it("privateJson and errorJson always enforce Cache-Control: private, no-store", async () => {
    const okRes = privateJson({ ok: true });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await okRes.json()).toEqual({ ok: true });

    const errRes = errorJson(400, "BAD_REQUEST", "Permintaan tidak valid.");
    expect(errRes.status).toBe(400);
    expect(errRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await errRes.json()).toEqual({
      error: {
        code: "BAD_REQUEST",
        message: "Permintaan tidak valid.",
      },
    });
  });

  it("assertSameOrigin rejects foreign Origin with 403 INVALID_ORIGIN and accepts same-origin", async () => {
    const foreignReq = new Request("http://localhost:5173/api/attempts", {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
      },
    });

    let caught: unknown;
    try {
      assertSameOrigin(foreignReq);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Response);
    const response = caught as Response;
    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      error: {
        code: "INVALID_ORIGIN",
        message: "Permintaan lintas-origin tidak diizinkan.",
      },
    });

    const sameOriginReq = new Request("http://localhost:5173/api/attempts", {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
      },
    });
    expect(() => assertSameOrigin(sameOriginReq)).not.toThrow();

    const sameRefererReq = new Request("http://localhost:5173/api/attempts", {
      method: "PUT",
      headers: {
        Referer: "http://localhost:5173/tryout/123",
      },
    });
    expect(() => assertSameOrigin(sameRefererReq)).not.toThrow();

    const getReq = new Request("http://localhost:5173/api/packages", {
      method: "GET",
      headers: {
        Origin: "https://evil.example",
      },
    });
    expect(() => assertSameOrigin(getReq)).not.toThrow();
  });

  it("requireApiUser rejects signed-out requests with 401 SIGN_IN_REQUIRED and private, no-store", async () => {
    const req = new Request("http://localhost:5173/api/packages");

    let caught: unknown;
    try {
      await requireApiUser(req);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Response);
    const response = caught as Response;
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      error: {
        code: "SIGN_IN_REQUIRED",
        message: "Silakan masuk terlebih dahulu.",
      },
    });
  });

  it("requirePageUser redirects signed-out requests to /masuk?next=...", async () => {
    const req = new Request("http://localhost:5173/tryout/abc?soal=5");

    let caught: unknown;
    try {
      await requirePageUser(req);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Response);
    const response = caught as Response;
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      `/masuk?next=${encodeURIComponent("/tryout/abc?soal=5")}`
    );
  });

  it("requireApiUser and requirePageUser succeed for an authenticated Better Auth session", async () => {
    const uniqueEmail = `peserta-${crypto.randomUUID()}@contoh.id`;
    const created = await createTestSessionForUser({
      email: uniqueEmail,
      name: "Budi Santoso",
    });
    createdUserIds.push(created.userId);

    const apiReq = new Request("http://localhost:5173/api/packages", {
      headers: created.headers,
    });
    const apiAuth = await requireApiUser(apiReq);
    expect(apiAuth.user.id).toBe(created.userId);
    expect(apiAuth.user.email).toBe(uniqueEmail);

    const pageReq = new Request("http://localhost:5173/paket", {
      headers: created.headers,
    });
    const pageAuth = await requirePageUser(pageReq);
    expect(pageAuth.user.id).toBe(created.userId);
  });
});
