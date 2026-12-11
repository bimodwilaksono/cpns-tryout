import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Flag,
  LayoutGrid,
  X,
} from "lucide-react";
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
  { value: "perlu_tinjau", label: "Salah / Belum Maksimal" },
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

const STATE_GLYPH: Record<ReviewState, string> = {
  benar: "✓",
  parsial: "•",
  salah: "✗",
  kosong: "–",
};
const STATE_LABEL: Record<ReviewState, string> = {
  benar: "benar / skor maksimal",
  parsial: "skor parsial",
  salah: "salah",
  kosong: "kosong",
};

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

function Pill({
  tone,
  children,
}: {
  tone: "success" | "danger" | "neutral" | "info" | "warn";
  children: React.ReactNode;
}) {
  const cls = {
    success: "border-[var(--success-accent)] bg-[var(--success-tint)] text-[var(--success-accent)]",
    danger: "border-[var(--danger-accent)] bg-[var(--danger-tint)] text-[var(--danger-accent)]",
    warn: "border-[var(--warn-accent)] bg-[var(--warn-tint)] text-[var(--warn-accent)]",
    info: "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]",
    neutral: "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${cls}`}>
      {children}
    </span>
  );
}

function ReviewOptionRow({ item, opt }: { item: ReviewItem; opt: ReviewOption }) {
  const isTkp = item.section === "TKP";
  const selected = item.selectedOptionKey === opt.key;
  const isBest = item.bestOptionKey === opt.key;
  const selectedCorrect = selected && isBest;

  let rowCls = "border-[var(--border-default)] bg-[var(--bg-surface)]";
  if (isBest) rowCls = "border-[var(--success-accent)] bg-[var(--success-tint)]";
  else if (selected && !isTkp) rowCls = "border-[var(--danger-accent)] bg-[var(--danger-tint)]";
  else if (selected) rowCls = "border-[var(--warn-accent)] bg-[var(--warn-tint)]";

  return (
    <li className={`flex items-start gap-3 rounded-lg border-2 px-3 py-3 ${rowCls}`}>
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-white text-sm font-semibold"
      >
        {opt.key}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-base leading-relaxed">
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
        <div className="flex flex-wrap gap-1.5">
          {selected && (
            <Pill tone={isTkp ? "warn" : selectedCorrect ? "success" : "danger"}>
              {isTkp ? "" : selectedCorrect ? "✓ " : "✗ "}
              Jawaban Anda{isTkp ? ` · +${opt.points} poin` : ""}
            </Pill>
          )}
          {isBest && (
            <Pill tone="success">✓ {isTkp ? `Poin tertinggi · +${opt.points} poin` : "Kunci Jawaban"}</Pill>
          )}
          {isTkp && !selected && !isBest && <Pill tone="neutral">+{opt.points} poin</Pill>}
        </div>
      </div>
    </li>
  );
}

