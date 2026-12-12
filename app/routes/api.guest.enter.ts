import type { Route } from "./+types/api.guest.enter";
import { handleApiError } from "~/lib/api-errors.server";
import { createGuestCookieHeader } from "~/lib/guest.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { createLogger } from "~/lib/logger.server";

const log = createLogger("guest");

export async function action({ request }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "POST") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    // The response (and its cookie header) is built first: a failing logger must
    // never be able to alter the response the client receives.
    const response = privateJson(
      { ok: true, mode: "guest" },
      {
        status: 200,
        headers: {
          "Set-Cookie": createGuestCookieHeader(),
        },
      }
    );
    log.info("guest.entered");
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
