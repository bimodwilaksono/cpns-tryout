import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createLogger,
  getLogLevel,
  logger,
  redactEmail,
  redactUrlCredentials,
  sanitizeLogData,
  serializeError,
  setLogSink,
  type LogEntry,
} from "../app/lib/logger.server";

const ENV_KEYS = ["LOG_LEVEL", "NODE_ENV", "VITEST"] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
});

afterEach(() => {
  setLogSink(null);
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

/** Captures emitted entries through the test sink. */
function captureEntries(): LogEntry[] {
  const entries: LogEntry[] = [];
  setLogSink((entry) => {
    entries.push(entry);
  });
  return entries;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

describe("getLogLevel", () => {
  it("accepts every supported level, case-insensitively", () => {
    for (const level of ["debug", "info", "warn", "error", "silent"] as const) {
      process.env.LOG_LEVEL = level;
      expect(getLogLevel()).toBe(level);
      process.env.LOG_LEVEL = level.toUpperCase();
      expect(getLogLevel()).toBe(level);
      process.env.LOG_LEVEL = `  ${level}  `;
      expect(getLogLevel()).toBe(level);
    }
  });

  it("falls back to silent under a test runner for unknown values", () => {
    process.env.LOG_LEVEL = "verbose";
    process.env.NODE_ENV = "test";
    process.env.VITEST = "true";
    expect(getLogLevel()).toBe("silent");
  });

  it("falls back to info outside tests when LOG_LEVEL is unset or invalid", () => {
    process.env.NODE_ENV = "production";
    delete process.env.VITEST;
    delete process.env.LOG_LEVEL;
    expect(getLogLevel()).toBe("info");

    process.env.LOG_LEVEL = "nonsense";
    expect(getLogLevel()).toBe("info");
  });

  it("is silent by default in this test process", () => {
    delete process.env.LOG_LEVEL;
    process.env.NODE_ENV = "test";
    expect(getLogLevel()).toBe("silent");
  });
});

describe("sanitizeLogData — sensitive keys", () => {
  it.each([
    "password",
    "passwordHash",
    "passwd",
    "secret",
    "secretAccessKey",
    "token",
    "refreshToken",
    "cookie",
    "authorization",
    "apiKey",
    "api_key",
    "api-key",
    "accessKeyId",
    "access_key_id",
    "privateKey",
    "sessionId",
    "credential",
    "signature",
    "points",
    "optionRationales",
    "option_rationales",
    "explanation",
    "svgContent",
    "inlineContent",
    "inline_content",
    "selectedOptionKey",
    "selected_option_key",
  ])("redacts the %s key", (key) => {
    const out = asRecord(sanitizeLogData({ [key]: "super-secret-value" }));
    expect(out[key]).toBe("[REDACTED]");
  });

  it("matches keys case-insensitively", () => {
    const out = asRecord(
      sanitizeLogData({ PASSWORD: "a", Authorization: "b", API_KEY: "c" })
    );
    expect(out.PASSWORD).toBe("[REDACTED]");
    expect(out.Authorization).toBe("[REDACTED]");
    expect(out.API_KEY).toBe("[REDACTED]");
  });

  it("redacts recursively inside nested objects and arrays", () => {
    const out = asRecord(
      sanitizeLogData({
        attempt: {
          id: "attempt-1",
          user: { email: "budi@example.com", password: "hunter2" },
        },
        items: [
          { itemId: "i-1", points: 5 },
          { itemId: "i-2", selectedOptionKey: "B" },
        ],
      })
    );

    const attempt = asRecord(out.attempt);
    const user = asRecord(attempt.user);
    expect(user.password).toBe("[REDACTED]");
    expect(attempt.id).toBe("attempt-1");

    const items = out.items as Array<Record<string, unknown>>;
    expect(items[0].points).toBe("[REDACTED]");
    expect(items[0].itemId).toBe("i-1");
    expect(items[1].selectedOptionKey).toBe("[REDACTED]");
  });

  it("keeps non-sensitive operational fields intact", () => {
    const out = asRecord(
      sanitizeLogData({ status: 500, code: "INTERNAL_ERROR", attemptId: "a-1" })
    );
    expect(out).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      attemptId: "a-1",
    });
  });

  it("never leaks a secret through JSON.stringify", () => {
    const payload = {
      password: "hunter2",
      nested: { token: "tok_live_123", list: [{ secret: "s3cr3t" }] },
      note: "user budi@example.com with postgresql://u:p4ss@db:5432/app",
    };
    const json = JSON.stringify(sanitizeLogData(payload));
    expect(json).not.toContain("hunter2");
    expect(json).not.toContain("tok_live_123");
    expect(json).not.toContain("s3cr3t");
    expect(json).not.toContain("budi@example.com");
    expect(json).not.toContain("p4ss");
  });
});

describe("redactUrlCredentials", () => {
  it.each([
    ["postgresql://user:pw@localhost:5432/tryout_cpns", "postgresql"],
    ["postgres://user:pw@localhost:5432/tryout_cpns", "postgres"],
    ["https://user:pw@example.com/path", "https"],
    ["http://user:pw@example.com/path", "http"],
    ["redis://user:pw@cache:6379", "redis"],
    ["amqp://user:pw@broker:5672", "amqp"],
  ])("masks credentials in %s", (url, scheme) => {
    const out = redactUrlCredentials(url);
    expect(out).toBe(`${scheme}://[REDACTED]@${url.split("@")[1]}`);
    expect(out).not.toContain("pw");
  });

  it("leaves credential-free URLs untouched", () => {
    const url = "https://example.com/api/health";
    expect(redactUrlCredentials(url)).toBe(url);
  });

  it("masks URL credentials inside free-text values", () => {
    const out = asRecord(
      sanitizeLogData({ detail: "connect failed: postgresql://app:topsecret@db:5432/app" })
    );
    expect(out.detail).toBe("connect failed: postgresql://[REDACTED]@db:5432/app");
  });
});

describe("redactEmail", () => {
  it("keeps the first character and the domain", () => {
    expect(redactEmail("budi@example.com")).toBe("b***@example.com");
    expect(redactEmail("a@example.com")).toBe("a***@example.com");
    expect(redactEmail("admin.santoso@example.co.id")).toBe(
      "a***@example.co.id"
    );
  });

  it("masks every address in a longer message", () => {
    const out = redactEmail("invite sent to budi@example.com and siti@example.org");
    expect(out).toBe("invite sent to b***@example.com and s***@example.org");
  });

  it("does not touch strings without an address", () => {
    expect(redactEmail("no email here")).toBe("no email here");
  });

  it("masks emails nested in objects and arrays", () => {
    const out = asRecord(
      sanitizeLogData({ users: ["budi@example.com", { owner: "siti@example.org" }] })
    );
    const users = out.users as unknown[];
    expect(users[0]).toBe("b***@example.com");
    expect(asRecord(users[1]).owner).toBe("s***@example.org");
  });
});

describe("sanitizeLogData — auth headers", () => {
  it("masks Bearer tokens", () => {
    const out = asRecord(
      sanitizeLogData({ note: "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc" })
    );
    expect(out.note).toBe("Authorization: Bearer [REDACTED]");
  });

  it("masks Basic credentials", () => {
    const out = asRecord(sanitizeLogData({ note: "Basic dXNlcjpwYXNz" }));
    expect(out.note).toBe("Basic [REDACTED]");
  });

  it("masks SigV4 authorization headers without leaking the signature", () => {
    const header =
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20260101/us-east-1/s3/aws4_request, " +
      "SignedHeaders=host;x-amz-date, Signature=deadbeefdeadbeefdeadbeef";
    const out = asRecord(sanitizeLogData({ note: header }));
    expect(out.note).toBe("AWS4-HMAC-SHA256 [REDACTED]");
    expect(out.note).not.toContain("deadbeef");
    expect(out.note).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });

  it("masks a bare SigV4 marker", () => {
    const out = asRecord(sanitizeLogData({ note: "AWS4-HMAC-SHA256 deadbeefcafe" }));
    expect(out.note).toBe("AWS4-HMAC-SHA256 [REDACTED]");
  });

  it("masks SigV4 headers whose parameters are reordered", () => {
    const header =
      "AWS4-HMAC-SHA256 Signature=deadbeefdeadbeef, " +
      "Credential=AKIAIOSFODNN7EXAMPLE/20260101/us-east-1/s3/aws4_request, " +
      "SignedHeaders=host;x-amz-date";
    const out = asRecord(sanitizeLogData({ note: header }));
    expect(out.note).toBe("AWS4-HMAC-SHA256 [REDACTED]");
    expect(String(out.note)).not.toContain("deadbeef");
    expect(String(out.note)).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });

  it("stops SigV4 redaction at the enclosing quote", () => {
    const out = asRecord(
      sanitizeLogData({
        note: 'sent "AWS4-HMAC-SHA256 Credential=AKIA/x, Signature=deadbeef" ok',
      })
    );
    expect(out.note).toBe('sent "AWS4-HMAC-SHA256 [REDACTED]" ok');
  });
});

describe("sanitizeLogData — secret-bearing strings", () => {
  it("masks sensitive query parameters, including presigned-URL params", () => {
    const out = asRecord(
      sanitizeLogData({
        url: "https://api.example.com/v1/items?token=abc&code=xyz&X-Amz-Signature=deadbeef&keep=1",
      })
    );
    expect(out.url).toBe(
      "https://api.example.com/v1/items?token=[REDACTED]&code=[REDACTED]&X-Amz-Signature=[REDACTED]&keep=1"
    );
  });

  it("masks every sensitive query parameter in a longer message", () => {
    const out = asRecord(
      sanitizeLogData({
        detail:
          "GET /cb?access_token=aaa&refresh_token=bbb&id_token=ccc&api_key=ddd&sig=eee&page=2",
      })
    );
    const detail = String(out.detail);
    for (const secret of ["aaa", "bbb", "ccc", "ddd", "eee"]) {
      expect(detail).not.toContain(secret);
    }
    expect(detail).toContain("&page=2");
    expect(detail.match(/\[REDACTED\]/g)).toHaveLength(5);
  });

  it("masks JSON-embedded secrets inside a string value", () => {
    const out = asRecord(
      sanitizeLogData({ payload: '{"password":"p1","token":"t2","keep":"ok"}' })
    );
    expect(out.payload).toBe(
      '{"password":"[REDACTED]","token":"[REDACTED]","keep":"ok"}'
    );
  });

  it("masks username-only URL userinfo and the extra schemes", () => {
    expect(redactUrlCredentials("https://budi@example.com/private")).toBe(
      "https://[REDACTED]@example.com/private"
    );
    expect(redactUrlCredentials("rediss://cache:pw@redis:6379")).toBe(
      "rediss://[REDACTED]@redis:6379"
    );
    expect(redactUrlCredentials("amqps://user:pw@broker:5671")).toBe(
      "amqps://[REDACTED]@broker:5671"
    );
    expect(redactUrlCredentials("mongodb+srv://user:pw@cluster/db")).toBe(
      "mongodb+srv://[REDACTED]@cluster/db"
    );
  });
});

describe("sanitizeLogData — structural safety", () => {
  it("replaces circular references", () => {
    const node: Record<string, unknown> = { id: "a" };
    node.self = node;
    const out = asRecord(sanitizeLogData(node));
    expect(out.id).toBe("a");
    expect(out.self).toBe("[Circular]");
  });

  it("keeps shared (non-circular) references", () => {
    const shared = { id: "shared" };
    const out = asRecord(sanitizeLogData({ a: shared, b: shared }));
    expect(out.a).toEqual({ id: "shared" });
    expect(out.b).toEqual({ id: "shared" });
  });

  it("caps recursion depth", () => {
    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 10; i += 1) {
      deep = { nested: deep };
    }
    expect(JSON.stringify(sanitizeLogData(deep))).toContain("[MaxDepth]");
  });

  it("caps arrays at 50 items", () => {
    const out = sanitizeLogData(
      Array.from({ length: 60 }, (_, index) => index)
    ) as unknown[];
    expect(out).toHaveLength(51);
    expect(out[49]).toBe(49);
    expect(out[50]).toBe("[Truncated]");
  });

  it("serializes Date, BigInt and non-finite numbers", () => {
    const out = asRecord(
      sanitizeLogData({
        at: new Date("2026-01-02T03:04:05.000Z"),
        big: BigInt("9007199254740993"),
        nan: Number.NaN,
        inf: Number.POSITIVE_INFINITY,
      })
    );
    expect(out.at).toBe("2026-01-02T03:04:05.000Z");
    expect(out.big).toBe("9007199254740993");
    expect(out.nan).toBe("NaN");
    expect(out.inf).toBe("Infinity");
  });

  it("serializes nested Error instances instead of dumping them raw", () => {
    const out = asRecord(
      sanitizeLogData({ error: new Error("db down") })
    );
    const error = asRecord(out.error);
    expect(error.name).toBe("Error");
    expect(error.message).toBe("db down");
  });

  it("returns primitives unchanged", () => {
    expect(sanitizeLogData("plain")).toBe("plain");
    expect(sanitizeLogData(42)).toBe(42);
    expect(sanitizeLogData(true)).toBe(true);
    expect(sanitizeLogData(null)).toBeNull();
    expect(sanitizeLogData(undefined)).toBeUndefined();
  });

  it("replaces invalid dates with a placeholder", () => {
    const out = asRecord(sanitizeLogData({ at: new Date(Number.NaN) }));
    expect(out.at).toBe("[InvalidDate]");
  });

  it("never executes getters on logged objects", () => {
    let calls = 0;
    const payload = {
      safe: "value",
      get danger(): string {
        calls += 1;
        throw new Error("getter must not run");
      },
    };

    const out = asRecord(sanitizeLogData(payload));

    expect(out.safe).toBe("value");
    expect(out.danger).toBeUndefined();
    expect(calls).toBe(0);
  });

  it("caps object keys at 50 and marks the truncation", () => {
    const wide: Record<string, number> = {};
    for (let index = 0; index < 60; index += 1) {
      wide[`k${index}`] = index;
    }

    const out = asRecord(sanitizeLogData(wide));

    expect(out.k0).toBe(0);
    expect(out.k49).toBe(49);
    expect(out.k50).toBeUndefined();
    expect(out.k59).toBeUndefined();
    expect(out["[Truncated]"]).toBe(true);
    expect(Object.keys(out)).toHaveLength(51);
  });

  it("bounds Map keys at 50 as well", () => {
    const wide = new Map<string, number>();
    for (let index = 0; index < 60; index += 1) {
      wide.set(`k${index}`, index);
    }

    const out = asRecord(sanitizeLogData({ wide }));
    const sanitized = asRecord(out.wide);

    expect(sanitized.k49).toBe(49);
    expect(sanitized.k50).toBeUndefined();
    expect(sanitized["[Truncated]"]).toBe(true);
  });

  it("bounds key names at 128 characters", () => {
    const out = asRecord(sanitizeLogData({ ["k".repeat(200)]: "v" }));
    const keys = Object.keys(out);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toHaveLength(128);
    expect(out[keys[0]]).toBe("v");
  });

  it("stops traversal after 250 visited nodes", () => {
    const wide = Array.from({ length: 50 }, (_, index) => ({
      id: index,
      a: index,
      b: index,
      c: index,
      d: index,
    }));

    const json = JSON.stringify(sanitizeLogData({ wide }));

    expect(json).toContain("[Truncated]");
    // The traversal really stopped early rather than emitting all 50 rows.
    expect(json).not.toContain('"id":49');
  });
});

