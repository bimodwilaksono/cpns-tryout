import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  attemptReducer,
  buildClockAnchor,
  computeRemainingMs,
  createInitialAttemptState,
  deriveSaveStatus,
  getConflictItems,
  getPendingEditCount,
  getUrgencyTier,
  type AttemptState,
} from "./attemptReducer";
import { clearDrafts, loadDrafts, saveDrafts, type DraftRecord } from "./draftStore";
import { createTabLock, type TabLockHandle } from "./tabLock";
import type {
  ApiErrorResponse,
  AttemptCompletionInfo,
  AttemptView,
  ItemRevisionConflictDetails,
  SaveAnswerResponse,
  SaveStatus,
  SubmitAttemptResponse,
  UrgencyTier,
} from "./types";

export interface UseAttemptControllerOptions {
  attemptId: string;
  userId: string;
  initialAttempt?: AttemptView;
  onCompleted?: (completion: AttemptCompletionInfo) => void;
}

export interface AttemptController {
  state: AttemptState;
  saveStatus: SaveStatus;
  pendingCount: number;
  conflicts: ReturnType<typeof getConflictItems>;
  remainingMs: number;
  urgencyTier: UrgencyTier;
  selectOption: (questionId: string, optionKey: string | null) => void;
  toggleFlag: (questionId: string) => void;
  navigateTo: (questionId: string) => void;
  resolveConflict: (questionId: string, choice: "local" | "server") => void;
  retryPendingSaves: () => void;
  refreshAuthoritativeState: () => Promise<void>;
  claimTabLock: () => void;
  submitAttempt: () => Promise<void>;
}

