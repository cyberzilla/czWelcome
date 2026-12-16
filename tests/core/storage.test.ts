import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  createStorageAdapter,
  isValidSettings,
  syncPaintSnapshot,
} from '../../src/core/storage';
import { detectDefaultLocale, t } from '../../src/core/i18n';

describe('storage and i18n core', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('reads and writes via localStorage when chrome storage is unavailable', async () => {
    const adapter = createStorageAdapter(undefined);
    await adapter.set('test_key', { ok: true });
    const value = await adapter.get('test_key', { ok: false });
    expect(value).toEqual({ ok: true });
    await adapter.remove('test_key');
    expect(await adapter.get('test_key', { ok: false })).toEqual({ ok: false });
  });

  it('falls back to DEFAULT_SETTINGS when localStorage has corrupted JSON or invalid schema version', async () => {
    const adapter = createStorageAdapter(undefined);
    window.localStorage.setItem('czw_settings_v1', '{bad');
    expect(await adapter.get('czw_settings_v1', DEFAULT_SETTINGS, isValidSettings)).toEqual(DEFAULT_SETTINGS);

    window.localStorage.setItem('czw_settings_v1', JSON.stringify({ version: 99 }));
    expect(await adapter.get('czw_settings_v1', DEFAULT_SETTINGS, isValidSettings)).toEqual(DEFAULT_SETTINGS);

    // Reject partial nested objects and unsafe customUrl
    expect(isValidSettings({ ...DEFAULT_SETTINGS, background: {} })).toBe(false);
    expect(isValidSettings({ ...DEFAULT_SETTINGS, hub: { shortcutVisible: true } })).toBe(false);
    expect(
      isValidSettings({
        ...DEFAULT_SETTINGS,
        background: { ...DEFAULT_SETTINGS.background, blurPx: 999 },
      }),
    ).toBe(false);
    expect(
      isValidSettings({
        ...DEFAULT_SETTINGS,
        background: {
          ...DEFAULT_SETTINGS.background,
          kind: 'url',
          customUrl: 'javascript:alert(1)',
        },
      }),
    ).toBe(false);
  });

  it('prefers injected chrome.storage.local area when available', async () => {
    const store: Record<string, unknown> = {};
    const mockChromeArea = {
      get: vi.fn(async (keys: string | string[]) => {
        const k = Array.isArray(keys) ? keys[0] : keys;
        return k in store ? { [k]: store[k] } : {};
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        Object.assign(store, items);
      }),
      remove: vi.fn(async (keys: string | string[]) => {
        const k = Array.isArray(keys) ? keys[0] : keys;
        delete store[k];
      }),
    };

    const adapter = createStorageAdapter(mockChromeArea);
    await adapter.set('czw_settings_v1', DEFAULT_SETTINGS);
    expect(mockChromeArea.set).toHaveBeenCalledTimes(1);
    const loaded = await adapter.get('czw_settings_v1', DEFAULT_SETTINGS, isValidSettings);
    expect(loaded).toEqual(DEFAULT_SETTINGS);
  });

  it('writes prepaint snapshot to localStorage synchronously', () => {
    syncPaintSnapshot(DEFAULT_SETTINGS);
    const raw = window.localStorage.getItem('czw_paint_v1');
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed).toMatchObject({
      themeMode: DEFAULT_SETTINGS.themeMode,
      presetId: DEFAULT_SETTINGS.background.presetId,
      blurPx: DEFAULT_SETTINGS.background.blurPx,
      dimPercent: DEFAULT_SETTINGS.background.dimPercent,
    });
  });

  it('detects default locale and translates bilingual strings', () => {
    expect(detectDefaultLocale('id-ID')).toBe('id');
    expect(detectDefaultLocale('en-US')).toBe('en');
    const idMorning = t('id', 'greeting.morning');
    const enMorning = t('en', 'greeting.morning');
    expect(idMorning.length).toBeGreaterThan(0);
    expect(enMorning.length).toBeGreaterThan(0);
    expect(idMorning).not.toBe(enMorning);
  });
});
