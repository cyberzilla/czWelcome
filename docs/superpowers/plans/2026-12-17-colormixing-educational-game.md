# czWelcome — Native Colormixing Educational Game Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the offline-capable, native **Colormixing Lab** educational game inside the czWelcome Game Hub for children under 15, featuring real subtractive Kubelka-Munk pigment physics, an interactive Canvas 2D palette-knife stirring slab, kid-friendly color theory lessons, a persistent Swatch Book, and a 3-tier blind Color Match Challenge mode.

**Architecture:** Pure deterministic TypeScript engines handle 7-band Kubelka-Munk pigment blending (`pigmentEngine.ts`), OKLab perceptual distance + closest-color naming (`colorSpace.ts`, `colorDictionary.ts`), educational theory/hint generation (`colorTheory.ts`), and challenge definitions (`challenges.ts`). React UI layers (`ColormixingGame.tsx`, `MixingSlabCanvas.tsx`, `SwatchBookPanel.tsx`, `ChallengePanel.tsx`) sit cleanly on top and persist progress through `StorageAdapter` (`czw_colormixing_v1`).

**Tech Stack:** TypeScript 5.8+, React 19, HTML5 Canvas 2D (Pointer Events), Web Audio API (synthesized muted-safe FX), Vitest + `@testing-library/react`.

**Spec:** [2026-12-17-czwelcome-design.md](../specs/2026-12-17-czwelcome-design.md)
**Prerequisite:** Sub-Plan 1 ([2026-12-17-new-tab-and-game-hub.md](./2026-12-17-new-tab-and-game-hub.md)) providing `StorageAdapter`, `Locale`, `GameProps`, and `GAME_REGISTRY`.

## Global Constraints

- **Offline & Zero Bloat:** 100% bundled locally (no external color API calls, no external audio `.mp3` assets, no tracking).
- **Subtractive Paint Realism:** Blue + Yellow MUST yield vivid Green (`hue 95°–165°`), never RGB gray (`#808080`).
- **Iterative Mixing Slab (`MAX_DABS = 12`):** Kids can add 1–12 pigment dabs, stir with the palette knife (`mixProgress` `0% -> 100%`), AND squeeze additional adjustment dabs onto an already-mixed puddle (preserving base color while partially lowering `mixProgress` for re-stirring).
- **Blind Challenge Grading:** Numeric accuracy `%` stays hidden while mixing; clicking **"Check My Mix!"** at `mixProgress === 100%` grades via OKLab accuracy (`>= 88%` = 1★, `>= 93%` = 2★, `>= 97%` = 3★), reveals directional hints on misses (`< 88%`), updates `streakByTier`, and allows refining 1★/2★ passes toward 3★.
- **Bilingual (`id` / `en`) & Kid-Safe (< 15 yrs):** Clear language, zero external links, accessible keyboard fallback (`Quick Mix`) alongside pointer stirring.

## Review Focus

1. **Empty slab (`0` dabs) & `MAX_DABS = 12` overflow** — `mixPigments([])` returns a safe empty result without `NaN` division-by-zero, and adding dabs beyond `12` is blocked cleanly (covered in Task 1 & Task 4).
2. **Commutative recipe invariance & Swatch Book duplicate handling** — `2× Yellow + 1× Blue` equals `1× Blue + 2× Yellow`, and saving duplicate HEX/recipes handles gracefully without duplicate ID collisions (covered in Task 1 & Task 5).
3. **Solvability of every Challenge across all 3 tiers** — Automated test verifies every authored challenge's `referenceRecipe` produces `100%` accuracy against `targetHex` using `sum <= 6` dabs (covered in Task 3).
4. **Pointer/touch/keyboard parity on Mixing Slab** — Canvas supports Pointer Events (`touch-action: none`) AND a **"Quick Mix"** button + keyboard focus support so motor-impaired or keyboard users always reach `mixProgress = 100%` (covered in Task 4).
5. **Web Audio API blocked or missing (`jsdom` / autoplay policy)** — `soundFx.ts` guards `AudioContext` existence and catches creation/resume exceptions without crashing gameplay (covered in Task 4).

