import { z } from "zod";
import type { Route } from "./+types/api.guest.grade";
import { getDb } from "~/db";
import { handleApiError, parseJsonBody } from "~/lib/api-errors.server";
import { gradeGuestAttempt, isGuestRequest } from "~/lib/guest.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { createLogger } from "~/lib/logger.server";

const log = createLogger("guest");

const gradeGuestSchema = z.object({
  guestToken: z.string().min(10).max(8000),
  reason: z.enum(["MANUAL", "TIME_EXPIRED"]).default("MANUAL"),
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        selectedOptionKey: z.enum(["A", "B", "C", "D", "E"]).nullable(),
        isFlagged: z.boolean().optional(),
      })
    )
    .max(50),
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
        "Sesi Mode Tamu tidak aktif."
      );
    }

    const rawBody = await parseJsonBody(request);
    const parsed = gradeGuestSchema.parse(rawBody);
    const graded = await gradeGuestAttempt(getDb(), parsed);

    // No score: it is exam content, and it is already in the response body.
    log.info("guest.preview_graded", {
      packageKey: graded.summary.packageKey,
    });

    return privateJson(graded, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
