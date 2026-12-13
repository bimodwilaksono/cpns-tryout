# Inline Trakteer Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans after user review. Apply ponytail and antislop during mode. No subagents inside the executor.

**Goal:** Add an optional inline Trakteer support button without interrupting tryout or competing with results and learning actions.

**Architecture:** One small reusable Trakteer support component, mounted only on the package-list page and completed-attempt results page. Adapt the supplied official inline widget to the existing React lifecycle; keep a direct support link available if the external script is blocked.

**Tech Stack:** Existing React Router, React, TypeScript, Tailwind, Playwright; no new package dependency or backend/storage change.

**Spec:** Short design below. Status: design approved; implemented locally and reviewed.

## Short design

### Placement and tone

1. Bottom of `app/routes/_app.riwayat.$attemptId.hasil.tsx`, after the complete results and existing main actions. This reaches users after they benefit from the service.
2. Bottom of `app/routes/_app.paket._index.tsx`, after the package list. Render once per page, never in each package card. Hide this support block if that page reports an active attempt, keeping the resume action dominant.

Use the existing page width, a subtle top divider and comfortable vertical spacing. Avoid a new promotional card, large illustration, animation, floating/sticky positioning, or a header donation CTA. Keep desktop inline; stack naturally on a narrow phone. No integration in `app/root.tsx`, active exam routes, exam instructions, or the question review navigator.

Suggested copy:

> Latihan ini membantu? Kamu bisa mendukung pengembangan TryoutCPNS.
>
> [Dukung Kami]  Dukungan bersifat sukarela.

No guilt, countdown, suggested amount, progress target, automatic payment popup, or access restriction. The completion invitation below is separately dismissible. Donation state does not affect exam access, answers, history, or PDF.

The supplied official widget remains red `#BE1E2D` with readable button text. Verify the generated button's actual text contrast and keyboard focus. Keep visual direction from the existing app: energy 1 / rhythm 1 / motion 1; Trakteer's red identifies the support action, not the page's primary action.

### Post-completion prompt (user-requested addition)

In addition to the inline placements, offer a dismissible support invitation after a newly completed authenticated attempt reaches its results page. It must never interrupt submission or delay showing scores. Do not show it on ordinary visits to old results, refresh, or repeated visits in the same tab/session. Manual submission and automatic expiry can both trigger this completion flow.

Use the existing accessible dialog primitive, with focus trapping/restoration, Escape and a visible close button. Title: `Tryout selesai`. Body: `Terima kasih sudah latihan bersama TryoutCPNS. Kalau latihan ini membantu, kamu bisa mendukung pengembangannya lewat Trakteer.` Actions: `Dukung Kami` and `Lihat hasil dulu`. Include `Dukungan bersifat sukarela.` Closing leaves the results page intact and never reopens the invitation for that attempt in the same tab/session.

This invitation is not the Trakteer payment modal. Load/open the donation embed only after explicit activation of Dukung Kami; do not nest two dialogs or open both simultaneously. A direct provider link is a fallback if the widget fails. No nagging on another action or repeated prompt after dismissal. Inline support remains available at the bottom.

Implement a small completion marker with the existing completion navigation (manual and expiry); consume it on the results page with session-scoped deduplication by attempt ID. Do not infer new completion merely from being on a result URL. Inspect the actual completion handlers before specifying the exact marker wiring. Do not modify timer/scoring/submission semantics. Guest completion prompt is outside this initial addition unless the user requests it; guest visitors still have the inline package-list placement.

### Approaches

- **Recommended:** Official inline widget from the user's snippet, scoped to the support component, with a usable direct-link fallback. Preserves the supplied Trakteer modal flow and branding. Requires checking the script's insertion and cleanup behavior in React.
- **Simpler alternative:** A native styled link to `https://trakteer.id/bimolaksono/tip`, opening Trakteer directly. Less third-party JavaScript and easier lifecycle behavior, but changes the requested embedded-modal interaction. Do not silently replace the requested widget with this approach.

### Supplied widget configuration

- Script: `https://edge-cdn.trakteer.id/js/trbtn-overlay.min.js?v=14-05-2025`
- Label: `Dukung Kami`
- Color: `#BE1E2D`
- Modal URL: `https://trakteer.id/v1/bimolaksono/tip/embed/modal`
- Icon: `https://edge-cdn.trakteer.id/images/embed/trbtn-icon.png?v=14-05-2025`
- Size argument: `40`
- Position argument: `inline`
- Calls: `trbtnOverlay.init(...)`, then `trbtnOverlay.draw(trbtnId)`.

The script URL returned HTTP 403 to both web fetch and local HTTP inspection during planning. Its DOM behavior is not verified. Do not guess that it safely supports async insertion, a specific mount argument, or repeated draw calls. Inspect its browser behavior or obtain readable source before selecting the exact lifecycle adaptation. If it still cannot be loaded, retain the fallback and report the embed verification blocker rather than claiming the modal works.

