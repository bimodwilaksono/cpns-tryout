import { build } from "esbuild";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { Client } from "pg";
import {
  signInViaUi,
  signUp,
  startAttemptViaApi,
  submitAttemptViaApi,
  uniqueEmail,
} from "./helpers";

const SERVER = "http://127.0.0.1:4173";
const SUPPORT_COPY = /Latihan ini membantu/;
// The provider mounts an inline container and a full-screen overlay; both ids
// start with "trbtn-overlay-". Only the overlay is the modal (#trbtn-overlay-N).
const OVERLAY =
  '[id^="trbtn-overlay-"]:not([id^="trbtn-overlay-container-"])';
const DIRECT_URL = "https://trakteer.id/bimolaksono/tip";
const EMBED_IFRAME = 'iframe[src*="trakteer.id"]';

// Same local test database the Playwright web server is bootstrapped against.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

/**
 * Deterministic stand-in for the provider's official overlay script. It keeps
 * the contract our integration relies on: `init` returns an incrementing id,
 * `draw(id)` mounts the button before `script.troverlay[id]`, the button click
 * creates the full-screen iframe overlay, and an `embed.modalClosed` message
 * hides it 200ms later.
 */
const STUB_SCRIPT = `
(() => {
  if (window.trbtnOverlay) return;
  let nextId = -1;
  const configs = {};
  window.trbtnOverlay = {
    init(text, color, url, src, size = 40, pos = "inline") {
      nextId += 1;
      const id = nextId;
      configs[id] = { text, color, url: url + "?embedId=" + id, src, size: size / 40, pos };
      return id;
    },
    updateSize(id, cb) {
      window.setTimeout(() => {
        cb && cb(document.getElementById("trbtn-overlay-container-" + id));
      }, 30);
    },
    draw(id) {
      const cfg = configs[id];
      const mount = document.querySelectorAll("script.troverlay")[id];
      if (!mount) throw new Error("trakteer stub: missing script.troverlay[" + id + "]");
      const wrap = document.createElement("div");
      wrap.id = "trbtn-overlay-container-" + id;
      wrap.className = "trbtn-overlay-container " + cfg.pos;
      const anchor = document.createElement("a");
      anchor.className = "trbtn";
      anchor.title = "Dukung saya di trakteer.id";
      anchor.style.backgroundColor = cfg.color;
      anchor.style.transform = "scale(" + cfg.size + ")";
      anchor.innerHTML =
        '<span class="trbtn-txt"><img src="' + cfg.src + '" alt="Traktiran" class="trbtn-img"/>' +
        "<span>" + cfg.text + "</span></span>";
      wrap.appendChild(anchor);
      mount.parentNode.insertBefore(wrap, mount);

      const attach = () => {
        anchor.addEventListener("click", () => {
          let overlay = document.getElementById("trbtn-overlay-" + id);
          if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "trbtn-overlay-" + id;
            overlay.style.cssText =
              "display:none;position:fixed;top:0;left:0;width:100%;height:100%;z-index:9999999";
            const iframe = document.createElement("iframe");
            iframe.src = cfg.url + "&ref=" + encodeURIComponent(window.location.href);
            iframe.title = "Formulir dukungan Trakteer";
            iframe.style.cssText = "width:100%;height:100%;border:0";
            overlay.appendChild(iframe);
            document.body.appendChild(overlay);
          }
          overlay.style.display = "block";
          const iframe = overlay.querySelector("iframe");
          if (iframe && iframe.contentWindow) {
            iframe.contentWindow.postMessage({ type: "embed.openModal" }, "*");
          }
        });
      };
      window.trbtnOverlay.updateSize(id, attach);
    },
  };
  window.addEventListener("message", (event) => {
    if (!event.data || event.data.type !== "embed.modalClosed") return;
    document.querySelectorAll('[id^="trbtn-overlay-"]').forEach((overlay) => {
      window.setTimeout(() => { overlay.style.display = "none"; }, 200);
    });
  });
})();
`;

const STUB_EMBED = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><title>Stub Trakteer</title></head>
<body>
<h1>Stub Trakteer</h1>
<button id="close" type="button">Tutup</button>
<script>
  document.getElementById("close").addEventListener("click", () => {
    parent.postMessage({ type: "embed.modalClosed" }, "*");
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") parent.postMessage({ type: "embed.modalClosed" }, "*");
  });
  window.addEventListener("message", (event) => {
    if (event.data && event.data.type === "embed.openModal") {
      document.body.dataset.opened = "true";
    }
  });
