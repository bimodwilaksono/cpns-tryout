import type { Route } from "./+types/api.attempts.active";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { getActiveAttempt } from "~/services/attempts.server";

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const { user } = await requireApiUser(request);
    const attempt = await getActiveAttempt(getDb(), user.id);
    return privateJson({ attempt }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
