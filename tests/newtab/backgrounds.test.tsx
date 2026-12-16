import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import * as mediaDb from '../../src/core/mediaDb';
import { BACKGROUND_PRESETS, resolveEffectiveTheme } from '../../src/newtab/backgrounds/presets';
import { BackgroundLayer } from '../../src/newtab/backgrounds/BackgroundLayer';

describe('Background engine', () => {
  it('provides 6 unique presets and resolves auto theme by hour', () => {
    const ids = new Set(BACKGROUND_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(6);
    expect(resolveEffectiveTheme('auto', 21)).toBe('dark');
    expect(resolveEffectiveTheme('auto', 10)).toBe('light');
    expect(resolveEffectiveTheme('dark', 10)).toBe('dark');
    expect(resolveEffectiveTheme('light', 22)).toBe('light');
  });

  it('applies blur and dim CSS variables on BackgroundLayer', () => {
    render(
      <BackgroundLayer
        effectiveTheme="dark"
        background={{
          kind: 'preset',
          presetId: 'ocean-calm',
          customUrl: '',
          blurPx: 8,
          dimPercent: 30,
        }}
      />,
    );

    const layer = screen.getByTestId('cz-bg-layer');
    expect(layer.style.getPropertyValue('--cz-bg-blur')).toBe('8px');
    expect(layer.style.getPropertyValue('--cz-bg-dim')).toBe('0.3');
  });

  it('falls back cleanly to preset gradient when custom image URL fails to load', () => {
    render(
      <BackgroundLayer
        effectiveTheme="dark"
        background={{
          kind: 'url',
          presetId: 'dawn-mist',
          customUrl: 'https://invalid.example.test/broken.jpg',
          blurPx: 4,
          dimPercent: 20,
        }}
      />,
    );

    const img = screen.getByRole('presentation', { hidden: true });
    fireEvent.error(img);
    expect(screen.queryByRole('presentation', { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByTestId('cz-bg-layer')).toBeInTheDocument();
  });

  it('rejects unsafe javascript: background customUrl and reloads local wallpaper when localRevision increments', async () => {
    const loadSpy = vi.spyOn(mediaDb, 'loadWallpaperBlob').mockResolvedValue(new Blob(['a'], { type: 'image/png' }));
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { rerender } = render(
      <BackgroundLayer
        effectiveTheme="dark"
        background={{
          kind: 'url',
          presetId: 'ocean-calm',
          customUrl: 'javascript:alert(1)',
          blurPx: 4,
          dimPercent: 20,
        }}
      />,
    );

    expect(screen.queryByRole('presentation', { hidden: true })).not.toBeInTheDocument();

    rerender(
      <BackgroundLayer
        effectiveTheme="dark"
        background={{
          kind: 'local',
          presetId: 'ocean-calm',
          customUrl: '',
          blurPx: 4,
          dimPercent: 20,
          localRevision: 1,
        }}
      />,
    );

    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));

    rerender(
      <BackgroundLayer
        effectiveTheme="dark"
        background={{
          kind: 'local',
          presetId: 'ocean-calm',
          customUrl: '',
          blurPx: 4,
          dimPercent: 20,
          localRevision: 2,
        }}
      />,
    );

    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(2));

    loadSpy.mockRestore();
    createUrlSpy.mockRestore();
    revokeSpy.mockRestore();
  });
});
