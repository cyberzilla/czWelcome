import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { t } from './core/i18n';
import { makeUniqueId } from './core/id';
import {
  IconCheck,
  IconDownload,
  IconNote,
  IconPause,
  IconPlay,
  IconRefresh,
  IconSettings,
} from './components/Icons';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettingsWithMigration,
  createStorageAdapter,
  syncPaintSnapshot,
} from './core/storage';
import type { AppSettings, FontPresetId } from './core/types';
import type { EducationalGameManifest } from './games/types';
import { GameHubOverlay } from './hub/GameHubOverlay';
import { GameShortcutPill } from './hub/GameShortcutPill';
import { BackgroundLayer } from './newtab/backgrounds/BackgroundLayer';
import { getPresetById, resolveEffectiveTheme } from './newtab/backgrounds/presets';
import { downloadBackgroundPhoto } from './newtab/backgrounds/unsplashService';
import type { PhotoCredit } from './newtab/backgrounds/unsplashService';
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
import { CursorEffectsLayer } from './newtab/effects/CursorEffectsLayer';
import { applyTabAppearance } from './newtab/tabAppearance';
import { WeatherWidget } from './newtab/weather/WeatherWidget';
import { PomodoroWidget } from './newtab/widgets/PomodoroWidget';
import { QuoteFooter } from './newtab/widgets/QuoteFooter';
import { StickyNotesLayer } from './newtab/widgets/StickyNotesLayer';
import { NotesListDrawer } from './newtab/widgets/NotesListDrawer';
import { NotesContextMenu } from './newtab/widgets/NotesContextMenu';
import type { ContextMenuState } from './newtab/widgets/NotesContextMenu';
import { NoteSecurityModal } from './newtab/widgets/NoteSecurityModal';
import type { SecurityModalTarget } from './newtab/widgets/NoteSecurityModal';
import {
  clampNotePosition,
  consumeFocusNoteId,
  emptyNoteContent,
  extractClipFromContextTarget,
  loadMasterPasswordConfig,
  loadStickyNotesState,
  mergeClipIntoContent,
  nextZIndex,
  subscribeNotesChanges,
} from './newtab/widgets/notesStore';
import { useNotesController } from './newtab/widgets/useNotesController';
import {
  checkGoogleDriveConfig,
  clearCustomGoogleOAuthConfig,
  connectGoogleDrive,
  createDefaultGoogleDriveUiState,
  deleteGoogleDriveBackup,
  disconnectGoogleDrive,
  hasExtensionDriveBridge,
  loadGoogleDriveUiState,
  saveCustomGoogleOAuthConfig,
  setGoogleDriveAutoSync,
  subscribeGoogleDriveUiState,
  syncGoogleDriveNow,
} from './newtab/sync/driveSync';
import type { DriveSyncMode, GoogleDriveUiState } from './newtab/sync/driveSync';
import './App.css';
import './newtab/widgets/notesWidgets.css';

function resolveFontStack(preset: FontPresetId, custom: string): string {
  if (preset === 'editorial') return 'var(--cz-font-editorial)';
  if (preset === 'rounded') return 'var(--cz-font-rounded)';
  if (preset === 'mono') return 'var(--cz-font-mono)';
  if (preset === 'custom' && custom.trim()) return custom.trim();
  return 'var(--cz-font-sans)';
}

