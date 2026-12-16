# czWelcome — Design Specification

> **Status:** Drafted after user approval of direction ("default Bonjourr-style New Tab + shortcut to modular educational games for under-15, first game: native Colormixing").
> **Target Audience:** Daily browser users (New Tab) & children under 15 years old (Educational Game Hub).
> **Language:** Bilingual UI support (**Indonesian** & **English**), switchable in Settings and Game Hub.

---

## 1. Intent & Why

Build **czWelcome**, a privacy-first, lightweight **Manifest V3 (MV3) browser extension** that replaces the browser's New Tab page with a calm, minimalist **Bonjourr-inspired** startpage while offering a non-intrusive shortcut into a modular **Educational Games Hub** for kids under 15.

The first game in the hub is a native, offline-capable recreation and educational expansion of **Colormixing** (`colormixing.aoidevlab.workers.dev`), built so kids can physically stir paint on a mixing slab, learn real subtractive color theory, build a persistent swatch book, and solve target color challenges—without leaving the safety of the local extension or triggering distracting web ads/links.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Instant, Calm Default New Tab:** Sub-100ms interactive startup on every New Tab open, replicating Bonjourr's minimalist iOS-inspired glassmorphism, dynamic backgrounds, clock/greetings, search bar, quick links, weather, and optional focus widgets.
2. **Modular Multi-Game Architecture:** Clean game registry with dynamic code-splitting (`React.lazy`) so the New Tab stays fast regardless of how many educational games are added later.
3. **Authentic Native Colormixing Game:** Real subtractive pigment mixing (blue + yellow = green, not RGB gray), interactive pointer-driven palette knife stirring simulation, closest color naming + HEX copy, persistent Swatch Book, and kid-friendly educational Challenge Mode for ages 6–14.
4. **Zero Tracking & Offline-First Core:** Zero analytics, zero accounts, zero forced network dependencies. Everything except live weather and optional online background URLs works 100% offline.

### Non-Goals
- **No cloud account sync / backend server** in v1 (user data exports/imports via JSON file).
- **No external iframe embedding** of `colormixing.aoidevlab.workers.dev` (violates offline-first safety, MV3 CSP isolation, and prevents custom educational features).
- **No complex parental surveillance dashboards** or user-uploaded multiplayer sharing in v1.

### Anti-Goals (Failure Conditions)
- Game banners, noisy animations, or bright badges hijacking the calm Bonjourr New Tab layout.
- Naive RGB linear color averaging (`#0000FF + #FFFF00 -> #808080` gray) that teaches children inaccurate color mixing.
- MV3 Content Security Policy violations (inline scripts, remote JS, `eval`, or `chrome.storage.local` quota crashes from large custom images).

---

## 3. Architectural Constraints

1. **Manifest V3 (`manifest_version: 3`):**
   - Strictly `script-src 'self'`; all code, color dictionaries, curated quotes, fonts/styles, and starter backgrounds are bundled locally in `dist/`.
   - Uses `chrome_url_overrides: { "newtab": "index.html" }`.
   - Permissions limited to `["storage"]` only (Open-Meteo weather/geocoding APIs support CORS `*` without broad `<all_urls>` host permissions).
2. **Zero-Flash Painting & Dual Environment Support:**
   - All storage passes through a unified `StorageAdapter` (`chrome.storage.local` in extension runtime, transparent `localStorage` fallback in `vite dev` / test environments).
   - Theme variables (background theme ID, dark/light mode, blur/dim levels) mirror synchronously to `localStorage` on write so the first paint of `index.html` never flashes white.
   - Custom uploaded background photos use **IndexedDB** (`czwelcome-media` DB) rather than `chrome.storage.local` to avoid the 10 MB `chrome.storage.local` quota limit.
3. **Browser Compatibility:** Chromium MV3 (Chrome, Edge, Brave, Arc) primary, standard WebExtension API patterns compatible with Firefox MV3.

---

## 4. Approaches Considered

