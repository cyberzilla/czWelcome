# czWelcome — New Tab Core & Game Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the privacy-first Manifest V3 browser extension scaffold, a calm Bonjourr-inspired New Tab startpage (dynamic backgrounds, clock/greeting, search bar, quick links, weather, focus widgets, settings drawer), and the unobtrusive Educational Game Hub shell with a lazy-loaded game registry.

**Architecture:** Vite + React 19 + TypeScript single-page MV3 override (`index.html`) backed by a unified `StorageAdapter` (`chrome.storage.local` with synchronous `localStorage` first-paint mirror and `vite dev` fallback) plus IndexedDB for custom local wallpaper blobs. The Game Hub registers games via `GAME_REGISTRY` using dynamic `import()` (`React.lazy`) so game assets never impact New Tab startup latency.

**Tech Stack:** Vite 6, React 19, TypeScript 5.8+, Vitest 3, `@testing-library/react`, `jsdom`, Chromium Manifest V3 (`manifest_version: 3`), Open-Meteo API.

**Spec:** [2026-12-17-czwelcome-design.md](../specs/2026-12-17-czwelcome-design.md)

## Global Constraints

- **Manifest V3 CSP:** `script-src 'self'`; zero inline `<script>`, zero `eval()`, zero remote code/fonts; all defaults bundled locally in `dist/`.
- **Permissions:** Only `["storage"]` in `public/manifest.json` (no `<all_urls>`, no `"favicon"`, no `"geolocation"`).
- **Zero Tracking:** Zero analytics, zero accounts; DuckDuckGo favicon proxy (`faviconProxy: false`) is strictly off by default.
- **Bilingual UI:** Supports `'id'` (default if `navigator.language` starts with `'id'`) and `'en'`, switchable live.
- **Zero-Flash Painting:** Theme mode, background preset ID, blur, and dim mirror synchronously into `localStorage` key `czw_paint_v1` before React hydration.
- **Non-Intrusive Shortcut:** Game Hub entry appears only as a subtle frosted-glass pill (`Edu Games`, keyboard shortcut `G` when no input is focused) without banners or popups on New Tab.

## Review Focus

1. **Corrupted storage or malformed JSON backup import** — `StorageAdapter.get` and `parseBackupJson` must validate types/versions and safely fall back to defaults instead of crashing New Tab render (covered in Task 2 & Task 8).
2. **Unsafe or scheme-less Quick Link URLs** — `normalizeLinkUrl` must prepend `https://` for bare domains (`github.com`) and reject `javascript:`/`data:`/`vbscript:` URIs (covered in Task 5).
3. **Malformed custom search template** — `buildSearchUrl` must handle templates missing `%s` or invalid characters without throwing, appending `encodeURIComponent(query)` safely (covered in Task 4).
4. **Offline or failing Open-Meteo fetch** — `fetchWeatherWithCache` must serve stale cached data with `isStale: true` or return a graceful offline error without unhandled promise rejections (covered in Task 6).
5. **Dual runtime (`chrome.storage` missing in `vite dev`) & MV3-safe custom CSS** — `StorageAdapter` falls back cleanly when `globalThis.chrome?.storage?.local` is undefined, and custom CSS injection applies via `document.adoptedStyleSheets` (`CSSStyleSheet.replaceSync`) with safe error catching on invalid CSS (covered in Task 2 & Task 8).

---

### Task 1: Project Scaffold, Vite MV3 Build & Vitest Setup

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `public/manifest.json`
- Create: `public/prepaint.js`
- Create: `public/icons/icon-16.png` (or generated minimal SVG/PNG icons referenced in manifest; use crisp PNGs generated via a short one-time Node script in setup or valid bundled SVG/PNG assets—Chromium MV3 requires PNG icons `16`, `48`, `128`)
- Create: `index.html`
- Create: `src/styles/tokens.css`
- Create: `src/main.tsx`
- Create: `src/App.tsx`
- Test: `tests/app.smoke.test.tsx`