## Global constraints

- No donation prompt during an active exam, no automatically opened payment modal, no floating button. The user-requested invitation may open once only after a new completion reaches results.
- Load the script only when the support component is mounted, not synchronously in the global head.
- React remount/navigation must not create duplicate buttons, scripts, modals, or listeners.
- Remove component-owned widget/modal artifacts and cancel stale initialization when unmounting.
- Preserve a stable reserved button area to avoid late layout movement; support text and fallback remain usable with JS blocked or script errors.
- Keyboard access, visible focus, meaningful accessible label, and Escape/close behavior must be verified for the actual widget. If the provider fails these, report it and propose the native-link alternative before adding elaborate workarounds.
- No donation API, payment handling, transaction logging, or secrets in this app.
- No new dependency, unrelated refactor, commit, push, or deployment in this task.
- Executor: `claudeAgent/qwen/qwen4-35b-a3b`, with user-authorized alternative `claudeAgent_deepseek/deepseek-flash[1m]` if needed.
- Independent reviewer: `codex/gpt-6.1-sol`.

## Review focus

1. Script blocking or delayed load must leave a working support link and all app actions intact.
2. Client-side navigation and remount must not multiply widgets or leak an overlay onto the active exam.
3. The payment modal opens only after user activation; the completion invitation appears once per new completed attempt, is dismissible, and does not recur on refresh/history visits. Both close accessibly.
4. Mobile width must not overflow or hide main content; reserve space while loading.
5. The donation block must stay below main content, appear once, and remain optional in copy and behavior.

## Task 1: Add the scoped support component and placements

**Files:**
- Create: `app/components/TrakteerSupport.tsx` (support copy, inline widget host, lifecycle, fallback).
- Modify: `app/routes/_app.paket._index.tsx` (one placement at bottom, hidden with active attempt).
- Modify: `app/routes/_app.riwayat.$attemptId.hasil.tsx` (one inline placement at bottom plus completion invitation).
- Modify: `app/routes/tryout.$attemptId.tsx` (minimal completion navigation marker; manual and expiry share the existing completion handler).
- Create: `tests/e2e/trakteer-support.spec.ts` (scoped regression checks).

**Interfaces:**
- Consumes: provider configuration above and the existing package page's `activeAttempt` condition.
- Produces: `<TrakteerSupport />`, with no caller configuration needed for a single account.

- [ ] Inspect the official widget source/live behavior to determine safe mount, singleton loading, modal lifecycle, and teardown. Keep the implementation proportional to one widget; no general script framework.
- [ ] Add focused browser tests for inline placement, label/destination, responsive layout, script failure fallback, and no duplicate widgets across navigation. Stub the external CDN for deterministic lifecycle tests; report real-provider validation separately. Use existing test auth helpers and local test DB only.
- [ ] Add regression coverage for new manual/expired completion prompting once, historical result visits not prompting, dismiss/refresh behavior, keyboard close/focus, and explicit support activation.
- [ ] Implement the small completion marker and dismissible invitation using the existing dialog primitive. Keep scores visible behind the invitation and isolate third-party widget loading until explicit support activation.
- [ ] Implement the support component and mount it in the two proposed positions. Do not execute raw inline script text through React or use `dangerouslySetInnerHTML` expecting scripts to run. Avoid parser-only `document.write` behavior after page load.
- [ ] Verify click-to-open payment behavior, once-only completion invitation, close/Escape, focus behavior, and no widget artifacts on an active exam. If inaccessible or unavailable, document the concrete provider limitation and preserve fallback.
- [ ] Run focused Playwright tests, `npm run typecheck`, `npm run build`, and `git diff --check`. Check actual button foreground/background contrast and mobile wrapping. Do not write implementation-mirroring unit tests for static copy.
- [ ] Request the specified GPT-6.1 Sol review with the diff, plan, and evidence. Fix actionable findings and rerun affected checks.

## Handoff

Present the two placements and short copy for user review before dispatching implementation. Report verified widget behavior separately from mocked tests; no claim that the third-party modal works solely from stubs. Keep changes local until further instruction.

## Completion evidence (2026-12-13)

Status: implemented and verified locally; user will test afterward.

