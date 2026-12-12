/**
 * Structured, non-sensitive server logging.
 *
 * Every log line is a single JSON object written to stdout/stderr so it can be
 * shipped and searched without a parsing layer. The logger is intentionally
 * dependency-free and is safe to import from request handlers, services and
 * standalone workers (including `tsx app/worker/*`).
 *
 * Three rules drive the whole module:
 *   1. Exam content, credentials and personal data never reach a log line —
 *      `sanitizeLogData` masks them structurally (by key) and textually (by
 *      pattern) before anything is serialized.
 *   2. Callers pass small scalar context (ids, counts, statuses), never whole
 *      payloads. Redaction is a safety net, not a licence to log raw objects.
 *   3. Logging can never throw and never changes an API response: emission is
 *      wrapped, traversal is bounded and getters are never executed.
 */

export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";
export type LogContext = Record<string, unknown>;

export interface LogEntry {
  ts: string;
  level: Exclude<LogLevel, "silent">;
  scope: string;
  event: string;
  [key: string]: unknown;
}

export interface Logger {
  debug(event: string, context?: LogContext): void;
  info(event: string, context?: LogContext): void;
  warn(event: string, context?: LogContext): void;
  error(event: string, context?: LogContext): void;
  child(extraContext: LogContext): Logger;
}

/** Placeholder substituted for any value that must not be logged verbatim. */
export const REDACTED = "[REDACTED]";

const LOG_LEVELS: readonly LogLevel[] = [
  "debug",
  "info",
  "warn",
  "error",
  "silent",
];

const LEVEL_RANK: Record<Exclude<LogLevel, "silent">, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 50;
const MAX_KEY_LENGTH = 128;
/** Hard ceiling on visited nodes per `sanitizeLogData` call. */
const MAX_NODES = 250;
const MAX_STRING_LENGTH = 512;
/**
 * Input bound applied *before* the redaction regexes run, so a pathological
 * multi-megabyte string cannot turn logging into a CPU sink.
 */
const MAX_REDACT_INPUT_LENGTH = 2048;
const TRUNCATION_SUFFIX = "...[truncated]";
const TRUNCATED = "[Truncated]";

/**
 * Keys whose values are never logged. Matches on substrings on purpose: it must
 * catch `passwordHash`, `refreshToken`, `x-api-key`, `optionRationales`, the
 * exam scoring fields (`points`, `explanation`) and inline asset bytes
 * (`svgContent`, `inlineContent`) without an exhaustive allow-list.
 *
 * NOTE: this pattern must never carry the `g` flag — `RegExp#test` is stateful
 * with `lastIndex` and would skip keys on alternate calls.
 */
const SENSITIVE_KEY_PATTERN =
  /pass(word|wd)?|secret|token|cookie|authorization|api[-_]?key|access[-_]?key|private[-_]?key|session[-_]?id|credential|signature|points|option[-_]?rationales|explanation|svg[-_]?content|inline[-_]?content|selected[-_]?option[-_]?key/i;

/**
 * `scheme://user[:password]@host` — keeps the scheme, drops the userinfo
 * entirely (username-only URLs leak identifiers too).
 */
const URL_CREDENTIALS_PATTERN =
  /((?:https?|postgres(?:ql)?|rediss?|amqps?|mongodb(?:\+srv)?):\/\/)[^/\s@]+@/gi;