describe("sanitizeLogData — truncation", () => {
  it("truncates strings longer than 512 characters", () => {
    const long = "a".repeat(600);
    const out = sanitizeLogData({ blob: long }) as Record<string, string>;
    expect(out.blob.length).toBe(512 + "...[truncated]".length);
    expect(out.blob.endsWith("...[truncated]")).toBe(true);
    expect(out.blob.startsWith("a".repeat(512))).toBe(true);
  });

  it("leaves strings of exactly 512 characters alone", () => {
    const exact = "b".repeat(512);
    const out = sanitizeLogData({ blob: exact }) as Record<string, string>;
    expect(out.blob).toBe(exact);
  });

  it("bounds huge strings before running the redaction regexes", () => {
    const huge =
      "x".repeat(5000) + " postgresql://app:topsecret@db:5432/app";
    const out = sanitizeLogData({ blob: huge }) as Record<string, string>;
    expect(out.blob).toHaveLength(512 + "...[truncated]".length);
    expect(out.blob.endsWith("...[truncated]")).toBe(true);
    // Everything past the input bound — including the credentials — is gone.
    expect(out.blob).not.toContain("topsecret");
    expect(out.blob).not.toContain("postgresql");
  });
});

describe("serializeError", () => {
  it("returns name and message for Error instances", () => {
    process.env.NODE_ENV = "test";
    const out = serializeError(new TypeError("bad input"));
    expect(out.name).toBe("TypeError");
    expect(out.message).toBe("bad input");
  });

  it("includes the stack outside production", () => {
    process.env.NODE_ENV = "test";
    const out = serializeError(new Error("boom"));
    expect(typeof out.stack).toBe("string");
  });

  it("omits both message and stack in production", () => {
    process.env.NODE_ENV = "production";
    const out = serializeError(new Error("boom"));
    expect(out).toEqual({ name: "Error" });
    expect(out).not.toHaveProperty("message");
    expect(out).not.toHaveProperty("stack");
  });

  it("never emits a Drizzle-style message with bound parameters in production", () => {
    process.env.NODE_ENV = "production";
    const err = Object.assign(
      new Error(
        'Failed query: select "id" from "user" where "email" = $1\n' +
          "params: budi@example.com,postgresql://app:topsecret@db:5432/app"
      ),
      { code: "23505" }
    );

    const out = serializeError(err);
    // Only the error name plus a short identifier-shaped code survive.
    expect(out).toEqual({ name: "Error", code: "23505" });

    const json = JSON.stringify(out);
    expect(json).not.toContain("budi@example.com");
    expect(json).not.toContain("topsecret");
    expect(json).not.toContain("select");
    expect(json).not.toContain("Failed query");
  });

  it("drops free-form error codes in production", () => {
    process.env.NODE_ENV = "production";
    const err = Object.assign(new Error("boom"), {
      code: "leak: SELECT * FROM users WHERE email = 'budi@example.com'",
    });
    expect(serializeError(err)).toEqual({ name: "Error" });
  });

  it("redacts credentials, tokens and emails inside the message outside production", () => {
    process.env.NODE_ENV = "test";
    const out = serializeError(
      new Error(
        "connect postgresql://app:topsecret@db:5432/app for budi@example.com " +
          "with Bearer eyJhbGciOiJIUzI1NiJ9.payload"
      )
    );
    const message = String(out.message);
    expect(message).toContain("postgresql://[REDACTED]@db:5432/app");
    expect(message).toContain("b***@example.com");
    expect(message).toContain("Bearer [REDACTED]");
    expect(message).not.toContain("topsecret");
    expect(message).not.toContain("eyJhbGciOiJIUzI1NiJ9");
  });

  it("returns only a generic name for non-Error throwables in production", () => {
    process.env.NODE_ENV = "production";
    expect(serializeError("plain failure")).toEqual({ name: "UnknownError" });
    expect(serializeError({ code: "E_FAIL", password: "hunter2" })).toEqual({
      name: "UnknownError",
    });
    expect(
      JSON.stringify(serializeError("select * from users where email='a@b.co'"))
    ).not.toContain("select");
  });

  it("handles non-Error throwables outside production", () => {
    process.env.NODE_ENV = "test";
    expect(serializeError("plain failure")).toEqual({
      name: "NonError",
      message: "plain failure",
    });
    const out = serializeError({ code: "E_FAIL", password: "hunter2" });
    expect(out.name).toBe("NonError");
    expect(String(out.message)).not.toContain("hunter2");
  });
});

