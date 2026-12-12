import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, type AppDatabase } from "../app/db";
import { packageVersion } from "../app/db/schema/content";
import {
  getS3Object,
  isS3Configured,
  loadDotEnvIfNeeded,
} from "../app/lib/s3.server";
import { seedRules2026 } from "./seed-rules-2026";
import { publishPackage } from "./publish-package";

const PACKAGES_ROOT = path.resolve("content/packages");
const BUNDLES_MANIFEST_KEY = "bundles/index.json";

export interface BundlesManifestEntry {
  packageId?: string;
  version?: string;
  key?: string;
}

export interface BundlesManifest {
  updatedAt?: string;
  packages?: BundlesManifestEntry[];
}

export interface PublishPackagesFromS3Options {
  /**
   * When true, downloads and verifies every manifest entry even if that
   * `(packageKey, semver)` row already exists in Postgres.
   */
  forceResync?: boolean;
  /** Override S3 reader (for tests). */
  getObject?: typeof getS3Object;
  /** Override publisher (for tests). */
  publish?: typeof publishPackage;
}

export interface PublishPackagesFromS3Result {
  published: number;
  reused: number;
  skipped: number;
  failed: number;
  manifestUnavailable: boolean;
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

function versionCoordinate(packageId: string, version: string): string {
  return `${packageId}@${version}`;
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Fallback publish path for environments without the repository `content/`
 * tree: pulls the bundle manifest from RustFS and incrementally publishes
 * any package versions not yet present in Postgres.
 *
 * Failures talking to RustFS or publishing an individual bundle are logged
 * and swallowed so a transient S3 outage or credential mismatch never
 * crash-loops the web container when Postgres already holds live packages.
 */
export async function publishPackagesFromS3(
  db: AppDatabase,
  options: PublishPackagesFromS3Options = {}
): Promise<PublishPackagesFromS3Result> {
  const forceResync = options.forceResync === true;
  const getObject = options.getObject ?? getS3Object;
  const publish = options.publish ?? publishPackage;

  const result: PublishPackagesFromS3Result = {
    published: 0,
    reused: 0,
    skipped: 0,
    failed: 0,
    manifestUnavailable: false,
  };

  let manifestObject: Awaited<ReturnType<typeof getS3Object>>;
  try {
    manifestObject = await getObject({ key: BUNDLES_MANIFEST_KEY });
  } catch (err) {
    result.manifestUnavailable = true;
    result.failed += 1;
    console.warn(
      `[bootstrap] warning: unable to read ${BUNDLES_MANIFEST_KEY} from RustFS (continuing server startup): ${formatError(err)}`
    );
    return result;
  }

  if (!manifestObject) {
    console.log(
      `[bootstrap] no local packages and no ${BUNDLES_MANIFEST_KEY} in RustFS; skipping package publish`
    );
    return result;
  }

  let manifest: BundlesManifest;
  try {
    manifest = JSON.parse(
      Buffer.from(manifestObject.bytes).toString("utf8")
    ) as BundlesManifest;
  } catch (err) {
    result.manifestUnavailable = true;
    result.failed += 1;
    console.warn(
      `[bootstrap] warning: invalid JSON in ${BUNDLES_MANIFEST_KEY} (continuing server startup): ${formatError(err)}`
    );
    return result;
  }

  const entries = (manifest.packages ?? []).filter(
    (entry): entry is BundlesManifestEntry & { key: string } =>
      typeof entry?.key === "string" && entry.key.length > 0
  );

  if (entries.length === 0) {
    console.log(`[bootstrap] ${BUNDLES_MANIFEST_KEY} lists no packages`);
    return result;
  }

  const existingVersions = new Set<string>();
  if (!forceResync) {
    const existingRows = await db
      .select({
        packageKey: packageVersion.packageKey,
        semver: packageVersion.semver,
      })
      .from(packageVersion);
    for (const row of existingRows) {
      existingVersions.add(versionCoordinate(row.packageKey, row.semver));
    }
  }

  for (const entry of entries) {
    if (
      !forceResync &&
      typeof entry.packageId === "string" &&
      typeof entry.version === "string" &&
      existingVersions.has(versionCoordinate(entry.packageId, entry.version))
    ) {
      result.skipped += 1;
      continue;
    }

    try {
      const object = await getObject({ key: entry.key });
      if (!object) {
        result.failed += 1;
        console.warn(`[bootstrap] bundle missing in RustFS: ${entry.key}`);
        continue;
      }

      const pkg = JSON.parse(Buffer.from(object.bytes).toString("utf8"));
      const pkgId: string | undefined = pkg?.package?.packageId;
      const pkgVer: string | undefined = pkg?.package?.version;
      if (
        !forceResync &&
        typeof pkgId === "string" &&
        typeof pkgVer === "string" &&
        existingVersions.has(versionCoordinate(pkgId, pkgVer))
      ) {
        result.skipped += 1;
        continue;
      }

      const res = await publish(db, pkg);
      if (res.status === "created") {
        result.published += 1;
      } else {
        result.reused += 1;
      }
      if (typeof pkgId === "string" && typeof pkgVer === "string") {
        existingVersions.add(versionCoordinate(pkgId, pkgVer));
      }
      console.log(
        `[bootstrap] ${pkgId ?? entry.key} ${res.status} (${res.packageVersionId}) [from ${entry.key}]`
      );
    } catch (err) {
      result.failed += 1;
      console.warn(
        `[bootstrap] warning: failed to sync ${entry.key} (continuing): ${formatError(err)}`
      );
    }
  }

  console.log(
    `[bootstrap] RustFS sync complete: published=${result.published} reused=${result.reused} skipped=${result.skipped} failed=${result.failed}`
  );
  return result;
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
      const forceResync =
        process.env.BOOTSTRAP_FORCE_RESYNC?.trim().toLowerCase() === "true";
      await publishPackagesFromS3(db, { forceResync });
    } else {
      console.log(
        "[bootstrap] no local packages and RustFS is not configured; skipping package publish"
      );
    }
  } finally {
    await pool.end();
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error("[bootstrap] failed:", err);
      process.exit(1);
    }
  );
}