**Files changed (working tree, uncommitted):**
- `app/components/TrakteerSupport.tsx` (new): inline block + controlled Radix dialog hosting the provider embed iframe, direct-link fallback, `Dialog.Trigger` so focus returns to the inline button on close.
- `app/lib/support-invite.ts` (new): in-memory completion token paired with the immediate React navigation state; consumed once and lost on full reload.
- `app/routes/_app.paket._index.tsx`: one placement after the package list, rendered only when `!activeAttempt`.
- `app/routes/_app.riwayat.$attemptId.hasil.tsx`: inline block after all results content plus the one-shot `Tryout selesai` invitation (Radix dialog, title/body/copy from the plan, `Dukung Kami` / `Lihat hasil dulu`, close X).
- `app/routes/tryout.$attemptId.tsx`: writes the marker in the shared `handleCompleted` used by manual submit and auto-expiry, then navigates with `replace`.
- `tests/e2e/trakteer-support.spec.ts` (new): 10 focused browser tests, including no-JavaScript fallback and abandoned completion navigation.
- No backend, scoring, timer, schema, dependency, or `package.json` changes.

**Embed decision (superseded 2026-12-13 by the user correction below):** the first implementation framed the provider embed URL inside an app-owned Radix dialog. The user rejected that wrapper: it produced a second white "Dukung Kami" dialog around the provider's own dark "Kirim Trakteeran" modal. The current implementation launches the provider's official overlay directly and has no app-owned payment dialog.

**Commands and outcomes:**
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `npm test` (Vitest) — 12 files / 176 tests pass.
- `npx playwright test tests/e2e/trakteer-support.spec.ts` — 8/8 pass (package-list placement and active-attempt hiding; dialog open/Escape/focus restore/no artifacts across navigation; manual-submit invitation once + `Lihat hasil dulu` + reload; invitation → `Dukung Kami` opens exactly one embed dialog, no nesting; auto-expiry completion reaches results and prompts once, Escape dismisses, reload does not re-prompt; server-completed result without completion navigation never prompts; 390px mobile 44px target and no horizontal overflow; direct link with embed requests aborted).
- `git diff --check` — clean.
- Button contrast: white on `#BE1E2D` = 6.15:1 (WCAG AA pass).

**Deviations / limitations:**
- Auto-expiry coverage sets the test attempt's `deadline_at` to now+8s through the local test DB (port 5433) so the client timer takes the real expiry path; no application/backend change.
- The third-party payment flow itself was not exercised. Tests verify open/close/fallback behavior only; no claim is made that a donation can be completed from the iframe.
- A `<noscript>` direct provider link is rendered outside the dialog, so support remains reachable when application JavaScript is disabled. The iframe-failure fallback remains inside the dialog.
- `tryout.tamu.tsx` (guest completion) is untouched, so guest completion does not prompt; guest package-list inline support remains.

**Blockers:** none for the implementation. Real-provider payment verification remains a manual user check.


## GPT-6.1 Sol review fixes

Three P2 findings were fixed: a no-JavaScript link outside the portal; explicit invitation focus restoration to the results heading (skipped during payment handoff); and navigation-bound in-memory eligibility replacing stale sessionStorage markers.

Fresh verification: focused support-token unit tests 4/4 pass; typecheck and production build pass; Playwright support spec exits successfully with last-run status `passed` and no failed tests (10 scenarios). Added assertions cover decline/Escape restoring heading focus, payment handoff focus, actual React navigation cleanup, JavaScript-disabled fallback, and interrupted completion navigation followed by a direct result visit without a popup. `git diff --check` is clean. No real donation was made.

Antislop changed-surface gate: contrast PASS (white/red 6.15:1); mobile PASS (390px no-overflow and >=44px target assertions); dialog/focus/fallback PASS (focused browser tests); intent/copy PASS (approved voluntary copy, no pressure or floating controls); source/build PASS. No full-app accessibility audit or successful third-party payment claim.

## User correction (2026-12-13): remove the app-owned payment dialog

Requirement: clicking `Dukung Kami` must open Trakteer's own overlay directly. The app must not wrap the payment flow in its own title/border/close/boxed-iframe dialog. Keep the once-after-completion `Tryout selesai` invitation, the inline placements, the no-JS fallback, the navigation-bound completion token, and the existing focus behavior.

### Official script behavior (read from the supplied source)

The supplied URL now returns the real script (HTTP 200, ~4.9 KB). Its behavior, verified by reading the source before adapting anything:

- `trbtnOverlay.init(text, color, url, src, size = 40, pos = "inline")` appends `?embedId=<n>` to the modal URL, stores the config, and returns an incrementing id.
- `trbtnOverlay.draw(id)` injects a `<style>` and Google Fonts `<link>`, then inserts the provider button before `document.querySelectorAll("script.troverlay")[id]`.
- The provider attaches the button's click listener asynchronously through `updateSize`, which polls every 100 ms until the button has a measurable width.
- The first click creates `#trbtn-overlay-<id>`, a fixed full-viewport `display:none` container with an iframe at `<modal URL>?embedId=<n>&ref=<current page>`. It then shows the container and posts `{ type: "embed.openModal" }` into the iframe.
- An `embed.modalClosed` window message hides the container 200 ms later. The script exposes no public close, destroy, or readiness API.