---

### Task 1: Subtractive 7-Band Kubelka-Munk Pigment Engine

**Files:**
- Create: `src/games/colormixing/pigments.ts`
- Create: `src/games/colormixing/pigmentEngine.ts`
- Test: `tests/games/colormixing/pigmentEngine.test.ts`

**Interfaces:**
- Produces:
  - `PigmentId = 'crimson' | 'yellow' | 'cobalt' | 'cyan' | 'magenta' | 'white' | 'black' | 'sienna'`
  - `PigmentDef = { id: PigmentId; name: Record<Locale, string>; hex: string; spectral: [number, number, number, number, number, number, number]; scatterWeight: number; role: 'primary' | 'tint' | 'shade' | 'earth' }`
  - `PIGMENTS: Record<PigmentId, PigmentDef>`
  - `PigmentDab = { id: string; pigmentId: PigmentId; x: number; y: number }`
  - `PigmentParts = Partial<Record<PigmentId, number>>`
  - `MixResult = { hex: string; rgb: [number, number, number]; linearRgb: [number, number, number]; ratios: { pigmentId: PigmentId; parts: number; percent: number }[]; totalParts: number }`
  - `MAX_DABS = 12`
  - `mixPigments(parts: PigmentParts): MixResult | null`
  - `countDabsByPigment(dabs: PigmentDab[]): PigmentParts`

- [ ] **Step 1: Write the failing unit tests for subtractive pigment physics**

In `tests/games/colormixing/pigmentEngine.test.ts`:
- Assert `mixPigments({})` and `mixPigments({ yellow: 0 })` return `null` (no `NaN`).
- Assert `mixPigments({ cobalt: 1, yellow: 1 })` produces a vivid **Green** (`hsl.h` between `95` and `165` degrees, `hsl.s > 25%`) — proving it does NOT produce RGB gray!
- Assert `mixPigments({ crimson: 1, yellow: 1 })` produces **Orange** (`hsl.h` between `15` and `50` degrees).
- Assert `mixPigments({ cobalt: 1, crimson: 1 })` produces **Purple/Violet** (`hsl.h` between `250` and `325` degrees).
- Assert adding `white` increases lightness (`l(crimson + white) > l(crimson)`) and adding `black` decreases lightness (`l(yellow + black) < l(yellow)`).
- Assert scale & order invariance: `mixPigments({ cobalt: 1, yellow: 2 })?.hex === mixPigments({ yellow: 4, cobalt: 2 })?.hex`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/games/colormixing/pigmentEngine.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `pigments.ts` and `pigmentEngine.ts`**

