import type { DraftRecord } from "./draftStore";
import type {
  ActiveAttemptView,
  AttemptCompletionInfo,
  AttemptLifecycle,
  AttemptView,
  ClockAnchor,
  ItemEditState,
  ItemRevisionConflictDetails,
  SaveAnswerResponse,
  SaveStatus,
  UrgencyTier,
} from "./types";

export interface AttemptState {
  lifecycle: AttemptLifecycle;
  generation: number;
  attempt: ActiveAttemptView | null;
  completion: AttemptCompletionInfo | null;
  clock: ClockAnchor | null;
  attemptRevision: number;
  itemsById: Record<string, ItemEditState>;
  itemOrder: string[];
  currentQuestionId: string | null;
  isOnline: boolean;
  isLeaderTab: boolean;
  storageAvailable: boolean;
  sessionExpired: boolean;
  lastSavedAtMs: number | null;
  globalError: string | null;
}

export type AttemptAction =
  | {
      type: "INIT_FROM_SERVER";
      attempt: AttemptView;
      clock: ClockAnchor;
      drafts?: readonly DraftRecord[];
      generation: number;
      nowMs: number;
    }
  | {
      type: "REFRESH_SERVER_STATE";
      attempt: AttemptView;
      clock: ClockAnchor;
      generation: number;
      nowMs: number;
      nowPerfMs: number;
    }
  | {
      type: "SELECT_OPTION";
      questionId: string;
      optionKey: string | null;
      nowMs: number;
    }
  | {
      type: "TOGGLE_FLAG";
      questionId: string;
      nowMs: number;
    }
  | {
      type: "NAVIGATE_TO";
      questionId: string;
    }
  | {
      type: "SAVE_STARTED";
      questionId: string;
      seq: number;
      idempotencyKey: string;
      generation: number;
    }
  | {
      type: "SAVE_SUCCEEDED";
      response: SaveAnswerResponse;
      ackedSeq: number;
      generation: number;
      nowMs: number;
    }
  | {
      type: "SAVE_CONFLICT";
      questionId: string;
      conflict: ItemRevisionConflictDetails;
      generation: number;
    }
  | {
      type: "SAVE_FAILED";
      questionId: string;
      message: string;
      generation: number;
      keepIdempotencyKey?: boolean;
    }
  | {
      type: "RESOLVE_CONFLICT";
      questionId: string;
      choice: "local" | "server";
      nowMs: number;
    }
  | {
      type: "EXPIRY_REACHED";
    }
  | {
      type: "SUBMIT_STARTED";
    }
  | {
      type: "SUBMIT_FAILED";
      message: string;
      nextLifecycle?: "active" | "confirming_expiry";
    }
  | {
      type: "ATTEMPT_COMPLETED";
      completion: AttemptCompletionInfo;
      generation: number;
    }
  | {
      type: "SET_ONLINE";
      isOnline: boolean;
    }
  | {
      type: "SET_LEADER_TAB";
      isLeaderTab: boolean;
    }
  | {
      type: "SET_STORAGE_AVAILABLE";
      storageAvailable: boolean;
    }
  | {
      type: "SET_SESSION_EXPIRED";
      sessionExpired: boolean;
    }
  | {
      type: "SET_CLOCK_UNCERTAIN";
      clockUncertain: boolean;
    };

export const HIGH_LATENCY_THRESHOLD_MS = 10_000;

export function buildClockAnchor(
  serverNowIso: string,
  deadlineAtIso: string,
  requestStartPerfMs: number,
  responseReceivePerfMs: number
): ClockAnchor {
  const rttMs = Math.max(0, responseReceivePerfMs - requestStartPerfMs);
  const anchorPerfMs = requestStartPerfMs + rttMs / 2;
  const anchorServerMs = Date.parse(serverNowIso);
  const deadlineMs = Date.parse(deadlineAtIso);

  return {
    anchorServerMs: Number.isFinite(anchorServerMs) ? anchorServerMs : 0,
    anchorPerfMs,
    deadlineMs: Number.isFinite(deadlineMs) ? deadlineMs : 0,
    lastSyncedAtMs: responseReceivePerfMs,
    clockUncertain: rttMs > HIGH_LATENCY_THRESHOLD_MS,
  };
}

/**
 * Computes remaining milliseconds using a monotonic performance.now() anchor,
 * making the countdown immune to device wall-clock tampering.
 */
