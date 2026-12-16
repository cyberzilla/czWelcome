import type { Locale, StorageAdapter } from '../../core/types';
import { INITIAL_CHALLENGE_STATS } from './challengeLogic';
import type { ChallengeStats } from './challengeLogic';
import { hexToRgb, rgbToHsl } from './colorSpace';
import type { PigmentParts } from './pigmentEngine';

export const COLORMIXING_STORAGE_KEY = 'czw_colormixing_v1';

export interface SwatchEntry {
  id: string;
  hex: string;
  name: string;
  recipe: PigmentParts;
  palette: string;
  favorite: boolean;
  createdAt: number;
}

export interface ColormixingSaveState {
  version: 1;
  swatches: SwatchEntry[];
  palettes: string[];
  challengeStats: ChallengeStats;
  muted: boolean;
}

export interface InspirationPrompt {
  id: string;
  label: Record<Locale, string>;
  recipe: PigmentParts;
}

export const INSPIRATION_PROMPTS: InspirationPrompt[] = [
  { id: 'sunset', label: { en: 'Sunset Glow', id: 'Senja Cerah' }, recipe: { crimson: 1, yellow: 2, white: 1 } },
  { id: 'ocean', label: { en: 'Ocean Reef', id: 'Terumbu Laut' }, recipe: { cyan: 2, yellow: 1, white: 1 } },
  { id: 'forest', label: { en: 'Deep Forest', id: 'Hutan Sejuk' }, recipe: { cobalt: 2, yellow: 2, sienna: 1 } },
  { id: 'merah-putih', label: { en: 'Soft Rose', id: 'Merah Muda' }, recipe: { crimson: 1, white: 2 } },
];

export const DEFAULT_COLORMIXING_STATE: ColormixingSaveState = {
  version: 1,
  swatches: [],
  palettes: ['Studio', 'Nature', 'Pastels'],
  challengeStats: INITIAL_CHALLENGE_STATS,
  muted: false,
};

function isValidState(value: unknown): value is ColormixingSaveState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<ColormixingSaveState>;
  return (
    v.version === 1 &&
    Array.isArray(v.swatches) &&
    Array.isArray(v.palettes) &&
    typeof v.challengeStats === 'object' &&
    v.challengeStats !== null &&
    typeof v.muted === 'boolean'
  );
}

export async function loadColormixingState(
  storage: StorageAdapter,
): Promise<ColormixingSaveState> {
  return storage.get<ColormixingSaveState>(
    COLORMIXING_STORAGE_KEY,
    DEFAULT_COLORMIXING_STATE,
    isValidState,
  );
}

export async function saveColormixingState(
  storage: StorageAdapter,
  state: ColormixingSaveState,
): Promise<void> {
  await storage.set(COLORMIXING_STORAGE_KEY, state);
}

export function recipeSignature(recipe: PigmentParts): string {
  return Object.entries(recipe)
    .filter(([, count]) => typeof count === 'number' && count > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, count]) => `${id}:${count}`)
    .join('|');
}

export function addSwatchToState(
  state: ColormixingSaveState,
  entry: Omit<SwatchEntry, 'id' | 'createdAt'>,
): { state: ColormixingSaveState; added: boolean } {
  const sig = `${entry.hex.toUpperCase()}@${recipeSignature(entry.recipe)}`;
  const duplicate = state.swatches.some(
    (s) => `${s.hex.toUpperCase()}@${recipeSignature(s.recipe)}` === sig,
  );
  if (duplicate) {
    return { state, added: false };
  }

  const nextEntry: SwatchEntry = {
    ...entry,
    hex: entry.hex.toUpperCase(),
    id: `sw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
  };

  const palettes = state.palettes.includes(entry.palette)
    ? state.palettes
    : [...state.palettes, entry.palette];

  return {
    added: true,
    state: {
      ...state,
      palettes,
      swatches: [nextEntry, ...state.swatches],
    },
  };
}

export function sortAndFilterSwatches(
  swatches: SwatchEntry[],
  opts: { sortBy: 'newest' | 'hue'; paletteFilter: string; onlyFavorites: boolean },
): SwatchEntry[] {
  const filtered = swatches.filter((s) => {
    if (opts.onlyFavorites && !s.favorite) return false;
    if (opts.paletteFilter !== 'All' && s.palette !== opts.paletteFilter) return false;
    return true;
  });

  if (opts.sortBy === 'hue') {
    return [...filtered].sort((a, b) => {
      const ha = rgbToHsl(hexToRgb(a.hex)).h;
      const hb = rgbToHsl(hexToRgb(b.hex)).h;
      return ha - hb;
    });
  }

  return [...filtered].sort((a, b) => b.createdAt - a.createdAt);
}
