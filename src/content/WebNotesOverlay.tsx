import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { t } from '../core/i18n';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  createStorageAdapter,
  loadSettingsWithMigration,
} from '../core/storage';
import type { AppSettings, StorageAdapter } from '../core/types';
import { resolveEffectiveTheme } from '../newtab/backgrounds/presets';
import { NotesContextMenu } from '../newtab/widgets/NotesContextMenu';
import type { ContextMenuState } from '../newtab/widgets/NotesContextMenu';
import { NotesListDrawer } from '../newtab/widgets/NotesListDrawer';
import {
  connectGoogleDrive,
  createDefaultGoogleDriveUiState,
  disconnectGoogleDrive,
  loadGoogleDriveUiState,
  subscribeGoogleDriveUiState,
  syncGoogleDriveNow,
} from '../newtab/sync/driveSync';
import type { GoogleDriveUiState } from '../newtab/sync/driveSync';
import { NoteSecurityModal } from '../newtab/widgets/NoteSecurityModal';
import type { SecurityModalTarget } from '../newtab/widgets/NoteSecurityModal';
import { StickyNotesLayer } from '../newtab/widgets/StickyNotesLayer';
import { CursorEffectsLayer } from '../newtab/effects/CursorEffectsLayer';
import {
  buildWebHidePatch,
  clampNotePosition,
  detectTabIncognitoContext,
  emptyNoteContent,
  extractClipFromContextTarget,
  extractSiteHost,
  isIncognitoContextSync,
  loadMasterPasswordConfig,
  loadStickyNotesState,
  mergeClipIntoContent,
  nextZIndex,
  shouldNoteShowOnWebUrl,
  subscribeNotesChanges,
} from '../newtab/widgets/notesStore';
import type { StickyNotesState } from '../newtab/widgets/notesStore';
import { useNotesController } from '../newtab/widgets/useNotesController';

export interface WebNotesCommandDetail {
  type: 'create-here' | 'open-list' | 'focus-note' | 'toggle-all';
  x?: number;
  y?: number;
  noteId?: string;
}

export interface WebNotesOverlayProps {
  pageUrl: string;
  storage?: StorageAdapter;
  initialNotesState?: StickyNotesState;
  initialSettings?: AppSettings;
  initialIsIncognito?: boolean;
  onRegisterCommand?: (handler: (cmd: WebNotesCommandDetail) => void) => () => void;
}

