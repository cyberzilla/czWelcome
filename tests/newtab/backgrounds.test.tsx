import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { DEFAULT_SETTINGS, createStorageAdapter } from '../../src/core/storage';
import * as mediaDb from '../../src/core/mediaDb';
import { BACKGROUND_PRESETS, resolveEffectiveTheme } from '../../src/newtab/backgrounds/presets';
import { BackgroundLayer } from '../../src/newtab/backgrounds/BackgroundLayer';
import {
  UNSPLASH_CURATED_PHOTOS,
  buildPhotoFilename,
  downloadBackgroundPhoto,
  parseCustomUrlList,
  resolveActivePhoto,
  warmKeylessPhotoPool,
} from '../../src/newtab/backgrounds/unsplashService';

describe('Background engine, Unsplash loader, and ambient motion', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('provides 6 presets, curated Unsplash packs, and resolves auto theme by hour', () => {
    const ids = new Set(BACKGROUND_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(6);
    expect(UNSPLASH_CURATED_PHOTOS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(UNSPLASH_CURATED_PHOTOS.map((p) => p.url)).size).toBe(UNSPLASH_CURATED_PHOTOS.length);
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

  it('draws 20 consecutive distinct photos without repeating in the same collection', async () => {
    const storage = createStorageAdapter(undefined);
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const res = await resolveActivePhoto(
        {
          ...DEFAULT_SETTINGS.background,
          kind: 'unsplash',
          unsplashCollection: 'ocean',
          rotation: 'tab',
          unsplashIndex: i,
        },
        storage,
      );
      expect(res.imageUrl).toContain('images.unsplash.com');
      if (res.imageUrl) seen.add(res.imageUrl);
    }
    expect(seen.size).toBe(20);
  });

  it('caches multi-photo API batch (count=30) so consecutive draws reuse cached API photos with 1 request', async () => {
    const storage = createStorageAdapter(undefined);
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          urls: { regular: 'https://images.unsplash.com/photo-api-1?w=1920' },
          user: { name: 'Photog 1', links: { html: 'https://unsplash.com/@p1' } },
        },
        {
          urls: { regular: 'https://images.unsplash.com/photo-api-2?w=1920' },
          user: { name: 'Photog 2', links: { html: 'https://unsplash.com/@p2' } },
        },
      ],
    });

    const first = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'unsplash',
        unsplashAccessKey: 'demo-key-batch',
        unsplashQuery: 'volcano',
        unsplashIndex: 0,
      },
      storage,
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );
    const second = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'unsplash',
        unsplashAccessKey: 'demo-key-batch',
        unsplashQuery: 'volcano',
        unsplashIndex: 1,
      },
      storage,
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toContain('count=30');
    expect(first.imageUrl).not.toBe(second.imageUrl);
  });

  it('supports keyless keyword discovery via Openverse and warmKeylessPhotoPool via Picsum/Openverse', async () => {
    const storage = createStorageAdapter(undefined);
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('picsum.photos/v2/list')) {
        return {
          ok: true,
          json: async () => [
            { id: '101', author: 'Unsplash Pic 1', width: 2400, height: 1600, url: 'https://unsplash.com/photos/p1' },
            { id: '102', author: 'Portrait Ignored', width: 800, height: 1200, url: 'https://unsplash.com/photos/p2' },
          ],
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          results: [
            {
              url: 'https://cdn.stocksnap.io/img-thumbs/960w/SAKURA1.jpg',
              width: 2400,
              height: 1600,
              creator: 'StockSnap Artist',
              foreign_landing_url: 'https://stocksnap.io/photo/sakura1',
            },
            {
              url: 'https://cdn.stocksnap.io/img-thumbs/960w/SMALL.jpg',
              width: 400,
              height: 300,
              creator: 'Too Small',
            },
          ],
        }),
      } as Response;
    });

    const queryRes = await resolveActivePhoto(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'unsplash',
        unsplashQuery: 'sakura',
        unsplashAccessKey: '',
      },
      storage,
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );
    expect(queryRes.imageUrl).toBe('https://cdn.stocksnap.io/img-thumbs/960w/SAKURA1.jpg');
    expect(queryRes.credit?.photographer).toBe('StockSnap Artist');

    await warmKeylessPhotoPool(
      {
        ...DEFAULT_SETTINGS.background,
        kind: 'unsplash',
        unsplashCollection: 'all',
        unsplashQuery: '',
        unsplashAccessKey: '',
      },
      storage,
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes('picsum.photos/v2/list'))).toBe(true);
    expect(calls.some((u) => u.includes('api.openverse.org'))).toBe(true);
  });

  it('keeps photo hidden (opacity 0) until complete, then fades in and crossfades via underlay on photo change', async () => {
    const storage = createStorageAdapter(undefined);
    const onLoadingChange = vi.fn();
    const { container, rerender } = render(
      <BackgroundLayer
        effectiveTheme="dark"
        storage={storage}
        onLoadingChange={onLoadingChange}
        background={{
          ...DEFAULT_SETTINGS.background,
          kind: 'url',
          rotation: 'pause',
          customUrl: 'https://example.com/first.jpg',
        }}
      />,
    );

    const img1 = await screen.findByRole('presentation', { hidden: true });
    expect(img1).toHaveAttribute('data-loaded', 'false');
    expect(img1).not.toHaveClass('is-loaded');
    await waitFor(() => expect(onLoadingChange).toHaveBeenCalledWith(true));

    fireEvent.load(img1);
    await waitFor(() => expect(img1).toHaveClass('is-loaded'));
    expect(img1).toHaveAttribute('data-loaded', 'true');
    expect(onLoadingChange).toHaveBeenLastCalledWith(false);

    // Wait > 760ms or advance timer by promoting display state via real wait? Let's wait for displayedSrc promotion
    await waitFor(
      () => {
        expect(container.querySelector('.cz-bg-overlay-wave')).not.toBeInTheDocument();
      },
      { timeout: 1500 },
    );

    // Now switch to second URL: first photo stays rendered as underlay while second fades in
    rerender(
      <BackgroundLayer
        effectiveTheme="dark"
        storage={storage}
        onLoadingChange={onLoadingChange}
        background={{
          ...DEFAULT_SETTINGS.background,
          kind: 'url',
          rotation: 'pause',
          customUrl: 'https://example.com/second.jpg',
        }}
      />,
    );

    const img2 = await waitFor(() => {
      const el = screen.getByRole('presentation', { hidden: true }) as HTMLImageElement;
      expect(el.src).toContain('second.jpg');
      return el;
    });
    expect(img2).not.toHaveClass('is-loaded');
    const underlay = container.querySelector('.cz-bg-photo-underlay') as HTMLElement | null;
    expect(underlay).not.toBeNull();
    expect(underlay?.style.backgroundImage).toContain('first.jpg');

    fireEvent.load(img2);
    await waitFor(() => expect(img2).toHaveClass('is-loaded'));
  });

  it('builds sanitized photo filenames and triggers blob or fallback download via downloadBackgroundPhoto', async () => {
    expect(buildPhotoFilename('Benjamin Voros')).toBe('czgreeting-benjamin-voros.jpg');
    expect(buildPhotoFilename('')).toBe('czgreeting-wallpaper.jpg');
    expect(await downloadBackgroundPhoto('javascript:alert(1)', 'bad')).toBe(false);

    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:dl-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['img'], { type: 'image/jpeg' }),
    });

    const okBlob = await downloadBackgroundPhoto(
      'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=1920',
      'Bailey Zindel',
      mockFetch as unknown as typeof fetch,
    );
    expect(okBlob).toBe(true);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const okFallback = await downloadBackgroundPhoto(
      'https://cdn.stocksnap.io/img-thumbs/960w/TEST.jpg',
      'Artist',
      vi.fn().mockRejectedValue(new Error('CORS blocked')) as unknown as typeof fetch,
    );
    expect(okFallback).toBe(true);
    expect(clickSpy).toHaveBeenCalledTimes(2);

    createUrlSpy.mockRestore();
    revokeSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
