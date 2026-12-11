import { Link } from "react-router";
import {
  AlertCircle,
  CheckCircle2,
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
  compact = false,
}: {
  status: SaveStatus;
  lastSavedAtMs: number | null;
  pendingCount: number;
  compact?: boolean;
}) {
  let icon = (
    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success-accent)]" aria-hidden="true" />
  );
  let label = "Siap";
  let tone =
    "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]";

  switch (status) {
    case "saved":
      label = lastSavedAtMs
        ? `Tersimpan · ${formatSavedTime(lastSavedAtMs)}`
        : "Tersimpan";
      break;
    case "saving":
      icon = <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />;
      label = "Menyimpan…";
      break;
    case "offline_queued":
      icon = <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />;
      label = `Offline · ${pendingCount} antre`;
      tone = "border-[var(--warn-accent)] bg-[var(--warn-tint)] text-[var(--warn-accent)]";
      break;
    case "reconnecting":
      icon = <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />;
      label = "Menyambungkan ulang…";
      tone = "border-[var(--warn-accent)] bg-[var(--warn-tint)] text-[var(--warn-accent)]";
      break;
    case "error":
      icon = <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />;
      label = "Gagal menyimpan";
      tone = "border-[var(--danger-accent)] bg-[var(--danger-tint)] text-[var(--danger-accent)]";
      break;
    case "conflict":
      icon = <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />;
      label = "Perlu dicek";
      tone = "border-[var(--warn-accent)] bg-[var(--warn-tint)] text-[var(--warn-accent)]";
      break;
    default:
      break;
  }

  return (
    <span
      role="status"
      aria-live="polite"
      data-status={status}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium ${tone}`}
    >
      {icon}
      <span className={compact ? "sr-only sm:not-sr-only" : undefined}>{label}</span>
    </span>
  );
}

export interface AttemptTopBarProps {
  packageTitle: string;
  saveStatus: SaveStatus;
  lastSavedAtMs: number | null;
  pendingCount: number;
  remainingMs: number;
  tier: UrgencyTier;
  deadlineAt: string;
  onOpenShortcuts: () => void;
}

export function AttemptTopBar({
  packageTitle,
  saveStatus,
  lastSavedAtMs,
  pendingCount,
  remainingMs,
  tier,
  deadlineAt,
  onOpenShortcuts,
}: AttemptTopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/paket"
            onClick={(e) => {
              if (
                !window.confirm(
                  "Waktu tryout tetap berjalan jika Anda keluar. Tetap keluar dari halaman pengerjaan?"
                )
              ) {
                e.preventDefault();
              }
            }}
            className="hidden text-base font-semibold tracking-tight text-[var(--brand-primary)] sm:inline"
          >
            TryoutCPNS
          </Link>
          <h1 className="truncate text-sm font-medium text-[var(--ink-primary)]">
            {packageTitle}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <CountdownTimer
            layout="compact"
            remainingMs={remainingMs}
            tier={tier}
            deadlineAt={deadlineAt}
            className="lg:hidden"
          />
          <SaveStatusPill
            status={saveStatus}
            lastSavedAtMs={lastSavedAtMs}
            pendingCount={pendingCount}
            compact
          />
          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Pintasan keyboard (?)"
            className="inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Pintasan ?</span>
          </button>
        </div>
      </div>
    </header>
  );
}
