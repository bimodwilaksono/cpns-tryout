export interface DraftStoreScope {
  userId: string;
  attemptId: string;
  packageVersionId: string;
}

export interface DraftRecord {
  questionId: string;
  selectedOptionKey: string | null;
  isFlagged: boolean;
  baseRevision: number;
  seq: number;
  updatedAt: number;
}

interface StoredDraftEnvelope {
  version: 1;
  userId: string;
  attemptId: string;
  packageVersionId: string;
  savedAt: number;
  items: DraftRecord[];
}

const DRAFT_KEY_PREFIX = "tryoutcpns:draft:v1";

export function buildDraftStorageKey(scope: DraftStoreScope): string {
  return `${DRAFT_KEY_PREFIX}:${scope.userId}:${scope.attemptId}:${scope.packageVersionId}`;
}

function resolveStorage(explicit?: Storage | null): Storage | null {
  if (explicit !== undefined) {
    return explicit;
  }
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Strictly allowlists only recovery fields so question stems, answer keys,
 * explanations, or auth tokens are never persisted to browser storage.
 */
function sanitizeDraftRecord(raw: unknown): DraftRecord | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.questionId !== "string" || obj.questionId.length === 0) {
    return null;
  }
  const selectedOptionKey =
    obj.selectedOptionKey === null || typeof obj.selectedOptionKey === "string"
      ? obj.selectedOptionKey
      : null;
  const isFlagged = Boolean(obj.isFlagged);
  const baseRevision =
    typeof obj.baseRevision === "number" && Number.isFinite(obj.baseRevision)
      ? obj.baseRevision
      : 0;
  const seq =
    typeof obj.seq === "number" && Number.isFinite(obj.seq) ? obj.seq : 0;
  const updatedAt =
    typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt)
      ? obj.updatedAt
      : Date.now();

  return {
    questionId: obj.questionId,
    selectedOptionKey,
    isFlagged,
    baseRevision,
    seq,
    updatedAt,
  };
}

export function loadDrafts(
  scope: DraftStoreScope,
  explicitStorage?: Storage | null
): { items: DraftRecord[]; storageAvailable: boolean } {
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return { items: [], storageAvailable: false };
  }

  const key = buildDraftStorageKey(scope);
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return { items: [], storageAvailable: true };
    }
    const parsed = JSON.parse(raw) as Partial<StoredDraftEnvelope>;
    if (
      parsed.version !== 1 ||
      parsed.userId !== scope.userId ||
      parsed.attemptId !== scope.attemptId ||
      parsed.packageVersionId !== scope.packageVersionId ||
      !Array.isArray(parsed.items)
    ) {
      return { items: [], storageAvailable: true };
    }

    const sanitized = parsed.items
      .map(sanitizeDraftRecord)
      .filter((item): item is DraftRecord => item !== null);

    return { items: sanitized, storageAvailable: true };
  } catch {
    return { items: [], storageAvailable: false };
  }
}

export function saveDrafts(
  scope: DraftStoreScope,
  records: readonly DraftRecord[],
  explicitStorage?: Storage | null
): { ok: boolean; storageAvailable: boolean } {
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return { ok: false, storageAvailable: false };
  }

  const key = buildDraftStorageKey(scope);
  const sanitizedItems = records
    .map(sanitizeDraftRecord)
    .filter((item): item is DraftRecord => item !== null);

  try {
    if (sanitizedItems.length === 0) {
      storage.removeItem(key);
      return { ok: true, storageAvailable: true };
    }

    const envelope: StoredDraftEnvelope = {
      version: 1,
      userId: scope.userId,
      attemptId: scope.attemptId,
      packageVersionId: scope.packageVersionId,
      savedAt: Date.now(),
      items: sanitizedItems,
    };

    storage.setItem(key, JSON.stringify(envelope));
    return { ok: true, storageAvailable: true };
  } catch {
    return { ok: false, storageAvailable: false };
  }
}

export function clearDrafts(
  scope: DraftStoreScope,
  explicitStorage?: Storage | null
): void {
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(buildDraftStorageKey(scope));
  } catch {
    // Ignore storage errors when clearing
  }
}

export function clearAllUserDrafts(
  userId: string,
  explicitStorage?: Storage | null
): void {
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return;
  }

  const userPrefix = `${DRAFT_KEY_PREFIX}:${userId}:`;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(userPrefix)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      storage.removeItem(k);
    }
  } catch {
    // Ignore storage errors when clearing
  }
}
