import type { Route } from "./+types/api.results.$attemptId.review";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { errorJson, privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { getResultReview } from "~/services/results.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    const { user } = await requireApiUser(request);
    const attemptId = params.attemptId;
    if (!attemptId) {
      return errorJson(404, "NOT_FOUND", "Pembahasan tidak ditemukan.");
    }
    const review = await getResultReview(getDb(), {
      userId: user.id,
      attemptId,
    });
    if (!review) {
      return errorJson(404, "NOT_FOUND", "Pembahasan tidak ditemukan.");
    }
    return privateJson(review, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
