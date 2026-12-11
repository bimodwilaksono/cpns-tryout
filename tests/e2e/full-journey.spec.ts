import { expect, test, type Page } from "@playwright/test";
import { newSignedInContext, signInViaUi, signUp, uniqueEmail } from "./helpers";

const LEAK_PATTERN =
  /correctOption|correct_option|isCorrect|correctKey|answerKey|rationale|explanation|"points"/i;

async function jumpTo(page: Page, section: "TWK" | "TIU" | "TKP", n: number) {
  const rail = page.locator("[data-nav-rail]");
  await rail.getByRole("tab", { name: section, exact: true }).click();
  await rail.getByRole("button", { name: new RegExp(`^Soal ${n},`) }).click();
  await expect(page.getByRole("heading", { name: `Soal ${n}`, exact: true })).toBeVisible();
}

test("full candidate journey (desktop)", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const email = uniqueEmail();

  // a) guest redirect
  await page.goto("/paket");
  await expect(page).toHaveURL(/\/masuk\?next=%2Fpaket$/);

  // b) sign up (API) + sign in (UI)
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");
  await expect(page.getByText("Simulasi SKD CPNS 2026 — Paket 1")).toBeVisible();
  await expect(page.getByText(/110 soal/).first()).toBeVisible();

  // c) start page validation
  await page.goto("/paket/skd-2026-p1");
  await page.getByRole("combobox").selectOption({ label: "Kebutuhan Umum" }).catch(async () => {
    await page.locator("select").first().selectOption({ label: "Kebutuhan Umum" });
  });
  await page.getByRole("button", { name: /Mulai Tryout Sekarang/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/paket\/skd-2026-p1$/);
  await page.getByLabel(/Saya memahami waktu tryout/).check();

  const leaked: string[] = [];
  page.on("response", async (r) => {
    if (!r.url().includes("/api/attempts")) return;
    const body = await r.text().catch(() => "");
    if (LEAK_PATTERN.test(body)) leaked.push(r.url());
  });

  await page.getByRole("button", { name: /Mulai Tryout Sekarang/ }).click();
  await page.waitForURL(/\/tryout\/[^/]+$/);
  const attemptId = page.url().split("/tryout/")[1];
  await expect(page.getByRole("heading", { name: "Soal 1", exact: true })).toBeVisible();

  // d) 110 questions, no leakage
  const rail = page.locator("[data-nav-rail]");
  const tileCount = async () => {
    let total = 0;
    for (const s of ["TWK", "TIU", "TKP"]) {
      await rail.getByRole("tab", { name: s, exact: true }).click();
      total += await rail.getByRole("button", { name: /^Soal \d+,/ }).count();
    }
    return total;
  };
  expect(await tileCount()).toBe(110);
  await rail.getByRole("tab", { name: "TWK", exact: true }).click();

  const domHtml = await page.content();
  expect(domHtml).not.toMatch(LEAK_PATTERN);

  const optA = page.getByRole("radio").first();
  await page.locator("label[for]", { hasText: "Opsi A" }).click();
  await expect(optA).toBeChecked();
  await page.getByRole("button", { name: /Tandai untuk ditinjau/ }).click();
  await expect(page.getByText("Ditandai").first()).toBeVisible();
  await page.getByRole("button", { name: "Selanjutnya" }).click();
  await expect(page.getByRole("heading", { name: "Soal 2", exact: true })).toBeVisible();
  await page.locator("body").press("ArrowRight");
  await expect(page.getByRole("heading", { name: "Soal 3", exact: true })).toBeVisible();

  // TIU figural 58
  await jumpTo(page, "TIU", 58);
  const figImg = page.locator("article img[src*='/api/assets/']").first();
  await expect(figImg).toBeVisible();
  await expect
    .poll(() => figImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: /Perbesar gambar/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect
    .poll(() =>
      dialog.locator("img").first().evaluate((el) => (el as HTMLImageElement).naturalWidth)
    )
    .toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // e) TKP 66, reload
  await jumpTo(page, "TKP", 66);
  await page.locator("label[for]", { hasText: "Opsi C" }).click();
  await expect(page.getByRole("radio", { name: /Opsi C/ })).toBeChecked();
  // wait for the save to settle
  await expect(page.getByText(/Tersimpan/i).first()).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole("heading", { name: /Soal \d+/ }).first()).toBeVisible();
  await jumpTo(page, "TWK", 1);
  await expect(page.getByRole("radio", { name: /Opsi A/ })).toBeChecked();
  await expect(page.getByText("Ditandai").first()).toBeVisible();
  await jumpTo(page, "TKP", 66);
  await expect(page.getByRole("radio", { name: /Opsi C/ })).toBeChecked();
  await expect(rail.getByText(/\d{1,2}:\d{2}:\d{2}/).first()).toBeVisible();
  expect(leaked, `answer key leak in ${leaked.join(",")}`).toEqual([]);

  // f) submit
  await page.getByRole("button", { name: /Selesaikan Tryout/ }).first().click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Selesaikan Tryout?")).toBeVisible();
  await expect(modal.getByText(/dijawab/i).first()).toBeVisible();
  await expect(modal.getByText(/belum/i).first()).toBeVisible();
  await expect(modal.getByText(/ditandai/i).first()).toBeVisible();
  await modal.getByRole("button", { name: "Ya, Kumpulkan Hasil" }).click();
  await page.waitForURL(`**/riwayat/${attemptId}/hasil`);

  // g) results
  await expect(page.getByText("Skor Total")).toBeVisible();
  for (const s of ["TWK", "TIU", "TKP"]) {
    await expect(page.getByText(s, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByText("Status Ambang Batas Latihan")).toBeVisible();
  await expect(page.getByText(/Belum Memenuhi Ambang Batas Latihan|Memenuhi Seluruh Ambang Batas Latihan/)).toBeVisible();
  await expect(page.getByText(/bukan hasil resmi|simulasi|latihan/i).first()).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Unduh Ringkasan PDF" }).click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  expect(Buffer.concat(chunks).subarray(0, 5).toString("latin1")).toBe("%PDF-");

  // h) review
  await page.getByRole("link", { name: "Lihat Pembahasan Soal" }).click();
  await page.waitForURL(`**/riwayat/${attemptId}/pembahasan`);
  const explanation = page.getByRole("region", { name: "Pembahasan", exact: true });
  await expect(explanation).toBeVisible();
  await expect(explanation.locator("p").first()).not.toBeEmpty();
  await page
    .getByRole("group", { name: "Filter bagian" })
    .getByRole("button", { name: "TKP" })
    .click();
  const optList = page.getByRole("list", { name: /Pilihan jawaban soal/ });
  const rows = optList.getByRole("listitem");
  await expect(rows).toHaveCount(5);
  for (let i = 0; i < 5; i++) {
    await expect(rows.nth(i)).toContainText(/\+[1-5] poin/);
    await expect(rows.nth(i)).not.toContainText("Salah");
    await expect(rows.nth(i)).not.toContainText("✗");
  }
  // unanswered TKP question (next one) still has full pembahasan
  await page.getByRole("button", { name: "Soal berikutnya" }).click();
  await expect(page.getByRole("region", { name: "Pembahasan", exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Pembahasan", exact: true }).locator("p").first()
  ).not.toBeEmpty();

  // i) second device
  const second = await newSignedInContext(browser, email, { width: 1280, height: 900 });
  await second.page.goto("/riwayat");
  await expect(second.page.getByRole("link", { name: "Hasil" }).first()).toBeVisible();
  await expect(second.page.getByRole("link", { name: "Bahas" }).first()).toBeVisible();
  await expect(second.page.getByRole("link", { name: /Unduh PDF/ }).first()).toBeVisible();
  await second.context.close();
});
