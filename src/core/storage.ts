import { detectDefaultLocale } from './i18n';
import { resolveFaviconHref } from '../newtab/tabAppearance';
import {
  getDefaultQuotesUrlForLocale,
  isQuranicQuotesUrl,
} from './types';
import type { AppSettings, ChromeStorageArea, CursorSettings, StorageAdapter } from './types';

export const DEFAULT_CURSOR_SETTINGS: CursorSettings = {
  style: 'default',
  svgPreset: 'aurora-arrow',
  petCoat: 'black',
  flagText: 'czWelcome',
  colorMode: 'accent',
  customColor: '#38bdf8',
  size: 100,
  intensity: 75,
  clickRipple: true,
  applyOnWebsites: false,
};

export const SETTINGS_STORAGE_KEY = 'czw_settings_v2';
export const LEGACY_SETTINGS_KEY_V1 = 'czw_settings_v1';
export const PAINT_SNAPSHOT_KEY = 'czw_paint_v1';

const INITIAL_LOCALE = detectDefaultLocale();

export const PRESET_GRADIENTS: Record<string, string> = {
  'dawn-mist': 'linear-gradient(145deg, #2b3248 0%, #6d597a 52%, #e59866 100%)',
  'ocean-calm': 'linear-gradient(145deg, #0f2035 0%, #1d4e78 52%, #3d7b99 100%)',
  'alpine-dusk': 'linear-gradient(145deg, #1b2234 0%, #3d405b 50%, #6f9e88 100%)',
  'starry-night': 'linear-gradient(145deg, #090d16 0%, #162447 55%, #1f4068 100%)',
  'forest-canopy': 'linear-gradient(145deg, #14281d 0%, #2d5a3f 54%, #6a994e 100%)',
  'warm-paper': 'linear-gradient(145deg, #f0e7d8 0%, #dfd3be 55%, #cbb89d 100%)',
};

export const DEFAULT_SETTINGS: AppSettings = {
  version: 2,
  locale: INITIAL_LOCALE,
  themeMode: 'auto',
  tab: {
    title: 'New Tab · czWelcome',
    faviconKind: 'default',
    faviconEmoji: '🎨',
    faviconUrl: '',
  },
  appearance: {
    fontPreset: 'sans',
    customFontFamily: '',
    accentColor: '#f59e0b',
    clockScale: 1,
    textShadow: 28,
    glassOpacity: 18,
    glassBlur: 18,
    animationsEnabled: true,
    hideSettingsButton: false,
  },
  layout: {
    maxWidthPx: 760,
    verticalAlign: 'center',
    elementGapPx: 22,
  },
  background: {
    kind: 'unsplash',
    presetId: 'ocean-calm',
    unsplashCollection: 'all',
    unsplashAccessKey: '',
    unsplashQuery: '',
    unsplashIndex: 0,
    rotation: 'tab',
    customUrl: '',
    blurPx: 4,
    dimPercent: 25,
    motionEnabled: true,
    parallaxStrength: 16,
    showCredit: true,
    localRevision: 0,
  },
  clock: {
    enabled: true,
    style: 'digital',
    hour24: true,
    showSeconds: false,
    showDate: true,
    dateFormat: 'full',
    showGreeting: true,
    customGreeting: '',
    userName: '',
    timezone: '',
  },
  search: {
    enabled: true,
    engineId: 'google',
    customUrlTemplate: '',
    openInNewTab: false,
    placeholderOverride: '',
  },
  quickLinks: {
    enabled: true,
    columns: 4,
    tileShape: 'squircle',
    tileSize: 'md',
    showLabels: true,
    openInNewTab: false,
    faviconProxy: false,
  },
  weather: {
    enabled: true,
    unit: 'C',
    city: '',
    lat: null,
    lon: null,
  },
  quotes: {
    enabled: true,
    source: 'url',
    customQuotesText: '',
    remoteUrl: getDefaultQuotesUrlForLocale(INITIAL_LOCALE),
    rotation: 'day',
    showAuthor: true,
  },
  widgets: {
    notesEnabled: false,
    pomodoroEnabled: false,
    quotesEnabled: true,
  },
  hub: {
    shortcutVisible: true,
    shortcutPosition: 'bottom-left',
  },
  cursor: DEFAULT_CURSOR_SETTINGS,
  customCss: '',
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeUrlList(raw: string): boolean {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.every((line) => isSafeHttpUrl(line));
}

function isUnsafeUrlScheme(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html')
  );
}

