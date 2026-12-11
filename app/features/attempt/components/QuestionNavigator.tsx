import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { X } from "lucide-react";
import { SECTION_ORDER } from "../format";
import type { NavigatorFilter, SectionCode } from "../types";

export interface NavigatorTile {
  questionId: string;
  number: number;
  section: SectionCode;
  answered: boolean;
  flagged: boolean;
}

export interface QuestionNavigatorProps {
  tiles: NavigatorTile[];
  currentId: string | null;
  onSelect: (questionId: string) => void;
  onFinish: () => void;
  /** Larger 44px tiles and 5 columns for touch. */
  touch?: boolean;
}

const FILTERS: Array<{ value: NavigatorFilter; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "unanswered", label: "Belum" },
  { value: "flagged", label: "Ditandai" },
];

function tileStateLabel(t: NavigatorTile): string {
  if (t.answered && t.flagged) return "terjawab dan ditandai";
  if (t.answered) return "terjawab";
  if (t.flagged) return "ditandai, belum dijawab";
  return "belum dijawab";
}

function tileClasses(t: NavigatorTile, isCurrent: boolean): string {
  if (isCurrent) {
    return "border-2 border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-navy)] font-semibold";
  }
  if (t.answered) {
    return "border-[var(--success-accent)] bg-[var(--success-tint)] text-[var(--ink-primary)]";
  }
  if (t.flagged) {
    return "border-[var(--flag-accent)] bg-[var(--flag-tint)] text-[var(--flag-accent)]";
  }
  return "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]";
}