**Interfaces:**
- Produces:
  - `App(): JSX.Element` exported from `src/App.tsx`
  - NPM scripts: `dev`, `build`, `test`, `typecheck`

- [ ] **Step 1: Initialize git repository and install dependencies**

Run:
```bash
git init
npm init -y
npm install react react-dom
npm install -D typescript @types/react @types/react-dom @types/chrome vite @vitejs/plugin-react vitest @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom
```
Expected: `node_modules/` created and `package.json` lists `react`, `react-dom`, `vite`, `vitest`, and testing-library devDependencies.

- [ ] **Step 2: Write `package.json` scripts, `tsconfig.json`, `vite.config.ts`, `public/manifest.json`, and generate valid PNG extension icons**

Configure `package.json` scripts:
```json
{
  "dev": "vite",
  "build": "tsc --noEmit && vite build",
  "test": "vitest run",
  "typecheck": "tsc --noEmit"
}
```
Configure `tsconfig.json` with `"strict": true`, `"jsx": "react-jsx"`, `"target": "ES2022"`, `"moduleResolution": "bundler"`, `"types": ["vitest/globals", "chrome"]` (wait: install `@types/chrome` in `npm install -D @types/chrome`!).
Configure `vite.config.ts` with `@vitejs/plugin-react`, `base: './'`, `test: { environment: 'jsdom', setupFiles: './tests/setup.ts', globals: true }`, and `build.outDir: 'dist'`.
Create `public/manifest.json`:
```json
{
  "manifest_version": 3,
  "name": "czWelcome — Calm New Tab & Kids Edu Games",
  "version": "0.1.0",
  "description": "Minimalist Bonjourr-inspired New Tab startpage with an offline-ready Educational Game Hub for kids.",
  "permissions": ["storage"],
  "chrome_url_overrides": {
    "newtab": "index.html"
  },
  "icons": {
    "16": "icons/icon-16.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  }
}
```
Create valid minimal PNG icons at `public/icons/icon-{16,48,128}.png` (e.g., via a small Node Canvas/zlib PNG generator script run once during scaffold so valid PNG bytes exist on disk).
Create `index.html` with synchronous pre-paint inline-free CSS class bootstrap (remember MV3 `script-src 'self'`: load a tiny external module or classic `<script src="/prepaint.js"></script>` in `public/prepaint.js` that reads `localStorage.getItem('czw_paint_v1')` synchronously before CSS/body paints! **Never inline JS in `index.html`**).
Create `src/styles/tokens.css` defining frosted-glass tokens (`--cz-glass-bg`, `--cz-glass-border`, `--cz-text-primary`, `--cz-text-muted`, `--cz-blur`, `--cz-radius-lg`).

- [ ] **Step 3: Write the failing smoke test**

Create `tests/setup.ts` importing `@testing-library/jest-dom/vitest`.
Create `tests/app.smoke.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react';
import { App } from '../src/App';

describe('App smoke', () => {
  it('renders the main newtab landmark', () => {
    render(<App />);
    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run tests/app.smoke.test.tsx`
Expected: FAIL because `src/App.tsx` does not exist yet.

- [ ] **Step 5: Implement minimal `src/App.tsx` and `src/main.tsx`**

Create `src/App.tsx` exporting `App()` rendering `<main className="cz-newtab">czWelcome</main>` and `src/main.tsx` mounting `<App />` into `#root`.

- [ ] **Step 6: Run tests and production MV3 build to verify**

Run: `npm run test && npm run build`
Expected: `tests/app.smoke.test.tsx` PASS; `dist/manifest.json` and `dist/index.html` emitted without inline `<script>` tags.

- [ ] **Step 7: Commit**

```bash
git add .
git commit -m "chore: scaffold MV3 extension with Vite, React, TypeScript, and Vitest"
```

---

### Task 2: Unified Storage Adapter, Types, Localization (`id`/`en`) & IndexedDB Media Store

**Files:**
- Create: `src/core/types.ts`
- Create: `src/core/storage.ts`
- Create: `src/core/mediaDb.ts`
- Create: `src/core/i18n.ts`
- Test: `tests/core/storage.test.ts`