export function isValidHexColor(raw: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(raw.trim());
}

const VALID_CURSOR_STYLES = new Set<string>([
  'default',
  'spring-ring',
  'aura-glow',
  'silk-ribbon',
  'stardust',
  'ripple',
  'svg-pointer',
  'pixel-trail',
  'text-flag',
  'dot-chain',
  'text-heat',
  'compass-field',
  'click-burst',
  'liquid-glass',
  'velocity-squish',
  'ink-stroke',
  'smoke',
  'ghost-arrows',
  'paper-plane',
  'ink-fluid',
  'shockwave',
  'cat-companion',
]);

export function isValidCursorSettings(value: unknown): value is CursorSettings {
  if (!isObject(value)) return false;
  if (typeof value.style !== 'string' || !VALID_CURSOR_STYLES.has(value.style)) {
    return false;
  }
  if (
    value.svgPreset !== 'aurora-arrow' &&
    value.svgPreset !== 'neo-reticle' &&
    value.svgPreset !== 'spark-cross' &&
    value.svgPreset !== 'ink-nib'
  ) {
    return false;
  }
  if (
    value.petCoat !== undefined &&
    value.petCoat !== 'black' &&
    value.petCoat !== 'orange' &&
    value.petCoat !== 'accent'
  ) {
    return false;
  }
  if (value.flagText !== undefined && typeof value.flagText !== 'string') return false;
  if (value.colorMode !== 'accent' && value.colorMode !== 'custom') return false;
  if (typeof value.customColor !== 'string' || !isValidHexColor(value.customColor)) return false;
  if (!isFiniteInRange(value.size, 60, 200)) return false;
  if (!isFiniteInRange(value.intensity, 20, 100)) return false;
  if (typeof value.clickRipple !== 'boolean') return false;
  if (typeof value.applyOnWebsites !== 'boolean') return false;
  return true;
}

export function normalizeCursorSettings(raw: unknown): CursorSettings {
  if (isValidCursorSettings(raw)) return raw;
  if (!isObject(raw)) return DEFAULT_CURSOR_SETTINGS;
  return {
    style:
      typeof raw.style === 'string' && VALID_CURSOR_STYLES.has(raw.style)
        ? (raw.style as CursorSettings['style'])
        : DEFAULT_CURSOR_SETTINGS.style,
    svgPreset:
      raw.svgPreset === 'aurora-arrow' ||
      raw.svgPreset === 'neo-reticle' ||
      raw.svgPreset === 'spark-cross' ||
      raw.svgPreset === 'ink-nib'
        ? raw.svgPreset
        : DEFAULT_CURSOR_SETTINGS.svgPreset,
    petCoat:
      raw.petCoat === 'black' || raw.petCoat === 'orange' || raw.petCoat === 'accent'
        ? raw.petCoat
        : DEFAULT_CURSOR_SETTINGS.petCoat,
    flagText:
      typeof raw.flagText === 'string'
        ? raw.flagText.slice(0, 40)
        : DEFAULT_CURSOR_SETTINGS.flagText,
    colorMode: raw.colorMode === 'custom' || raw.colorMode === 'accent' ? raw.colorMode : 'accent',
    customColor:
      typeof raw.customColor === 'string' && isValidHexColor(raw.customColor)
        ? raw.customColor
        : DEFAULT_CURSOR_SETTINGS.customColor,
    size: isFiniteInRange(raw.size, 60, 200) ? raw.size : DEFAULT_CURSOR_SETTINGS.size,
    intensity: isFiniteInRange(raw.intensity, 20, 100)
      ? raw.intensity
      : DEFAULT_CURSOR_SETTINGS.intensity,
    clickRipple:
      typeof raw.clickRipple === 'boolean'
        ? raw.clickRipple
        : DEFAULT_CURSOR_SETTINGS.clickRipple,
    applyOnWebsites:
      typeof raw.applyOnWebsites === 'boolean'
        ? raw.applyOnWebsites
        : DEFAULT_CURSOR_SETTINGS.applyOnWebsites,
  };
}

