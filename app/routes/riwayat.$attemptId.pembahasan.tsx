import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, Flag, LayoutGrid, X } from "lucide-react";
import type { Route } from "./+types/riwayat.$attemptId.pembahasan";
import { getDb } from "~/db";
import { requirePageUser } from "~/lib/session.server";
import { getResultReview, getResultSummary } from "~/services/results.server";
import type { ReviewItem, ReviewOption } from "~/services/results.server";
import { ImageLightbox } from "~/components/ImageLightbox";
import { RichMathText } from "~/components/RichMathText";
import { KeyboardShortcutsDialog, REVIEW_SHORTCUTS } from "~/features/attempt/components/KeyboardShortcutsDialog";
import { SECTION_LABELS, formatWibDate } from "~/features/attempt/format";
import type { SectionCode } from "~/features/attempt/types";

export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await requirePageUser(request);
  const attemptId = params.attemptId;
  if (!attemptId) {
    throw new Response("Pembahasan tidak ditemukan.", { status: 404 });
  }
  const db = getDb();
  const [review, summary] = await Promise.all([
    getResultReview(db, { userId: user.id, attemptId }),
    getResultSummary(db, { userId: user.id, attemptId }),
  ]);
  if (!review || !summary) {
    throw new Response("Pembahasan tidak ditemukan.", { status: 404 });
  }
  return { review, summary: { attemptId: summary.attemptId, shortId: summary.shortId } };
}

export function meta() {
  return [{ title: "Pembahasan Soal · TryoutCPNS" }];
}

type StatusFilter = "semua" | "perlu_tinjau" | "benar" | "kosong" | "ditandai";
type ReviewState = "benar" | "parsial" | "salah" | "kosong";

const SECTION_FILTERS: Array<{ value: SectionCode | "semua"; label: string }> = [
  { value: "semua", label: "Semua" },
  { value: "TWK", label: "TWK" },
  { value: "TIU", label: "TIU" },
  { value: "TKP", label: "TKP" },
];
const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: "semua", label: "Semua" },
  { value: "perlu_tinjau", label: "Perlu ditinjau" },
  { value: "benar", label: "Benar" },
  { value: "kosong", label: "Kosong" },
  { value: "ditandai", label: "Ditandai" },
];

function getReviewState(item: ReviewItem): ReviewState {
  if (item.selectedOptionKey === null) return "kosong";
  if (item.awardedPoints >= item.maxPoints && item.maxPoints > 0) return "benar";
  if (item.section === "TKP" && item.awardedPoints > 0) return "parsial";
  if (item.section === "TKP") return "parsial";
  return "salah";
}

const STATE_LABEL: Record<ReviewState, string> = {
  benar: "benar / skor maksimal",
  parsial: "skor parsial",
  salah: "salah",
  kosong: "kosong",
};

// Distinct symbols carry outcomes alongside the user-selected palette.
const STATE_TONE: Record<ReviewState, string> = {
  benar: "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]",
  parsial: "border-[#6B46A1] bg-[#F1EAF8] text-[#6B46A1]",
  salah: "border-[var(--danger-accent)] bg-[var(--danger-tint)] text-[var(--danger-accent)]",
  kosong: "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]",
};

const STATE_SYMBOL: Record<ReviewState, string> = {
  benar: "✓",
  parsial: "~",
  salah: "×",
  kosong: "−",
};

const LEGEND_OUTCOMES: Array<{ state: ReviewState; label: string }> = [
  { state: "benar", label: "Benar / skor maksimal" },
  { state: "salah", label: "Salah" },
  { state: "parsial", label: "Skor parsial" },
  { state: "kosong", label: "Tidak dijawab" },
];

function matchesStatus(item: ReviewItem, status: StatusFilter): boolean {
  const s = getReviewState(item);
  switch (status) {
    case "perlu_tinjau":
      return s !== "benar";
    case "benar":
      return s === "benar";
    case "kosong":
      return s === "kosong";
    case "ditandai":
      return item.isFlagged;
    default:
      return true;
  }
}

interface StemImage {
  assetId: string;
  altText: string;
  width?: number;
  height?: number;
  caption?: string | null;
}

