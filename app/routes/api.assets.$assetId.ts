import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import type { Route } from "./+types/api.assets.$assetId";
import { getDb } from "~/db";
import { asset } from "~/db/schema";
import { handleApiError } from "~/lib/api-errors.server";
import { isGuestRequest } from "~/lib/guest.server";
import { errorJson } from "~/lib/http.server";
import { getOptionalSession } from "~/lib/session.server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveAllowedAssetFile(storageKey: string): string | null {
  const roots = [path.resolve(process.cwd(), "content")];
  if (process.env.PRIVATE_ASSETS_DIR) {
    roots.push(path.resolve(process.cwd(), process.env.PRIVATE_ASSETS_DIR));
  }

  const candidatePaths: string[] = [];
  if (path.isAbsolute(storageKey)) {
    candidatePaths.push(path.normalize(storageKey));
  } else {
    candidatePaths.push(path.resolve(process.cwd(), storageKey));
    if (process.env.PRIVATE_ASSETS_DIR) {
      candidatePaths.push(
        path.resolve(
          process.cwd(),
          process.env.PRIVATE_ASSETS_DIR,
          path.basename(storageKey)
        )
      );
    }
  }

  for (const candidate of candidatePaths) {
    const insideAllowedRoot = roots.some(
      (root) =>
        candidate === root || candidate.startsWith(`${root}${path.sep}`)
    );
    if (insideAllowedRoot && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  return null;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    const session = await getOptionalSession(request);
    if (!session && !isGuestRequest(request)) {
      return errorJson(
        401,
        "SIGN_IN_REQUIRED",
        "Silakan masuk terlebih dahulu."
      );
    }

    const rawAssetId = params.assetId?.trim();
    if (!rawAssetId || rawAssetId.includes("..") || rawAssetId.includes("\\")) {
      return errorJson(404, "NOT_FOUND", "Aset tidak ditemukan.");
    }

    const db = getDb();
    let row: typeof asset.$inferSelect | undefined;

    if (UUID_REGEX.test(rawAssetId)) {
      const [found] = await db
        .select()
        .from(asset)
        .where(
          and(eq(asset.id, rawAssetId), eq(asset.rightsStatus, "display_cleared"))
        )
        .limit(1);
      row = found;
    } else {
      // Match by exact storageKey or by symbolic assetId / filename stem against display_cleared assets
      const clearedAssets = await db
        .select()
        .from(asset)
        .where(eq(asset.rightsStatus, "display_cleared"));

      const normalizedTarget = rawAssetId
        .replace(/^img-/, "")
        .replace(/-stem$/, "")
        .toLowerCase();

      row = clearedAssets.find((candidate) => {
        const keyLower = candidate.storageKey.toLowerCase();
        const baseLower = path.basename(keyLower);
        const baseNoExt = baseLower.replace(/\.[^.]+$/, "");
        return (
          keyLower === rawAssetId.toLowerCase() ||
          baseLower === rawAssetId.toLowerCase() ||
          baseNoExt === rawAssetId.toLowerCase() ||
          baseNoExt === normalizedTarget
        );
      });
    }

    if (!row) {
      return errorJson(404, "NOT_FOUND", "Aset tidak ditemukan.");
    }

    const filePath = resolveAllowedAssetFile(row.storageKey);
    if (!filePath) {
      return errorJson(404, "NOT_FOUND", "Berkas aset tidak ditemukan.");
    }

    const fileBytes = fs.readFileSync(filePath);
    return new Response(new Uint8Array(fileBytes), {
      status: 200,
      headers: {
        "Content-Type": row.mediaType,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
