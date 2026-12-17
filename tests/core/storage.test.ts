import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  createStorageAdapter,
  isValidSettings,
  loadSettingsWithMigration,
  migrateSettings,
  syncPaintSnapshot,
} from '../../src/core/storage';
import { TRANSLATIONS, detectDefaultLocale, t } from '../../src/core/i18n';
import { applyTabAppearance, renderEmojiFaviconDataUri } from '../../src/newtab/tabAppearance';

describe('storage, v2 migration, tab appearance, and i18n core', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.title = 'Initial';
  });

  it('reads and writes via localStorage when chrome storage is unavailable', async () => {
    const adapter = createStorageAdapter(undefined);
    await adapter.set('test_key', { ok: true });
    const value = await adapter.get('test_key', { ok: false });
    expect(value).toEqual({ ok: true });
    await adapter.remove('test_key');
    expect(await adapter.get('test_key', { ok: false })).toEqual({ ok: false });
  });

  it('falls back to DEFAULT_SETTINGS when localStorage has corrupted JSON or invalid schema', async () => {
    const adapter = createStorageAdapter(undefined);
    window.localStorage.setItem('czw_settings_v2', '{bad');
    expect(await adapter.get('czw_settings_v2', DEFAULT_SETTINGS, isValidSettings)).toEqual(
      DEFAULT_SETTINGS,
    );

    window.localStorage.setItem('czw_settings_v2', JSON.stringify({ version: 99 }));
    expect(await adapter.get('czw_settings_v2', DEFAULT_SETTINGS, isValidSettings)).toEqual(
      DEFAULT_SETTINGS,
    );

    expect(isValidSettings({ ...DEFAULT_SETTINGS, background: {} })).toBe(false);
    expect(isValidSettings({ ...DEFAULT_SETTINGS, tab: {} })).toBe(false);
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

  it('migrates legacy v1 settings into v2 cleanly', () => {
    const legacyV1 = {
      version: 1,
      locale: 'id',
      themeMode: 'dark',
      background: { kind: 'preset', presetId: 'starry-night', customUrl: '', blurPx: 12, dimPercent: 40 },
      clock: { style: 'analog', hour24: false, showSeconds: true, userName: 'Nadia' },
      search: { enabled: true, engineId: 'duckduckgo', customUrlTemplate: '', openInNewTab: true },
      quickLinks: { columns: 6, faviconProxy: true },
      weather: { enabled: false, unit: 'F', city: 'Bali', lat: -8.65, lon: 115.22 },
      widgets: { notesEnabled: true, pomodoroEnabled: true, quotesEnabled: false },
      hub: { shortcutVisible: true, shortcutPosition: 'bottom-right' },
      customCss: '.test { opacity: 1; }',
    };

    const migrated = migrateSettings(legacyV1);
    expect(migrated.version).toBe(2);
    expect(migrated.locale).toBe('id');
    expect(migrated.background.presetId).toBe('starry-night');
    expect(migrated.clock.userName).toBe('Nadia');
    expect(migrated.quotes.enabled).toBe(false);
    expect(migrated.tab.title).toBe(DEFAULT_SETTINGS.tab.title);
    expect(isValidSettings(migrated)).toBe(true);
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
    await adapter.set('czw_settings_v2', DEFAULT_SETTINGS);
    expect(mockChromeArea.set).toHaveBeenCalledTimes(1);
    const loaded = await adapter.get('czw_settings_v2', DEFAULT_SETTINGS, isValidSettings);
    expect(loaded).toEqual(DEFAULT_SETTINGS);
  });

  it('writes prepaint snapshot including custom tab title/favicon and applies tab appearance', () => {
    const customSettings = {
      ...DEFAULT_SETTINGS,
      tab: {
        title: 'Studio Belajar Alya',
        faviconKind: 'emoji' as const,
        faviconEmoji: '🚀',
        faviconUrl: '',
      },
    };
    syncPaintSnapshot(customSettings);
    const parsed = JSON.parse(window.localStorage.getItem('czw_paint_v1')!);
    expect(parsed.tabTitle).toBe('Studio Belajar Alya');
    expect(parsed.faviconHref).toContain('data:image/svg+xml');

    applyTabAppearance(customSettings.tab, document);
    expect(document.title).toBe('Studio Belajar Alya');
    const iconLink = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
    expect(iconLink?.href).toContain('data:image/svg+xml');
    expect(renderEmojiFaviconDataUri('🎨')).toContain('data:image/svg+xml');
  });

  it('detects default locale, translates trilingual strings (en/id/ar), and sets QuranicQuotes URL default (R-02)', () => {
    expect(detectDefaultLocale('id-ID')).toBe('id');
    expect(detectDefaultLocale('ar-SA')).toBe('ar');
    expect(detectDefaultLocale('en-US')).toBe('en');
    expect(t('id', 'greeting.morning')).not.toBe(t('en', 'greeting.morning'));
    expect(t('ar', 'greeting.morning')).toMatch(/[\u0600-\u06FF]/);
    expect(DEFAULT_SETTINGS.quotes.source).toBe('url');
    expect(DEFAULT_SETTINGS.quotes.remoteUrl).toBe(
      `https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/${DEFAULT_SETTINGS.locale}-quotes.json`,
    );

    for (const dict of [TRANSLATIONS.en, TRANSLATIONS.id, TRANSLATIONS.ar]) {
      for (const value of Object.values(dict)) {
        expect(value).not.toContain('—');
      }
    }
  });

  it('preserves user v2 customizations when a URL field is partially typed instead of wiping all settings', async () => {
    const adapter = createStorageAdapter(undefined);
    await adapter.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      themeMode: 'dark',
      clock: { ...DEFAULT_SETTINGS.clock, userName: 'Bima' },
      tab: { ...DEFAULT_SETTINGS.tab, faviconKind: 'url', faviconUrl: 'https://' },
      quotes: { ...DEFAULT_SETTINGS.quotes, source: 'url', remoteUrl: 'http://' },
    });

    const loaded = await loadSettingsWithMigration(adapter);
    expect(loaded.clock.userName).toBe('Bima');
    expect(loaded.themeMode).toBe('dark');
    expect(loaded.quotes.remoteUrl).toBe('');
    expect(loaded.tab.faviconUrl).toBe('');

    await adapter.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      locale: 'id',
      quotes: {
        ...DEFAULT_SETTINGS.quotes,
        source: 'url',
        remoteUrl: 'https://github.com/cyberzilla/QuranicQuotes',
      },
    });
    const migratedUrlSettings = await loadSettingsWithMigration(adapter);
    expect(migratedUrlSettings.quotes.remoteUrl).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json',
    );

    await adapter.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      locale: 'en',
      quotes: {
        ...DEFAULT_SETTINGS.quotes,
        source: 'url',
        remoteUrl: 'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json',
      },
    });
    const syncedEnglishSettings = await loadSettingsWithMigration(adapter);
    expect(syncedEnglishSettings.quotes.remoteUrl).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/en-quotes.json',
    );
  });
});
