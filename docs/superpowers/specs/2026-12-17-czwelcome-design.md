# czWelcome v2 - Design Specification

> **Status:** Updated after user design review ("Expressive motion & depth, full Bonjourr-level customizability including Unsplash/URL backgrounds, URL quotes, custom tab title/favicon, plus genuine WebGL2 dragging paint-advection physics in Colormixing").
> **Design Read:** Customizable browser startpage and tactile WebGL paint studio for daily users and kids under 15, in an expressive kinetic glass-and-impasto style, dial `ENERGY 3 / RHYTHM 2 / MOTION 3`.
> **Bilingual UI:** Indonesian (`id`) and English (`en`), zero em dashes (`R-02`).

---

## 1. Visual & Motion Identity (Expressive Mode)

- **Selective Glassmorphism (`R-10`):** `backdrop-filter: blur(...)` is applied deliberately to at most 2 floating surfaces at a time (the central Search Bar over live backgrounds, and active Settings/Hub modal overlays). Quick Links tiles, focus cards, and Colormixing studio panels use crisp elevated matte surfaces for clear hierarchy.
- **Controlled Palette (`R-29`):** Dynamic base surfaces (`dark` slate / `light` warm ivory) paired with 1 user-customizable **Accent Color** (default `#f59e0b` warm amber on dark, `#0f766e` deep teal on light).
- **Choreographed Motion (`MOTION 3`):**
  - Staggered spring entrance animation (`clock -> greeting -> search -> quicklinks -> footer`).
  - **Ambient Background Motion:** Smooth Ken Burns zoom-pan + subtle mouse-tracking parallax on photos and slow atmospheric drift on preset themes, paired with an accessible **Pause/Play Motion** control and `@media (prefers-reduced-motion: reduce)` compliance (`R-39`).
  - **Search Focus Spotlight:** Focusing the search bar lifts it slightly while gently dimming peripheral widgets.
  - **Slide-Over Settings Drawer:** Animated `transform: translateX(...)` slide with live translucent preview so adjustments animate on the startpage in real time.

---

## 2. Subsystem 1: Fully Customizable Bonjourr-Grade New Tab

1. **Browser Tab Appearance (`tab`):**
   - Custom **Tab Title** (`document.title`, mirrored to `czw_paint_v1` for zero-flash prepaint).
   - Custom **Tab Favicon**: `default`, `emoji` (rendered via SVG data URI `<link rel="icon">`), or `url`.
2. **Dynamic Backgrounds (`background`):**
   - **Unsplash Integration:** Curated verified `images.unsplash.com` photography packs (`nature`, `minimal`, `mountains`, `ocean`, `night`, `architecture`) with photographer credits & links, rotation interval (`tab`, `hour`, `day`, `pause`), manual **Next Photo** button, plus optional **Unsplash Access Key & Query/Collection** for live `api.unsplash.com/photos/random` fetching.
   - **Custom URL(s):** Single image URL or newline-separated rotating list of `http:`/`https:` URLs.
   - **Local Photo Upload:** Saved in IndexedDB (`czwelcome-media`) with `localRevision` live refresh.
   - **Animated Presets:** 6 atmospheric themes with subtle animated gradient drift.
   - Controls: Blur (`0-24px`), Dim (`0-80%`), Motion toggle, Parallax slider, Show Photo Credit toggle.
3. **Quotes Engine (`quotes`):**
   - Sources: `curated` (bilingual built-in), `custom` (user newline list `"Text | Author"`), or **`url` (Remote URL loader)**.
   - Remote URL loader parses JSON arrays/objects (`quote`/`text`/`content` + `author`), CSV, or plain text lines, caches locally (`czw_quotes_cache_v1`), provides explicit **Loading / Success / Error / Empty** states (`R-27`), and lets users click or right-click the quote footer to skip to the next quote immediately.
4. **Typography, Clock, Greeting & Full Visibility Toggles:**
   - **Font Family:** `sans`, `editorial` (serif display + sans body), `rounded` (playful rounded), `mono` (tabular digits), or `custom` (user font family).
   - **Clock & Date & Greeting:** Individual visibility toggles (`clockEnabled`, `showDate`, `showGreeting`), custom greeting override, date format (`full`, `short`, `numeric`), digital/analog style, 12h/24h, seconds, timezone selector, clock size slider, and text shadow slider.
   - **Quick Links:** Show/hide toggle, columns (`4-8`), tile shape (`squircle`, `circle`, `rounded`, `square`), tile size (`sm`, `md`, `lg`), show/hide labels toggle, open-in-new-tab toggle, direct `/favicon.ico` default + opt-in DuckDuckGo proxy.
   - **Layout & Chrome:** Max width (`560-1120px`), vertical align (`top`, `center`, `bottom`), spacing gap, glass opacity & blur, hide settings gear toggle (open anytime via `S` key or blank-area right-click), Custom CSS (`adoptedStyleSheets` + syntax status), Backup Export/Import JSON, and Reset Defaults.

---

## 3. Subsystem 2: WebGL2 Real-Time Paint Mixing Studio (`src/games/colormixing/`)

Modeled faithfully on tactile palette-knife mixing (`colormixing.aoidevlab.workers.dev`):
1. **WebGL2 Ping-Pong FBO Advection & Impasto Shader (`paintWebglEngine.ts`):**
   - Dual `RGBA` framebuffers store linear pigment color (`RGB`) and physical paint thickness/height (`A`).
   - **Splat Pass:** Squeezing a tube drops a sculpted 3D paint mound onto the ceramic slab at organic offsets without pre-blending the whole canvas.
   - **Palette-Knife Smear & Advection Pass:** Dragging the cursor/finger (or pressing Arrow/Space keys for accessible keyboard knife strokes) runs a GLSL fragment shader along the stroke segment `(x0, y0) -> (x1, y1)` that advects, folds, stretches, and blends adjacent paint texels **subtractively via Kubelka-Munk `K/S` reflectance** in real time! Only pixels traversed by the knife mix into marbled ribbons; untouched areas retain pure pigment blobs.
   - **3D Impasto Display Pass:** Computes normal-map gradients from paint thickness `A` to render glossy wet-paint specular highlights, ridge shadows, and subtle ceramic slab texture.
   - **Pure-TS Spatial Grid Fallback (`paintGridFallback.ts`):** Implements the exact same `PaintSimulation` contract on a `64x48` buffer when WebGL2 is unavailable (such as `jsdom` tests or software fallback).
2. **Real Pixel-Readback Completion & AOI Controls:**
   - **No instant "Quick Mix" jump button.** Instead, downsampled texture readback measures active paint coverage, true average OKLab color, and **spatial uniformity (`0-100%`)** across the canvas.
   - Once physical dragging blends the active paint uniformly (`>= 92%` uniformity after real stroke travel), Free Studio reveals the closest color name, copyable HEX, RGB/HSL, color theory lesson, and Swatch Book save.
   - **Toss Half:** Physically removes half the paint mass across the slab to rescue over-darkened mixes.
   - **Use Swatch as Paint:** Any saved swatch in `SwatchBookPanel` can be tapped to squeeze that custom mixed color onto the slab as a new paint blob.
   - **Color Match Challenge (Ages 6-14):** Blind target matching across `Explorer (6-8)`, `Artist (9-11)`, and `Alchemist (12-14)` tiers using OKLab accuracy (`1★/2★/3★`), directional hints, and iterative refinement.
