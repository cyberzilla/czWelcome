export type Locale = 'id' | 'en';

export type ThemeMode = 'auto' | 'light' | 'dark';

export interface AppSettings {
  version: 1;
  locale: Locale;
  themeMode: ThemeMode;
  background: {
    kind: 'preset' | 'url' | 'local';
    presetId: string;
    customUrl: string;
    blurPx: number;
    dimPercent: number;
    localRevision?: number;
  };
  clock: {
    style: 'digital' | 'analog';
    hour24: boolean;
    showSeconds: boolean;
    userName: string;
  };
  search: {
    enabled: boolean;
    engineId: string;
    customUrlTemplate: string;
    openInNewTab: boolean;
  };
  quickLinks: {
    columns: number;
    faviconProxy: boolean;
  };
  weather: {
    enabled: boolean;
    unit: 'C' | 'F';
    city: string;
    lat: number | null;
    lon: number | null;
  };
  widgets: {
    notesEnabled: boolean;
    pomodoroEnabled: boolean;
    quotesEnabled: boolean;
  };
  hub: {
    shortcutVisible: boolean;
    shortcutPosition: 'bottom-left' | 'bottom-right';
  };
  customCss: string;
}

export interface ChromeStorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface StorageAdapter {
  get<T>(key: string, fallback: T, validate?: (value: unknown) => value is T): Promise<T>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}
