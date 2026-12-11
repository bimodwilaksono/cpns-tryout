import {
  AlertCircle,
  Check,
  CloudOff,
  Keyboard,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { CountdownTimer } from "./CountdownTimer";
import { formatSavedTime } from "../format";
import type { SaveStatus, UrgencyTier } from "../types";

export function SaveStatusPill({
  status,
  lastSavedAtMs,
  pendingCount,
}: {
  status: SaveStatus;
  lastSavedAtMs: number | null;
  pendingCount: number;
}) {
  let icon = <Check className="h-4 w-4 text-[var(--success-accent)]" aria-hidden="true" />;
  let label = "Siap";
  let tone = "text-[var(--ink-secondary)]";

  switch (status) {
    case "saved":
      label = lastSavedAtMs
        ? `Tersimpan pukul ${formatSavedTime(lastSavedAtMs)}`
        : "Tersimpan";
      tone = "text-[var(--success-accent)]";
      break;
    case "saving":
      icon = <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />;
      label = "Menyimpan…";
      break;
    case "offline_queued":
      icon = <CloudOff className="h-4 w-4" aria-hidden="true" />;
      label = `Offline · ${pendingCount} antre`;
      tone = "text-[var(--flag-accent)]";
      break;
    case "reconnecting":
      icon = <RefreshCw className="h-4 w-4" aria-hidden="true" />;
      label = "Menyambungkan ulang…";
      tone = "text-[var(--flag-accent)]";
      break;
    case "error":
      icon = <AlertCircle className="h-4 w-4" aria-hidden="true" />;
      label = "Gagal menyimpan";
      tone = "text-[var(--danger-accent)]";
      break;
    case "conflict":
      icon = <AlertCircle className="h-4 w-4" aria-hidden="true" />;
      label = "Perlu dicek";
      tone = "text-[var(--danger-accent)]";
      break;
    default:
      break;
  }

  return (
    <span
      role="status"
      aria-live="polite"
      data-status={status}
      className={`hidden min-w-0 items-center gap-1.5 text-xs font-medium lg:inline-flex ${tone}`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}

export interface AttemptTopBarProps {
  packageTitle: string;
  mobileCounter: string;
  saveStatus: SaveStatus;
  lastSavedAtMs: number | null;
  pendingCount: number;
  remainingMs: number;
  tier: UrgencyTier;
  deadlineAt: string;
  onOpenShortcuts: () => void;
  onOpenNavigator: () => void;
}

export function AttemptTopBar({
  packageTitle,
  mobileCounter,
  saveStatus,
  lastSavedAtMs,
  pendingCount,
  remainingMs,
  tier,
  deadlineAt,
  onOpenShortcuts,
  onOpenNavigator,
}: AttemptTopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-b-[var(--border-default)] border-t-[3px] border-t-[var(--brand-navy)] bg-[var(--bg-surface)]">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--brand-navy)] lg:hidden">
            {mobileCounter}
          </span>
          <h1 className="hidden truncate text-sm font-medium text-[var(--ink-primary)] lg:block">
            {packageTitle}
          </h1>
          <SaveStatusPill
            status={saveStatus}
            lastSavedAtMs={lastSavedAtMs}
            pendingCount={pendingCount}
          />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <CountdownTimer
            layout="compact"
            remainingMs={remainingMs}
            tier={tier}
            deadlineAt={deadlineAt}
            className="lg:hidden"
          />
          <button
            type="button"
            onClick={onOpenNavigator}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] lg:hidden"
          >
            Daftar
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Pintasan keyboard (?)"
            className="inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Pintasan (?)</span>
          </button>
        </div>
      </div>
    </header>
  );
}