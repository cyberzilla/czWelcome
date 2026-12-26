import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import {
  IconClock,
  IconClose,
  IconCloud,
  IconExternalLink,
  IconGitHub,
  IconGrid,
  IconImage,
  IconPalette,
  IconQuote,
  IconRefresh,
  IconSliders,
} from '../../components/Icons';
import {
  APP_VERSION,
  GITHUB_RELEASE_TAG_URL,
  GITHUB_REPO_SLUG,
  GITHUB_REPO_URL,
} from '../../core/appInfo';
import { t } from '../../core/i18n';
import { clearWallpaperBlob, saveWallpaperBlob } from '../../core/mediaDb';
import {
  DEFAULT_CURSOR_SETTINGS,
  createStorageAdapter,
  normalizeCursorSettings,
} from '../../core/storage';
import { getDefaultQuotesUrlForLocale } from '../../core/types';
import type {
  AppSettings,
  BackgroundRotation,
  CursorEffectStyle,
  CursorPetCoat,
  CursorSettings,
  CursorSvgPreset,
  FontPresetId,
  Locale,
  QuoteRotation,
  UnsplashCollection,
} from '../../core/types';
import {
  CURSOR_PET_COATS,
  CURSOR_STYLE_OPTIONS,
  CURSOR_SVG_PRESETS,
  buildCursorSvgAsset,
  resolveCursorColor,
} from '../effects/cursorStyles';
import { BACKGROUND_PRESETS } from '../backgrounds/presets';
import type { QuickLink } from '../quickLinks';
import { SEARCH_ENGINES } from '../searchEngines';
import { clearWeatherCache, searchCities } from '../weather/weatherService';
import type { GeoCityResult } from '../weather/weatherService';
import {
  fetchQuotesFromUrl,
  getEffectiveQuotesUrl,
  isQuranicQuotesUrl,
} from '../widgets/quotesService';
import { exportBackupJson, parseBackupJson } from './backup';
import { applyCustomCss } from './customCss';
import {
  createDefaultGoogleDriveUiState,
  formatSyncStatusText,
  getAccountDisplayName,
  getAccountInitials,
  isSafeAvatarSrc,
  parseGoogleOAuthClientConfig,
} from '../sync/driveSync';
import type { DriveActionResult, DriveSyncMode, GoogleDriveUiState } from '../sync/driveSync';

export type SettingsTab =
  | 'appearance'
  | 'background'
  | 'clockTab'
  | 'linksSearch'
  | 'quotesWidgets'
  | 'gamesBackup';

export interface SettingsDrawerProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: AppSettings;
  links: QuickLink[];
  notesCount?: number;
  masterPasswordSet?: boolean;
  onUpdateSettings: (next: AppSettings) => void;
  onImportBackup: (settings: AppSettings, links: QuickLink[]) => void;
  onResetDefaults?: () => void;
  onOpenNotesList?: () => void;
  onOpenNotesSecurity?: () => void;
  driveState?: GoogleDriveUiState;
  onConnectDrive?: () => void;
  onDisconnectDrive?: () => void;
  onSyncDriveNow?: (mode?: DriveSyncMode) => void;
  onSetDriveAutoSync?: (autoSync: boolean) => void;
  onDeleteDriveBackup?: () => void;
  onSaveDriveConfig?: (rawConfig: unknown, proxyUrl?: string) => Promise<DriveActionResult | void>;
  onClearDriveConfig?: () => Promise<DriveActionResult | void>;
  onRefreshWeather?: () => void;
  onClose: () => void;
}

function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="cz-settings-section">
      <h3 className="cz-section-title">{title}</h3>
      <div className="cz-section-items">{children}</div>
    </section>
  );
}

