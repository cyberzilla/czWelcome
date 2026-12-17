<div align="center">

<img src="public/icons/icon-128.png" width="84" height="84" alt="czWelcome icon" />

# czWelcome

**Minimalist, customizable New Tab startpage (Bonjourr-inspired) paired with an offline-ready Educational Game Hub for kids under 15.**

[![Latest Release](https://img.shields.io/github/v/release/cyberzilla/czWelcome?style=flat-square&color=f59e0b)](https://github.com/cyberzilla/czWelcome/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/cyberzilla/czWelcome/ci.yml?style=flat-square&label=CI)](https://github.com/cyberzilla/czWelcome/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0f766e.svg?style=flat-square)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-3b82f6?style=flat-square)](public/manifest.json)
[![Trilingual](https://img.shields.io/badge/i18n-EN%20%7C%20ID%20%7C%20AR%20RTL-10b981?style=flat-square)](src/core/i18n.ts)

</div>

---

## Overview

**czWelcome** is a calm, responsive Chromium Manifest V3 browser extension (`chrome_url_overrides.newtab`) designed for everyday focus while offering a distraction-free, parent-friendly **Educational Game Hub** (`Edu Games`) for children aged 6-14.

It combines a translucent, animated HUD startpage with deep real-time customization, trilingual support (**English**, **Bahasa Indonesia**, and **Arabic with full RTL layout + bundled Droid Arabic Kufi fonts**), localized **Quranic Tafsir quotes**, smart **Unsplash** wallpaper discovery, and a tactile **WebGL2 Kubelka-Munk Colormixing Lab**.

---

## Key Features

### 1. Customizable New Tab Startpage
- **Clock, Date & Greeting (`src/newtab/components/ClockGreeting.tsx`)**
  - **Classic Transparent Analog Clock** with slim bezel ring, 60 dial ticks, compact numerals `1-12`, tapered hour/minute hands, and an underdamped spring-physics red second hand (`requestAnimationFrame`).
  - **Digital Clock** with tabular numerals, `12h`/`24h` format, optional seconds, and optional custom IANA timezone (e.g. `Asia/Jakarta`, `Asia/Riyadh`).
  - **Date & Greeting**: 3 localized date formats (`Full`, `Short`, `Numeric`), time-aware greetings (`id`, `en`, `ar`), personalized greeting name, and optional custom greeting text.
- **Wallpapers & Motion (`src/newtab/backgrounds/`)**
  - **Unsplash Photos**: `150` curated landscape wallpapers (`curatedCatalog.ts`) across `All Topics (Mixed)`, `Nature`, `Minimal`, `Mountains`, `Ocean`, `Night Sky`, and `Architecture`, plus automatic keyless web discovery & keyword search, optional Unsplash Access Key, `240`-URL anti-repeat deck, and configurable rotation (`Every new tab`, `Hourly`, `Daily`, `Paused`).
  - **Smooth Image Reveal**: Pre-decoded `img.decode()` loading with a `720ms` fade-in reveal and crossfade underlay, plus a spinning refresh button while fetching the next wallpaper.
  - **Integrated Photo Save**: Download/save the active background photo directly from the integrated button inside the bottom-right photographer credit pill.
  - **Animated Gradients**: `6` built-in gradients (`Dawn Mist`, `Ocean Calm`, `Alpine Dusk`, `Starry Night`, `Forest Canopy`, `Warm Paper`) with dark/light foreground contrast adaptation.
  - **Custom URLs & Local Upload**: Multi-line URL list rotation or local image upload stored offline in IndexedDB (`czwelcome-media`).
  - **Effects**: Adjustable backdrop blur (`0-24px`), dim overlay (`0-80%`), Ken Burns ambient motion + pause toggle, and mouse parallax strength (`0-40`).
- **Search Bar & Quick Links (`src/newtab/components/`)**
  - Multi-engine search bar (`Google`, `DuckDuckGo`, `Bing`, `Ecosia`, `YouTube`, `Wikipedia`, or custom `%s` search URL template) with focus spotlight mode and `/` or `Ctrl/Cmd+K` shortcuts.
  - Customizable Quick Links grid (`4-8` columns; `Squircle`, `Circle`, `Rounded`, `Square` tile shapes; `Small`, `Medium`, `Large` sizes; reorder/edit/delete controls; monogram fallback; optional opt-in DuckDuckGo favicon proxy).
- **Quranic Quotes, Weather & Focus Widgets (`src/newtab/widgets/`, `src/newtab/weather/`)**
  - **Quotes Footer**: Supports `Curated Built-in`, `Custom List` (`Quote | Author`), or `Load from URL` (`JSON / CSV / Text`). Default endpoint syncs automatically per language to [cyberzilla/QuranicQuotes](https://github.com/cyberzilla/QuranicQuotes) (`en-quotes.json`, `id-quotes.json`, `ar-quotes.json`) with per-URL offline caching and instant switching when language changes.
  - **Weather Widget**: Live weather pill powered by Open-Meteo geocoding search (`°C` / `°F`) with offline cache indicator.
  - **Focus Widgets**: Optional `Notes & To-Do` checklist and `Pomodoro` Focus Timer (`25:00` Focus / `05:00` Break).
- **Look, Typography, Glass & Layout (`src/newtab/settings/SettingsDrawer.tsx`)**
  - Floating translucent glass Settings drawer organized into 6 clean tabs (`General & Look`, `Background & Unsplash`, `Clock & Greeting`, `Search & Links`, `Quotes & Widgets`, `Games & System`) with floating transparent pill scrollbar and grouped sections.
  - **Theme & Typography**: `Auto` / `Light` / `Dark` mode, accent color picker, Expressive UI Animations toggle, 5 font presets (`Modern Sans`, `Editorial Serif`, `Playful Rounded`, `Tabular Mono`, `Custom Font`), text shadow slider (`0-80%`), and bundled offline **Droid Arabic Kufi** (`Regular` & `Bold` WOFF).
  - **Glass & Layout Live Controls**: Live `Glass Surface Opacity` (`0-90%`), `Glass Blur` (`0-32px`), `Content Width` (`520-1120px`), `Vertical Alignment` (`Top` / `Center` / `Bottom`), and `Section Spacing` (`8-44px`).
  - **Browser Tab & System**: Custom Browser Tab Title & Favicon (`Default`, `Emoji`, `Image URL`), `Hide Settings Gear` toggle, live sanitized Custom CSS editor (`adoptedStyleSheets`), JSON Backup Export/Import, Reset to Defaults, synchronized version badge (`vX.Y.Z`), and GitHub repository links.

### 2. Trilingual & RTL Support
- Native localization for **English (`en`)**, **Bahasa Indonesia (`id`)**, and **Arabic (`ar`)** in `src/core/i18n.ts`.
- Arabic (`ar`) automatically switches the document to `dir="rtl"`, activates the bundled **Droid Arabic Kufi** font (`src/styles/DroidKufi-*.woff`), and mirrors the UI so the Settings trigger and floating drawer align cleanly on the left side.

### 3. Educational Game Hub (`Edu Games`, Ages 6-14)
Opened via the bottom-left/right `Edu Games` pill or pressing `G`:
- **Colormixing Lab (`Lab Campur Warna` / `مختبر مزج الألوان`)** (`src/games/colormixing/`)
  - **Tactile Drag-to-Stir Paint Slab**: WebGL2 Multiple Render Target (MRT) fluid simulation (`paintWebglEngine.ts`) mixing 7 spectral reflectance bands (`440nm-645nm`) with automatic 2D grid CPU fallback (`paintGridFallback.ts`).
  - **Physical Pigment Chemistry**: Kubelka-Munk pigment mixing (`pigmentEngine.ts`) across 8 authentic artist pigments (`Crimson Red`, `Cadmium Yellow`, `Cobalt Blue`, `Cerulean Cyan`, `Magenta Rose`, `Titanium White`, `Mars Black`, `Burnt Sienna`) and perceptual OKLab Delta-E matching (`colorSpace.ts`).
  - **Discovery & Challenge Modes**: Named swatch book library, real-time color harmony insights, synthesized Web Audio feedback (`soundFx.ts`, with mute toggle), and **18 graded challenges** across 3 age tiers:
    - **Explorer** (Ages 6-8)
    - **Artist** (Ages 9-11)
    - **Alchemist** (Ages 12-14)

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `/` or `Ctrl+K` / `Cmd+K` | Focus the search bar |
| `S` | Toggle the Settings drawer (also works via right-click on empty canvas) |
| `G` | Open the Educational Game Hub |
| `Esc` | Close active modal/drawer or exit active game back to the Game Hub |

---

## Installation (Chrome / Edge / Brave / Chromium)

### Option 1: Install Pre-Built Release (Recommended)
1. Download the latest `czWelcome-vX.Y.Z-extension.zip` from [GitHub Releases](https://github.com/cyberzilla/czWelcome/releases).
2. Extract the archive to a permanent local folder (for example `C:\Extensions\czWelcome`).
3. Open `chrome://extensions` (or `edge://extensions`) in your browser.
4. Enable **Developer mode**.
5. Click **Load unpacked** and select the extracted folder.
6. Open a new browser tab to start using czWelcome.

### Option 2: Build From Source
```bash
git clone https://github.com/cyberzilla/czWelcome.git
cd czWelcome
npm install
npm run build
```
Then load the generated `dist/` folder via **Load unpacked** in `chrome://extensions` or `edge://extensions`.

### Option 3: Enable Google Drive Sync (Optional)
`dist/secret/secret.json` is intentionally gitignored so OAuth credentials are never committed to Git. All local features work without it, and users on a fork or release ZIP can also import their OAuth config directly from **Settings -> Games & System -> Google Drive Sync** without editing `dist/`.

1. Open [Google Cloud Console](https://console.cloud.google.com/), create or select a project, and enable **Google Drive API**.
2. Configure **Google Auth Platform / OAuth Consent Screen** with scopes `https://www.googleapis.com/auth/drive.appdata`, `userinfo.email`, and `userinfo.profile` (if still in **Testing**, add your Gmail account under **Test users**).
3. Load the extension once, open **Settings -> Games & System -> Google Drive Sync**, and copy the shown **Authorized Redirect URI** (`https://<YOUR_EXTENSION_ID>.chromiumapp.org/`).
4. In Google Cloud Console, create an **OAuth Client ID** (`Web application`) with that Redirect URI, then either:
   - **Local / Dev build:** Save the downloaded JSON at `dist/secret/secret.json` (`npm run build` preserves `dist/secret/` automatically), **or**
   - **Release ZIP / Fork without modifying `dist/`:** Click **Import secret.json** (or paste JSON) directly in **Settings -> Games & System -> Google Drive Sync**.
5. Click **Connect** in the Notes drawer footer or Settings.

#### Store Publishing Options (Chrome Web Store / Edge Add-ons / Brave)
- **Chrome Web Store (`manifest.oauth2`):** Upload an initial draft `.zip` (without `"key"` in `manifest.json`) to obtain your permanent **Item ID**, create a `Chrome Extension` OAuth Client ID (no `client_secret`), and add `"oauth2": { "client_id": "...", "scopes": ["https://www.googleapis.com/auth/drive.appdata", "https://www.googleapis.com/auth/userinfo.email", "https://www.googleapis.com/auth/userinfo.profile"] }` to `public/manifest.json`. `background.js` automatically uses `chrome.identity.getAuthToken()` cleanly in Chrome and falls back to `launchWebAuthFlow()` when configured.
- **Cross-Browser Store (`Chrome` + `Edge` + `Brave` without exposing `client_secret`):** Keep **1 Web application Client ID**, add both your Chrome Web Store (`https://<CWS_ID>.chromiumapp.org/`) and Edge Add-ons (`https://<EDGE_ID>.chromiumapp.org/`) Redirect URIs in Google Cloud Console, deploy a small HTTPS token broker (which injects `client_secret` server-side for `POST` requests carrying `grant_type`, `code`, `redirect_uri`, `code_verifier`, `client_id`, or `refresh_token`), and configure only `{ "client_id": "...", "token_proxy_url": "https://your-worker.example/token" }`.

---

## Development & Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite development server for fast UI iteration |
| `npm run typecheck` | Run strict TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run the full Vitest + React Testing Library suite (`vitest run`) |
| `npm run build` | Verify version sync, typecheck, and bundle production extension into `dist/` |
| `npm run version:check` | Verify `package.json`, `package-lock.json`, and `public/manifest.json` share the same version |
| `node scripts/sync-version.mjs <X.Y.Z>` | Synchronize an explicit semantic version across manifest, package files, and build constants |

---

## Versioning & Automated Releases

Version synchronization and GitHub Releases are automated cleanly via `.github/workflows/`:

1. **Single Version Source**: `package.json`, `package-lock.json`, and `public/manifest.json` are kept in lockstep by `scripts/sync-version.mjs`. At build time, `vite.config.ts` injects `__APP_VERSION__` (`src/core/appInfo.ts`) directly into the app UI so Settings always matches the published GitHub Release tag.
2. **CI (`ci.yml`)**: Every push to `main` or `feat/**` and every pull request runs `version:check`, `typecheck`, `npm test`, and `npm run build`.
3. **Auto-Release (`release.yml`)**: Pushing a new commit to `main` automatically bumps the patch version (unless already bumped or tagged, or unless `[skip release]` is included in the commit message), syncs all manifests, verifies typecheck/tests/build, commits & pushes tag `vX.Y.Z`, and publishes `czWelcome-vX.Y.Z-extension.zip` to [GitHub Releases](https://github.com/cyberzilla/czWelcome/releases). Manual version bumps can also be dispatched from the **Actions -> Release** tab.

---

## Project Structure

```text
czWelcome/
├── .github/workflows/       # CI and automated SemVer Release workflows
├── docs/superpowers/        # Design specifications and implementation plans
├── public/
│   ├── icons/               # Extension icons (16, 32, 48, 128 px)
│   ├── manifest.json        # Chromium Manifest V3 definition
│   └── prepaint.js          # Zero-flash initial theme, locale, RTL, and tab prepaint script
├── scripts/
│   └── sync-version.mjs     # Version sync, SemVer next-patch resolver, and check CLI
├── src/
│   ├── components/          # Minimalist stroke SVG icon set
│   ├── core/                # App metadata, i18n dictionary, IndexedDB helper, storage & v2 schema
│   ├── games/               # Game registry & WebGL2/Kubelka-Munk Colormixing Lab
│   ├── hub/                 # Edu Games floating pill & game catalog overlay
│   ├── newtab/              # Backgrounds, Clock/Greeting, Search, Quick Links, Weather, Widgets, Settings
│   └── styles/              # Design tokens and bundled Droid Arabic Kufi WOFF fonts
└── tests/                   # Unit & UI regression tests (Vitest + Testing Library)
```

---

## Privacy & Security

- **Local-First Storage**: All preferences, quick links, notes, and uploaded wallpapers stay locally on your device (`chrome.storage.local` / `localStorage` + IndexedDB `czwelcome-media`). Google Drive Sync (`appDataFolder`) is strictly opt-in and only active when configured with your OAuth credentials.
- **Safe URL & CSS Handling**: External URLs are validated strictly for `http://` or `https://` before navigation, icon fetching, or remote quote loading; Custom CSS is safely applied via `adoptedStyleSheets` validation.
- **No Telemetry & Zero Forced Proxies**: No analytics or tracking scripts are included. The DuckDuckGo Quick Links favicon proxy is disabled by default and strictly opt-in.

---

## Recommended GitHub Repository Metadata

To keep the GitHub repository **About** sidebar aligned:
- **Description**: `Minimalist customizable New Tab startpage (Bonjourr-inspired) with trilingual EN/ID/AR support, Quranic Tafsir quotes, and kids educational games.`
- **Topics / Tags**: `new-tab`, `chrome-extension`, `browser-extension`, `startpage`, `educational-games`, `webgl`, `react`, `typescript`, `quranic-quotes`, `arabic-rtl`

---

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 [cyberzilla](https://github.com/cyberzilla).