**Interfaces:**
- Produces:
  - `Locale = 'id' | 'en'`
  - `AppSettings` (fields: `version: 1`, `locale: Locale`, `themeMode: 'auto' | 'light' | 'dark'`, `background: { kind: 'preset' | 'url' | 'local'; presetId: string; customUrl: string; blurPx: number; dimPercent: number }`, `clock: { style: 'digital' | 'analog'; hour24: boolean; showSeconds: boolean; userName: string }`, `search: { enabled: boolean; engineId: string; customUrlTemplate: string; openInNewTab: boolean }`, `quickLinks: { columns: number; faviconProxy: boolean }`, `weather: { enabled: boolean; unit: 'C' | 'F'; city: string; lat: number | null; lon: number | null }`, `widgets: { notesEnabled: boolean; pomodoroEnabled: boolean; quotesEnabled: boolean }`, `hub: { shortcutVisible: boolean; shortcutPosition: 'bottom-left' | 'bottom-right' }`, `customCss: string`)
  - `DEFAULT_SETTINGS: AppSettings`
  - `createStorageAdapter(chromeStorage?: ChromeStorageArea): StorageAdapter` (defaults to `globalThis.chrome?.storage?.local` when omitted, falling back to `localStorage`) with `get<T>(key: string, fallback: T, validate?: (v: unknown) => v is T): Promise<T>`, `set<T>(key: string, value: T): Promise<void>`, `remove(key: string): Promise<void>`
  - `syncPaintSnapshot(settings: AppSettings): void` (writes `czw_paint_v1` to `localStorage`)
  - `saveWallpaperBlob(blob: Blob): Promise<void>`, `loadWallpaperBlob(): Promise<Blob | null>`, `clearWallpaperBlob(): Promise<void>` in `src/core/mediaDb.ts`
  - `t(locale: Locale, key: TranslationKey, vars?: Record<string, string | number>): string` and `detectDefaultLocale(): Locale` in `src/core/i18n.ts`

- [ ] **Step 1: Write the failing unit tests for StorageAdapter, validation fallback, paint snapshot, and i18n**

In `tests/core/storage.test.ts`:
- Assert `createStorageAdapter(undefined)` reads/writes via `localStorage` cleanly.
- Assert `adapter.get('czw_settings_v1', DEFAULT_SETTINGS, isValidSettings)` returns `DEFAULT_SETTINGS` when `localStorage` contains corrupted JSON (`"{bad"`) or wrong schema version (`{ version: 99 }`).
- Assert `createStorageAdapter(mockChromeArea)` prefers `chrome.storage.local` async `get`/`set` when provided.
- Assert `syncPaintSnapshot(DEFAULT_SETTINGS)` writes JSON `{ themeMode, presetId, blurPx, dimPercent }` under `czw_paint_v1`.
- Assert `detectDefaultLocale()` returns `'id'` when `navigator.language` is `'id-ID'` and `'en'` for `'en-US'`, and `t('id', 'greeting.morning')` / `t('en', 'greeting.morning')` return distinct non-empty strings.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/core/storage.test.ts`
Expected: FAIL because `src/core/storage.ts` and `src/core/i18n.ts` do not exist.

- [ ] **Step 3: Implement `src/core/types.ts`, `src/core/storage.ts`, `src/core/mediaDb.ts`, and `src/core/i18n.ts`**

- Implement `StorageAdapter` in `src/core/storage.ts` with `isValidSettings` type guard and `syncPaintSnapshot`, plus update `public/prepaint.js` to apply CSS variables (`--cz-prepaint-bg`, `--cz-prepaint-blur`, `--cz-prepaint-dim`, `data-theme`) from `czw_paint_v1` synchronously.
- Implement `src/core/mediaDb.ts` wrapping IndexedDB `czwelcome-media` object store `wallpapers` under key `'active'` with graceful fallback returning `null` if IndexedDB is unavailable in test/restricted environments.
- Implement `src/core/i18n.ts` with bilingual `'id'` & `'en'` dictionary covering New Tab widgets, Settings sections, and Game Hub chrome.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/core/storage.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/core public/prepaint.js tests/core
git commit -m "feat(core): add unified storage adapter, settings schema, media DB, and i18n"
```