export function isValidSettings(value: unknown): value is AppSettings {
  if (!isObject(value) || value.version !== 2) return false;
  if (value.locale !== 'id' && value.locale !== 'en' && value.locale !== 'ar') return false;
  if (value.themeMode !== 'auto' && value.themeMode !== 'light' && value.themeMode !== 'dark') {
    return false;
  }

  const { tab, appearance, layout, background, clock, search, quickLinks, weather, quotes, widgets, hub, customCss } =
    value;

  if (
    !isObject(tab) ||
    !isObject(appearance) ||
    !isObject(layout) ||
    !isObject(background) ||
    !isObject(clock) ||
    !isObject(search) ||
    !isObject(quickLinks) ||
    !isObject(weather) ||
    !isObject(quotes) ||
    !isObject(widgets) ||
    !isObject(hub) ||
    typeof customCss !== 'string'
  ) {
    return false;
  }

  if (
    typeof tab.title !== 'string' ||
    (tab.faviconKind !== 'default' && tab.faviconKind !== 'emoji' && tab.faviconKind !== 'url') ||
    typeof tab.faviconEmoji !== 'string' ||
    typeof tab.faviconUrl !== 'string' ||
    (tab.faviconUrl.trim() !== '' && isUnsafeUrlScheme(tab.faviconUrl))
  ) {
    return false;
  }

  if (
    (appearance.fontPreset !== 'sans' &&
      appearance.fontPreset !== 'editorial' &&
      appearance.fontPreset !== 'rounded' &&
      appearance.fontPreset !== 'mono' &&
      appearance.fontPreset !== 'custom') ||
    typeof appearance.customFontFamily !== 'string' ||
    typeof appearance.accentColor !== 'string' ||
    !isValidHexColor(appearance.accentColor) ||
    !isFiniteInRange(appearance.clockScale, 0.6, 1.8) ||
    !isFiniteInRange(appearance.textShadow, 0, 80) ||
    !isFiniteInRange(appearance.glassOpacity, 0, 90) ||
    !isFiniteInRange(appearance.glassBlur, 0, 32) ||
    typeof appearance.animationsEnabled !== 'boolean' ||
    typeof appearance.hideSettingsButton !== 'boolean'
  ) {
    return false;
  }

  if (
    !isFiniteInRange(layout.maxWidthPx, 520, 1200) ||
    (layout.verticalAlign !== 'top' && layout.verticalAlign !== 'center' && layout.verticalAlign !== 'bottom') ||
    !isFiniteInRange(layout.elementGapPx, 8, 48)
  ) {
    return false;
  }

  if (
    (background.kind !== 'preset' &&
      background.kind !== 'unsplash' &&
      background.kind !== 'url' &&
      background.kind !== 'local') ||
    typeof background.presetId !== 'string' ||
    (background.unsplashCollection !== 'all' &&
      background.unsplashCollection !== 'nature' &&
      background.unsplashCollection !== 'minimal' &&
      background.unsplashCollection !== 'mountains' &&
      background.unsplashCollection !== 'ocean' &&
      background.unsplashCollection !== 'night' &&
      background.unsplashCollection !== 'architecture') ||
    typeof background.unsplashAccessKey !== 'string' ||
    typeof background.unsplashQuery !== 'string' ||
    !isFiniteInRange(background.unsplashIndex, 0, 10000) ||
    (background.rotation !== 'tab' &&
      background.rotation !== 'hour' &&
      background.rotation !== 'day' &&
      background.rotation !== 'pause') ||
    typeof background.customUrl !== 'string' ||
    background.customUrl
      .split(/\r?\n/)
      .some((line) => line.trim() !== '' && isUnsafeUrlScheme(line)) ||
    !isFiniteInRange(background.blurPx, 0, 24) ||
    !isFiniteInRange(background.dimPercent, 0, 80) ||
    typeof background.motionEnabled !== 'boolean' ||
    !isFiniteInRange(background.parallaxStrength, 0, 40) ||
    typeof background.showCredit !== 'boolean' ||
    (background.localRevision !== undefined &&
      !isFiniteInRange(background.localRevision, 0, Number.MAX_SAFE_INTEGER))
  ) {
    return false;
  }

  if (
    typeof clock.enabled !== 'boolean' ||
    (clock.style !== 'digital' && clock.style !== 'analog') ||
    typeof clock.hour24 !== 'boolean' ||
    typeof clock.showSeconds !== 'boolean' ||
    typeof clock.showDate !== 'boolean' ||
    (clock.dateFormat !== 'full' && clock.dateFormat !== 'short' && clock.dateFormat !== 'numeric') ||
    typeof clock.showGreeting !== 'boolean' ||
    typeof clock.customGreeting !== 'string' ||
    typeof clock.userName !== 'string' ||
    typeof clock.timezone !== 'string'
  ) {
    return false;
  }

  if (
    typeof search.enabled !== 'boolean' ||
    typeof search.engineId !== 'string' ||
    typeof search.customUrlTemplate !== 'string' ||
    typeof search.openInNewTab !== 'boolean' ||
    typeof search.placeholderOverride !== 'string'
  ) {
    return false;
  }

  if (
    typeof quickLinks.enabled !== 'boolean' ||
    !isFiniteInRange(quickLinks.columns, 4, 8) ||
    (quickLinks.tileShape !== 'squircle' &&
      quickLinks.tileShape !== 'circle' &&
      quickLinks.tileShape !== 'rounded' &&
      quickLinks.tileShape !== 'square') ||
    (quickLinks.tileSize !== 'sm' && quickLinks.tileSize !== 'md' && quickLinks.tileSize !== 'lg') ||
    typeof quickLinks.showLabels !== 'boolean' ||
    typeof quickLinks.openInNewTab !== 'boolean' ||
    typeof quickLinks.faviconProxy !== 'boolean'
  ) {
    return false;
  }

  const validLat = weather.lat === null || isFiniteInRange(weather.lat, -90, 90);
  const validLon = weather.lon === null || isFiniteInRange(weather.lon, -180, 180);
  if (
    typeof weather.enabled !== 'boolean' ||
    (weather.unit !== 'C' && weather.unit !== 'F') ||
    typeof weather.city !== 'string' ||
    !validLat ||
    !validLon
  ) {
    return false;
  }

  if (
    typeof quotes.enabled !== 'boolean' ||
    (quotes.source !== 'curated' && quotes.source !== 'custom' && quotes.source !== 'url') ||
    typeof quotes.customQuotesText !== 'string' ||
    typeof quotes.remoteUrl !== 'string' ||
    (quotes.remoteUrl.trim() !== '' && isUnsafeUrlScheme(quotes.remoteUrl)) ||
    (quotes.rotation !== 'tab' && quotes.rotation !== 'hour' && quotes.rotation !== 'day') ||
    typeof quotes.showAuthor !== 'boolean'
  ) {
    return false;
  }

  if (
    typeof widgets.notesEnabled !== 'boolean' ||
    (widgets.webNotesEnabled !== undefined && typeof widgets.webNotesEnabled !== 'boolean') ||
    typeof widgets.pomodoroEnabled !== 'boolean' ||
    typeof widgets.quotesEnabled !== 'boolean'
  ) {
    return false;
  }

  if (
    typeof hub.shortcutVisible !== 'boolean' ||
    (hub.shortcutPosition !== 'bottom-left' && hub.shortcutPosition !== 'bottom-right')
  ) {
    return false;
  }

  if (value.cursor !== undefined && !isValidCursorSettings(value.cursor)) {
    return false;
  }

  return true;
}