describe("logger emission", () => {
  it("emits a structured entry with ts, level, scope and event", () => {
    process.env.LOG_LEVEL = "info";
    const entries = captureEntries();
    const log = createLogger("api");

    log.info("api.request", { status: 200 });

    expect(entries).toHaveLength(1);
    expect(entries[0].level).toBe("info");
    expect(entries[0].scope).toBe("api");
    expect(entries[0].event).toBe("api.request");
    expect(entries[0].status).toBe(200);
    expect(Number.isNaN(Date.parse(entries[0].ts))).toBe(false);
  });

  it("filters below the configured level", () => {
    process.env.LOG_LEVEL = "warn";
    const entries = captureEntries();
    const log = createLogger("api");

    log.debug("a");
    log.info("b");
    log.warn("c");
    log.error("d");

    expect(entries.map((entry) => entry.event)).toEqual(["c", "d"]);
  });

  it("emits nothing when silent", () => {
    process.env.LOG_LEVEL = "silent";
    const entries = captureEntries();
    logger.error("nope");
    expect(entries).toHaveLength(0);
  });

  it("defaults to silent in this test process without LOG_LEVEL", () => {
    delete process.env.LOG_LEVEL;
    process.env.NODE_ENV = "test";
    const entries = captureEntries();
    logger.error("nope");
    expect(entries).toHaveLength(0);
  });

  it("merges child context and lets call context win", () => {
    process.env.LOG_LEVEL = "debug";
    const entries = captureEntries();
    const log = createLogger("worker", { worker: "expire-attempts" }).child({
      requestId: "r-1",
    });

    log.debug("sweep_complete", { finalized: 3, requestId: "r-2" });

    expect(entries[0].worker).toBe("expire-attempts");
    expect(entries[0].requestId).toBe("r-2");
    expect(entries[0].finalized).toBe(3);
  });

  it("sanitizes context before serializing", () => {
    process.env.LOG_LEVEL = "info";
    const entries = captureEntries();
    const log = createLogger("api");

    log.warn("api.service_error", {
      status: 403,
      password: "hunter2",
      email: "budi@example.com",
    });

    expect(entries[0].password).toBe("[REDACTED]");
    expect(entries[0].email).toBe("b***@example.com");
    expect(JSON.stringify(entries[0])).not.toContain("hunter2");
  });

  it("does not let context override core fields", () => {
    process.env.LOG_LEVEL = "info";
    const entries = captureEntries();
    const log = createLogger("api");

    log.info("real_event", { event: "fake", level: "debug", scope: "other" });

    expect(entries[0].event).toBe("real_event");
    expect(entries[0].level).toBe("info");
    expect(entries[0].scope).toBe("api");
  });

  it("writes JSON to console.error for warn/error and console.log otherwise", () => {
    process.env.LOG_LEVEL = "debug";
    setLogSink(null);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const log = createLogger("http");

    log.debug("d");
    log.info("i");
    log.warn("w");
    log.error("e");

    expect(logSpy).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledTimes(2);

    const parsed = JSON.parse(String(errorSpy.mock.calls[0][0])) as LogEntry;
    expect(parsed.level).toBe("warn");
    expect(parsed.scope).toBe("http");
    expect(parsed.event).toBe("w");
  });
});

