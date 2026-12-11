import { useEffect, useState } from "react";
import { Link, useLoaderData } from "react-router";
import { ArrowRight, Clock, FileCheck2, PlayCircle, ShieldCheck } from "lucide-react";
import type { Route } from "./+types/_app.paket._index";
import { getDb } from "~/db";
import { listPublishedPackagesForGuest } from "~/lib/guest.server";
import { requirePageViewer } from "~/lib/session.server";
import { listPublishedPackages } from "~/services/attempts.server";
import { listUserResults } from "~/services/results.server";

export function meta() {
  return [{ title: "Daftar Paket · TryoutCPNS" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requirePageViewer(request);
  const db = getDb();

  if (viewer.kind === "guest") {
    const catalog = await listPublishedPackagesForGuest(db);
    return {
      ...catalog,
      isGuest: true as const,
      recentAttempts: [] as Awaited<ReturnType<typeof listUserResults>>["items"],
    };
  }

  const [catalog, recentHistory] = await Promise.all([
    listPublishedPackages(db, viewer.user.id),
    listUserResults(db, { userId: viewer.user.id, limit: 20 }),
  ]);

  return {
    ...catalog,
    isGuest: false as const,
    recentAttempts: recentHistory.items.filter((i) => i.status === "COMPLETED"),
  };
}

function formatHms(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

function formatWibDate(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export default function PackageListPage() {
  const { packages, activeAttempt, serverNow, recentAttempts, isGuest } =
    useLoaderData<typeof loader>();

  const [remainingMs, setRemainingMs] = useState<number>(() => {
    if (!activeAttempt) return 0;
    return Math.max(
      0,
      new Date(activeAttempt.deadlineAt).getTime() - new Date(serverNow).getTime()
    );
  });

  useEffect(() => {
    if (!activeAttempt) return;
    const deadlineMs = new Date(activeAttempt.deadlineAt).getTime();
    const initialServerMs = new Date(serverNow).getTime();
    const startPerf = performance.now();

    const tick = () => {
      const elapsed = performance.now() - startPerf;
      setRemainingMs(Math.max(0, deadlineMs - (initialServerMs + elapsed)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeAttempt, serverNow]);

  return (
    <div className="space-y-6">
      {activeAttempt && (
        <section
          aria-label="Tryout sedang berlangsung"
          className="rounded-xl border border-[var(--warn-accent)]/30 bg-[var(--warn-tint)] p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--warn-accent)]">
                <PlayCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Tryout sedang berlangsung: {activeAttempt.packageTitle}</span>
              </div>
              <p className="text-sm text-[var(--ink-primary)]">
                Jalur: <span className="font-medium">{activeAttempt.ruleProfileLabel}</span> · Sisa
                waktu:{" "}
                <span className="tabular-nums font-semibold">
                  {formatHms(remainingMs)}
                </span>
                . Waktu tetap berjalan sesuai batas akhir server.
              </p>
            </div>
            <Link
              to={`/tryout/${activeAttempt.id}`}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              <span>Lanjutkan Tryout</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink-primary)]">
          Daftar Paket Tryout SKD
        </h1>
        <p className="max-w-2xl text-sm text-[var(--ink-secondary)]">
          Pilih paket simulasi terkurasi sesuai aturan resmi KepmenPANRB Nomor 674
          Tahun 2026 dengan batas waktu otomatis, evaluasi ambang batas latihan,
          pembahasan lengkap, dan ringkasan PDF.
        </p>
      </header>

      {packages.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center">
          <p className="text-base font-medium text-[var(--ink-primary)]">
            Belum ada paket tryout yang tersedia.
          </p>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Silakan periksa kembali nanti setelah paket latihan dipublikasikan.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {packages.map((pkg) => {
            const pkgHistory = recentAttempts.filter(
              (item) => item.packageKey === pkg.packageKey
            );
            const latest = pkgHistory[0];
            const isActiveThisPkg = activeAttempt?.packageKey === pkg.packageKey;

            return (
              <article
                key={pkg.packageVersionId}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-xs transition hover:border-[var(--border-strong)] sm:p-6"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-[var(--ink-primary)]">
                        {pkg.title}
                      </h2>
                      <span className="inline-flex items-center rounded-full bg-[var(--brand-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--brand-primary)]">
                        {isActiveThisPkg ? "Sedang Berjalan" : "Tersedia"}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
                        v{pkg.semver} · {pkg.regulationCode}
                      </span>
                    </div>

                    <p className="max-w-2xl text-sm text-[var(--ink-secondary)]">
                      {pkg.description}
                    </p>

                    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--ink-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <FileCheck2
                          className="h-4 w-4 text-[var(--brand-primary)]"
                          aria-hidden="true"
                        />
                        <span className="tabular-nums font-medium">
                          {pkg.totalItems} soal
                        </span>{" "}
                        <span className="text-[var(--ink-secondary)]">
                          (TWK {pkg.sectionCounts.TWK}, TIU {pkg.sectionCounts.TIU},
                          TKP {pkg.sectionCounts.TKP})
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1.5">
                        <Clock
                          className="h-4 w-4 text-[var(--brand-primary)]"
                          aria-hidden="true"
                        />
                        <span>
                          {isGuest
                            ? "15 menit pratinjau (20 menit akomodasi netra)"
                            : "100 menit standar (130 menit akomodasi netra)"}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck
                          className="h-4 w-4 text-[var(--brand-primary)]"
                          aria-hidden="true"
                        />
                        <span>
                          {isGuest
                            ? "Pembahasan & PDF langsung (tanpa simpan riwayat)"
                            : "Pembahasan lengkap & ringkasan PDF"}
                        </span>
                      </span>
                    </div>

                    {latest && (
                      <p className="text-xs text-[var(--ink-secondary)]">
                        Riwayat Anda: {pkgHistory.length} percobaan selesai · Terakhir:{" "}
                        <span className="tabular-nums font-medium text-[var(--ink-primary)]">
                          Skor {latest.totalScore ?? "—"}
                        </span>{" "}
                        ({latest.completedAt ? formatWibDate(latest.completedAt) : "—"})
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                    {isActiveThisPkg && activeAttempt ? (
                      <Link
                        to={`/tryout/${activeAttempt.id}`}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
                      >
                        <span>Lanjutkan Tryout</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    ) : (
                      <Link
                        to={`/paket/${encodeURIComponent(pkg.packageKey)}`}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
                      >
                        <span>Lihat Petunjuk</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