export function migrateSettings(raw: unknown): AppSettings {
  if (isValidSettings(raw)) return raw;
  if (!isObject(raw)) return DEFAULT_SETTINGS;

  if (raw.version === 1) {
    const bg = isObject(raw.background) ? raw.background : {};
    const cl = isObject(raw.clock) ? raw.clock : {};
    const sr = isObject(raw.search) ? raw.search : {};
    const ql = isObject(raw.quickLinks) ? raw.quickLinks : {};
    const wt = isObject(raw.weather) ? raw.weather : {};
    const wd = isObject(raw.widgets) ? raw.widgets : {};
    const hb = isObject(raw.hub) ? raw.hub : {};

    const quotesEnabled =
      typeof wd.quotesEnabled === 'boolean' ? wd.quotesEnabled : DEFAULT_SETTINGS.quotes.enabled;

    const candidate: AppSettings = {
      ...DEFAULT_SETTINGS,
      locale:
        raw.locale === 'id' || raw.locale === 'en' || raw.locale === 'ar'
          ? raw.locale
          : DEFAULT_SETTINGS.locale,
      themeMode:
        raw.themeMode === 'auto' || raw.themeMode === 'light' || raw.themeMode === 'dark'
          ? raw.themeMode
          : DEFAULT_SETTINGS.themeMode,
      background: {
        ...DEFAULT_SETTINGS.background,
        kind:
          bg.kind === 'preset' || bg.kind === 'url' || bg.kind === 'local'
            ? bg.kind
            : DEFAULT_SETTINGS.background.kind,
        presetId:
          typeof bg.presetId === 'string' ? bg.presetId : DEFAULT_SETTINGS.background.presetId,
        customUrl:
          typeof bg.customUrl === 'string' && isSafeUrlList(bg.customUrl)
            ? bg.customUrl
            : '',
        blurPx: isFiniteInRange(bg.blurPx, 0, 24)
          ? bg.blurPx
          : DEFAULT_SETTINGS.background.blurPx,
        dimPercent: isFiniteInRange(bg.dimPercent, 0, 80)
          ? bg.dimPercent
          : DEFAULT_SETTINGS.background.dimPercent,
        localRevision: isFiniteInRange(bg.localRevision, 0, Number.MAX_SAFE_INTEGER)
          ? bg.localRevision
          : 0,
      },
      clock: {
        ...DEFAULT_SETTINGS.clock,
        style: cl.style === 'digital' || cl.style === 'analog' ? cl.style : 'digital',
        hour24: typeof cl.hour24 === 'boolean' ? cl.hour24 : true,
        showSeconds: typeof cl.showSeconds === 'boolean' ? cl.showSeconds : false,
        userName: typeof cl.userName === 'string' ? cl.userName : '',
      },
      search: {
        ...DEFAULT_SETTINGS.search,
        enabled: typeof sr.enabled === 'boolean' ? sr.enabled : true,
        engineId: typeof sr.engineId === 'string' ? sr.engineId : 'google',
        customUrlTemplate: typeof sr.customUrlTemplate === 'string' ? sr.customUrlTemplate : '',
        openInNewTab: typeof sr.openInNewTab === 'boolean' ? sr.openInNewTab : false,
      },
      quickLinks: {
        ...DEFAULT_SETTINGS.quickLinks,
        columns: isFiniteInRange(ql.columns, 4, 8) ? ql.columns : 4,
        faviconProxy: typeof ql.faviconProxy === 'boolean' ? ql.faviconProxy : false,
      },
      weather: {
        enabled: typeof wt.enabled === 'boolean' ? wt.enabled : true,
        unit: wt.unit === 'C' || wt.unit === 'F' ? wt.unit : 'C',
        city: typeof wt.city === 'string' ? wt.city : '',
        lat: wt.lat === null || isFiniteInRange(wt.lat, -90, 90) ? wt.lat : null,
        lon: wt.lon === null || isFiniteInRange(wt.lon, -180, 180) ? wt.lon : null,
      },
      quotes: {
        ...DEFAULT_SETTINGS.quotes,
        enabled: quotesEnabled,
      },
      widgets: {
        notesEnabled: typeof wd.notesEnabled === 'boolean' ? wd.notesEnabled : false,
        ...(typeof wd.webNotesEnabled === 'boolean' ? { webNotesEnabled: wd.webNotesEnabled } : {}),
        pomodoroEnabled: typeof wd.pomodoroEnabled === 'boolean' ? wd.pomodoroEnabled : false,
        quotesEnabled,
      },
      hub: {
        shortcutVisible: typeof hb.shortcutVisible === 'boolean' ? hb.shortcutVisible : true,
        shortcutPosition:
          hb.shortcutPosition === 'bottom-left' || hb.shortcutPosition === 'bottom-right'
            ? hb.shortcutPosition
            : 'bottom-left',
      },
      customCss: typeof raw.customCss === 'string' ? raw.customCss : '',
    };

    return isValidSettings(candidate) ? candidate : DEFAULT_SETTINGS;
  }

  return DEFAULT_SETTINGS;
}