const SAVE_DEBOUNCE_MS = 180;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15_000;

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function useAttemptController(
  options: UseAttemptControllerOptions
): AttemptController {
  const { attemptId, userId, initialAttempt, onCompleted } = options;

  const [state, dispatch] = useReducer(attemptReducer, undefined, () =>
    createInitialAttemptState({
      isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
    })
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  const generationRef = useRef(1);
  const tabLockRef = useRef<TabLockHandle | null>(null);
  const retryCountRef = useRef<Record<string, number>>({});
  const retryTimersRef = useRef<Record<string, number>>({});
  const debounceTimersRef = useRef<Record<string, number>>({});
  const hiddenAtPerfRef = useRef<number | null>(null);

  const [remainingMs, setRemainingMs] = useState<number>(() =>
    initialAttempt
      ? Math.max(
          0,
          Date.parse(initialAttempt.deadlineAt) -
            Date.parse(initialAttempt.serverNow)
        )
      : 0
  );

  const clearAllTimers = useCallback(() => {
    for (const timer of Object.values(retryTimersRef.current)) {
      window.clearTimeout(timer);
    }
    for (const timer of Object.values(debounceTimersRef.current)) {
      window.clearTimeout(timer);
    }
    retryTimersRef.current = {};
    debounceTimersRef.current = {};
  }, []);

  const fetchAndSyncAttempt = useCallback(
    async (isInitial: boolean) => {
      const gen = generationRef.current;
      const startPerf = performance.now();
      try {
        const res = await fetch(`/api/attempts/${encodeURIComponent(attemptId)}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });

        if (res.status === 401) {
          dispatch({ type: "SET_SESSION_EXPIRED", sessionExpired: true });
          return;
        }

        if (!res.ok) {
          return;
        }

        const data = await parseJsonSafe<AttemptView>(res);
        if (!data) return;

        if (stateRef.current.sessionExpired) {
          dispatch({ type: "SET_SESSION_EXPIRED", sessionExpired: false });
        }

        const receivePerf = performance.now();
        const clock = buildClockAnchor(
          data.serverNow,
          data.deadlineAt,
          startPerf,
          receivePerf
        );

        if (isInitial && data.state === "IN_PROGRESS") {
          const loaded = loadDrafts({
            userId,
            attemptId: data.id,
            packageVersionId: data.packageVersionId,
          });
          dispatch({
            type: "SET_STORAGE_AVAILABLE",
            storageAvailable: loaded.storageAvailable,
          });
          dispatch({
            type: "INIT_FROM_SERVER",
            attempt: data,
            clock,
            drafts: loaded.items,
            generation: gen,
            nowMs: Date.now(),
          });
        } else if (isInitial) {
          dispatch({
            type: "INIT_FROM_SERVER",
            attempt: data,
            clock,
            generation: gen,
            nowMs: Date.now(),
          });
        } else {
          dispatch({
            type: "REFRESH_SERVER_STATE",
            attempt: data,
            clock,
            generation: gen,
            nowMs: Date.now(),
            nowPerfMs: receivePerf,
          });
        }
      } catch {
        // Network error during fetch; offline/online handlers manage retry
      }
    },
    [attemptId, userId]
  );

  // Initialize from SSR/loader initialAttempt or fetch from API
  useEffect(() => {
    generationRef.current += 1;
    const gen = generationRef.current;
    clearAllTimers();

    if (initialAttempt) {
      const nowPerf = performance.now();
      const clock = buildClockAnchor(
        initialAttempt.serverNow,
        initialAttempt.deadlineAt,
        nowPerf,
        nowPerf
      );

      if (initialAttempt.state === "IN_PROGRESS") {
        const loaded = loadDrafts({
          userId,
          attemptId: initialAttempt.id,
          packageVersionId: initialAttempt.packageVersionId,
        });
        dispatch({
          type: "SET_STORAGE_AVAILABLE",
          storageAvailable: loaded.storageAvailable,
        });
        dispatch({
          type: "INIT_FROM_SERVER",
          attempt: initialAttempt,
          clock,
          drafts: loaded.items,
          generation: gen,
          nowMs: Date.now(),
        });
      } else {
        dispatch({
          type: "INIT_FROM_SERVER",
          attempt: initialAttempt,
          clock,
          generation: gen,
          nowMs: Date.now(),
        });
      }
    } else {
      void fetchAndSyncAttempt(true);
    }

    return () => {
      clearAllTimers();
    };
  }, [attemptId, userId, initialAttempt, fetchAndSyncAttempt, clearAllTimers]);

  // Tab lock
  useEffect(() => {
    const lock = createTabLock({
      userId,
      attemptId,
      onLeadershipChange: (isLeader) => {
        dispatch({ type: "SET_LEADER_TAB", isLeaderTab: isLeader });
        if (isLeader) {
          void fetchAndSyncAttempt(false);
        }
      },
    });
    tabLockRef.current = lock;
    dispatch({ type: "SET_LEADER_TAB", isLeaderTab: lock.isLeader() });

    return () => {
      lock.release();
      tabLockRef.current = null;
    };
  }, [userId, attemptId, fetchAndSyncAttempt]);

  // Persist pending edits to draftStore
  useEffect(() => {
    const current = state.attempt;
    if (!current) return;

    const scope = {
      userId,
      attemptId: current.id,
      packageVersionId: current.packageVersionId,
    };

    if (state.lifecycle === "completed") {
      clearDrafts(scope);
      return;
    }

    const pendingRecords: DraftRecord[] = [];
    for (const id of state.itemOrder) {
      const item = state.itemsById[id];
      if (!item) continue;
      if (item.localSeq > item.ackedSeq || item.conflict !== null) {
        pendingRecords.push({
          questionId: item.questionId,
          selectedOptionKey: item.conflict
            ? item.conflict.localChoice.selectedOptionKey
            : item.localOptionKey,
          isFlagged: item.conflict
            ? item.conflict.localChoice.isFlagged
            : item.localFlagged,
          baseRevision: item.serverRevision,
          seq: item.localSeq,
          updatedAt: item.updatedAt,
        });
      }
    }

    const result = saveDrafts(scope, pendingRecords);
    if (result.storageAvailable !== state.storageAvailable) {
      dispatch({
        type: "SET_STORAGE_AVAILABLE",
        storageAvailable: result.storageAvailable,
      });
    }
  }, [
    state.attempt,
    state.itemsById,
    state.itemOrder,
    state.lifecycle,
    state.storageAvailable,
    userId,
  ]);

  // Notify parent when completed
  useEffect(() => {
    if (state.lifecycle === "completed" && state.completion && onCompleted) {
      onCompleted(state.completion);
    }
  }, [state.lifecycle, state.completion, onCompleted]);

  // Flush a single item save
  const flushItemSave = useCallback(
    async (questionId: string): Promise<boolean> => {
      const s = stateRef.current;
      if (
        s.lifecycle === "completed" ||
        !s.isLeaderTab ||
        s.sessionExpired ||
        !s.isOnline
      ) {
        return false;
      }

      const item = s.itemsById[questionId];
      if (
        !item ||
        item.conflict !== null ||
        item.localSeq <= item.ackedSeq ||
        item.inFlightSeq !== null
      ) {
        return true;
      }

      const gen = s.generation;
      const targetSeq = item.localSeq;
      const idempotencyKey = item.inFlightIdempotencyKey ?? generateUuid();

      dispatch({
        type: "SAVE_STARTED",
        questionId,
        seq: targetSeq,
        idempotencyKey,
        generation: gen,
      });

      try {
        const res = await fetch(
          `/api/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(questionId)}`,
          {
            method: "PUT",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": idempotencyKey,
            },
            body: JSON.stringify({
              selectedOptionKey: item.localOptionKey,
              isFlagged: item.localFlagged,
              expectedItemRevision: item.serverRevision,
            }),
          }
        );

        if (res.status === 401) {
          dispatch({ type: "SET_SESSION_EXPIRED", sessionExpired: true });
          dispatch({
            type: "SAVE_FAILED",
            questionId,
            message: "Sesi berakhir.",
            generation: gen,
            keepIdempotencyKey: true,
          });
          return false;
        }

        if (res.ok) {
          const data = await parseJsonSafe<SaveAnswerResponse>(res);
          if (!data) return false;
          retryCountRef.current[questionId] = 0;
          dispatch({
            type: "SAVE_SUCCEEDED",
            response: data,
            ackedSeq: targetSeq,
            generation: gen,
            nowMs: Date.now(),
          });
          return true;
        }

        const errData = await parseJsonSafe<ApiErrorResponse>(res);
        const code = errData?.error?.code;

        if (code === "ITEM_REVISION_CONFLICT") {
          const details = errData?.error
            ?.details as unknown as ItemRevisionConflictDetails | undefined;
          if (details) {
            dispatch({
              type: "SAVE_CONFLICT",
              questionId,
              conflict: details,
              generation: gen,
            });
          } else {
            await fetchAndSyncAttempt(false);
          }
          return false;
        }

        if (code === "ATTEMPT_COMPLETED") {
          await fetchAndSyncAttempt(false);
          return false;
        }

        const attemptCount = (retryCountRef.current[questionId] ?? 0) + 1;
        retryCountRef.current[questionId] = attemptCount;

        dispatch({
          type: "SAVE_FAILED",
          questionId,
          message:
            errData?.error?.message ?? "Gagal menyimpan jawaban. Akan dicoba lagi.",
          generation: gen,
          keepIdempotencyKey: true,
        });

        const delay = Math.min(
          MAX_BACKOFF_MS,
          BASE_BACKOFF_MS * Math.pow(2, attemptCount - 1)
        );
        retryTimersRef.current[questionId] = window.setTimeout(() => {
          void flushItemSave(questionId);
        }, delay);

        return false;
      } catch {
        const attemptCount = (retryCountRef.current[questionId] ?? 0) + 1;
        retryCountRef.current[questionId] = attemptCount;

        dispatch({
          type: "SAVE_FAILED",
          questionId,
          message: "Koneksi terputus saat menyimpan jawaban.",
          generation: gen,
          keepIdempotencyKey: true,
        });

        if (typeof navigator === "undefined" || navigator.onLine) {
          const delay = Math.min(
            MAX_BACKOFF_MS,
            BASE_BACKOFF_MS * Math.pow(2, attemptCount - 1)
          );
          retryTimersRef.current[questionId] = window.setTimeout(() => {
            void flushItemSave(questionId);
          }, delay);
        }
        return false;
      }
    },
    [attemptId, fetchAndSyncAttempt]
  );

  // Schedule debounced flush whenever dirty items appear
  useEffect(() => {
    if (
      state.lifecycle !== "active" ||
      !state.isLeaderTab ||
      state.sessionExpired ||
      !state.isOnline
    ) {
      return;
    }

    for (const id of state.itemOrder) {
      const item = state.itemsById[id];
      if (!item) continue;
      if (
        item.localSeq > item.ackedSeq &&
        item.inFlightSeq === null &&
        item.conflict === null &&
        item.lastError === null &&
        !debounceTimersRef.current[id]
      ) {
        debounceTimersRef.current[id] = window.setTimeout(() => {
          delete debounceTimersRef.current[id];
          void flushItemSave(id);
        }, SAVE_DEBOUNCE_MS);
      }
    }
  }, [
    state.lifecycle,
    state.isLeaderTab,
    state.sessionExpired,
    state.isOnline,
    state.itemOrder,
    state.itemsById,
    flushItemSave,
  ]);

  // Online / Offline listeners
  useEffect(() => {
    const handleOnline = () => {
      dispatch({ type: "SET_ONLINE", isOnline: true });
      void fetchAndSyncAttempt(false).then(() => {
        const s = stateRef.current;
        for (const id of s.itemOrder) {
          const item = s.itemsById[id];
          if (item && item.localSeq > item.ackedSeq && item.conflict === null) {
            void flushItemSave(id);
          }
        }
      });
    };

    const handleOffline = () => {
      dispatch({ type: "SET_ONLINE", isOnline: false });
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [fetchAndSyncAttempt, flushItemSave]);

  // Visibilitychange clock resync
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtPerfRef.current = performance.now();
        return;
      }
      if (document.visibilityState === "visible") {
        const hiddenDuration =
          hiddenAtPerfRef.current !== null
            ? performance.now() - hiddenAtPerfRef.current
            : 0;
        hiddenAtPerfRef.current = null;
        if (hiddenDuration > 15_000) {
          dispatch({ type: "SET_CLOCK_UNCERTAIN", clockUncertain: true });
        }
        void fetchAndSyncAttempt(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchAndSyncAttempt]);

  // Countdown tick & 00:00:00 expiry check
  useEffect(() => {
    const updateTick = () => {
      const s = stateRef.current;
      if (!s.clock) return;
      const ms = computeRemainingMs(s.clock, performance.now());
      setRemainingMs(ms);
      if (ms <= 0 && s.lifecycle === "active") {
        dispatch({ type: "EXPIRY_REACHED" });
        void fetchAndSyncAttempt(false);
      }
    };

    updateTick();
    const intervalId = window.setInterval(updateTick, 500);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [fetchAndSyncAttempt]);

  const selectOption = useCallback(
    (questionId: string, optionKey: string | null) => {
      dispatch({
        type: "SELECT_OPTION",
        questionId,
        optionKey,
        nowMs: Date.now(),
      });
    },
    []
  );

  const toggleFlag = useCallback((questionId: string) => {
    dispatch({
      type: "TOGGLE_FLAG",
      questionId,
      nowMs: Date.now(),
    });
  }, []);

  const navigateTo = useCallback((questionId: string) => {
    dispatch({ type: "NAVIGATE_TO", questionId });
  }, []);

  const resolveConflict = useCallback(
    (questionId: string, choice: "local" | "server") => {
      dispatch({
        type: "RESOLVE_CONFLICT",
        questionId,
        choice,
        nowMs: Date.now(),
      });
    },
    []
  );

  const retryPendingSaves = useCallback(() => {
    const s = stateRef.current;
    for (const id of s.itemOrder) {
      const item = s.itemsById[id];
      if (item && item.localSeq > item.ackedSeq && item.conflict === null) {
        void flushItemSave(id);
      }
    }
  }, [flushItemSave]);

  const refreshAuthoritativeState = useCallback(async () => {
    await fetchAndSyncAttempt(false);
  }, [fetchAndSyncAttempt]);

  const claimTabLock = useCallback(() => {
    tabLockRef.current?.claim();
    dispatch({ type: "SET_LEADER_TAB", isLeaderTab: true });
    void fetchAndSyncAttempt(false);
  }, [fetchAndSyncAttempt]);

  const submitAttempt = useCallback(async () => {
    const s = stateRef.current;
    if (s.lifecycle === "completed" || s.lifecycle === "submitting") {
      return;
    }

    dispatch({ type: "SUBMIT_STARTED" });

    // Flush any pending edits first
    for (const id of s.itemOrder) {
      const item = stateRef.current.itemsById[id];
      if (item && item.localSeq > item.ackedSeq) {
        const ok = await flushItemSave(id);
        if (!ok) {
          dispatch({
            type: "SUBMIT_FAILED",
            message:
              "Sebagian jawaban belum tersinkronisasi. Periksa koneksi lalu coba kembali.",
          });
          return;
        }
      }
    }

    const latest = stateRef.current;
    const gen = latest.generation;
    const idempotencyKey = generateUuid();

    try {
      const res = await fetch(
        `/api/attempts/${encodeURIComponent(attemptId)}/submit`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({
            expectedAttemptRevision: latest.attemptRevision,
          }),
        }
      );

      if (res.status === 401) {
        dispatch({ type: "SET_SESSION_EXPIRED", sessionExpired: true });
        dispatch({
          type: "SUBMIT_FAILED",
          message: "Sesi masuk Anda berakhir. Masuk kembali untuk mengumpulkan.",
        });
        return;
      }

      if (res.ok) {
        const data = await parseJsonSafe<SubmitAttemptResponse>(res);
        if (!data) {
          await fetchAndSyncAttempt(false);
          return;
        }
        dispatch({
          type: "ATTEMPT_COMPLETED",
          completion: {
            resultId: data.resultId,
            reason: data.reason,
            completedAt: data.completedAt,
          },
          generation: gen,
        });
        return;
      }

      const errData = await parseJsonSafe<ApiErrorResponse>(res);
      if (errData?.error?.code === "ATTEMPT_REVISION_CONFLICT") {
        await fetchAndSyncAttempt(false);
        dispatch({
          type: "SUBMIT_FAILED",
          message:
            "Terdapat pembaruan jawaban terbaru dari server. Silakan periksa kembali lalu konfirmasi pengumpulan.",
        });
        return;
      }

      dispatch({
        type: "SUBMIT_FAILED",
        message:
          errData?.error?.message ??
          "Gagal mengumpulkan hasil tryout. Silakan coba lagi.",
      });
    } catch {
      dispatch({
        type: "SUBMIT_FAILED",
        message:
          "Koneksi terputus saat mengumpulkan tryout. Periksa koneksi internet Anda.",
      });
    }
  }, [attemptId, fetchAndSyncAttempt, flushItemSave]);

  const saveStatus = useMemo(() => deriveSaveStatus(state), [state]);
  const pendingCount = useMemo(() => getPendingEditCount(state), [state]);
  const conflicts = useMemo(() => getConflictItems(state), [state]);
  const urgencyTier = useMemo(() => getUrgencyTier(remainingMs), [remainingMs]);

  return {
    state,
    saveStatus,
    pendingCount,
    conflicts,
    remainingMs,
    urgencyTier,
    selectOption,
    toggleFlag,
    navigateTo,
    resolveConflict,
    retryPendingSaves,
    refreshAuthoritativeState,
    claimTabLock,
    submitAttempt,
  };
}
