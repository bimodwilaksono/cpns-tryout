import fs from "node:fs";
import path from "node:path";
import { validatePackageData } from "../app/lib/package-schema";

function main(): void {
  const args = process.argv.slice(2);
  let filePath: string | null = null;
  let allowSyntheticQuotas = false;
  let assetsBaseDir: string | undefined = process.cwd();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--synthetic") {
      allowSyntheticQuotas = true;
    } else if (arg === "--no-asset-check") {
      assetsBaseDir = undefined;
    } else if (arg === "--assets-dir" && args[i + 1]) {
      assetsBaseDir = path.resolve(args[++i]);
    } else if (!arg.startsWith("--") && !filePath) {
      filePath = arg;
    }
  }

  if (!filePath) {
    console.error(
      "Usage: tsx scripts/validate-package.ts <package.json> [--synthetic] [--assets-dir <dir>] [--no-asset-check]"
    );
    process.exit(1);
  }

  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    console.error(`File not found: ${resolvedPath}`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(resolvedPath, "utf-8"));
  const result = validatePackageData(raw, {
    allowSyntheticQuotas,
    assetsBaseDir,
  });

  if (!result.valid) {
    console.error(`Package validation failed (${result.errors.length} error(s)):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Package '${result.data!.package.packageId}' v${result.data!.package.version} (${result.data!.questions.length} questions) is valid.`
  );
}

main();
