# Review Navigator Status Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this single task. Follow ponytail and antislop during mode. No additional delegates inside the executor.

**Goal:** Show question outcomes in the completed-exam number navigator so candidates can quickly find answers needing review.

**Architecture:** Reuse the route's existing `getReviewState(item)` and `STATE_LABEL`. Change only the completed-attempt `ReviewNavigatorList`, which already serves desktop and mobile. No database, API, scoring, or active-exam changes.

**Tech Stack:** Existing React, TypeScript, Tailwind tokens, Playwright, and Vitest; no new dependencies.

**Spec:** The short design below, derived from the user's request for red/green question-number indicators after completion. Status: approved by the user and implemented.

## Short design and approaches

The current navigator gives every answered question a green check, including wrong answers. The active tile becomes blue and flagged tiles become amber regardless of outcome.

Use the existing four-state model rather than a binary correct/wrong mapping, because TKP can earn partial points:

| Existing review state | Tile treatment | Visible symbol | Legend |
| --- | --- | --- | --- |
| `benar` | Success green tint, border, and text | ✓ | Benar / skor maksimal |
| `salah` | Danger red tint, border, and text | × | Salah |
| `parsial` | Warning amber tint, border, and text | ~ | Skor parsial |
| `kosong` | Existing neutral surface and secondary text | − | Tidak dijawab |

The current question keeps its outcome treatment and adds an independent brand outline/ring with offset. Preserve `aria-current="step"`, keyboard focus styling, descriptive accessible names, original numbering, and flag marker. The current indicator must not replace the green/red/amber fill or the outcome symbol. Flags remain top-right and outcomes bottom-left. Update the legend to explain outcomes, flags, and the current-question indicator.

Alternatives considered: binary red/green would mislabel partial TKP scores; changing the active-exam navigator would reveal outcomes during the test. The local four-state treatment is the smallest accurate solution. Keep the existing layout, typography, spacing, and animations (energy 1 / rhythm 1 / motion 1); colors encode outcomes and symbols avoid color-only meaning.

## Global constraints

- Reuse `getReviewState`; do not change scoring/classification semantics.
- Scope is completed-attempt pembahasan only.
- Reuse `--success-*`, `--danger-*`, `--warn-*`, and existing focus/brand tokens.
- No new dependencies, schema changes, asset generation, deployment, or unrelated refactoring.
- Retain existing filters, touch target sizes, native buttons, navigation handlers, and flag semantics.
- Executor: `claudeAgent/qwen/qwen4-35b-a3b`; user-authorized alternative is `claudeAgent_deepseek/deepseek-flash[1m]` if needed. No unrequested model substitution.
- Independent reviewer: `codex/gpt-6.1-sol`.

## Review focus

1. Wrong answered questions must never receive a green success check.
2. Selecting a question must preserve its outcome color and symbol.
3. Flagging a question must not override its outcome.
4. TKP partial credit and unanswered questions must retain distinct, accurate labels.
5. Mobile dialog and desktop rail must share the treatment without breaking filters or question selection.

## Task 1: Render review outcomes and verify them

**Files:**
- Modify: `app/routes/riwayat.$attemptId.pembahasan.tsx` (`ReviewNavigatorList` only, plus a minimal adjacent constant if useful).
- Test: `tests/e2e/review-navigator.spec.ts` (new focused scenario using existing helpers and synthetic/mocked completed-review fixtures; do not depend on production question content).
- Reference: `app/app.css` (reuse tokens; no changes expected).

**Interfaces:**
- Consumes: existing `ReviewItem`, `getReviewState(item): ReviewState`, `STATE_LABEL`, `entries`, `activeId`, `onSelect`, `touch`.
- Produces: the same navigator props and interactions, with outcome-specific styling, icons, and legend.

- [x] Add a focused regression scenario with completed-review fixtures covering full marks, wrong TWK/TIU, partial TKP, unanswered, and flagged outcomes. Assert symbols, accessible status labels, and corresponding state token classes. Reuse the authenticated test setup or intercept the review route's loader response without weakening production auth. Test at desktop and mobile widths.
- [x] Run `npm run test:e2e -- tests/e2e/review-navigator.spec.ts` against the current implementation and confirm the outcome assertions fail. Report infrastructure failures separately; they do not demonstrate the regression.
- [x] Replace the answered/active/flagged tone precedence in `ReviewNavigatorList` with status-first colors and symbols. Add an independent current-question ring and retain flag markers. Update the legend consistently.
- [x] Rerun the focused scenario. Select wrong and partial questions, confirm status persists with `aria-current`, exercise a filter, and select a tile through the mobile dialog. Verify the existing question content changes to the selected number.
- [x] Run `npm run typecheck` and `npm run build`. If database/browser infrastructure prevents the focused scenario, document the exact blocker and use a small no-dependency server-render component test for outcome rendering where feasible; do not claim a browser pass.
- [x] Have `codex/gpt-6.1-sol` independently review the diff, behavior, tests, and scope; fix concrete findings and rerun affected checks. Do not commit, push, or deploy unless requested.

