import type { SectionCode } from "./scoring.server";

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

export interface SerializeAttemptInput {
  attempt: {
    id: string;
    packageVersionId: string;
    extendedTime: boolean;
    durationSeconds: number;
    status: string;
    attemptRevision: number;
    startedAt: Date;
    deadlineAt: Date;
    completedAt: Date | null;
    finishReason: string | null;
  };
  packageVersion: {
    packageKey: string;
    title: string;
  };
  ruleProfile: {
    code: string;
    label: string;
  };
  serverNow: Date;
  items?: Array<{
    id: string;
    position: number;
    section: SectionCode;
    topicCode: string;
    subtopicLabel: string;
    mathFormat: "plain" | "latex_inline";
    stem: string;
    stemImagesJson: unknown;
    options: Array<{
      position: number;
      optionKey: string;
      body: string;
      imageAssetId: string | null;
      imageAltText: string | null;
    }>;
    selectedOptionKey: string | null;
    isFlagged: boolean;
    itemRevision: number;
  }>;
}

function sanitizeStemImages(raw: unknown): AttemptStemImageView[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter(
      (entry): entry is Record<string, unknown> =>
        typeof entry === "object" && entry !== null
    )
    .map((entry) => ({
      assetId: String(entry.assetId ?? ""),
      path: String(entry.path ?? ""),
      mimeType: String(entry.mimeType ?? ""),
      width: Number(entry.width ?? 0),
      height: Number(entry.height ?? 0),
      altText: String(entry.altText ?? ""),
      ...(entry.caption !== undefined
        ? { caption: entry.caption === null ? null : String(entry.caption) }
        : {}),
    }));
}

export function serializeActiveAttempt(input: SerializeAttemptInput): AttemptView {
  const { attempt, packageVersion, ruleProfile, serverNow, items = [] } = input;

  if (attempt.status === "COMPLETED") {
    const reason =
      attempt.finishReason === "TIME_EXPIRED" ? "TIME_EXPIRED" : "MANUAL";
    return {
      id: attempt.id,
      packageKey: packageVersion.packageKey,
      packageVersionId: attempt.packageVersionId,
      packageTitle: packageVersion.title,
      state: "COMPLETED",
      startedAt: attempt.startedAt.toISOString(),
      deadlineAt: attempt.deadlineAt.toISOString(),
      serverNow: serverNow.toISOString(),
      resultId: attempt.id,
      reason,
      completedAt: (attempt.completedAt ?? attempt.deadlineAt).toISOString(),
    };
  }

  const sortedItems = [...items].sort((a, b) => a.position - b.position);

  return {
    id: attempt.id,
    packageKey: packageVersion.packageKey,
    packageVersionId: attempt.packageVersionId,
    packageTitle: packageVersion.title,
    ruleProfileCode: ruleProfile.code,
    ruleProfileLabel: ruleProfile.label,
    extendedTime: attempt.extendedTime,
    durationSeconds: attempt.durationSeconds,
    state: "IN_PROGRESS",
    startedAt: attempt.startedAt.toISOString(),
    deadlineAt: attempt.deadlineAt.toISOString(),
    serverNow: serverNow.toISOString(),
    attemptRevision: attempt.attemptRevision,
    items: sortedItems.map((item) => ({
      id: item.id,
      position: item.position,
      section: item.section,
      topicCode: item.topicCode,
      subtopicLabel: item.subtopicLabel,
      mathFormat: item.mathFormat,
      stem: item.stem,
      stemImages: sanitizeStemImages(item.stemImagesJson),
      options: [...item.options]
        .sort((a, b) => a.position - b.position)
        .map((opt) => ({
          key: opt.optionKey,
          text: opt.body,
          imageAssetId: opt.imageAssetId,
          imageAltText: opt.imageAltText,
        })),
      selectedOptionKey: item.selectedOptionKey,
      isFlagged: item.isFlagged,
      itemRevision: item.itemRevision,
    })),
  };
}
