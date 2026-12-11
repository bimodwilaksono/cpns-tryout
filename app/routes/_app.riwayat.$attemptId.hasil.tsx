import { useState } from "react";
import { Link, useLoaderData } from "react-router";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Info,
} from "lucide-react";
import type { Route } from "./+types/_app.riwayat.$attemptId.hasil";
import { getDb } from "~/db";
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/riwayat"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] transition hover:text-[var(--brand-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Riwayat</span>
        </Link>
        <span className="text-xs text-[var(--ink-secondary)]">
          ID Percobaan: <span className="tabular-nums font-medium">{summary.shortId}</span>
        </span>
      </div>

      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink-primary)]">
          Hasil Tryout — {summary.packageTitle}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
          <span>Selesai {formatWibDateTime(summary.completedAt)} WIB</span>
          <span>·</span>
          <span>Jalur: {summary.ruleProfileLabel}</span>
          <span>·</span>
          <span>Aturan: {summary.regulationCode}</span>
          {summary.finishReason === "TIME_EXPIRED" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warn-tint)] px-2.5 py-0.5 font-medium text-[var(--warn-accent)]">
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>Dikumpulkan otomatis saat waktu habis</span>
            </span>
          )}
        </div>
      </header>

      {/* Hero verdict card */}
      <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
              Status Ambang Batas Latihan
            </p>

            {summary.assessment === "MET" && (
              <div className="inline-flex items-center gap-2 rounded-lg bg-[var(--success-tint)] px-3.5 py-2 text-sm font-semibold text-[var(--success-accent)]">
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Memenuhi Seluruh Ambang Batas Latihan</span>
              </div>
            )}
            {summary.assessment === "NOT_MET" && (
              <div className="inline-flex items-center gap-2 rounded-lg bg-[var(--danger-tint)] px-3.5 py-2 text-sm font-semibold text-[var(--danger-accent)]">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Belum Memenuhi Ambang Batas Latihan</span>
              </div>
            )}
            {summary.assessment === "NOT_APPLICABLE" && (
              <div className="inline-flex items-start gap-2 rounded-lg bg-[var(--bg-subtle)] px-3.5 py-2 text-sm font-medium text-[var(--ink-primary)]">
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />
                <span>
                  {summary.ruleNote ??
                    "Jalur ini menggunakan ambang batas dinamis mengikuti nilai terendah pelamar (tidak dievaluasi secara statis)."}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 pt-1">
              <div>
                <span className="text-xs text-[var(--ink-secondary)]">Skor Total</span>
                <p className="tabular-nums text-3xl font-bold text-[var(--ink-primary)]">
                  {summary.totalScore}{" "}
                  <span className="text-base font-normal text-[var(--ink-secondary)]">
                    / {summary.maxTotalScore}
                  </span>
                </p>
              </div>

              {summary.totalThreshold !== null && (
                <div>
                  <span className="text-xs text-[var(--ink-secondary)]">
                    Ambang Batas Kumulatif
                  </span>
                  <p className="tabular-nums text-lg font-semibold text-[var(--ink-primary)]">
                    ≥ {summary.totalThreshold}{" "}
                    <span
                      className={`text-xs font-medium ${
                        summary.totalThresholdMet
                          ? "text-[var(--success-accent)]"
                          : "text-[var(--danger-accent)]"
                      }`}
                    >
                      ({summary.totalThresholdMet ? "Memenuhi" : "Belum memenuhi"})
                    </span>
                  </p>
                </div>
              )}

              <div>
                <span className="text-xs text-[var(--ink-secondary)]">
                  Durasi Digunakan
                </span>
                <p className="tabular-nums text-lg font-medium text-[var(--ink-primary)]">
                  {formatDurationUsed(summary.startedAt, summary.completedAt)}{" "}
                  <span className="text-xs font-normal text-[var(--ink-secondary)]">
                    dari {durationMinutes} menit
                  </span>
                </p>
              </div>
            </div>

            <p className="max-w-2xl text-xs text-[var(--ink-secondary)]">
              Catatan: Hasil ini merupakan evaluasi simulasi latihan, bukan jaminan
              kelulusan resmi CPNS. Pada seleksi resmi (PermenPANRB 18/2026),
              kelulusan ke tahap SKB juga bergantung pada pemeringkatan maksimal 3×
              kebutuhan formasi (urutan prioritas seri: TKP → TIU → TWK).
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col">
            <Link
              to={`/riwayat/${summary.attemptId}/pembahasan`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>Lihat Pembahasan Soal</span>
            </Link>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={pdfDownloading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--ink-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] disabled:opacity-60"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>
                {pdfDownloading ? "Menyiapkan PDF…" : "Unduh Ringkasan PDF"}
              </span>
            </button>
          </div>
        </div>

        {pdfError && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[var(--danger-accent)]/30 bg-[var(--danger-tint)] px-3.5 py-2.5 text-sm text-[var(--danger-accent)]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{pdfError}</span>
            </span>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="shrink-0 font-semibold underline"
            >
              Coba Lagi
            </button>
          </div>
        )}
      </section>

      {/* Section breakdown */}
      <section aria-labelledby="section-breakdown-heading" className="space-y-3">
        <h2
          id="section-breakdown-heading"
          className="text-lg font-semibold text-[var(--ink-primary)]"
        >
          Rincian per Bagian
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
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
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--ink-primary)]">
                      {sec.section}
                    </h3>
                    <p className="text-xs text-[var(--ink-secondary)]">
                      {SECTION_LABELS[sec.section]}
                    </p>
                  </div>
                  {sec.thresholdMet === true && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--success-accent)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Memenuhi</span>
                    </span>
                  )}
                  {sec.thresholdMet === false && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--danger-accent)]">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Belum</span>
                    </span>
                  )}
                </div>

                <p className="mt-3 tabular-nums text-2xl font-bold text-[var(--ink-primary)]">
                  {sec.score}{" "}
                  <span className="text-sm font-normal text-[var(--ink-secondary)]">
                    / {sec.maxScore}
                  </span>
                </p>

                {/* Progress bar with threshold tick */}
                <div className="relative mt-3 h-2.5 w-full rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className={`h-full rounded-full ${
                      sec.thresholdMet === false
                        ? "bg-[var(--danger-accent)]"
                        : "bg-[var(--brand-primary)]"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                  {thresholdPct !== null && (
                    <div
                      title={`Ambang batas: ${sec.threshold}`}
                      className="absolute -top-1 h-4.5 w-0.5 bg-[var(--ink-primary)]"
                      style={{ left: `${thresholdPct}%` }}
                    />
                  )}
                </div>

                <div className="mt-2.5 flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                  <span>
                    Ambang batas:{" "}
                    <strong className="tabular-nums font-medium text-[var(--ink-primary)]">
                      {sec.threshold !== null ? sec.threshold : "Tidak berlaku"}
                    </strong>
                  </span>
                  {delta !== null && (
                    <span
                      className={`tabular-nums font-medium ${
                        delta >= 0
                          ? "text-[var(--success-accent)]"
                          : "text-[var(--danger-accent)]"
                      }`}
                    >
                      {delta >= 0 ? `+${delta}` : delta} poin
                    </span>
                  )}
                </div>

                <div className="mt-3 border-t border-[var(--border-default)]/60 pt-3 text-xs text-[var(--ink-secondary)]">
                  {sec.section === "TKP" ? (
                    <p className="tabular-nums">
                      Terjawab: <strong className="text-[var(--ink-primary)]">{sec.answeredCount}</strong> ·
                      Kosong: <strong className="text-[var(--ink-primary)]">{sec.blankCount}</strong>{" "}
                      <span className="block pt-0.5">(Penilaian berbobot 1–5 per opsi)</span>
                    </p>
                  ) : (
                    <p className="tabular-nums">
                      Benar: <strong className="text-[var(--ink-primary)]">{sec.correctCount ?? 0}</strong> ·
                      Salah: <strong className="text-[var(--ink-primary)]">{sec.wrongCount ?? 0}</strong> ·
                      Kosong: <strong className="text-[var(--ink-primary)]">{sec.blankCount}</strong>
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Quick filter jumps into Pembahasan */}
      <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-base font-semibold text-[var(--ink-primary)]">
          Tinjauan Cepat Pembahasan
        </h2>
        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
          Langsung buka daftar soal tertentu untuk mempelajari kunci, bobot opsi
          TKP, dan penjelasannya.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to={`/riwayat/${summary.attemptId}/pembahasan`}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[var(--border-default)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
          >
            Semua Soal
          </Link>
          <Link
            to={`/riwayat/${summary.attemptId}/pembahasan?status=perlu_tinjau`}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[var(--border-default)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
          >
            Salah / Belum Maksimal
          </Link>
          <Link
            to={`/riwayat/${summary.attemptId}/pembahasan?status=kosong`}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[var(--border-default)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
          >
            Belum Dijawab
          </Link>
          <Link
            to={`/riwayat/${summary.attemptId}/pembahasan?status=ditandai`}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[var(--border-default)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
          >
            Ditandai Saat Tryout
          </Link>
        </div>
      </section>
    </div>
  );
}
