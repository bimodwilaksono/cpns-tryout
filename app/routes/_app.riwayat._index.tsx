import { Link, useLoaderData } from "react-router";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Info,
} from "lucide-react";
import type { Route } from "./+types/_app.riwayat._index";
import { getDb } from "~/db";
import { requirePageViewer } from "~/lib/session.server";
import { getActiveAttempt } from "~/services/attempts.server";
import { listUserResults, type HistoryListItem } from "~/services/results.server";

export function meta() {
  return [{ title: "Riwayat Tryout · TryoutCPNS" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requirePageViewer(request);
  if (viewer.kind === "guest") {
    return {
      isGuest: true as const,
      items: [] as HistoryListItem[],
      nextCursor: null as string | null,
    };
  }

  const db = getDb();
  await getActiveAttempt(db, viewer.user.id);

  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor") ?? undefined;
  const history = await listUserResults(db, {
    userId: viewer.user.id,
    cursor,
    limit: 20,
  });

  return {
    isGuest: false as const,
    items: history.items,
    nextCursor: history.nextCursor,
  };
}

function formatWibDateTime(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function renderStatusBadge(item: HistoryListItem) {
  if (item.status === "IN_PROGRESS") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warn-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--warn-accent)]">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Sedang berjalan</span>
      </span>
    );
  }
  if (item.assessment === "MET") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--success-accent)]">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Memenuhi ambang batas</span>
      </span>
    );
  }
  if (item.assessment === "NOT_MET") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--danger-accent)]">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Belum memenuhi</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
      <Info className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Selesai (Dinamis)</span>
    </span>
  );
}

function getSectionScore(item: HistoryListItem, code: "TWK" | "TIU" | "TKP") {
  return item.sections.find((s) => s.section === code);
}

