import type { Route } from "./+types/api.attempts.$attemptId";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { errorJson, privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { getAttemptById } from "~/services/attempts.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    const { user } = await requireApiUser(request);
    const attemptId = params.attemptId;
    if (!attemptId) {
      return errorJson(404, "NOT_FOUND", "Percobaan tidak ditemukan.");
    }
    const attempt = await getAttemptById(getDb(), {
      userId: user.id,
      attemptId,
    });
    return privateJson(attempt, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
