# czWelcome v2 - Expressive Motion, Full Customization & WebGL2 Paint Lab Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade czWelcome from static v1 into an expressive, animated, fully customizable Bonjourr-style startpage (Unsplash + URL backgrounds, URL-loaded quotes, custom tab title/favicon, font/layout/visibility controls, motion choreography) and rebuild Colormixing Lab around a genuine WebGL2 GLSL ping-pong paint-advection & 3D impasto shader where mixing requires real dragging.

**Architecture:** `AppSettings` upgrades cleanly via `migrateSettings` (v1 -> v2) with synchronous `prepaint.js` support for theme, title, and SVG emoji/URL favicon. Quotes and Unsplash backgrounds run through pure TypeScript fetch/cache/parser modules with explicit empty/loading/error states. Colormixing Lab uses a unified `PaintSimulation` abstraction backed by WebGL2 GLSL ping-pong framebuffers in Chromium/Edge and an identical spatial `PaintGridSim` fallback for `jsdom`/non-WebGL environments.

**Tech Stack:** React 19, TypeScript 5.8+, WebGL2 (GLSL ES 3.00), CSS Keyframes/Custom Properties, Vite 8, Vitest 5, `@testing-library/react`.

**Spec:** [2026-12-17-czwelcome-design.md](../specs/2026-12-17-czwelcome-design.md)

## Global Constraints

- **antislop `during` mode:** Zero em dashes (`—`) anywhere in UI strings/HTML/manifest (`R-02`), glassmorphism capped to `SearchBar` + active `SettingsDrawer`/`GameHubOverlay` (`R-10`), `>=44px` tap targets & fluid mobile reflow (`R-03`), `prefers-reduced-motion` + >5s background motion pause control (`R-39`), explicit empty/loading/error states (`R-27`), and WCAG AA contrast (`R-25`).
- **Manifest V3 CSP:** `script-src 'self'`; zero inline JS, zero external JS scripts; permissions remain `["storage"]` only.
- **No Fake Mixing Shortcuts:** Zero "Quick Mix" jump button. Mixing completes strictly from physical dragging (or keyboard directional knife strokes) measured by spatial pixel uniformity on the simulation surface.

---

### Task 1: Schema v2 Migration, Zero-Flash Tab Title/Favicon & Em-Dash Scrub (`R-02`)

**Files:**
- Modify: `index.html`, `public/manifest.json`, `public/prepaint.js`
- Modify: `src/core/types.ts`, `src/core/storage.ts`, `src/core/i18n.ts`
- Create: `src/newtab/tabAppearance.ts`
- Test: `tests/core/storage.test.ts`

**Interfaces:**
- Produces:
  - `AppSettings` (version `2`) with `tab`, `appearance`, `layout`, `quotes`, expanded `background`, `clock`, `search`, `quickLinks`
  - `migrateSettings(raw: unknown): AppSettings`
  - `applyTabAppearance(tab: AppSettings['tab'], doc?: Document): void`
  - `renderEmojiFaviconDataUri(emoji: string): string`

- [ ] **Step 1: Write failing tests** for v1->v2 settings migration, v2 nested validation, `applyTabAppearance` (`document.title` + `<link rel="icon">`), and zero em-dash regression check on `i18n`.
- [ ] **Step 2: Run `npx vitest run tests/core/storage.test.ts` to observe FAIL.**
- [ ] **Step 3: Implement `types.ts`, `storage.ts` (`migrateSettings` + `isValidSettings`), `tabAppearance.ts`, `prepaint.js`, `i18n.ts` (scrub `—`, add all v2 ID/EN strings), `index.html`, `manifest.json`.**
- [ ] **Step 4: Verify tests PASS & commit.**

---

### Task 2: Unsplash Curated & API Background Engine + Ambient Motion Layer

**Files:**
- Create: `src/newtab/backgrounds/unsplashService.ts`
- Modify: `src/newtab/backgrounds/presets.ts`, `src/newtab/backgrounds/BackgroundLayer.tsx`, `src/newtab/backgrounds/BackgroundLayer.css`
- Test: `tests/newtab/backgrounds.test.tsx`

**Interfaces:**
- Produces:
  - `UNSPLASH_CURATED_PHOTOS: UnsplashPhoto[]` across 6 categories (`nature`, `minimal`, `mountains`, `ocean`, `night`, `architecture`)
  - `resolveActivePhoto(background, storage, options): Promise<{ imageUrl: string | null; credit: PhotoCredit | null; error: string | null }>`
  - `parseCustomUrlList(raw: string): string[]`

- [ ] **Step 1: Write failing tests** for curated Unsplash selection, optional Access Key API fetch + offline/error fallback, newline URL list cycling, and `motionEnabled` / `paused` classes.
- [ ] **Step 2: Run `npx vitest run tests/newtab/backgrounds.test.tsx` to observe FAIL.**
- [ ] **Step 3: Implement `unsplashService.ts` and animated `BackgroundLayer.tsx` (crossfade transition, Ken Burns drift, mouse parallax CSS vars, pause control support, photo credit badge).**
- [ ] **Step 4: Verify tests PASS & commit.**

---

### Task 3: Remote URL & Custom Quotes Engine + Interactive Quote Footer

**Files:**
- Create: `src/newtab/widgets/quotesService.ts`
- Modify: `src/newtab/widgets/QuoteFooter.tsx`
- Test: `tests/newtab/focusWidgets.test.tsx`

**Interfaces:**
- Produces:
  - `parseQuotesPayload(rawText: string): QuoteItem[]` (JSON array of strings/objects, CSV, or plain lines `"Quote | Author"`)
  - `fetchQuotesFromUrl(url: string, storage, fetchImpl?): Promise<{ ok: true; quotes: QuoteItem[] } | { ok: false; error: string }>`
  - `selectQuoteForDisplay(quotesSettings, cachedQuotes, now): QuoteItem`