function toStemImages(raw: unknown[]): StemImage[] {
  const out: StemImage[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.assetId !== "string" || !e.assetId) continue;
    out.push({
      assetId: e.assetId,
      altText: typeof e.altText === "string" ? e.altText : "",
      width: typeof e.width === "number" ? e.width : undefined,
      height: typeof e.height === "number" ? e.height : undefined,
      caption: typeof e.caption === "string" ? e.caption : null,
    });
  }
  return out;
}

function renderReference(ref: unknown, index: number) {
  if (typeof ref === "string") return <li key={index}>{ref}</li>;
  if (typeof ref === "object" && ref !== null) {
    const r = ref as Record<string, unknown>;
    const label = [r.title, r.label, r.citation, r.name, r.source].find(
      (v): v is string => typeof v === "string" && v.length > 0
    );
    const url = typeof r.url === "string" && /^https?:\/\//i.test(r.url) ? r.url : null;
    const text = label ?? url ?? JSON.stringify(ref);
    return (
      <li key={index}>
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className="underline">
            {text}
          </a>
        ) : (
          text
        )}
      </li>
    );
  }
  return null;
}

function ReviewOptionRow({ item, opt }: { item: ReviewItem; opt: ReviewOption }) {
  const isTkp = item.section === "TKP";
  const selected = item.selectedOptionKey === opt.key;
  const isBest = item.bestOptionKey === opt.key;
  const selectedCorrect = selected && isBest;

  let rowCls = "border-[var(--border-default)] bg-[var(--bg-surface)]";
  let scoreCls = "text-[var(--ink-secondary)]";
  if (isBest) {
    rowCls = "border-[var(--success-accent)] bg-[var(--success-tint)]";
    scoreCls = "text-[var(--success-accent)]";
  } else if (selected && isTkp) {
    rowCls = "border-[var(--brand-primary)] bg-[var(--brand-tint)]";
    scoreCls = "text-[var(--brand-primary)]";
  } else if (selected) {
    rowCls = "border-[var(--danger-accent)] bg-[var(--danger-tint)]";
    scoreCls = "text-[var(--danger-accent)]";
  }

  return (
    <li
      className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border-2 px-3.5 py-3 ${rowCls}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          aria-hidden="true"
          className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-sm font-semibold ${
            selected && (isTkp || isBest || selectedCorrect)
              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
              : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
          }`}
        >
          {opt.key}
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-base leading-relaxed text-[var(--ink-primary)]">
            <span className="sr-only">Opsi {opt.key}: </span>
            <RichMathText text={opt.text} mathFormat={item.mathFormat} />
          </p>
          {opt.imageAssetId && (
            <img
              src={`/api/assets/${encodeURIComponent(opt.imageAssetId)}`}
              alt={opt.imageAltText ?? `Gambar opsi ${opt.key}`}
              loading="lazy"
              className="block h-auto max-h-48 max-w-full rounded border border-[var(--border-default)] bg-white"
            />
          )}
          <span className="flex flex-wrap items-center gap-2 text-xs font-medium">
            {isBest && (
              <span className="text-[var(--success-accent)]">
                ✓ {isTkp ? "Skor Tertinggi" : "Kunci Jawaban"}
              </span>
            )}
            {selected &&
              (isTkp ? (
                <span className="text-[var(--brand-primary)]">✓ Pilihan Anda</span>
              ) : selectedCorrect ? (
                <span className="text-[var(--success-accent)]">
                  ✓ Jawaban Anda · kunci
                </span>
              ) : (
                <span className="text-[var(--danger-accent)]">✗ Jawaban Anda</span>
              ))}
          </span>
        </div>
      </div>
      {isTkp && (
        <span
          className={`shrink-0 text-sm font-semibold tabular-nums ${scoreCls}`}
        >
          +{opt.points} poin
        </span>
      )}
    </li>
  );
}

function ReviewCard({
  item,
  number,
  total,
}: {
  item: ReviewItem;
  number: number;
  total: number;
}) {
  const state = getReviewState(item);
  const isTkp = item.section === "TKP";
  const images = toStemImages(item.stemImages);
  const { explanation } = item;
  const rationales = explanation.optionRationales;

  return (
    <article className="space-y-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-6">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--border-default)] pb-2">
          <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
            Soal {number}
            <span
              aria-hidden="true"
              className="font-normal text-[var(--ink-secondary)]"
            >
              {" "}
              dari {total}
            </span>
          </h2>
          <p className="text-xs text-[var(--ink-secondary)]">
            {item.section} · {item.subtopicLabel ?? SECTION_LABELS[item.section]}
            {item.isFlagged && (
              <span className="ml-2 inline-flex items-center gap-1 font-medium text-[var(--flag-accent)]">
                <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                Ditandai
              </span>
            )}
          </p>
        </div>
        <p className="text-xs text-[var(--ink-secondary)]">
          {state === "kosong"
            ? "Tidak dijawab"
            : `Skor Anda: +${item.awardedPoints} dari +${item.maxPoints}`}
          {isTkp && item.bestOptionKey ? ` · Opsi terbaik: ${item.bestOptionKey}` : ""}
        </p>
      </header>

      <div className="max-w-full overflow-x-auto">
        <div className="max-w-[68ch] text-base leading-relaxed text-[var(--ink-primary)]">
          <RichMathText text={item.stem} mathFormat={item.mathFormat} />
        </div>
      </div>
      {images.length > 0 && (
        <div className="space-y-3">
          {images.map((img) => (
            <ImageLightbox key={img.assetId} {...img} />
          ))}
        </div>
      )}

      <ul aria-label={`Pilihan jawaban soal ${number}`} className="space-y-2.5">
        {item.options.map((opt) => (
          <ReviewOptionRow key={opt.key} item={item} opt={opt} />
        ))}
      </ul>

      <section
        aria-label="Pembahasan"
        className="space-y-3 rounded-lg border-l-[3px] border-l-[var(--brand-primary)] bg-[var(--bg-subtle)] p-4"
      >
        <h3 className="font-editorial text-base font-bold text-[var(--brand-navy)]">
          Pembahasan
        </h3>
        {explanation.summary && (
          <p className="text-base font-medium leading-relaxed text-[var(--ink-primary)]">
            <RichMathText text={explanation.summary} mathFormat={item.mathFormat} />
          </p>
        )}
        {explanation.rationale && (
          <p className="text-sm leading-relaxed text-[var(--ink-primary)]">
            <RichMathText text={explanation.rationale} mathFormat={item.mathFormat} />
          </p>
        )}
        {rationales && Object.keys(rationales).length > 0 && (
          <div>
            <h4 className="mb-1 text-xs font-semibold text-[var(--ink-secondary)]">
              Analisis opsi
            </h4>
            <dl className="divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)]">
              {item.options.map((opt) =>
                rationales[opt.key] ? (
                  <div key={opt.key} className="flex gap-3 px-3 py-2 text-sm">
                    <dt className="w-16 shrink-0 font-semibold">
                      {opt.key}
                      {isTkp && (
                        <span className="block text-xs font-normal tabular-nums text-[var(--ink-secondary)]">
                          +{opt.points} poin
                        </span>
                      )}
                    </dt>
                    <dd className="min-w-0 flex-1">
                      <RichMathText text={rationales[opt.key]} mathFormat={item.mathFormat} />
                    </dd>
                  </div>
                ) : null
              )}
            </dl>
          </div>
        )}
        {explanation.references.length > 0 && (
          <div>
            <h4 className="mb-1 text-xs font-semibold text-[var(--ink-secondary)]">
              Referensi
            </h4>
            <ul className="list-disc space-y-0.5 pl-5 text-sm text-[var(--ink-secondary)]">
              {explanation.references.map(renderReference)}
            </ul>
          </div>
        )}
      </section>
    </article>
  );
}

export function ReviewNavigatorList({
  entries,
  activeId,
  onSelect,
  touch,
}: {
  entries: Array<{ item: ReviewItem; number: number }>;
  activeId: string | null;
  onSelect: (id: string) => void;
  touch?: boolean;
}) {
  return (
    <div className="space-y-3">
      <ul className={`grid gap-1.5 ${touch ? "grid-cols-5" : "grid-cols-6"}`}>
        {entries.map(({ item, number }) => {
          const state = getReviewState(item);
          const active = item.questionId === activeId;
          return (
            <li key={item.questionId}>
              <button
                type="button"
                onClick={() => onSelect(item.questionId)}
                aria-current={active ? "step" : undefined}
                aria-label={`Soal ${number}, ${item.section}, ${STATE_LABEL[state]}${item.isFlagged ? ", ditandai" : ""}`}
                className={`relative flex w-full items-center justify-center rounded-md border text-sm tabular-nums ${touch ? "h-11" : "h-10"} ${STATE_TONE[state]}${active ? " font-semibold ring-2 ring-[var(--brand-primary)] ring-offset-1 ring-offset-[var(--bg-surface)]" : ""}`}
              >
                <span aria-hidden="true">{number}</span>
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0.5 text-[12px] leading-none"
                >
                  {STATE_SYMBOL[state]}
                </span>
                {item.isFlagged && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0.5 top-0 text-[10px] leading-none"
                  >
                    ⚑
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ul
        aria-label="Keterangan"
        className="grid grid-cols-2 gap-1 text-xs text-[var(--ink-secondary)]"
      >
        {LEGEND_OUTCOMES.map(({ state, label }) => (
          <li key={state} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border text-[8px] ${STATE_TONE[state]}`}
            >
              {STATE_SYMBOL[state]}
            </span>
            {label}
          </li>
        ))}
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
            className="inline-flex h-3.5 w-3.5 rounded-[3px] border border-[var(--border-default)] bg-[var(--bg-surface)] ring-2 ring-[var(--brand-primary)]"
          />
          Sedang dibuka
        </li>
      </ul>
    </div>
  );
}

