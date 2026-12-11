import type { SectionCode } from "./types";

export const SECTION_ORDER: readonly SectionCode[] = ["TWK", "TIU", "TKP"];

export const SECTION_LABELS: Record<SectionCode, string> = {
  TWK: "Tes Wawasan Kebangsaan",
  TIU: "Tes Intelegensi Umum",
  TKP: "Tes Karakteristik Pribadi",
};

export function formatClock(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

export function formatWibTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .format(d)
      .replace(".", ":") + " WIB"
  );
}

export function formatWibDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatSavedTime(ms: number | null): string {
  if (ms === null) return "";
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(ms))
    .replace(".", ":");
}

/** Milestones (seconds) that trigger screen-reader announcements. */
export const TIMER_MILESTONES_SEC = [900, 300, 60, 15, 0] as const;

export function getMilestone(remainingMs: number): number | null {
  const sec = Math.max(0, Math.ceil(remainingMs / 1000));
  let reached: number | null = null;
  for (const m of TIMER_MILESTONES_SEC) {
    if (sec <= m) reached = m;
  }
  return reached;
}

export function milestoneMessage(milestoneSec: number): {
  text: string;
  assertive: boolean;
} {
  switch (milestoneSec) {
    case 900:
      return { text: "Sisa waktu 15 menit.", assertive: false };
    case 300:
      return {
        text: "Sisa waktu 5 menit. Periksa soal yang belum dijawab.",
        assertive: false,
      };
    case 60:
      return { text: "Sisa waktu 1 menit.", assertive: true };
    case 15:
      return { text: "Sisa waktu 15 detik.", assertive: true };
    default:
      return { text: "Waktu tryout telah berakhir.", assertive: true };
  }
}