- [ ] **Step 1: Write failing tests** for JSON/CSV/plain-line parsing, safe HTTP URL enforcement, remote URL fetch + cache + error state, and clicking next-quote button on `QuoteFooter`.
- [ ] **Step 2: Run `npx vitest run tests/newtab/focusWidgets.test.tsx` to observe FAIL.**
- [ ] **Step 3: Implement `quotesService.ts` and interactive `QuoteFooter.tsx` (loading/error states, next-quote action + context-menu skip).**
- [ ] **Step 4: Verify tests PASS & commit.**

---

### Task 4: Expressive Motion, Typography, Focus Spotlight & Full Customization Settings Drawer

**Files:**
- Modify: `src/styles/tokens.css`, `src/App.css`, `src/App.tsx`
- Modify: `src/newtab/components/ClockGreeting.tsx`, `src/newtab/components/SearchBar.tsx`, `src/newtab/components/QuickLinksGrid.tsx`, `src/newtab/weather/WeatherWidget.tsx`, `src/newtab/settings/SettingsDrawer.tsx`, `src/newtab/settings/backup.ts`
- Test: `tests/newtab/settings.test.tsx`, `tests/hub/gameHub.test.tsx`

- [ ] **Step 1: Write failing tests** for font family/clock scale/tab title customization, Search focus spotlight class, hiding individual elements (`showDate`, `showGreeting`, `quickLinks.enabled`), live quote URL test UI, Unsplash category switching, and `S`/right-click settings access when gear is hidden.
- [ ] **Step 2: Run tests to observe FAIL.**
- [ ] **Step 3: Implement expressive staggered motion choreography, selective glassmorphism (`R-10`), `>=44px` tap targets (`R-03`), live slide-over `SettingsDrawer` with all 6 customization sections (`Appearance & Theme`, `Background & Unsplash`, `Clock, Font & Tab`, `Search & Links`, `Quotes & Widgets`, `Games & Backup`), and full v2 backup schema.**
- [ ] **Step 4: Verify tests PASS & commit.**

---

### Task 5: WebGL2 GLSL Ping-Pong Paint Advection Engine & 2D Spatial Grid Fallback

**Files:**
- Create: `src/games/colormixing/paintSimTypes.ts`
- Create: `src/games/colormixing/paintGridFallback.ts`
- Create: `src/games/colormixing/paintWebglEngine.ts`
- Test: `tests/games/colormixing/paintSimulation.test.ts`

**Interfaces:**
- Produces:
  - `PaintSimulation` interface: `splatDab`, `smearStroke`, `tossHalf`, `clear`, `render`, `sampleStats`, `dispose`, `backend: 'webgl2' | 'grid2d'`
  - `createPaintGridSimulation(width?, height?): PaintSimulation`
  - `createWebgl2PaintSimulation(canvas: HTMLCanvasElement): PaintSimulation | null`

- [ ] **Step 1: Write failing spatial physics tests** proving:
  - Dropping Cobalt Blue at `(0.3, 0.5)` and Yellow at `(0.7, 0.5)` leaves `uniformity < 70%` and distinct left/right pixel colors (NO instant jump to green).
  - Dragging `smearStroke` back and forth across `(0.3..0.7, 0.5)` generates real subtractive green pixels along the path and increases `uniformity` step-by-step until `>= 90%`.
  - `tossHalf()` cuts active paint coverage cleanly while preserving mix capability.
- [ ] **Step 2: Run `npx vitest run tests/games/colormixing/paintSimulation.test.ts` to observe FAIL.**
- [ ] **Step 3: Implement `paintSimTypes.ts`, `paintGridFallback.ts` (spatial advection + Kubelka-Munk smear + 2D impasto shading), and `paintWebglEngine.ts` (WebGL2 ping-pong FBO + GLSL Kubelka-Munk advection shader + 3D normal-mapped glossy impasto lighting + 32x24 readback FBO).**
- [ ] **Step 4: Verify tests PASS & commit.**

---

### Task 6: Rebuild Colormixing Slab, Palette Knife Overlay, Toss Half & Use-Swatch-as-Paint

**Files:**
- Modify: `src/games/colormixing/MixingSlabCanvas.tsx`, `src/games/colormixing/MixingSlabCanvas.css`
- Modify: `src/games/colormixing/SwatchBookPanel.tsx`, `src/games/colormixing/ColormixingGame.tsx`, `src/games/colormixing/ColormixingGame.css`
- Modify: `src/games/colormixing/colorTheory.ts`, `src/games/colormixing/ChallengePanel.tsx`
- Test: `tests/games/colormixing/mixingSlab.test.tsx`, `tests/games/colormixing/colormixingGame.test.tsx`

- [ ] **Step 1: Write failing tests** verifying:
  - No "Quick Mix" instant-complete button exists.
  - Dropping 2 dabs keeps color unrevealed (`uniformity < 90%`), while repeated dragging strokes (pointer or Arrow/Space keyboard strokes) raise uniformity smoothly until mix completes and reveals Green + HEX.
  - Clicking **Toss Half** works, and clicking **Use as Paint** on a saved swatch squeezes that swatch color onto the slab.
- [ ] **Step 2: Run tests to observe FAIL.**
- [ ] **Step 3: Implement interactive WebGL2/grid `MixingSlabCanvas` with dynamic tilting Palette Knife SVG cursor, live blend smoothness meter, Toss Half button, keyboard real-stroke stirring, Swatch-as-Paint action, and polished impasto studio UI.**
- [ ] **Step 4: Run `npm run typecheck && npm run test && npm run build`, verify in headless Edge + antislop Delivery Gate (`R-01..R-40`), and commit.**
