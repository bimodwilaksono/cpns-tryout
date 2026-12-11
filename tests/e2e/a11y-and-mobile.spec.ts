import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  signInViaUi,
  signUp,
  startAttemptViaApi,
  submitAttemptViaApi,
  uniqueEmail,
} from "./helpers";

async function expectNoSeriousViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  const bad = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious"
  );
  expect(
    bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `axe violations on ${label}`
  ).toEqual([]);
}

test.describe.serial("a11y + mobile + keyboard", () => {
  let page: Page;
  let attemptId = "";
  let activeAttemptId = "";
  const email = uniqueEmail("a11y");

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: "http://127.0.0.1:4173",
      viewport: { width: 1280, height: 900 },
    });
    page = await context.newPage();
    await signUp(page, email);
  });

  test.afterAll(async () => {
    await page.context().close();
  });

  test("axe: /masuk", async () => {
    await page.goto("/masuk");
    await expect(page.getByRole("heading", { name: /Masuk ke TryoutCPNS/ })).toBeVisible();
    await expectNoSeriousViolations(page, "/masuk");
    await signInViaUi(page, email);
  });

  test("axe: /paket and /paket/skd-2026-p1", async () => {
    await page.goto("/paket");
    await expect(page.getByText("Simulasi SKD CPNS 2026 — Paket 1")).toBeVisible();
    await expectNoSeriousViolations(page, "/paket");
    await page.goto("/paket/skd-2026-p1");
    await expect(page.getByRole("button", { name: /Mulai Tryout Sekarang/ })).toBeVisible();
    await expectNoSeriousViolations(page, "/paket/skd-2026-p1");
  });

  test("axe: /tryout/:attemptId (desktop)", async () => {
    const attempt = await startAttemptViaApi(page);
    activeAttemptId = attempt.id;
    await page.goto(`/tryout/${activeAttemptId}`);
    await expect(page.getByRole("heading", { name: "Soal 1", exact: true })).toBeVisible();
    await expectNoSeriousViolations(page, "/tryout/:attemptId");
  });

  test("mobile viewport 375x812 on /tryout/:attemptId", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/tryout/${activeAttemptId}`);
    await expect(page.getByRole("heading", { name: "Soal 1", exact: true })).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    const header = page.locator("header").first();
    await expect(header.getByText(/\d{1,3}:\d{2}/).first()).toBeVisible();

    const bar = page.getByRole("navigation", { name: "Navigasi soal cepat" });
    await expect(bar).toBeVisible();
    for (const name of ["Prev", "Tandai", "Next"]) {
      const btn = bar.getByRole("button", { name: new RegExp(name) });
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    const barBox = await bar.boundingBox();
    expect(barBox!.height).toBeGreaterThanOrEqual(44);

    await expectNoSeriousViolations(page, "/tryout/:attemptId (mobile)");

    await page.getByRole("button", { name: /Daftar/ }).click();
    const sheet = page.getByRole("dialog", { name: "Navigasi Soal" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Tutup navigasi soal" }).click();
    await expect(sheet).toBeHidden();
    await page.getByRole("button", { name: /Daftar/ }).click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("keyboard-only answering", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/tryout/${activeAttemptId}`);
    await expect(page.getByRole("heading", { name: "Soal 1", exact: true })).toBeVisible();
    await page.locator("body").click({ position: { x: 1, y: 1 } });

    await page.keyboard.press("a");
    await expect(page.getByRole("radio", { name: /Opsi A/ })).toBeChecked();
    await page.keyboard.press("f");
    await expect(page.getByText("Ditandai").first()).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("heading", { name: "Soal 2", exact: true })).toBeVisible();
    await page.keyboard.press("?");
    const dlg = page.getByRole("dialog");
    await expect(dlg).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dlg).toBeHidden();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("heading", { name: "Soal 1", exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Opsi A/ })).toBeChecked();
  });

  test("axe: results, pembahasan, riwayat", async () => {
    await submitAttemptViaApi(page, activeAttemptId);
    attemptId = activeAttemptId;
    await page.goto(`/riwayat/${attemptId}/hasil`);
    await expect(page.getByText("Skor Total")).toBeVisible();
    await expectNoSeriousViolations(page, "/riwayat/:id/hasil");

    await page.goto(`/riwayat/${attemptId}/pembahasan`);
    await expect(page.getByRole("region", { name: "Pembahasan", exact: true })).toBeVisible();
    await expectNoSeriousViolations(page, "/riwayat/:id/pembahasan");

    await page.goto("/riwayat");
    await expect(page.getByRole("link", { name: "Hasil" }).first()).toBeVisible();
    await expectNoSeriousViolations(page, "/riwayat");
  });
});