Use 7 spectral reflectance bands (`[440nm, 470nm, 505nm, 540nm, 575nm, 605nm, 645nm]`) clamped to `[0.004, 0.996]`. Mix via Kubelka-Munk two-flux equations:
```ts
// K/S = (1 - R)^2 / (2R); R_mix = 1 + x - sqrt(x^2 + 2x)
// Weighted by parts * pigment.scatterWeight, mapped to linear sRGB via normalized 3x7 matrix, then IEC sRGB gamma.
```
Derive each `PIGMENTS[id].hex` directly via `mixPigments({ [id]: 1 })` so swatches match pure 1-pigment pours identically.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/games/colormixing/pigmentEngine.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/games/colormixing/pigments.ts src/games/colormixing/pigmentEngine.ts tests/games/colormixing/pigmentEngine.test.ts
git commit -m "feat(colormixing): implement 7-band Kubelka-Munk subtractive pigment engine"
```

---

### Task 2: OKLab Perceptual Color Space, Named Color Dictionary & Educational Color Theory

**Files:**
- Create: `src/games/colormixing/colorSpace.ts`
- Create: `src/games/colormixing/colorDictionary.ts`
- Create: `src/games/colormixing/colorTheory.ts`
- Test: `tests/games/colormixing/colorSpace.test.ts`

**Interfaces:**
- Consumes: `MixResult`, `PIGMENTS`, `Locale`
- Produces:
  - `OKLab = { L: number; a: number; b: number }`
  - `HSL = { h: number; s: number; l: number }`
  - `hexToRgb(hex: string): [number, number, number]`
  - `rgbToHex(rgb: [number, number, number]): string`
  - `rgbToHsl(rgb: [number, number, number]): HSL`
  - `rgbToOklab(rgb: [number, number, number]): OKLab`
  - `oklabDeltaE(a: OKLab, b: OKLab): number`
  - `calculateMatchAccuracy(mixedHex: string, targetHex: string): number` (`0..100` integer; `100` for identical hex, calibrated so `deltaE <= 0.025 -> >= 97`, `<= 0.055 -> >= 93`, `<= 0.095 -> >= 88`)
  - `NamedColor = { hex: string; name: Record<Locale, string>; lab?: OKLab }`
  - `COLOR_DICTIONARY: NamedColor[]` (~180 curated bilingual color names covering reds, oranges, yellows, greens, teals, blues, purples, pinks, pastels, earths, and neutrals)
  - `findClosestColorName(hex: string, locale: Locale): { name: string; hex: string; deltaE: number }`
  - `analyzeColorEducation(mix: MixResult, locale: Locale): { temperature: 'warm' | 'cool' | 'neutral'; roleLabel: string; lesson: string }`
  - `generateChallengeHint(mixedHex: string, targetHex: string, locale: Locale): string`

- [ ] **Step 1: Write the failing unit tests for OKLab conversion, perceptual accuracy, nearest color name, and educational hints**

In `tests/games/colormixing/colorSpace.test.ts`:
- Assert `calculateMatchAccuracy('#2E8B57', '#2E8B57') === 100`.
- Assert `calculateMatchAccuracy('#FF0000', '#00FF00') < 65` (opposite hues fail `< 88%`).
- Assert `findClosestColorName('#FFFFFF', 'en').name` returns `'Pure White'` (or `'Titanium White'`) and `findClosestColorName('#228B22', 'id').name` returns a green name cleanly.
- Assert `analyzeColorEducation(mixPigments({ cobalt: 1, yellow: 1 })!, 'en')` classifies temperature and mentions secondary/subtractive mixing cleanly.
- Assert `generateChallengeHint('#1A1A1A', '#F5D0C5', 'en')` mentions lightness/adding White (`'light' | 'white'`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/games/colormixing/colorSpace.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `colorSpace.ts`, `colorDictionary.ts`, and `colorTheory.ts`**

Use standard Björn Ottosson sRGB-to-OKLab matrix math, precompute or lazily memoize dictionary `OKLab` entries for O(N) microsecond nearest lookup across ~180 curated bilingual entries, and write deterministic bilingual micro-lessons & OKLab-delta hints (`L`, `a`, `b`, chroma comparisons).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/games/colormixing/colorSpace.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/games/colormixing/colorSpace.ts src/games/colormixing/colorDictionary.ts src/games/colormixing/colorTheory.ts tests/games/colormixing/colorSpace.test.ts
git commit -m "feat(colormixing): add OKLab color matching, bilingual color dictionary, and theory lessons"
```

---

### Task 3: Challenge Definitions, Blind Grading & Progression Logic

**Files:**
- Create: `src/games/colormixing/challenges.ts`
- Create: `src/games/colormixing/challengeLogic.ts`
- Test: `tests/games/colormixing/challenges.test.ts`

