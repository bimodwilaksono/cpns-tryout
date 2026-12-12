import fs from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "../app/db";
import { seedRules2026 } from "./seed-rules-2026";
import { publishPackage } from "./publish-package";

const PACKAGES_ROOT = path.resolve("content/packages");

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

async function main() {
  const { db, pool } = createDb();
  try {
    await migrate(db, { migrationsFolder: path.resolve("drizzle") });
    console.log("[bootstrap] migrations applied");

    await seedRules2026(db);
    console.log("[bootstrap] rules seeded");

    const packageFiles = listPackageFiles();
    for (const filePath of packageFiles) {
      const pkg = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      const res = await publishPackage(db, pkg, { assetsBaseDir: process.cwd() });
      console.log(
        `[bootstrap] ${pkg.package.packageId} ${res.status} (${res.packageVersionId})`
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
