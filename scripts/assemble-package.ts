import fs from "node:fs";
import path from "node:path";
import { validatePackageData, type PackageQuestion } from "../app/lib/package-schema";

const DEFAULT_PACKAGE_DIR = path.resolve(
  process.cwd(),
  "content/packages/skd-2026-p1"
);

function buildPackageMetadata(opts: {
  packageId: string;
  version: string;
  title: string;
  description: string;
}) {
  return {
    $schema: "https://tryoutcpns.local/schemas/skd-package.v1.json",
    schemaVersion: "1.0.0",
    package: {
      packageId: opts.packageId,
      version: opts.version,
      title: opts.title,
      description: opts.description,
      language: "id" as const,
      status: "published" as const,
      regulationRef: {
        code: "KEPMENPANRB-674-2026",
        title: "KepmenPANRB Nomor 674 Tahun 2026",
        effectiveDate: "2026-11-20",
        sourceUrl:
          "https://data-jdih.menpan.go.id/dokumen/2026kepmenpanrb674.pdf",
      },
      timing: {
        standardMinutes: 100,
        visualImpairmentMinutes: 130,
      },
      sectionQuotas: {
        TWK: 30,
        TIU: 35,
        TKP: 45,
      },
      scoringRules: {
        TWK: { correct: 5, wrong: 0, unanswered: 0, maxScore: 150 },
        TIU: { correct: 5, wrong: 0, unanswered: 0, maxScore: 175 },
        TKP: {
          minOptionPoints: 1,
          maxOptionPoints: 5,
          unanswered: 0,
          maxScore: 225,
        },
        maxTotal: 550,
      },
      thresholdProfiles: [
        {
          id: "umum",
          label: "Kebutuhan Umum",
          mode: "static" as const,
          minTwk: 65,
          minTiu: 80,
          minTkp: 166,
          minTotal: null,
        },
        {
          id: "cumlaude",
          label: "Kebutuhan Khusus — Cum Laude",
          mode: "static" as const,
          minTwk: null,
          minTiu: 85,
          minTkp: null,
          minTotal: 311,
        },
        {
          id: "diaspora",
          label: "Kebutuhan Khusus — Diaspora",
          mode: "static" as const,
          minTwk: null,
          minTiu: 85,
          minTkp: null,
          minTotal: 311,
        },
        {
          id: "disabilitas",
          label: "Kebutuhan Khusus — Penyandang Disabilitas",
          mode: "static" as const,
          minTwk: null,
          minTiu: 60,
          minTkp: null,
          minTotal: 286,
        },
        {
          id: "papua",
          label: "Kebutuhan Khusus — Putra/Putri Papua",
          mode: "static" as const,
          minTwk: null,
          minTiu: 60,
          minTkp: null,
          minTotal: 286,
        },
        {
          id: "olahragawan",
          label: "Kebutuhan Khusus — Olahragawan Berprestasi",
          mode: "dynamic_not_evaluable" as const,
          minTwk: null,
          minTiu: null,
          minTkp: null,
          minTotal: null,
          note: "Nilai ambang batas mengikuti nilai terendah pelamar pada jalur ini.",
        },
      ],
    },
  };
}

function readPartQuestions(partPath: string): PackageQuestion[] {
  if (!fs.existsSync(partPath)) {
    throw new Error(`Missing part file: ${partPath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(partPath, "utf-8"));
  if (Array.isArray(parsed)) return parsed as PackageQuestion[];
  if (parsed && Array.isArray(parsed.questions)) {
    return parsed.questions as PackageQuestion[];
  }
  throw new Error(`Invalid part format in ${partPath}: expected array or { questions: [...] }`);
}

function main(): void {
  const args = process.argv.slice(2);
  let pkgDir = DEFAULT_PACKAGE_DIR;
  let packageId: string | undefined;
  let version = "1.0.0";
  let title: string | undefined;
  let description: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dir" && args[i + 1]) {
      pkgDir = path.resolve(args[++i]);
    } else if (args[i] === "--package-id" && args[i + 1]) {
      packageId = args[++i];
    } else if (args[i] === "--version" && args[i + 1]) {
      version = args[++i];
    } else if (args[i] === "--title" && args[i + 1]) {
      title = args[++i];
    } else if (args[i] === "--description" && args[i + 1]) {
      description = args[++i];
    }
  }

  const resolvedPackageId = packageId ?? path.basename(pkgDir);
  const pkgNumMatch = resolvedPackageId.match(/p(\d+)$/i);
  const resolvedTitle =
    title ??
    (pkgNumMatch
      ? `Simulasi SKD CPNS 2026 — Paket ${pkgNumMatch[1]}`
      : `Simulasi SKD CPNS 2026 — ${resolvedPackageId}`);
  const resolvedDescription =
    description ??
    "Paket simulasi lengkap 110 soal sesuai KepmenPANRB Nomor 674 Tahun 2026.";

  const partsDir = path.join(pkgDir, "parts");
  const twk = readPartQuestions(path.join(partsDir, "twk-30.json"));
  const tiu = readPartQuestions(path.join(partsDir, "tiu-35.json"));
  const tkp = readPartQuestions(path.join(partsDir, "tkp-45.json"));

  const combined = [...twk, ...tiu, ...tkp].map((q, idx) => ({
    ...q,
    displayOrder: idx + 1,
  }));

  const assembled = {
    ...buildPackageMetadata({
      packageId: resolvedPackageId,
      version,
      title: resolvedTitle,
      description: resolvedDescription,
    }),
    questions: combined,
  };

  const validation = validatePackageData(assembled, {
    allowSyntheticQuotas: false,
    assetsBaseDir: process.cwd(),
  });

  if (!validation.valid) {
    console.error(
      `Assembled package failed validation (${validation.errors.length} error(s)):`
    );
    for (const err of validation.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const outPath = path.join(pkgDir, `package.v${version}.json`);
  fs.writeFileSync(outPath, JSON.stringify(assembled, null, 2) + "\n", "utf-8");
  console.log(`Assembled ${combined.length} questions to ${outPath}`);
}

main();