**Interfaces:**
- Consumes: `PigmentParts`, `mixPigments`, `calculateMatchAccuracy`, `generateChallengeHint`, `Locale`
- Produces:
  - `ChallengeTier = 'explorer' | 'artist' | 'alchemist'` (mapped to ages `6–8`, `9–11`, `12–14`)
  - `ColorChallenge = { id: string; tier: ChallengeTier; title: Record<Locale, string>; targetHex: string; targetName: Record<Locale, string>; referenceRecipe: PigmentParts; starterHint: Record<Locale, string> }`
  - `CHALLENGES: ColorChallenge[]` (at least 6 challenges per tier = 18 challenges total, each with `targetHex` computed from `mixPigments(referenceRecipe)!.hex` and `totalParts <= 6`)
  - `ChallengeStats = { starsByChallenge: Record<string, 1 | 2 | 3>; streakByTier: Record<ChallengeTier, number> }`
  - `evaluateChallengeAttempt(challenge: ColorChallenge, mixedHex: string, stats: ChallengeStats, roundAlreadyPassed: boolean, locale: Locale): { accuracy: number; passed: boolean; stars: 0 | 1 | 2 | 3; hint: string | null; nextStats: ChallengeStats }`

- [ ] **Step 1: Write the failing unit tests verifying every challenge is 100% solvable and grading rules work**