function NavigatorPanel({
  tiles,
  currentId,
  onSelect,
  onFinish,
  touch = false,
}: QuestionNavigatorProps) {
  const current = tiles.find((t) => t.questionId === currentId) ?? null;
  const [section, setSection] = useState<SectionCode>(current?.section ?? "TWK");
  const [filter, setFilter] = useState<NavigatorFilter>("all");

  useEffect(() => {
    if (current) setSection(current.section);
  }, [current?.section]); // eslint-disable-line react-hooks/exhaustive-deps

  const sectionTilesAll = SECTION_ORDER.map((code) => ({
    code,
    tiles: tiles.filter((t) => t.section === code),
  }));
  const activeTiles = tiles.filter((t) => t.section === section);
  const answeredIn = activeTiles.filter((t) => t.answered).length;
  const flaggedIn = activeTiles.filter((t) => t.flagged).length;
  const unansweredIn = activeTiles.length - answeredIn;

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <Tabs.Root
        value={section}
        onValueChange={(v) => setSection(v as SectionCode)}
      >
        <Tabs.List
          aria-label="Bagian soal"
          className="flex gap-5 border-b border-[var(--border-default)]"
        >
          {sectionTilesAll.map(({ code, tiles: sectionAll }) => (
            <Tabs.Trigger
              key={code}
              value={code}
              className="-mb-px inline-flex items-baseline gap-1 border-b-2 border-transparent pb-2 text-sm font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] data-[state=active]:border-[var(--brand-primary)] data-[state=active]:text-[var(--brand-primary)]"
            >
              {code}
              <span
                aria-hidden="true"
                className="text-xs font-normal text-[var(--ink-secondary)]"
              >
                {sectionAll.length}
              </span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <div
          role="group"
          aria-label="Filter soal"
          className="mt-3 flex flex-wrap gap-1.5"
        >
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={`min-h-9 rounded-md border px-3 text-xs font-medium ${
                filter === f.value
                  ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                  : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {SECTION_ORDER.map((code) => {
          const sectionTiles = tiles
            .filter((t) => t.section === code)
            .filter((t) =>
              filter === "all"
                ? true
                : filter === "unanswered"
                  ? !t.answered
                  : t.flagged
            );
          return (
            <Tabs.Content key={code} value={code} className="mt-3 focus:outline-none">
              {sectionTiles.length === 0 ? (
                <p className="py-4 text-center text-sm text-[var(--ink-secondary)]">
                  Tidak ada soal pada filter ini.
                </p>
              ) : (
                <ul
                  className={`grid gap-1.5 ${touch ? "grid-cols-5" : "grid-cols-6"}`}
                >
                  {sectionTiles.map((t) => {
                    const isCurrent = t.questionId === currentId;
                    return (
                      <li key={t.questionId}>
                        <button
                          type="button"
                          onClick={() => onSelect(t.questionId)}
                          aria-current={isCurrent ? "step" : undefined}
                          aria-label={`Soal ${t.number}, ${tileStateLabel(t)}`}
                          data-nav-tile={t.questionId}
                          className={`relative flex w-full items-center justify-center rounded-md text-sm tabular-nums ${
                            touch ? "h-11 min-w-11" : "h-10"
                          } ${tileClasses(t, isCurrent)}`}
                        >
                          <span aria-hidden="true">{t.number}</span>
                          {t.answered && (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-0 left-0.5 text-[10px] leading-none"
                            >
                              ✓
                            </span>
                          )}
                          {t.flagged && (
                            <span
                              aria-hidden="true"
                              className="absolute right-0.5 top-0 text-[10px] leading-none text-[var(--flag-accent)]"
                            >
                              ⚑
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Tabs.Content>
          );
        })}
      </Tabs.Root>

      <p className="text-xs text-[var(--ink-secondary)]">
        Bagian {section}: {answeredIn} terjawab, {flaggedIn} ditandai,{" "}
        {unansweredIn} belum dijawab.
      </p>

      <ul
        aria-label="Keterangan"
        className="grid grid-cols-2 gap-1 text-xs text-[var(--ink-secondary)]"
      >
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border border-[var(--success-accent)] bg-[var(--success-tint)] text-[8px] text-[var(--success-accent)]"
          >
            ✓
          </span>
          Sudah dijawab
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border border-[var(--flag-accent)] bg-[var(--flag-tint)] text-[8px] text-[var(--flag-accent)]"
          >
            ⚑
          </span>
          Ditandai
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-flex h-3.5 w-3.5 rounded-[3px] border-2 border-[var(--brand-primary)] bg-[var(--brand-tint)]"
          />
          Sedang dibuka
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-flex h-3.5 w-3.5 rounded-[3px] border border-[var(--border-default)] bg-[var(--bg-surface)]"
          />
          Belum dijawab
        </li>
      </ul>

      <dl className="space-y-1 border-t border-[var(--border-default)] pt-2 text-xs text-[var(--ink-secondary)]">
        {sectionTilesAll.map(({ code, tiles: sectionAll }) => (
          <div key={code} className="flex items-center justify-between gap-2">
            <dt className="tabular-nums">
              {code} {sectionAll.length} soal
            </dt>
            <dd className="tabular-nums">
              {sectionAll.filter((t) => t.answered).length} terjawab
            </dd>
          </div>
        ))}
      </dl>

      <button
        type="button"
        onClick={onFinish}
        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--brand-navy)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-primary)]"
      >
        Selesaikan Tryout
      </button>
    </div>
  );
}

/** Desktop sticky right-rail card. */
export function QuestionNavigator(props: QuestionNavigatorProps) {
  return (
    <section
      aria-label="Navigasi soal"
      className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
    >
      <h2 className="mb-3 text-sm font-semibold text-[var(--ink-primary)]">
        Navigasi Soal
      </h2>
      <NavigatorPanel {...props} />
    </section>
  );
}

/** Mobile slide-up bottom sheet (75% height). Opened from the "Daftar" button in the top bar. */
export function QuestionNavigatorSheet({
  open,
  onOpenChange,
  ...props
}: QuestionNavigatorProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex h-[75vh] flex-col rounded-t-2xl border-t border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xl focus:outline-none">
          <div className="mb-3 flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold text-[var(--ink-primary)]">
              Navigasi Soal
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Tutup navigasi soal"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-strong)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Pilih nomor soal untuk berpindah. Tekan Esc untuk menutup.
          </Dialog.Description>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <NavigatorPanel
              {...props}
              touch
              onSelect={(id) => {
                props.onSelect(id);
                onOpenChange(false);
              }}
              onFinish={() => {
                onOpenChange(false);
                props.onFinish();
              }}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}