function resolveDefaultChromeStorage(): ChromeStorageArea | undefined {
  const g = globalThis as { chrome?: { storage?: { local?: ChromeStorageArea } } };
  return g.chrome?.storage?.local;
}

export function createStorageAdapter(chromeStorage?: ChromeStorageArea): StorageAdapter {
  const area = arguments.length > 0 ? chromeStorage : resolveDefaultChromeStorage();

  return {
    async get<T>(
      key: string,
      fallback: T,
      validate?: (value: unknown) => value is T,
    ): Promise<T> {
      try {
        let rawValue: unknown;
        if (area) {
          const result = await area.get(key);
          rawValue = result?.[key];
        } else if (typeof window !== 'undefined' && window.localStorage) {
          const item = window.localStorage.getItem(key);
          if (item === null) return fallback;
          rawValue = JSON.parse(item);
        }

        if (rawValue === undefined) return fallback;
        if (validate && !validate(rawValue)) return fallback;
        return rawValue as T;
      } catch {
        return fallback;
      }
    },

    async set<T>(key: string, value: T): Promise<void> {
      try {
        if (area) {
          await area.set({ [key]: value });
          return;
        }
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(key, JSON.stringify(value));
        }
      } catch {
        // Ignore quota or serialization failures gracefully
      }
    },

    async remove(key: string): Promise<void> {
      try {
        if (area) {
          await area.remove(key);
          return;
        }
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem(key);
        }
      } catch {
        // Ignore storage removal failures
      }
    },
  };
}