export default function AttemptHistoryPage() {
  const { isGuest, items, nextCursor } = useLoaderData<typeof loader>();

  if (isGuest) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink-primary)]">
            Riwayat Tryout
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Penyimpanan riwayat dan pembahasan lintas perangkat hanya tersedia
            untuk akun terdaftar.
          </p>
        </header>

        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center">
          <div className="mx-auto inline-flex rounded-full bg-[var(--warn-tint)] px-3 py-1 text-xs font-medium text-[var(--warn-accent)]">
            Mode Tamu — Riwayat Tidak Disimpan
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[var(--ink-primary)]">
            Masuk untuk menyimpan progres & riwayat tryout Anda
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--ink-secondary)]">
            Dengan masuk ke akun TryoutCPNS, Anda dapat mengakses paket penuh 110
            soal sesuai KepmenPANRB 674/2026, melanjutkan pengerjaan lintas
            perangkat, meninjau kembali pembahasan kapan saja, dan mengunduh ulang
            ringkasan PDF.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link
              to="/masuk"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              <span>Masuk dengan Google</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/paket"
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)]"
            >
              Coba Pratinjau 15 Soal
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink-primary)]">
            Riwayat Tryout
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Seluruh percobaan tersimpan aman di akun Anda dan dapat dibuka kembali
            beserta pembahasan lengkap dari perangkat mana saja.
          </p>
        </div>
        <Link
          to="/paket"
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
        >
          <span>Lihat Daftar Paket</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>

      {items.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-10 text-center">
          <p className="text-base font-medium text-[var(--ink-primary)]">
            Belum ada riwayat tryout.
          </p>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Mulai simulasi SKD pertama Anda untuk melihat hasil, pembahasan, dan
            ringkasan PDF di halaman ini.
          </p>
          <Link
            to="/paket"
            className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
          >
            <span>Mulai Tryout Pertama</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                  <th className="px-4 py-3">Tanggal & Paket</th>
                  <th className="px-4 py-3">Status Latihan</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-3 py-3 text-right">TWK</th>
                  <th className="px-3 py-3 text-right">TIU</th>
                  <th className="px-3 py-3 text-right">TKP</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]/70">
                {items.map((item) => {
                  const twk = getSectionScore(item, "TWK");
                  const tiu = getSectionScore(item, "TIU");
                  const tkp = getSectionScore(item, "TKP");

                  return (
                    <tr key={item.attemptId} className="hover:bg-[var(--bg-canvas)]/60">
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-[var(--ink-primary)]">
                          {item.packageTitle}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                          {formatWibDateTime(item.startedAt)} WIB ·{" "}
                          {item.ruleProfileLabel}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">{renderStatusBadge(item)}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-[var(--ink-primary)]">
                        {item.totalScore ?? "—"}
                      </td>
                      {[twk, tiu, tkp].map((sec, idx) => (
                        <td
                          key={idx}
                          className={`px-3 py-3.5 text-right tabular-nums ${
                            sec && sec.thresholdMet === false
                              ? "font-semibold text-[var(--danger-accent)]"
                              : "text-[var(--ink-primary)]"
                          }`}
                        >
                          {sec ? (
                            <>
                              {sec.score}
                              {sec.thresholdMet === false && (
                                <span
                                  className="ml-0.5 text-xs"
                                  title="Di bawah ambang batas latihan"
                                >
                                  !
                                </span>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                      ))}
                      <td className="px-4 py-3.5 text-right">
                        {item.status === "IN_PROGRESS" ? (
                          <Link
                            to={`/tryout/${item.attemptId}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--brand-hover)]"
                          >
                            <span>Lanjutkan</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              to={`/riwayat/${item.attemptId}/hasil`}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--border-default)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                            >
                              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Hasil</span>
                            </Link>
                            <Link
                              to={`/riwayat/${item.attemptId}/pembahasan`}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--border-default)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                            >
                              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Bahas</span>
                            </Link>
                            <a
                              href={`/api/results/${item.attemptId}/pdf`}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--border-default)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                              aria-label={`Unduh PDF ${item.packageTitle}`}
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>PDF</span>
                            </a>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {items.map((item) => {
              const twk = getSectionScore(item, "TWK");
              const tiu = getSectionScore(item, "TIU");
              const tkp = getSectionScore(item, "TKP");

              return (
                <article
                  key={item.attemptId}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                        {item.packageTitle}
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                        {formatWibDateTime(item.startedAt)} WIB ·{" "}
                        {item.ruleProfileLabel}
                      </p>
                    </div>
                    {renderStatusBadge(item)}
                  </div>

                  {item.status === "COMPLETED" && (
                    <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg bg-[var(--bg-subtle)] p-2.5 text-center text-xs">
                      <div>
                        <span className="block text-[var(--ink-secondary)]">Total</span>
                        <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                          {item.totalScore ?? "—"}
                        </span>
                      </div>
                      {(
                        [
                          ["TWK", twk],
                          ["TIU", tiu],
                          ["TKP", tkp],
                        ] as const
                      ).map(([label, sec]) => (
                        <div key={label}>
                          <span className="block text-[var(--ink-secondary)]">
                            {label}
                          </span>
                          <span
                            className={`tabular-nums font-semibold ${
                              sec && sec.thresholdMet === false
                                ? "text-[var(--danger-accent)]"
                                : "text-[var(--ink-primary)]"
                            }`}
                          >
                            {sec ? sec.score : "—"}
                            {sec && sec.thresholdMet === false ? "!" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.status === "IN_PROGRESS" ? (
                      <Link
                        to={`/tryout/${item.attemptId}`}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white"
                      >
                        <span>Lanjutkan Tryout</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    ) : (
                      <>
                        <Link
                          to={`/riwayat/${item.attemptId}/hasil`}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)]"
                        >
                          Hasil
                        </Link>
                        <Link
                          to={`/riwayat/${item.attemptId}/pembahasan`}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)]"
                        >
                          Pembahasan
                        </Link>
                        <a
                          href={`/api/results/${item.attemptId}/pdf`}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>PDF</span>
                        </a>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {nextCursor && (
            <div className="flex justify-center pt-2">
              <Link
                to={`/riwayat?cursor=${encodeURIComponent(nextCursor)}`}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-2 text-sm font-medium text-[var(--ink-primary)] hover:border-[var(--brand-primary)]"
              >
                Muat Riwayat Berikutnya
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}
