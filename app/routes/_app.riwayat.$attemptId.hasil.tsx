import { useEffect, useRef, useState } from "react";
import { Link, useLoaderData, useLocation } from "react-router";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Info,
  X,
} from "lucide-react";
import type { Route } from "./+types/_app.riwayat.$attemptId.hasil";
import {
  TrakteerSupport,
  type TrakteerSupportHandle,
} from "~/components/TrakteerSupport";
import { getDb } from "~/db";
import { consumeSupportInvite } from "~/lib/support-invite";
import { requirePageUser } from "~/lib/session.server";
import { getAttemptById } from "~/services/attempts.server";
import { getResultSummary } from "~/services/results.server";

export function meta() {
  return [{ title: "Hasil Tryout · TryoutCPNS" }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await requirePageUser(request);
  const attemptId = params.attemptId;
  if (!attemptId) {
    throw new Response("Hasil tidak ditemukan.", { status: 404 });
  }

  const db = getDb();
  // Ensure overdue active attempt is reconciled if user landed right after deadline
  try {
    await getAttemptById(db, { userId: user.id, attemptId });
  } catch {
    throw new Response("Hasil tidak ditemukan.", { status: 404 });
  }

  const summary = await getResultSummary(db, { userId: user.id, attemptId });
  if (!summary) {
    throw new Response("Hasil belum tersedia.", { status: 404 });
  }
  return { summary };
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

function formatDurationUsed(startedIso: string, completedIso: string): string {
  const diffSec = Math.max(
    0,
    Math.round(
      (new Date(completedIso).getTime() - new Date(startedIso).getTime()) / 1000
    )
  );
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

const SECTION_LABELS: Record<string, string> = {
  TWK: "Tes Wawasan Kebangsaan",
  TIU: "Tes Intelegensi Umum",
  TKP: "Tes Karakteristik Pribadi",
};

export default function ResultSummaryPage() {
  const { summary } = useLoaderData<typeof loader>();
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const supportRef = useRef<TrakteerSupportHandle>(null);
  // Prevents the invitation's close handler from moving focus to the results
  // heading while the provider overlay is taking over the interaction.
  const launchingSupportRef = useRef(false);
  const location = useLocation();

  useEffect(() => {
    if (consumeSupportInvite(summary.attemptId, location.state?.supportInvite)) {
      setInviteOpen(true);
    }
  }, [summary.attemptId, location.key]);

  const handleDownloadPdf = async () => {
    setPdfError(null);
    setPdfDownloading(true);
    try {
      const res = await fetch(`/api/results/${summary.attemptId}/pdf`);
      if (!res.ok) {
        setPdfError("Gagal membuat berkas PDF. Silakan coba unduh ulang.");
        setPdfDownloading(false);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `hasil-tryout-${summary.shortId.toLowerCase()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setPdfError("Koneksi terputus saat mengunduh PDF. Silakan coba lagi.");
    } finally {
      setPdfDownloading(false);
    }
  };

  const durationMinutes = Math.round(summary.durationSeconds / 60);
  const answeredTotal = summary.sections.reduce(
    (sum, sec) => sum + sec.answeredCount,
    0
  );
  const blankTotal = summary.sections.reduce(
    (sum, sec) => sum + sec.blankCount,
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/riwayat"
          className="inline-flex items-center gap-1.5 py-1 text-sm font-medium text-[var(--ink-secondary)] transition hover:text-[var(--brand-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Riwayat</span>
        </Link>
        <span className="text-xs text-[var(--ink-secondary)]">
          ID Percobaan:{" "}
          <span className="tabular-nums font-medium">{summary.shortId}</span>
        </span>
      </div>

      <header className="space-y-2">
        <div
          className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
          aria-hidden="true"
        />
        <h1 ref={headingRef} tabIndex={-1} className="font-editorial text-3xl font-bold text-[var(--brand-navy)]">
          Hasil Tryout
        </h1>
      </header>

      {/* Score sheet */}
      <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="lg:flex lg:items-start lg:justify-between lg:gap-8">
          <div className="min-w-0 space-y-4">
            <p className="text-xs font-semibold text-[var(--ink-secondary)]">
              Status Ambang Batas Latihan
            </p>

            {summary.assessment === "MET" && (
              <p className="flex items-center gap-2 text-base font-semibold text-[var(--success-accent)]">
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                Memenuhi Seluruh Ambang Batas Latihan
              </p>
            )}
            {summary.assessment === "NOT_MET" && (
              <p className="flex items-center gap-2 text-base font-semibold text-[var(--danger-accent)]">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                Belum Memenuhi Ambang Batas Latihan
              </p>
            )}
            {summary.assessment === "NOT_APPLICABLE" && (
              <div className="flex items-start gap-2 rounded-md bg-[var(--bg-subtle)] px-3.5 py-2 text-sm font-medium text-[var(--ink-primary)]">
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />
                <span>
                  {summary.ruleNote ??
                    "Jalur ini menggunakan ambang batas dinamis mengikuti nilai terendah pelamar (tidak dievaluasi secara statis)."}
                </span>
              </div>
            )}

            <div>
              <p className="text-xs text-[var(--ink-secondary)]">Skor Total</p>
              <p className="font-editorial tabular-nums text-5xl font-bold leading-none text-[var(--brand-navy)]">
                {summary.totalScore}{" "}
                <span className="text-2xl font-normal text-[var(--ink-secondary)]">
                  / {summary.maxTotalScore}
                </span>
              </p>
            </div>

            <div className="space-y-1 text-sm text-[var(--ink-secondary)]">
              <p className="tabular-nums">
                {summary.packageTitle}, Jalur {summary.ruleProfileLabel},{" "}
                {formatWibDateTime(summary.completedAt)} WIB,{" "}
                {formatDurationUsed(summary.startedAt, summary.completedAt)} dari{" "}
                {durationMinutes} menit
              </p>
              <p className="tabular-nums">
                {answeredTotal} terjawab, {blankTotal} kosong
              </p>
            </div>

            {summary.finishReason === "TIME_EXPIRED" && (
              <span className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--flag-accent)]/40 bg-[var(--flag-tint)] px-2.5 py-1 text-xs font-medium text-[var(--flag-accent)]">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Dikumpulkan otomatis saat waktu habis
              </span>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row lg:mt-0 lg:w-[240px] lg:shrink-0 lg:flex-col">
            <Link
              to={`/riwayat/${summary.attemptId}/pembahasan`}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              Lihat Pembahasan Soal
            </Link>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={pdfDownloading}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] disabled:opacity-60"
            >
              {pdfDownloading ? "Menyiapkan PDF…" : "Unduh Ringkasan PDF"}
            </button>
          </div>
        </div>

        {pdfError && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-md border border-[var(--danger-accent)]/30 bg-[var(--danger-tint)] px-3.5 py-2.5 text-sm text-[var(--danger-accent)]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{pdfError}</span>
            </span>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="shrink-0 px-1 py-1 font-semibold underline"
            >
              Coba Lagi
            </button>
          </div>
        )}
      </section>

      {/* Section ledger */}
      <section aria-labelledby="section-breakdown-heading" className="space-y-3">
        <h2
          id="section-breakdown-heading"
          className="font-editorial text-2xl font-bold text-[var(--brand-navy)]"
        >
          Rincian per bagian
        </h2>
        <div className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
          {summary.sections.map((sec) => {
            const pct =
              sec.maxScore > 0
                ? Math.min(100, Math.round((sec.score / sec.maxScore) * 100))
                : 0;
            const thresholdPct =
              sec.threshold !== null && sec.maxScore > 0
                ? Math.min(100, Math.round((sec.threshold / sec.maxScore) * 100))
                : null;
            const delta =
              sec.threshold !== null ? sec.score - sec.threshold : null;

            return (
              <article
                key={sec.section}
                className="grid gap-4 py-5 md:grid-cols-[220px_minmax(0,1fr)_180px] md:items-start"
              >
                <div>
                  <p className="text-sm text-[var(--ink-secondary)]">
                    <span className="font-medium text-[var(--ink-primary)]">
                      {sec.section}
                    </span>
                    , {SECTION_LABELS[sec.section]}
                  </p>
                  <p className="mt-1 font-editorial tabular-nums text-3xl font-bold leading-none text-[var(--brand-navy)]">
                    {sec.score}{" "}
                    <span className="text-base font-normal text-[var(--ink-secondary)]">
                      / {sec.maxScore}
                    </span>
                  </p>
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-[var(--ink-secondary)]">
                    <span className="tabular-nums">
                      Skor {sec.score} dari {sec.maxScore}
                    </span>
                    <span className="tabular-nums">
                      Ambang batas {sec.threshold ?? "tidak berlaku"}
                    </span>
                  </div>
                  <div className="relative mt-2 h-2 w-full rounded-sm bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-sm bg-[var(--brand-primary)]"
                      style={{ width: `${pct}%` }}
                    />
                    {thresholdPct !== null && (
                      <div
                        title={`Ambang batas: ${sec.threshold}`}
                        className="absolute -top-1 h-4 w-[2px] bg-[var(--accent-terracotta)]"
                        style={{ left: `${thresholdPct}%` }}
                      />
                    )}
                  </div>
                  <div className="relative mt-1 h-4 text-xs tabular-nums text-[var(--ink-secondary)]">
                    {thresholdPct !== null && (
                      <span
                        className="absolute -translate-x-1/2"
                        style={{ left: `${thresholdPct}%` }}
                      >
                        {sec.threshold}
                      </span>
                    )}
                    <span className="absolute right-0">{sec.maxScore}</span>
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-[var(--ink-secondary)]">
                    {sec.section === "TKP" ? (
                      <>
                        Terjawab:{" "}
                        <strong className="text-[var(--ink-primary)]">
                          {sec.answeredCount}
                        </strong>{" "}
                        · Kosong:{" "}
                        <strong className="text-[var(--ink-primary)]">
                          {sec.blankCount}
                        </strong>{" "}
                        (penilaian berbobot 1–5 per opsi)
                      </>
                    ) : (
                      <>
                        Benar:{" "}
                        <strong className="text-[var(--ink-primary)]">
                          {sec.correctCount ?? 0}
                        </strong>{" "}
                        · Salah:{" "}
                        <strong className="text-[var(--ink-primary)]">
                          {sec.wrongCount ?? 0}
                        </strong>{" "}
                        · Kosong:{" "}
                        <strong className="text-[var(--ink-primary)]">
                          {sec.blankCount}
                        </strong>
                      </>
                    )}
                  </p>
                </div>

                <div className="md:text-right">
                  {sec.thresholdMet === true && (
                    <span className="inline-flex rounded-[4px] border border-[var(--success-accent)]/50 bg-[var(--success-tint)] px-2.5 py-1 text-xs font-medium text-[var(--success-accent)]">
                      Memenuhi
                    </span>
                  )}
                  {sec.thresholdMet === false && (
                    <span className="inline-flex rounded-[4px] border border-[var(--danger-accent)]/50 bg-[var(--danger-tint)] px-2.5 py-1 text-xs font-medium text-[var(--danger-accent)]">
                      Belum memenuhi
                    </span>
                  )}
                  {delta !== null && (
                    <p className="mt-2 text-xs tabular-nums text-[var(--ink-secondary)]">
                      {delta >= 0
                        ? `${delta} poin di atas ambang`
                        : `${-delta} poin di bawah ambang`}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Honest practice disclaimer */}
      <section className="rounded-md border border-[var(--flag-accent)]/40 bg-[var(--flag-tint)] p-5">
        <h2 className="text-sm font-semibold text-[var(--flag-accent)]">
          Hasil latihan, bukan hasil resmi
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--flag-accent)]">
          Skor di halaman ini berasal dari simulasi latihan mandiri dan bukan
          dokumen resmi BKN. Pada seleksi resmi (PermenPANRB Nomor 18 Tahun
          2026), kelulusan ke tahap SKB juga bergantung pada pemeringkatan
          maksimal 3 kali kebutuhan formasi, dengan urutan prioritas seri TKP,
          lalu TIU, lalu TWK.
        </p>
      </section>

      <TrakteerSupport ref={supportRef} />

      <Dialog.Root open={inviteOpen} onOpenChange={setInviteOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const launchingSupport = launchingSupportRef.current;
              launchingSupportRef.current = false;
              if (!launchingSupport) {
                headingRef.current?.focus({ preventScroll: true });
              }
            }}
            className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-xl focus:outline-none sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <Dialog.Title className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                Tryout selesai
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Tutup"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] text-[var(--ink-primary)]"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
              Terima kasih sudah latihan bersama TryoutCPNS. Kalau latihan ini
              membantu, kamu bisa mendukung pengembangannya lewat Trakteer.
            </Dialog.Description>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  launchingSupportRef.current = true;
                  setInviteOpen(false);
                  supportRef.current?.open();
                }}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-[#BE1E2D] px-4 text-sm font-semibold text-white transition hover:bg-[#9E1722]"
              >
                Dukung Kami
              </button>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
                >
                  Lihat hasil dulu
                </button>
              </Dialog.Close>
            </div>
            <p className="mt-3 text-sm text-[var(--ink-secondary)]">
              Dukungan bersifat sukarela.
            </p>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
