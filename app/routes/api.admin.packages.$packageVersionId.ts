import { z } from "zod";
import type { Route } from "./+types/api.admin.packages.$packageVersionId";
import { getDb } from "~/db";
import {
  handleApiError,
  parseJsonBody,
} from "~/lib/api-errors.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { requireAdminApiUser } from "~/lib/session.server";
import { setPackageVersionStatus } from "~/services/package-admin.server";

const updateStatusSchema = z.object({
  status: z.enum(["published", "withdrawn"]),
});

export async function action({ request, params }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "PATCH") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    await requireAdminApiUser(request);

    const rawBody = await parseJsonBody(request);
    const parsed = updateStatusSchema.parse(rawBody);

    const updated = await setPackageVersionStatus(getDb(), {
      packageVersionId: params.packageVersionId!,
      status: parsed.status,
    });

    return privateJson({ package: updated });
  } catch (err) {
    return handleApiError(err);
  }
}