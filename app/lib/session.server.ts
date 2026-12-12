import { redirect } from "react-router";
import { auth } from "~/lib/auth.server";
import { isGuestRequest } from "~/lib/guest.server";
import { errorJson, sanitizeReturnTo } from "~/lib/http.server";
import { createLogger } from "~/lib/logger.server";
import { loadDotEnvIfNeeded } from "~/lib/s3.server";
import { ServiceError } from "~/services/errors.server";

const log = createLogger("auth");

export type AuthSession = NonNullable<
  Awaited<ReturnType<typeof auth.api.getSession>>
>;

export type ViewerSession =
  | { kind: "user"; user: AuthSession["user"]; session: AuthSession["session"] }
  | { kind: "guest" };

export async function getOptionalViewer(
  request: Request
): Promise<ViewerSession | null> {
  const session = await getOptionalSession(request);
  if (session) {
    return { kind: "user", user: session.user, session: session.session };
  }
  if (isGuestRequest(request)) {
    return { kind: "guest" };
  }
  return null;
}

export async function requirePageViewer(
  request: Request
): Promise<ViewerSession> {
  const viewer = await getOptionalViewer(request);
  if (!viewer) {
    const url = new URL(request.url);
    const safePath = sanitizeReturnTo(`${url.pathname}${url.search}`);
    throw redirect(`/masuk?next=${encodeURIComponent(safePath)}`);
  }
  return viewer;
}

/**
 * Reads the current Better Auth session from the incoming request headers, if present.
 */
export async function getOptionalSession(
  request: Request
): Promise<AuthSession | null> {
  const session = await auth.api.getSession({
    headers: request.headers,
  });
  return session ?? null;
}

/**
 * Ensures a page request is authenticated, redirecting to `/masuk?next=...` otherwise.
 */
export async function requirePageUser(
  request: Request
): Promise<AuthSession> {
  const session = await getOptionalSession(request);
  if (!session) {
    const url = new URL(request.url);
    const safePath = sanitizeReturnTo(`${url.pathname}${url.search}`);
    throw redirect(`/masuk?next=${encodeURIComponent(safePath)}`);
  }
  return session;
}

/**
 * Ensures an API request is authenticated, throwing a 401 `SIGN_IN_REQUIRED` response otherwise.
 */
export async function requireApiUser(
  request: Request
): Promise<AuthSession> {
  const session = await getOptionalSession(request);
  if (!session) {
    throw errorJson(
      401,
      "SIGN_IN_REQUIRED",
      "Silakan masuk terlebih dahulu."
    );
  }
  return session;
}

/**
 * Administrative allow-list. `ADMIN_EMAILS` is a comma-separated list matched
 * case-insensitively; when it is unset/blank the local development & test
 * environments grant admin to every signed-in user, and production denies.
 */
export function isAdminUser(email: string): boolean {
  loadDotEnvIfNeeded();
  const configured = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  const normalizedEmail = email.trim().toLowerCase();
  if (configured.length > 0) {
    return configured.includes(normalizedEmail);
  }

  return (
    process.env.ALLOW_DEV_LOGIN === "true" || process.env.NODE_ENV === "test"
  );
}

/**
 * Page guard for admin screens: redirects unauthenticated visitors to
 * `/masuk?next=...` and rejects authenticated non-admins with a 403.
 */
export async function requireAdminPageUser(
  request: Request
): Promise<AuthSession> {
  const session = await requirePageUser(request);
  if (!isAdminUser(session.user.email)) {
    // No userId, email or pathname: only the surface that rejected the caller.
    log.warn("auth.admin_forbidden", { surface: "page" });
    throw new Response(
      "Akses ditolak. Halaman ini khusus administrator.",
      {
        status: 403,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "private, no-store",
        },
      }
    );
  }
  return session;
}

/**
 * API guard for admin endpoints: 401 for unauthenticated callers, 403 for
 * authenticated non-admins.
 */
export async function requireAdminApiUser(
  request: Request
): Promise<AuthSession> {
  const session = await requireApiUser(request);
  if (!isAdminUser(session.user.email)) {
    // No userId, email or pathname (see requireAdminPageUser).
    log.warn("auth.admin_forbidden", { surface: "api" });
    throw new ServiceError(403, "FORBIDDEN", "Akses khusus administrator.");
  }
  return session;
}

/**
 * Creates a deterministic Better Auth user & session in test mode and returns its Cookie header.
 */
export async function createTestSessionForUser(input: {
  email: string;
  name?: string;
  password?: string;
}): Promise<{
  userId: string;
  email: string;
  cookieHeader: string;
  headers: Headers;
}> {
  if (process.env.NODE_ENV !== "test") {
    throw new Error(
      "createTestSessionForUser is only available when NODE_ENV === 'test'."
    );
  }

  const name = input.name ?? "Peserta Uji";
  const password = input.password ?? "TestPassword123!";

  const signUpResponse = await auth.api.signUpEmail({
    body: {
      email: input.email,
      name,
      password,
    },
    asResponse: true,
  });

  let response = signUpResponse;
  if (!response.ok) {
    response = await auth.api.signInEmail({
      body: {
        email: input.email,
        password,
      },
      asResponse: true,
    });
  }

  if (!response.ok) {
    const bodyText = await response.text();
    throw new Error(
      `Failed to create test session (${response.status}): ${bodyText}`
    );
  }

  const setCookieValues = response.headers.getSetCookie();
  const cookieHeader = setCookieValues
    .map((entry) => entry.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");

  const payload = (await response.json()) as {
    user?: { id: string; email: string };
  };

  if (!payload.user?.id) {
    throw new Error("Test session response did not include user.id");
  }

  return {
    userId: payload.user.id,
    email: payload.user.email,
    cookieHeader,
    headers: new Headers({
      Cookie: cookieHeader,
    }),
  };
}
