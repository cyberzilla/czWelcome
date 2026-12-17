import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { DEFAULT_SETTINGS, createStorageAdapter } from '../../src/core/storage';
import * as mediaDb from '../../src/core/mediaDb';
import { BACKGROUND_PRESETS, resolveEffectiveTheme } from '../../src/newtab/backgrounds/presets';
import { BackgroundLayer } from '../../src/newtab/backgrounds/BackgroundLayer';
import {
  UNSPLASH_CURATED_PHOTOS,
  parseCustomUrlList,
  resolveActivePhoto,
} from '../../src/newtab/backgrounds/unsplashService';

describe('Background engine, Unsplash loader, and ambient motion', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('provides 6 presets, curated Unsplash packs, and resolves auto theme by hour', () => {
    const ids = new Set(BACKGROUND_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(6);
    expect(UNSPLASH_CURATED_PHOTOS.length).toBeGreaterThanOrEqual(18);
    expect(resolveEffectiveTheme('auto', 21)).toBe('dark');
    expect(resolveEffectiveTheme('auto', 10)).toBe('light');
  });

  it('resolves curated Unsplash photo, live API with Access Key, and graceful fallback on offline API', async () => {
    const storage = createStorageAdapter(undefined);
    const curatedRes = await resolveActivePhoto(
      { ...DEFAULT_SETTINGS.background, kind: 'unsplash', unsplashCollection: 'ocean', unsplashIndex: 1 },
      storage,
    );
    expect(curatedRes.imageUrl).toContain('images.unsplash.com');
    expect(curatedRes.credit?.photographer).toBeTruthy();

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        urls: { regular: 'https://images.unsplash.com/photo-test-live?w=1920' },
        user: { name: 'Rina Photo', links: { html: 'https://unsplash.com/@rina' } },
      }),
    });

    const apiRes = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'unsplash',
        unsplashAccessKey: 'demo-key-123',
        unsplashQuery: 'forest mist',
        unsplashIndex: 2,
      },
      storage,
      { fetchImpl: mockFetch as unknown as typeof fetch, forceRefresh: true },
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(apiRes.imageUrl).toBe('https://images.unsplash.com/photo-test-live?w=1920');
    expect(apiRes.credit?.photographer).toBe('Rina Photo');

    const failFetch = vi.fn().mockRejectedValue(new Error('offline'));
    const fallbackRes = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'unsplash',
        unsplashAccessKey: 'demo-key-123',
        unsplashQuery: 'volcano',
        unsplashIndex: 3,
      },
      storage,
      { fetchImpl: failFetch as unknown as typeof fetch, forceRefresh: true },
    );
    expect(fallbackRes.imageUrl).toContain('images.unsplash.com');
    expect(fallbackRes.error).toBeTruthy();
  });

  it('parses newline custom URL list safely and rotates by index', async () => {
    const urls = parseCustomUrlList(
      'https://example.com/a.jpg\njavascript:alert(1)\nhttps://example.com/b.jpg',
    );
    expect(urls).toEqual(['https://example.com/a.jpg', 'https://example.com/b.jpg']);

    const storage = createStorageAdapter(undefined);
    const res = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'url',
        rotation: 'pause',
        customUrl: 'https://example.com/a.jpg\nhttps://example.com/b.jpg',
        unsplashIndex: 3,
      },
      storage,
    );
    expect(res.imageUrl).toBe('https://example.com/b.jpg');

    const tabResA = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'url',
        rotation: 'tab',
        customUrl: 'https://example.com/a.jpg\nhttps://example.com/b.jpg',
        unsplashIndex: 0,
      },
      storage,
    );
    const tabResB = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'url',
        rotation: 'tab',
        customUrl: 'https://example.com/a.jpg\nhttps://example.com/b.jpg',
        unsplashIndex: 1,
      },
      storage,
    );
    expect(tabResA.imageUrl).not.toBe(tabResB.imageUrl);
  });

  it('applies blur, dim, Ken Burns motion class, and pauses motion when paused prop is set', () => {
    const { rerender } = render(
      <BackgroundLayer
        effectiveTheme="dark"
        background={{ ...DEFAULT_SETTINGS.background, kind: 'preset', blurPx: 8, dimPercent: 30, motionEnabled: true }}
        motionPaused={false}
      />,
    );

    const layer = screen.getByTestId('cz-bg-layer');
    expect(layer.style.getPropertyValue('--cz-bg-blur')).toBe('8px');
    expect(layer.style.getPropertyValue('--cz-bg-dim')).toBe('0.3');
    expect(layer).toHaveClass('has-motion');

    rerender(
      <BackgroundLayer
        effectiveTheme="dark"
        background={{ ...DEFAULT_SETTINGS.background, kind: 'preset', blurPx: 8, dimPercent: 30, motionEnabled: true }}
        motionPaused
      />,
    );
    expect(layer).toHaveClass('is-motion-paused');
  });

  it('falls back cleanly to preset gradient on failed URL and reloads local wallpaper when localRevision increments', async () => {
    const storage = createStorageAdapter(undefined);
    const loadSpy = vi.spyOn(mediaDb, 'loadWallpaperBlob').mockResolvedValue(new Blob(['a'], { type: 'image/png' }));
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { rerender } = render(
      <BackgroundLayer
        effectiveTheme="dark"
        storage={storage}
        background={{
          ...DEFAULT_SETTINGS.background,
          kind: 'url',
          customUrl: 'https://invalid.example.test/broken.jpg',
        }}
      />,
    );

    const img = await screen.findByRole('presentation', { hidden: true });
    fireEvent.error(img);
    expect(screen.queryByRole('presentation', { hidden: true })).not.toBeInTheDocument();

    rerender(
      <BackgroundLayer
        effectiveTheme="dark"
        storage={storage}
        background={{ ...DEFAULT_SETTINGS.background, kind: 'local', localRevision: 1 }}
      />,
    );
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));

    rerender(
      <BackgroundLayer
        effectiveTheme="dark"
        storage={storage}
        background={{ ...DEFAULT_SETTINGS.background, kind: 'local', localRevision: 2 }}
      />,
    );
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(2));

    loadSpy.mockRestore();
    createUrlSpy.mockRestore();
    revokeSpy.mockRestore();
  });
});
