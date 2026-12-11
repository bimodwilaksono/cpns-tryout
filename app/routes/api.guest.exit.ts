import type { Route } from "./+types/api.guest.exit";
import { handleApiError } from "~/lib/api-errors.server";
import { clearGuestCookieHeader } from "~/lib/guest.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";

export async function action({ request }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "POST") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    return privateJson(
      { ok: true },
      {
        status: 200,
        headers: {
          "Set-Cookie": clearGuestCookieHeader(),
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
