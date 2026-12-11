export type SectionCode = "TWK" | "TIU" | "TKP";

export interface AttemptOptionView {
  key: string;
  text: string;
  imageAssetId: string | null;
  imageAltText: string | null;
}

export interface AttemptStemImageView {
  assetId: string;
  path: string;
  mimeType: string;
  width: number;
  height: number;
  altText: string;
  caption?: string | null;
}

export interface AttemptItemView {
  id: string;
  position: number;
  section: SectionCode;
  topicCode: string;
  subtopicLabel: string;
  mathFormat: "plain" | "latex_inline";
  stem: string;
  stemImages: AttemptStemImageView[];
  options: AttemptOptionView[];
  selectedOptionKey: string | null;
  isFlagged: boolean;
  itemRevision: number;
}

export interface ActiveAttemptView {
  id: string;
  packageKey: string;
  packageVersionId: string;
  packageTitle: string;
  ruleProfileCode: string;
  ruleProfileLabel: string;
  extendedTime: boolean;
  durationSeconds: number;
  state: "IN_PROGRESS";
  startedAt: string;
  deadlineAt: string;
  serverNow: string;
  attemptRevision: number;
  items: AttemptItemView[];
}

export interface CompletedAttemptView {
  id: string;
  packageKey: string;
  packageVersionId: string;
  packageTitle: string;
  state: "COMPLETED";
  startedAt: string;
  deadlineAt: string;
  serverNow: string;
  resultId: string;
  reason: "MANUAL" | "TIME_EXPIRED";
  completedAt: string;
}

export type AttemptView = ActiveAttemptView | CompletedAttemptView;

export interface SaveAnswerPayload {
  selectedOptionKey: string | null;
  isFlagged: boolean;
  expectedItemRevision: number;
}

export interface SaveAnswerResponse {
  questionId: string;
  selectedOptionKey: string | null;
  isFlagged: boolean;
  itemRevision: number;
  attemptRevision: number;
  serverNow: string;
}

export interface SubmitAttemptResponse {
  attemptId: string;
  resultId: string;
  state: "COMPLETED";
  reason: "MANUAL" | "TIME_EXPIRED";
  completedAt: string;
}

export interface ItemRevisionConflictDetails {
  selectedOptionKey: string | null;
  isFlagged: boolean;
  itemRevision: number;
  attemptRevision: number;
  serverNow: string;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type SaveStatus =
  | "idle"
  | "saving"
  | "saved"
  | "offline_queued"
  | "reconnecting"
  | "error"
  | "conflict";

export type UrgencyTier =
  | "normal"
  | "caution"
  | "urgent"
  | "final_minute"
  | "expired";

export type AttemptLifecycle =
  | "loading"
  | "active"
  | "submitting"
  | "confirming_expiry"
  | "completed";

export type NavigatorFilter = "all" | "unanswered" | "flagged";

export interface ClockAnchor {
  anchorServerMs: number;
  anchorPerfMs: number;
  deadlineMs: number;
  lastSyncedAtMs: number;
  clockUncertain: boolean;
}

export interface ItemConflict {
  questionId: string;
  localChoice: {
    selectedOptionKey: string | null;
    isFlagged: boolean;
  };
  serverChoice: {
    selectedOptionKey: string | null;
    isFlagged: boolean;
    itemRevision: number;
  };
}

export interface ItemEditState {
  questionId: string;
  serverOptionKey: string | null;
  serverFlagged: boolean;
  serverRevision: number;
  localOptionKey: string | null;
  localFlagged: boolean;
  localSeq: number;
  ackedSeq: number;
  inFlightSeq: number | null;
  inFlightIdempotencyKey: string | null;
  conflict: ItemConflict | null;
  lastError: string | null;
  updatedAt: number;
}

export interface AttemptCompletionInfo {
  resultId: string;
  reason: "MANUAL" | "TIME_EXPIRED";
  completedAt: string;
}
