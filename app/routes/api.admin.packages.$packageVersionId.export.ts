import type { Route } from "./+types/api.admin.packages.$packageVersionId.export";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { requireAdminApiUser } from "~/lib/session.server";
import { exportPackageBundle } from "~/services/package-admin.server";

function toSafeFilenameComponent(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-");
}

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    await requireAdminApiUser(request);
    const bundle = await exportPackageBundle(
      getDb(),
      params.packageVersionId!
    );

    const filename = `${toSafeFilenameComponent(bundle.package.packageId)}-v${toSafeFilenameComponent(
      bundle.package.version
    )}.bundle.json`;

    return new Response(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}