export function computeRemainingMs(
  clock: ClockAnchor | null,
  nowPerfMs: number
): number {
  if (!clock) {
    return 0;
  }
  const elapsedPerfMs = Math.max(0, nowPerfMs - clock.anchorPerfMs);
  const estimatedServerNowMs = clock.anchorServerMs + elapsedPerfMs;
  return Math.max(0, clock.deadlineMs - estimatedServerNowMs);
}

export function getUrgencyTier(remainingMs: number): UrgencyTier {
  if (remainingMs <= 0) {
    return "expired";
  }
  if (remainingMs <= 60_000) {
    return "final_minute";
  }
  if (remainingMs <= 5 * 60_000) {
    return "urgent";
  }
  if (remainingMs <= 15 * 60_000) {
    return "caution";
  }
  return "normal";
}

export function createInitialAttemptState(options?: {
  isOnline?: boolean;
  storageAvailable?: boolean;
}): AttemptState {
  return {
    lifecycle: "loading",
    generation: 0,
    attempt: null,
    completion: null,
    clock: null,
    attemptRevision: 0,
    itemsById: {},
    itemOrder: [],
    currentQuestionId: null,
    isOnline: options?.isOnline ?? true,
    isLeaderTab: true,
    storageAvailable: options?.storageAvailable ?? true,
    sessionExpired: false,
    lastSavedAtMs: null,
    globalError: null,
  };
}

export function hasPendingEdits(state: AttemptState): boolean {
  return state.itemOrder.some((id) => {
    const item = state.itemsById[id];
    return item ? item.localSeq > item.ackedSeq : false;
  });
}

export function getPendingEditCount(state: AttemptState): number {
  let count = 0;
  for (const id of state.itemOrder) {
    const item = state.itemsById[id];
    if (item && item.localSeq > item.ackedSeq) {
      count += 1;
    }
  }
  return count;
}

export function getConflictItems(state: AttemptState): ItemEditState[] {
  const conflicts: ItemEditState[] = [];
  for (const id of state.itemOrder) {
    const item = state.itemsById[id];
    if (item && item.conflict !== null) {
      conflicts.push(item);
    }
  }
  return conflicts;
}

export function deriveSaveStatus(state: AttemptState): SaveStatus {
  if (getConflictItems(state).length > 0) {
    return "conflict";
  }

  const pending = hasPendingEdits(state);
  if (!state.isOnline && pending) {
    return "offline_queued";
  }

  let anyInFlight = false;
  let anyError = false;
  for (const id of state.itemOrder) {
    const item = state.itemsById[id];
    if (!item) continue;
    if (item.inFlightSeq !== null) anyInFlight = true;
    if (item.lastError !== null) anyError = true;
  }

  if (anyInFlight) {
    return "saving";
  }
  if (anyError) {
    return "error";
  }
  if (pending) {
    return state.isOnline ? "reconnecting" : "offline_queued";
  }
  if (state.lastSavedAtMs !== null) {
    return "saved";
  }
  return "idle";
}

function buildItemsFromServer(
  attempt: ActiveAttemptView,
  drafts: readonly DraftRecord[] | undefined,
  nowMs: number
): { itemsById: Record<string, ItemEditState>; itemOrder: string[] } {
  const draftMap = new Map<string, DraftRecord>();
  if (drafts) {
    for (const d of drafts) {
      draftMap.set(d.questionId, d);
    }
  }

  const itemsById: Record<string, ItemEditState> = {};
  const itemOrder: string[] = [];

  for (const item of attempt.items) {
    itemOrder.push(item.id);
    const draft = draftMap.get(item.id);

    let localOptionKey = item.selectedOptionKey;
    let localFlagged = item.isFlagged;
    let localSeq = 0;
    let ackedSeq = 0;
    let conflict: ItemEditState["conflict"] = null;
    let updatedAt = nowMs;

    if (draft) {
      const differsFromServer =
        draft.selectedOptionKey !== item.selectedOptionKey ||
        draft.isFlagged !== item.isFlagged;

      if (differsFromServer) {
        if (draft.baseRevision === item.itemRevision) {
          localOptionKey = draft.selectedOptionKey;
          localFlagged = draft.isFlagged;
          localSeq = Math.max(1, draft.seq);
          ackedSeq = 0;
          updatedAt = draft.updatedAt;
        } else {
          conflict = {
            questionId: item.id,
            localChoice: {
              selectedOptionKey: draft.selectedOptionKey,
              isFlagged: draft.isFlagged,
            },
            serverChoice: {
              selectedOptionKey: item.selectedOptionKey,
              isFlagged: item.isFlagged,
              itemRevision: item.itemRevision,
            },
          };
        }
      }
    }

    itemsById[item.id] = {
      questionId: item.id,
      serverOptionKey: item.selectedOptionKey,
      serverFlagged: item.isFlagged,
      serverRevision: item.itemRevision,
      localOptionKey,
      localFlagged,
      localSeq,
      ackedSeq,
      inFlightSeq: null,
      inFlightIdempotencyKey: null,
      conflict,
      lastError: null,
      updatedAt,
    };
  }

  return { itemsById, itemOrder };
}

