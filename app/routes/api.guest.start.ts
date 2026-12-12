import { z } from "zod";
import type { Route } from "./+types/api.guest.start";
import { getDb } from "~/db";
import { handleApiError, parseJsonBody } from "~/lib/api-errors.server";
import { isGuestRequest, startGuestAttempt } from "~/lib/guest.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { createLogger } from "~/lib/logger.server";

const log = createLogger("guest");

const startGuestSchema = z.object({
  packageKey: z.string().trim().min(1).max(120),
  ruleProfileCode: z.string().trim().min(1).max(60).default("umum"),
  extendedTime: z.boolean().default(false),
});

export async function action({ request }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "POST") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    if (!isGuestRequest(request)) {
      return errorJson(
        401,
        "GUEST_SESSION_REQUIRED",
        "Aktifkan Mode Tamu terlebih dahulu."
      );
    }

    const rawBody = await parseJsonBody(request);
    const parsed = startGuestSchema.parse(rawBody);
    const started = await startGuestAttempt(getDb(), parsed);

    log.info("guest.preview_started", {
      packageKey: parsed.packageKey,
      ruleProfileCode: parsed.ruleProfileCode,
      itemCount: started.attempt.items.length,
    });

    return privateJson(started, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