export default function ReviewPage({ loaderData }: Route.ComponentProps) {
  const { review, summary } = loaderData;
  const [searchParams, setSearchParams] = useSearchParams();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const headingRef = useRef<HTMLDivElement | null>(null);

  const bagianParam = searchParams.get("bagian");
  const bagian: SectionCode | "semua" =
    bagianParam === "TWK" || bagianParam === "TIU" || bagianParam === "TKP" ? bagianParam : "semua";
  const statusParam = searchParams.get("status");
  const status: StatusFilter = (
    ["perlu_tinjau", "benar", "kosong", "ditandai"] as const
  ).find((s) => s === statusParam) ?? "semua";

  const numbered = useMemo(
    () => review.items.map((item, idx) => ({ item, number: idx + 1 })),
    [review.items]
  );
  const filtered = useMemo(
    () =>
      numbered.filter(
        ({ item }) => (bagian === "semua" || item.section === bagian) && matchesStatus(item, status)
      ),
    [numbered, bagian, status]
  );

  const activeIndex = Math.max(
    0,
    filtered.findIndex((e) => e.item.questionId === activeId)
  );
  const active = filtered[activeIndex] ?? null;
  const activeKey = active?.item.questionId ?? null;

  const setFilter = (key: "bagian" | "status", value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === "semua") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true, preventScrollReset: true });
    setActiveId(null);
  };

  const goTo = (index: number) => {
    const target = filtered[index];
    if (!target) return;
    setActiveId(target.item.questionId);
    headingRef.current?.focus({ preventScroll: false });
  };

  const stateRef = useRef({ goTo, activeIndex, count: filtered.length, shortcutsOpen, sheetOpen });
  stateRef.current = { goTo, activeIndex, count: filtered.length, shortcutsOpen, sheetOpen };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))
      ) {
        return;
      }
      const s = stateRef.current;
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
        return;
      }
      if (s.shortcutsOpen || s.sheetOpen) return;
      if (e.key === "ArrowRight" && s.activeIndex < s.count - 1) {
        e.preventDefault();
        s.goTo(s.activeIndex + 1);
      } else if (e.key === "ArrowLeft" && s.activeIndex > 0) {
        e.preventDefault();
        s.goTo(s.activeIndex - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const navBtn =
    "inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="sticky top-0 z-30 bg-[var(--brand-navy)] text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-5">
            <h1 className="sr-only">
              Pembahasan · {review.packageTitle}
            </h1>
            <span className="font-editorial text-lg font-bold">TryoutCPNS</span>
            <Link
              to="/paket"
              className="text-sm font-medium text-[var(--brand-navy-ink)] hover:text-white"
            >
              Daftar Paket
            </Link>
            <Link
              to="/riwayat"
              aria-current="page"
              className="border-b-2 border-[var(--accent-coral)] pb-0.5 text-sm font-semibold text-white"
            >
              Riwayat
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to={`/riwayat/${summary.attemptId}/hasil`}
              className="inline-flex min-h-10 items-center rounded-lg border border-[var(--brand-navy-chip-border)] bg-[var(--brand-navy-chip)] px-3 text-sm font-medium text-[var(--brand-navy-ink)] hover:text-white"
            >
              Kembali ke Hasil
            </Link>
            <a
              href={`/api/results/${encodeURIComponent(summary.attemptId)}/pdf`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--brand-navy-chip-border)] bg-[var(--brand-navy-chip)] px-3 text-sm font-medium text-[var(--brand-navy-ink)] hover:text-white"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Unduh PDF
            </a>
          </div>
        </div>
      </header>

      <div className="border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3 py-2 sm:px-6">
          <div
            role="group"
            aria-label="Filter bagian"
            className="flex gap-5"
          >
            {SECTION_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={bagian === f.value}
                onClick={() => setFilter("bagian", f.value)}
                title={f.value === "semua" ? undefined : SECTION_LABELS[f.value]}
                className={`-mb-px border-b-2 pb-2 text-sm font-semibold ${
                  bagian === f.value
                    ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                    : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div
            role="group"
            aria-label="Filter status"
            className="flex flex-wrap items-center gap-1.5"
          >
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={status === f.value}
                onClick={() => setFilter("status", f.value)}
                className={`min-h-9 rounded-md border px-2.5 text-xs font-medium ${
                  status === f.value
                    ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <p role="status" className="text-xs text-[var(--ink-secondary)]">
            Menampilkan {filtered.length} dari {review.items.length} soal ·{" "}
            {formatWibDate(review.completedAt)}
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6">
          <main className="min-w-0 space-y-4">
            <div ref={headingRef} tabIndex={-1} className="focus:outline-none" />
            {active ? (
              <ReviewCard
                key={active.item.questionId}
                item={active.item}
                number={active.number}
                total={review.items.length}
              />
            ) : (
              <p className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center text-sm text-[var(--ink-secondary)]">
                Tidak ada soal yang cocok dengan filter ini.
              </p>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => goTo(activeIndex - 1)}
                disabled={activeIndex <= 0}
                className={navBtn}
              >
                Soal sebelumnya
              </button>
              <Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
                <Dialog.Trigger asChild>
                  <button type="button" className={`${navBtn} lg:hidden`}>
                    <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">Buka daftar soal</span>
                  </button>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
                  <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex h-[75vh] flex-col rounded-t-2xl border-t border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xl focus:outline-none">
                    <div className="mb-3 flex items-center justify-between">
                      <Dialog.Title className="text-base font-semibold">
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
                      Pilih nomor soal untuk melihat pembahasan.
                    </Dialog.Description>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      <ReviewNavigatorList
                        touch
                        entries={filtered}
                        activeId={activeKey}
                        onSelect={(id) => {
                          setActiveId(id);
                          setSheetOpen(false);
                        }}
                      />
                    </div>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
              <button
                type="button"
                onClick={() => goTo(activeIndex + 1)}
                disabled={activeIndex >= filtered.length - 1}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Soal berikutnya
              </button>
            </div>
          </main>

          <aside className="hidden lg:sticky lg:top-4 lg:block lg:self-start">
            <section
              aria-label="Daftar soal"
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
            >
              <div
                aria-hidden="true"
                className="mb-3 h-[3px] w-7 bg-[var(--accent-terracotta)]"
              />
              <h2 className="mb-3 font-editorial text-base font-bold text-[var(--brand-navy)]">
                Navigator pembahasan
              </h2>
              <p className="mb-3 text-xs text-[var(--ink-secondary)]">
                {filtered.length > 0
                  ? `${filtered[0].item.section}, soal ${filtered[0].number} sampai ${filtered[filtered.length - 1].number}`
                  : "Tidak ada soal pada filter ini."}
              </p>
              <ReviewNavigatorList
                entries={filtered}
                activeId={activeKey}
                onSelect={(id) => setActiveId(id)}
              />
            </section>
          </aside>
        </div>
      </div>

      <KeyboardShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        shortcuts={REVIEW_SHORTCUTS}
      />
    </div>
  );
}