import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { LayoutGrid, X } from "lucide-react";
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

  const answeredCount = tiles.filter((t) => t.answered).length;
  const flaggedCount = tiles.filter((t) => t.flagged).length;
  const unansweredCount = tiles.length - answeredCount;

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <Tabs.Root
        value={section}
        onValueChange={(v) => setSection(v as SectionCode)}
      >
        <Tabs.List
          aria-label="Bagian soal"
          className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1"
        >
          {SECTION_ORDER.map((code) => (
            <Tabs.Trigger
              key={code}
              value={code}
              className="min-h-10 rounded-md text-sm font-semibold text-[var(--ink-secondary)] data-[state=active]:bg-white data-[state=active]:text-[var(--brand-primary)] data-[state=active]:shadow-sm"
            >
              {code}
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
              className={`min-h-9 rounded-full border px-3 text-xs font-medium ${
                filter === f.value
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                  : "border-[var(--border-default)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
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
                          className={`relative flex w-full items-center justify-center rounded-md border text-sm font-semibold tabular-nums ${
                            touch ? "h-11 min-w-11" : "h-10"
                          } ${
                            t.answered
                              ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                              : t.flagged
                                ? "border-[var(--flag-accent)] bg-[var(--flag-tint)] text-[var(--flag-accent)]"
                                : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]"
                          } ${
                            isCurrent
                              ? "ring-2 ring-[var(--brand-primary)] ring-offset-2"
                              : ""
                          }`}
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

      <ul
        aria-label="Keterangan"
        className="space-y-1 text-xs text-[var(--ink-secondary)]"
      >
        <li>✓ Terjawab ({answeredCount})</li>
        <li>⚑ Ditandai ({flaggedCount})</li>
        <li>□ Belum dijawab ({unansweredCount})</li>
        <li className="font-medium text-[var(--ink-primary)]">
          Total: {answeredCount}/{tiles.length}
        </li>
      </ul>

      <button
        type="button"
        onClick={onFinish}
        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)]"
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

/** Mobile slide-up bottom sheet (75% height). */
export function QuestionNavigatorSheet({
  open,
  onOpenChange,
  sectionChipLabel,
  ...props
}: QuestionNavigatorProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sectionChipLabel: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <div className="flex items-center justify-between gap-2 lg:hidden">
        <span className="rounded-full bg-[var(--brand-tint)] px-3 py-1 text-xs font-semibold text-[var(--brand-primary)]">
          {sectionChipLabel}
        </span>
        <Dialog.Trigger asChild>
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 text-sm font-medium text-[var(--ink-primary)]"
          >
            <LayoutGrid className="h-4 w-4" aria-hidden="true" />
            Daftar ▾
          </button>
        </Dialog.Trigger>
      </div>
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
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-default)]"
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
