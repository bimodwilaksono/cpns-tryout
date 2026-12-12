import crypto from "node:crypto";
import { createDb } from "../app/db";
import { asset } from "../app/db/schema/content";
import {
  loadDotEnvIfNeeded,
  getS3Config,
  isS3Configured,
  putS3Object,
} from "../app/lib/s3.server";
import {
  exportPackageBundle,
  listAllPackageVersions,
  setPackageVersionStatus,
  type AdminPackageVersionRow,
} from "../app/services/package-admin.server";

const MANIFEST_KEY = "bundles/index.json";
const BUNDLE_CONTENT_TYPE = "application/json; charset=utf-8";

/** Legacy row that must no longer be `published` once v1.0.1 takes over. */
const LEGACY_VERSION = { packageId: "skd-2026-p1", version: "1.0.0" } as const;

const SVG_STORAGE_KEY_PREFIX = "assets/sha256/";
const EXPECTED_SVGS_PER_PACKAGE = 8;

interface ManifestPackage {
  packageId: string;
  version: string;
  title: string;
  key: string;
  sha256: string;
  totalItems: number;
}

function bundleKey(packageId: string, version: string): string {
  return `bundles/${packageId}-v${version}.bundle.json`;
}

function sha256Hex(data: string): string {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

function parseSemver(semver: string): [number, number, number] {
  const m = semver.match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function compareSemverDesc(a: string, b: string): number {
  const [aMaj, aMin, aPat] = parseSemver(a);
  const [bMaj, bMin, bPat] = parseSemver(b);
  return bMaj - aMaj || bMin - aMin || bPat - aPat;
}

function comparePackageKeyAsc(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function findRow(
  rows: AdminPackageVersionRow[],
  packageId: string,
  version: string
): AdminPackageVersionRow | undefined {
  return rows.find(
    (row) => row.packageKey === packageId && row.semver === version
  );
}

/**
 * Selects the highest semver per `packageKey` (sorted naturally `p1..pN`) so
 * every SKD package in Postgres has one canonical published bundle on RustFS.
 */
function selectCanonicalRows(
  rows: AdminPackageVersionRow[]
): AdminPackageVersionRow[] {
  const byPackage = new Map<string, AdminPackageVersionRow[]>();
  for (const row of rows) {
    const list = byPackage.get(row.packageKey) ?? [];
    list.push(row);
    byPackage.set(row.packageKey, list);
  }

  const canonical: AdminPackageVersionRow[] = [];
  for (const packageKey of [...byPackage.keys()].sort(comparePackageKeyAsc)) {
    const versions = byPackage.get(packageKey) ?? [];
    versions.sort((a, b) => compareSemverDesc(a.semver, b.semver));
    const latestPublished = versions.find((v) => v.status === "published");
    const chosen = latestPublished ?? versions[0];
    if (chosen) canonical.push(chosen);
  }
  return canonical;
}

async function main(): Promise<void> {
  loadDotEnvIfNeeded();

  if (!isS3Configured()) {
    throw new Error(
      "RustFS/S3 is not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (e.g. in web-app/.env) before running this migration."
    );
  }

  const config = getS3Config();
  if (!config) {
    throw new Error("RustFS/S3 configuration could not be resolved.");
  }
  console.log(
    `[migrate-s3] target: ${config.endpoint} bucket=${config.bucket}`
  );

  const { db, pool } = createDb();
  const manifestPackages: ManifestPackage[] = [];

  try {
    // (b) Reconcile the published ledger: withdraw the superseded v1.0.0 and
    // select the latest canonical version per packageKey (naturally ordered).
    let rows = await listAllPackageVersions(db);
    console.log(`[migrate-s3] found ${rows.length} package version(s) in Postgres`);

    const legacyRow = findRow(rows, LEGACY_VERSION.packageId, LEGACY_VERSION.version);
    if (legacyRow && legacyRow.status === "published") {
      await setPackageVersionStatus(db, {
        packageVersionId: legacyRow.id,
        status: "withdrawn",
      });
      console.log(
        `[migrate-s3] withdrew legacy ${LEGACY_VERSION.packageId} v${LEGACY_VERSION.version}`
      );
      rows = await listAllPackageVersions(db);
    } else if (legacyRow) {
      console.log(
        `[migrate-s3] legacy ${LEGACY_VERSION.packageId} v${LEGACY_VERSION.version} already '${legacyRow.status}'`
      );
    } else {
      console.log(
        `[migrate-s3] legacy ${LEGACY_VERSION.packageId} v${LEGACY_VERSION.version} not present; nothing to withdraw`
      );
    }

    const canonicalRows = selectCanonicalRows(rows);
    if (canonicalRows.length === 0) {
      throw new Error(
        "No package versions found in Postgres; run bootstrap-db.ts before migrating to RustFS."
      );
    }

    for (const row of canonicalRows) {
      if (row.status !== "published") {
        await setPackageVersionStatus(db, {
          packageVersionId: row.id,
          status: "published",
        });
        console.log(
          `[migrate-s3] published ${row.packageKey} v${row.semver} (was '${row.status}')`
        );
      } else {
        console.log(`[migrate-s3] ${row.packageKey} v${row.semver} already published`);
      }
    }

    rows = await listAllPackageVersions(db);
    const canonicalIds = new Set(canonicalRows.map((row) => row.id));
    const strayPublished = rows.filter(
      (row) => row.status === "published" && !canonicalIds.has(row.id)
    );
    if (strayPublished.length > 0) {
      console.warn(
        `[migrate-s3] warning: ${strayPublished.length} other published version(s) remain: ${strayPublished
          .map((row) => `${row.packageKey}@${row.semver}`)
          .join(", ")}`
      );
    }

    // (c) Export each canonical package as a self-contained bundle and upload.
    for (const row of canonicalRows) {
      const bundle = await exportPackageBundle(db, row.id);
      const body = JSON.stringify(bundle, null, 2);
      const key = bundleKey(bundle.package.packageId, bundle.package.version);
      const sha256 = sha256Hex(body);

      await putS3Object({ key, body, contentType: BUNDLE_CONTENT_TYPE });

      manifestPackages.push({
        packageId: bundle.package.packageId,
        version: bundle.package.version,
        title: bundle.package.title,
        key,
        sha256,
        totalItems: bundle.questions.length,
      });

      console.log(
        `[migrate-s3] uploaded ${key} (${bundle.questions.length} items, sha256=${sha256.slice(0, 12)}…)`
      );
    }

    // (d) Publish the manifest that lets a fresh bootstrap discover bundles.
    const manifest = {
      updatedAt: new Date().toISOString(),
      packages: manifestPackages,
    };
    const manifestBody = JSON.stringify(manifest, null, 2);
    await putS3Object({
      key: MANIFEST_KEY,
      body: manifestBody,
      contentType: BUNDLE_CONTENT_TYPE,
    });
    console.log(
      `[migrate-s3] uploaded ${MANIFEST_KEY} (${manifestPackages.length} package(s))`
    );

    // (e) Every SVG asset must now be content-addressed on RustFS.
    const expectedSvgCount = canonicalRows.length * EXPECTED_SVGS_PER_PACKAGE;
    const assetRows = await db.select().from(asset);
    const svgRows = assetRows.filter(
      (row) =>
        row.mediaType === "image/svg+xml" ||
        row.storageKey.toLowerCase().endsWith(".svg")
    );
    const offS3 = svgRows.filter(
      (row) =>
        row.storageProvider !== "s3" ||
        !row.storageKey.startsWith(SVG_STORAGE_KEY_PREFIX) ||
        !row.storageKey.toLowerCase().endsWith(".svg")
    );

    console.log(
      `[migrate-s3] assets: ${assetRows.length} total, ${svgRows.length} SVG, ${
        svgRows.length - offS3.length
      } on RustFS (expected ${expectedSvgCount})`
    );

    if (offS3.length > 0) {
      throw new Error(
        `${offS3.length} SVG asset(s) are not stored on S3: ${offS3
          .map((row) => `${row.storageKey} (provider=${row.storageProvider})`)
          .join(", ")}`
      );
    }

    if (svgRows.length < expectedSvgCount) {
      console.warn(
        `[migrate-s3] warning: expected at least ${expectedSvgCount} SVG assets, found ${svgRows.length}.`
      );
    }

    // (f) Summary.
    console.log("[migrate-s3] done");
    console.log(`[migrate-s3]   bundles uploaded : ${manifestPackages.length}`);
    console.log(`[migrate-s3]   manifest key     : ${MANIFEST_KEY}`);
    console.log(`[migrate-s3]   svg assets on s3 : ${svgRows.length - offS3.length}/${svgRows.length}`);
    for (const pkg of manifestPackages) {
      console.log(
        `[migrate-s3]   - ${pkg.packageId} v${pkg.version}: ${pkg.totalItems} items -> ${pkg.key}`
      );
    }
  } finally {
    await pool.end();
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("[migrate-s3] failed:", err);
    process.exit(1);
  }
);