export function WebNotesOverlay({
  pageUrl,
  storage: injectedStorage,
  initialNotesState,
  initialSettings,
  initialIsIncognito,
  onRegisterCommand,
}: WebNotesOverlayProps) {
  const storage = useMemo(() => injectedStorage ?? createStorageAdapter(), [injectedStorage]);
  const [settings, setSettings] = useState<AppSettings>(initialSettings ?? DEFAULT_SETTINGS);
  const [notesListOpen, setNotesListOpen] = useState(false);
  const [securityTarget, setSecurityTarget] = useState<SecurityModalTarget>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({ open: false, x: 0, y: 0 });
  const [driveState, setDriveState] = useState<GoogleDriveUiState>(createDefaultGoogleDriveUiState);
  const [isIncognito, setIsIncognito] = useState<boolean>(
    () => initialIsIncognito ?? isIncognitoContextSync(),
  );
  const [toast, setToast] = useState('');
  const [liveUrl, setLiveUrl] = useState(pageUrl);
  const [hydrationSeq, setHydrationSeq] = useState(initialNotesState ? 1 : 0);
  const notesHydratedRef = useRef(Boolean(initialNotesState));
  const pendingCommandsRef = useRef<WebNotesCommandDetail[]>([]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2600);
  }, []);

  const controller = useNotesController({ storage });
  const {
    notesState,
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
    commitNotesState,
    handleCreateNoteAt,
    handleSaveClipToExisting,
    handleBringToFront,
    handleMoveNote,
    handleResizeNote,
    handleUpdateNoteMeta,
    handleToggleCollapse,
    handleTogglePin,
    handleHideFromWeb,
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
  } = controller;

  useEffect(() => {
    setLiveUrl(pageUrl);
  }, [pageUrl]);

  useEffect(() => {
    let active = true;
    if (initialNotesState) {
      setNotesState(initialNotesState);
    }
    Promise.all([
      initialSettings ? Promise.resolve(null) : loadSettingsWithMigration(storage),
      initialNotesState ? Promise.resolve(null) : loadStickyNotesState(storage),
      loadMasterPasswordConfig(storage),
      initialIsIncognito !== undefined
        ? Promise.resolve(initialIsIncognito)
        : detectTabIncognitoContext(),
      loadGoogleDriveUiState(storage),
    ]).then(([loadedSettings, loadedNotes, loadedMaster, detectedIncognito, loadedDrive]) => {
      if (!active) return;
      if (loadedSettings) setSettings(loadedSettings);
      if (loadedNotes) setNotesState(loadedNotes);
      setMasterConfig(loadedMaster);
      setIsIncognito(detectedIncognito);
      setDriveState(loadedDrive);
      notesHydratedRef.current = true;
      setHydrationSeq((s) => s + 1);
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
      },
    });
    const unsubscribeDrive = subscribeGoogleDriveUiState((next) => {
      setDriveState(next);
    });

    return () => {
      active = false;
      unsubscribe();
      unsubscribeDrive();
    };
    // Run only when storage adapter or clear callback changes; initial props are seed values only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearMasterSession, setMasterConfig, setNotesState, storage]);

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

  const createNoteForCurrentSite = useCallback(
    (x?: number, y?: number) => {
      const host = extractSiteHost(liveUrl);
      handleCreateNoteAt(x, y, undefined, undefined, {
        sites: host ? [host] : undefined,
        showOnAllSites: host ? false : true,
        pinned: false,
      });
    },
    [handleCreateNoteAt, liveUrl],
  );

  const focusNoteOnCurrentSite = useCallback(
    (noteId: string) => {
      const host = extractSiteHost(liveUrl);
      commitNotesState((prev) => {
        const z = nextZIndex(prev.notes);
        return {
          ...prev,
          notes: prev.notes.map((n) => {
            if (n.id !== noteId) return n;
            const alreadyMatches = shouldNoteShowOnWebUrl(
              { ...n, ...buildWebHidePatch(n, liveUrl, false, isIncognito) },
              liveUrl,
              isIncognito,
            );
            const nextSites =
              alreadyMatches || !host ? n.sites : [...(n.sites ?? []), host];
            return {
              ...n,
              sites: nextSites,
              ...buildWebHidePatch(n, liveUrl, false, isIncognito),
              collapsed: false,
              zIndex: z,
              updatedAt: Date.now(),
            };
          }),
        };
      });
      pulseFocusNote(noteId);
    },
    [commitNotesState, isIncognito, liveUrl, pulseFocusNote],
  );

  const commandHandlerRef = useRef<(cmd: WebNotesCommandDetail) => void>(() => {});
  commandHandlerRef.current = (cmd) => {
    if (cmd.type === 'create-here') {
      createNoteForCurrentSite(cmd.x, cmd.y);
    } else if (cmd.type === 'open-list') {
      setNotesListOpen(true);
    } else if (cmd.type === 'focus-note' && cmd.noteId) {
      focusNoteOnCurrentSite(cmd.noteId);
    } else if (cmd.type === 'toggle-all') {
      const nextEnabled = settings.widgets.webNotesEnabled === false;
      const nextSettings: AppSettings = {
        ...settings,
        widgets: { ...settings.widgets, webNotesEnabled: nextEnabled },
      };
      setSettings(nextSettings);
      void storage.set(SETTINGS_STORAGE_KEY, nextSettings);
    }
  };

  useEffect(() => {
    if (!notesHydratedRef.current || pendingCommandsRef.current.length === 0) return;
    const queued = pendingCommandsRef.current.splice(0);
    for (const cmd of queued) {
      commandHandlerRef.current(cmd);
    }
  }, [hydrationSeq]);

  useEffect(() => {
    if (!onRegisterCommand) return undefined;
    return onRegisterCommand((cmd) => {
      if (!notesHydratedRef.current) {
        pendingCommandsRef.current.push(cmd);
        return;
      }
      commandHandlerRef.current(cmd);
    });
  }, [onRegisterCommand]);

  const effectiveTheme = resolveEffectiveTheme(settings.themeMode, new Date().getHours());
  const loc = settings.locale;
  const webVisible = settings.widgets.webNotesEnabled !== false;
  const glassAlpha = Math.min(0.9, Math.max(0, settings.appearance.glassOpacity / 100));

  const rootStyle = {
    '--cz-accent': settings.appearance.accentColor,
    '--cz-focus-ring': effectiveTheme === 'light' ? '#0f766e' : '#fbbf24',
    '--cz-accent-text': effectiveTheme === 'light' ? '#ffffff' : '#0f172a',
    '--cz-blur': `${settings.appearance.glassBlur}px`,
    '--cz-glass-alpha': String(glassAlpha),
  } as CSSProperties;

  const hasMatchingNotes = notesState.notes.some((n) =>
    shouldNoteShowOnWebUrl(n, liveUrl, isIncognito),
  );

  return (
    <div
      className="cz-web-notes-root"
      data-theme={effectiveTheme}
      dir={loc === 'ar' ? 'rtl' : 'ltr'}
      style={rootStyle}
    >
      <StickyNotesLayer
        visible={webVisible && hasMatchingNotes}
        surfaceMode="web"
        currentPageUrl={liveUrl}
        isIncognito={isIncognito}
        notes={notesState.notes}
        unlockedMap={unlockedMap}
        masterConfigExists={Boolean(masterConfig)}
        masterSessionUnlocked={masterSessionUnlocked}
        focusedNoteId={focusedNoteId}
        locale={loc}
        onBringToFront={handleBringToFront}
        onCreateNote={(x, y) => createNoteForCurrentSite(x, y)}
        onOpenNotesList={() => setNotesListOpen(true)}
        onMove={handleMoveNote}
        onResize={handleResizeNote}
        onUpdateMeta={handleUpdateNoteMeta}
        onUpdateContent={handleUpdateNoteContent}
        onToggleCollapse={handleToggleCollapse}
        onTogglePin={handleTogglePin}
        onHideNote={(id) => {
          handleHideFromWeb(id, liveUrl, isIncognito);
          showToast(t(loc, 'notes.webHiddenToast'));
        }}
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
            clip: extractClipFromContextTarget(e.target, document.title, liveUrl),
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
        currentPageUrl={liveUrl}
        isIncognito={isIncognito}
        onClose={() => setNotesListOpen(false)}
        onCreateNote={() => createNoteForCurrentSite()}
        onFocusNote={focusNoteOnCurrentSite}
        onTogglePin={handleTogglePin}
        onUpdateMeta={handleUpdateNoteMeta}
        onDeleteNote={handleDeleteNote}
        onOpenSecurity={() => setSecurityTarget({ kind: 'master' })}
        onLockAll={handleLockAll}
        driveState={driveState}
        onConnectDrive={() => {
          void connectGoogleDrive().then((res) => {
            if (res.state) setDriveState(res.state);
            else if (!res.ok && res.error) showToast(res.error);
          });
        }}
        onDisconnectDrive={() => {
          void disconnectGoogleDrive().then((res) => {
            if (res.state) setDriveState(res.state);
          });
        }}
        onSyncDriveNow={() => {
          void syncGoogleDriveNow('merge').then((res) => {
            if (res.state) setDriveState(res.state);
            else if (!res.ok && res.error) showToast(res.error);
          });
        }}
      />

      <NotesContextMenu
        menu={contextMenu}
        locale={loc}
        notes={notesState.notes}
        currentPageUrl={liveUrl}
        notesEnabled={webVisible}
        hasUnlockedSession={masterSessionUnlocked || Object.keys(unlockedSessions).length > 0}
        onClose={() => setContextMenu((prev) => ({ ...prev, open: false }))}
        onCreateNoteAt={(x, y) => createNoteForCurrentSite(x, y)}
        onSaveClipToNew={(clip, x, y) => {
          const host = extractSiteHost(liveUrl);
          const content = mergeClipIntoContent(emptyNoteContent(), clip);
          const title = clip.pageTitle?.trim().slice(0, 48) || '';
          handleCreateNoteAt(x, y, content, title, {
            sites: host ? [host] : undefined,
            pinned: false,
          });
          showToast(t(loc, 'notes.savedToast', { title: title || t(loc, 'notes.untitled') }));
        }}
        onSaveClipToExisting={(noteId, clip) => {
          const updated = handleSaveClipToExisting(noteId, clip, liveUrl, isIncognito);
          if (updated) {
            showToast(t(loc, 'notes.savedToast', { title: updated.title || t(loc, 'notes.untitled') }));
          }
        }}
        onFocusNote={focusNoteOnCurrentSite}
        onOpenNotesList={() => setNotesListOpen(true)}
        onToggleNotesVisibility={() => {
          const nextSettings: AppSettings = {
            ...settings,
            widgets: { ...settings.widgets, webNotesEnabled: !webVisible },
          };
          setSettings(nextSettings);
          void storage.set(SETTINGS_STORAGE_KEY, nextSettings);
        }}
        onOpenSecurity={() => setSecurityTarget({ kind: 'master' })}
        onLockAll={handleLockAll}
        onOpenSettings={() => setNotesListOpen(true)}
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

      {toast && (
        <div className="cz-notes-toast" role="status">
          {toast}
        </div>
      )}

      <CursorEffectsLayer
        cursor={settings.cursor}
        accentColor={settings.appearance.accentColor}
        effectiveTheme={effectiveTheme}
        scope="web"
        includeShadowStyle={true}
      />
    </div>
  );
}
