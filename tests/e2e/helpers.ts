import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";

export const PASSWORD = "Tryout-Pass-2026!";

export function uniqueEmail(prefix = "e2e"): string {
  return `${prefix}-${Date.now()}-${randomUUID().slice(0, 8)}@example.test`;
}

/** Creates the account through the auth API (the UI only exposes sign-in). */
export async function signUp(page: Page, email: string): Promise<void> {
  const res = await page.request.post("/api/auth/sign-up/email", {
    data: { email, password: PASSWORD, name: "Peserta E2E" },
    headers: { Origin: "http://127.0.0.1:4173" },
  });
  expect(res.ok(), `sign-up failed: ${res.status()}`).toBeTruthy();
  // Drop the auto-created session so the UI sign-in is genuinely exercised.
  await page.context().clearCookies();
}

export async function signInViaUi(page: Page, email: string, next = "/paket") {
  await page.goto(`/masuk?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Alamat email").fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk dengan Email" }).click();
  await page.waitForURL(`**${next}`);
}

export async function newSignedInContext(
  browser: import("@playwright/test").Browser,
  email: string,
  viewport = { width: 1280, height: 900 }
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4173",
    viewport,
  });
  const page = await context.newPage();
  await signInViaUi(page, email);
  return { context, page };
}

/** Starts an attempt via API for the signed-in page; returns the attempt id + revision. */
export async function startAttemptViaApi(page: Page) {
  const res = await page.request.post("/api/attempts", {
    data: { packageKey: "skd-2026-p1", ruleProfileCode: "umum", extendedTime: false },
    headers: {
      Origin: "http://127.0.0.1:4173",
      "Idempotency-Key": randomUUID(),
    },
  });
  expect(res.ok(), `start attempt failed: ${res.status()}`).toBeTruthy();
  const body = await res.json();
  return body as { id: string; attemptRevision: number; items: Array<{ id: string }> };
}

export async function submitAttemptViaApi(
  page: Page,
  attemptId: string
): Promise<void> {
  const get = await page.request.get(`/api/attempts/${attemptId}`);
  const attempt = await get.json();
  const res = await page.request.post(`/api/attempts/${attemptId}/submit`, {
    data: { expectedAttemptRevision: attempt.attemptRevision },
    headers: {
      Origin: "http://127.0.0.1:4173",
      "Idempotency-Key": randomUUID(),
    },
  });
  expect(res.ok(), `submit failed: ${res.status()}`).toBeTruthy();
}
