import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, redirect } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Download,
  Eraser,
  Flag,
  HelpCircle,
  Info,
  LogIn,
  RotateCcw,
} from "lucide-react";
import type { Route } from "./+types/tryout.tamu";
import { ImageLightbox } from "~/components/ImageLightbox";
import { RichMathText } from "~/components/RichMathText";
import { getUrgencyTier } from "~/features/attempt/attemptReducer";
import { AnswerOptionList } from "~/features/attempt/components/AnswerOptionList";
import { ConfirmSubmitModal } from "~/features/attempt/components/ConfirmSubmitModal";
import {
  CountdownTimer,
  TimerAnnouncer,
} from "~/features/attempt/components/CountdownTimer";
import { KeyboardShortcutsDialog } from "~/features/attempt/components/KeyboardShortcutsDialog";
import {
  QuestionNavigator,
  QuestionNavigatorSheet,
  type NavigatorTile,
} from "~/features/attempt/components/QuestionNavigator";
import { QuestionStimulus } from "~/features/attempt/components/QuestionStimulus";
import { SECTION_LABELS } from "~/features/attempt/format";
import type { ActiveAttemptView } from "~/features/attempt/types";

type OptionKey = "A" | "B" | "C" | "D" | "E";
import { isGuestRequest } from "~/lib/guest.server";
import type {
  ResultSummary,
  ReviewItem,
  ReviewResponse,
} from "~/services/results.server";

