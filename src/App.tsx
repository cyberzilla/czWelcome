import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { makeUniqueId } from './core/id';
import { t } from './core/i18n';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  createStorageAdapter,
  isValidSettings,
  syncPaintSnapshot,
} from './core/storage';
import type { AppSettings } from './core/types';
import type { EducationalGameManifest } from './games/types';
import { GameHubOverlay } from './hub/GameHubOverlay';
import { GameShortcutPill } from './hub/GameShortcutPill';
import { BackgroundLayer } from './newtab/backgrounds/BackgroundLayer';
import { getPresetById, resolveEffectiveTheme } from './newtab/backgrounds/presets';
import { ClockGreeting } from './newtab/components/ClockGreeting';
import { QuickLinksGrid } from './newtab/components/QuickLinksGrid';
import { SearchBar } from './newtab/components/SearchBar';
import {
  DEFAULT_QUICK_LINKS,
  QUICK_LINKS_STORAGE_KEY,
  computeAccentColor,
  isValidQuickLinks,
} from './newtab/quickLinks';
import type { QuickLink } from './newtab/quickLinks';
import { SettingsDrawer } from './newtab/settings/SettingsDrawer';
import type { SettingsTab } from './newtab/settings/SettingsDrawer';
import { applyCustomCss } from './newtab/settings/customCss';
import { WeatherWidget } from './newtab/weather/WeatherWidget';
import { NotesWidget } from './newtab/widgets/NotesWidget';
import { PomodoroWidget } from './newtab/widgets/PomodoroWidget';
import { QuoteFooter } from './newtab/widgets/QuoteFooter';
import './App.css';

