import { detectDefaultLocale } from './i18n';
import type { AppSettings, ChromeStorageArea, StorageAdapter } from './types';

export const SETTINGS_STORAGE_KEY = 'czw_settings_v1';
export const PAINT_SNAPSHOT_KEY = 'czw_paint_v1';

export const PRESET_GRADIENTS: Record<string, string> = {
  'dawn-mist': 'linear-gradient(145deg, #2d3a5a 0%, #7d6b91 52%, #e8a87c 100%)',
  'ocean-calm': 'linear-gradient(145deg, #102542 0%, #1d4e78 52%, #4a7c9b 100%)',
  'alpine-dusk': 'linear-gradient(145deg, #1b2234 0%, #3d405b 50%, #81b29a 100%)',
  'starry-night': 'linear-gradient(145deg, #090d16 0%, #162447 55%, #1f4068 100%)',
  'forest-canopy': 'linear-gradient(145deg, #14281d 0%, #2d5a3f 54%, #6a994e 100%)',
  'warm-paper': 'linear-gradient(145deg, #ede4d4 0%, #dfd3be 55%, #c9b99b 100%)',
};

export const DEFAULT_SETTINGS: AppSettings = {
  version: 1,
  locale: detectDefaultLocale(),
  themeMode: 'auto',
  background: {
    kind: 'preset',
    presetId: 'ocean-calm',
    customUrl: '',
    blurPx: 6,
    dimPercent: 25,
  },
  clock: {
    style: 'digital',
    hour24: true,
    showSeconds: false,
    userName: '',
  },
  search: {
    enabled: true,
    engineId: 'google',
    customUrlTemplate: '',
    openInNewTab: false,
  },
  quickLinks: {
    columns: 4,
    faviconProxy: false,
  },
  weather: {
    enabled: true,
    unit: 'C',
    city: '',
    lat: null,
    lon: null,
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

export function isValidSettings(value: unknown): value is AppSettings {
  if (!isObject(value) || value.version !== 1) return false;
  if (value.locale !== 'id' && value.locale !== 'en') return false;
  if (value.themeMode !== 'auto' && value.themeMode !== 'light' && value.themeMode !== 'dark') {
    return false;
  }

  const { background, clock, search, quickLinks, weather, widgets, hub, customCss } = value;
  if (!isObject(background) || !isObject(clock) || !isObject(search) || !isObject(quickLinks)) {
    return false;
  }
  if (!isObject(weather) || !isObject(widgets) || !isObject(hub) || typeof customCss !== 'string') {
    return false;
  }

  if (
    (background.kind !== 'preset' && background.kind !== 'url' && background.kind !== 'local') ||
    typeof background.presetId !== 'string' ||
    typeof background.customUrl !== 'string' ||
    !isFiniteInRange(background.blurPx, 0, 24) ||
    !isFiniteInRange(background.dimPercent, 0, 80) ||
    (background.localRevision !== undefined && !isFiniteInRange(background.localRevision, 0, Number.MAX_SAFE_INTEGER))
  ) {
    return false;
  }
  if (background.customUrl.trim() !== '' && !isSafeHttpUrl(background.customUrl)) {
    return false;
  }

  if (
    (clock.style !== 'digital' && clock.style !== 'analog') ||
    typeof clock.hour24 !== 'boolean' ||
    typeof clock.showSeconds !== 'boolean' ||
    typeof clock.userName !== 'string'
  ) {
    return false;
  }

  if (
    typeof search.enabled !== 'boolean' ||
    typeof search.engineId !== 'string' ||
    typeof search.customUrlTemplate !== 'string' ||
    typeof search.openInNewTab !== 'boolean'
  ) {
    return false;
  }

  if (!isFiniteInRange(quickLinks.columns, 4, 8) || typeof quickLinks.faviconProxy !== 'boolean') {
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
    typeof widgets.notesEnabled !== 'boolean' ||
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

  return true;
}

function resolveDefaultChromeStorage(): ChromeStorageArea | undefined {
  const g = globalThis as { chrome?: { storage?: { local?: ChromeStorageArea } } };
  return g.chrome?.storage?.local;
}

export function createStorageAdapter(
  chromeStorage?: ChromeStorageArea,
): StorageAdapter {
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

export function syncPaintSnapshot(settings: AppSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const presetBg = PRESET_GRADIENTS[settings.background.presetId] ?? PRESET_GRADIENTS['ocean-calm'];
    const snapshot = {
      themeMode: settings.themeMode,
      presetId: settings.background.presetId,
      presetBg,
      blurPx: settings.background.blurPx,
      dimPercent: settings.background.dimPercent,
    };
    window.localStorage.setItem(PAINT_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage unavailability
  }
}