</script>
</body></html>`;

async function stubTrakteer(
  context: BrowserContext,
  { script = "stub" }: { script?: "stub" | "block" } = {}
) {
  if (script === "stub") {
    await context.route("https://edge-cdn.trakteer.id/js/trbtn-overlay.min.js*", (route) =>
      route.fulfill({
        contentType: "application/javascript; charset=utf-8",
        body: STUB_SCRIPT,
      })
    );
  } else {
    await context.route("https://edge-cdn.trakteer.id/js/trbtn-overlay.min.js*", (route) =>
      route.abort()
    );
  }
  await context.route("https://trakteer.id/v1/**", (route) =>
    route.fulfill({ contentType: "text/html; charset=utf-8", body: STUB_EMBED })
  );
  await context.route("https://edge-cdn.trakteer.id/images/**", (route) => route.abort());
  await context.route(DIRECT_URL, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><h1>Direct Trakteer</h1>",
    })
  );
}

async function newStubbedContext(
  browser: Browser,
  email: string,
  viewport = { width: 1280, height: 900 }
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: SERVER, viewport });
  await stubTrakteer(context);
  const page = await context.newPage();
  await signInViaUi(page, email);
  return { context, page };
}

/** Moves an active attempt's deadline in the past using the local test DB. */
async function expireAttemptSoon(attemptId: string, seconds: number) {
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `UPDATE attempt SET deadline_at = now() + ($2 || ' seconds')::interval WHERE id = $1`,
      [attemptId, String(seconds)]
    );
  } finally {
    await client.end();
  }
}

async function expectNoWidget(page: Page) {
  await expect(page.locator("[data-trakteer-support-host]")).toHaveCount(0);
  await expect(page.locator(OVERLAY)).toHaveCount(0);
}

async function closeProviderOverlay(page: Page) {
  await page
    .frameLocator(`${OVERLAY} iframe`)
    .getByRole("button", { name: "Tutup" })
    .click();
  await expect(page.locator(OVERLAY)).toBeHidden();
}

test("package list shows the inline block once and hides it during an active attempt", async ({
  page,
}) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");

  await expect(page.getByText(SUPPORT_COPY)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Dukung Kami", exact: true })).toHaveCount(1);
  await expect(page.locator("[data-trakteer-support-host]")).toHaveCount(1);
  await expect(page.locator(OVERLAY)).toHaveCount(0);

  // An active attempt must keep the resume action dominant: no support block.
  const attempt = await startAttemptViaApi(page);
  await page.goto("/paket");
  await expect(page.getByText(/Tryout Anda masih berjalan/)).toBeVisible();
  await expect(page.getByText(SUPPORT_COPY)).toHaveCount(0);
  await expectNoWidget(page);

  // The support widget must never load on an active exam, even on a full load.
  const trakteerRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("trakteer")) trakteerRequests.push(request.url());
  });
  await page.goto(`/tryout/${attempt.id}`);
  await expect(page.getByRole("heading", { name: /^Soal \d+$/ }).first()).toBeVisible();
  await expectNoWidget(page);
  expect(trakteerRequests).toEqual([]);
});

test("inline activation opens the provider overlay directly, with no app-owned payment dialog", async ({
  page,
}) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");

  const trigger = page.getByRole("link", { name: "Dukung Kami", exact: true });
  await trigger.click();

  const overlay = page.locator(OVERLAY);
  await expect(overlay).toBeVisible();
  await expect(overlay.locator(EMBED_IFRAME)).toHaveCount(1);
  await expect(overlay.locator(EMBED_IFRAME)).toHaveAttribute(
    "src",
    /trakteer\.id\/v1\/bimolaksono\/tip\/embed\/modal/
  );
  // No app-owned wrapper: no Radix dialog, no app title/border/close button.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Dukung Kami" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tutup", exact: true })).toHaveCount(0);

  await closeProviderOverlay(page);
  await expect(trigger).toBeFocused();

  // SPA navigation must tear the widget down rather than stack copies.
  await page.getByRole("link", { name: "Riwayat", exact: true }).first().click();
  await page.waitForURL("**/riwayat");
  await expectNoWidget(page);

  await page.goto("/paket");
  await expect(page.locator("[data-trakteer-support-host]")).toHaveCount(1);
  await expect(page.locator("a.trbtn")).toHaveCount(1);
  await expect(page.locator(OVERLAY)).toHaveCount(0);
});

test("completion invitation appears once after manual submit and stays dismissed on reload", async ({
  page,
}) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");

  const attempt = await startAttemptViaApi(page);
  await page.goto(`/tryout/${attempt.id}`);
  await page.getByRole("button", { name: /Selesaikan Tryout/ }).first().click();
  await page.getByRole("button", { name: "Ya, Kumpulkan Hasil" }).click();
  await page.waitForURL(`**/riwayat/${attempt.id}/hasil`);

  const invite = page.getByRole("dialog", { name: "Tryout selesai" });
  await expect(invite).toBeVisible();
  await expect(invite.getByText("Tryout selesai")).toBeVisible();

  // Equal-ease actions; dismiss leaves the results intact.
  await expect(invite.getByRole("button", { name: "Dukung Kami" })).toBeVisible();
  await invite.getByRole("button", { name: "Lihat hasil dulu" }).click();
  await expect(invite).toBeHidden();
  await expect(page.getByRole("heading", { name: "Hasil Tryout", exact: true })).toBeFocused();
  await expect(page.getByText("Skor Total")).toBeVisible();

  // Inline support remains available below.
  await expect(page.getByText(SUPPORT_COPY)).toBeVisible();

  // Activation from the inline block opens the provider overlay, not a dialog.
  await page.getByRole("link", { name: "Dukung Kami", exact: true }).click();
  await expect(page.locator(OVERLAY)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await closeProviderOverlay(page);

  // Reload must not re-show the invitation for the same attempt.
  await page.reload();
  await expect(page.locator(OVERLAY)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(SUPPORT_COPY)).toBeVisible();
});

test("Dukung Kami in the completion invitation hands off to the provider overlay", async ({
  page,
}) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");

  const attempt = await startAttemptViaApi(page);
  await page.goto(`/tryout/${attempt.id}`);
  await page.getByRole("button", { name: /Selesaikan Tryout/ }).first().click();
  await page.getByRole("button", { name: "Ya, Kumpulkan Hasil" }).click();
  await page.waitForURL(`**/riwayat/${attempt.id}/hasil`);

  const invite = page.getByRole("dialog", { name: "Tryout selesai" });
  await expect(invite.getByText("Tryout selesai")).toBeVisible();
  await invite.getByRole("button", { name: "Dukung Kami" }).click();

  // The invitation closes; the provider's own overlay is the only thing shown.
  await expect(invite).toBeHidden();
  await expect(page.locator(OVERLAY)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Hasil Tryout", exact: true })).not.toBeFocused();

  await closeProviderOverlay(page);
  // Inline support stays available and receives focus after the overlay closes.
  await expect(page.getByText(SUPPORT_COPY)).toBeVisible();
  await expect(page.getByRole("link", { name: "Dukung Kami", exact: true })).toBeFocused();
});

test("auto-expiry completion reaches results and prompts exactly once", async ({
  page,
}) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");

  const attempt = await startAttemptViaApi(page);
  // Shorten the deadline before the exam loads; the client timer then expires
  // and the shared completion controller navigates to the results page.
  await expireAttemptSoon(attempt.id, 8);
  await page.goto(`/tryout/${attempt.id}`);
  await page.waitForURL(`**/riwayat/${attempt.id}/hasil`, { timeout: 30_000 });

  const invite = page.getByRole("dialog", { name: "Tryout selesai" });
  await expect(invite.getByText("Tryout selesai")).toBeVisible();
  await expect(page.getByText("Skor Total")).toBeVisible();

  // Escape dismisses it and the results stay intact.
  await page.keyboard.press("Escape");
  await expect(invite).toBeHidden();
  await expect(page.getByRole("heading", { name: "Hasil Tryout", exact: true })).toBeFocused();
  await expect(page.getByText("Skor Total")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a result completed without the completion navigation never prompts", async ({
  browser,
  page: setupPage,
}) => {
  const email = uniqueEmail();
  await signUp(setupPage, email);
  const { page } = await newStubbedContext(browser, email);

  // Completed server-side only: no client completion marker is written.
  const attempt = await startAttemptViaApi(page);
  await submitAttemptViaApi(page, attempt.id);
  await page.goto(`/riwayat/${attempt.id}/hasil`);

  await expect(page.getByText("Skor Total")).toBeVisible();
  await expect(page.getByText("Tryout selesai")).toHaveCount(0);
  await expect(page.getByText(SUPPORT_COPY)).toBeVisible();
  await expect(page.locator(OVERLAY)).toHaveCount(0);
});

test("mobile keeps the support block usable without overflow", async ({ browser, page: setupPage }) => {
  const email = uniqueEmail();
  await signUp(setupPage, email);
  const { page } = await newStubbedContext(browser, email, { width: 390, height: 844 });
  await page.goto("/paket");

  const trigger = page.getByRole("link", { name: "Dukung Kami", exact: true });
  const box = await trigger.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1
  );
  expect(overflow).toBe(true);

  await trigger.click();
  await expect(page.locator(OVERLAY)).toBeVisible();
  await closeProviderOverlay(page);
});

test("a blocked script leaves the native direct link usable and never opens a dialog", async ({
  page,
}) => {
  await stubTrakteer(page.context(), { script: "block" });
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");

  await expect(page.getByText("Buka langsung di Trakteer")).toBeVisible();
  const trigger = page.getByRole("link", { name: "Dukung Kami", exact: true });
  await expect(trigger).toHaveAttribute("href", DIRECT_URL);
  await expect(
    page.getByRole("link", { name: "Buka langsung di Trakteer" })
  ).toHaveAttribute("href", DIRECT_URL);
  await expect(page.locator(OVERLAY)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // With no provider widget the link keeps its native direct destination.
  const popupPromise = page.waitForEvent("popup");
  await trigger.click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(DIRECT_URL);
  await popup.close();
  await expect(page.locator(OVERLAY)).toHaveCount(0);
});

test("direct support link works without application JavaScript", async ({ browser, page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: await page.context().storageState(),
    javaScriptEnabled: false,
  });
  try {
    const noJsPage = await context.newPage();
    await noJsPage.goto("/paket");
    const link = noJsPage.getByRole("link", { name: "Dukung Kami", exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", DIRECT_URL);
    await expect(
      noJsPage.getByRole("link", { name: "Dukung lewat Trakteer", exact: true })
    ).toBeVisible();
    await expect(noJsPage.locator(EMBED_IFRAME)).toHaveCount(0);
    await expect(noJsPage.locator(OVERLAY)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("abandoned completion navigation cannot prompt on a later direct result visit", async ({
  page,
}) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");
  const attempt = await startAttemptViaApi(page);
  await page.goto(`/tryout/${attempt.id}`);
  await page.route(`**/riwayat/${attempt.id}/hasil.data*`, (route) => route.abort());
  const abandoned = page.waitForRequest((request) =>
    request.url().includes(`/riwayat/${attempt.id}/hasil.data`)
  );
  await page.getByRole("button", { name: /Selesaikan Tryout/ }).first().click();
  await page.getByRole("button", { name: "Ya, Kumpulkan Hasil" }).click();
  await abandoned;
  await page.unroute(`**/riwayat/${attempt.id}/hasil.data*`);
  await page.goto(`/riwayat/${attempt.id}/hasil`);
  await expect(page.getByText("Skor Total")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Tryout selesai" })).toHaveCount(0);
});

/**
 * Opt-in real-provider smoke check. It exercises the actual CDN script and
 * embed page (network required), unlike the deterministic stubs above.
 * Run with: TRAKTEER_REAL_PROVIDER=1 npx playwright test -g "real provider"
 */
test("real provider smoke: official overlay opens with the real script and embed", async ({
  page,
}) => {
  test.skip(
    process.env.TRAKTEER_REAL_PROVIDER !== "1",
    "Set TRAKTEER_REAL_PROVIDER=1 to exercise the live Trakteer CDN."
  );
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");

  // The real script loads after mount; wait for the provider widget + its
  // asynchronous click-listener attachment before activating.
  await expect(page.locator("[data-trakteer-support-host] a.trbtn")).toHaveCount(1, {
    timeout: 20_000,
  });
  await page.waitForTimeout(400);

  await page.getByRole("link", { name: "Dukung Kami", exact: true }).click();
  const overlay = page.locator(OVERLAY);
  await expect(overlay).toBeVisible({ timeout: 20_000 });
  await expect(overlay.locator(EMBED_IFRAME)).toHaveCount(1);
  await expect(overlay.locator(EMBED_IFRAME)).toHaveAttribute(
    "src",
    /trakteer\.id\/v1\/bimolaksono\/tip\/embed\/modal/
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
});


async function mountStrictWidget(page: Page) {
  const bundle = await build({
    stdin: {
      contents: `
        import React, { StrictMode, createRef } from "react";
        import { createRoot } from "react-dom/client";
        import { TrakteerSupport } from "./app/components/TrakteerSupport";
        const root = createRoot(document.getElementById("root"));
        const ref = createRef();
        window.harnessOpen = () => ref.current.open();
        window.harnessUnmount = () => root.unmount();
        root.render(React.createElement(StrictMode, null, React.createElement(TrakteerSupport, { ref })));
      `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  await page.route("**/widget-harness", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><body><div id="root"></div></body></html>',
  }));
  await page.goto("/widget-harness");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
}

test("StrictMode initializes one widget and cleans every host on unmount", async ({ page }) => {
  await stubTrakteer(page.context());
  await mountStrictWidget(page);
  await expect(page.locator("a.trbtn")).toHaveCount(1);
  await expect(page.locator("[data-trakteer-support-host]")).toHaveCount(1);
  await expect(page.locator("a.trbtn")).toHaveAttribute("tabindex", "-1");
  await page.evaluate(() => (window as unknown as { harnessUnmount(): void }).harnessUnmount());
  await expectNoWidget(page);
});

test("widget retry is cancelled before detached provider DOM can be clicked", async ({ page }) => {
  await stubTrakteer(page.context());
  const guardedScript = STUB_SCRIPT.replace(
    'anchor.addEventListener("click", () => {',
    `anchor.dataset.ready = "true";
     anchor.addEventListener("click", () => {
       if (!wrap.isConnected) throw new Error("Detached provider click");
       window.providerClicks = (window.providerClicks || 0) + 1;
       if (window.providerClicks === 1) return;`
  );
  await page.route("https://edge-cdn.trakteer.id/js/trbtn-overlay.min.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: guardedScript,
  }));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mountStrictWidget(page);
  await expect(page.locator("a.trbtn")).toHaveAttribute("data-ready", "true");
  await page.evaluate(() => {
    const harness = window as unknown as { harnessOpen(): void; harnessUnmount(): void };
    harness.harnessOpen();
    harness.harnessUnmount();
  });
  await page.waitForTimeout(220);
  await expectNoWidget(page);
  expect(await page.evaluate(() => (window as unknown as { providerClicks: number }).providerClicks)).toBe(1);
  expect(errors).toEqual([]);
});

test("modified link activation preserves native navigation with a ready widget", async ({ page }) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");
  await expect(page.locator("a.trbtn")).toHaveCount(1);
  const prevented = await page.getByRole("link", { name: "Dukung Kami", exact: true }).evaluate((link) => {
    return ["ctrlKey", "metaKey", "shiftKey", "altKey"].map((modifier) => {
      let intercepted = false;
      const observe = (event: MouseEvent) => {
        if (event.target !== link) return;
        intercepted = event.defaultPrevented;
        event.preventDefault();
        window.removeEventListener("click", observe);
      };
      window.addEventListener("click", observe);
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, [modifier]: true }));
      return intercepted;
    });
  });
  expect(prevented).toEqual([false, false, false, false]);
  await expect(page.locator(OVERLAY)).toHaveCount(0);
});

test("invitation activation opens the direct fallback while the provider script stalls", async ({ page }) => {
  await stubTrakteer(page.context());
  const email = uniqueEmail();
  await signUp(page, email);
  await signInViaUi(page, email, "/paket");
  const attempt = await startAttemptViaApi(page);
  await page.goto(`/tryout/${attempt.id}`);
  await page.route("https://edge-cdn.trakteer.id/js/trbtn-overlay.min.js*", () => {});
  await page.getByRole("button", { name: /Selesaikan Tryout/ }).first().click();
  await page.getByRole("button", { name: "Ya, Kumpulkan Hasil" }).click();
  const invite = page.getByRole("dialog", { name: "Tryout selesai" });
  await expect(invite).toBeVisible();
  const popupPromise = page.waitForEvent("popup");
  await invite.getByRole("button", { name: "Dukung Kami", exact: true }).click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(DIRECT_URL);
  await popup.close();
  await expect(invite).toBeHidden();
  await expectNoWidget(page);
});