---

### Task 3: Dynamic Background Engine & Theme Layer

**Files:**
- Create: `src/newtab/backgrounds/presets.ts`
- Create: `src/newtab/backgrounds/BackgroundLayer.tsx`
- Create: `src/newtab/backgrounds/BackgroundLayer.css`
- Test: `tests/newtab/backgrounds.test.tsx`

**Interfaces:**
- Consumes: `AppSettings['background']`, `AppSettings['themeMode']`, `loadWallpaperBlob()` from `src/core/mediaDb.ts`
- Produces:
  - `BACKGROUND_PRESETS: BackgroundPreset[]` (6 offline-first atmospheric themes: `dawn-mist`, `ocean-calm`, `alpine-dusk`, `starry-night`, `forest-canopy`, `warm-paper`, each with `id`, `name`, `defaultTextTone: 'light' | 'dark'`, `cssGradient`, `svgOverlayDataUri` or layered SVG shapes)
  - `resolveEffectiveTheme(themeMode: AppSettings['themeMode'], hour: number): 'light' | 'dark'`
  - `BackgroundLayer({ background, effectiveTheme }: { background: AppSettings['background']; effectiveTheme: 'light' | 'dark' }): JSX.Element`

- [ ] **Step 1: Write the failing tests for preset resolution, theme auto-mode, blur/dim styles, and local/URL error fallback**

In `tests/newtab/backgrounds.test.tsx`:
- Assert `BACKGROUND_PRESETS` has 6 unique presets and `resolveEffectiveTheme('auto', 21)` returns `'dark'` while `resolveEffectiveTheme('auto', 10)` returns `'light'`.
- Assert rendering `<BackgroundLayer>` with `kind: 'preset'`, `blurPx: 8`, `dimPercent: 30` sets `--cz-bg-blur: 8px` and `--cz-bg-dim: 0.3`.
- Assert rendering with `kind: 'url'` and firing `error` on the `<img>` falls back cleanly to the selected preset gradient without crashing.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/newtab/backgrounds.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `presets.ts`, `BackgroundLayer.tsx`, and `BackgroundLayer.css`**

