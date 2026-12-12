import { useMemo, useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import type { Route } from "./+types/_app.admin.paket";
import { getDb } from "~/db";
import { isS3Configured } from "~/lib/s3.server";
import { requireAdminPageUser } from "~/lib/session.server";
import { listAllPackageVersions } from "~/services/package-admin.server";

export function meta() {
  return [{ title: "Manajemen Bank Soal | TryoutCPNS" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdminPageUser(request);
  const packages = await listAllPackageVersions(getDb());
  const s3Configured = isS3Configured();
  return { packages, s3Configured };
}

type PackageVersionRow = Awaited<
  ReturnType<typeof listAllPackageVersions>
>[number];

type SelectedBundle = {
  jsonFileName: string;
  jsonText: string;
  parsed: unknown;
  parseError: string | null;
  svgFiles: { name: string; text: string }[];
  extraFileNames: string[];
};

type PackageInfo = {
  packageData: unknown;
  packageId: string | null;
  version: string | null;
  title: string | null;
  questionCount: number | null;
};

function resolvePackageInfo(parsed: unknown): PackageInfo {
  const empty: PackageInfo = {
    packageData: parsed,
    packageId: null,
    version: null,
    title: null,
    questionCount: null,
  };
  const root = parsed as Record<string, unknown> | null;
  if (!root || typeof root !== "object") return empty;

  const metaOf = (meta: unknown): Pick<PackageInfo, "packageId" | "version" | "title"> => {
    const m = (meta ?? {}) as Record<string, unknown>;
    return {
      packageId: typeof m.packageId === "string" ? m.packageId : null,
      version: typeof m.version === "string" ? m.version : null,
      title: typeof m.title === "string" ? m.title : null,
    };
  };

  // Case 1: self-contained SkdPackage bundle (package metadata + questions at root)
  if (
    root.package &&
    typeof root.package === "object" &&
    Array.isArray(root.questions)
  ) {
    const info = metaOf(root.package);
    if (info.packageId) {
      return {
        packageData: parsed,
        ...info,
        questionCount: root.questions.length,
      };
    }
  }

  // Case 2: wrapper bundle { package: SkdPackage, ... }
  const inner = root.package;
  if (inner && typeof inner === "object") {
    const innerRec = inner as Record<string, unknown>;
    if (
      innerRec.package &&
      typeof innerRec.package === "object" &&
      Array.isArray(innerRec.questions)
    ) {
      const info = metaOf(innerRec.package);
      if (info.packageId) {
        return {
          packageData: inner,
          ...info,
          questionCount: innerRec.questions.length,
        };
      }
    }
  }

  // Case 3: flat shape { packageId, version, title, questions }
  if (typeof root.packageId === "string") {
    const info = metaOf(root);
    return {
      packageData: parsed,
      ...info,
      questionCount: Array.isArray(root.questions) ? root.questions.length : null,
    };
  }

  return empty;
}

function countInlineSvgs(jsonText: string): number {
  return (jsonText.match(/"svgContent"\s*:/g) ?? []).length;
}

function countMatchedSvgFiles(
  svgFiles: { name: string }[],
  jsonText: string
): number {
  return svgFiles.filter(
    (f) => jsonText.includes(f.name) || jsonText.includes(`assets/${f.name}`)
  ).length;
}

type ImportResult =
  | { kind: "success"; message: string }
  | { kind: "error"; message: string; issues: { path: string; message: string }[] };

export default function AdminPackagePage() {
  const { packages, s3Configured } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();

  const [selected, setSelected] = useState<SelectedBundle | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [pendingRowId, setPendingRowId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const preview = useMemo(() => {
    if (!selected) return null;
    if (selected.parseError) {
      return { error: selected.parseError } as const;
    }
    const info = resolvePackageInfo(selected.parsed);
    return {
      info,
      inlineSvgCount: countInlineSvgs(selected.jsonText),
      matchedSvgCount: countMatchedSvgFiles(selected.svgFiles, selected.jsonText),
      svgFileCount: selected.svgFiles.length,
    } as const;
  }, [selected]);

  async function handleFilesChosen(fileList: FileList | null) {
    setImportResult(null);
    if (!fileList || fileList.length === 0) {
      setSelected(null);
      return;
    }

    const files = Array.from(fileList);
    const jsonFile = files.find((f) => f.name.toLowerCase().endsWith(".json"));
    const svgFiles = files.filter((f) =>
      f.name.toLowerCase().endsWith(".svg")
    );
    const extraFileNames = files
      .filter((f) => f !== jsonFile && !svgFiles.includes(f))
      .map((f) => f.name);

    if (!jsonFile) {
      setSelected({
        jsonFileName: "",
        jsonText: "",
        parsed: null,
        parseError: "Pilih satu file JSON paket atau bundle.",
        svgFiles: [],
        extraFileNames,
      });
      return;
    }

    let parsed: unknown = null;
    let parseError: string | null = null;
    let jsonText = "";
    try {
      jsonText = await jsonFile.text();
      parsed = JSON.parse(jsonText);
    } catch {
      parseError = `File ${jsonFile.name} bukan JSON yang valid.`;
    }

    const svgTexts: { name: string; text: string }[] = [];
    for (const f of svgFiles) {
      svgTexts.push({ name: f.name, text: await f.text() });
    }

    setSelected({
      jsonFileName: jsonFile.name,
      jsonText,
      parsed,
      parseError,
      svgFiles: svgTexts,
      extraFileNames,
    });
  }

  async function handleImport() {
    if (!selected || selected.parseError || !selected.parsed || importing) {
      return;
    }
    setImporting(true);
    setImportResult(null);
    try {
      const inlineAssetsByPath: Record<string, string> = {};
      for (const svg of selected.svgFiles) {
        inlineAssetsByPath[svg.name] = svg.text;
        inlineAssetsByPath[`assets/${svg.name}`] = svg.text;
      }

      const res = await fetch("/api/admin/packages", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          package: resolvePackageInfo(selected.parsed).packageData,
          inlineAssetsByPath:
            Object.keys(inlineAssetsByPath).length > 0
              ? inlineAssetsByPath
              : undefined,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        status?: string;
        packageId?: string;
        version?: string;
        title?: string;
        error?: {
          message?: string;
          details?: { issues?: { path: string; message: string }[] };
        };
      } | null;

      if (res.ok && data && !data.error) {
        const label =
          data.status === "created" ? "Berhasil dibuat" : "Sudah terbit (idempoten)";
        setImportResult({
          kind: "success",
          message: `${label}: ${data.packageId ?? "-"} v${data.version ?? "-"} (${data.title ?? "-"})`,
        });
        setSelected(null);
        setFileInputKey((k) => k + 1);
        revalidator.revalidate();
      } else {
        const issues = data?.error?.details?.issues ?? [];
        setImportResult({
          kind: "error",
          message:
            data?.error?.message ??
            "Impor gagal. Periksa isi bundle dan coba lagi.",
          issues,
        });
      }
    } catch {
      setImportResult({
        kind: "error",
        message: "Koneksi ke server gagal. Coba lagi.",
        issues: [],
      });
    } finally {
      setImporting(false);
    }
  }

  async function toggleStatus(row: PackageVersionRow) {
    if (pendingRowId) return;
    setPendingRowId(row.id);
    setRowError(null);
    try {
      const res = await fetch(`/api/admin/packages/${row.id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: row.status === "published" ? "withdrawn" : "published",
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setRowError(data?.error?.message ?? "Gagal memperbarui status paket.");
      } else {
        revalidator.revalidate();
      }
    } catch {
      setRowError("Koneksi ke server gagal. Coba lagi.");
    } finally {
      setPendingRowId(null);
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div
          className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
          aria-hidden="true"
        />
        <h1 className="font-editorial text-3xl font-bold text-[var(--brand-navy)]">
          Bank Soal & Bundle Paket
        </h1>
        <p className="max-w-2xl text-sm text-[var(--ink-secondary)]">
          Kelola bank soal melalui bundle JSON yang terpisah dari aplikasi:
          impor satu bundle mandiri dengan SVG tertanam, atau satu file paket
          plus file SVG-nya sekaligus, lalu tarik atau terbitkan versi paket
          tanpa deploy ulang. {s3Configured
            ? "Penyimpanan Aset: RustFS S3 + Cache DB."
            : "Penyimpanan Aset: PostgreSQL Inline."}
        </p>
      </header>

      <section
        aria-labelledby="upload-bundle-heading"
        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6"
      >
        <h2
          id="upload-bundle-heading"
          className="font-editorial text-xl font-bold text-[var(--brand-navy)]"
        >
          Impor Bundle
        </h2>
        <p className="mt-1 text-sm text-[var(--ink-secondary)]">
          Pilih satu file bundle JSON mandiri (SVG tertanam di dalamnya), atau
          satu file JSON paket beserta seluruh file SVG figural-nya dalam satu
          pemilihan.
        </p>

        <label
          htmlFor="admin-bundle-files"
          className="mt-4 block text-sm font-medium text-[var(--ink-primary)]"
        >
          File bundle (.json) dan aset figural (.svg)
        </label>
        <input
          key={fileInputKey}
          id="admin-bundle-files"
          type="file"
          multiple
          accept=".json,.svg,application/json,image/svg+xml"
          aria-describedby="admin-bundle-files-hint"
          onChange={(event) => void handleFilesChosen(event.target.files)}
          className="mt-1.5 block w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--brand-primary)] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white"
        />
        <p
          id="admin-bundle-files-hint"
          className="mt-1.5 text-xs text-[var(--ink-secondary)]"
        >
          Contoh: paket-skd-2026.json beserta twk-01.svg dan
          tiu-figural-02.svg, atau satu bundle JSON berisi svgContent.
        </p>

        {preview && (
          <div
            className="mt-4 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 text-sm"
            aria-live="polite"
          >
            {"error" in preview ? (
              <p role="alert" className="font-medium text-[var(--danger-accent)]">
                {preview.error}
              </p>
            ) : (
              <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                <div className="flex justify-between gap-4 sm:col-span-2">
                  <dt className="text-[var(--ink-secondary)]">File JSON</dt>
                  <dd className="font-medium text-[var(--ink-primary)]">
                    {selected?.jsonFileName}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--ink-secondary)]">Package ID</dt>
                  <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                    {preview.info.packageId ?? "tidak terbaca"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--ink-secondary)]">Versi</dt>
                  <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                    {preview.info.version ?? "tidak terbaca"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 sm:col-span-2">
                  <dt className="text-[var(--ink-secondary)]">Judul</dt>
                  <dd className="text-right font-medium text-[var(--ink-primary)]">
                    {preview.info.title ?? "tidak terbaca"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--ink-secondary)]">Jumlah soal</dt>
                  <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                    {preview.info.questionCount ?? "tidak terbaca"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--ink-secondary)]">Aset SVG</dt>
                  <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                    {preview.svgFileCount > 0
                      ? `${preview.matchedSvgCount} dari ${preview.svgFileCount} file cocok`
                      : preview.inlineSvgCount > 0
                        ? `${preview.inlineSvgCount} SVG tertanam`
                        : "tidak ada"}
                  </dd>
                </div>
                {selected && selected.extraFileNames.length > 0 && (
                  <div className="flex justify-between gap-4 sm:col-span-2">
                    <dt className="text-[var(--ink-secondary)]">
                      File diabaikan
                    </dt>
                    <dd className="text-right text-[var(--ink-secondary)]">
                      {selected.extraFileNames.join(", ")}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!selected || Boolean(selected?.parseError) || importing}
            onClick={() => void handleImport()}
            className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            {importing ? "Mengimpor…" : "Impor & Publikasikan Paket"}
          </button>
        </div>

        {importResult && (
          <div
            role={importResult.kind === "error" ? "alert" : "status"}
            className={`mt-4 rounded-md border p-3 text-sm ${
              importResult.kind === "success"
                ? "border-[var(--success-accent)]/40 bg-[var(--success-tint)] text-[var(--success-accent)]"
                : "border-[var(--danger-accent)]/40 bg-[var(--danger-tint)] text-[var(--danger-accent)]"
            }`}
          >
            <p className="font-medium">{importResult.message}</p>
            {importResult.kind === "error" &&
              importResult.issues.length > 0 && (
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">
                  {importResult.issues.map((issue, idx) => (
                    <li key={idx}>
                      {issue.path ? `${issue.path}: ` : ""}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              )}
          </div>
        )}
      </section>

      <section
        aria-labelledby="ledger-heading"
        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
      >
        <div className="border-b border-[var(--border-default)] p-5 sm:p-6">
          <h2
            id="ledger-heading"
            className="font-editorial text-xl font-bold text-[var(--brand-navy)]"
          >
            Versi Paket di Database
          </h2>
          {rowError && (
            <p role="alert" className="mt-2 text-sm font-medium text-[var(--danger-accent)]">
              {rowError}
            </p>
          )}
        </div>

        {packages.length === 0 ? (
          <p className="p-5 text-sm text-[var(--ink-secondary)] sm:p-6">
            Belum ada versi paket. Impor bundle di atas untuk membuat versi
            pertama.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border-default)] text-left text-xs font-semibold text-[var(--ink-secondary)]">
                  <th scope="col" className="px-5 py-3 sm:px-6">
                    Paket & Versi
                  </th>
                  <th scope="col" className="px-5 py-3 sm:px-6">
                    Judul & Regulasi
                  </th>
                  <th scope="col" className="px-5 py-3 sm:px-6">
                    Soal
                  </th>
                  <th scope="col" className="px-5 py-3 sm:px-6">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 sm:px-6">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody>
                {packages.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-[var(--border-default)]/70 align-top last:border-b-0"
                  >
                    <td className="px-5 py-3.5 sm:px-6">
                      <span className="font-medium text-[var(--ink-primary)]">
                        {row.packageKey}
                      </span>
                      <span className="ml-1.5 tabular-nums text-[var(--ink-secondary)]">
                        v{row.semver}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 sm:px-6">
                      <span className="block font-medium text-[var(--ink-primary)]">
                        {row.title}
                      </span>
                      <span className="mt-0.5 block tabular-nums text-xs text-[var(--ink-secondary)]">
                        {row.regulationCode} · {row.examYear}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 tabular-nums sm:px-6">
                      <span className="font-medium text-[var(--ink-primary)]">
                        {row.totalItems}
                      </span>
                      <span className="mt-0.5 block text-xs text-[var(--ink-secondary)]">
                        TWK {row.sectionCounts.TWK} / TIU {row.sectionCounts.TIU}{" "}
                        / TKP {row.sectionCounts.TKP}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 sm:px-6">
                      <span
                        className={`text-sm font-medium ${
                          row.status === "published"
                            ? "text-[var(--success-accent)]"
                            : row.status === "withdrawn"
                              ? "text-[var(--danger-accent)]"
                              : "text-[var(--ink-secondary)]"
                        }`}
                      >
                        {row.status === "published"
                          ? "Terbit"
                          : row.status === "withdrawn"
                            ? "Ditarik"
                            : "Draf"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 sm:px-6">
                      <div className="flex flex-wrap items-center gap-3">
                        <a
                          href={`/api/admin/packages/${row.id}/export`}
                          download
                          className="inline-flex min-h-[36px] items-center rounded-md border border-[var(--border-default)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)]"
                        >
                          Unduh Bundle JSON
                        </a>
                        <button
                          type="button"
                          disabled={pendingRowId === row.id}
                          onClick={() => void toggleStatus(row)}
                          className={`inline-flex min-h-[36px] items-center rounded-md px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                            row.status === "published"
                              ? "bg-[var(--danger-accent)] hover:opacity-90"
                              : "bg-[var(--brand-primary)] hover:bg-[var(--brand-hover)]"
                          }`}
                        >
                          {pendingRowId === row.id
                            ? "Memproses…"
                            : row.status === "published"
                              ? "Tarik"
                              : "Terbitkan"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}