import { z } from "zod";
import type { Route } from "./+types/api.attempts.$attemptId.answers.$questionId";
import { getDb } from "~/db";
import {
  handleApiError,
  parseJsonBody,
  requireIdempotencyKey,
} from "~/lib/api-errors.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { saveAnswer } from "~/services/attempts.server";

const saveAnswerSchema = z.object({
  selectedOptionKey: z.enum(["A", "B", "C", "D", "E"]).nullable(),
  isFlagged: z.boolean(),
  expectedItemRevision: z.number().int().min(0),
});

export async function action({ request, params }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "PUT") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    const { user } = await requireApiUser(request);
    const idempotencyKey = requireIdempotencyKey(request);

    const { attemptId, questionId } = params;
    if (!attemptId || !questionId) {
      return errorJson(404, "NOT_FOUND", "Sumber daya tidak ditemukan.");
    }

    const rawBody = await parseJsonBody(request);
    const parsed = saveAnswerSchema.parse(rawBody);

    const result = await saveAnswer(getDb(), {
      userId: user.id,
      attemptId,
      questionId,
      selectedOptionKey: parsed.selectedOptionKey,
      isFlagged: parsed.isFlagged,
      expectedItemRevision: parsed.expectedItemRevision,
      idempotencyKey,
    });

    return privateJson(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
