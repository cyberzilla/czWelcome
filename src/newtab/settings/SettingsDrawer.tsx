import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { t } from '../../core/i18n';
import { clearWallpaperBlob, saveWallpaperBlob } from '../../core/mediaDb';
import type { AppSettings, Locale } from '../../core/types';
import { BACKGROUND_PRESETS } from '../backgrounds/presets';
import type { QuickLink } from '../quickLinks';
import { SEARCH_ENGINES } from '../searchEngines';
import { searchCities } from '../weather/weatherService';
import type { GeoCityResult } from '../weather/weatherService';
import { exportBackupJson, parseBackupJson } from './backup';
import { applyCustomCss } from './customCss';

export type SettingsTab = 'appearance' | 'clockSearch' | 'weatherWidgets' | 'gamesBackup';

export interface SettingsDrawerProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: AppSettings;
  links: QuickLink[];
  onUpdateSettings: (next: AppSettings) => void;
  onImportBackup: (settings: AppSettings, links: QuickLink[]) => void;
  onClose: () => void;
}

export function SettingsDrawer({
  open,
  initialTab = 'appearance',
  settings,
  links,
  onUpdateSettings,
  onImportBackup,
  onClose,
}: SettingsDrawerProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [cityQuery, setCityQuery] = useState(settings.weather.city);
  const [cityResults, setCityResults] = useState<GeoCityResult[]>([]);
  const [backupNotice, setBackupNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [cssInvalid, setCssInvalid] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setBackupNotice(null);
      setCityQuery(settings.weather.city);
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
    const results = await searchCities(cityQuery);
    setCityResults(results);
  };

  const handleExport = () => {
    const json = exportBackupJson(settings, links);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'czwelcome-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const raw = await file.text();
    const res = parseBackupJson(raw);
    if (res.ok) {
      onImportBackup(res.settings, res.links);
      setBackupNotice({ kind: 'ok', text: t(loc, 'settings.backupSuccess') });
    } else {
      setBackupNotice({ kind: 'err', text: t(loc, 'settings.backupError') });
    }
  };

  return (
    <div className="cz-drawer-backdrop" onClick={onClose}>
      <aside
        className="cz-settings-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t(loc, 'settings.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="cz-drawer-header">
          <h2>{t(loc, 'settings.title')}</h2>
          <button type="button" className="cz-btn-ghost" onClick={onClose} aria-label={t(loc, 'settings.close')}>
            ×
          </button>
        </header>

        <nav className="cz-drawer-tabs" aria-label="Settings sections">
          {(
            [
              ['appearance', 'settings.tab.appearance'],
              ['clockSearch', 'settings.tab.clockSearch'],
              ['weatherWidgets', 'settings.tab.weatherWidgets'],
              ['gamesBackup', 'settings.tab.gamesBackup'],
            ] as const
          ).map(([id, labelKey]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'is-active' : ''}
              onClick={() => setTab(id)}
            >
              {t(loc, labelKey)}
            </button>
          ))}
        </nav>

        <div className="cz-drawer-body">
          {tab === 'appearance' && (
            <div className="cz-settings-group">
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
                  <option value="preset">{t(loc, 'settings.bgPreset')}</option>
                  <option value="url">{t(loc, 'settings.bgUrl')}</option>
                  <option value="local">{t(loc, 'settings.bgLocal')}</option>
                </select>
              </label>

              <div className="cz-preset-grid">
                {BACKGROUND_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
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

              {settings.background.kind === 'url' && (
                <label className="cz-setting-stack">
                  <span>{t(loc, 'settings.bgUrl')}</span>
                  <input
                    type="url"
                    value={settings.background.customUrl}
                    onChange={(e) =>
                      patch((p) => ({
                        ...p,
                        background: { ...p.background, customUrl: e.target.value },
                      }))
                    }
                    placeholder="https://..."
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
            </div>
          )}

          {tab === 'clockSearch' && (
            <div className="cz-settings-group">
              <label className="cz-setting-row">
                <span>{t(loc, 'settings.clockStyle')}</span>
                <select
                  value={settings.clock.style}
                  onChange={(e) =>
                    patch((p) => ({
                      ...p,
                      clock: { ...p.clock, style: e.target.value as 'digital' | 'analog' },
                    }))
                  }
                >
                  <option value="digital">{t(loc, 'settings.clockDigital')}</option>
                  <option value="analog">{t(loc, 'settings.clockAnalog')}</option>
                </select>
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
                <span>{t(loc, 'settings.userName')}</span>
                <input
                  type="text"
                  value={settings.clock.userName}
                  onChange={(e) =>
                    patch((p) => ({ ...p, clock: { ...p.clock, userName: e.target.value } }))
                  }
                />
              </label>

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
                  <option value="custom">Custom</option>
                </select>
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
            </div>
          )}

          {tab === 'weatherWidgets' && (
            <div className="cz-settings-group">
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
                <span>{t(loc, 'settings.weatherCitySearch')}</span>
                <div className="cz-inline-input">
                  <input
                    type="text"
                    value={cityQuery}
                    onChange={(e) => setCityQuery(e.target.value)}
                    placeholder="Jakarta"
                  />
                  <button type="button" onClick={handleCitySearch}>
                    {t(loc, 'settings.weatherSearchBtn')}
                  </button>
                </div>
                {cityResults.length > 0 && (
                  <ul className="cz-city-results">
                    {cityResults.map((city) => (
                      <li key={`${city.name}-${city.lat}-${city.lon}`}>
                        <button
                          type="button"
                          onClick={() => {
                            patch((p) => ({
                              ...p,
                              weather: {
                                ...p.weather,
                                city: city.name,
                                lat: city.lat,
                                lon: city.lon,
                              },
                            }));
                            setCityResults([]);
                          }}
                        >
                          {city.name}, {city.country}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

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

              <label className="cz-setting-check">
                <input
                  type="checkbox"
                  checked={settings.widgets.quotesEnabled}
                  onChange={(e) =>
                    patch((p) => ({
                      ...p,
                      widgets: { ...p.widgets, quotesEnabled: e.target.checked },
                    }))
                  }
                />
                <span>{t(loc, 'settings.quotesEnabled')}</span>
              </label>
            </div>
          )}

          {tab === 'gamesBackup' && (
            <div className="cz-settings-group">
              <label className="cz-setting-row">
                <span>{t(loc, 'settings.language')}</span>
                <select
                  value={settings.locale}
                  onChange={(e) =>
                    patch((p) => ({ ...p, locale: e.target.value as Locale }))
                  }
                >
                  <option value="id">Bahasa Indonesia</option>
                  <option value="en">English</option>
                </select>
              </label>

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
                  <option value="bottom-left">
                    {loc === 'id' ? 'Kiri Bawah' : 'Bottom Left'}
                  </option>
                  <option value="bottom-right">
                    {loc === 'id' ? 'Kanan Bawah' : 'Bottom Right'}
                  </option>
                </select>
              </label>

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
              {backupNotice && (
                <p className={backupNotice.kind === 'ok' ? 'cz-notice-ok' : 'cz-field-error'}>
                  {backupNotice.text}
                </p>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
