import { z } from "zod";
import type { Route } from "./+types/api.admin.packages";
import { getDb } from "~/db";
import {
  handleApiError,
  parseJsonBody,
} from "~/lib/api-errors.server";
import { assertSameOrigin, errorJson, privateJson } from "~/lib/http.server";
import { requireAdminApiUser } from "~/lib/session.server";
import {
  importPackageBundle,
  listAllPackageVersions,
} from "~/services/package-admin.server";

const importPackageSchema = z.object({
  package: z.unknown(),
  inlineAssetsByPath: z.record(z.string(), z.string()).optional(),
  allowSyntheticQuotas: z.boolean().optional(),
});

export async function loader({ request }: Route.LoaderArgs) {
  try {
    await requireAdminApiUser(request);
    const packages = await listAllPackageVersions(getDb());
    return privateJson({ packages });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function action({ request }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "POST") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    await requireAdminApiUser(request);

    const rawBody = await parseJsonBody(request);
    const parsed = importPackageSchema.parse(rawBody);

    const result = await importPackageBundle(getDb(), {
      packageData: parsed.package,
      inlineAssetsByPath: parsed.inlineAssetsByPath,
      allowSyntheticQuotas: parsed.allowSyntheticQuotas,
    });

    return privateJson(result, {
      status: result.status === "created" ? 201 : 200,
    });
  } catch (err) {
    return handleApiError(err);
  }
}