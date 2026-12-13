import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createDb, DEFAULT_TEST_DATABASE_URL } from "../../app/db";
import { publishPackage } from "../../scripts/publish-package";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  newSignedInContext,
  signUp,
  submitAttemptViaApi,
  uniqueEmail,
} from "./helpers";

const ORIGIN = "http://127.0.0.1:4173";

interface ReviewItemLite {
  questionId: string;
  section: "TWK" | "TIU" | "TKP";
  bestOptionKey: string;
  options: Array<{ key: string; points: number }>;
  selectedOptionKey: string | null;
  isFlagged: boolean;
  awardedPoints: number;
  maxPoints: number;
}

interface AttemptViewLite {
  items: Array<{ id: string; itemRevision: number }>;
}

async function getJson(page: Page, url: string): Promise<unknown> {
  const res = await page.request.get(url);
  expect(res.ok(), `GET ${url} failed: ${res.status()}`).toBeTruthy();
  return res.json();
}

async function putAnswer(
  page: Page,
  attemptId: string,
  questionId: string,
  body: {
    selectedOptionKey: string;
    isFlagged: boolean;
    expectedItemRevision: number;
  }
) {
  const res = await page.request.put(
    `/api/attempts/${attemptId}/answers/${questionId}`,
    {
      data: body,
      headers: { Origin: ORIGIN, "Idempotency-Key": randomUUID() },
    }
  );
  expect(
    res.ok(),
    `PUT answer failed: ${res.status()} ${await res.text()}`
  ).toBeTruthy();
}

