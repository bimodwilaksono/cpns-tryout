import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock } from "lucide-react";
import {
  formatClock,
  formatWibTime,
  getMilestone,
  milestoneMessage,
} from "../format";
import type { UrgencyTier } from "../types";

export interface CountdownTimerProps {
  remainingMs: number;
  tier: UrgencyTier;
  deadlineAt: string;
  layout: "card" | "compact";
  clockUncertain?: boolean;
  className?: string;
}

const TIER_STYLES: Record<UrgencyTier, string> = {
  normal:
    "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white",
  caution:
    "border-[var(--warn-accent)] bg-[var(--warn-tint)] text-[var(--warn-accent)]",
  urgent:
    "border-[var(--danger-accent)] bg-[var(--danger-tint)] text-[var(--danger-accent)]",
  final_minute:
    "border-[var(--danger-accent)] bg-[var(--danger-accent)] text-white",
  expired:
    "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]",
};

export const TIER_LABELS: Record<UrgencyTier, string> = {
  normal: "Waktu berjalan",
  caution: "Waktu tersisa 15 menit atau kurang",
  urgent: "Waktu tersisa 5 menit atau kurang",
  final_minute: "Menit terakhir",
  expired: "Waktu habis",
};

function TierIcon({ tier }: { tier: UrgencyTier }) {
  if (tier === "urgent" || tier === "final_minute") {
    return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  return <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

export function CountdownTimer({
  remainingMs,
  tier,
  deadlineAt,
  layout,
  clockUncertain = false,
  className = "",
}: CountdownTimerProps) {
  const clock = formatClock(remainingMs);
  const style = TIER_STYLES[tier];

  if (layout === "compact") {
    return (
      <div
        role="timer"
        aria-label={`Sisa waktu ${clock}. ${TIER_LABELS[tier]}`}
        data-tier={tier}
        className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-2.5 text-base font-semibold tabular-nums ${style} ${className}`.trim()}
      >
        <TierIcon tier={tier} />
        <span aria-hidden="true">{clock}</span>
      </div>
    );
  }

  return (
    <section
      aria-label="Sisa waktu"
      data-tier={tier}
      className={`rounded-xl border-2 p-4 ${style} ${className}`.trim()}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide opacity-90">
        <TierIcon tier={tier} />
        <span>Sisa waktu</span>
      </div>
      <div
        role="timer"
        aria-label={`Sisa waktu ${clock}`}
        className="mt-1 text-3xl font-semibold tabular-nums"
      >
        <span aria-hidden="true">{clock}</span>
      </div>
      <p className="mt-1 text-xs opacity-90">
        {tier === "normal" ? (
          <>Batas: {formatWibTime(deadlineAt)}</>
        ) : (
          <>
            {TIER_LABELS[tier]} · Batas: {formatWibTime(deadlineAt)}
          </>
        )}
      </p>
      {clockUncertain && (
        <p className="mt-1 text-xs">Menyinkronkan waktu dengan server…</p>
      )}
    </section>
  );
}

/**
 * Milestone-only announcements (15m / 5m / 1m / 15s / 0s). Render exactly once.
 */
export function TimerAnnouncer({ remainingMs }: { remainingMs: number }) {
  const lastMilestone = useRef<number | null>(null);
  const [message, setMessage] = useState<{
    text: string;
    assertive: boolean;
  } | null>(null);

  useEffect(() => {
    const milestone = getMilestone(remainingMs);
    if (milestone === lastMilestone.current) return;
    const previous = lastMilestone.current;
    lastMilestone.current = milestone;
    // Do not announce milestones that were already passed at load time.
    if (previous === null && remainingMs > 0 && milestone !== null) {
      // first observation: announce only if truly just reached
      setMessage(null);
      return;
    }
    if (milestone !== null) {
      setMessage(milestoneMessage(milestone));
    }
  }, [remainingMs]);

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {message && !message.assertive ? message.text : ""}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
      >
        {message?.assertive ? message.text : ""}
      </div>
    </>
  );
}