### Current integration

- `app/components/TrakteerSupport.tsx` is the only support control. The visible `Dukung Kami` element is a real `<a href="https://trakteer.id/bimolaksono/tip">`, so no-JS users and script/load failures keep a native direct link. With JS ready, its click is intercepted and the provider overlay is opened instead.
- The provider script is injected only when the component mounts (package list and results, never the exam routes). It is requested once per document.
- Each mount builds one provider widget in an off-screen `aria-hidden` host: `init`, create `id + 1` empty `script.troverlay` placeholders (the provider's id counter cannot be reset), `draw`, then keep a reference to the provider button (used only as the official opener).
- `open()` invokes the provider button, retries once if the provider's asynchronous click-listener attachment had not finished, and focuses the provider iframe. No app dialog is rendered.
- Escape (while focus is in the app document) hides the overlay; `embed.modalClosed` restores focus to the inline trigger. The completion invitation closes first, suppresses results-heading focus during the handoff, then calls the same `open()`.
- Unmount removes the overlay, the off-screen host and placeholders, and the style/font nodes added by `draw`, so SPA navigation and the exam routes keep no widget DOM. The `noscript` link remains.

### Third-party limitations (not fixable from the app)

- The provider overlay is a bare full-viewport iframe container: no dialog role or accessible name, no focus trap, and no public close API. Escape handling exists only while focus remains in the app document; keys inside the provider iframe are the provider's responsibility.
- If the embed iframe fails after the overlay opens, the app cannot detect it reliably. The native direct link remains available in the inline block and as the trigger's `href`; closing the overlay is provider-controlled.
- The provider keeps its id counter and config array in a closure that cannot be reset without a full document reload. Per mounted widget, our DOM artifacts are removed, but the provider's global state and its one-shot anonymous window listeners remain. `updateSize` can keep polling if its Quicksand font check never succeeds (e.g. Google Fonts blocked). Both are provider-side.
- The real-provider smoke test verifies the official script mounts, the overlay opens, and its iframe points at the provider embed. It does not verify donation completion or the provider's own close UI.

### Verification (2026-12-13)

- `npm run typecheck` — pass.
- `npm run build` — pass.
- `npm test` — 13 files / 180 tests pass (includes the 4 navigation-bound support-token tests).
- `npx playwright test tests/e2e/trakteer-support.spec.ts` — 10 passed, 1 skipped (opt-in real provider). Coverage: inline placement and active-exam hiding with zero Trakteer requests; direct provider overlay with no app dialog; close/focus restore; SPA unmount and remount without duplicates; manual-completion invitation once, decline, reload; invitation handoff to the provider overlay; auto-expiry once; server-completed result without prompt; 390 px no-overflow and 44 px target; blocked-script native fallback (opens the direct page); no-JS direct link; abandoned completion navigation.
- `TRAKTEER_REAL_PROVIDER=1 npx playwright test tests/e2e/trakteer-support.spec.ts -g "real provider"` — pass against the live CDN and embed.
- `git diff --check` — clean.
- Unrelated existing e2e strict-locator failures were observed in `full-journey.spec.ts` and `a11y-and-mobile.spec.ts` (`Simulasi SKD CPNS 2026 — Paket 1` matches Packages 1 and 10-18). They occur before any support interaction and are not caused by this change.


## Native overlay review corrections

GPT-6.1 Sol reported four P2 issues. Fixed locally:
- Each effect owns a cancellation flag; stale async script resolution cannot initialize another widget during StrictMode replay. Removed the extra initialization promise/ref machinery.
- Invitation support activation opens the real provider page synchronously when the widget is not ready, retaining the user gesture instead of awaiting a stalled script.
- Widget destruction cancels the pending retry and guards callbacks against detached provider DOM. Effect cleanup also cancels delayed focus restoration.
- Modified/non-primary link activations preserve native navigation; hidden provider anchors are removed from keyboard tab order.

Close-message handling verifies both provider origin and iframe source before restoring app focus. No extra app-owned payment modal was introduced.

Fresh browser verification: 14 scenarios passed, 1 opt-in real-provider test skipped. New regression checks run a development React StrictMode harness using the installed esbuild tool, test cancellation before retry, modified clicks without interception, and a stalled-script invitation falling back immediately. Build and typecheck pass. Real payment and keyboard behavior inside the third-party frame remain unverified. Changes are local and uncommitted.


## Production trial handoff

User requested committing the current integration for a production trial. Latest local test suite passes. A Safari-style embed request can receive a Cloudflare 403 block page with X-Frame-Options SAMEORIGIN; the provider direct page returned 200 in the same diagnostic. Production behavior and actual payment remain unverified. Keep the native direct-link fallback. No deployment is performed by this commit.