export function App() {
  const storage = useMemo(() => createStorageAdapter(), []);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [links, setLinks] = useState<QuickLink[]>(DEFAULT_QUICK_LINKS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance');
  const [hubOpen, setHubOpen] = useState(false);
  const [activeGame, setActiveGame] = useState<EducationalGameManifest | null>(null);
  const [currentHour, setCurrentHour] = useState(() => new Date().getHours());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentHour(new Date().getHours());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      storage.get(SETTINGS_STORAGE_KEY, DEFAULT_SETTINGS, isValidSettings),
      storage.get(QUICK_LINKS_STORAGE_KEY, DEFAULT_QUICK_LINKS, isValidQuickLinks),
    ]).then(([loadedSettings, loadedLinks]) => {
      if (!active) return;
      setSettings(loadedSettings);
      setLinks(loadedLinks);
      syncPaintSnapshot(loadedSettings);
    });
    return () => {
      active = false;
    };
  }, [storage]);

  const effectiveTheme = resolveEffectiveTheme(settings.themeMode, currentHour);
  const activePreset = getPresetById(settings.background.presetId);
  const backdropTone =
    settings.background.kind === 'preset' ? activePreset.defaultTextTone : 'light';

  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme;
  }, [effectiveTheme]);

  useEffect(() => {
    applyCustomCss(settings.customCss);
  }, [settings.customCss]);

  useEffect(() => {
    const handleGlobalKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeGame) {
        setActiveGame(null);
        setHubOpen(true);
        return;
      }
      if (event.key.toLowerCase() !== 'g' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      if (isEditable || settingsOpen || activeGame) return;
      event.preventDefault();
      setHubOpen(true);
    };

    document.addEventListener('keydown', handleGlobalKeys);
    return () => document.removeEventListener('keydown', handleGlobalKeys);
  }, [activeGame, settingsOpen]);

  const updateSettings = (next: AppSettings) => {
    setSettings(next);
    syncPaintSnapshot(next);
    void storage.set(SETTINGS_STORAGE_KEY, next);
  };

  const updateLinks = (next: QuickLink[]) => {
    setLinks(next);
    void storage.set(QUICK_LINKS_STORAGE_KEY, next);
  };

  const LazyGameComponent = useMemo(
    () => (activeGame ? lazy(activeGame.loadComponent) : null),
    [activeGame],
  );

  const loc = settings.locale;

  if (activeGame && LazyGameComponent) {
    return (
      <>
        <BackgroundLayer background={settings.background} effectiveTheme={effectiveTheme} />
        <main className="cz-game-stage">
          <Suspense fallback={<div className="cz-hub-overlay">{t(loc, 'hub.loading')}</div>}>
            <LazyGameComponent
              locale={loc}
              storage={storage}
              onExit={() => {
                setActiveGame(null);
                setHubOpen(true);
              }}
            />
          </Suspense>
        </main>
      </>
    );
  }

  return (
    <>
      <BackgroundLayer background={settings.background} effectiveTheme={effectiveTheme} />
      <main className="cz-newtab" data-backdrop-tone={backdropTone}>
        <header className="cz-topbar">
          <WeatherWidget
            weather={settings.weather}
            locale={loc}
            storage={storage}
            onOpenSettingsCity={() => {
              setSettingsTab('weatherWidgets');
              setSettingsOpen(true);
            }}
          />
          <button
            type="button"
            className="cz-settings-trigger"
            aria-label={t(loc, 'settings.open')}
            onClick={() => {
              setSettingsTab('appearance');
              setSettingsOpen(true);
            }}
          >
            ⚙ {t(loc, 'settings.title')}
          </button>
        </header>

        <div className="cz-center-stage">
          <ClockGreeting clock={settings.clock} locale={loc} />
          <SearchBar
            search={settings.search}
            locale={loc}
            onChangeEngine={(engineId) =>
              updateSettings({ ...settings, search: { ...settings.search, engineId } })
            }
          />
          <QuickLinksGrid
            links={links}
            columns={settings.quickLinks.columns}
            faviconProxy={settings.quickLinks.faviconProxy}
            locale={loc}
            onAdd={({ title, url }) =>
              updateLinks([
                ...links,
                {
                  id: makeUniqueId('ql'),
                  title,
                  url,
                  accentColor: computeAccentColor(new URL(url).hostname),
                  createdAt: Date.now(),
                },
              ])
            }
            onEdit={(id, { title, url }) =>
              updateLinks(
                links.map((item) =>
                  item.id === id
                    ? {
                        ...item,
                        title,
                        url,
                        accentColor: computeAccentColor(new URL(url).hostname),
                      }
                    : item,
                ),
              )
            }
            onDelete={(id) => updateLinks(links.filter((item) => item.id !== id))}
            onReorder={(id, direction) => {
              const index = links.findIndex((item) => item.id === id);
              const nextIndex = index + direction;
              if (index < 0 || nextIndex < 0 || nextIndex >= links.length) return;
              const copy = [...links];
              const [moved] = copy.splice(index, 1);
              copy.splice(nextIndex, 0, moved);
              updateLinks(copy);
            }}
          />

          {(settings.widgets.notesEnabled || settings.widgets.pomodoroEnabled) && (
            <div className="cz-widgets-deck">
              {settings.widgets.notesEnabled && <NotesWidget storage={storage} locale={loc} />}
              {settings.widgets.pomodoroEnabled && <PomodoroWidget locale={loc} />}
            </div>
          )}
        </div>

        <footer className="cz-bottom-bar">
          <div className="cz-bottom-left">
            {settings.hub.shortcutPosition === 'bottom-left' && (
              <GameShortcutPill
                visible={settings.hub.shortcutVisible}
                position="bottom-left"
                locale={loc}
                onOpenHub={() => setHubOpen(true)}
              />
            )}
          </div>
          <div className="cz-bottom-center">
            {settings.widgets.quotesEnabled && <QuoteFooter locale={loc} />}
          </div>
          <div className="cz-bottom-right">
            {settings.hub.shortcutPosition === 'bottom-right' && (
              <GameShortcutPill
                visible={settings.hub.shortcutVisible}
                position="bottom-right"
                locale={loc}
                onOpenHub={() => setHubOpen(true)}
              />
            )}
          </div>
        </footer>
      </main>

      <SettingsDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        links={links}
        onUpdateSettings={updateSettings}
        onImportBackup={(nextSettings, nextLinks) => {
          updateSettings(nextSettings);
          updateLinks(nextLinks);
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <GameHubOverlay
        open={hubOpen}
        locale={loc}
        onClose={() => setHubOpen(false)}
        onSelectGame={(game) => {
          setHubOpen(false);
          setActiveGame(game);
        }}
      />
    </>
  );
}
