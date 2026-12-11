import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("guest mode (Mode Tamu): limited 15-question preview, ephemeral results/pembahasan/PDF, no saved history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. Click "Coba sebagai Tamu" on /masuk
  await page.goto("/masuk");
  await page
    .getByRole("button", { name: /Coba sebagai Tamu \(Pratinjau 15 Soal\)/i })
    .click();
  await page.waitForURL(/\/paket$/);

  // Sees Mode Tamu badge and limited 15-question package preview
  await expect(page.getByText(/Mode Tamu/i).first()).toBeVisible();
  await expect(page.getByText(/15 soal/).first()).toBeVisible();

  // 2. /riwayat blocks history for guests with calm sign-in CTA
  await page.goto("/riwayat");
  await expect(page.getByText(/Mode Tamu — Riwayat Tidak Disimpan/)).toBeVisible();
  const riwayatAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(
    riwayatAxe.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious"
    )
  ).toEqual([]);

  // 3. Start 15-question guest preview
  await page.goto("/paket/skd-2026-p1");
  await page.locator("#acknowledged").check();
  await page.getByRole("button", { name: /Mulai Tryout Sekarang/ }).click();
  await page.waitForURL(/\/tryout\/tamu$/);

  await expect(
    page.getByText("Mode Tamu · Progres tidak disimpan")
  ).toBeVisible();
  await expect(page.getByText("Soal 1 dari 15")).toBeVisible();

  // Answer Q1 (TWK) and check TIU Figural SVG loads in guest mode
  await page.locator("label[for]").first().click();
  const rail = page.locator("[data-nav-rail]");
  await rail.getByRole("tab", { name: "TIU", exact: true }).click();
  await rail.getByRole("button", { name: /^Soal 9,/ }).click();
  const figImg = page.locator("article img[src*='/api/assets/']").first();
  await expect(figImg).toBeVisible();

  // Answer one TKP question
  await rail.getByRole("tab", { name: "TKP", exact: true }).click();
  await rail.getByRole("button", { name: /^Soal 10,/ }).click();
  await page.locator("label[for]").nth(1).click();

  // 4. Submit guest preview → ephemeral Results
  await rail.getByRole("button", { name: "Selesaikan Tryout" }).click();
  await page.getByRole("button", { name: "Ya, Kumpulkan Hasil" }).click();

  await expect(
    page.getByRole("heading", { name: /Hasil Pratinjau/ })
  ).toBeVisible();
  await expect(page.getByText(/\/ 75/)).toBeVisible();

  // 5. Download on-demand PDF
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Unduh Ringkasan PDF/ }).click(),
  ]);
  const dlPath = await download.path();
  expect(dlPath).toBeTruthy();
  const header = fs.readFileSync(dlPath!).subarray(0, 5).toString("utf-8");
  expect(header).toBe("%PDF-");

  // 6. Open ephemeral Pembahasan & verify TKP graded points
  await page.getByRole("button", { name: /Lihat Pembahasan \(15 Soal\)/ }).click();
  await expect(
    page.getByText("Pembahasan Pratinjau Mode Tamu (15 Soal)")
  ).toBeVisible();
  await page.getByRole("button", { name: "TKP", exact: true }).click();
  await expect(page.getByText(/\+5 poin/).first()).toBeVisible();

  // 7. Reloading /tryout/tamu confirms progress & results are NOT saved
  await page.reload();
  await expect(
    page.getByText("Pratinjau Mode Tamu telah berakhir")
  ).toBeVisible();
});
