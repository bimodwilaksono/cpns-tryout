import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { redirect, useNavigate } from "react-router";
import { Eraser, Flag } from "lucide-react";
import type { Route } from "./+types/tryout.$attemptId";
import { getDb } from "~/db";
import { markSupportInvite } from "~/lib/support-invite";
import { requirePageUser } from "~/lib/session.server";
import { getAttemptById } from "~/services/attempts.server";
import { ServiceError } from "~/services/errors.server";
import { useAttemptController } from "~/features/attempt/useAttemptController";
import { AttemptTopBar } from "~/features/attempt/components/AttemptTopBar";
import {
  CountdownTimer,
  TimerAnnouncer,
} from "~/features/attempt/components/CountdownTimer";
import { StatusBanner } from "~/features/attempt/components/StatusBanner";
import { QuestionStimulus } from "~/features/attempt/components/QuestionStimulus";
import { AnswerOptionList } from "~/features/attempt/components/AnswerOptionList";
import {
  QuestionNavigator,
  QuestionNavigatorSheet,
  type NavigatorTile,
} from "~/features/attempt/components/QuestionNavigator";
import { ConfirmSubmitModal } from "~/features/attempt/components/ConfirmSubmitModal";
import { KeyboardShortcutsDialog } from "~/features/attempt/components/KeyboardShortcutsDialog";
import type {
  AttemptCompletionInfo,
  AttemptView,
  SaveStatus,
} from "~/features/attempt/types";

export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await requirePageUser(request);
  const attemptId = params.attemptId;
  if (!attemptId) {
    throw new Response("Sesi tryout tidak ditemukan.", { status: 404 });
  }

  let attempt: AttemptView;
  try {
    attempt = await getAttemptById(getDb(), { userId: user.id, attemptId });
  } catch (err) {
    if (err instanceof ServiceError && err.status === 404) {
      throw new Response("Sesi tryout tidak ditemukan.", { status: 404 });
    }
    throw err;
  }

  if (attempt.state === "COMPLETED") {
    throw redirect("/riwayat/" + attempt.id + "/hasil");
  }

  return { userId: user.id, initialAttempt: attempt };
}

