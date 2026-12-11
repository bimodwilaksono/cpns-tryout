import { describe, expect, it, vi } from "vitest";
import {
  attemptReducer,
  buildClockAnchor,
  computeRemainingMs,
  createInitialAttemptState,
  deriveSaveStatus,
  getConflictItems,
  getPendingEditCount,
  getUrgencyTier,
  type AttemptAction,
  type AttemptState,
} from "../app/features/attempt/attemptReducer";
import {
  buildDraftStorageKey,
  clearDrafts,
  loadDrafts,
  saveDrafts,
  type DraftRecord,
} from "../app/features/attempt/draftStore";
import type { ActiveAttemptView } from "../app/features/attempt/types";

const Q1 = "11111111-1111-4111-8111-111111111111";
const Q2 = "22222222-2222-4222-8222-222222222222";

function makeAttempt(): ActiveAttemptView {
  const options = ["A", "B", "C", "D", "E"].map((key) => ({
    key,
    text: `Opsi ${key}`,
    imageAssetId: null,
    imageAltText: null,
  }));
  const item = (id: string, position: number) => ({
    id,
    position,
    section: "TWK" as const,
    topicCode: "pancasila",
    subtopicLabel: "Pancasila",
    mathFormat: "plain" as const,
    stem: "Soal",
    stemImages: [],
    options,
    selectedOptionKey: null,
    isFlagged: false,
    itemRevision: 0,
  });
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    packageKey: "paket-01",
    packageVersionId: "pv-1",
    packageTitle: "Paket 01",
    ruleProfileCode: "SKD_2026",
    ruleProfileLabel: "SKD 2026",
    extendedTime: false,
    durationSeconds: 6000,
    state: "IN_PROGRESS",
    startedAt: "2026-12-12T01:00:00.000Z",
    deadlineAt: "2026-12-12T02:40:00.000Z",
    serverNow: "2026-12-12T01:00:00.000Z",
    attemptRevision: 0,
    items: [item(Q1, 1), item(Q2, 2)],
  };
}

function run(state: AttemptState, ...actions: AttemptAction[]): AttemptState {
  return actions.reduce((s, a) => attemptReducer(s, a), state);
}

function initState(generation = 1): AttemptState {
  const attempt = makeAttempt();
  const clock = buildClockAnchor(attempt.serverNow, attempt.deadlineAt, 0, 0);
  return run(createInitialAttemptState({ isOnline: true }), {
    type: "INIT_FROM_SERVER",
    attempt,
    clock,
    generation,
    nowMs: 1000,
  });
}

function ack(
  questionId: string,
  key: string | null,
  rev: number,
  flagged = false
) {
  return {
    questionId,
    selectedOptionKey: key,
    isFlagged: flagged,
    itemRevision: rev,
    attemptRevision: rev,
    serverNow: "2026-12-12T01:00:05.000Z",
  };
}

describe("rapid selection while a save is in flight", () => {
  it("keeps B after A's ACK arrives", () => {
    let s = initState();
    s = run(
      s,
      { type: "SELECT_OPTION", questionId: Q1, optionKey: "A", nowMs: 1 },
      { type: "SAVE_STARTED", questionId: Q1, seq: 1, idempotencyKey: "k1", generation: 1 },
      { type: "SELECT_OPTION", questionId: Q1, optionKey: "B", nowMs: 2 }
    );
    expect(s.itemsById[Q1].localOptionKey).toBe("B");
    expect(s.itemsById[Q1].localSeq).toBe(2);

    s = run(s, {
      type: "SAVE_SUCCEEDED",
      response: ack(Q1, "A", 1),
      ackedSeq: 1,
      generation: 1,
      nowMs: 3,
    });

    const item = s.itemsById[Q1];
    expect(item.localOptionKey).toBe("B");
    expect(item.serverOptionKey).toBe("A");
    expect(item.serverRevision).toBe(1);
    expect(item.ackedSeq).toBe(1);
    expect(item.localSeq).toBe(2);
    expect(getPendingEditCount(s)).toBe(1);

    s = run(
      s,
      { type: "SAVE_STARTED", questionId: Q1, seq: 2, idempotencyKey: "k2", generation: 1 },
      {
        type: "SAVE_SUCCEEDED",
        response: ack(Q1, "B", 2),
        ackedSeq: 2,
        generation: 1,
        nowMs: 4,
      }
    );
    expect(s.itemsById[Q1].localOptionKey).toBe("B");
    expect(s.itemsById[Q1].serverOptionKey).toBe("B");
    expect(getPendingEditCount(s)).toBe(0);
    expect(deriveSaveStatus(s)).toBe("saved");
  });
});