Render layered CSS gradients + subtle inline SVG data textures for presets (zero external requests), object-URL lifecycle (`URL.createObjectURL` + cleanup on unmount) for `kind: 'local'` blobs loaded from `loadWallpaperBlob()`, and an `<img>` with `onError` fallback for `kind: 'url'`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/newtab/backgrounds.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/newtab/backgrounds tests/newtab/backgrounds.test.tsx
git commit -m "feat(newtab): add offline-first dynamic backgrounds and theme resolution"
```

---

### Task 4: Clock, Time-Aware Greeting & Search Bar Widget

**Files:**
- Create: `src/newtab/searchEngines.ts`
- Create: `src/newtab/components/ClockGreeting.tsx`
- Create: `src/newtab/components/SearchBar.tsx`
- Test: `tests/newtab/clockSearch.test.tsx`

**Interfaces:**
- Consumes: `AppSettings['clock']`, `AppSettings['search']`, `Locale`, `t()`
- Produces:
  - `SEARCH_ENGINES: SearchEngineOption[]` (`google`, `duckduckgo`, `bing`, `ecosia`, `youtube`, `wikipedia`)
  - `buildSearchUrl(query: string, engineId: string, customTemplate: string): string`
  - `formatGreeting(hour: number, userName: string, locale: Locale): string`
  - `ClockGreeting({ clock, locale, now }: { clock: AppSettings['clock']; locale: Locale; now?: Date }): JSX.Element`
  - `SearchBar({ search, locale, onChangeEngine }: { search: AppSettings['search']; locale: Locale; onChangeEngine: (id: string) => void }): JSX.Element`

- [ ] **Step 1: Write the failing tests for clock formatting, greeting, keyboard focus shortcut, and search URL building**

In `tests/newtab/clockSearch.test.tsx`:
- Assert `formatGreeting(8, 'Alya', 'id')` outputs `"Selamat pagi, Alya"` and `formatGreeting(20, '', 'en')` outputs `"Good evening"`.
- Assert `buildSearchUrl('warna primer', 'google', '')` returns `'https://www.google.com/search?q=warna+primer'` or `%20` encoded query (`new URL(...)` valid).
- Assert `buildSearchUrl('fractions', 'custom', 'https://example.org/find?term=%s')` interpolates `%s` safely, AND `buildSearchUrl('fractions', 'custom', 'https://example.org/find')` (missing `%s`) appends `?q=fractions` without throwing; invalid template (`"not a url"`) falls back to Google.
- Assert pressing `/` outside an input focuses the search `<input>`, and rendering `clock.style === 'analog'` displays an SVG clock face (`role="img"`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/newtab/clockSearch.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `searchEngines.ts`, `ClockGreeting.tsx`, and `SearchBar.tsx`**

Include clean Bonjourr-style typography for digital time + smooth minimal analog SVG clock, engine dropdown pill inside the frosted search bar, `/` and `Cmd/Ctrl+K` focus shortcuts, and submit behavior supporting `openInNewTab`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/newtab/clockSearch.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/newtab/searchEngines.ts src/newtab/components/ClockGreeting.tsx src/newtab/components/SearchBar.tsx tests/newtab/clockSearch.test.tsx
git commit -m "feat(newtab): add digital/analog clock, time greeting, and search bar"
```

---

### Task 5: Quick Links Grid & CRUD Modal with Monogram/Favicon Fallback

**Files:**
- Create: `src/newtab/quickLinks.ts`
- Create: `src/newtab/components/QuickLinksGrid.tsx`
- Create: `src/newtab/components/QuickLinkModal.tsx`
- Test: `tests/newtab/quickLinks.test.tsx`

**Interfaces:**
- Consumes: `StorageAdapter`, `AppSettings['quickLinks']`, `Locale`
- Produces:
  - `QuickLink = { id: string; title: string; url: string; accentColor: string; createdAt: number }`
  - `DEFAULT_QUICK_LINKS: QuickLink[]`
  - `normalizeLinkUrl(raw: string): string | null` (prepends `https://` if missing protocol; returns `null` for empty or non-`http:`/`https:` schemes like `javascript:` or `data:`)
  - `resolveFaviconUrl(url: string, faviconProxy: boolean): string`
  - `getMonogram(title: string, url: string): string`
  - `QuickLinksGrid({ links, columns, faviconProxy, locale, onAdd, onEdit, onDelete, onReorder }: QuickLinksGridProps): JSX.Element`

- [ ] **Step 1: Write the failing tests for URL sanitization, monogram fallback, favicon proxy gating, and CRUD UI**

In `tests/newtab/quickLinks.test.tsx`:
- Assert `normalizeLinkUrl('github.com') === 'https://github.com/'` (or `'https://github.com'`) and `normalizeLinkUrl('javascript:alert(1)') === null` and `normalizeLinkUrl('data:text/html,x') === null`.
- Assert `resolveFaviconUrl('https://khanacademy.org/math', false)` points directly to `'https://khanacademy.org/favicon.ico'` (never DuckDuckGo), whereas `resolveFaviconUrl(..., true)` uses DuckDuckGo's `icons.duckduckgo.com/ip3/...` proxy.
- Assert firing `onError` on a tile's favicon `<img>` reveals the deterministic SVG/monogram badge without throwing.
- Assert clicking "+ Add" opens `QuickLinkModal`, submitting a valid site calls `onAdd` with normalized URL, and submitting `javascript:alert(1)` displays a validation error without calling `onAdd`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/newtab/quickLinks.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `quickLinks.ts`, `QuickLinksGrid.tsx`, and `QuickLinkModal.tsx`**