## Initial evidence

- Existing `ReviewNavigatorList` is shared by desktop and the mobile dialog.
- Existing review data already includes awarded/max points and the selected answer; no additional server data is needed.
- Measured token contrast: green accent/tint 6.87:1, red accent/tint 6.47:1, amber accent/tint 6.09:1. Text and symbols meet 4.5:1 for these pairings.
- Working tree was clean before this plan was added.

## Delivery check

Report outcome rendering, symbols/accessible labels, active/flagged precedence, desktop/mobile verification, and build/typecheck results with evidence. Apply the antislop gate to the changed surface; do not claim a whole-app accessibility audit. The current task is planning only until this design is reviewed.


## Completion evidence

- Qwen4-35B-A3B implemented the scoped route change and regression coverage.
- GPT-6.1 Sol reviewed it and found two issues: package-content-dependent E2E data and missing tile border width. Both were corrected locally.
- The E2E test now publishes a five-question synthetic package to the Docker test database only, uses authenticated APIs, and checks computed red border color and 1px border width on desktop plus border width on mobile.
- Fresh verification after corrections: focused unit tests 8/8 pass; focused desktop/mobile Playwright scenario passes including scoped axe; typecheck and production build pass; `git diff --check` passes.
- Executor reported two full-suite E2E failures reproduced on the baseline due to loose Paket 1 title selectors. These unrelated tests were not modified or rerun after the focused corrections.
- Antislop changed-surface gate: outcome colors and non-color symbols PASS (unit and browser assertions); current/flagged state preservation PASS (browser clicks); contrast PASS (measured token pairs); mobile interaction PASS (390px dialog selection); accessibility PASS (scoped axe and preserved native button/focus semantics); source/build PASS. No full-app accessibility certification claimed.
- Full unit/integration suite rerun before commit: 12 files, 176 tests passed. No deployment performed.

## Palette correction (2026-12-13, follow-up)

The user reported the red/green outcome colors as not colorblind-friendly. The design above is preserved as history; this section records the correction implemented locally.

Final navigator palette (`STATE_TONE` only; `ReviewOptionRow` content colors untouched):

| State | Tile treatment | Symbol |
| --- | --- | --- |
| `benar` | Brand blue: `--brand-primary` #183B7A border/text on `--brand-tint` #E7EFFB | ✓ |
| `salah` | Blood red kept per user preference: `--danger-accent` #A61B29 border/text on `--danger-tint` #FDEAEF | × |
| `parsial` | Scoped purple pair: #6B46A1 border/text on #F1EAF8 (no global token added) | ~ |
| `kosong` | Unchanged neutral surface | − |

User preference documented mid-task: wrong answers stay red ("red blood it's okay") but the font color must be readable; an orange wrong-state proposal was overridden. Explicit text colors for numbers/symbols were measured, not assumed.

- Measured contrast (antislop-human contrast-check.py, accent on tint): blue 9.32:1, red 6.47:1, purple 5.92:1 — all PASS WCAG AA normal text (4.5:1). Outcome symbols enlarged 10px → 12px; flag marker and everything else unchanged.
- Global constraint revision: the original "reuse `--success-*`/`--warn-*`" line no longer applies to the navigator; those tokens remain untouched for answer-content styling. Symbols ✓ × ~ −, aria labels, flags, independent active ring, 1px borders, and mobile/desktop behavior are retained.
- Tests updated: unit assertions now check computed blue/red/purple classes, legend-swatch palette consistency, and active-state preservation for both wrong and correct tiles (the stale "not brand-tint" assertion was removed because correct is legitimately blue). The E2E spec additionally asserts computed border colors on tiles and legend swatches (rgb(24, 59, 122) / rgb(166, 27, 41) / rgb(107, 70, 161)).
- Verification evidence: focused unit tests 8/8 pass; focused desktop+mobile Playwright scenario passes (includes the scoped axe gate); `npm run typecheck` clean; `npm run build` succeeds. E2E ran against the Docker test DB on 5433 with its synthetic fixture only.
- GPT-6.1 Sol review found no production issues. Removed the screenshot-inequality check after review because different pixels do not establish perceptually usable distinction; retained computed palette, symbol, label, and contrast checks, and added explicit computed font-color assertions.
- Limitations: distinct symbols and accessible labels supplement colors. No user testing across color vision deficiencies or claim of universal colorblind accessibility. No commits, push, or deployment performed.