/** Secret-bearing query parameters, including presigned-URL SigV4 params. */
const SENSITIVE_QUERY_PARAM_PATTERN =
  /([?&](?:token|access_token|refresh_token|id_token|code|secret|password|passwd|api_key|apikey|key|sig|signature|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^&#\s]+/gi;

/**
 * `AWS4-HMAC-SHA256 ...` in any parameter order, up to the end of the line (or
 * the enclosing quote when the header is embedded in JSON).
 */
const AWS4_PATTERN = /AWS4-HMAC-SHA256\b[^\r\n"']*/gi;

/** `Authorization: Bearer <token>` / `Authorization: Basic <token>`. */
const AUTH_SCHEME_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;

/** Sensitive `"key": "value"` pairs embedded inside a larger string. */
const JSON_EMBEDDED_SECRET_PATTERN =
  /("(?:password|passwd|secret|token|cookie|authorization|accessKeyId|secretAccessKey|apiKey|svgContent|selectedOptionKey)"\s*:\s*")[^"]*(")/gi;

/** `local@domain.tld` — keeps the first character of the local part. */
const EMAIL_PATTERN =
  /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;

/** Error `code` values that are safe to emit verbatim (no free-form text). */
const SAFE_ERROR_CODE_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

let sink: ((entry: LogEntry, line: string) => void) | null = null;

/**
 * Replaces the default console writer. Used by tests to capture entries;
 * pass `null` to restore console output.
 */
export function setLogSink(
  next: ((entry: LogEntry, line: string) => void) | null
): void {
  sink = next;
}

/**
 * Resolves the active level from `LOG_LEVEL`. Unknown or unset values fall back
 * to `"silent"` under test runners and `"info"` everywhere else.
 */
export function getLogLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.trim().toLowerCase();
  if (raw && (LOG_LEVELS as readonly string[]).includes(raw)) {
    return raw as LogLevel;
  }
  if (process.env.NODE_ENV === "test" || process.env.VITEST === "true") {
    return "silent";
  }
  return "info";
}

/** Masks every email address in `value`, keeping the domain readable. */
export function redactEmail(value: string): string {
  return value.replace(EMAIL_PATTERN, "$1***@$2");
}

/** Masks credentials embedded in URLs (`postgresql://user:pass@host`). */
export function redactUrlCredentials(value: string): string {
  return value.replace(URL_CREDENTIALS_PATTERN, "$1[REDACTED]@");
}

/**
 * Applies every textual redaction rule, then truncates very long strings.
 *
 * The input is bounded *before* the regexes run so a huge attacker-controlled
 * string cannot stall the event loop; the result is truncated again afterwards.
 */
function redactString(value: string): string {
  let out =
    value.length > MAX_REDACT_INPUT_LENGTH
      ? value.slice(0, MAX_REDACT_INPUT_LENGTH)
      : value;

  out = redactUrlCredentials(out);
  out = out.replace(SENSITIVE_QUERY_PARAM_PATTERN, "$1[REDACTED]");
  out = out.replace(AWS4_PATTERN, "AWS4-HMAC-SHA256 [REDACTED]");
  out = out.replace(AUTH_SCHEME_PATTERN, "$1 [REDACTED]");
  out = out.replace(JSON_EMBEDDED_SECRET_PATTERN, "$1[REDACTED]$2");
  out = redactEmail(out);

  if (out.length > MAX_STRING_LENGTH) {
    out = `${out.slice(0, MAX_STRING_LENGTH)}${TRUNCATION_SUFFIX}`;
  }
  return out;
}

/** Reads a property defensively: getters may throw on exotic error objects. */
function readStringProperty(read: () => unknown): string | undefined {
  try {
    const value = read();
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** `err.code` is emitted only when it is a short, identifier-shaped string. */
function safeErrorCode(err: object): string | undefined {
  const code = readStringProperty(() => (err as { code?: unknown }).code);
  return code !== undefined && SAFE_ERROR_CODE_PATTERN.test(code)
    ? code
    : undefined;
}

/**
 * Normalizes an error for logging.
 *
 * In production only the error `name` (plus a safe `code`) is emitted: error
 * messages routinely carry Drizzle SQL with bound parameters, upstream response
 * bodies or user input, and none of that may reach a log line. Outside
 * production the `message` and `stack` are included, after the textual
 * redaction rules have been applied.
 */
export function serializeError(err: unknown): Record<string, unknown> {
  const isProduction = process.env.NODE_ENV === "production";

  if (err instanceof Error) {
    const name = readStringProperty(() => err.name) || "Error";
    const code = safeErrorCode(err);

    if (isProduction) {
      return { name, ...(code ? { code } : {}) };
    }

    const message = readStringProperty(() => err.message);
    const stack = readStringProperty(() => err.stack);
    return {
      name,
      message: message === undefined ? "[Unreadable message]" : redactString(message),
      ...(code ? { code } : {}),
      ...(stack ? { stack: redactString(stack) } : {}),
    };
  }

  // Never stringify an unknown throwable in production: its `toString()` can
  // echo request data verbatim.
  if (isProduction) {
    return { name: "UnknownError" };
  }

  const message =
    typeof err === "string"
      ? redactString(err)
      : redactString(stringifyUnknown(err));
  return { name: "NonError", message };
}

function stringifyUnknown(value: unknown): string {
  try {
    const json = JSON.stringify(
      sanitizeValue(value, 0, new WeakSet<object>(), { nodes: 0 })
    );
    return json === undefined ? "[Unserializable]" : json;
  } catch {
    return "[Unserializable]";
  }
}

/** Mutable per-call traversal budget shared by every recursion branch. */
interface SanitizeState {
  nodes: number;
}

/**
 * Deep-copies `value` into a JSON-safe, redacted structure.
 *
 * - keys matching {@link SENSITIVE_KEY_PATTERN} become `"[REDACTED]"`
 * - strings lose URL credentials, secret query params, SigV4/Bearer/Basic
 *   tokens, JSON-embedded secrets and email locals
 * - `Error` -> {@link serializeError}, `Date` -> ISO string, `BigInt` -> string
 * - getters/accessors are skipped (never executed, never allowed to throw)
 * - cycles -> `"[Circular]"`, depth > 6 -> `"[MaxDepth]"`
 * - arrays and object/Map keys cap at 50, key names at 128 chars
 * - the whole traversal stops after 250 visited nodes -> `"[Truncated]"`
 */
export function sanitizeLogData<T>(value: T): unknown {
  return sanitizeValue(value, 0, new WeakSet<object>(), { nodes: 0 });
}

function sanitizeValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
  state: SanitizeState
): unknown {
  state.nodes += 1;
  if (state.nodes > MAX_NODES) {
    return TRUNCATED;
  }

  if (value === null || value === undefined) {
    return value;
  }

  switch (typeof value) {
    case "string":
      return redactString(value);
    case "number":
      return Number.isFinite(value) ? value : String(value);
    case "boolean":
      return value;
    case "bigint":
      return String(value);
    case "symbol":
      return String(value);
    case "function":
      return "[Function]";
    default:
      break;
  }

  const obj = value as object;

  if (obj instanceof Date) {
    try {
      return Number.isNaN(obj.getTime()) ? "[InvalidDate]" : obj.toISOString();
    } catch {
      return "[InvalidDate]";
    }
  }
  if (obj instanceof Error) {
    return serializeError(obj);
  }
  if (depth >= MAX_DEPTH) {
    return "[MaxDepth]";
  }
  if (seen.has(obj)) {
    return "[Circular]";
  }

  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const out: unknown[] = [];
      const limit = Math.min(obj.length, MAX_ARRAY_ITEMS);
      for (let i = 0; i < limit; i += 1) {
        out.push(sanitizeValue(obj[i], depth + 1, seen, state));
      }
      if (obj.length > MAX_ARRAY_ITEMS) {
        out.push(TRUNCATED);
      }
      return out;
    }

    if (obj instanceof Map) {
      const out: Record<string, unknown> = Object.create(null) as Record<
        string,
        unknown
      >;
      let emitted = 0;
      for (const [key, item] of obj.entries()) {
        if (emitted >= MAX_OBJECT_KEYS) {
          out[TRUNCATED] = true;
          break;
        }
        const name = boundKeyName(String(key));
        emitted += 1;
        out[name] = SENSITIVE_KEY_PATTERN.test(name)
          ? REDACTED
          : sanitizeValue(item, depth + 1, seen, state);
      }
      return out;
    }

    if (obj instanceof Set) {
      const out: unknown[] = [];
      let index = 0;
      for (const item of obj.values()) {
        if (index >= MAX_ARRAY_ITEMS) {
          out.push(TRUNCATED);
          break;
        }
        out.push(sanitizeValue(item, depth + 1, seen, state));
        index += 1;
      }
      return out;
    }

    // Buffers/typed arrays are usually binary payloads (PDFs, images): never
    // expand them into a byte list.
    if (ArrayBuffer.isView(obj)) {
      return `[Binary ${(obj as Uint8Array).byteLength} bytes]`;
    }

    const out: Record<string, unknown> = Object.create(null) as Record<
      string,
      unknown
    >;
    let emitted = 0;
    for (const key of Object.keys(obj)) {
      if (emitted >= MAX_OBJECT_KEYS) {
        out[TRUNCATED] = true;
        break;
      }
      // Getters are never invoked: they can throw, and they routinely return
      // data that was never meant to be read here.
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (!desc || ("get" in desc && desc.get) || !("value" in desc)) {
        continue;
      }
      const name = boundKeyName(key);
      emitted += 1;
      out[name] = SENSITIVE_KEY_PATTERN.test(name)
        ? REDACTED
        : sanitizeValue(desc.value, depth + 1, seen, state);
    }
    return out;
  } finally {
    seen.delete(obj);
  }
}

/** Keeps a property name within the per-key length budget. */
function boundKeyName(key: string): string {
  return key.length > MAX_KEY_LENGTH ? key.slice(0, MAX_KEY_LENGTH) : key;
}

/**
 * Copies own enumerable *data* properties, skipping accessors so a getter can
 * neither run nor throw while a log entry is being assembled.
 */
function mergeContext(
  base: LogContext,
  context?: LogContext
): Record<string, unknown> {
  const merged: Record<string, unknown> = Object.create(null) as Record<
    string,
    unknown
  >;
  for (const source of [base, context]) {
    if (!source || typeof source !== "object") continue;
    for (const key of Object.keys(source)) {
      const desc = Object.getOwnPropertyDescriptor(source, key);
      if (!desc || !("value" in desc)) continue;
      merged[key] = desc.value;
    }
  }
  return merged;
}

function writeEntry(
  level: Exclude<LogLevel, "silent">,
  scope: string,
  baseContext: LogContext,
  event: string,
  context?: LogContext
): void {
  const configured = getLogLevel();
  if (configured === "silent" || LEVEL_RANK[level] < LEVEL_RANK[configured]) {
    return;
  }

  // Logging is best-effort and must never surface as a request failure: a
  // hostile object, a throwing sink or a failing console must not escape here.
  try {
    const merged = mergeContext(baseContext, context);
    const safe = sanitizeLogData(merged);
    const safeContext =
      safe && typeof safe === "object" && !Array.isArray(safe)
        ? (safe as Record<string, unknown>)
        : {};

    const ts = new Date().toISOString();
    const entry: LogEntry = { ts, level, scope, event, ...safeContext };
    // Core fields always win over caller-supplied context.
    entry.ts = ts;
    entry.level = level;
    entry.scope = scope;
    entry.event = event;

    let line: string;
    try {
      line = JSON.stringify(entry);
    } catch {
      line = JSON.stringify({
        ts,
        level,
        scope,
        event,
        serializationError: true,
      });
    }

    if (sink) {
      sink(entry, line);
      return;
    }
    if (level === "warn" || level === "error") {
      console.error(line);
    } else {
      console.log(line);
    }
  } catch {
    // Swallowed on purpose — see above.
  }
}

/**
 * Creates a scoped logger. `baseContext` is merged into every entry the logger
 * (and any of its children) writes; explicit call context wins over it.
 */
export function createLogger(scope: string, baseContext: LogContext = {}): Logger {
  return {
    debug(event, context) {
      writeEntry("debug", scope, baseContext, event, context);
    },
    info(event, context) {
      writeEntry("info", scope, baseContext, event, context);
    },
    warn(event, context) {
      writeEntry("warn", scope, baseContext, event, context);
    },
    error(event, context) {
      writeEntry("error", scope, baseContext, event, context);
    },
    child(extraContext) {
      // Same accessor-skipping merge as `writeEntry`: spreading would run
      // getters at construction time.
      return createLogger(scope, mergeContext(baseContext, extraContext));
    },
  };
}

/** Root logger for one-off call sites; prefer `createLogger(scope)` in modules. */
export const logger: Logger = createLogger("app");
