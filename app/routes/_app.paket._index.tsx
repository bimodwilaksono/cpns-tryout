import { useEffect, useState } from "react";
import { Link, useLoaderData } from "react-router";
import type { Route } from "./+types/_app.paket._index";
import { TrakteerSupport } from "~/components/TrakteerSupport";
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
          className="rounded-md border border-[var(--flag-accent)]/30 border-l-[3px] border-l-[var(--accent-terracotta)] bg-[var(--flag-tint)] p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--flag-accent)]">
                Tryout Anda masih berjalan: {activeAttempt.packageTitle}
              </p>
              <p className="text-sm text-[var(--ink-primary)]">
                Jalur: <span className="font-medium">{activeAttempt.ruleProfileLabel}</span>{" "}
                · Sisa waktu:{" "}
                <span className="tabular-nums font-semibold">
                  {formatHms(remainingMs)}
                </span>
                . Waktu tetap berjalan sesuai batas akhir server.
              </p>
            </div>
            <Link
              to={`/tryout/${activeAttempt.id}`}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              Lanjutkan
            </Link>
          </div>
        </section>
      )}

      <header className="space-y-2">
        <div
          className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
          aria-hidden="true"
        />
        <h1 className="font-editorial text-3xl font-bold text-[var(--brand-navy)]">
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
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-editorial text-xl font-bold text-[var(--brand-navy)]">
                        {pkg.title}
                      </h2>
                      {isActiveThisPkg ? (
                        <span className="rounded-[4px] border border-[var(--flag-accent)]/40 bg-[var(--flag-tint)] px-2 py-0.5 text-xs font-medium text-[var(--flag-accent)]">
                          Sedang berjalan
                        </span>
                      ) : (
                        <span className="rounded-[4px] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
                          Tersedia
                        </span>
                      )}
                      <span className="text-xs tabular-nums text-[var(--ink-secondary)]">
                        v{pkg.semver} · {pkg.regulationCode}
                      </span>
                    </div>

                    <p className="max-w-2xl text-sm text-[var(--ink-secondary)]">
                      {pkg.description}
                    </p>
                  </div>

                  <div className="flex shrink-0 sm:items-end">
                    {isActiveThisPkg && activeAttempt ? (
                      <Link
                        to={`/tryout/${activeAttempt.id}`}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
                      >
                        Lanjutkan
                      </Link>
                    ) : (
                      <Link
                        to={`/paket/${encodeURIComponent(pkg.packageKey)}`}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
                      >
                        Lihat Petunjuk
                      </Link>
                    )}
                  </div>
                </div>

                <dl className="mt-4 border-t border-[var(--border-default)] text-sm">
                  <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-[var(--border-default)]/70 py-2.5">
                    <dt className="text-[var(--ink-secondary)]">Jumlah soal</dt>
                    <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                      {pkg.totalItems} soal (TWK {pkg.sectionCounts.TWK}, TIU{" "}
                      {pkg.sectionCounts.TIU}, TKP {pkg.sectionCounts.TKP})
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-[var(--border-default)]/70 py-2.5">
                    <dt className="text-[var(--ink-secondary)]">Waktu pengerjaan</dt>
                    <dd className="text-[var(--ink-primary)]">
                      {isGuest
                        ? "15 menit pratinjau (20 menit akomodasi netra)"
                        : "100 menit standar (130 menit akomodasi netra)"}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-[var(--border-default)]/70 py-2.5">
                    <dt className="text-[var(--ink-secondary)]">Setelah selesai</dt>
                    <dd className="text-[var(--ink-primary)]">
                      {isGuest
                        ? "Pembahasan & PDF langsung (tanpa simpan riwayat)"
                        : "Pembahasan lengkap & ringkasan PDF"}
                    </dd>
                  </div>
                  {latest && (
                    <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-2.5">
                      <dt className="text-[var(--ink-secondary)]">Riwayat Anda</dt>
                      <dd className="tabular-nums text-[var(--ink-secondary)]">
                        {pkgHistory.length} percobaan selesai · terakhir skor{" "}
                        <span className="font-medium text-[var(--ink-primary)]">
                          {latest.totalScore ?? "belum tercatat"}
                        </span>{" "}
                        ({latest.completedAt ? formatWibDate(latest.completedAt) : "waktu tidak tercatat"})
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            );
          })}
        </div>
      )}

      {!activeAttempt && <TrakteerSupport />}
    </div>
  );
}
