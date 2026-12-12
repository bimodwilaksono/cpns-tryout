import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import type { Route } from "./+types/api.assets.$assetId";
import { getDb } from "~/db";
import { asset } from "~/db/schema";
import { handleApiError } from "~/lib/api-errors.server";
import { isGuestRequest } from "~/lib/guest.server";
import { errorJson } from "~/lib/http.server";
import { getS3Object, isS3Configured } from "~/lib/s3.server";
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
      // Symbolic bundle assetId (the publisher stores `assetId:<assetId>` in
      // rights_evidence) — indexed lookup before the stem scan.
      const [byEvidence] = await db
        .select()
        .from(asset)
        .where(
          and(
            eq(asset.rightsEvidence, `assetId:${rawAssetId}`),
            eq(asset.rightsStatus, "display_cleared")
          )
        )
        .limit(1);
      row = byEvidence;

      // Match by exact storageKey or by symbolic assetId / filename stem against display_cleared assets
      if (!row) {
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
    }

    if (!row) {
      return errorJson(404, "NOT_FOUND", "Aset tidak ditemukan.");
    }

    const respondWithBytes = (bytes: Uint8Array) =>
      new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "Content-Type": row.mediaType,
          "Cache-Control": "private, max-age=3600",
          "X-Content-Type-Options": "nosniff",
        },
      });

    // 1. RustFS/S3 object (content-addressed) when the row was uploaded there.
    if (row.storageProvider === "s3" && isS3Configured()) {
      try {
        const object = await getS3Object({ key: row.storageKey });
        if (object && object.bytes.length > 0) {
          return respondWithBytes(object.bytes);
        }
      } catch (err) {
        // Never surface object-store failures as 500s: fall through to the
        // Postgres / disk copies below.
        console.error(
          `Asset ${row.id}: RustFS GET failed for '${row.storageKey}', falling back to inline content.`,
          err
        );
      }
    }

    // 2. PostgreSQL inline copy (decouples runtime serving from local files).
    if (row.inlineContent !== null && row.inlineContent.length > 0) {
      return respondWithBytes(Buffer.from(row.inlineContent, "utf8"));
    }

    // 3. Legacy filesystem fallback for content still checked into the repo.
    const filePath = resolveAllowedAssetFile(row.storageKey);
    if (filePath) {
      return respondWithBytes(new Uint8Array(fs.readFileSync(filePath)));
    }

    return errorJson(404, "NOT_FOUND", "Berkas aset tidak ditemukan.");
  } catch (err) {
    return handleApiError(err);
  }
}