Use squircle frosted tiles (`--cz-grid-cols`), deterministic HSL accent color from hostname hash, accessible Move Left / Move Right / Edit / Delete hover actions (plus keyboard focus visibility), and clean modal form validation.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/newtab/quickLinks.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/newtab/quickLinks.ts src/newtab/components/QuickLinksGrid.tsx src/newtab/components/QuickLinkModal.tsx tests/newtab/quickLinks.test.tsx
git commit -m "feat(newtab): add quick links grid with URL sanitization and monogram fallback"
```

---

### Task 6: Open-Meteo Weather Service, Cache & Weather Widget

**Files:**
- Create: `src/newtab/weather/weatherService.ts`
- Create: `src/newtab/weather/WeatherWidget.tsx`
- Test: `tests/newtab/weather.test.ts`

**Interfaces:**
- Consumes: `StorageAdapter`, `AppSettings['weather']`, `Locale`
- Produces:
  - `WeatherCache = { cityName: string; lat: number; lon: number; tempC: number; weatherCode: number; isDay: boolean; fetchedAt: number }`
  - `GeoCityResult = { name: string; country: string; lat: number; lon: number }`
  - `searchCities(query: string, fetchImpl?: typeof fetch): Promise<GeoCityResult[]>`
  - `fetchWeatherWithCache(coords: { city: string; lat: number; lon: number }, storage: StorageAdapter, options?: { now?: number; ttlMs?: number; fetchImpl?: typeof fetch }): Promise<{ data: WeatherCache | null; isStale: boolean }>`
  - `formatTemp(tempC: number, unit: 'C' | 'F'): string`
  - `WeatherWidget({ weather, locale, storage, onSelectCity }: WeatherWidgetProps): JSX.Element`

- [ ] **Step 1: Write the failing tests for weather caching, TTL expiry, stale offline fallback, and geocoding**

In `tests/newtab/weather.test.ts`:
- Assert when fresh cache (`fetchedAt` within 30 min = `1_800_000ms`) matches `lat`/`lon`, `fetchImpl` is NOT called and `{ data, isStale: false }` is returned.
- Assert when cache is expired (`> 30 min`) and `fetchImpl` rejects (offline), `fetchWeatherWithCache` returns the expired cache with `{ data, isStale: true }` instead of throwing.
- Assert when no cache exists and `fetchImpl` returns HTTP 500, `{ data: null, isStale: false }` is returned cleanly.
- Assert `formatTemp(20, 'C') === '20°C'` and `formatTemp(20, 'F') === '68°F'`.
- Assert `searchCities('Jakarta', mockFetch)` parses Open-Meteo geocoding JSON into `GeoCityResult[]`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/newtab/weather.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `weatherService.ts` and `WeatherWidget.tsx`**

Use Open-Meteo endpoints (`https://api.open-meteo.com/v1/forecast?...&current=temperature_2m,weather_code,is_day` and `https://geocoding-api.open-meteo.com/v1/search`), WMO code-to-SVG-icon/label mapping (EN/ID), and a subtle city picker prompt when no city is configured yet.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/newtab/weather.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/newtab/weather tests/newtab/weather.test.ts
git commit -m "feat(newtab): add Open-Meteo weather widget with 30m cache and offline fallback"
```

---

### Task 7: Optional Focus Widgets (Notes Checklist, Pomodoro Timer, Curated Quotes)

**Files:**
- Create: `src/newtab/widgets/quotes.ts`
- Create: `src/newtab/widgets/NotesWidget.tsx`
- Create: `src/newtab/widgets/PomodoroWidget.tsx`
- Create: `src/newtab/widgets/QuoteFooter.tsx`
- Test: `tests/newtab/focusWidgets.test.tsx`

**Interfaces:**
- Consumes: `StorageAdapter`, `AppSettings['widgets']`, `Locale`
- Produces:
  - `getDailyQuote(date: Date, locale: Locale): { text: string; author: string }`
  - `NotesWidget({ storage, locale }: { storage: StorageAdapter; locale: Locale }): JSX.Element`
  - `PomodoroWidget({ locale }: { locale: Locale }): JSX.Element`
  - `QuoteFooter({ locale }: { locale: Locale }): JSX.Element`

- [ ] **Step 1: Write the failing tests for daily quote determinism, notes checklist persistence, and pomodoro controls**

In `tests/newtab/focusWidgets.test.tsx`:
- Assert `getDailyQuote(new Date('2026-12-17'), 'id')` returns the same deterministic kid/family-friendly quote across calls for that date, and changes on another day.
- Assert typing a task into `NotesWidget`, adding it, toggling done, and deleting updates `StorageAdapter` key `czw_notes_v1`.
- Assert `PomodoroWidget` renders `25:00`, starts/pauses cleanly on button click, switches between Focus (`25:00`) and Break (`05:00`), and resets to `25:00`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/newtab/focusWidgets.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `quotes.ts`, `NotesWidget.tsx`, `PomodoroWidget.tsx`, and `QuoteFooter.tsx`**

Bundle ~30 curated bilingual (`id` / `en`) calm & encouraging quotes locally in `quotes.ts`. Keep `NotesWidget` and `PomodoroWidget` compact inside frosted glass cards that only mount when enabled in `settings.widgets`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/newtab/focusWidgets.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/newtab/widgets tests/newtab/focusWidgets.test.tsx
git commit -m "feat(newtab): add optional notes checklist, pomodoro timer, and daily quotes"
```

