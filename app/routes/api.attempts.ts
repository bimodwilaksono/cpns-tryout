import { z } from "zod";
import type { Route } from "./+types/api.attempts";
import { getDb } from "~/db";
import {
  handleApiError,
  parseJsonBody,
  requireIdempotencyKey,
} from "~/lib/api-errors.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { startAttempt } from "~/services/attempts.server";

const startAttemptSchema = z.object({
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
    const { user } = await requireApiUser(request);
    const idempotencyKey = requireIdempotencyKey(request);
    const rawBody = await parseJsonBody(request);
    const parsed = startAttemptSchema.parse(rawBody);

    const result = await startAttempt(getDb(), {
      userId: user.id,
      packageKey: parsed.packageKey,
      ruleProfileCode: parsed.ruleProfileCode,
      extendedTime: parsed.extendedTime,
      idempotencyKey,
    });

    return privateJson(result.attempt, { status: result.statusCode });
  } catch (err) {
    return handleApiError(err);
  }
}
