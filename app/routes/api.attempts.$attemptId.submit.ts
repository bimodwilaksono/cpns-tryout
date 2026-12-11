import { z } from "zod";
import type { Route } from "./+types/api.attempts.$attemptId.submit";
import { getDb } from "~/db";
import {
  handleApiError,
  parseJsonBody,
  requireIdempotencyKey,
} from "~/lib/api-errors.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { submitAttempt } from "~/services/attempts.server";

const submitAttemptSchema = z.object({
  expectedAttemptRevision: z.number().int().min(0),
});

export async function action({ request, params }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "POST") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    const { user } = await requireApiUser(request);
    const idempotencyKey = requireIdempotencyKey(request);

    const attemptId = params.attemptId;
    if (!attemptId) {
      return errorJson(404, "NOT_FOUND", "Percobaan tidak ditemukan.");
    }

    const rawBody = await parseJsonBody(request);
    const parsed = submitAttemptSchema.parse(rawBody);

    const result = await submitAttempt(getDb(), {
      userId: user.id,
      attemptId,
      expectedAttemptRevision: parsed.expectedAttemptRevision,
      idempotencyKey,
    });

    return privateJson(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