function ReviewCard({ item, number }: { item: ReviewItem; number: number }) {
  const state = getReviewState(item);
  const isTkp = item.section === "TKP";
  const images = toStemImages(item.stemImages);
  const { explanation } = item;
  const rationales = explanation.optionRationales;

  let scorePill: React.ReactNode;
  if (isTkp) {
    scorePill = (
      <Pill tone={state === "benar" ? "success" : state === "kosong" ? "neutral" : "warn"}>
        {state === "kosong" ? "– Tidak dijawab" : `${STATE_GLYPH[state]} `}
        Skor Anda: +{item.awardedPoints} dari +{item.maxPoints} · Opsi terbaik: {item.bestOptionKey}
      </Pill>
    );
  } else if (state === "kosong") {
    scorePill = <Pill tone="neutral">– Tidak dijawab · Skor +0 · Kunci: {item.bestOptionKey}</Pill>;
  } else {
    scorePill = (
      <Pill tone={state === "benar" ? "success" : "danger"}>
        {state === "benar" ? "✓" : "✗"} Jawaban Anda: {item.selectedOptionKey} · Skor +{item.awardedPoints}
      </Pill>
    );
  }

  return (
    <article className="space-y-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">
            Soal {number} · {item.section}
          </h2>
          {item.subtopicLabel && (
            <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
              {item.subtopicLabel}
            </span>
          )}
          {item.isFlagged && (
            <Pill tone="warn">
              <Flag className="h-3 w-3" aria-hidden="true" /> Ditandai
            </Pill>
          )}
        </div>
        <div>{scorePill}</div>
      </header>

      <div className="max-w-full overflow-x-auto text-base leading-relaxed">
        <RichMathText text={item.stem} mathFormat={item.mathFormat} />
      </div>
      {images.length > 0 && (
        <div className="space-y-3">
          {images.map((img) => (
            <ImageLightbox key={img.assetId} {...img} />
          ))}
        </div>
      )}

      <ul aria-label={`Pilihan jawaban soal ${number}`} className="space-y-2">
        {item.options.map((opt) => (
          <ReviewOptionRow key={opt.key} item={item} opt={opt} />
        ))}
      </ul>

      <section
        aria-label="Pembahasan"
        className="space-y-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4"
      >
        <h3 className="text-sm font-semibold text-[var(--brand-primary)]">Pembahasan</h3>
        {explanation.summary && (
          <p className="text-base font-medium leading-relaxed">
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
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
              Rincian tiap opsi
            </h4>
            <dl className="divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-white">
              {item.options.map((opt) =>
                rationales[opt.key] ? (
                  <div key={opt.key} className="flex gap-3 px-3 py-2 text-sm">
                    <dt className="w-16 shrink-0 font-semibold">
                      {opt.key}
                      {isTkp && (
                        <span className="block text-xs font-normal text-[var(--ink-secondary)]">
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
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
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

function ReviewNavigatorList({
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
          const tone =
            state === "benar"
              ? "border-[var(--success-accent)] bg-[var(--success-tint)] text-[var(--success-accent)]"
              : state === "salah"
                ? "border-[var(--danger-accent)] bg-[var(--danger-tint)] text-[var(--danger-accent)]"
                : state === "parsial"
                  ? "border-[var(--warn-accent)] bg-[var(--warn-tint)] text-[var(--warn-accent)]"
                  : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]";
          return (
            <li key={item.questionId}>
              <button
                type="button"
                onClick={() => onSelect(item.questionId)}
                aria-current={active ? "step" : undefined}
                aria-label={`Soal ${number}, ${item.section}, ${STATE_LABEL[state]}${item.isFlagged ? ", ditandai" : ""}`}
                className={`relative flex w-full items-center justify-center rounded-md border text-sm font-semibold tabular-nums ${touch ? "h-11" : "h-10"} ${tone} ${active ? "ring-2 ring-[var(--brand-primary)] ring-offset-2" : ""}`}
              >
                <span aria-hidden="true">{number}</span>
                <span aria-hidden="true" className="absolute bottom-0 left-0.5 text-[10px] leading-none">
                  {STATE_GLYPH[state]}
                </span>
                {item.isFlagged && (
                  <span aria-hidden="true" className="absolute right-0.5 top-0 text-[10px] leading-none">
                    ⚑
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ul aria-label="Keterangan" className="space-y-0.5 text-xs text-[var(--ink-secondary)]">
        <li>✓ Benar / skor maksimal</li>
        <li>• Skor parsial TKP</li>
        <li>✗ Salah</li>
        <li>– Kosong</li>
        <li>⚑ Ditandai</li>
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

  const chip = (selected: boolean) =>
    `min-h-9 rounded-full border px-3 text-xs font-medium ${
      selected
        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
        : "border-[var(--border-default)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
    }`;
  const navBtn =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to={`/riwayat/${summary.attemptId}/hasil`}
              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--brand-primary)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Kembali ke Hasil
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold">
                Pembahasan · {review.packageTitle}
              </h1>
              <p className="text-xs text-[var(--ink-secondary)]">
                {formatWibDate(review.completedAt)}
              </p>
            </div>
          </div>
          <a
            href={`/api/results/${encodeURIComponent(summary.attemptId)}/pdf`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Unduh PDF
          </a>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-6">
        <section aria-label="Filter pembahasan" className="space-y-2">
          <div role="group" aria-label="Filter status" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-[var(--ink-secondary)]">Status:</span>
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={status === f.value}
                onClick={() => setFilter("status", f.value)}
                className={chip(status === f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Filter bagian" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-[var(--ink-secondary)]">Bagian:</span>
            {SECTION_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={bagian === f.value}
                onClick={() => setFilter("bagian", f.value)}
                className={chip(bagian === f.value)}
                title={f.value === "semua" ? undefined : SECTION_LABELS[f.value]}
              >
                {f.label}
              </button>
            ))}
          </div>
          <p role="status" className="text-xs text-[var(--ink-secondary)]">
            Menampilkan {filtered.length} dari {review.items.length} soal.
          </p>
        </section>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6">
          <main className="min-w-0 space-y-4">
            <div ref={headingRef} tabIndex={-1} className="focus:outline-none" />
            {active ? (
              <ReviewCard key={active.item.questionId} item={active.item} number={active.number} />
            ) : (
              <p className="rounded-xl border border-[var(--border-default)] bg-white p-6 text-center text-sm text-[var(--ink-secondary)]">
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
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Soal sebelumnya
              </button>
              <Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
                <Dialog.Trigger asChild>
                  <button type="button" className={`${navBtn} lg:hidden`}>
                    <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                    Daftar
                  </button>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
                  <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex h-[75vh] flex-col rounded-t-2xl border-t border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xl focus:outline-none">
                    <div className="mb-3 flex items-center justify-between">
                      <Dialog.Title className="text-base font-semibold">Daftar Soal</Dialog.Title>
                      <Dialog.Close asChild>
                        <button
                          type="button"
                          aria-label="Tutup daftar soal"
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-default)]"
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
                className={navBtn}
              >
                Soal berikutnya
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </main>

          <aside className="hidden lg:sticky lg:top-[88px] lg:block lg:self-start">
            <section
              aria-label="Daftar soal"
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
            >
              <h2 className="mb-3 text-sm font-semibold">Daftar Soal</h2>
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
