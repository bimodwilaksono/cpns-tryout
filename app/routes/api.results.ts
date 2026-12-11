import type { Route } from "./+types/api.results";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { errorJson, privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { getActiveAttempt } from "~/services/attempts.server";
import { listUserResults } from "~/services/results.server";

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const { user } = await requireApiUser(request);
    const db = getDb();

    // Reconcile any overdue active attempt before listing history
    await getActiveAttempt(db, user.id);

    const url = new URL(request.url);
    const cursor = url.searchParams.get("cursor") ?? undefined;
    const limitParam = url.searchParams.get("limit");
    let limit: number | undefined;
    if (limitParam !== null) {
      const parsed = Number(limitParam);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        return errorJson(
          400,
          "INVALID_REQUEST",
          "Parameter limit harus berupa bilangan bulat 1 hingga 100."
        );
      }
      limit = parsed;
    }

    const result = await listUserResults(db, {
      userId: user.id,
      cursor,
      limit,
    });
    return privateJson(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