export function SettingsDrawer({
  open,
  initialTab = 'appearance',
  settings,
  links,
  notesCount = 0,
  masterPasswordSet = false,
  onUpdateSettings,
  onImportBackup,
  onResetDefaults,
  onOpenNotesList,
  onOpenNotesSecurity,
  driveState,
  onConnectDrive,
  onDisconnectDrive,
  onSyncDriveNow,
  onSetDriveAutoSync,
  onDeleteDriveBackup,
  onSaveDriveConfig,
  onClearDriveConfig,
  onRefreshWeather,
  onClose,
}: SettingsDrawerProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [cityQuery, setCityQuery] = useState(settings.weather.city);
  const [cityResults, setCityResults] = useState<GeoCityResult[]>([]);
  const [cityStatus, setCityStatus] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [quoteTestMsg, setQuoteTestMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [quoteTesting, setQuoteTesting] = useState(false);
  const [cssInvalid, setCssInvalid] = useState(false);
  const [driveAvatarFailed, setDriveAvatarFailed] = useState(false);
  const [driveSetupOpen, setDriveSetupOpen] = useState(false);
  const [driveJsonInput, setDriveJsonInput] = useState('');
  const [driveProxyInput, setDriveProxyInput] = useState('');
  const [driveConfigNotice, setDriveConfigNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [redirectCopied, setRedirectCopied] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const driveSecretInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setBackupNotice(null);
      setQuoteTestMsg(null);
      setDriveConfigNotice(null);
      setRedirectCopied(false);
      setCityStatus(null);
      setCityQuery(settings.weather.city);
      requestAnimationFrame(() => {
        drawerRef.current?.focus();
      });
    }
  }, [open, initialTab, settings.weather.city]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const effectiveCursor = normalizeCursorSettings(settings.cursor ?? DEFAULT_CURSOR_SETTINGS);
  const patchCursor = (updater: (cur: CursorSettings) => CursorSettings) => {
    patch((p) => ({
      ...p,
      cursor: updater(normalizeCursorSettings(p.cursor ?? DEFAULT_CURSOR_SETTINGS)),
    }));
  };
  const resolvedCursorColor = resolveCursorColor(effectiveCursor, settings.appearance.accentColor);
  const cursorSvgPreview =
    effectiveCursor.style === 'svg-pointer'
      ? buildCursorSvgAsset(
          effectiveCursor.svgPreset,
          resolvedCursorColor,
          effectiveCursor.size,
          'dark',
        )
      : null;
  const effectiveDriveState = driveState ?? createDefaultGoogleDriveUiState();
  const driveAccount = effectiveDriveState.account;
  const rawDriveAvatar = driveAccount?.avatarDataUrl || driveAccount?.picture || '';
  const driveAvatarSrc = isSafeAvatarSrc(rawDriveAvatar) ? rawDriveAvatar : '';
  const isDriveSyncing = effectiveDriveState.status === 'syncing';

  useEffect(() => {
    setDriveAvatarFailed(false);
  }, [driveAvatarSrc]);

  if (!open) return null;

  const loc = settings.locale;

  const patch = (updater: (prev: AppSettings) => AppSettings) => {
    onUpdateSettings(updater(settings));
  };

  const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await saveWallpaperBlob(file);
    patch((prev) => ({
      ...prev,
      background: {
        ...prev.background,
        kind: 'local',
        localRevision: (prev.background.localRevision ?? 0) + 1,
      },
    }));
  };

  const handleClearPhoto = async () => {
    await clearWallpaperBlob();
    patch((prev) => ({
      ...prev,
      background: { ...prev.background, kind: 'preset' },
    }));
  };

  const handleCitySearch = async () => {
    setCityStatus(loc === 'id' ? 'Mencari kota...' : loc === 'ar' ? 'جارٍ البحث عن المدينة...' : 'Searching cities...');
    const results = await searchCities(cityQuery);
    setCityResults(results);
    setCityStatus(
      results.length === 0
        ? loc === 'id'
          ? 'Kota tidak ditemukan.'
          : loc === 'ar'
            ? 'لم يتم العثور على مدن مطابقة.'
            : 'No matching cities found.'
        : null,
    );
  };

  const handleTestQuotesUrl = async () => {
    setQuoteTesting(true);
    setQuoteTestMsg({
      kind: 'ok',
      text: loc === 'id' ? 'Memuat kutipan...' : loc === 'ar' ? 'جارٍ تحميل الاقتباسات...' : 'Loading quotes...',
    });
    const res = await fetchQuotesFromUrl(
      getEffectiveQuotesUrl(settings.quotes, loc),
      createStorageAdapter(),
      undefined,
      loc,
    );
    setQuoteTesting(false);
    if (res.ok) {
      setQuoteTestMsg({
        kind: 'ok',
        text:
          loc === 'id'
            ? `Berhasil memuat ${res.quotes.length} kutipan.`
            : loc === 'ar'
              ? `تم تحميل ${res.quotes.length} اقتباسًا بنجاح.`
              : `Loaded ${res.quotes.length} quotes.`,
      });
    } else {
      setQuoteTestMsg({
        kind: 'err',
        text:
          loc === 'id'
            ? 'Gagal memuat URL kutipan.'
            : loc === 'ar'
              ? 'تعذر تحميل الاقتباسات من الرابط.'
              : res.error,
      });
    }
  };

  const handleExport = () => {
    const sanitized: AppSettings = {
      ...settings,
      background: { ...settings.background, unsplashAccessKey: '' },
    };
    const json = exportBackupJson(sanitized, links);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'czgreeting-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const res = parseBackupJson(raw);
      if (res.ok) {
        onImportBackup(res.settings, res.links);
        setBackupNotice({ kind: 'ok', text: t(loc, 'settings.backupSuccess') });
      } else {
        setBackupNotice({ kind: 'err', text: t(loc, 'settings.backupError') });
      }
    } catch {
      setBackupNotice({ kind: 'err', text: t(loc, 'settings.backupError') });
    }
  };

  const handleCopyRedirectUri = async () => {
    const uri = effectiveDriveState.redirectUri;
    if (!uri) return;
    try {
      await navigator.clipboard?.writeText(uri);
      setRedirectCopied(true);
      window.setTimeout(() => setRedirectCopied(false), 1800);
    } catch {
      setRedirectCopied(false);
    }
  };

  const applyDriveConfigPayload = async (rawObj: unknown, proxyOverride?: string) => {
    if (!onSaveDriveConfig) return;
    const parsed = parseGoogleOAuthClientConfig(rawObj);
    if (!parsed) {
      setDriveConfigNotice({ kind: 'err', text: t(loc, 'sync.configInvalid') });
      return;
    }
    const trimmedProxy = (proxyOverride ?? '').trim();
    if (trimmedProxy) {
      try {
        if (new URL(trimmedProxy).protocol !== 'https:') {
          setDriveConfigNotice({ kind: 'err', text: t(loc, 'sync.proxyInvalid') });
          return;
        }
      } catch {
        setDriveConfigNotice({ kind: 'err', text: t(loc, 'sync.proxyInvalid') });
        return;
      }
    }
    const res = await onSaveDriveConfig(rawObj, trimmedProxy || undefined);
    if (res && !res.ok) {
      setDriveConfigNotice({ kind: 'err', text: res.error || t(loc, 'sync.configInvalid') });
      return;
    }
    setDriveJsonInput('');
    setDriveProxyInput('');
    setDriveConfigNotice({ kind: 'ok', text: t(loc, 'sync.configSaved') });
  };

  const handleImportDriveSecretFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const rawObj = JSON.parse(text) as unknown;
      await applyDriveConfigPayload(rawObj, driveProxyInput);
    } catch {
      setDriveConfigNotice({ kind: 'err', text: t(loc, 'sync.configInvalid') });
    }
  };

  const handleSaveDriveJsonConfig = async () => {
    const raw = driveJsonInput.trim();
    if (!raw) {
      setDriveConfigNotice({ kind: 'err', text: t(loc, 'sync.configInvalid') });
      return;
    }
    let parsedInput: unknown;
    try {
      parsedInput = JSON.parse(raw);
    } catch {
      parsedInput = { client_id: raw };
    }
    await applyDriveConfigPayload(parsedInput, driveProxyInput);
  };

  const handleClearDriveCustomConfig = async () => {
    if (!onClearDriveConfig) return;
    await onClearDriveConfig();
    setDriveJsonInput('');
    setDriveProxyInput('');
    setDriveConfigNotice({ kind: 'ok', text: t(loc, 'sync.configCleared') });
  };

  const driveSourceLabel =
    effectiveDriveState.configSource === 'custom'
      ? t(loc, 'sync.sourceCustom')
      : effectiveDriveState.configSource === 'file'
        ? t(loc, 'sync.sourceFile')
        : effectiveDriveState.configSource === 'manifest'
          ? t(loc, 'sync.sourceManifest')
          : effectiveDriveState.configAvailable
            ? t(loc, 'sync.sourceFile')
            : t(loc, 'sync.sourceNone');
  const showDriveSetup = driveSetupOpen || effectiveDriveState.configAvailable === false;

  return (
    <div className="cz-drawer-backdrop" onClick={onClose}>
      <aside
        ref={drawerRef}
        tabIndex={-1}
        className="cz-settings-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t(loc, 'settings.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="cz-drawer-header">
          <div className="cz-drawer-heading">
            <h2>{t(loc, 'settings.title')}</h2>
            <div className="cz-drawer-meta">
              <span className="cz-drawer-subtitle">
                {loc === 'id' ? 'Kustomisasi real-time' : loc === 'ar' ? 'تخصيص فوري' : 'Live customization'}
              </span>
              <a
                className="cz-version-chip"
                href={GITHUB_RELEASE_TAG_URL}
                target="_blank"
                rel="noopener noreferrer"
                title={t(loc, 'settings.version')}
              >
                v{APP_VERSION}
              </a>
            </div>
          </div>
          <div className="cz-drawer-actions">
            <a
              className="cz-btn-ghost cz-drawer-close"
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t(loc, 'settings.github')}
              title={GITHUB_REPO_SLUG}
            >
              <IconGitHub size={16} />
            </a>
            <button
              type="button"
              className="cz-btn-ghost cz-drawer-close"
              onClick={onClose}
              aria-label={t(loc, 'settings.close')}
            >
              <IconClose size={16} />
            </button>
          </div>
        </header>

        <nav className="cz-drawer-tabs" aria-label="Settings sections">
          {(
            [
              ['appearance', 'settings.tab.appearance', IconPalette],
              ['background', 'settings.tab.background', IconImage],
              ['clockTab', 'settings.tab.clockTab', IconClock],
              ['linksSearch', 'settings.tab.linksSearch', IconGrid],
              ['quotesWidgets', 'settings.tab.quotesWidgets', IconQuote],
              ['gamesBackup', 'settings.tab.gamesBackup', IconSliders],
            ] as const
          ).map(([id, labelKey, TabIcon]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'is-active' : ''}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              <TabIcon size={14} />
              <span>{t(loc, labelKey)}</span>
            </button>
          ))}
        </nav>

        <div className="cz-drawer-body">
          {tab === 'appearance' && (
            <div className="cz-settings-group">
              <SettingsSection title={t(loc, 'settings.section.interface')}>
                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.language')}</span>
                  <select
                    value={settings.locale}
                    onChange={(e) => {
                      const nextLocale = e.target.value as Locale;
                      patch((p) => ({
                        ...p,
                        locale: nextLocale,
                        quotes:
                          !p.quotes.remoteUrl.trim() || isQuranicQuotesUrl(p.quotes.remoteUrl)
                            ? {
                                ...p.quotes,
                                remoteUrl: getDefaultQuotesUrlForLocale(nextLocale),
                              }
                            : p.quotes,
                      }));
                    }}
                  >
                    <option value="id">Bahasa Indonesia</option>
                    <option value="en">English</option>
                    <option value="ar">العربية</option>
                  </select>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.themeMode')}</span>
                  <select
                    value={settings.themeMode}
                    onChange={(e) =>
                      patch((p) => ({ ...p, themeMode: e.target.value as AppSettings['themeMode'] }))
                    }
                  >
                    <option value="auto">{t(loc, 'settings.theme.auto')}</option>
                    <option value="light">{t(loc, 'settings.theme.light')}</option>
                    <option value="dark">{t(loc, 'settings.theme.dark')}</option>
                  </select>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.accentColor')}</span>
                  <input
                    type="color"
                    value={settings.appearance.accentColor}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: { ...p.appearance, accentColor: e.target.value },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.appearance.animationsEnabled}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: { ...p.appearance, animationsEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.animationsEnabled')}</span>
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.appearance.hideSettingsButton}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: { ...p.appearance, hideSettingsButton: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.hideGear')}</span>
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.typography')}>
                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.fontPreset')}</span>
                  <select
                    value={settings.appearance.fontPreset}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: {
                          ...p.appearance,
                          fontPreset: e.target.value as FontPresetId,
                        },
                      }))
                    }
                  >
                    <option value="sans">Modern Sans</option>
                    <option value="editorial">Editorial Serif</option>
                    <option value="rounded">Playful Rounded</option>
                    <option value="mono">Tabular Mono</option>
                    <option value="custom">Custom Font</option>
                  </select>
                </label>

                {settings.appearance.fontPreset === 'custom' && (
                  <label className="cz-setting-stack">
                    <span>{t(loc, 'settings.customFont')}</span>
                    <input
                      type="text"
                      value={settings.appearance.customFontFamily}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          appearance: { ...p.appearance, customFontFamily: e.target.value },
                        }))
                      }
                      placeholder="Georgia, serif"
                    />
                  </label>
                )}

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.textShadow')} ({settings.appearance.textShadow}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={settings.appearance.textShadow}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: { ...p.appearance, textShadow: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.cursor')}>
                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.cursorStyle')}</span>
                  <select
                    value={effectiveCursor.style}
                    onChange={(e) =>
                      patchCursor((c) => ({
                        ...c,
                        style: e.target.value as CursorEffectStyle,
                      }))
                    }
                  >
                    {CURSOR_STYLE_OPTIONS.map((styleId) => (
                      <option key={styleId} value={styleId}>
                        {t(loc, `settings.cursorStyle.${styleId}`)}
                      </option>
                    ))}
                  </select>
                </label>

                {effectiveCursor.style !== 'default' && (
                  <>
                    {effectiveCursor.style === 'text-flag' && (
                      <label className="cz-setting-stack">
                        <span>{t(loc, 'settings.cursorFlagText')}</span>
                        <input
                          type="text"
                          maxLength={40}
                          value={effectiveCursor.flagText ?? 'czGreeting'}
                          onChange={(e) =>
                            patchCursor((c) => ({
                              ...c,
                              flagText: e.target.value,
                            }))
                          }
                          placeholder="czGreeting"
                        />
                      </label>
                    )}

                    {effectiveCursor.style === 'svg-pointer' && (
                      <div className="cz-setting-row">
                        <span>{t(loc, 'settings.cursorSvgPreset')}</span>
                        <div className="cz-cursor-preset-wrap">
                          {cursorSvgPreview && (
                            <span
                              className="cz-cursor-svg-preview"
                              aria-hidden="true"
                              title={t(loc, `settings.cursorSvg.${effectiveCursor.svgPreset}`)}
                            >
                              <img src={cursorSvgPreview.dataUrl} alt="" />
                            </span>
                          )}
                          <select
                            aria-label={t(loc, 'settings.cursorSvgPreset')}
                            value={effectiveCursor.svgPreset}
                            onChange={(e) =>
                              patchCursor((c) => ({
                                ...c,
                                svgPreset: e.target.value as CursorSvgPreset,
                              }))
                            }
                          >
                            {CURSOR_SVG_PRESETS.map((presetId) => (
                              <option key={presetId} value={presetId}>
                                {t(loc, `settings.cursorSvg.${presetId}`)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}

                    {effectiveCursor.style === 'cat-companion' && (
                      <label className="cz-setting-row">
                        <span>{t(loc, 'settings.cursorPetCoat')}</span>
                        <select
                          value={effectiveCursor.petCoat ?? 'black'}
                          onChange={(e) =>
                            patchCursor((c) => ({
                              ...c,
                              petCoat: e.target.value as CursorPetCoat,
                            }))
                          }
                        >
                          {CURSOR_PET_COATS.map((coatId) => (
                            <option key={coatId} value={coatId}>
                              {t(loc, `settings.cursorCoat.${coatId}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="cz-setting-row">
                      <span>{t(loc, 'settings.cursorColorMode')}</span>
                      <select
                        value={effectiveCursor.colorMode}
                        onChange={(e) =>
                          patchCursor((c) => ({
                            ...c,
                            colorMode: e.target.value as CursorSettings['colorMode'],
                          }))
                        }
                      >
                        <option value="accent">{t(loc, 'settings.cursorColor.accent')}</option>
                        <option value="custom">{t(loc, 'settings.cursorColor.custom')}</option>
                      </select>
                    </label>

                    {effectiveCursor.colorMode === 'custom' && (
                      <label className="cz-setting-row">
                        <span>{t(loc, 'settings.cursorCustomColor')}</span>
                        <input
                          type="color"
                          value={effectiveCursor.customColor}
                          onChange={(e) =>
                            patchCursor((c) => ({
                              ...c,
                              customColor: e.target.value,
                            }))
                          }
                        />
                      </label>
                    )}

                    <label className="cz-setting-row">
                      <span>{t(loc, 'settings.cursorSize')} ({effectiveCursor.size}%)</span>
                      <input
                        type="range"
                        min={60}
                        max={200}
                        step={5}
                        value={effectiveCursor.size}
                        onChange={(e) =>
                          patchCursor((c) => ({
                            ...c,
                            size: Number(e.target.value),
                          }))
                        }
                      />
                    </label>

                    {effectiveCursor.style !== 'svg-pointer' &&
                      effectiveCursor.style !== 'cat-companion' && (
                      <label className="cz-setting-row">
                        <span>{t(loc, 'settings.cursorIntensity')} ({effectiveCursor.intensity}%)</span>
                        <input
                          type="range"
                          min={20}
                          max={100}
                          step={5}
                          value={effectiveCursor.intensity}
                          onChange={(e) =>
                            patchCursor((c) => ({
                              ...c,
                              intensity: Number(e.target.value),
                            }))
                          }
                        />
                      </label>
                    )}

                    {effectiveCursor.style !== 'ripple' && (
                      <label className="cz-setting-check">
                        <input
                          type="checkbox"
                          checked={effectiveCursor.clickRipple}
                          onChange={(e) =>
                            patchCursor((c) => ({
                              ...c,
                              clickRipple: e.target.checked,
                            }))
                          }
                        />
                        <span>{t(loc, 'settings.cursorClickRipple')}</span>
                      </label>
                    )}

                    <label className="cz-setting-check">
                      <input
                        type="checkbox"
                        checked={effectiveCursor.applyOnWebsites}
                        onChange={(e) =>
                          patchCursor((c) => ({
                            ...c,
                            applyOnWebsites: e.target.checked,
                          }))
                        }
                      />
                      <span>{t(loc, 'settings.cursorApplyWebsites')}</span>
                    </label>
                    <p className="cz-setting-hint">{t(loc, 'settings.cursorApplyWebsitesHint')}</p>
                  </>
                )}
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.glassLayout')}>
                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.glassOpacity')} ({settings.appearance.glassOpacity}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={90}
                    value={settings.appearance.glassOpacity}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: { ...p.appearance, glassOpacity: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.glassBlur')} ({settings.appearance.glassBlur}px)</span>
                  <input
                    type="range"
                    min={0}
                    max={32}
                    value={settings.appearance.glassBlur}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: { ...p.appearance, glassBlur: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.maxWidth')} ({settings.layout.maxWidthPx}px)</span>
                  <input
                    type="range"
                    min={520}
                    max={1120}
                    step={20}
                    value={settings.layout.maxWidthPx}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        layout: { ...p.layout, maxWidthPx: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.verticalAlign')}</span>
                  <select
                    value={settings.layout.verticalAlign}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        layout: {
                          ...p.layout,
                          verticalAlign: e.target.value as AppSettings['layout']['verticalAlign'],
                        },
                      }))
                    }
                  >
                    <option value="top">{loc === 'id' ? 'Atas' : loc === 'ar' ? 'أعلى' : 'Top'}</option>
                    <option value="center">{loc === 'id' ? 'Tengah' : loc === 'ar' ? 'وسط' : 'Center'}</option>
                    <option value="bottom">{loc === 'id' ? 'Bawah' : loc === 'ar' ? 'أسفل' : 'Bottom'}</option>
                  </select>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.elementGap')} ({settings.layout.elementGapPx}px)</span>
                  <input
                    type="range"
                    min={8}
                    max={44}
                    value={settings.layout.elementGapPx}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        layout: { ...p.layout, elementGapPx: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.browserTab')}>
                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.tabTitle')}</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={settings.tab.title}
                    onChange={(e) =>
                      patch((p) => ({ ...p, tab: { ...p.tab, title: e.target.value } }))
                    }
                  />
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.faviconKind')}</span>
                  <select
                    value={settings.tab.faviconKind}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        tab: {
                          ...p.tab,
                          faviconKind: e.target.value as AppSettings['tab']['faviconKind'],
                        },
                      }))
                    }
                  >
                    <option value="default">Default</option>
                    <option value="emoji">Emoji</option>
                    <option value="url">Image URL</option>
                  </select>
                </label>

                {settings.tab.faviconKind === 'emoji' && (
                  <label className="cz-setting-row">
                    <span>{t(loc, 'settings.faviconEmoji')}</span>
                    <input
                      type="text"
                      maxLength={4}
                      value={settings.tab.faviconEmoji}
                      onChange={(e) =>
                        patch((p) => ({ ...p, tab: { ...p.tab, faviconEmoji: e.target.value } }))
                      }
                    />
                  </label>
                )}

                {settings.tab.faviconKind === 'url' && (
                  <label className="cz-setting-stack">
                    <span>{t(loc, 'settings.faviconUrl')}</span>
                    <input
                      type="url"
                      value={settings.tab.faviconUrl}
                      onChange={(e) =>
                        patch((p) => ({ ...p, tab: { ...p.tab, faviconUrl: e.target.value } }))
                      }
                      placeholder="https://example.com/icon.png"
                    />
                  </label>
                )}
              </SettingsSection>
            </div>
          )}

          {tab === 'background' && (
            <div className="cz-settings-group">
              <SettingsSection title={t(loc, 'settings.section.bgSource')}>
                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.bgSource')}</span>
                  <select
                    value={settings.background.kind}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        background: {
                          ...p.background,
                          kind: e.target.value as AppSettings['background']['kind'],
                        },
                      }))
                    }
                  >
                    <option value="unsplash">{t(loc, 'settings.bgUnsplash')}</option>
                    <option value="preset">{t(loc, 'settings.bgPreset')}</option>
                    <option value="url">{t(loc, 'settings.bgUrl')}</option>
                    <option value="local">{t(loc, 'settings.bgLocal')}</option>
                  </select>
                </label>

                {settings.background.kind === 'unsplash' && (
                  <>
                    <label className="cz-setting-row">
                      <span>{t(loc, 'settings.unsplashCollection')}</span>
                      <select
                        value={settings.background.unsplashCollection}
                        onChange={(e) =>
                          patch((p) => ({
                            ...p,
                            background: {
                              ...p.background,
                              unsplashCollection: e.target.value as UnsplashCollection,
                            },
                          }))
                        }
                      >
                        <option value="all">{t(loc, 'settings.unsplashCollectionAll')}</option>
                        <option value="nature">Nature</option>
                        <option value="minimal">Minimal</option>
                        <option value="mountains">Mountains</option>
                        <option value="ocean">Ocean</option>
                        <option value="night">Night Sky</option>
                        <option value="architecture">Architecture</option>
                      </select>
                    </label>

                    <label className="cz-setting-row">
                      <span>{t(loc, 'settings.unsplashRotation')}</span>
                      <select
                        value={settings.background.rotation}
                        onChange={(e) =>
                          patch((p) => ({
                            ...p,
                            background: {
                              ...p.background,
                              rotation: e.target.value as BackgroundRotation,
                            },
                          }))
                        }
                      >
                        <option value="tab">{loc === 'id' ? 'Setiap tab baru' : loc === 'ar' ? 'كل تبويب جديد' : 'Every new tab'}</option>
                        <option value="hour">{loc === 'id' ? 'Setiap jam' : loc === 'ar' ? 'كل ساعة' : 'Hourly'}</option>
                        <option value="day">{loc === 'id' ? 'Setiap hari' : loc === 'ar' ? 'يوميًا' : 'Daily'}</option>
                        <option value="pause">{loc === 'id' ? 'Tetap' : loc === 'ar' ? 'ثابت' : 'Paused'}</option>
                      </select>
                    </label>

                    <button
                      type="button"
                      className="cz-btn-secondary"
                      onClick={() =>
                        patch((p) => ({
                          ...p,
                          background: {
                            ...p.background,
                            unsplashIndex: p.background.unsplashIndex + 1,
                          },
                        }))
                      }
                    >
                      {t(loc, 'settings.bgRefresh')}
                    </button>

                    <label className="cz-setting-stack">
                      <span>{t(loc, 'settings.unsplashQuery')}</span>
                      <input
                        type="text"
                        value={settings.background.unsplashQuery}
                        onChange={(e) =>
                          patch((p) => ({
                            ...p,
                            background: { ...p.background, unsplashQuery: e.target.value },
                          }))
                        }
                        placeholder="misty forest, aurora..."
                      />
                    </label>

                    <label className="cz-setting-stack">
                      <span>{t(loc, 'settings.unsplashKey')}</span>
                      <input
                        type="password"
                        value={settings.background.unsplashAccessKey}
                        onChange={(e) =>
                          patch((p) => ({
                            ...p,
                            background: { ...p.background, unsplashAccessKey: e.target.value },
                          }))
                        }
                        placeholder="Client-ID..."
                      />
                    </label>
                    <p className="cz-setting-hint">{t(loc, 'settings.unsplashHint')}</p>
                  </>
                )}

                {settings.background.kind === 'preset' && (
                  <div className="cz-preset-grid">
                    {BACKGROUND_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        data-tone={preset.defaultTextTone}
                        className={`cz-preset-chip ${settings.background.presetId === preset.id ? 'is-active' : ''}`}
                        style={{ backgroundImage: preset.cssGradient }}
                        onClick={() =>
                          patch((p) => ({
                            ...p,
                            background: { ...p.background, kind: 'preset', presetId: preset.id },
                          }))
                        }
                      >
                        <span>{preset.name[loc]}</span>
                      </button>
                    ))}
                  </div>
                )}

                {settings.background.kind === 'url' && (
                  <label className="cz-setting-stack">
                    <span>{t(loc, 'settings.bgUrlsHint')}</span>
                    <textarea
                      rows={3}
                      value={settings.background.customUrl}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          background: { ...p.background, customUrl: e.target.value },
                        }))
                      }
                      placeholder="https://images.unsplash.com/..."
                    />
                  </label>
                )}

                {settings.background.kind === 'local' && (
                  <div className="cz-setting-stack">
                    <button
                      type="button"
                      className="cz-btn-secondary"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      {t(loc, 'settings.uploadPhoto')}
                    </button>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      className="cz-sr-only"
                      tabIndex={-1}
                      onChange={handlePhotoUpload}
                    />
                    <button type="button" className="cz-btn-ghost" onClick={handleClearPhoto}>
                      {t(loc, 'settings.clearPhoto')}
                    </button>
                  </div>
                )}
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.bgEffects')}>
                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.blur')} ({settings.background.blurPx}px)</span>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={settings.background.blurPx}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        background: { ...p.background, blurPx: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.dim')} ({settings.background.dimPercent}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={settings.background.dimPercent}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        background: { ...p.background, dimPercent: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.background.motionEnabled}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        background: { ...p.background, motionEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.bgMotion')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.bgParallax')} ({settings.background.parallaxStrength})</span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={settings.background.parallaxStrength}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        background: { ...p.background, parallaxStrength: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.background.showCredit}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        background: { ...p.background, showCredit: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.bgShowCredit')}</span>
                </label>
              </SettingsSection>
            </div>
          )}

          {tab === 'clockTab' && (
            <div className="cz-settings-group">
              <SettingsSection title={t(loc, 'settings.section.clock')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.clock.enabled}
                    onChange={(e) =>
                      patch((p) => ({ ...p, clock: { ...p.clock, enabled: e.target.checked } }))
                    }
                  />
                  <span>{t(loc, 'settings.clockEnabled')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.clockStyle')}</span>
                  <select
                    value={settings.clock.style}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        clock: {
                          ...p.clock,
                          style: e.target.value as 'digital' | 'analog',
                          showSeconds: e.target.value === 'analog' ? true : p.clock.showSeconds,
                        },
                      }))
                    }
                  >
                    <option value="digital">{t(loc, 'settings.clockDigital')}</option>
                    <option value="analog">{t(loc, 'settings.clockAnalog')}</option>
                  </select>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.clockScale')} ({Math.round(settings.appearance.clockScale * 100)}%)</span>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={settings.appearance.clockScale}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        appearance: { ...p.appearance, clockScale: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.clock.hour24}
                    onChange={(e) =>
                      patch((p) => ({ ...p, clock: { ...p.clock, hour24: e.target.checked } }))
                    }
                  />
                  <span>{t(loc, 'settings.hour24')}</span>
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.clock.showSeconds}
                    onChange={(e) =>
                      patch((p) => ({ ...p, clock: { ...p.clock, showSeconds: e.target.checked } }))
                    }
                  />
                  <span>{t(loc, 'settings.showSeconds')}</span>
                </label>

                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.timezone')}</span>
                  <input
                    type="text"
                    value={settings.clock.timezone}
                    onChange={(e) =>
                      patch((p) => ({ ...p, clock: { ...p.clock, timezone: e.target.value } }))
                    }
                    placeholder="Asia/Jakarta"
                  />
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.date')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.clock.showDate}
                    onChange={(e) =>
                      patch((p) => ({ ...p, clock: { ...p.clock, showDate: e.target.checked } }))
                    }
                  />
                  <span>{t(loc, 'settings.showDate')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.dateFormat')}</span>
                  <select
                    value={settings.clock.dateFormat}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        clock: {
                          ...p.clock,
                          dateFormat: e.target.value as AppSettings['clock']['dateFormat'],
                        },
                      }))
                    }
                  >
                    <option value="full">{loc === 'id' ? 'Lengkap' : loc === 'ar' ? 'كامل' : 'Full'}</option>
                    <option value="short">{loc === 'id' ? 'Ringkas' : loc === 'ar' ? 'مختصر' : 'Short'}</option>
                    <option value="numeric">{loc === 'id' ? 'Angka' : loc === 'ar' ? 'رقمي' : 'Numeric'}</option>
                  </select>
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.greeting')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.clock.showGreeting}
                    onChange={(e) =>
                      patch((p) => ({ ...p, clock: { ...p.clock, showGreeting: e.target.checked } }))
                    }
                  />
                  <span>{t(loc, 'settings.showGreeting')}</span>
                </label>

                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.userName')}</span>
                  <input
                    type="text"
                    value={settings.clock.userName}
                    onChange={(e) =>
                      patch((p) => ({ ...p, clock: { ...p.clock, userName: e.target.value } }))
                    }
                  />
                </label>

                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.customGreeting')}</span>
                  <input
                    type="text"
                    value={settings.clock.customGreeting}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        clock: { ...p.clock, customGreeting: e.target.value },
                      }))
                    }
                    placeholder="Welcome back"
                  />
                </label>
              </SettingsSection>
            </div>
          )}

          {tab === 'linksSearch' && (
            <div className="cz-settings-group">
              <SettingsSection title={t(loc, 'settings.section.search')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.search.enabled}
                    onChange={(e) =>
                      patch((p) => ({ ...p, search: { ...p.search, enabled: e.target.checked } }))
                    }
                  />
                  <span>{t(loc, 'settings.searchEnabled')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'search.engineLabel')}</span>
                  <select
                    value={settings.search.engineId}
                    onChange={(e) =>
                      patch((p) => ({ ...p, search: { ...p.search, engineId: e.target.value } }))
                    }
                  >
                    {SEARCH_ENGINES.map((eng) => (
                      <option key={eng.id} value={eng.id}>
                        {eng.label}
                      </option>
                    ))}
                    <option value="custom">{loc === 'id' ? 'Kustom' : loc === 'ar' ? 'مخصص' : 'Custom'}</option>
                  </select>
                </label>

                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.searchPlaceholder')}</span>
                  <input
                    type="text"
                    value={settings.search.placeholderOverride}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        search: { ...p.search, placeholderOverride: e.target.value },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.customSearchUrl')}</span>
                  <input
                    type="text"
                    value={settings.search.customUrlTemplate}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        search: { ...p.search, customUrlTemplate: e.target.value },
                      }))
                    }
                    placeholder="https://example.org/search?q=%s"
                  />
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.search.openInNewTab}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        search: { ...p.search, openInNewTab: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.searchNewTab')}</span>
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.quickLinks')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.quickLinks.enabled}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quickLinks: { ...p.quickLinks, enabled: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.quickLinksEnabled')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.quickLinksCols')} ({settings.quickLinks.columns})</span>
                  <input
                    type="range"
                    min={4}
                    max={8}
                    value={settings.quickLinks.columns}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quickLinks: { ...p.quickLinks, columns: Number(e.target.value) },
                      }))
                    }
                  />
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.quickLinksShape')}</span>
                  <select
                    value={settings.quickLinks.tileShape}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quickLinks: {
                          ...p.quickLinks,
                          tileShape: e.target.value as AppSettings['quickLinks']['tileShape'],
                        },
                      }))
                    }
                  >
                    <option value="squircle">Squircle</option>
                    <option value="circle">Circle</option>
                    <option value="rounded">Rounded</option>
                    <option value="square">Square</option>
                  </select>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.quickLinksSize')}</span>
                  <select
                    value={settings.quickLinks.tileSize}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quickLinks: {
                          ...p.quickLinks,
                          tileSize: e.target.value as AppSettings['quickLinks']['tileSize'],
                        },
                      }))
                    }
                  >
                    <option value="sm">Small</option>
                    <option value="md">Medium</option>
                    <option value="lg">Large</option>
                  </select>
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.quickLinks.showLabels}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quickLinks: { ...p.quickLinks, showLabels: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.quickLinksLabels')}</span>
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.quickLinks.openInNewTab}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quickLinks: { ...p.quickLinks, openInNewTab: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.quickLinksNewTab')}</span>
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.quickLinks.faviconProxy}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quickLinks: { ...p.quickLinks, faviconProxy: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.faviconProxy')}</span>
                </label>
              </SettingsSection>
            </div>
          )}

          {tab === 'quotesWidgets' && (
            <div className="cz-settings-group">
              <SettingsSection title={t(loc, 'settings.section.quotes')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.quotes.enabled}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quotes: { ...p.quotes, enabled: e.target.checked },
                        widgets: { ...p.widgets, quotesEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.quotesEnabled')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.quotesSource')}</span>
                  <select
                    value={settings.quotes.source}
                    onChange={(e) => {
                      const nextSource = e.target.value as AppSettings['quotes']['source'];
                      patch((p) => ({
                        ...p,
                        quotes: {
                          ...p.quotes,
                          source: nextSource,
                          remoteUrl:
                            nextSource === 'url' && !p.quotes.remoteUrl.trim()
                              ? getDefaultQuotesUrlForLocale(p.locale)
                              : p.quotes.remoteUrl,
                        },
                      }));
                    }}
                  >
                    <option value="curated">{t(loc, 'settings.quotesCurated')}</option>
                    <option value="custom">{t(loc, 'settings.quotesCustom')}</option>
                    <option value="url">{t(loc, 'settings.quotesUrl')}</option>
                  </select>
                </label>

                {settings.quotes.source === 'custom' && (
                  <label className="cz-setting-stack">
                    <span>{t(loc, 'settings.quotesCustomHint')}</span>
                    <textarea
                      rows={4}
                      value={settings.quotes.customQuotesText}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          quotes: { ...p.quotes, customQuotesText: e.target.value },
                        }))
                      }
                      placeholder="Stay curious | Alya"
                    />
                  </label>
                )}

                {settings.quotes.source === 'url' && (
                  <div className="cz-setting-stack">
                    <label className="cz-setting-stack">
                      <span>{t(loc, 'settings.quotesRemoteUrl')}</span>
                      <input
                        type="url"
                        value={settings.quotes.remoteUrl}
                        onChange={(e) =>
                          patch((p) => ({
                            ...p,
                            quotes: { ...p.quotes, remoteUrl: e.target.value },
                          }))
                        }
                        placeholder={getDefaultQuotesUrlForLocale(loc)}
                      />
                    </label>
                    <button
                      type="button"
                      className="cz-btn-secondary"
                      disabled={quoteTesting}
                      onClick={handleTestQuotesUrl}
                    >
                      {t(loc, 'settings.quotesTestUrl')}
                    </button>
                    {quoteTestMsg && (
                      <small className={quoteTestMsg.kind === 'ok' ? 'cz-notice-ok' : 'cz-field-error'}>
                        {quoteTestMsg.text}
                      </small>
                    )}
                  </div>
                )}

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.quotesRotation')}</span>
                  <select
                    value={settings.quotes.rotation}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quotes: { ...p.quotes, rotation: e.target.value as QuoteRotation },
                      }))
                    }
                  >
                    <option value="tab">{loc === 'id' ? 'Setiap tab baru' : loc === 'ar' ? 'كل تبويب جديد' : 'Every new tab'}</option>
                    <option value="hour">{loc === 'id' ? 'Setiap jam' : loc === 'ar' ? 'كل ساعة' : 'Hourly'}</option>
                    <option value="day">{loc === 'id' ? 'Setiap hari' : loc === 'ar' ? 'يوميًا' : 'Daily'}</option>
                  </select>
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.quotes.showAuthor}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        quotes: { ...p.quotes, showAuthor: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.quotesShowAuthor')}</span>
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.weather')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.weather.enabled}
                    onChange={(e) =>
                      patch((p) => ({ ...p, weather: { ...p.weather, enabled: e.target.checked } }))
                    }
                  />
                  <span>{t(loc, 'settings.weatherEnabled')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.weatherUnit')}</span>
                  <select
                    value={settings.weather.unit}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        weather: { ...p.weather, unit: e.target.value as 'C' | 'F' },
                      }))
                    }
                  >
                    <option value="C">°C</option>
                    <option value="F">°F</option>
                  </select>
                </label>

                <div className="cz-setting-stack">
                  <label htmlFor="cz-weather-city-input">{t(loc, 'settings.weatherCitySearch')}</label>
                  <div className="cz-inline-input">
                    <input
                      id="cz-weather-city-input"
                      type="text"
                      value={cityQuery}
                      onChange={(e) => setCityQuery(e.target.value)}
                      placeholder="Jakarta"
                    />
                    <button type="button" onClick={handleCitySearch}>
                      {t(loc, 'settings.weatherSearchBtn')}
                    </button>
                    {settings.weather.lat !== null && settings.weather.lon !== null && (
                      <button
                        type="button"
                        title={t(loc, 'settings.weatherRefresh')}
                        aria-label={t(loc, 'settings.weatherRefresh')}
                        onClick={() => {
                          void clearWeatherCache(createStorageAdapter());
                          onRefreshWeather?.();
                        }}
                      >
                        <IconRefresh size={14} />
                      </button>
                    )}
                  </div>
                  {settings.weather.city && settings.weather.lat !== null && settings.weather.lon !== null && (
                    <small>
                      {settings.weather.city} ({settings.weather.lat.toFixed(2)}, {settings.weather.lon.toFixed(2)})
                    </small>
                  )}
                  {cityStatus && <small role="status">{cityStatus}</small>}
                  {cityResults.length > 0 && (
                    <ul className="cz-city-results">
                      {cityResults.map((city) => (
                        <li key={`${city.name}-${city.lat}-${city.lon}`}>
                          <button
                            type="button"
                            onClick={() => {
                              void clearWeatherCache(createStorageAdapter());
                              patch((p) => ({
                                ...p,
                                weather: {
                                  ...p.weather,
                                  city: city.name,
                                  lat: city.lat,
                                  lon: city.lon,
                                },
                              }));
                              setCityQuery(city.name);
                              onRefreshWeather?.();
                              setCityResults([]);
                            }}
                          >
                            {city.name}
                            {city.region ? ` - ${city.region}` : ''}
                            {city.country ? `, ${city.country}` : ''}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.focusWidgets')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.widgets.notesEnabled}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        widgets: { ...p.widgets, notesEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.notesEnabled')}</span>
                </label>

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.widgets.webNotesEnabled !== false}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        widgets: { ...p.widgets, webNotesEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'notes.webNotesEnabled')}</span>
                </label>

                {(onOpenNotesList || onOpenNotesSecurity) && (
                  <div className="cz-backup-actions">
                    {onOpenNotesList && (
                      <button
                        type="button"
                        className="cz-btn-secondary"
                        onClick={() => {
                          onClose();
                          onOpenNotesList();
                        }}
                      >
                        {t(loc, 'notes.list')} ({notesCount})
                      </button>
                    )}
                    {onOpenNotesSecurity && (
                      <button
                        type="button"
                        className="cz-btn-secondary"
                        onClick={() => {
                          onClose();
                          onOpenNotesSecurity();
                        }}
                      >
                        {t(loc, 'notes.masterPassword')} ({masterPasswordSet ? t(loc, 'notes.masterSet') : t(loc, 'notes.masterNotSet')})
                      </button>
                    )}
                  </div>
                )}

                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.widgets.pomodoroEnabled}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        widgets: { ...p.widgets, pomodoroEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.pomodoroEnabled')}</span>
                </label>
              </SettingsSection>
            </div>
          )}

          {tab === 'gamesBackup' && (
            <div className="cz-settings-group">
              <SettingsSection title={t(loc, 'settings.section.games')}>
                <label className="cz-setting-check">
                  <input
                    type="checkbox"
                    checked={settings.hub.shortcutVisible}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        hub: { ...p.hub, shortcutVisible: e.target.checked },
                      }))
                    }
                  />
                  <span>{t(loc, 'settings.hubVisible')}</span>
                </label>

                <label className="cz-setting-row">
                  <span>{t(loc, 'settings.hubPosition')}</span>
                  <select
                    value={settings.hub.shortcutPosition}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        hub: {
                          ...p.hub,
                          shortcutPosition: e.target.value as 'bottom-left' | 'bottom-right',
                        },
                      }))
                    }
                  >
                    <option value="bottom-left">{loc === 'id' ? 'Kiri Bawah' : loc === 'ar' ? 'أسفل اليسار' : 'Bottom Left'}</option>
                    <option value="bottom-right">{loc === 'id' ? 'Kanan Bawah' : loc === 'ar' ? 'أسفل اليمين' : 'Bottom Right'}</option>
                  </select>
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.advancedCss')}>
                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.customCss')}</span>
                  <textarea
                    rows={4}
                    value={settings.customCss}
                    onChange={(e) => {
                      const nextCss = e.target.value;
                      setCssInvalid(!applyCustomCss(nextCss));
                      patch((p) => ({ ...p, customCss: nextCss }));
                    }}
                    placeholder=".cz-clock-digits { letter-spacing: -0.04em; }"
                  />
                  {cssInvalid && <small className="cz-field-error">{t(loc, 'settings.customCssError')}</small>}
                </label>
              </SettingsSection>

              <SettingsSection title={t(loc, 'sync.title')}>
                <div className="cz-drive-card">
                  <div className="cz-drive-account-row">
                    <span className="cz-drive-avatar" aria-hidden="true">
                      {driveAvatarSrc && !driveAvatarFailed ? (
                        <img
                          src={driveAvatarSrc}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={() => setDriveAvatarFailed(true)}
                        />
                      ) : effectiveDriveState.connected ? (
                        <span className="cz-drive-initials">
                          {getAccountInitials(driveAccount)}
                        </span>
                      ) : (
                        <IconCloud size={17} />
                      )}
                    </span>

                    <div className="cz-drive-copy">
                      <strong>
                        {effectiveDriveState.connected
                          ? getAccountDisplayName(driveAccount)
                          : t(loc, 'sync.notConnected')}
                      </strong>
                      {effectiveDriveState.connected &&
                        driveAccount?.email &&
                        driveAccount.email !== getAccountDisplayName(driveAccount) && (
                          <small>{driveAccount.email}</small>
                        )}
                      <small className={`cz-drive-status is-${effectiveDriveState.connected ? effectiveDriveState.status : 'offline'}`}>
                        {formatSyncStatusText(effectiveDriveState, loc)}
                      </small>
                    </div>

                    {effectiveDriveState.connected && onDisconnectDrive && (
                      <button
                        type="button"
                        className="cz-btn-ghost cz-drive-disconnect"
                        disabled={isDriveSyncing}
                        onClick={onDisconnectDrive}
                      >
                        {t(loc, 'sync.disconnect')}
                      </button>
                    )}
                  </div>

                  {!effectiveDriveState.connected ? (
                    <>
                      <p className="cz-setting-hint">{t(loc, 'sync.signedOutHint')}</p>
                      {effectiveDriveState.lastError && (
                        <p className="cz-field-error">{effectiveDriveState.lastError}</p>
                      )}
                      {onConnectDrive && (
                        <button
                          type="button"
                          className="cz-btn-primary"
                          disabled={isDriveSyncing || effectiveDriveState.configAvailable === false}
                          onClick={onConnectDrive}
                        >
                          <IconCloud size={15} />
                          <span>
                            {isDriveSyncing ? t(loc, 'sync.connecting') : t(loc, 'sync.connect')}
                          </span>
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {effectiveDriveState.status === 'error' && effectiveDriveState.lastError && (
                        <p className="cz-field-error">{effectiveDriveState.lastError}</p>
                      )}
                      {typeof effectiveDriveState.notesCount === 'number' && (
                        <p className="cz-setting-hint">
                          {t(loc, 'sync.summary', { notes: effectiveDriveState.notesCount })}
                        </p>
                      )}
                      {onSetDriveAutoSync && (
                        <label className="cz-setting-check">
                          <input
                            type="checkbox"
                            checked={effectiveDriveState.autoSync}
                            onChange={(e) => onSetDriveAutoSync(e.target.checked)}
                          />
                          <span>{t(loc, 'sync.autoSync')}</span>
                        </label>
                      )}
                      {onSyncDriveNow && (
                        <div className="cz-backup-actions">
                          <button
                            type="button"
                            className="cz-btn-primary"
                            disabled={isDriveSyncing}
                            onClick={() => onSyncDriveNow('merge')}
                          >
                            <IconRefresh size={14} className={isDriveSyncing ? 'cz-spin' : ''} />
                            <span>
                              {isDriveSyncing ? t(loc, 'sync.statusSyncing') : t(loc, 'sync.now')}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="cz-btn-secondary"
                            disabled={isDriveSyncing}
                            onClick={() => onSyncDriveNow('push')}
                          >
                            {t(loc, 'sync.pushCloud')}
                          </button>
                        </div>
                      )}
                      <div className="cz-backup-actions">
                        {onSyncDriveNow && (
                          <button
                            type="button"
                            className="cz-btn-secondary"
                            disabled={isDriveSyncing}
                            onClick={() => onSyncDriveNow('pull')}
                          >
                            {t(loc, 'sync.pullCloud')}
                          </button>
                        )}
                        {onDeleteDriveBackup && (
                          <button
                            type="button"
                            className="cz-btn-ghost"
                            disabled={isDriveSyncing}
                            onClick={onDeleteDriveBackup}
                          >
                            {t(loc, 'sync.deleteCloud')}
                          </button>
                        )}
                      </div>
                    </>
                  )}

                  {(onSaveDriveConfig || effectiveDriveState.redirectUri) && (
                    <div className="cz-drive-setup-wrap">
                      <div className="cz-drive-source-row">
                        <span className="cz-drive-source-tag">
                          {t(loc, 'sync.sourceLabel')}: {driveSourceLabel}
                        </span>
                        <button
                          type="button"
                          className="cz-btn-ghost cz-drive-setup-toggle"
                          aria-expanded={showDriveSetup}
                          onClick={() => setDriveSetupOpen((prev) => !prev)}
                        >
                          {t(loc, 'sync.setupToggle')}
                        </button>
                      </div>

                      {showDriveSetup && (
                        <div className="cz-drive-setup-panel">
                          {effectiveDriveState.redirectUri && (
                            <div className="cz-drive-redirect-box">
                              <span className="cz-drive-redirect-label">
                                {t(loc, 'sync.redirectUriLabel')}
                              </span>
                              <div className="cz-drive-redirect-row">
                                <code>{effectiveDriveState.redirectUri}</code>
                                <button
                                  type="button"
                                  className="cz-btn-secondary"
                                  onClick={() => void handleCopyRedirectUri()}
                                >
                                  {redirectCopied ? t(loc, 'sync.copiedBtn') : t(loc, 'sync.copyBtn')}
                                </button>
                              </div>
                            </div>
                          )}

                          {onSaveDriveConfig && (
                            <>
                              <div className="cz-backup-actions">
                                <button
                                  type="button"
                                  className="cz-btn-secondary"
                                  onClick={() => driveSecretInputRef.current?.click()}
                                >
                                  {t(loc, 'sync.importSecretBtn')}
                                </button>
                                <input
                                  ref={driveSecretInputRef}
                                  type="file"
                                  accept="application/json,.json"
                                  className="cz-sr-only"
                                  tabIndex={-1}
                                  onChange={(e) => void handleImportDriveSecretFile(e)}
                                />
                                {effectiveDriveState.configSource === 'custom' && onClearDriveConfig && (
                                  <button
                                    type="button"
                                    className="cz-btn-ghost"
                                    onClick={() => void handleClearDriveCustomConfig()}
                                  >
                                    {t(loc, 'sync.clearConfigBtn')}
                                  </button>
                                )}
                              </div>

                              <label className="cz-setting-stack">
                                <span>{t(loc, 'sync.pasteJsonLabel')}</span>
                                <textarea
                                  rows={3}
                                  value={driveJsonInput}
                                  onChange={(e) => setDriveJsonInput(e.target.value)}
                                  placeholder='{"web":{"client_id":"...apps.googleusercontent.com"}}'
                                />
                              </label>

                              <label className="cz-setting-stack">
                                <span>{t(loc, 'sync.proxyUrlLabel')}</span>
                                <input
                                  type="url"
                                  value={driveProxyInput}
                                  onChange={(e) => setDriveProxyInput(e.target.value)}
                                  placeholder="https://oauth-broker.example.workers.dev/token"
                                />
                              </label>

                              <button
                                type="button"
                                className="cz-btn-secondary"
                                onClick={() => void handleSaveDriveJsonConfig()}
                              >
                                {t(loc, 'sync.saveConfigBtn')}
                              </button>

                              {driveConfigNotice && (
                                <p
                                  className={`cz-backup-notice ${driveConfigNotice.kind === 'ok' ? 'is-ok' : 'is-err'}`}
                                  role="status"
                                >
                                  {driveConfigNotice.text}
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.backup')}>
                <div className="cz-backup-actions">
                  <button type="button" className="cz-btn-secondary" onClick={handleExport}>
                    {t(loc, 'settings.backupExport')}
                  </button>
                  <button
                    type="button"
                    className="cz-btn-secondary"
                    onClick={() => importInputRef.current?.click()}
                  >
                    {t(loc, 'settings.backupImport')}
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="cz-sr-only"
                    tabIndex={-1}
                    onChange={handleImport}
                  />
                </div>

                {onResetDefaults && (
                  <button type="button" className="cz-btn-ghost" onClick={onResetDefaults}>
                    {t(loc, 'settings.resetDefaults')}
                  </button>
                )}

                {backupNotice && (
                  <p className={backupNotice.kind === 'ok' ? 'cz-notice-ok' : 'cz-field-error'}>
                    {backupNotice.text}
                  </p>
                )}
              </SettingsSection>

              <SettingsSection title={t(loc, 'settings.section.about')}>
                <div className="cz-setting-row">
                  <span>{t(loc, 'settings.version')}</span>
                  <a
                    className="cz-about-pill"
                    href={GITHUB_RELEASE_TAG_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>v{APP_VERSION}</span>
                    <IconExternalLink size={12} />
                  </a>
                </div>
                <div className="cz-setting-row">
                  <span>{t(loc, 'settings.github')}</span>
                  <a
                    className="cz-about-pill"
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <IconGitHub size={14} />
                    <span>{GITHUB_REPO_SLUG}</span>
                    <IconExternalLink size={12} />
                  </a>
                </div>
              </SettingsSection>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