### Approach A: Vite + React + TypeScript + CSS Modules/Tokens + HTML5 Canvas (Recommended)
- **What it is:** Single-repo TypeScript codebase built with `vite` (`@crxjs/vite-plugin` or clean multi-entry Vite MV3 build with `public/manifest.json`), React 19, CSS custom properties + frosted glass styles, pure TypeScript modules for color physics/storage/weather, and HTML5 Canvas 2D for the interactive paint slab.
- **Pros:** Strong type safety across game registry & storage schemas, easy `vitest` unit testing for color math and storage adapters, native `React.lazy` code splitting so New Tab never loads Canvas game code until opened, lightweight output bundle without heavy CSS/game framework overhead.
- **Cons:** Custom CSS requires disciplined token naming (mitigated via a shared `tokens.css` file).

### Approach B: Vanilla TypeScript + Web Components
- **Pros:** Smallest bundle size.
- **Cons:** Complex state synchronization across settings drawer, quick links CRUD, swatch book filtering, and interactive challenge UI becomes verbose and error-prone without declarative rendering.

### Approach C: Full Game Engine (Phaser / PixiJS) for Colormixing
- **Pros:** Built-in sprite/shader tooling.
- **Cons:** Adds 300KB–1MB+ of runtime weight and WebGL context overhead for a 2D paint-mixing slab that HTML5 Canvas 2D handles natively in ~200 lines at 60fps.

**Decision:** **Approach A** (Vite + React + TypeScript + pure TS engines + HTML5 Canvas 2D). It keeps the New Tab fast, separates pure testable math/state from UI, and scales cleanly as more educational games are added.

---

## 5. System Architecture & Subsystem Breakdown

The project splits cleanly into **two independent, vertically deliverable subsystems**:

### Subsystem 1: Bonjourr New Tab Core & Modular Game Hub Shell
1. **Default New Tab Canvas (`src/newtab/`):**
   - **Dynamic Background Layer:** 6 bundled offline-first atmospheric themes (*Dawn Mist*, *Ocean Calm*, *Alpine Dusk*, *Starry Night*, *Forest Canopy*, *Warm Paper*) rendered via crisp SVG/CSS gradients + subtle noise texture, plus custom local photo upload (IndexedDB) or custom image URL, with configurable blur (`0–24px`), brightness/dim overlay (`0–80%`), and auto light/dark mode.
   - **Clock & Greeting Widget:** Digital (12h/24h, optional seconds) or minimalist Analog dial; time-of-day greeting with customizable name.
   - **Search Bar:** Central pill input, keyboard shortcut (`/` or `Cmd/Ctrl+K`), engine selector (Google, DuckDuckGo, Bing, Ecosia, YouTube, Wikipedia, or custom URL `%s`), option to open in same tab or new tab.
   - **Quick Links Grid:** Responsive squircle tiles with deterministic SVG monogram icons as the zero-network default. Supports direct `https://<origin>/favicon.ico` loading with graceful `onError` fallback to monogram, plus an **opt-in Settings toggle (`faviconProxy: false` default)** for DuckDuckGo's icon proxy if users explicitly choose enhanced site logos over strict zero-leak privacy. Includes add/edit/delete/reorder modal and configurable grid columns (`4–8`).
   - **Weather Widget:** Open-Meteo current temp (°C/°F) & WMO condition badge, manual city search via Open-Meteo Geocoding API (no mandatory browser geolocation prompt), 30-minute local cache + offline stale indicator.
   - **Focus Widgets (Optional toggles in Settings):** Quick Notes / To-Do checklist card, minimalist Pomodoro timer (`25/5` or custom), calm daily quote footer (bundled EN/ID quotes).
   - **Settings Drawer:** Slide-over frosted glass drawer (`Tab` sections: Appearance, Clock & Search, Quick Links, Weather, Widgets, Games & Language, Backup Export/Import JSON + Custom CSS via `adoptedStyleSheets`).