test("pembahasan navigator shows outcome states (desktop + mobile)", async ({
  browser,
  page: setupPage,
}) => {
  test.setTimeout(300_000);
  const email = uniqueEmail("review-nav");

  // Create the account via API first; every context can then sign in.
  await signUp(setupPage, email);

  // Desktop context builds the completed attempt through the real API.
  const desktop = await newSignedInContext(browser, email);
  const page = desktop.page;

  // A synthetic package fixes option scores independently of published content.
  const fixture = JSON.parse(
    readFileSync(new URL("../fixtures/synthetic-package.json", import.meta.url), "utf8")
  );
  const packageKey = `review-nav-${randomUUID()}`;
  fixture.package.packageId = packageKey;
  fixture.package.title = "Review navigator fixture";
  fixture.package.sectionQuotas = { TWK: 2, TIU: 1, TKP: 2 };
  fixture.package.scoringRules.TWK.maxScore = 10;
  fixture.package.scoringRules.TKP.maxScore = 10;
  fixture.package.scoringRules.maxTotal = 25;
  const [twk, tiu, tkp] = fixture.questions;
  fixture.questions = [twk, twk, tiu, tkp, tkp].map((question, index) => ({
    ...structuredClone(question),
    id: `${packageKey}-q${index + 1}`,
    displayOrder: index + 1,
    stem: `Synthetic review question ${index + 1}`,
    qualityReview: { ...question.qualityReview, dedupNormalizedHash: `${packageKey}-q${index + 1}` },
  }));
  const { db, pool } = createDb(DEFAULT_TEST_DATABASE_URL);
  try {
    await publishPackage(db, fixture, { allowSyntheticQuotas: true, s3Config: null });
  } finally {
    await pool.end();
  }

  const started = await page.request.post("/api/attempts", {
    data: { packageKey, ruleProfileCode: "umum", extendedTime: false },
    headers: { Origin: ORIGIN, "Idempotency-Key": randomUUID() },
  });
  expect(started.ok()).toBeTruthy();
  const attemptB = (await started.json()) as { id: string };
  const viewB = (await getJson(page, `/api/attempts/${attemptB.id}`)) as AttemptViewLite;
  expect(viewB.items).toHaveLength(5);
  const [correct, wrong, wrongTiu, partial] = viewB.items;
  const qBenar = { questionId: correct.id };
  const qSalah = { questionId: wrong.id };
  const qSalahTiu = { questionId: wrongTiu.id };
  const qParsial = { questionId: partial.id };
  // The synthetic fixture defines TWK A=5/B=0, TIU A=0, TKP B=4/5.
  for (const [index, key] of ["A", "B", "A", "B"].entries()) {
    const item = viewB.items[index];
    await putAnswer(page, attemptB.id, item.id, {
      selectedOptionKey: key,
      isFlagged: index === 1,
      expectedItemRevision: item.itemRevision,
    });
  }
  await submitAttemptViaApi(page, attemptB.id);

  // Sanity: the review reflects the intended states before UI assertions.
  const reviewB = (await getJson(
    page,
    `/api/results/${attemptB.id}/review`
  )) as { items: ReviewItemLite[] };
  const itemOf = (qid: string) =>
    reviewB.items.find((i) => i.questionId === qid)!;
  expect(itemOf(qBenar.questionId).awardedPoints).toBe(
    itemOf(qBenar.questionId).maxPoints
  );
  expect(itemOf(qSalah.questionId).awardedPoints).toBe(0);
  expect(itemOf(qSalah.questionId).isFlagged).toBe(true);
  const parsialItem = itemOf(qParsial!.questionId);
  expect(parsialItem.awardedPoints).toBeGreaterThan(0);
  expect(parsialItem.awardedPoints).toBeLessThan(parsialItem.maxPoints);
  const qKosong = reviewB.items.find((i) => i.selectedOptionKey === null)!;

  const numberOf = (qid: string) =>
    reviewB.items.findIndex((i) => i.questionId === qid) + 1;

  // ---- Desktop ----
  await page.goto(`/riwayat/${attemptB.id}/pembahasan`);
  const rail = page.locator('section[aria-label="Daftar soal"]');
  await expect(rail).toBeVisible();
  const tile = (n: number) =>
    rail.getByRole("button", { name: new RegExp(`^Soal ${n},`) });

  // Accessibility gate on the changed surface: the navigator region.
  const axe = await new AxeBuilder({ page })
    .include('section[aria-label="Daftar soal"]')
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  const serious = axe.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious"
  );
  expect(
    serious.map((v) => `${v.id} (${v.impact})`),
    "axe violations in review navigator"
  ).toEqual([]);

  // Wrong TWK (flagged): danger red ×, never the success check.
  const wrongTile = tile(numberOf(qSalah.questionId));
  await expect(wrongTile).toHaveClass(/border-\[var\(--danger-accent\)\]/);
  await expect(wrongTile).toHaveClass(/bg-\[var\(--danger-tint\)\]/);
  await expect(wrongTile).not.toHaveClass(/success-accent/);
  await expect(wrongTile).toHaveCSS("border-top-width", "1px");
  await expect(wrongTile).toHaveCSS("border-top-color", "rgb(166, 27, 41)");
  await expect(wrongTile).toHaveCSS("color", "rgb(166, 27, 41)");
  await expect(wrongTile).toContainText("×");
  await expect(wrongTile).toContainText("⚑");
  await expect(wrongTile).toHaveAttribute(
    "aria-label",
    new RegExp(`^Soal ${numberOf(qSalah.questionId)}, TWK, salah, ditandai$`)
  );

  // Wrong TIU: same red treatment without the flag marker.
  const wrongTiuTile = tile(numberOf(qSalahTiu.questionId));
  await expect(wrongTiuTile).toHaveClass(/border-\[var\(--danger-accent\)\]/);
  await expect(wrongTiuTile).toContainText("×");
  await expect(wrongTiuTile).not.toContainText("⚑");

  // Full marks: brand blue ✓.
  const benarTile = tile(numberOf(qBenar.questionId));
  await expect(benarTile).toHaveClass(/border-\[var\(--brand-primary\)\]/);
  await expect(benarTile).toHaveClass(/bg-\[var\(--brand-tint\)\]/);
  await expect(benarTile).toHaveCSS("border-top-color", "rgb(24, 59, 122)");
  await expect(benarTile).toHaveCSS("color", "rgb(24, 59, 122)");
  await expect(benarTile).toContainText("✓");
  await expect(benarTile).toHaveAttribute(
    "aria-label",
    new RegExp(
      `^Soal ${numberOf(qBenar.questionId)}, TWK, benar / skor maksimal$`
    )
  );

  // Partial TKP: purple ~.
  const parsialTile = tile(numberOf(qParsial!.questionId));
  await expect(parsialTile).toHaveClass(/border-\[#6B46A1\]/);
  await expect(parsialTile).toHaveClass(/bg-\[#F1EAF8\]/);
  await expect(parsialTile).toHaveCSS("border-top-color", "rgb(107, 70, 161)");
  await expect(parsialTile).toHaveCSS("color", "rgb(107, 70, 161)");
  await expect(parsialTile).toContainText("~");
  await expect(parsialTile).toHaveAttribute(
    "aria-label",
    new RegExp(`^Soal ${numberOf(qParsial!.questionId)}, TKP, skor parsial$`)
  );

  // Unanswered: neutral surface with −.
  const kosongTile = tile(numberOf(qKosong.questionId));
  await expect(kosongTile).toHaveClass(
    /border-\[var\(--border-default\)\]/
  );
  await expect(kosongTile).toContainText("−");
  await expect(kosongTile).not.toContainText("×");
  await expect(kosongTile).not.toContainText("✓");
  await expect(kosongTile).toHaveAttribute(
    "aria-label",
    new RegExp(`^Soal ${numberOf(qKosong.questionId)}, .+, kosong$`)
  );

  // Legend explains outcomes, flags, and the current indicator, and its
  // swatches carry the same computed colors as the tiles.
  const legend = page.locator('ul[aria-label="Keterangan"]');
  for (const label of [
    "Benar / skor maksimal",
    "Salah",
    "Skor parsial",
    "Tidak dijawab",
    "Ditandai",
    "Sedang dibuka",
  ]) {
    await expect(legend).toContainText(label);
  }
  const swatchOf = (label: string) =>
    legend
      .locator("li")
      .filter({ hasText: label })
      .locator("span")
      .first();
  await expect(swatchOf("Benar / skor maksimal")).toHaveCSS(
    "border-top-color",
    "rgb(24, 59, 122)"
  );
  await expect(swatchOf("Salah")).toHaveCSS(
    "border-top-color",
    "rgb(166, 27, 41)"
  );
  await expect(swatchOf("Skor parsial")).toHaveCSS(
    "border-top-color",
    "rgb(107, 70, 161)"
  );

  // Selecting a question keeps its outcome and adds the brand ring.
  await wrongTile.click();
  await expect(wrongTile).toHaveAttribute("aria-current", "step");
  await expect(wrongTile).toHaveClass(/ring-\[var\(--brand-primary\)\]/);
  await expect(wrongTile).toHaveClass(/border-\[var\(--danger-accent\)\]/);
  await expect(wrongTile).toContainText("×");
  await expect(
    page.getByRole("heading", {
      name: `Soal ${numberOf(qSalah.questionId)}`,
      exact: true,
    })
  ).toBeVisible();

  // Status filter still works: only the flagged question remains.
  const statusGroup = page.getByRole("group", { name: "Filter status" });
  await statusGroup.getByRole("button", { name: "Ditandai", exact: true }).click();
  await expect(rail.getByRole("button")).toHaveCount(1);
  await statusGroup.getByRole("button", { name: "Semua", exact: true }).click();
  await expect(rail.getByRole("button").first()).toBeVisible();

  await desktop.context.close();

  // ---- Mobile dialog shares the treatment ----
  const mobile = await newSignedInContext(browser, email, {
    width: 390,
    height: 844,
  });
  const mpage = mobile.page;
  await mpage.goto(`/riwayat/${attemptB.id}/pembahasan`);
  await mpage.getByRole("button", { name: "Buka daftar soal" }).click();
  const dialog = mpage.getByRole("dialog");
  await expect(dialog).toBeVisible();

  const mWrongTile = dialog.getByRole("button", {
    name: new RegExp(`^Soal ${numberOf(qSalah.questionId)},`),
  });
  await expect(mWrongTile).toHaveClass(/border-\[var\(--danger-accent\)\]/);
  await expect(mWrongTile).toHaveCSS("border-top-width", "1px");
  await expect(mWrongTile).toContainText("×");

  await mWrongTile.click();
  await expect(dialog).toBeHidden();
  await expect(
    mpage.getByRole("heading", {
      name: `Soal ${numberOf(qSalah.questionId)}`,
      exact: true,
    })
  ).toBeVisible();

  await mobile.context.close();
});