export function App() {
  const storage = useMemo(() => createStorageAdapter(), []);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [links, setLinks] = useState<QuickLink[]>(DEFAULT_QUICK_LINKS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance');
  const [weatherRefreshNonce, setWeatherRefreshNonce] = useState(0);
  const [hubOpen, setHubOpen] = useState(false);
  const [activeGame, setActiveGame] = useState<EducationalGameManifest | null>(null);
  const [currentHour, setCurrentHour] = useState(() => new Date().getHours());
  const [searchFocused, setSearchFocused] = useState(false);
  const [motionPaused, setMotionPaused] = useState(false);
  const [photoCredit, setPhotoCredit] = useState<PhotoCredit | null>(null);
  const [activePhotoUrl, setActivePhotoUrl] = useState<string | null>(null);
  const [bgLoading, setBgLoading] = useState(false);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoSaved, setPhotoSaved] = useState(false);

  const [notesListOpen, setNotesListOpen] = useState(false);
  const [securityTarget, setSecurityTarget] = useState<SecurityModalTarget>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({ open: false, x: 0, y: 0 });
  const [notesToast, setNotesToast] = useState('');
  const notesToastTimerRef = useRef<number | null>(null);
  const [driveState, setDriveState] = useState<GoogleDriveUiState>(() =>
    createDefaultGoogleDriveUiState(),
  );
  const startupSyncTriggeredRef = useRef(false);

  const showNotesToast = useCallback((message: string) => {
    setNotesToast(message);
    if (notesToastTimerRef.current !== null) window.clearTimeout(notesToastTimerRef.current);
    notesToastTimerRef.current = window.setTimeout(() => setNotesToast(''), 2400);
  }, []);

  const ensureNotesVisible = useCallback(() => {
    setSettings((prev) => {
      if (prev.widgets.notesEnabled) return prev;
      const next = { ...prev, widgets: { ...prev.widgets, notesEnabled: true } };
      syncPaintSnapshot(next);
      void storage.set(SETTINGS_STORAGE_KEY, next);
      return next;
    });
  }, [storage]);

  const {
    notesState,
    notesStateRef,
    setNotesState,
    masterConfig,
    setMasterConfig,
    masterSessionUnlocked,
    clearMasterSession,
    unlockedSessions,
    unlockedMap,
    syncUnlockedFromState,
    focusedNoteId,
    pulseFocusNote,
    handleCreateNoteAt,
    handleFocusNote,
    handleSaveClipToExisting: saveClipToExistingNote,
    handleBringToFront,
    handleMoveNote,
    handleResizeNote,
    handleUpdateNoteMeta,
    handleToggleCollapse,
    handleTogglePin,
    handleUpdateNoteContent,
    handleDeleteNote,
    handleLockNow,
    handleLockAll,
    handleUnlockNoteWithPassword,
    handleUnlockNoteWithMasterSession,
    handleLockNote,
    handleRemoveNoteLock,
    handleCreateMaster,
    handleUnlockMaster,
    handleChangeMaster,
    handleRemoveMaster,
  } = useNotesController({
    storage,
    onBeforeShowNote: ensureNotesVisible,
  });

  useEffect(() => {
    setPhotoSaved(false);
  }, [activePhotoUrl]);

  const handleSavePhoto = async () => {
    if (!activePhotoUrl || photoSaving) return;
    setPhotoSaving(true);
    try {
      const ok = await downloadBackgroundPhoto(activePhotoUrl, photoCredit?.photographer);
      if (ok) {
        setPhotoSaved(true);
        window.setTimeout(() => setPhotoSaved(false), 1800);
      }
    } finally {
      setPhotoSaving(false);
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentHour(new Date().getHours());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadSettingsWithMigration(storage),
      storage.get(QUICK_LINKS_STORAGE_KEY, DEFAULT_QUICK_LINKS, isValidQuickLinks),
      loadStickyNotesState(storage),
      loadMasterPasswordConfig(storage),
      consumeFocusNoteId(storage),
      loadGoogleDriveUiState(storage),
    ]).then(([loadedSettings, loadedLinks, loadedNotes, loadedMaster, focusId, loadedDrive]) => {
      if (!active) return;
      setSettings(loadedSettings);
      setLinks(loadedLinks);
      setNotesState(loadedNotes);
      notesStateRef.current = loadedNotes;
      setMasterConfig(loadedMaster);
      setDriveState(loadedDrive);
      if (hasExtensionDriveBridge()) {
        void checkGoogleDriveConfig().then((res) => {
          if (active && res.state) setDriveState(res.state);
        });
        if (
          !startupSyncTriggeredRef.current &&
          loadedDrive.connected &&
          loadedDrive.autoSync &&
          (!loadedDrive.lastSyncAt || Date.now() - loadedDrive.lastSyncAt > 30_000)
        ) {
          startupSyncTriggeredRef.current = true;
          void syncGoogleDriveNow('merge').then((res) => {
            if (active && res.state) setDriveState(res.state);
          });
        }
      }
      if (focusId) {
        setSettings((prev) =>
          prev.widgets.notesEnabled
            ? prev
            : { ...prev, widgets: { ...prev.widgets, notesEnabled: true } },
        );
        setNotesState((prev) => {
          const z = nextZIndex(prev.notes);
          return {
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === focusId ? { ...n, pinned: true, collapsed: false, zIndex: z } : n,
            ),
          };
        });
        pulseFocusNote(focusId);
      }
      syncPaintSnapshot(loadedSettings);
    });

    const unsubscribe = subscribeNotesChanges({
      onNotesChange: (next) => {
        setNotesState(next);
        void syncUnlockedFromState(next.notes);
      },
      onMasterChange: (next) => {
        setMasterConfig(next);
        if (!next) clearMasterSession();
      },
      onSettingsChange: (next) => {
        setSettings(next);
        syncPaintSnapshot(next);
      },
      onLinksChange: (next) => {
        setLinks(next);
      },
      onFocusNote: (noteId) => {
        setNotesState((prev) => {
          const z = nextZIndex(prev.notes);
          return {
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === noteId ? { ...n, pinned: true, collapsed: false, zIndex: z } : n,
            ),
          };
        });
        pulseFocusNote(noteId);
      },
    });
    const unsubscribeDrive = subscribeGoogleDriveUiState((next) => {
      if (active) setDriveState(next);
    });

    return () => {
      active = false;
      unsubscribe();
      unsubscribeDrive();
    };
  }, [clearMasterSession, pulseFocusNote, setMasterConfig, setNotesState, storage]);

  useEffect(() => {
    const onResize = () => {
      setNotesState((prev) => {
        let changed = false;
        const nextNotes = prev.notes.map((n) => {
          const clamped = clampNotePosition(n.x, n.y, n.collapsed ? 48 : n.width);
          if (clamped.x !== n.x || clamped.y !== n.y) {
            changed = true;
            return { ...n, x: clamped.x, y: clamped.y };
          }
          return n;
        });
        return changed ? { ...prev, notes: nextNotes } : prev;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setNotesState]);

  const effectiveTheme = resolveEffectiveTheme(settings.themeMode, currentHour);
  const activePreset = getPresetById(settings.background.presetId);
  const backdropTone =
    settings.background.kind === 'preset' ? activePreset.defaultTextTone : 'light';
  const [bgError, setBgError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.locale;
    root.dir = settings.locale === 'ar' ? 'rtl' : 'ltr';
    root.dataset.theme = effectiveTheme;
    root.style.setProperty('--cz-accent', settings.appearance.accentColor);
    root.style.setProperty('--cz-focus-ring', effectiveTheme === 'light' ? '#0f766e' : '#fbbf24');
    root.style.setProperty('--cz-accent-text', '#0f172a');
    root.style.setProperty(
      '--cz-active-font',
      resolveFontStack(settings.appearance.fontPreset, settings.appearance.customFontFamily),
    );
    const glassAlpha = Math.min(0.9, Math.max(0, settings.appearance.glassOpacity / 100));
    root.style.setProperty('--cz-clock-scale', String(settings.appearance.clockScale));
    root.style.setProperty('--cz-text-shadow-alpha', String(settings.appearance.textShadow / 100));
    root.style.setProperty('--cz-blur', `${settings.appearance.glassBlur}px`);
    root.style.setProperty('--cz-glass-alpha', String(glassAlpha));
    root.style.setProperty(
      '--cz-glass-bg',
      effectiveTheme === 'light'
        ? `rgba(255, 255, 255, ${glassAlpha})`
        : `rgba(12, 18, 30, ${glassAlpha})`,
    );
    applyTabAppearance(settings.tab, document);
  }, [effectiveTheme, settings.appearance, settings.tab, settings.locale]);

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
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      if (isEditable || activeGame) return;

      const key = event.key.toLowerCase();
      if (key === 'g' && !settingsOpen && !notesListOpen && !securityTarget) {
        event.preventDefault();
        setHubOpen(true);
      } else if (key === 's' && !hubOpen && !notesListOpen && !securityTarget) {
        event.preventDefault();
        setSettingsOpen((prev) => !prev);
      } else if (key === 'n' && !hubOpen && !settingsOpen && !securityTarget) {
        event.preventDefault();
        setNotesListOpen((prev) => !prev);
      }
    };

    document.addEventListener('keydown', handleGlobalKeys);
    return () => document.removeEventListener('keydown', handleGlobalKeys);
  }, [activeGame, settingsOpen, hubOpen, notesListOpen, securityTarget]);

  useEffect(() => {
    const nonTextInputTypes = new Set([
      'button',
      'checkbox',
      'color',
      'file',
      'hidden',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ]);

    const handleContextMenu = (event: globalThis.MouseEvent) => {
      const target = event.target;
      if (target instanceof HTMLTextAreaElement) {
        if (!target.disabled && !target.readOnly) return;
      } else if (target instanceof HTMLInputElement) {
        if (!target.disabled && !target.readOnly && !nonTextInputTypes.has(target.type)) {
          return;
        }
      } else if (target instanceof HTMLElement && target.isContentEditable) {
        return;
      }
      event.preventDefault();
    };

    document.addEventListener('contextmenu', handleContextMenu);
    return () => document.removeEventListener('contextmenu', handleContextMenu);
  }, []);

  const updateSettings = (next: AppSettings) => {
    setSettings(next);
    syncPaintSnapshot(next);
    void storage.set(SETTINGS_STORAGE_KEY, next);
  };

  const updateLinks = (next: QuickLink[]) => {
    setLinks(next);
    void storage.set(QUICK_LINKS_STORAGE_KEY, next);
  };

  const handleSaveClipToExisting = useCallback(
    (noteId: string, clip: Parameters<typeof mergeClipIntoContent>[1]) => {
      const target = saveClipToExistingNote(noteId, clip);
      if (!target) return;
      const label = target.title.trim() || t(settings.locale, 'notes.untitled');
      showNotesToast(t(settings.locale, 'notes.savedToast', { title: label }));
    },
    [saveClipToExistingNote, settings.locale, showNotesToast],
  );

  const handleStageMouseMove = (event: MouseEvent<HTMLElement>) => {
    if (
      event.buttons !== 0 ||
      !settings.background.motionEnabled ||
      motionPaused ||
      settings.background.parallaxStrength === 0 ||
      document.documentElement.classList.contains('cz-note-dragging') ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      return;
    }
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const nx = (event.clientX / w - 0.5) * 2;
    const ny = (event.clientY / h - 0.5) * 2;
    const px = (-nx * settings.background.parallaxStrength).toFixed(1);
    const py = (-ny * settings.background.parallaxStrength).toFixed(1);
    const bgEl = document.querySelector('.cz-bg-layer') as HTMLElement | null;
    if (bgEl) {
      bgEl.style.setProperty('--cz-parallax-x', `${px}px`);
      bgEl.style.setProperty('--cz-parallax-y', `${py}px`);
    }
  };

  const applyDriveResult = useCallback(
    (res: { ok: boolean; error?: string; state?: GoogleDriveUiState }) => {
      if (res.state) {
        setDriveState(res.state);
        return;
      }
      if (!res.ok && res.error) {
        const message =
          res.error === 'EXTENSION_UNAVAILABLE'
            ? t(settings.locale, 'sync.extensionOnly')
            : res.error;
        setDriveState((prev) => ({
          ...prev,
          status: 'error',
          lastError: message,
        }));
      }
    },
    [settings.locale],
  );

  const handleConnectDrive = useCallback(async () => {
    setDriveState((prev) => ({ ...prev, status: 'syncing', lastError: '' }));
    applyDriveResult(await connectGoogleDrive());
  }, [applyDriveResult]);

  const handleDisconnectDrive = useCallback(async () => {
    applyDriveResult(await disconnectGoogleDrive());
  }, [applyDriveResult]);

  const handleSyncDriveNow = useCallback(
    async (mode: DriveSyncMode = 'merge') => {
      setDriveState((prev) => ({ ...prev, status: 'syncing', lastError: '' }));
      applyDriveResult(await syncGoogleDriveNow(mode));
    },
    [applyDriveResult],
  );

  const handleSetDriveAutoSync = useCallback(
    async (autoSync: boolean) => {
      setDriveState((prev) => ({ ...prev, autoSync }));
      applyDriveResult(await setGoogleDriveAutoSync(autoSync));
    },
    [applyDriveResult],
  );

  const handleDeleteDriveBackup = useCallback(async () => {
    setDriveState((prev) => ({ ...prev, status: 'syncing', lastError: '' }));
    applyDriveResult(await deleteGoogleDriveBackup());
  }, [applyDriveResult]);

  const handleSaveDriveConfig = useCallback(
    async (rawConfig: unknown, proxyUrl?: string) => {
      const res = await saveCustomGoogleOAuthConfig(rawConfig, proxyUrl);
      applyDriveResult(res);
      return res;
    },
    [applyDriveResult],
  );

  const handleClearDriveConfig = useCallback(async () => {
    const res = await clearCustomGoogleOAuthConfig();
    applyDriveResult(res);
    return res;
  }, [applyDriveResult]);

  const LazyGameComponent = useMemo(
    () => (activeGame ? lazy(activeGame.loadComponent) : null),
    [activeGame],
  );

  const loc = settings.locale;

  if (activeGame && LazyGameComponent) {
    return (
      <>
        <BackgroundLayer
          background={settings.background}
          effectiveTheme={effectiveTheme}
          storage={storage}
          motionPaused={motionPaused}
          onErrorChange={setBgError}
        />
        <main className="cz-game-stage" onContextMenu={(e) => e.preventDefault()}>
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

  const mainClass = [
    'cz-newtab',
    settings.appearance.animationsEnabled ? 'has-animations' : '',
    searchFocused ? 'is-search-focused' : '',
    settingsOpen ? 'is-settings-open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const stageStyle = {
    '--cz-stage-max-width': `${settings.layout.maxWidthPx}px`,
    '--cz-stage-gap': `${settings.layout.elementGapPx}px`,
  } as CSSProperties;

  return (
    <>
      <BackgroundLayer
        background={settings.background}
        effectiveTheme={effectiveTheme}
        storage={storage}
        motionPaused={motionPaused}
        onCreditChange={setPhotoCredit}
        onErrorChange={setBgError}
        onLoadingChange={setBgLoading}
        onPhotoUrlChange={setActivePhotoUrl}
      />
      <main
        className={mainClass}
        data-backdrop-tone={backdropTone}
        data-vertical-align={settings.layout.verticalAlign}
        style={stageStyle}
        onMouseMove={handleStageMouseMove}
        onContextMenu={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            target instanceof HTMLTextAreaElement ||
            (target instanceof HTMLInputElement &&
              !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(
                target.type,
              )) ||
            target?.isContentEditable ||
            target?.closest?.('[contenteditable="true"]')
          ) {
            return;
          }
          e.preventDefault();
          setContextMenu({
            open: true,
            x: e.clientX,
            y: e.clientY,
            clip: extractClipFromContextTarget(e.target, document.title || '', window.location.href),
          });
        }}
      >
        <header className="cz-topbar">
          <WeatherWidget
            weather={settings.weather}
            locale={loc}
            storage={storage}
            refreshNonce={weatherRefreshNonce}
            onOpenSettingsCity={() => {
              setSettingsTab('quotesWidgets');
              setSettingsOpen(true);
            }}
          />
          <div className="cz-topbar-actions">
            {settings.widgets.notesEnabled && (
              <button
                type="button"
                className="cz-notes-topbar-btn"
                aria-label={t(loc, 'notes.list')}
                onClick={() => setNotesListOpen(true)}
              >
                <IconNote size={15} />
                <span>{t(loc, 'notes.stickyTitle')}</span>
                {notesState.notes.length > 0 && (
                  <span className="cz-notes-count">{notesState.notes.length}</span>
                )}
              </button>
            )}
            {settings.background.motionEnabled && (
              <button
                type="button"
                className="cz-icon-pill cz-icon-motion"
                aria-label={t(loc, motionPaused ? 'bg.playMotion' : 'bg.pauseMotion')}
                title={t(loc, motionPaused ? 'bg.playMotion' : 'bg.pauseMotion')}
                onClick={() => setMotionPaused((p) => !p)}
              >
                {motionPaused ? <IconPlay size={15} /> : <IconPause size={15} />}
              </button>
            )}
            {(settings.background.kind === 'unsplash' || settings.background.kind === 'url') && (
              <button
                type="button"
                className={`cz-icon-pill cz-icon-refresh${bgLoading ? ' is-loading' : ''}`}
                aria-label={t(loc, 'bg.nextPhoto')}
                title={t(loc, 'bg.nextPhoto')}
                onClick={() =>
                  updateSettings({
                    ...settings,
                    background: {
                      ...settings.background,
                      unsplashIndex: settings.background.unsplashIndex + 1,
                    },
                  })
                }
              >
                <IconRefresh size={15} />
              </button>
            )}
            {!settings.appearance.hideSettingsButton && (
              <button
                type="button"
                className="cz-settings-trigger"
                aria-label={t(loc, 'settings.open')}
                onClick={() => {
                  setSettingsTab('appearance');
                  setSettingsOpen(true);
                }}
              >
                <IconSettings size={15} className="cz-gear-icon" />
                <span>{t(loc, 'settings.title')}</span>
              </button>
            )}
          </div>
        </header>

        <div className="cz-center-stage">
          <ClockGreeting clock={settings.clock} locale={loc} />
          <SearchBar
            search={settings.search}
            locale={loc}
            onFocusChange={setSearchFocused}
            onChangeEngine={(engineId) =>
              updateSettings({ ...settings, search: { ...settings.search, engineId } })
            }
          />
          {settings.quickLinks.enabled && (
            <QuickLinksGrid
              links={links}
              columns={settings.quickLinks.columns}
              faviconProxy={settings.quickLinks.faviconProxy}
              tileShape={settings.quickLinks.tileShape}
              tileSize={settings.quickLinks.tileSize}
              showLabels={settings.quickLinks.showLabels}
              openInNewTab={settings.quickLinks.openInNewTab}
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
          )}

          {settings.widgets.pomodoroEnabled && (
            <div className="cz-widgets-deck cz-enter-4">
              <PomodoroWidget locale={loc} />
            </div>
          )}
        </div>

        <footer className="cz-bottom-bar cz-enter-4">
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
            <QuoteFooter locale={loc} quotes={settings.quotes} storage={storage} />
          </div>
          <div className="cz-bottom-right">
            {bgError && (
              <span className="cz-quote-status is-error" role="status">
                {bgError}
              </span>
            )}
            {settings.background.showCredit && (photoCredit || activePhotoUrl) && (
              <div className="cz-photo-credit">
                {photoCredit && (
                  <a
                    className="cz-photo-credit-link"
                    href={photoCredit.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t(loc, 'bg.creditBy')} {photoCredit.photographer}
                  </a>
                )}
                {activePhotoUrl && (
                  <button
                    type="button"
                    className={`cz-photo-save-btn${photoSaved ? ' is-saved' : ''}${photoSaving ? ' is-saving' : ''}`}
                    aria-label={t(loc, photoSaved ? 'bg.savedPhoto' : 'bg.savePhoto')}
                    title={t(loc, photoSaved ? 'bg.savedPhoto' : 'bg.savePhoto')}
                    disabled={photoSaving}
                    onClick={handleSavePhoto}
                  >
                    {photoSaved ? <IconCheck size={14} /> : <IconDownload size={14} />}
                  </button>
                )}
              </div>
            )}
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

      <StickyNotesLayer
        visible={settings.widgets.notesEnabled}
        notes={notesState.notes}
        unlockedMap={unlockedMap}
        masterConfigExists={Boolean(masterConfig)}
        masterSessionUnlocked={masterSessionUnlocked}
        focusedNoteId={focusedNoteId}
        locale={loc}
        onBringToFront={handleBringToFront}
        onCreateNote={(x, y) => handleCreateNoteAt(x, y)}
        onOpenNotesList={() => setNotesListOpen(true)}
        onMove={handleMoveNote}
        onResize={handleResizeNote}
        onUpdateMeta={handleUpdateNoteMeta}
        onUpdateContent={handleUpdateNoteContent}
        onToggleCollapse={handleToggleCollapse}
        onTogglePin={handleTogglePin}
        onDelete={handleDeleteNote}
        onLockNote={handleLockNote}
        onRemoveNoteLock={handleRemoveNoteLock}
        onLockNow={handleLockNow}
        onUnlockWithPassword={handleUnlockNoteWithPassword}
        onUnlockWithMasterSession={handleUnlockNoteWithMasterSession}
        onContextMenuOnNote={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setContextMenu({
            open: true,
            x: e.clientX,
            y: e.clientY,
            clip: extractClipFromContextTarget(e.target, document.title || '', window.location.href),
          });
        }}
      />

      <NotesListDrawer
        open={notesListOpen}
        locale={loc}
        notes={notesState.notes}
        unlockedMap={unlockedMap}
        masterConfig={masterConfig}
        masterSessionUnlocked={masterSessionUnlocked}
        onClose={() => setNotesListOpen(false)}
        onCreateNote={() => handleCreateNoteAt()}
        onFocusNote={handleFocusNote}
        onTogglePin={handleTogglePin}
        onUpdateMeta={handleUpdateNoteMeta}
        onDeleteNote={handleDeleteNote}
        onOpenSecurity={() => setSecurityTarget({ kind: 'master' })}
        onLockAll={handleLockAll}
        driveState={driveState}
        onConnectDrive={() => void handleConnectDrive()}
        onDisconnectDrive={() => void handleDisconnectDrive()}
        onSyncDriveNow={() => void handleSyncDriveNow('merge')}
        onOpenSyncSettings={() => {
          setNotesListOpen(false);
          setSettingsTab('gamesBackup');
          setSettingsOpen(true);
        }}
      />

      <NotesContextMenu
        menu={contextMenu}
        locale={loc}
        notes={notesState.notes}
        notesEnabled={settings.widgets.notesEnabled}
        hasUnlockedSession={masterSessionUnlocked || Object.keys(unlockedSessions).length > 0}
        onClose={() => setContextMenu((prev) => ({ ...prev, open: false }))}
        onCreateNoteAt={(x, y) => handleCreateNoteAt(x, y)}
        onSaveClipToNew={(clip, x, y) => {
          const content = mergeClipIntoContent(emptyNoteContent(), clip);
          const title = clip.pageTitle?.trim().slice(0, 48) || '';
          handleCreateNoteAt(x, y, content, title);
          showNotesToast(t(loc, 'notes.savedToast', { title: title || t(loc, 'notes.untitled') }));
        }}
        onSaveClipToExisting={handleSaveClipToExisting}
        onFocusNote={handleFocusNote}
        onOpenNotesList={() => setNotesListOpen(true)}
        onToggleNotesVisibility={() =>
          updateSettings({
            ...settings,
            widgets: { ...settings.widgets, notesEnabled: !settings.widgets.notesEnabled },
          })
        }
        onOpenSecurity={() => setSecurityTarget({ kind: 'master' })}
        onLockAll={handleLockAll}
        onOpenSettings={() => {
          setSettingsTab('appearance');
          setSettingsOpen(true);
        }}
      />

      <NoteSecurityModal
        target={securityTarget}
        locale={loc}
        masterConfig={masterConfig}
        masterSessionUnlocked={masterSessionUnlocked}
        masterOnlyNotes={notesState.notes.filter(
          (n) => n.locked && Boolean(n.encrypted?.dekWrappedByMaster && !n.encrypted?.dekWrappedByNote),
        )}
        onClose={() => setSecurityTarget(null)}
        onCreateMaster={handleCreateMaster}
        onUnlockMaster={handleUnlockMaster}
        onLockMasterSession={clearMasterSession}
        onChangeMaster={handleChangeMaster}
        onRemoveMaster={handleRemoveMaster}
        onLockNote={handleLockNote}
        onUnlockNote={handleUnlockNoteWithPassword}
        onUnlockNoteWithMasterSession={handleUnlockNoteWithMasterSession}
        onRemoveNoteLock={handleRemoveNoteLock}
      />

      {notesToast && (
        <div className="cz-notes-toast" role="status">
          {notesToast}
        </div>
      )}

      <SettingsDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        links={links}
        notesCount={notesState.notes.length}
        masterPasswordSet={Boolean(masterConfig)}
        onUpdateSettings={updateSettings}
        onImportBackup={(nextSettings, nextLinks) => {
          updateSettings(nextSettings);
          updateLinks(nextLinks);
        }}
        onResetDefaults={() => {
          updateSettings(DEFAULT_SETTINGS);
          updateLinks(DEFAULT_QUICK_LINKS);
        }}
        onOpenNotesList={() => setNotesListOpen(true)}
        onOpenNotesSecurity={() => setSecurityTarget({ kind: 'master' })}
        driveState={driveState}
        onConnectDrive={() => void handleConnectDrive()}
        onDisconnectDrive={() => void handleDisconnectDrive()}
        onSyncDriveNow={(mode) => void handleSyncDriveNow(mode)}
        onSetDriveAutoSync={(auto) => void handleSetDriveAutoSync(auto)}
        onDeleteDriveBackup={() => void handleDeleteDriveBackup()}
        onSaveDriveConfig={handleSaveDriveConfig}
        onClearDriveConfig={handleClearDriveConfig}
        onRefreshWeather={() => setWeatherRefreshNonce((n) => n + 1)}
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

      <CursorEffectsLayer
        cursor={settings.cursor}
        accentColor={settings.appearance.accentColor}
        effectiveTheme={effectiveTheme}
        scope="newtab"
        paused={Boolean(activeGame)}
      />
    </>
  );
}
