import type { Route } from "./+types/api.results.$attemptId";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { errorJson, privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { getResultSummary } from "~/services/results.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    const { user } = await requireApiUser(request);
    const attemptId = params.attemptId;
    if (!attemptId) {
      return errorJson(404, "NOT_FOUND", "Hasil tryout tidak ditemukan.");
    }
    const summary = await getResultSummary(getDb(), {
      userId: user.id,
      attemptId,
    });
    if (!summary) {
      return errorJson(404, "NOT_FOUND", "Hasil tryout tidak ditemukan.");
    }
    return privateJson(summary, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