---

### Task 8: Settings Drawer, JSON Backup Import/Export & Safe Custom CSS

**Files:**
- Create: `src/newtab/settings/backup.ts`
- Create: `src/newtab/settings/customCss.ts`
- Create: `src/newtab/settings/SettingsDrawer.tsx`
- Test: `tests/newtab/settings.test.tsx`

**Interfaces:**
- Consumes: `AppSettings`, `QuickLink[]`, `BACKGROUND_PRESETS`, `SEARCH_ENGINES`, `saveWallpaperBlob`, `clearWallpaperBlob`, `searchCities`
- Produces:
  - `exportBackupJson(settings: AppSettings, links: QuickLink[]): string`
  - `parseBackupJson(raw: string): { ok: true; settings: AppSettings; links: QuickLink[] } | { ok: false; error: string }`
  - `applyCustomCss(cssText: string, doc?: Document): void` (uses `CSSStyleSheet.replaceSync` + `doc.adoptedStyleSheets`, safely catches `DOMException` on invalid CSS or environments lacking `adoptedStyleSheets`)
  - `SettingsDrawer({ open, settings, links, onUpdateSettings, onImportBackup, onClose }: SettingsDrawerProps): JSX.Element`

- [ ] **Step 1: Write the failing tests for backup export/import validation, custom CSS safety, and Settings toggles**

In `tests/newtab/settings.test.tsx`:
- Assert `parseBackupJson(exportBackupJson(DEFAULT_SETTINGS, DEFAULT_QUICK_LINKS))` returns `{ ok: true, ... }` with matching settings and sanitized links.
- Assert `parseBackupJson('{"bad":true}')` and `parseBackupJson('not json')` return `{ ok: false, error: ... }` without throwing.
- Assert `parseBackupJson` strips any Quick Link inside backup with `javascript:` URL.
- Assert `applyCustomCss('body { color: red; }')` executes without throwing even in `jsdom` where `adoptedStyleSheets` may need fallback/guard.
- Assert toggling language (`id` <-> `en`) and changing blur slider inside `SettingsDrawer` invokes `onUpdateSettings` with updated values.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/newtab/settings.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `backup.ts`, `customCss.ts`, and `SettingsDrawer.tsx`**