2. **Game Hub Entry & Registry (`src/hub/` & `src/games/registry.ts`):**
   - **Shortcut Pill:** Unobtrusive frosted-glass capsule in bottom-left (configurable position or hidden in Settings, keyboard shortcut `G` when idle) displaying a subtle palette/game icon and `"Edu Games"`.
   - **Game Hub Overlay:** Clean full-viewport glass workspace listing registered games from `GAME_REGISTRY`, displaying child-friendly badges (age range, category, saved progress summary) and a prominent **Back to New Tab (`Esc`)** button.
   - **Strict Game Contract (`GameProps`):**
     ```ts
     export interface GameProps {
       locale: 'id' | 'en';
       onExit: () => void;
     }
     ```

### Subsystem 2: Native Colormixing Educational Game (`src/games/colormixing/`)
1. **Subtractive Pigment Mixing Engine (`pigmentEngine.ts`):**
   - Uses a **Kubelka-Munk two-flux spectral approximation** over 10-channel or calibrated RGB-reflectance pigment curves (`K` absorption & `S` scattering) so physical paint mixes behave realistically (Blue + Yellow = vivid Green; Red + Yellow = Orange; Blue + Red = Violet; White tints; Black shades; complements neutralize toward earthy browns/grays).
   - Starter 8-tube Artist Palette: *Crimson Red*, *Cadmium Yellow*, *Cobalt Blue*, *Cerulean Cyan*, *Magenta Rose*, *Titanium White*, *Mars Black*, *Burnt Sienna*.
   - **Perceptual Color Matching (`colorSpace.ts`):** Converts sRGB ↔ Linear RGB ↔ **OKLab**, computes perceptual distance ($\Delta E_{\text{OKLab}}$) to find the closest named color from a bundled ~180-color kid-friendly + artistic dictionary (`colorDictionary.ts`) and calculate accuracy scores (`0–100%`).
2. **Interactive Mixing Slab (`MixingSlabCanvas.tsx`):**
   - HTML5 Canvas 2D + unified Pointer Events (`pointerdown`, `pointermove`, `pointerup` supporting mouse, touch, and stylus).
   - **Iterative Paint Slab Model (up to 12 total dabs per batch):** Children tap paint tubes to squeeze blobs onto a ceramic/linen mixing slab, showing active tube ratios (`2× Yellow + 1× Blue`). Kids can also add extra dabs onto an *already-mixed puddle* to adjust color incrementally (which preserves the mixed base, renders new unmixed pigment drops on top, and partially lowers `mixProgress` so they can stir the new drop in), or hit **"Wipe Slab"** to start clean.
   - Clicking **"Mix!"** (or dragging directly across the blobs) engages the **virtual palette knife**: pointer movement paints smooth swirled color ribbons on the canvas while advancing `mixProgress` (`0% -> 100%`) proportional to cumulative stroke distance over the active area. Includes a one-click **"Quick Mix"** accessibility button for keyboard/motor accessibility!
   - Optional Web Audio API synthesized soft brush/pop sound effects (with prominent Mute toggle, zero external `.mp3` bloat).
3. **Educational Features for Under-15s (`ColormixingGame.tsx`):**
   - **Mode 1: Free Studio & Swatch Book:** Experiment freely, inspect the resulting color card (Name, copyable HEX, RGB/HSL, Temperature Warm/Cool, Mixing Recipe breakdown, and a kid-friendly "Why this happened" micro-lesson), and save discoveries to **My Swatch Book** (sort by newest/hue, filter by favorites or custom palette tags, click any saved swatch to view or reload its pigment recipe).
   - **Mode 2: Color Match Challenge:** Pick a tier (**Explorer 6–8 yrs** primary/simple 2-pigment mixes; **Artist 9–11 yrs** tints/shades & 3-pigment tertiary mixes; **Alchemist 12–14 yrs** muted/earthy multi-ratio mixes; every challenge authored with a verified solvable `<= 6`-dab target recipe). During mixing, the numeric `%` accuracy stays **hidden** so kids train visual color judgment. Once `mixProgress === 100%`, clicking **"Check My Mix!"** grades the puddle via OKLab perceptual accuracy (`>= 88%` = 1★, `>= 93%` = 2★, `>= 97%` = 3★):
     - **Miss (`< 88%`):** Increments round attempts, resets `streakByTier[tier]` to `0`, displays a deterministic directional hint from OKLab deltas (e.g., *"A bit too dark — add White"* or *"Needs warmer red/yellow"*), and leaves the puddle open for iterative refinement or wiping.
     - **Pass (`>= 88%`):** Records best stars (`Math.max`), increments `streakByTier[tier]` (once per round), and offers **"Next Challenge →"** or **"Refine for 3★"** (when `< 3★`) so kids can add dabs to chase perfection without losing their pass.
   - **Inspiration Prompts:** Quick preset chips (*Sunset*, *Ocean Reef*, *Forest*, *Merah Putih*) in Free Studio to spark curiosity.

