import { Link, useLoaderData } from "react-router";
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

function formatDurationUsed(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} menit`;
}

function renderStatusTag(item: HistoryListItem) {
  if (item.status === "IN_PROGRESS") {
    return (
      <span className="inline-flex rounded-[4px] border border-[var(--flag-accent)]/50 bg-[var(--flag-tint)] px-2 py-0.5 text-xs font-medium text-[var(--flag-accent)]">
        Sedang berjalan
      </span>
    );
  }
  if (item.assessment === "MET") {
    return (
      <span className="inline-flex rounded-[4px] border border-[var(--success-accent)]/50 bg-[var(--success-tint)] px-2 py-0.5 text-xs font-medium text-[var(--success-accent)]">
        Memenuhi
      </span>
    );
  }
  if (item.assessment === "NOT_MET") {
    return (
      <span className="inline-flex rounded-[4px] border border-[var(--danger-accent)]/50 bg-[var(--danger-tint)] px-2 py-0.5 text-xs font-medium text-[var(--danger-accent)]">
        Belum memenuhi
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-[4px] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
      Selesai (dinamis)
    </span>
  );
}

function thresholdSummary(item: HistoryListItem): string | null {
  const parts = item.sections
    .filter((s) => s.threshold !== null)
    .map((s) => `${s.section} ${s.threshold}`);
  return parts.length > 0 ? parts.join(", ") : null;
}

function getSectionScore(item: HistoryListItem, code: "TWK" | "TIU" | "TKP") {
  return item.sections.find((s) => s.section === code);
}

export default function AttemptHistoryPage() {
  const { isGuest, items, nextCursor } = useLoaderData<typeof loader>();

  if (isGuest) {
    return (
      <div className="space-y-6">
        <header className="space-y-2">
          <div
            className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
            aria-hidden="true"
          />
          <h1 className="font-editorial text-3xl font-bold text-[var(--brand-navy)]">
            Riwayat Tryout
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Penyimpanan riwayat dan pembahasan lintas perangkat hanya tersedia
            untuk akun terdaftar.
          </p>
        </header>

        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center">
          <p className="inline-flex rounded-[4px] border border-[var(--flag-accent)]/40 bg-[var(--flag-tint)] px-3 py-1 text-xs font-medium text-[var(--flag-accent)]">
            Mode Tamu — Riwayat Tidak Disimpan
          </p>
          <h2 className="font-editorial mt-4 text-xl font-bold text-[var(--brand-navy)]">
            Masuk untuk menyimpan progres & riwayat tryout Anda
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[var(--ink-secondary)]">
            Dengan masuk ke akun TryoutCPNS, Anda dapat mengakses paket penuh 110
            soal sesuai KepmenPANRB 674/2026, melanjutkan pengerjaan lintas
            perangkat, meninjau kembali pembahasan kapan saja, dan mengunduh ulang
            ringkasan PDF.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/masuk"
              className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              Masuk dengan Google
            </Link>
            <Link
              to="/paket"
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
            >
              Coba Pratinjau 15 Soal
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const activeItem = items.find((item) => item.status === "IN_PROGRESS");

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div
          className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
          aria-hidden="true"
        />
        <h1 className="font-editorial text-3xl font-bold text-[var(--brand-navy)]">
          Riwayat Tryout
        </h1>
        <p className="text-sm text-[var(--ink-secondary)]">
          Percobaan yang tersimpan di akun Anda. Mode Tamu tidak muncul di
          daftar ini.
        </p>
      </header>

      {activeItem && (
        <section
          aria-label="Percobaan masih berjalan"
          className="rounded-md border border-[var(--flag-accent)]/30 border-l-[3px] border-l-[var(--accent-terracotta)] bg-[var(--flag-tint)] p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-[var(--flag-accent)]">
                Percobaan masih berjalan: {activeItem.packageTitle}
              </p>
              <p className="text-sm tabular-nums text-[var(--ink-primary)]">
                Dimulai {formatWibDateTime(activeItem.startedAt)} WIB · batas
                akhir {formatWibDateTime(activeItem.deadlineAt)} WIB
              </p>
            </div>
            <Link
              to={`/tryout/${activeItem.attemptId}`}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              Lanjutkan
            </Link>
          </div>
        </section>
      )}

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
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-md bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
          >
            Mulai Tryout Pertama
          </Link>
        </div>
      ) : (
        <>
          {/* Desktop ledger */}
          <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                  <th scope="col" className="px-4 py-3 font-normal">
                    Paket &amp; Waktu
                  </th>
                  <th scope="col" className="px-4 py-3 font-normal">
                    Jalur
                  </th>
                  <th scope="col" className="px-4 py-3 font-normal">
                    Skor
                  </th>
                  <th scope="col" className="px-4 py-3 font-normal">
                    Ambang batas
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-normal">
                    Tindakan
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]/70">
                {items.map((item) => (
                  <tr key={item.attemptId} className="align-top">
                    <td className="px-4 py-4">
                      <p className="font-medium text-[var(--ink-primary)]">
                        {item.packageTitle}
                      </p>
                      <p className="mt-0.5 text-xs tabular-nums text-[var(--ink-secondary)]">
                        {formatWibDateTime(item.startedAt)} WIB
                        {item.status === "COMPLETED"
                          ? ` · ${formatDurationUsed(item.durationSeconds)}`
                          : ""}
                      </p>
                    </td>
                    <td className="px-4 py-4 text-[var(--ink-primary)]">
                      {item.ruleProfileLabel}
                    </td>
                    <td className="px-4 py-4">
                      {item.status === "COMPLETED" &&
                      item.totalScore !== null ? (
                        <span className="font-editorial tabular-nums text-lg font-bold text-[var(--brand-navy)]">
                          {item.totalScore} / {item.maxTotalScore}
                        </span>
                      ) : (
                        <span className="text-[var(--ink-secondary)]">
                          Belum ada skor
                        </span>
                      )}
                    </td>
                    <td className="space-y-1.5 px-4 py-4">
                      {thresholdSummary(item) && (
                        <p className="tabular-nums text-xs text-[var(--ink-secondary)]">
                          {thresholdSummary(item)}
                        </p>
                      )}
                      {renderStatusTag(item)}
                    </td>
                    <td className="px-4 py-4 text-right">
                      {item.status === "IN_PROGRESS" ? (
                        <Link
                          to={`/tryout/${item.attemptId}`}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-hover)]"
                        >
                          Lanjutkan
                        </Link>
                      ) : (
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          <Link
                            to={`/riwayat/${item.attemptId}/hasil`}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                          >
                            Hasil
                          </Link>
                          <Link
                            to={`/riwayat/${item.attemptId}/pembahasan`}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                          >
                            Bahas
                          </Link>
                          <a
                            href={`/api/results/${item.attemptId}/pdf`}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                            aria-label={`Unduh PDF ${item.packageTitle}`}
                          >
                            PDF
                          </a>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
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
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                        {item.packageTitle}
                      </h2>
                      <p className="mt-0.5 text-xs tabular-nums text-[var(--ink-secondary)]">
                        {formatWibDateTime(item.startedAt)} WIB ·{" "}
                        {item.ruleProfileLabel}
                      </p>
                    </div>
                    {renderStatusTag(item)}
                  </div>

                  {item.status === "COMPLETED" && (
                    <div className="mt-3 grid grid-cols-4 gap-2 rounded-md bg-[var(--bg-subtle)] p-2.5 text-center text-xs">
                      <div>
                        <span className="block text-[var(--ink-secondary)]">
                          Total
                        </span>
                        <span className="font-editorial tabular-nums text-sm font-bold text-[var(--brand-navy)]">
                          {item.totalScore ?? "-"}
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
                            {sec ? sec.score : "-"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.status === "IN_PROGRESS" ? (
                      <Link
                        to={`/tryout/${item.attemptId}`}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white"
                      >
                        Lanjutkan
                      </Link>
                    ) : (
                      <>
                        <Link
                          to={`/riwayat/${item.attemptId}/hasil`}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-md border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)]"
                        >
                          Hasil
                        </Link>
                        <Link
                          to={`/riwayat/${item.attemptId}/pembahasan`}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-md border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)]"
                        >
                          Pembahasan
                        </Link>
                        <a
                          href={`/api/results/${item.attemptId}/pdf`}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)]"
                          aria-label={`Unduh PDF ${item.packageTitle}`}
                        >
                          PDF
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
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-2 text-sm font-medium text-[var(--ink-primary)] hover:border-[var(--brand-primary)]"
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