In `tests/games/colormixing/challenges.test.ts`:
- Loop over ALL entries in `CHALLENGES`: assert `sum(referenceRecipe) <= 6` AND `calculateMatchAccuracy(mixPigments(c.referenceRecipe)!.hex, c.targetHex) === 100`.
- Assert `evaluateChallengeAttempt` awards `3` stars at `>= 97%`, `2` stars at `93–96%`, `1` star at `88–92%`, and `0` stars (`passed: false`) at `< 88%`.
- Assert a miss (`< 88%`) resets `nextStats.streakByTier[tier]` to `0` and returns a non-null educational `hint`.
- Assert refining an already-passed 1★ round (`roundAlreadyPassed: true`) up to `98%` upgrades `starsByChallenge[id]` from `1` to `3` without double-incrementing `streakByTier[tier]`, and downgrading score on a refine never reduces saved best stars (`Math.max`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/games/colormixing/challenges.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `challenges.ts` and `challengeLogic.ts`**

Derive every `ColorChallenge.targetHex` directly by calling `mixPigments(referenceRecipe)!.hex` at module init so targets can never drift from the pigment engine.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/games/colormixing/challenges.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/games/colormixing/challenges.ts src/games/colormixing/challengeLogic.ts tests/games/colormixing/challenges.test.ts
git commit -m "feat(colormixing): add 3-tier verifiable challenges and blind grading state logic"
```

---

### Task 4: Interactive Canvas 2D Mixing Slab, Palette Knife Stirring & Synthesized Sound FX

**Files:**
- Create: `src/games/colormixing/soundFx.ts`
- Create: `src/games/colormixing/MixingSlabCanvas.tsx`
- Create: `src/games/colormixing/MixingSlabCanvas.css`
- Test: `tests/games/colormixing/mixingSlab.test.tsx`

**Interfaces:**
- Consumes: `PIGMENTS`, `PigmentDab`, `MixResult`, `MAX_DABS`, `Locale`
- Produces:
  - `playDabSound(muted: boolean): void`, `playMixCompleteSound(muted: boolean): void`, `playSuccessSound(muted: boolean): void` in `src/games/colormixing/soundFx.ts`
  - `MixingSlabCanvas({ dabs, baseMixHex, targetMix, mixProgress, isStirringMode, locale, onProgressDelta, onQuickMix, onWipe }: MixingSlabCanvasProps): JSX.Element`

- [ ] **Step 1: Write the failing unit/component tests for sound safety, stirring progress, and accessible Quick Mix**

In `tests/games/colormixing/mixingSlab.test.tsx`:
- Assert calling `playDabSound(false)` and `playMixCompleteSound(false)` when `window.AudioContext` is undefined or throws does NOT throw an exception.
- Assert `<MixingSlabCanvas>` renders `<canvas>` with `touch-action: none` style/class, shows dab count (`e.g. 2/12`), and exposes an accessible **"Quick Mix"** button (`disabled` when `dabs.length === 0 && !baseMixHex` or `mixProgress === 100`).
- Assert clicking **"Quick Mix"** invokes `onQuickMix()` and clicking **"Wipe Slab"** invokes `onWipe()`.
- Assert dispatching pointer movement (`pointerdown` -> multiple `pointermove` across canvas -> `pointerup`) when `dabs.length > 0` invokes `onProgressDelta` with positive delta.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/games/colormixing/mixingSlab.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `soundFx.ts`, `MixingSlabCanvas.tsx`, and `MixingSlabCanvas.css`**

In `MixingSlabCanvas.tsx`:
- Render a warm ceramic mixing slab on `<canvas>` (high-DPI scaled with `devicePixelRatio` guarded for `jsdom` missing `getContext('2d')`).
- Draw the existing `baseMixHex` puddle (if iterative dabs were added onto a mixed puddle) underneath newly squeezed pigment blobs + colorful swirl trails as `mixProgress` rises from `0` to `100` (`swirlSegments` stored in ref so pointer strokes draw crisp ribbons between blob colors and `targetMix.hex`).
- Render a subtle palette knife tip tracking the active pointer while dragging.
- Guard all `ctx` calls safely when `canvas.getContext('2d')` returns `null` (as in `jsdom`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/games/colormixing/mixingSlab.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/games/colormixing/soundFx.ts src/games/colormixing/MixingSlabCanvas.tsx src/games/colormixing/MixingSlabCanvas.css tests/games/colormixing/mixingSlab.test.tsx
git commit -m "feat(colormixing): add Canvas 2D palette-knife stirring slab and safe Web Audio FX"
```

---

### Task 5: Swatch Book Persistence, Inspiration Prompts & Challenge UI Panels

**Files:**
- Create: `src/games/colormixing/colormixingStore.ts`
- Create: `src/games/colormixing/SwatchBookPanel.tsx`
- Create: `src/games/colormixing/ChallengePanel.tsx`
- Test: `tests/games/colormixing/panels.test.tsx`

**Interfaces:**
- Consumes: `StorageAdapter`, `PigmentParts`, `ChallengeTier`, `ChallengeStats`, `ColorChallenge`, `CHALLENGES`, `Locale`
- Produces:
  - `SwatchEntry = { id: string; hex: string; name: string; recipe: PigmentParts; palette: string; favorite: boolean; createdAt: number }`
  - `ColormixingSaveState = { version: 1; swatches: SwatchEntry[]; palettes: string[]; challengeStats: ChallengeStats; muted: boolean }`
  - `InspirationPrompt = { id: string; label: Record<Locale, string>; recipe: PigmentParts }`
  - `INSPIRATION_PROMPTS: InspirationPrompt[]` (*Sunset*, *Ocean Reef*, *Forest*, *Merah Putih*)
  - `loadColormixingState(storage: StorageAdapter): Promise<ColormixingSaveState>`
  - `saveColormixingState(storage: StorageAdapter, state: ColormixingSaveState): Promise<void>`
  - `addSwatchToState(state: ColormixingSaveState, entry: Omit<SwatchEntry, 'id' | 'createdAt'>): { state: ColormixingSaveState; added: boolean }` (deduplicates identical HEX + recipe signature)
  - `sortAndFilterSwatches(swatches: SwatchEntry[], opts: { sortBy: 'newest' | 'hue'; paletteFilter: string; onlyFavorites: boolean }): SwatchEntry[]`
  - `SwatchBookPanel(...)`, `ChallengePanel(...)`

- [ ] **Step 1: Write the failing unit/component tests for Swatch Book sorting/dedup, Challenge panel flow, and storage**

In `tests/games/colormixing/panels.test.tsx`:
- Assert `addSwatchToState` adds a new swatch and returns `added: true`, while adding a duplicate HEX + identical recipe returns `added: false` without duplicating entries.
- Assert `sortAndFilterSwatches(..., { sortBy: 'hue', paletteFilter: 'All', onlyFavorites: true })` returns only favorites ordered by HSL hue.
- Assert `ChallengePanel` hides numeric accuracy `%` before grading, renders `"Check My Mix!"` disabled until `canSubmit === true`, and displays stars + `"Refine for 3★"` when `lastResult` is 1★ (`passed: true`, `stars: 1`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/games/colormixing/panels.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `colormixingStore.ts`, `SwatchBookPanel.tsx`, and `ChallengePanel.tsx`**

Implement clean Swatch Book grid (sort by `Newest` / `Hue`, filter by palette chip or Favorites, click a swatch to reload its pigment drops onto the slab or copy its HEX) and `ChallengePanel` (tier tabs Explorer 6–8 / Artist 9–11 / Alchemist 12–14, target color swatch card without leaking HEX, blind `"Check My Mix!"` button, star celebration + hint banner).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/games/colormixing/panels.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/games/colormixing/colormixingStore.ts src/games/colormixing/SwatchBookPanel.tsx src/games/colormixing/ChallengePanel.tsx tests/games/colormixing/panels.test.tsx
git commit -m "feat(colormixing): add Swatch Book persistence, sorting/filtering, and Challenge UI panel"
```

---

### Task 6: Full Colormixing Game Assembly, Lazy Chunk Verification & End-to-End Flow

**Files:**
- Modify: `src/games/colormixing/ColormixingGame.tsx`
- Create: `src/games/colormixing/ColormixingGame.css`
- Test: `tests/games/colormixing/colormixingGame.test.tsx`

**Interfaces:**
- Consumes: `GameProps`, `createStorageAdapter`, `PIGMENTS`, `mixPigments`, `findClosestColorName`, `analyzeColorEducation`, `MixingSlabCanvas`, `SwatchBookPanel`, `ChallengePanel`, `loadColormixingState`, `saveColormixingState`
- Produces:
  - Default export & named export `ColormixingGame({ locale, onExit, storage }: GameProps & { storage?: StorageAdapter }): JSX.Element` matching `GAME_REGISTRY` (`storage` defaults to `createStorageAdapter()`)

- [ ] **Step 1: Write the failing integration test covering Free Studio, iterative adding, HEX copy, Swatch Save, and Challenge Mode**

In `tests/games/colormixing/colormixingGame.test.tsx`:
- Render `<ColormixingGame locale="en" onExit={onExit} />`.
- Tap `Cobalt Blue` tube and `Cadmium Yellow` tube (`2` dabs shown), click `"Quick Mix"`, assert result panel reveals a Green color name, copyable HEX code, `50%` + `50%` recipe breakdown, and color theory lesson.
- Tap `Titanium White` onto the already-mixed puddle (verifying iterative adding resets mix progress < 100% while preserving base mix), click `"Quick Mix"`, verify lighter tint result updates.
- Click `"Save to Swatch Book"` and verify the saved swatch appears in Swatch Book.
- Switch to `"Color Challenge"` tab, mix and click `"Check My Mix!"`, assert grading feedback renders cleanly.
- Click `"Back to Hub"` and assert `onExit` is called.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/games/colormixing/colormixingGame.test.tsx`
Expected: FAIL because `ColormixingGame.tsx` is still the placeholder from Sub-Plan 1.

- [ ] **Step 3: Implement `ColormixingGame.tsx` and `ColormixingGame.css`**

Wire the 3-column studio workspace (Paint Tube Rack with tap-to-add & dab counter -> Interactive Ceramic `MixingSlabCanvas` + Mix / Quick Mix / Wipe Slab controls -> Context panel: Free Studio Color Discovery Card + Educational Theory + Save to Swatch Book OR `ChallengePanel`, plus collapsible/bottom Swatch Book drawer). Include Mute toggle and `Esc` / Back button.

- [ ] **Step 4: Run entire test suite, typecheck, and MV3 production build**

Run: `npm run typecheck && npm run test && npm run build`
Expected: Typecheck passes with zero errors; ALL tests in New Tab, Hub, and Colormixing pass; `npm run build` outputs valid `dist/` with a dedicated code-split JS chunk for `ColormixingGame` and zero inline scripts.

- [ ] **Step 5: Commit**

```bash
git add src/games/colormixing/ColormixingGame.tsx src/games/colormixing/ColormixingGame.css tests/games/colormixing/colormixingGame.test.tsx
git commit -m "feat(colormixing): assemble native Colormixing Lab studio, challenge loop, and swatch book"
```
