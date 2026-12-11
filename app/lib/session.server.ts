import { redirect } from "react-router";
import { auth } from "~/lib/auth.server";
import { isGuestRequest } from "~/lib/guest.server";
import { errorJson, sanitizeReturnTo } from "~/lib/http.server";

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