---

## 6. Data Persistence Schema

All local state uses versioned keys in `StorageAdapter`:
- `czw_settings_v1`: Theme, background source (`preset` | `custom-url` | `local-blob`), blur, dim, clock config, search engine, weather city/unit, widget toggles, game shortcut visibility, locale (`id` | `en`), custom CSS string.
- `czw_quick_links_v1`: Array of `{ id, title, url, accentColor?, createdAt }`.
- `czw_notes_v1`: Array of `{ id, text, done }` + freeform scratchpad text.
- `czw_weather_cache_v1`: `{ cityName, lat, lon, tempC, weatherCode, isDay, fetchedAt }`.
- `czw_colormixing_v1`: `{ swatches: SwatchEntry[], palettes: string[], challengeStats: { stars, solvedIds, streakByTier }, muted: boolean }`.
- IndexedDB `czwelcome-media`: Binary `Blob` for user-uploaded local wallpaper.

---

## 7. Decisions Made by Builder (Open to Adjustment)

- **Localization:** Defaults to Indonesian (`id`) if browser `navigator.language` starts with `id`, otherwise English (`en`), with instant 1-click toggle in Settings and Game Hub.
- **No `chrome.identity` / No OAuth / No External Analytics:** Zero user tracking.
- **Default Quick Links:** Pre-seeded on first install with 4 clean starter tiles (e.g., Google, YouTube Kids / YouTube, Wikipedia, GitHub/Khan Academy — editable or removable anytime).
- **Audio Feedback:** Synthesized solely via Web Audio API oscillators/filtered noise (no audio files, zero CSP/fetch issues, muted gracefully if `AudioContext` is blocked or user toggles mute).
- **Quick Link Favicons:** Default `faviconMode: 'direct'` tries `https://<origin>/favicon.ico` and falls back silently to local deterministic SVG monogram squircles; third-party DuckDuckGo icon proxy (`faviconProxy: false`) is strictly opt-in so user browsing links are never leaked by default.
- **Colormixing Iterative Adjustment & Blind Grading:** Up to 12 dabs can be iteratively added onto an already-mixed puddle; in Challenge Mode, accuracy `%` stays hidden until `mixProgress === 100%` and the player clicks **"Check My Mix!"** so kids rely on visual judgment, earn real hints on misses, and can refine 1★/2★ wins toward 3★.

---

## 8. Verification Strategy

1. **Automated Unit & Component Tests (`vitest` + `@testing-library/react` + `jsdom`):**
   - Pigment mixing physics (`blue + yellow -> green` hue range, `tint/shade` lightness monotonicity, commutative ratio order independence).
   - OKLab perceptual distance & color dictionary nearest-name matching.
   - Storage adapter migrations, fallback behavior, and JSON export/import validation.
   - Weather cache TTL freshness & offline stale fallback.
   - Search URL interpolation & Quick Links CRUD state transitions.
2. **Production Extension Build & MV3 Check:**
   - `npm run build` outputs clean `dist/` with valid `manifest.json`, zero inline `<script>` tags, and separate lazy chunk(s) for `colormixing`.
3. **Browser Verification:**
   - Verify rendered New Tab layout, Settings Drawer, Game Hub transition, and Canvas paint mixing interaction in Chrome/Edge via unpacked extension loading (`chrome://extensions`) and Vite dev server.
