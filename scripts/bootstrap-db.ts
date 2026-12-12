import fs from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "../app/db";
import {
  getS3Object,
  isS3Configured,
  loadDotEnvIfNeeded,
} from "../app/lib/s3.server";
import { seedRules2026 } from "./seed-rules-2026";
import { publishPackage } from "./publish-package";

const PACKAGES_ROOT = path.resolve("content/packages");
const BUNDLES_MANIFEST_KEY = "bundles/index.json";

interface BundlesManifest {
  updatedAt?: string;
  packages?: Array<{ key?: string }>;
}

function parseSemver(fileName: string): [number, number, number] {
  const m = fileName.match(/^package\.v(\d+)\.(\d+)\.(\d+)\.json$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [-1, -1, -1];
}

function listPackageFiles(): string[] {
  if (!fs.existsSync(PACKAGES_ROOT)) return [];
  return fs
    .readdirSync(PACKAGES_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const dir = path.join(PACKAGES_ROOT, d.name);
      const versions = fs
        .readdirSync(dir)
        .filter((f) => /^package\.v\d+\.\d+\.\d+\.json$/.test(f))
        .sort((a, b) => {
          const va = parseSemver(a);
          const vb = parseSemver(b);
          return va[0] - vb[0] || va[1] - vb[1] || va[2] - vb[2];
        });
      return versions.length > 0 ? path.join(dir, versions[versions.length - 1]) : null;
    })
    .filter((p): p is string => p !== null)
    .sort();
}

/**
 * Fallback publish path for environments without the repository `content/`
 * tree: pulls the bundle manifest from RustFS and publishes every listed
 * package. Bundles are self-contained (inline `svgContent`), so no
 * `assetsBaseDir` is needed.
 */
async function publishPackagesFromS3(
  db: ReturnType<typeof createDb>["db"]
): Promise<void> {
  const manifestObject = await getS3Object({ key: BUNDLES_MANIFEST_KEY });
  if (!manifestObject) {
    console.log(
      `[bootstrap] no local packages and no ${BUNDLES_MANIFEST_KEY} in RustFS; skipping package publish`
    );
    return;
  }

  const manifest = JSON.parse(
    Buffer.from(manifestObject.bytes).toString("utf8")
  ) as BundlesManifest;
  const entries = (manifest.packages ?? []).filter(
    (entry): entry is { key: string } => typeof entry?.key === "string"
  );

  if (entries.length === 0) {
    console.log(`[bootstrap] ${BUNDLES_MANIFEST_KEY} lists no packages`);
    return;
  }

  for (const entry of entries) {
    const object = await getS3Object({ key: entry.key });
    if (!object) {
      console.warn(`[bootstrap] bundle missing in RustFS: ${entry.key}`);
      continue;
    }
    const pkg = JSON.parse(Buffer.from(object.bytes).toString("utf8"));
    const res = await publishPackage(db, pkg);
    console.log(
      `[bootstrap] ${pkg.package.packageId} ${res.status} (${res.packageVersionId}) [from ${entry.key}]`
    );
  }
}

async function main() {
  // No-op under NODE_ENV=test / VITEST so Playwright and Vitest stay isolated
  // from the developer `.env`.
  loadDotEnvIfNeeded();

  const { db, pool } = createDb();
  try {
    await migrate(db, { migrationsFolder: path.resolve("drizzle") });
    console.log("[bootstrap] migrations applied");

    await seedRules2026(db);
    console.log("[bootstrap] rules seeded");

    const packageFiles = listPackageFiles();
    if (packageFiles.length > 0) {
      for (const filePath of packageFiles) {
        const pkg = JSON.parse(fs.readFileSync(filePath, "utf-8"));
        const res = await publishPackage(db, pkg, { assetsBaseDir: process.cwd() });
        console.log(
          `[bootstrap] ${pkg.package.packageId} ${res.status} (${res.packageVersionId})`
        );
      }
    } else if (isS3Configured()) {
      await publishPackagesFromS3(db);
    } else {
      console.log(
        "[bootstrap] no local packages and RustFS is not configured; skipping package publish"
      );
    }
  } finally {
    await pool.end();
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("[bootstrap] failed:", err);
    process.exit(1);
  }
);