Organize SettingsDrawer with clean segmented tabs (`Appearance`, `Clock & Search`, `Weather & Widgets`, `Games & Backup`) in a slide-over glass panel from the right edge (`Esc` or backdrop click closes). Include local wallpaper file input (`<input type="file" accept="image/*">`) saving via `saveWallpaperBlob`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/newtab/settings.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/newtab/settings tests/newtab/settings.test.tsx
git commit -m "feat(newtab): add slide-over settings drawer, JSON backup IO, and safe custom CSS"
```

---

### Task 9: Modular Game Registry, Shortcut Pill & Game Hub Overlay + Full New Tab Assembly

**Files:**
- Create: `src/games/types.ts`
- Create: `src/games/registry.ts`
- Create: `src/hub/GameShortcutPill.tsx`
- Create: `src/hub/GameHubOverlay.tsx`
- Modify: `src/App.tsx`
- Test: `tests/hub/gameHub.test.tsx`

**Interfaces:**
- Consumes: All `src/newtab/*` widgets, `SettingsDrawer`, `StorageAdapter`, `Locale`
- Produces:
  - `GameProps = { locale: Locale; onExit: () => void }`
  - `EducationalGameManifest = { id: string; title: Record<Locale, string>; subtitle: Record<Locale, string>; ageRange: string; category: 'art' | 'math' | 'logic' | 'language' | 'science'; accentColor: string; loadComponent: () => Promise<{ default: React.ComponentType<GameProps> }> }`
  - `GAME_REGISTRY: EducationalGameManifest[]` (initially registers `{ id: 'colormixing', ... }` pointing via `lazy` dynamic import to `../games/colormixing/ColormixingGame`; until Sub-Plan 2 creates `ColormixingGame.tsx`, create a minimal typed placeholder `src/games/colormixing/ColormixingGame.tsx` displaying `"Colormixing Studio Loading Ready"` so Sub-Plan 1 builds and tests cleanly!)
  - `GameShortcutPill({ visible, position, locale, onOpenHub }: GameShortcutPillProps): JSX.Element | null`
  - `GameHubOverlay({ open, locale, onClose, onSelectGame }: GameHubOverlayProps): JSX.Element | null`

- [ ] **Step 1: Write the failing tests for Shortcut Pill, keyboard shortcut `G` / `Esc`, and Game Hub navigation**

In `tests/hub/gameHub.test.tsx`:
- Assert default New Tab (`<App />`) renders Clock, Search bar, Quick Links, and the unobtrusive `GameShortcutPill` (`"Edu Games"`).
- Assert pressing `g` while focused on search `<input>` does NOT open Game Hub, whereas pressing `g` when `document.body` is active opens `GameHubOverlay`.
- Assert clicking the Colormixing game card inside `GameHubOverlay` lazy-loads the game view inside `<Suspense>` and clicking "Back" or pressing `Escape` returns cleanly to New Tab.
- Assert hiding the shortcut pill via `settings.hub.shortcutVisible = false` removes `GameShortcutPill` from the New Tab DOM.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/hub/gameHub.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `src/games/types.ts`, `src/games/registry.ts`, placeholder `src/games/colormixing/ColormixingGame.tsx`, `src/hub/GameShortcutPill.tsx`, `src/hub/GameHubOverlay.tsx`, and assemble `src/App.tsx`**

Wire full New Tab state in `src/App.tsx`: load `AppSettings` and `QuickLink[]` via `StorageAdapter`, mirror theme paint snapshot on change, apply custom CSS, render Bonjourr layout (top Weather + Settings button, centered Clock/Greeting + SearchBar + QuickLinks, optional bottom Focus Widgets, corner `GameShortcutPill`), and conditionally mount `GameHubOverlay` / lazy-loaded active game view when opened.

- [ ] **Step 4: Run entire Sub-Plan 1 test suite and MV3 production build**

Run: `npm run test && npm run build`
Expected: All test suites PASS; `dist/` contains clean MV3 bundle with separate lazy JS chunk for `ColormixingGame`.

- [ ] **Step 5: Commit**

```bash
git add src/games src/hub src/App.tsx tests/hub
git commit -m "feat(hub): add modular game registry, unobtrusive shortcut pill, and full New Tab assembly"
```
