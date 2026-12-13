import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewNavigatorList } from "~/routes/riwayat.$attemptId.pembahasan";
import type { ReviewItem } from "~/services/results.server";

function makeItem(
  overrides: Partial<ReviewItem> & { questionId: string }
): ReviewItem {
  return {
    position: 1,
    section: "TWK",
    topicCode: "tos",
    subtopicLabel: "Subtopik",
    difficulty: "medium",
    mathFormat: "plain",
    stem: "Pertanyaan contoh.",
    stemImages: [],
    options: [],
    selectedOptionKey: "A",
    isFlagged: false,
    awardedPoints: 5,
    maxPoints: 5,
    bestOptionKey: "A",
    explanation: {
      summary: "",
      rationale: "",
      optionRationales: null,
      references: [],
      images: [],
    },
    ...overrides,
  };
}

function renderNav(
  entries: Array<{ item: ReviewItem; number: number }>,
  opts: { activeId?: string | null; touch?: boolean } = {}
): string {
  return renderToStaticMarkup(
    createElement(ReviewNavigatorList, {
      entries,
      activeId: opts.activeId ?? null,
      onSelect: () => {},
      touch: opts.touch,
    })
  );
}

function tileHtml(html: string, number: number): string {
  const match = html.match(
    new RegExp(
      `<button[^>]*aria-label="Soal ${number},[^"]*"[^>]*>[\\s\\S]*?</button>`
    )
  );
  if (!match) throw new Error(`Tile for question ${number} not rendered`);
  return match[0];
}

describe("ReviewNavigatorList outcome rendering", () => {
  it("shows wrong answers in danger red with ×, never the success check", () => {
    const html = renderNav([
      {
        item: makeItem({
          questionId: "q-wrong",
          selectedOptionKey: "B",
          bestOptionKey: "A",
          awardedPoints: 0,
        }),
        number: 1,
      },
    ]);
    const tile = tileHtml(html, 1);
    expect(tile).toContain("border-[var(--danger-accent)]");
    expect(tile).toContain("bg-[var(--danger-tint)]");
    expect(tile).toContain("×");
    expect(tile).not.toContain("✓");
    expect(tile).not.toContain("success-accent");
    expect(tile).toContain('aria-label="Soal 1, TWK, salah"');
  });

  it("keeps full marks in brand blue with ✓", () => {
    const html = renderNav([
      { item: makeItem({ questionId: "q-right" }), number: 1 },
    ]);
    const tile = tileHtml(html, 1);
    expect(tile).toContain("border-[var(--brand-primary)]");
    expect(tile).toContain("bg-[var(--brand-tint)]");
    expect(tile).toContain("✓");
    expect(tile).toContain("benar / skor maksimal");
  });

  it("shows partial TKP credit in purple with ~", () => {
    const html = renderNav([
      {
        item: makeItem({
          questionId: "q-partial",
          section: "TKP",
          selectedOptionKey: "C",
          bestOptionKey: "C",
          awardedPoints: 2,
          maxPoints: 5,
        }),
        number: 1,
      },
    ]);
    const tile = tileHtml(html, 1);
    expect(tile).toContain("border-[#6B46A1]");
    expect(tile).toContain("bg-[#F1EAF8]");
    expect(tile).toContain("~");
    expect(tile).not.toContain("✓");
    expect(tile).toContain("skor parsial");
  });

  it("keeps unanswered tiles neutral with −", () => {
    const html = renderNav([
      { item: makeItem({ questionId: "q-empty", selectedOptionKey: null }), number: 1 },
    ]);
    const tile = tileHtml(html, 1);
    expect(tile).toContain("border-[var(--border-default)]");
    expect(tile).toContain("−");
    expect(tile).not.toContain("✓");
    expect(tile).not.toContain("×");
    expect(tile).toContain('aria-label="Soal 1, TWK, kosong"');
  });

  it("keeps the flag marker without overriding the outcome", () => {
    const html = renderNav([
      {
        item: makeItem({
          questionId: "q-flagged",
          selectedOptionKey: "B",
          bestOptionKey: "A",
          awardedPoints: 0,
          isFlagged: true,
        }),
        number: 1,
      },
    ]);
    const tile = tileHtml(html, 1);
    expect(tile).toContain("border-[var(--danger-accent)]");
    expect(tile).toContain("×");
    expect(tile).toContain("⚑");
    expect(tile).toContain("ditandai");
  });

  it("adds a brand ring to the active tile without replacing its outcome", () => {
    const wrongHtml = renderNav(
      [
        {
          item: makeItem({
            questionId: "q-active",
            selectedOptionKey: "B",
            bestOptionKey: "A",
            awardedPoints: 0,
          }),
          number: 1,
        },
      ],
      { activeId: "q-active" }
    );
    const wrongTile = tileHtml(wrongHtml, 1);
    expect(wrongTile).toContain('aria-current="step"');
    expect(wrongTile).toContain("ring-2");
    expect(wrongTile).toContain("ring-[var(--brand-primary)]");
    expect(wrongTile).toContain("border-[var(--danger-accent)]");
    expect(wrongTile).toContain("×");

    const rightHtml = renderNav(
      [{ item: makeItem({ questionId: "q-active" }), number: 1 }],
      { activeId: "q-active" }
    );
    const rightTile = tileHtml(rightHtml, 1);
    expect(rightTile).toContain('aria-current="step"');
    expect(rightTile).toContain("ring-2");
    expect(rightTile).toContain("border-[var(--brand-primary)]");
    expect(rightTile).toContain("bg-[var(--brand-tint)]");
    expect(rightTile).toContain("✓");
  });

  it("explains outcomes, flags and the current indicator in the legend", () => {
    const html = renderNav([
      { item: makeItem({ questionId: "q-legend" }), number: 1 },
    ]);
    for (const label of [
      "Benar / skor maksimal",
      "Salah",
      "Skor parsial",
      "Tidak dijawab",
      "Ditandai",
      "Sedang dibuka",
    ]) {
      expect(html).toContain(label);
    }
    // Legend swatches carry the same palette as the tiles.
    const legendHtml = html.slice(html.indexOf('<ul aria-label="Keterangan"'));
    expect(legendHtml).toContain("border-[var(--brand-primary)]");
    expect(legendHtml).toContain("bg-[var(--brand-tint)]");
    expect(legendHtml).toContain("border-[var(--danger-accent)]");
    expect(legendHtml).toContain("bg-[var(--danger-tint)]");
    expect(legendHtml).toContain("border-[#6B46A1]");
    expect(legendHtml).toContain("bg-[#F1EAF8]");
  });

  it("renders the mobile touch variant", () => {
    const html = renderNav(
      [{ item: makeItem({ questionId: "q-touch" }), number: 1 }],
      { touch: true }
    );
    expect(html).toContain("grid-cols-5");
    expect(html).toContain("h-11");
  });
});