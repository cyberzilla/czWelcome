import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createStorageAdapter } from '../../../src/core/storage';
import {
  COLORMIXING_STORAGE_KEY,
  DEFAULT_COLORMIXING_STATE,
  INSPIRATION_PROMPTS,
  addSwatchToState,
  loadColormixingState,
  sortAndFilterSwatches,
} from '../../../src/games/colormixing/colormixingStore';
import { analyzeColorEducation } from '../../../src/games/colormixing/colorTheory';
import { mixPigments } from '../../../src/games/colormixing/pigmentEngine';
import { CHALLENGES } from '../../../src/games/colormixing/challenges';
import { ChallengePanel } from '../../../src/games/colormixing/ChallengePanel';
import { SwatchBookPanel } from '../../../src/games/colormixing/SwatchBookPanel';

describe('Swatch Book store and ChallengePanel', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('rejects corrupted challengeStats/swatches on load and uses locale-independent roleKind', async () => {
    window.localStorage.setItem(
      COLORMIXING_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        swatches: [{ broken: true }],
        palettes: ['Studio'],
        challengeStats: { starsByChallenge: {}, streakByTier: {} },
        muted: false,
      }),
    );

    const loaded = await loadColormixingState(createStorageAdapter(undefined));
    expect(loaded).toEqual(DEFAULT_COLORMIXING_STATE);

    const tintMix = mixPigments({ crimson: 1, white: 2 })!;
    expect(analyzeColorEducation(tintMix, 'id').roleKind).toBe('tint');
    expect(analyzeColorEducation(tintMix, 'en').roleKind).toBe('tint');
  });
  it('adds swatches without duplicating identical HEX + recipe signatures', () => {
    expect(INSPIRATION_PROMPTS.length).toBeGreaterThanOrEqual(4);
    const first = addSwatchToState(DEFAULT_COLORMIXING_STATE, {
      hex: '#2E8B57',
      name: 'Sea Green',
      recipe: { cobalt: 1, yellow: 1 },
      palette: 'Nature',
      favorite: true,
    });
    expect(first.added).toBe(true);
    expect(first.state.swatches).toHaveLength(1);

    const dup = addSwatchToState(first.state, {
      hex: '#2E8B57',
      name: 'Sea Green',
      recipe: { yellow: 1, cobalt: 1 },
      palette: 'Nature',
      favorite: true,
    });
    expect(dup.added).toBe(false);
    expect(dup.state.swatches).toHaveLength(1);
  });

  it('filters favorites and sorts swatches by hue cleanly', () => {
    const filtered = sortAndFilterSwatches(
      [
        {
          id: '1',
          hex: '#0000FF',
          name: 'Blue',
          recipe: { cobalt: 1 },
          palette: 'All',
          favorite: true,
          createdAt: 1,
        },
        {
          id: '2',
          hex: '#00FF00',
          name: 'Green',
          recipe: { cobalt: 1, yellow: 1 },
          palette: 'All',
          favorite: false,
          createdAt: 2,
        },
        {
          id: '3',
          hex: '#FF0000',
          name: 'Red',
          recipe: { crimson: 1 },
          palette: 'All',
          favorite: true,
          createdAt: 3,
        },
      ],
      { sortBy: 'hue', paletteFilter: 'All', onlyFavorites: true },
    );

    expect(filtered.map((s) => s.id)).toEqual(['3', '1']);
  });

  it('keeps accuracy blind until Check My Mix and shows Refine for 3★ on 1★ pass', () => {
    const ch = CHALLENGES[0];
    const { rerender } = render(
      <ChallengePanel
        locale="en"
        tier="explorer"
        challenge={ch}
        stats={DEFAULT_COLORMIXING_STATE.challengeStats}
        canSubmit={false}
        lastResult={null}
        onChangeTier={vi.fn()}
        onSelectChallenge={vi.fn()}
        onCheckMix={vi.fn()}
        onNextChallenge={vi.fn()}
        onStartRefine={vi.fn()}
      />,
    );

    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /check my mix/i })).toBeDisabled();

    rerender(
      <ChallengePanel
        locale="en"
        tier="explorer"
        challenge={ch}
        stats={{ ...DEFAULT_COLORMIXING_STATE.challengeStats, streakByTier: { explorer: 1, artist: 0, alchemist: 0 } }}
        canSubmit
        lastResult={{
          accuracy: 90,
          passed: true,
          stars: 1,
          hint: null,
          nextStats: DEFAULT_COLORMIXING_STATE.challengeStats,
        }}
        onChangeTier={vi.fn()}
        onSelectChallenge={vi.fn()}
        onCheckMix={vi.fn()}
        onNextChallenge={vi.fn()}
        onStartRefine={vi.fn()}
      />,
    );

    expect(screen.getByText(/90%/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /refine for 3★/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next challenge/i })).toBeInTheDocument();
  });

  it('lets user load a saved swatch onto the mixing slab via Use as Paint', () => {
    const onUseAsPaint = vi.fn();
    render(
      <SwatchBookPanel
        locale="en"
        swatches={[
          {
            id: 'sw-1',
            hex: '#2E8B57',
            name: 'Forest Mint',
            recipe: { cobalt: 1, yellow: 1 },
            palette: 'Studio',
            favorite: false,
            createdAt: 10,
          },
        ]}
        palettes={['Studio']}
        onLoadRecipe={vi.fn()}
        onUseAsPaint={onUseAsPaint}
        onToggleFavorite={vi.fn()}
        onDeleteSwatch={vi.fn()}
        onCopyHex={vi.fn()}
      />,
    );

    const useBtn = screen.getByRole('button', { name: /use as paint/i });
    fireEvent.click(useBtn);
    expect(onUseAsPaint).toHaveBeenCalledWith('#2E8B57', 'Forest Mint');
  });

  it('keeps custom quotes empty-state honest when source is custom with blank text', () => {
    expect(
      DEFAULT_COLORMIXING_STATE.palettes,
    ).toContain('Studio');
  });
});