export function attemptReducer(
  state: AttemptState,
  action: AttemptAction
): AttemptState {
  switch (action.type) {
    case "INIT_FROM_SERVER": {
      if (action.generation < state.generation) {
        return state;
      }

      if (action.attempt.state === "COMPLETED") {
        return {
          ...state,
          generation: action.generation,
          lifecycle: "completed",
          clock: action.clock,
          completion: {
            resultId: action.attempt.resultId,
            reason: action.attempt.reason,
            completedAt: action.attempt.completedAt,
          },
          globalError: null,
        };
      }

      const { itemsById, itemOrder } = buildItemsFromServer(
        action.attempt,
        action.drafts,
        action.nowMs
      );
      const currentQuestionId =
        state.currentQuestionId && itemsById[state.currentQuestionId]
          ? state.currentQuestionId
          : (itemOrder[0] ?? null);

      return {
        ...state,
        generation: action.generation,
        lifecycle: "active",
        attempt: action.attempt,
        completion: null,
        clock: action.clock,
        attemptRevision: action.attempt.attemptRevision,
        itemsById,
        itemOrder,
        currentQuestionId,
        globalError: null,
      };
    }

    case "REFRESH_SERVER_STATE": {
      if (action.generation < state.generation) {
        return state;
      }

      if (action.attempt.state === "COMPLETED") {
        return {
          ...state,
          generation: action.generation,
          lifecycle: "completed",
          clock: action.clock,
          completion: {
            resultId: action.attempt.resultId,
            reason: action.attempt.reason,
            completedAt: action.attempt.completedAt,
          },
          globalError: null,
        };
      }

      const nextItemsById: Record<string, ItemEditState> = { ...state.itemsById };
      for (const serverItem of action.attempt.items) {
        const existing = nextItemsById[serverItem.id];
        if (!existing) continue;

        const isPending = existing.localSeq > existing.ackedSeq;
        if (!isPending && existing.inFlightSeq === null) {
          nextItemsById[serverItem.id] = {
            ...existing,
            serverOptionKey: serverItem.selectedOptionKey,
            serverFlagged: serverItem.isFlagged,
            serverRevision: serverItem.itemRevision,
            localOptionKey: serverItem.selectedOptionKey,
            localFlagged: serverItem.isFlagged,
          };
        } else if (serverItem.itemRevision !== existing.serverRevision) {
          const matchesLocal =
            serverItem.selectedOptionKey === existing.localOptionKey &&
            serverItem.isFlagged === existing.localFlagged;

          if (matchesLocal) {
            nextItemsById[serverItem.id] = {
              ...existing,
              serverOptionKey: serverItem.selectedOptionKey,
              serverFlagged: serverItem.isFlagged,
              serverRevision: serverItem.itemRevision,
              ackedSeq: existing.localSeq,
              inFlightSeq: null,
              inFlightIdempotencyKey: null,
              conflict: null,
            };
          } else {
            nextItemsById[serverItem.id] = {
              ...existing,
              serverOptionKey: serverItem.selectedOptionKey,
              serverFlagged: serverItem.isFlagged,
              serverRevision: serverItem.itemRevision,
              conflict: {
                questionId: serverItem.id,
                localChoice: {
                  selectedOptionKey: existing.localOptionKey,
                  isFlagged: existing.localFlagged,
                },
                serverChoice: {
                  selectedOptionKey: serverItem.selectedOptionKey,
                  isFlagged: serverItem.isFlagged,
                  itemRevision: serverItem.itemRevision,
                },
              },
            };
          }
        }
      }

      const remainingMs = computeRemainingMs(action.clock, action.nowPerfMs);
      const nextLifecycle: AttemptLifecycle =
        state.lifecycle === "confirming_expiry" && remainingMs > 0
          ? "active"
          : state.lifecycle;

      return {
        ...state,
        generation: action.generation,
        lifecycle: nextLifecycle,
        attempt: action.attempt,
        clock: action.clock,
        attemptRevision: Math.max(
          state.attemptRevision,
          action.attempt.attemptRevision
        ),
        itemsById: nextItemsById,
      };
    }

    case "SELECT_OPTION": {
      if (
        state.lifecycle !== "active" ||
        !state.isLeaderTab ||
        state.sessionExpired
      ) {
        return state;
      }
      const existing = state.itemsById[action.questionId];
      if (!existing || existing.conflict !== null) {
        return state;
      }
      if (existing.localOptionKey === action.optionKey) {
        return state;
      }

      const nextSeq = existing.localSeq + 1;
      return {
        ...state,
        itemsById: {
          ...state.itemsById,
          [action.questionId]: {
            ...existing,
            localOptionKey: action.optionKey,
            localSeq: nextSeq,
            inFlightIdempotencyKey:
              existing.inFlightSeq === null
                ? null
                : existing.inFlightIdempotencyKey,
            lastError: null,
            updatedAt: action.nowMs,
          },
        },
      };
    }

    case "TOGGLE_FLAG": {
      if (
        state.lifecycle !== "active" ||
        !state.isLeaderTab ||
        state.sessionExpired
      ) {
        return state;
      }
      const existing = state.itemsById[action.questionId];
      if (!existing || existing.conflict !== null) {
        return state;
      }

      const nextSeq = existing.localSeq + 1;
      return {
        ...state,
        itemsById: {
          ...state.itemsById,
          [action.questionId]: {
            ...existing,
            localFlagged: !existing.localFlagged,
            localSeq: nextSeq,
            inFlightIdempotencyKey:
              existing.inFlightSeq === null
                ? null
                : existing.inFlightIdempotencyKey,
            lastError: null,
            updatedAt: action.nowMs,
          },
        },
      };
    }

    case "NAVIGATE_TO": {
      if (!state.itemsById[action.questionId]) {
        return state;
      }
      return {
        ...state,
        currentQuestionId: action.questionId,
      };
    }

    case "SAVE_STARTED": {
      if (
        action.generation !== state.generation ||
        state.lifecycle === "completed"
      ) {
        return state;
      }
      const existing = state.itemsById[action.questionId];
      if (!existing) {
        return state;
      }

      return {
        ...state,
        itemsById: {
          ...state.itemsById,
          [action.questionId]: {
            ...existing,
            inFlightSeq: action.seq,
            inFlightIdempotencyKey: action.idempotencyKey,
            lastError: null,
          },
        },
      };
    }

    case "SAVE_SUCCEEDED": {
      if (
        action.generation !== state.generation ||
        state.lifecycle === "completed"
      ) {
        return state;
      }
      const { response, ackedSeq } = action;
      const existing = state.itemsById[response.questionId];
      if (!existing) {
        return state;
      }

      const hasNewerLocalEdit = existing.localSeq > ackedSeq;

      return {
        ...state,
        attemptRevision: Math.max(
          state.attemptRevision,
          response.attemptRevision
        ),
        lastSavedAtMs: action.nowMs,
        itemsById: {
          ...state.itemsById,
          [response.questionId]: {
            ...existing,
            serverOptionKey: response.selectedOptionKey,
            serverFlagged: response.isFlagged,
            serverRevision: response.itemRevision,
            ackedSeq: Math.max(existing.ackedSeq, ackedSeq),
            inFlightSeq: null,
            inFlightIdempotencyKey: null,
            conflict: null,
            lastError: null,
            // Preserve newer local edit if user edited again while A was in-flight
            localOptionKey: hasNewerLocalEdit
              ? existing.localOptionKey
              : response.selectedOptionKey,
            localFlagged: hasNewerLocalEdit
              ? existing.localFlagged
              : response.isFlagged,
          },
        },
      };
    }

    case "SAVE_CONFLICT": {
      if (
        action.generation !== state.generation ||
        state.lifecycle === "completed"
      ) {
        return state;
      }
      const existing = state.itemsById[action.questionId];
      if (!existing) {
        return state;
      }

      return {
        ...state,
        attemptRevision: Math.max(
          state.attemptRevision,
          action.conflict.attemptRevision
        ),
        itemsById: {
          ...state.itemsById,
          [action.questionId]: {
            ...existing,
            serverOptionKey: action.conflict.selectedOptionKey,
            serverFlagged: action.conflict.isFlagged,
            serverRevision: action.conflict.itemRevision,
            inFlightSeq: null,
            inFlightIdempotencyKey: null,
            lastError: null,
            conflict: {
              questionId: action.questionId,
              localChoice: {
                selectedOptionKey: existing.localOptionKey,
                isFlagged: existing.localFlagged,
              },
              serverChoice: {
                selectedOptionKey: action.conflict.selectedOptionKey,
                isFlagged: action.conflict.isFlagged,
                itemRevision: action.conflict.itemRevision,
              },
            },
          },
        },
      };
    }

    case "SAVE_FAILED": {
      if (action.generation !== state.generation) {
        return state;
      }
      const existing = state.itemsById[action.questionId];
      if (!existing) {
        return state;
      }

      return {
        ...state,
        itemsById: {
          ...state.itemsById,
          [action.questionId]: {
            ...existing,
            inFlightSeq: null,
            inFlightIdempotencyKey: action.keepIdempotencyKey
              ? existing.inFlightIdempotencyKey
              : null,
            lastError: action.message,
          },
        },
      };
    }

    case "RESOLVE_CONFLICT": {
      const existing = state.itemsById[action.questionId];
      if (!existing || !existing.conflict) {
        return state;
      }

      const nextSeq = existing.localSeq + 1;
      if (action.choice === "server") {
        return {
          ...state,
          itemsById: {
            ...state.itemsById,
            [action.questionId]: {
              ...existing,
              localOptionKey: existing.serverOptionKey,
              localFlagged: existing.serverFlagged,
              localSeq: nextSeq,
              ackedSeq: nextSeq,
              inFlightSeq: null,
              inFlightIdempotencyKey: null,
              conflict: null,
              lastError: null,
              updatedAt: action.nowMs,
            },
          },
        };
      }

      return {
        ...state,
        itemsById: {
          ...state.itemsById,
          [action.questionId]: {
            ...existing,
            localOptionKey: existing.conflict.localChoice.selectedOptionKey,
            localFlagged: existing.conflict.localChoice.isFlagged,
            localSeq: nextSeq,
            inFlightSeq: null,
            inFlightIdempotencyKey: null,
            conflict: null,
            lastError: null,
            updatedAt: action.nowMs,
          },
        },
      };
    }

    case "EXPIRY_REACHED": {
      if (state.lifecycle !== "active") {
        return state;
      }
      return {
        ...state,
        lifecycle: "confirming_expiry",
      };
    }

    case "SUBMIT_STARTED": {
      if (state.lifecycle === "completed") {
        return state;
      }
      return {
        ...state,
        lifecycle: "submitting",
        globalError: null,
      };
    }

    case "SUBMIT_FAILED": {
      if (state.lifecycle === "completed") {
        return state;
      }
      return {
        ...state,
        lifecycle: action.nextLifecycle ?? "active",
        globalError: action.message,
      };
    }

    case "ATTEMPT_COMPLETED": {
      if (action.generation !== state.generation) {
        return state;
      }
      const clearedItems: Record<string, ItemEditState> = {};
      for (const [id, item] of Object.entries(state.itemsById)) {
        clearedItems[id] = {
          ...item,
          inFlightSeq: null,
          inFlightIdempotencyKey: null,
        };
      }

      return {
        ...state,
        lifecycle: "completed",
        completion: action.completion,
        itemsById: clearedItems,
        globalError: null,
      };
    }

    case "SET_ONLINE":
      return { ...state, isOnline: action.isOnline };

    case "SET_LEADER_TAB":
      return { ...state, isLeaderTab: action.isLeaderTab };

    case "SET_STORAGE_AVAILABLE":
      return { ...state, storageAvailable: action.storageAvailable };

    case "SET_SESSION_EXPIRED":
      return { ...state, sessionExpired: action.sessionExpired };

    case "SET_CLOCK_UNCERTAIN":
      if (!state.clock) return state;
      return {
        ...state,
        clock: { ...state.clock, clockUncertain: action.clockUncertain },
      };

    default:
      return state;
  }
}