describe("logger emission — never throws", () => {
  it("does not run (or throw from) a getter on the call context", () => {
    process.env.LOG_LEVEL = "info";
    const entries = captureEntries();
    const log = createLogger("api");
    let calls = 0;
    const context: Record<string, unknown> = { attemptId: "a-1" };
    Object.defineProperty(context, "explode", {
      enumerable: true,
      configurable: true,
      get() {
        calls += 1;
        throw new Error("getter must not run");
      },
    });

    expect(() => log.info("api.request", context)).not.toThrow();

    expect(calls).toBe(0);
    expect(entries).toHaveLength(1);
    expect(entries[0].attemptId).toBe("a-1");
    expect(entries[0].explode).toBeUndefined();
  });

  it("does not throw when the sink itself throws", () => {
    process.env.LOG_LEVEL = "info";
    setLogSink(() => {
      throw new Error("sink is down");
    });
    const log = createLogger("api");

    expect(() => log.info("api.request", { status: 200 })).not.toThrow();
    expect(() =>
      log.error("api.unhandled_error", { status: 500, error: new Error("boom") })
    ).not.toThrow();
  });

  it("does not throw on hostile objects nested in the context", () => {
    process.env.LOG_LEVEL = "info";
    captureEntries();
    const log = createLogger("api");
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("hostile ownKeys");
        },
        getOwnPropertyDescriptor() {
          throw new Error("hostile descriptor");
        },
      }
    );

    expect(() => log.error("api.unhandled_error", { hostile })).not.toThrow();
  });

  it("keeps logging after a hostile context", () => {
    process.env.LOG_LEVEL = "info";
    const entries = captureEntries();
    const log = createLogger("api");
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("hostile ownKeys");
        },
      }
    );

    expect(() => log.error("api.hostile", { hostile })).not.toThrow();
    log.info("api.after", { status: 200 });

    expect(entries.map((entry) => entry.event)).toEqual(["api.after"]);
  });
});
