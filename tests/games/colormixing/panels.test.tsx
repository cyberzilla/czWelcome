import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  DEFAULT_COLORMIXING_STATE,
  INSPIRATION_PROMPTS,
  addSwatchToState,
  sortAndFilterSwatches,
} from '../../../src/games/colormixing/colormixingStore';
import { CHALLENGES } from '../../../src/games/colormixing/challenges';
import { ChallengePanel } from '../../../src/games/colormixing/ChallengePanel';

describe('Swatch Book store and ChallengePanel', () => {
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
});