export function meta() {
  return [{ title: "Pratinjau Tryout Mode Tamu · TryoutCPNS" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  if (!isGuestRequest(request)) {
    throw redirect("/masuk?next=%2Fpaket");
  }
  return { ok: true };
}

interface StoredGuestSession {
  guestToken: string;
  attempt: ActiveAttemptView;
}

interface LocalGuestAnswer {
  selectedOptionKey: OptionKey | null;
  isFlagged: boolean;
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return type !== "radio" && type !== "checkbox" && type !== "button";
  }
  return false;
}

const guestActionBtn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50";
const guestPrimaryBtn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:opacity-50";

export default function GuestTryoutPage() {
  const [session, setSession] = useState<StoredGuestSession | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Ephemeral in-memory answers ONLY (never written to DB or localStorage)
  const [answers, setAnswers] = useState<Record<string, LocalGuestAnswer>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState(0);

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Ephemeral post-finish state (Results + Pembahasan in memory)
  const [viewMode, setViewMode] = useState<"exam" | "results" | "review">(
    "exam"
  );
  const [graded, setGraded] = useState<{
    summary: ResultSummary;
    review: ReviewResponse;
    reason: "MANUAL" | "TIME_EXPIRED";
  } | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  // Review filters
  const [reviewSection, setReviewSection] = useState<
    "ALL" | "TWK" | "TIU" | "TKP"
  >("ALL");
  const [reviewStatus, setReviewStatus] = useState<
    "all" | "needs_review" | "correct" | "blank" | "flagged"
  >("all");
  const [reviewIdx, setReviewIdx] = useState(0);

  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const firstRenderRef = useRef(true);
  const autoSubmittedRef = useRef(false);

  // Read one-time ephemeral session payload from sessionStorage & immediately remove it
  // so reloading the page truly does NOT restore guest progress!
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("tryoutcpns:guest:session");
      if (raw) {
        const parsed = JSON.parse(raw) as StoredGuestSession;
        if (parsed?.guestToken && parsed?.attempt?.items?.length > 0) {
          setSession(parsed);
          const initRemaining = Math.max(
            0,
            new Date(parsed.attempt.deadlineAt).getTime() -
              new Date(parsed.attempt.serverNow).getTime()
          );
          setRemainingMs(initRemaining);
        }
        sessionStorage.removeItem("tryoutcpns:guest:session");
      }
    } catch {
      // ignore malformed storage
    } finally {
      setHydrated(true);
    }
  }, []);

  const items = session?.attempt.items ?? [];
  const currentItem = items[currentIndex] ?? null;

  // Build payload for /api/guest/grade & /api/guest/pdf
  const buildAnswersPayload = useCallback(() => {
    return items.map((item) => {
      const entry = answers[item.id];
      return {
        questionId: item.id,
        selectedOptionKey: entry?.selectedOptionKey ?? null,
        isFlagged: entry?.isFlagged ?? false,
      };
    });
  }, [items, answers]);

  const finishGuestAttempt = useCallback(
    async (reason: "MANUAL" | "TIME_EXPIRED") => {
      if (!session || submitting || graded) return;
      setSubmitting(true);
      setSubmitError(null);
      try {
        const res = await fetch("/api/guest/grade", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guestToken: session.guestToken,
            reason,
            answers: buildAnswersPayload(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setSubmitError(
            data?.error?.message ?? "Gagal menilai pratinjau. Silakan coba lagi."
          );
          setSubmitting(false);
          return;
        }
        setGraded({ summary: data.summary, review: data.review, reason });
        setConfirmOpen(false);
        setViewMode("results");
      } catch {
        setSubmitError("Koneksi terputus saat menilai jawaban. Coba lagi.");
      } finally {
        setSubmitting(false);
      }
    },
    [session, submitting, graded, buildAnswersPayload]
  );

  // Monotonic countdown timer while exam is active
  useEffect(() => {
    if (!session || viewMode !== "exam") return;
    const deadlineMs = new Date(session.attempt.deadlineAt).getTime();
    const anchorServerMs = new Date(session.attempt.serverNow).getTime();
    const anchorPerf = performance.now();

    const tick = () => {
      const nextRemaining = Math.max(
        0,
        deadlineMs - (anchorServerMs + (performance.now() - anchorPerf))
      );
      setRemainingMs(nextRemaining);
      if (nextRemaining === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void finishGuestAttempt("TIME_EXPIRED");
      }
    };

    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [session, viewMode, finishGuestAttempt]);

  // Warn before reload/close while guest exam or ephemeral results are open
  useEffect(() => {
    if (!session) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [session]);

  // Focus question heading on navigation
  useEffect(() => {
    if (viewMode !== "exam") return;
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [currentIndex, viewMode]);

  const selectOption = useCallback((questionId: string, key: OptionKey | null) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        selectedOptionKey: key,
        isFlagged: prev[questionId]?.isFlagged ?? false,
      },
    }));
  }, []);

  const toggleFlag = useCallback((questionId: string) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        selectedOptionKey: prev[questionId]?.selectedOptionKey ?? null,
        isFlagged: !(prev[questionId]?.isFlagged ?? false),
      },
    }));
  }, []);

  // Keyboard shortcuts during exam
  useEffect(() => {
    if (viewMode !== "exam" || !currentItem || submitting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (confirmOpen || shortcutsOpen || sheetOpen) {
        if (e.key === "Escape") {
          setConfirmOpen(false);
          setShortcutsOpen(false);
          setSheetOpen(false);
        }
        return;
      }
      if (isTextEntry(e.target)) return;

      const upper = e.key.toUpperCase();
      if (upper === "?") {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      const optionMap: Record<string, OptionKey> = {
        A: "A",
        B: "B",
        C: "C",
        D: "D",
        E: "E",
        "1": "A",
        "2": "B",
        "3": "C",
        "4": "D",
        "5": "E",
      };
      if (optionMap[upper]) {
        e.preventDefault();
        selectOption(currentItem.id, optionMap[upper]);
        return;
      }
      if (e.key === "Backspace" || e.key === "0") {
        e.preventDefault();
        selectOption(currentItem.id, null);
        return;
      }
      if (upper === "F") {
        e.preventDefault();
        toggleFlag(currentItem.id);
        return;
      }
      if (e.key === "ArrowRight" || upper === "N") {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(items.length - 1, i + 1));
        return;
      }
      if (e.key === "ArrowLeft" || upper === "P") {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    viewMode,
    currentItem,
    submitting,
    confirmOpen,
    shortcutsOpen,
    sheetOpen,
    items.length,
    selectOption,
    toggleFlag,
  ]);

  const tiles: NavigatorTile[] = useMemo(
    () =>
      items.map((item, idx) => ({
        questionId: item.id,
        number: idx + 1,
        section: item.section,
        answered: (answers[item.id]?.selectedOptionKey ?? null) !== null,
        flagged: answers[item.id]?.isFlagged ?? false,
      })),
    [items, answers]
  );

  const answeredCount = tiles.filter((t) => t.answered).length;
  const unansweredCount = tiles.length - answeredCount;
  const flaggedCount = tiles.filter((t) => t.flagged).length;

  const filteredReviewItems: ReviewItem[] = useMemo(() => {
    if (!graded) return [];
    return graded.review.items.filter((item) => {
      if (reviewSection !== "ALL" && item.section !== reviewSection) {
        return false;
      }
      if (reviewStatus === "blank") return item.selectedOptionKey === null;
      if (reviewStatus === "flagged") return item.isFlagged;
      if (reviewStatus === "correct")
        return item.selectedOptionKey !== null && item.awardedPoints === item.maxPoints;
      if (reviewStatus === "needs_review")
        return item.selectedOptionKey === null || item.awardedPoints < item.maxPoints;
      return true;
    });
  }, [graded, reviewSection, reviewStatus]);

  useEffect(() => {
    setReviewIdx(0);
  }, [reviewSection, reviewStatus]);

  const handleDownloadPdf = async () => {
    if (!session || !graded || pdfDownloading) return;
    setPdfError(null);
    setPdfDownloading(true);
    try {
      const res = await fetch("/api/guest/pdf", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guestToken: session.guestToken,
          reason: graded.reason,
          answers: buildAnswersPayload(),
        }),
      });
      if (!res.ok) {
        setPdfError("Gagal membuat PDF pratinjau. Silakan coba lagi.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "hasil-pratinjau-tamu.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setPdfError("Koneksi terputus saat mengunduh PDF.");
    } finally {
      setPdfDownloading(false);
    }
  };

  if (!hydrated) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-6">
        <p className="text-sm text-[var(--ink-secondary)]">
          Memuat pratinjau Mode Tamu…
        </p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center p-6 text-center">
        <div className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xs sm:p-8">
          <span className="inline-flex rounded-md bg-[var(--flag-tint)] px-3 py-1 text-xs font-medium text-[var(--flag-accent)]">
            Sesi Tamu Tidak Tersimpan
          </span>
          <h1 className="mt-3 font-editorial text-xl font-bold text-[var(--ink-primary)]">
            Pratinjau Mode Tamu telah berakhir
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Pada Mode Tamu, progres tidak disimpan saat halaman dimuat ulang atau
            ditutup. Mulai ulang pratinjau 15 soal atau masuk untuk mengerjakan
            paket lengkap 110 soal dengan simpan otomatis.
          </p>
          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              to="/paket"
              className={guestPrimaryBtn}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Mulai Pratinjau Lagi</span>
            </Link>
            <Link
              to="/masuk"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Masuk dengan Google</span>
            </Link>
          </div>
        </div>
      </main>
    );
  }

  // ---- VIEW 2: EPHEMERAL RESULTS ----
  if (viewMode === "results" && graded) {
    const { summary } = graded;
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
        <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link
              to="/paket"
              className="font-editorial text-lg font-bold text-[var(--brand-navy)]"
            >
              TryoutCPNS
            </Link>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-[var(--flag-tint)] px-2.5 py-1 text-xs font-medium text-[var(--flag-accent)]">
                Mode Tamu · Tidak Tersimpan
              </span>
              <Link to="/masuk" className={guestPrimaryBtn}>
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Masuk</span>
              </Link>
            </div>
          </div>
        </header>

        <div className="border-b border-[var(--flag-accent)]/30 bg-[var(--flag-tint)]">
          <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="flex items-start gap-2 text-sm text-[var(--flag-accent)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Mode Tamu · Progres tidak disimpan. Hasil pratinjau ini hilang
                saat tab ditutup. Masuk untuk paket penuh 110 soal dan riwayat
                lintas perangkat.
              </span>
            </p>
            <Link
              to="/masuk"
              className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-terracotta)] px-4 text-sm font-semibold text-white hover:opacity-90"
            >
              Masuk untuk 110 soal
            </Link>
          </div>
        </div>

        <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
          <header className="space-y-1">
            <h1 className="font-editorial text-2xl font-bold tracking-tight">
              Hasil Pratinjau · {summary.packageTitle}
            </h1>
            <p className="text-xs text-[var(--ink-secondary)]">
              Aturan referensi: {summary.regulationCode} · Penyelesaian:{" "}
              {summary.finishReason === "TIME_EXPIRED"
                ? "Otomatis saat waktu habis"
                : "Dikumpulkan peserta"}
            </p>
          </header>

          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-3">
                <div className="inline-flex items-start gap-2 rounded-lg bg-[var(--bg-subtle)] px-3.5 py-2 text-sm font-medium text-[var(--ink-primary)]">
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                  <span>{summary.ruleNote}</span>
                </div>

                <div>
                  <span className="text-xs text-[var(--ink-secondary)]">
                    Skor Pratinjau Total
                  </span>
                  <p className="tabular-nums text-3xl font-bold text-[var(--brand-navy)]">
                    {summary.totalScore}{" "}
                    <span className="text-base font-normal text-[var(--ink-secondary)]">
                      / {summary.maxTotalScore}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col">
                <button
                  type="button"
                  onClick={() => setViewMode("review")}
                  className={guestPrimaryBtn}
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Lihat Pembahasan ({graded.review.items.length} Soal)</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={pdfDownloading}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {pdfDownloading ? "Menyiapkan PDF…" : "Unduh Ringkasan PDF"}
                  </span>
                </button>
              </div>
            </div>

            {pdfError && (
              <p
                role="alert"
                className="mt-3 flex items-center gap-1.5 text-sm text-[var(--danger-accent)]"
              >
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <span>{pdfError}</span>
              </p>
            )}
          </section>

          <section className="grid gap-4 md:grid-cols-3">
            {summary.sections.map((sec) => {
              const pct =
                sec.maxScore > 0
                  ? Math.min(100, Math.round((sec.score / sec.maxScore) * 100))
                  : 0;
              return (
                <article
                  key={sec.section}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5"
                >
                  <h2 className="text-base font-semibold">{sec.section}</h2>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    {SECTION_LABELS[sec.section]}
                  </p>
                  <p className="mt-3 tabular-nums text-2xl font-bold">
                    {sec.score}{" "}
                    <span className="text-sm font-normal text-[var(--ink-secondary)]">
                      / {sec.maxScore}
                    </span>
                  </p>
                  <div className="mt-3 h-2 w-full rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--brand-primary)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="mt-3 tabular-nums text-xs text-[var(--ink-secondary)]">
                    {sec.section === "TKP"
                      ? `Terjawab: ${sec.answeredCount} · Kosong: ${sec.blankCount} (bobot 1 sampai 5)`
                      : `Benar: ${sec.correctCount ?? 0} · Salah: ${sec.wrongCount ?? 0} · Kosong: ${sec.blankCount}`}
                  </p>
                </article>
              );
            })}
          </section>
        </main>
      </div>
    );
  }

  // ---- VIEW 3: EPHEMERAL PEMBAHASAN ----
  if (viewMode === "review" && graded) {
    const activeReview = filteredReviewItems[reviewIdx] ?? null;
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
        <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <button
              type="button"
              onClick={() => setViewMode("results")}
              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--brand-primary)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Kembali ke Hasil</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={pdfDownloading}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unduh PDF</span>
              </button>
              <Link
                to="/masuk"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 text-xs font-semibold text-white hover:bg-[var(--brand-hover)]"
              >
                <span>Masuk</span>
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-editorial text-xl font-bold">
              Pembahasan Pratinjau Mode Tamu ({graded.review.items.length} Soal)
            </h1>
            <div
              role="group"
              aria-label="Filter bagian pratinjau"
              className="flex gap-4 border-b border-[var(--border-default)]"
            >
              {(["ALL", "TWK", "TIU", "TKP"] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={reviewSection === sec}
                  onClick={() => setReviewSection(sec)}
                  className={`-mb-px border-b-2 pb-2 text-sm font-semibold ${
                    reviewSection === sec
                      ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                      : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {sec === "ALL" ? "Semua Bagian" : sec}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "Semua"],
                ["needs_review", "Perlu ditinjau"],
                ["correct", "Skor maksimal"],
                ["blank", "Kosong"],
                ["flagged", "Ditandai"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={reviewStatus === val}
                onClick={() => setReviewStatus(val)}
                className={`min-h-9 rounded-md px-3 text-xs font-medium ${
                  reviewStatus === val
                    ? "border border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                    : "border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {!activeReview ? (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              Tidak ada soal yang cocok dengan filter ini.
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
              <article className="space-y-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-default)] pb-2">
                  <h2 className="text-sm font-semibold">
                    Soal {activeReview.position}
                  </h2>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    {activeReview.section} · {activeReview.subtopicLabel}
                  </p>
                </div>

                <div className="max-w-[68ch] text-base leading-relaxed">
                  <RichMathText
                    text={activeReview.stem}
                    mathFormat={activeReview.mathFormat}
                  />
                </div>

                {Array.isArray(activeReview.stemImages) &&
                  activeReview.stemImages.length > 0 && (
                    <div className="space-y-3">
                      {(
                        activeReview.stemImages as Array<{
                          assetId: string;
                          altText: string;
                          caption?: string | null;
                        }>
                      ).map((img) => (
                        <ImageLightbox
                          key={img.assetId}
                          assetId={img.assetId}
                          altText={img.altText}
                          caption={img.caption}
                        />
                      ))}
                    </div>
                  )}

                <ul
                  aria-label={`Pilihan jawaban soal ${activeReview.position}`}
                  className="space-y-2.5"
                >
                  {activeReview.options.map((opt) => {
                    const isSelected = activeReview.selectedOptionKey === opt.key;
                    const isBest = opt.key === activeReview.bestOptionKey;
                    const isTkp = activeReview.section === "TKP";

                    let rowClass =
                      "border-[var(--border-default)] bg-[var(--bg-surface)]";
                    let scoreClass = "text-[var(--ink-secondary)]";
                    if (isBest) {
                      rowClass =
                        "border-[var(--success-accent)] bg-[var(--success-tint)]";
                      scoreClass = "text-[var(--success-accent)]";
                    } else if (isSelected && isTkp) {
                      rowClass =
                        "border-[var(--brand-primary)] bg-[var(--brand-tint)]";
                      scoreClass = "text-[var(--brand-primary)]";
                    } else if (isSelected) {
                      rowClass =
                        "border-[var(--danger-accent)] bg-[var(--danger-tint)]";
                      scoreClass = "text-[var(--danger-accent)]";
                    }

                    return (
                      <li
                        key={opt.key}
                        className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border-2 px-3.5 py-3 text-sm ${rowClass}`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <span
                            aria-hidden="true"
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-xs font-semibold ${
                              isSelected && (isTkp || isBest)
                                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                                : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
                            }`}
                          >
                            {opt.key}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <RichMathText
                              text={opt.text}
                              mathFormat={activeReview.mathFormat}
                            />
                            <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
                              {isBest && (
                                <span className="text-[var(--success-accent)]">
                                  ✓ Skor Tertinggi
                                </span>
                              )}
                              {isSelected && (
                                <span
                                  className={
                                    isTkp || isBest
                                      ? "text-[var(--brand-primary)]"
                                      : "text-[var(--danger-accent)]"
                                  }
                                >
                                  {isTkp || isBest
                                    ? "✓ Pilihan Anda"
                                    : "✗ Jawaban Anda"}
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                        {isTkp && (
                          <span
                            className={`shrink-0 text-sm font-semibold tabular-nums ${scoreClass}`}
                          >
                            +{opt.points} poin
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <section
                  aria-label="Pembahasan"
                  className="space-y-3 rounded-lg border-l-[3px] border-l-[var(--brand-primary)] bg-[var(--bg-subtle)] p-4"
                >
                  <h3 className="font-editorial text-base font-bold text-[var(--brand-navy)]">
                    Pembahasan
                  </h3>
                  <p className="font-medium leading-relaxed text-[var(--ink-primary)]">
                    <RichMathText
                      text={activeReview.explanation.summary}
                      mathFormat={activeReview.mathFormat}
                    />
                  </p>
                  {activeReview.explanation.rationale && (
                    <p className="text-sm leading-relaxed text-[var(--ink-primary)]">
                      <RichMathText
                        text={activeReview.explanation.rationale}
                        mathFormat={activeReview.mathFormat}
                      />
                    </p>
                  )}
                  {activeReview.explanation.optionRationales && (
                    <dl className="mt-2 space-y-1.5 border-t border-[var(--border-default)] pt-3 text-xs">
                      {Object.entries(
                        activeReview.explanation.optionRationales
                      ).map(([k, desc]) => (
                        <div key={k} className="flex gap-2">
                          <dt className="font-semibold text-[var(--ink-primary)]">
                            {k}:
                          </dt>
                          <dd className="text-[var(--ink-secondary)]">{desc}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={reviewIdx === 0}
                    onClick={() => setReviewIdx((i) => Math.max(0, i - 1))}
                    className={guestActionBtn}
                  >
                    <span>Sebelumnya</span>
                  </button>
                  <span className="tabular-nums text-xs text-[var(--ink-secondary)]">
                    {reviewIdx + 1} / {filteredReviewItems.length}
                  </span>
                  <button
                    type="button"
                    disabled={reviewIdx >= filteredReviewItems.length - 1}
                    onClick={() =>
                      setReviewIdx((i) =>
                        Math.min(filteredReviewItems.length - 1, i + 1)
                      )
                    }
                    className={guestPrimaryBtn}
                  >
                    <span>Selanjutnya</span>
                  </button>
                </div>
              </article>

              <aside className="h-fit rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <h2 className="font-editorial text-sm font-bold text-[var(--brand-navy)]">
                  Navigator pembahasan
                </h2>
                <div className="mt-3 grid grid-cols-5 gap-2">
                  {filteredReviewItems.map((it, i) => {
                    const active = i === reviewIdx;
                    return (
                      <button
                        key={it.questionId}
                        type="button"
                        onClick={() => setReviewIdx(i)}
                        aria-current={active ? "step" : undefined}
                        aria-label={`Soal ${it.position}, ${it.section}`}
                        className={`flex h-10 items-center justify-center rounded-md border text-xs font-semibold tabular-nums ${
                          active
                            ? "border-2 border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-navy)]"
                            : it.selectedOptionKey === null
                              ? "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]"
                              : it.awardedPoints === it.maxPoints
                                ? "border-[var(--success-accent)] bg-[var(--success-tint)] text-[var(--ink-primary)]"
                                : "border-[var(--flag-accent)] bg-[var(--flag-tint)] text-[var(--flag-accent)]"
                        }`}
                      >
                        {it.position}
                      </button>
                    );
                  })}
                </div>
              </aside>
            </div>
          )}
        </main>
      </div>
    );
  }

  // ---- VIEW 1: ACTIVE GUEST EXAM ----
  const tier = getUrgencyTier(remainingMs);
  const currentAnswer = currentItem ? answers[currentItem.id] : undefined;
  const selectedKey = currentAnswer?.selectedOptionKey ?? null;
  const isFlagged = currentAnswer?.isFlagged ?? false;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <TimerAnnouncer remainingMs={remainingMs} />

      <header className="sticky top-0 z-30 border-b border-b-[var(--border-default)] border-t-[3px] border-t-[var(--brand-navy)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-3 px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="shrink-0 font-editorial text-base font-bold text-[var(--brand-navy)]">
              TryoutCPNS
            </span>
            <span
              className="hidden truncate text-sm text-[var(--ink-secondary)] sm:inline"
              title={session.attempt.packageTitle}
            >
              {session.attempt.packageTitle}
            </span>
            {currentItem && (
              <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--brand-navy)] lg:hidden">
                {currentItem.section} {currentIndex + 1}/{items.length}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <CountdownTimer
              layout="compact"
              remainingMs={remainingMs}
              tier={tier}
              deadlineAt={session.attempt.deadlineAt}
              className="lg:hidden"
            />
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] lg:hidden"
            >
              Daftar
            </button>
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Pintasan papan ketik"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-strong)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className="border-b border-[var(--flag-accent)]/30 bg-[var(--flag-tint)]">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-6">
          <p className="text-sm font-medium text-[var(--flag-accent)]">
            Mode Tamu · Progres tidak disimpan
          </p>
          <Link
            to="/masuk"
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-terracotta)] px-4 text-sm font-semibold text-white hover:opacity-90"
          >
            Masuk untuk 110 soal
          </Link>
        </div>
      </div>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-5 pb-24 lg:px-6 lg:pb-10">
        {submitError && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--danger-accent)] bg-[var(--danger-tint)] px-4 py-3 text-sm text-[var(--danger-accent)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-4">
            {currentItem && (
              <article className="space-y-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6">
                <QuestionStimulus
                  item={currentItem}
                  number={currentIndex + 1}
                  total={items.length}
                  isFlagged={isFlagged}
                  headingRef={headingRef}
                />

                <AnswerOptionList
                  item={currentItem}
                  selectedKey={selectedKey}
                  disabled={submitting}
                  onSelect={(optKey) =>
                    selectOption(currentItem.id, optKey as OptionKey)
                  }
                />
              </article>
            )}

            {/* Desktop bottom controls */}
            {currentItem && (
              <div className="hidden items-center justify-between gap-3 lg:flex">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    className={guestActionBtn}
                  >
                    <span>Sebelumnya</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={isFlagged}
                    onClick={() => toggleFlag(currentItem.id)}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 text-sm font-medium ${
                      isFlagged
                        ? "border-[var(--flag-accent)] bg-[var(--flag-tint)] text-[var(--flag-accent)]"
                        : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <Flag className="h-4 w-4" aria-hidden="true" />
                    <span>{isFlagged ? "Ditandai" : "Tandai untuk ditinjau"}</span>
                  </button>

                  {selectedKey !== null && (
                    <button
                      type="button"
                      onClick={() => selectOption(currentItem.id, null)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <Eraser className="h-4 w-4" aria-hidden="true" />
                      <span>Hapus pilihan</span>
                    </button>
                  )}
                </div>

                {currentIndex < items.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex((i) => Math.min(items.length - 1, i + 1))
                    }
                    className={guestPrimaryBtn}
                  >
                    <span>Selanjutnya</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    className={guestPrimaryBtn}
                  >
                    <span>Selesaikan Pratinjau</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Desktop sticky rail */}
          <aside className="hidden lg:block" data-nav-rail>
            <div className="sticky top-20 space-y-4">
              <CountdownTimer
                layout="card"
                remainingMs={remainingMs}
                tier={tier}
                deadlineAt={session.attempt.deadlineAt}
              />
              <QuestionNavigator
                tiles={tiles}
                currentId={currentItem?.id ?? null}
                onSelect={(qId) => {
                  const idx = items.findIndex((it) => it.id === qId);
                  if (idx !== -1) setCurrentIndex(idx);
                }}
                onFinish={() => setConfirmOpen(true)}
              />
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile sticky bottom navigation bar */}
      {currentItem && (
        <nav
          aria-label="Navigasi soal cepat"
          className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center gap-2 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-3 lg:hidden"
        >
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
            className={`${guestActionBtn} flex-1 px-2`}
          >
            Prev
          </button>
          <button
            type="button"
            aria-pressed={isFlagged}
            onClick={() => toggleFlag(currentItem.id)}
            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-sm font-medium ${
              isFlagged
                ? "border-[var(--flag-accent)] bg-[var(--flag-tint)] text-[var(--flag-accent)]"
                : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
            }`}
          >
            <Flag className="h-4 w-4" aria-hidden="true" />
            <span>Tandai</span>
          </button>
          {currentIndex < items.length - 1 ? (
            <button
              type="button"
              onClick={() =>
                setCurrentIndex((i) => Math.min(items.length - 1, i + 1))
              }
              className={`${guestPrimaryBtn} flex-1 px-2`}
            >
              <span>Next</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className={`${guestPrimaryBtn} flex-1 px-2`}
            >
              <span>Selesai</span>
            </button>
          )}
        </nav>
      )}

      <QuestionNavigatorSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        tiles={tiles}
        currentId={currentItem?.id ?? null}
        onSelect={(qId) => {
          const idx = items.findIndex((it) => it.id === qId);
          if (idx !== -1) setCurrentIndex(idx);
          setSheetOpen(false);
        }}
        onFinish={() => {
          setSheetOpen(false);
          setConfirmOpen(true);
        }}
      />

      <ConfirmSubmitModal
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        totalCount={items.length}
        answeredCount={answeredCount}
        unansweredCount={unansweredCount}
        flaggedCount={flaggedCount}
        remainingMs={remainingMs}
        pendingCount={0}
        isOnline={true}
        submitting={submitting}
        errorMessage={submitError}
        onJumpUnanswered={() => {
          const idx = tiles.findIndex((t) => !t.answered);
          if (idx !== -1) setCurrentIndex(idx);
          setConfirmOpen(false);
        }}
        onJumpFlagged={() => {
          const idx = tiles.findIndex((t) => t.flagged);
          if (idx !== -1) setCurrentIndex(idx);
          setConfirmOpen(false);
        }}
        onConfirm={() => void finishGuestAttempt("MANUAL")}
      />

      <KeyboardShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
      />
    </div>
  );
}