export function meta() {
  return [{ title: "Pengerjaan Tryout · TryoutCPNS" }];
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

function examStatusNote(saveStatus: SaveStatus, answered: boolean): string {
  const base = answered ? "Dijawab" : "Belum dijawab";
  switch (saveStatus) {
    case "saved":
      return `${base}, tersimpan otomatis`;
    case "saving":
      return "Menyimpan…";
    case "offline_queued":
      return `${base}, antre kirim`;
    case "reconnecting":
      return "Menyambungkan ulang…";
    case "error":
      return `${base}, gagal tersimpan`;
    case "conflict":
      return "Jawaban perlu dicek";
    default:
      return base;
  }
}

export default function TryoutAttemptPage({ loaderData }: Route.ComponentProps) {
  const { userId, initialAttempt: loaderAttempt } = loaderData;
  const navigate = useNavigate();
  // Keep the SSR snapshot stable so loader revalidation never resets local edits.
  const [initialAttempt] = useState(loaderAttempt);

  const handleCompleted = useCallback(
    (_completion: AttemptCompletionInfo) => {
      navigate(`/riwayat/${initialAttempt.id}/hasil`, {
        replace: true,
        state: { supportInvite: markSupportInvite(initialAttempt.id) },
      });
    },
    [navigate, initialAttempt.id]
  );

  const ctrl = useAttemptController({
    attemptId: initialAttempt.id,
    userId,
    initialAttempt,
    onCompleted: handleCompleted,
  });
  const { state } = ctrl;
  const attempt = state.attempt;

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const firstRender = useRef(true);

  // Re-anchor the monotonic clock once after hydration (SSR snapshot is older).
  const refreshRef = useRef(ctrl.refreshAuthoritativeState);
  refreshRef.current = ctrl.refreshAuthoritativeState;
  useEffect(() => {
    void refreshRef.current();
  }, []);

  // Poll while expiry confirmation is pending.
  useEffect(() => {
    if (state.lifecycle !== "confirming_expiry" || !state.isOnline) return;
    const id = window.setInterval(() => void refreshRef.current(), 4000);
    return () => window.clearInterval(id);
  }, [state.lifecycle, state.isOnline]);

  // Warn on browser leave while active.
  useEffect(() => {
    if (state.lifecycle === "completed") return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [state.lifecycle]);

  const items = attempt?.items ?? [];
  const total = items.length;
  const currentIndex = Math.max(
    0,
    items.findIndex((i) => i.id === state.currentQuestionId)
  );
  const currentItem = items[currentIndex] ?? null;
  const currentEdit = currentItem ? state.itemsById[currentItem.id] : undefined;

  const locked =
    state.lifecycle !== "active" ||
    !state.isLeaderTab ||
    state.sessionExpired ||
    (currentEdit?.conflict ?? null) !== null;

  const tiles: NavigatorTile[] = useMemo(
    () =>
      items.map((item, idx) => {
        const edit = state.itemsById[item.id];
        return {
          questionId: item.id,
          number: idx + 1,
          section: item.section,
          answered: (edit?.localOptionKey ?? item.selectedOptionKey) !== null,
          flagged: edit?.localFlagged ?? item.isFlagged,
        };
      }),
    [items, state.itemsById]
  );

  const numberByQuestionId = useMemo(() => {
    const map: Record<string, number> = {};
    tiles.forEach((t) => {
      map[t.questionId] = t.number;
    });
    return map;
  }, [tiles]);

  const answeredCount = tiles.filter((t) => t.answered).length;
  const flaggedCount = tiles.filter((t) => t.flagged).length;
  const unansweredCount = total - answeredCount;

  const goTo = useCallback(
    (index: number) => {
      const target = items[index];
      if (target) ctrl.navigateTo(target.id);
    },
    [items, ctrl]
  );
  const goPrev = useCallback(() => goTo(currentIndex - 1), [goTo, currentIndex]);
  const goNext = useCallback(() => goTo(currentIndex + 1), [goTo, currentIndex]);

  const selectedKey = currentEdit?.localOptionKey ?? currentItem?.selectedOptionKey ?? null;
  const isFlagged = currentEdit?.localFlagged ?? currentItem?.isFlagged ?? false;

  const handleSelect = useCallback(
    (key: string | null) => {
      if (currentItem && !locked) ctrl.selectOption(currentItem.id, key);
    },
    [currentItem, locked, ctrl]
  );
  const handleToggleFlag = useCallback(() => {
    if (currentItem && !locked) ctrl.toggleFlag(currentItem.id);
  }, [currentItem, locked, ctrl]);

  // Focus management on question change.
  const currentId = currentItem?.id ?? null;
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!currentId) return;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [currentId]);

  const anyModalOpen = shortcutsOpen || confirmOpen || sheetOpen;

  // Keyboard shortcuts.
  const handlersRef = useRef({
    handleSelect,
    handleToggleFlag,
    goPrev,
    goNext,
    currentItem,
    anyModalOpen,
  });
  handlersRef.current = {
    handleSelect,
    handleToggleFlag,
    goPrev,
    goNext,
    currentItem,
    anyModalOpen,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextEntry(e.target)) return;
      const h = handlersRef.current;
      const key = e.key;

      if (key === "?") {
        if (!h.anyModalOpen || shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen((o) => !o);
        }
        return;
      }
      if (h.anyModalOpen) return;

      const onRadio =
        e.target instanceof HTMLInputElement && e.target.type === "radio";
      const lower = key.toLowerCase();

      if (/^[a-e]$/.test(lower) || /^[1-5]$/.test(key)) {
        const options = h.currentItem?.options ?? [];
        const opt = /^[1-5]$/.test(key)
          ? options[Number(key) - 1]
          : options.find((o) => o.key.toLowerCase() === lower);
        if (opt) {
          e.preventDefault();
          h.handleSelect(opt.key);
        }
      } else if (key === "Backspace" || key === "0") {
        e.preventDefault();
        h.handleSelect(null);
      } else if (lower === "f") {
        e.preventDefault();
        h.handleToggleFlag();
      } else if (lower === "n" || (key === "ArrowRight" && !onRadio)) {
        e.preventDefault();
        h.goNext();
      } else if (lower === "p" || (key === "ArrowLeft" && !onRadio)) {
        e.preventDefault();
        h.goPrev();
      } else if (lower === "g") {
        e.preventDefault();
        if (window.matchMedia("(min-width: 1024px)").matches) {
          const el =
            document.querySelector<HTMLElement>('[data-nav-rail] [aria-current="step"]') ??
            document.querySelector<HTMLElement>("[data-nav-rail] [data-nav-tile]");
          el?.focus();
        } else {
          setSheetOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutsOpen]);

  const jumpToFirst = (predicate: (t: NavigatorTile) => boolean) => {
    const target = tiles.find(predicate);
    if (target) ctrl.navigateTo(target.questionId);
    setConfirmOpen(false);
  };

  const handleSessionResume = async () => {
    await ctrl.refreshAuthoritativeState();
    window.setTimeout(() => ctrl.retryPendingSaves(), 100);
  };

  if (!attempt || !currentItem) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--ink-secondary)]">
        <p role="status">Memuat soal tryout…</p>
      </div>
    );
  }

  const actionBtn =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50";

  const primaryBtn =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:opacity-50";

  const flagBtnClass = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
    isFlagged
      ? "border-[var(--flag-accent)] bg-[var(--flag-tint)] text-[var(--flag-accent)]"
      : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
  }`;

  const navProps = {
    tiles,
    currentId,
    onSelect: (id: string) => ctrl.navigateTo(id),
    onFinish: () => setConfirmOpen(true),
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] pb-24 text-[var(--ink-primary)] lg:pb-8">
      <TimerAnnouncer remainingMs={ctrl.remainingMs} />
      <AttemptTopBar
        packageTitle={attempt.packageTitle}
        mobileCounter={`${currentItem.section} ${currentIndex + 1}/${total}`}
        saveStatus={ctrl.saveStatus}
        lastSavedAtMs={state.lastSavedAtMs}
        pendingCount={ctrl.pendingCount}
        remainingMs={ctrl.remainingMs}
        tier={ctrl.urgencyTier}
        deadlineAt={attempt.deadlineAt}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenNavigator={() => setSheetOpen(true)}
      />

      <div className="mx-auto grid max-w-6xl gap-4 px-3 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
        <main className="min-w-0 space-y-4">
          <StatusBanner
            lifecycle={state.lifecycle}
            saveStatus={ctrl.saveStatus}
            pendingCount={ctrl.pendingCount}
            isOnline={state.isOnline}
            isLeaderTab={state.isLeaderTab}
            sessionExpired={state.sessionExpired}
            storageAvailable={state.storageAvailable}
            conflicts={ctrl.conflicts}
            numberByQuestionId={numberByQuestionId}
            onRetry={ctrl.retryPendingSaves}
            onClaimTab={ctrl.claimTabLock}
            onResolveConflict={ctrl.resolveConflict}
            onRefresh={() => void ctrl.refreshAuthoritativeState()}
            onSessionResume={() => void handleSessionResume()}
          />

          <QuestionNavigatorSheet
            {...navProps}
            open={sheetOpen}
            onOpenChange={setSheetOpen}
          />

          <article className="space-y-6 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-6">
            <QuestionStimulus
              item={currentItem}
              number={currentIndex + 1}
              total={total}
              isFlagged={isFlagged}
              statusNote={examStatusNote(ctrl.saveStatus, selectedKey !== null)}
              headingRef={headingRef}
            />
            <AnswerOptionList
              item={currentItem}
              selectedKey={selectedKey}
              disabled={locked}
              onSelect={(key) => handleSelect(key)}
            />
          </article>

          <div className="hidden items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={goPrev}
              disabled={currentIndex === 0}
              className={actionBtn}
            >
              Sebelumnya
            </button>
            <button
              type="button"
              onClick={handleToggleFlag}
              disabled={locked}
              aria-pressed={isFlagged}
              className={flagBtnClass}
            >
              <Flag className="h-4 w-4" aria-hidden="true" />
              {isFlagged ? "Ditandai" : "Tandai untuk ditinjau"}
            </button>
            <button
              type="button"
              onClick={() => handleSelect(null)}
              disabled={locked || selectedKey === null}
              className={actionBtn}
            >
              <Eraser className="h-4 w-4" aria-hidden="true" />
              Hapus pilihan
            </button>
            <button
              type="button"
              onClick={goNext}
              disabled={currentIndex >= total - 1}
              className={`${primaryBtn} ml-auto`}
            >
              Selanjutnya
            </button>
          </div>
        </main>

        <aside
          data-nav-rail
          className="hidden space-y-4 lg:sticky lg:top-[72px] lg:block lg:self-start"
        >
          <CountdownTimer
            layout="card"
            remainingMs={ctrl.remainingMs}
            tier={ctrl.urgencyTier}
            deadlineAt={attempt.deadlineAt}
            clockUncertain={state.clock?.clockUncertain}
          />
          <QuestionNavigator {...navProps} />
        </aside>
      </div>

      {/* Mobile sticky bottom bar (64px) */}
      <nav
        aria-label="Navigasi soal cepat"
        className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center gap-2 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-3 lg:hidden"
      >
        <button
          type="button"
          onClick={goPrev}
          disabled={currentIndex === 0}
          className={`${actionBtn} flex-1 px-2`}
        >
          Prev
        </button>
        <button
          type="button"
          onClick={handleToggleFlag}
          disabled={locked}
          aria-pressed={isFlagged}
          className={`${flagBtnClass} flex-1 px-2`}
        >
          <Flag className="h-4 w-4" aria-hidden="true" />
          Tandai
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={currentIndex >= total - 1}
          className={`${primaryBtn} flex-1 px-2`}
        >
          Next
        </button>
      </nav>

      <ConfirmSubmitModal
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        totalCount={total}
        answeredCount={answeredCount}
        unansweredCount={unansweredCount}
        flaggedCount={flaggedCount}
        remainingMs={ctrl.remainingMs}
        pendingCount={ctrl.pendingCount}
        isOnline={state.isOnline}
        submitting={state.lifecycle === "submitting"}
        errorMessage={state.globalError}
        onJumpUnanswered={() => jumpToFirst((t) => !t.answered)}
        onJumpFlagged={() => jumpToFirst((t) => t.flagged)}
        onConfirm={() => void ctrl.submitAttempt()}
      />
      <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}