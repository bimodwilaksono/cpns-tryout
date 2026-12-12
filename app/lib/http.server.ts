import { createLogger } from "~/lib/logger.server";

const log = createLogger("http");

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function tryParseOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Returns a JSON response with `Cache-Control: private, no-store` enforced.
 */
export function privateJson<T>(data: T, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "private, no-store");
  return Response.json(data, {
    ...init,
    headers,
  });
}

/**
 * Returns a structured error JSON response with `Cache-Control: private, no-store`.
 */
export function errorJson(
  status: number,
  code: string,
  message: string,
  details?: unknown,
  headers?: HeadersInit
): Response {
  const errorBody: {
    code: string;
    message: string;
    details?: unknown;
  } = {
    code,
    message,
  };

  if (details !== undefined) {
    errorBody.details = details;
  }

  return privateJson(
    {
      error: errorBody,
    },
    {
      status,
      headers,
    }
  );
}

/**
 * Verifies that mutating requests originate from the same origin as the app.
 * Throws a 403 `INVALID_ORIGIN` JSON response on foreign or invalid origins.
 */
export function assertSameOrigin(request: Request): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  const allowedOrigins = new Set<string>();
  const requestOrigin = tryParseOrigin(request.url);
  if (requestOrigin) {
    allowedOrigins.add(requestOrigin);
  }

  if (process.env.BETTER_AUTH_URL) {
    const authOrigin = tryParseOrigin(process.env.BETTER_AUTH_URL);
    if (authOrigin) {
      allowedOrigins.add(authOrigin);
    }
  }

  // Never log the raw Origin/Referer value (or cookies) — only which header
  // failed to prove same-origin. The request path is omitted too: its segments
  // are attacker-controlled and can carry credentials or payload fragments.
  const logRejectedOrigin = (header: "Origin" | "Referer" | "none"): void => {
    log.warn("security.invalid_origin", {
      method: request.method,
      header,
    });
  };

  const originHeader = request.headers.get("Origin");
  if (originHeader !== null) {
    const parsedOrigin = tryParseOrigin(originHeader);
    if (!parsedOrigin || !allowedOrigins.has(parsedOrigin)) {
      logRejectedOrigin("Origin");
      throw errorJson(
        403,
        "INVALID_ORIGIN",
        "Permintaan lintas-origin tidak diizinkan."
      );
    }
    return;
  }

  const refererHeader = request.headers.get("Referer");
  if (refererHeader !== null) {
    const parsedRefererOrigin = tryParseOrigin(refererHeader);
    if (!parsedRefererOrigin || !allowedOrigins.has(parsedRefererOrigin)) {
      logRejectedOrigin("Referer");
      throw errorJson(
        403,
        "INVALID_ORIGIN",
        "Permintaan lintas-origin tidak diizinkan."
      );
    }
    return;
  }

  // Non-browser test clients in test environment may omit Origin and Referer.
  if (process.env.NODE_ENV === "test") {
    return;
  }

  logRejectedOrigin("none");
  throw errorJson(
    403,
    "INVALID_ORIGIN",
    "Header Origin atau Referer diperlukan untuk permintaan ini."
  );
}

/**
 * Validates and sanitizes an in-app return-to path to prevent open redirects.
 * Falls back to `/paket` for any external, protocol-relative, invalid, or `/masuk` path.
 */
export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw) {
    return "/paket";
  }

  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\")
  ) {
    return "/paket";
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return "/paket";
    }
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return "/paket";
    }
    if (
      parsed.pathname === "/masuk" ||
      parsed.pathname.startsWith("/masuk/")
    ) {
      return "/paket";
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/paket";
  }
}
