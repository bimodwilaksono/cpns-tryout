import type { Route } from "./+types/api.packages";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { privateJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { listPublishedPackages } from "~/services/attempts.server";

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const { user } = await requireApiUser(request);
    const result = await listPublishedPackages(getDb(), user.id);
    return privateJson(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