describe("monotonic countdown clock", () => {
  it("ignores device wall-clock changes", () => {
    const attempt = makeAttempt();
    const clock = buildClockAnchor(attempt.serverNow, attempt.deadlineAt, 1000, 1000);
    const base = computeRemainingMs(clock, 1000);
    expect(base).toBe(6000 * 1000);

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
      const afterJumpForward = computeRemainingMs(clock, 1000 + 60_000);
      vi.setSystemTime(new Date("2001-01-01T00:00:00Z"));
      const afterJumpBack = computeRemainingMs(clock, 1000 + 60_000);
      expect(afterJumpForward).toBe(base - 60_000);
      expect(afterJumpBack).toBe(base - 60_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never returns negative remaining time", () => {
    const clock = buildClockAnchor(
      "2026-12-12T01:00:00.000Z",
      "2026-12-12T01:00:10.000Z",
      0,
      0
    );
    expect(computeRemainingMs(clock, 60_000)).toBe(0);
    expect(computeRemainingMs(null, 5)).toBe(0);
  });

  it("flags high latency as uncertain", () => {
    const clock = buildClockAnchor(
      "2026-12-12T01:00:00.000Z",
      "2026-12-12T02:00:00.000Z",
      0,
      12_000
    );
    expect(clock.clockUncertain).toBe(true);
  });

  it("maps every urgency tier", () => {
    const min = 60_000;
    expect(getUrgencyTier(90 * min)).toBe("normal");
    expect(getUrgencyTier(15 * min + 1)).toBe("normal");
    expect(getUrgencyTier(15 * min)).toBe("caution");
    expect(getUrgencyTier(5 * min + 1)).toBe("caution");
    expect(getUrgencyTier(5 * min)).toBe("urgent");
    expect(getUrgencyTier(min + 1)).toBe("urgent");
    expect(getUrgencyTier(min)).toBe("final_minute");
    expect(getUrgencyTier(1)).toBe("final_minute");
    expect(getUrgencyTier(0)).toBe("expired");
    expect(getUrgencyTier(-500)).toBe("expired");
  });
});

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  key(i: number) {
    return Array.from(this.map.keys())[i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

describe("draftStore", () => {
  const scope = { userId: "u1", attemptId: "a1", packageVersionId: "pv1" };

  it("persists only allowlisted recovery fields", () => {
    const storage = new MemoryStorage();
    const dirty = {
      questionId: Q1,
      selectedOptionKey: "C",
      isFlagged: true,
      baseRevision: 3,
      seq: 2,
      updatedAt: 123,
      stem: "SECRET STEM",
      correctOptionKey: "A",
      explanation: "SECRET EXPLANATION",
      points: 5,
      sessionToken: "tok_123",
    } as unknown as DraftRecord;

    saveDrafts(scope, [dirty], storage);
    const raw = storage.getItem(buildDraftStorageKey(scope)) ?? "";
    for (const forbidden of [
      "SECRET STEM",
      "correctOptionKey",
      "SECRET EXPLANATION",
      "points",
      "sessionToken",
      "tok_123",
    ]) {
      expect(raw).not.toContain(forbidden);
    }
    const loaded = loadDrafts(scope, storage);
    expect(loaded.items).toEqual([
      {
        questionId: Q1,
        selectedOptionKey: "C",
        isFlagged: true,
        baseRevision: 3,
        seq: 2,
        updatedAt: 123,
      },
    ]);
  });

  it("scopes by userId, attemptId and packageVersionId", () => {
    const storage = new MemoryStorage();
    const rec: DraftRecord = {
      questionId: Q1,
      selectedOptionKey: "B",
      isFlagged: false,
      baseRevision: 0,
      seq: 1,
      updatedAt: 1,
    };
    saveDrafts(scope, [rec], storage);

    expect(loadDrafts(scope, storage).items).toHaveLength(1);
    expect(loadDrafts({ ...scope, userId: "u2" }, storage).items).toHaveLength(0);
    expect(loadDrafts({ ...scope, attemptId: "a2" }, storage).items).toHaveLength(0);
    expect(
      loadDrafts({ ...scope, packageVersionId: "pv2" }, storage).items
    ).toHaveLength(0);

    clearDrafts(scope, storage);
    expect(loadDrafts(scope, storage).items).toHaveLength(0);
  });

  it("reports storage unavailable without throwing", () => {
    expect(loadDrafts(scope, null).storageAvailable).toBe(false);
    expect(saveDrafts(scope, [], null).ok).toBe(false);
  });
});

describe("ITEM_REVISION_CONFLICT handling", () => {
  it("preserves both local and server choices without silent overwrite", () => {
    let s = initState();
    s = run(
      s,
      { type: "SELECT_OPTION", questionId: Q1, optionKey: "A", nowMs: 1 },
      { type: "SAVE_STARTED", questionId: Q1, seq: 1, idempotencyKey: "k1", generation: 1 },
      {
        type: "SAVE_CONFLICT",
        questionId: Q1,
        generation: 1,
        conflict: {
          selectedOptionKey: "D",
          isFlagged: false,
          itemRevision: 4,
          attemptRevision: 9,
          serverNow: "2026-12-12T01:00:05.000Z",
        },
      }
    );

    const item = s.itemsById[Q1];
    expect(item.conflict).toEqual({
      questionId: Q1,
      localChoice: { selectedOptionKey: "A", isFlagged: false },
      serverChoice: { selectedOptionKey: "D", isFlagged: false, itemRevision: 4 },
    });
    expect(item.localOptionKey).toBe("A");
    expect(item.serverOptionKey).toBe("D");
    expect(getConflictItems(s)).toHaveLength(1);
    expect(deriveSaveStatus(s)).toBe("conflict");

    // Edits are blocked until the user resolves the conflict.
    const blocked = run(s, {
      type: "SELECT_OPTION",
      questionId: Q1,
      optionKey: "C",
      nowMs: 5,
    });
    expect(blocked.itemsById[Q1].localOptionKey).toBe("A");

    const keepServer = run(s, {
      type: "RESOLVE_CONFLICT",
      questionId: Q1,
      choice: "server",
      nowMs: 6,
    });
    expect(keepServer.itemsById[Q1].localOptionKey).toBe("D");
    expect(keepServer.itemsById[Q1].conflict).toBeNull();
    expect(getPendingEditCount(keepServer)).toBe(0);

    const keepLocal = run(s, {
      type: "RESOLVE_CONFLICT",
      questionId: Q1,
      choice: "local",
      nowMs: 6,
    });
    expect(keepLocal.itemsById[Q1].localOptionKey).toBe("A");
    expect(keepLocal.itemsById[Q1].serverRevision).toBe(4);
    expect(getPendingEditCount(keepLocal)).toBe(1);
  });

  it("ignores stale-generation responses", () => {
    let s = initState(2);
    s = run(
      s,
      { type: "SELECT_OPTION", questionId: Q1, optionKey: "B", nowMs: 1 },
      { type: "SAVE_STARTED", questionId: Q1, seq: 1, idempotencyKey: "k1", generation: 2 }
    );
    const before = s;

    const afterStaleAck = run(s, {
      type: "SAVE_SUCCEEDED",
      response: ack(Q1, "B", 7),
      ackedSeq: 1,
      generation: 1,
      nowMs: 3,
    });
    expect(afterStaleAck).toBe(before);

    const afterStaleConflict = run(s, {
      type: "SAVE_CONFLICT",
      questionId: Q1,
      generation: 1,
      conflict: {
        selectedOptionKey: "E",
        isFlagged: true,
        itemRevision: 9,
        attemptRevision: 9,
        serverNow: "2026-12-12T01:00:05.000Z",
      },
    });
    expect(afterStaleConflict).toBe(before);

    const afterStaleFailure = run(s, {
      type: "SAVE_FAILED",
      questionId: Q1,
      message: "x",
      generation: 1,
    });
    expect(afterStaleFailure).toBe(before);
  });
});