export async function loadSettingsWithMigration(storage: StorageAdapter): Promise<AppSettings> {
  const v2Raw = await storage.get<unknown>(SETTINGS_STORAGE_KEY, undefined);
  if (isValidSettings(v2Raw)) {
    const cleanFavUrl = isSafeHttpUrl(v2Raw.tab.faviconUrl) ? v2Raw.tab.faviconUrl : '';
    let cleanRemoteUrl = isSafeHttpUrl(v2Raw.quotes.remoteUrl) ? v2Raw.quotes.remoteUrl : '';
    if (isQuranicQuotesUrl(cleanRemoteUrl)) {
      cleanRemoteUrl = getDefaultQuotesUrlForLocale(v2Raw.locale);
    }
    if (cleanFavUrl === v2Raw.tab.faviconUrl && cleanRemoteUrl === v2Raw.quotes.remoteUrl) {
      return v2Raw;
    }
    return {
      ...v2Raw,
      tab: { ...v2Raw.tab, faviconUrl: cleanFavUrl },
      quotes: { ...v2Raw.quotes, remoteUrl: cleanRemoteUrl },
    };
  }

  const v1Raw = await storage.get<unknown>(LEGACY_SETTINGS_KEY_V1, undefined);
  if (v1Raw !== undefined) {
    const migrated = migrateSettings(v1Raw);
    await storage.set(SETTINGS_STORAGE_KEY, migrated);
    return migrated;
  }

  return DEFAULT_SETTINGS;
}

export function syncPaintSnapshot(settings: AppSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const presetBg = PRESET_GRADIENTS[settings.background.presetId] ?? PRESET_GRADIENTS['ocean-calm'];
    const snapshot = {
      locale: settings.locale,
      themeMode: settings.themeMode,
      presetId: settings.background.presetId,
      presetBg,
      blurPx: settings.background.blurPx,
      dimPercent: settings.background.dimPercent,
      accentColor: settings.appearance.accentColor,
      tabTitle: settings.tab.title,
      faviconHref: resolveFaviconHref(settings.tab),
    };
    window.localStorage.setItem(PAINT_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage unavailability
  }
}
