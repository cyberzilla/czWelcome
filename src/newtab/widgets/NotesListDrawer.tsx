import { useEffect, useRef, useState } from 'react';
import {
  IconClose,
  IconCloud,
  IconGlobe,
  IconKey,
  IconLock,
  IconLogOut,
  IconPin,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUnlock,
} from '../../components/Icons';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';
import {
  createDefaultGoogleDriveUiState,
  formatSyncStatusText,
  getAccountDisplayName,
  getAccountInitials,
  isSafeAvatarSrc,
} from '../sync/driveSync';
import type { GoogleDriveUiState } from '../sync/driveSync';
import type { MasterPasswordConfig } from './notesCrypto';
import {
  doesNoteMatchWebUrlRule,
  extractSiteHost,
} from './notesStore';
import type { NoteContentPayload, StickyNote } from './notesStore';
import { NoteSitesPanel } from './NoteSitesPanel';
import { bindEscapeKey } from './shadowDom';

export interface NotesListDrawerProps {
  open: boolean;
  locale: Locale;
  notes: StickyNote[];
  unlockedMap: Record<string, NoteContentPayload>;
  masterConfig: MasterPasswordConfig | null;
  masterSessionUnlocked: boolean;
  currentPageUrl?: string;
  isIncognito?: boolean;
  onClose: () => void;
  onCreateNote: () => void;
  onFocusNote: (id: string) => void;
  onTogglePin: (id: string) => void;
  onUpdateMeta?: (
    id: string,
    patch: Partial<
      Pick<
        StickyNote,
        | 'pinned'
        | 'sites'
        | 'showOnAllSites'
        | 'webHidden'
        | 'hiddenSites'
        | 'privateWebHidden'
        | 'privateHiddenSites'
      >
    >,
  ) => void;
  onDeleteNote: (id: string) => void;
  onOpenSecurity: () => void;
  onLockAll: () => void;
  driveState?: GoogleDriveUiState;
  onConnectDrive?: () => void;
  onDisconnectDrive?: () => void;
  onSyncDriveNow?: () => void;
  onOpenSyncSettings?: () => void;
}

export function NotesListDrawer({
  open,
  locale,
  notes,
  unlockedMap,
  masterConfig,
  masterSessionUnlocked,
  currentPageUrl,
  isIncognito = false,
  onClose,
  onCreateNote,
  onFocusNote,
  onTogglePin,
  onUpdateMeta,
  onDeleteNote,
  onOpenSecurity,
  onLockAll,
  driveState,
  onConnectDrive,
  onDisconnectDrive,
  onSyncDriveNow,
  onOpenSyncSettings,
}: NotesListDrawerProps) {
  const [query, setQuery] = useState('');
  const [listScope, setListScope] = useState<'site' | 'all'>('site');
  const [confirmDeleteNote, setConfirmDeleteNote] = useState<StickyNote | null>(null);
  const [sitesNoteId, setSitesNoteId] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const confirmRef = useRef<StickyNote | null>(null);
  const sitesIdRef = useRef<string | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  confirmRef.current = confirmDeleteNote;
  sitesIdRef.current = sitesNoteId;

  const sitesNote = sitesNoteId ? notes.find((n) => n.id === sitesNoteId) ?? null : null;

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setListScope('site');
    setConfirmDeleteNote(null);
    setSitesNoteId(null);
  }, [open, currentPageUrl]);

  useEffect(() => {
    if (!open) return;
    return bindEscapeKey(drawerRef.current, (event) => {
      event.stopPropagation();
      if (confirmRef.current) {
        setConfirmDeleteNote(null);
      } else if (sitesIdRef.current) {
        setSitesNoteId(null);
      } else {
        onClose();
      }
    });
  }, [open, onClose]);

  const effectiveDriveState = driveState ?? createDefaultGoogleDriveUiState();
  const driveAccount = effectiveDriveState.account;
  const rawAvatar = driveAccount?.avatarDataUrl || driveAccount?.picture || '';
  const avatarSrc = isSafeAvatarSrc(rawAvatar) ? rawAvatar : '';

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarSrc]);

  if (!open) return null;

  const hasSiteScope = Boolean(currentPageUrl && extractSiteHost(currentPageUrl));
  const trimmedQuery = query.trim().toLowerCase();
  const sorted = [...notes].sort((a, b) => b.updatedAt - a.updatedAt);
  const siteMatchedNotes = hasSiteScope
    ? sorted.filter((note) => doesNoteMatchWebUrlRule(note, currentPageUrl!))
    : sorted;
  const scopedNotes = hasSiteScope && listScope === 'site' ? siteMatchedNotes : sorted;
  const filtered = scopedNotes.filter((note) => {
    if (!trimmedQuery) return true;
    const title = (note.title || t(locale, 'notes.untitled')).toLowerCase();
    if (title.includes(trimmedQuery)) return true;
    const content = note.locked ? unlockedMap[note.id] : note.content;
    if (content && content.body.toLowerCase().includes(trimmedQuery)) return true;
    if (content && content.checklist.some((c) => c.text.toLowerCase().includes(trimmedQuery))) {
      return true;
    }
    return false;
  });

  const hasUnlockedSession = masterSessionUnlocked || Object.keys(unlockedMap).length > 0;
  const masterStateClass = masterConfig ? (masterSessionUnlocked ? ' is-open' : ' is-set') : '';
  const masterStatusText = masterConfig
    ? masterSessionUnlocked
      ? t(locale, 'notes.masterUnlocked')
      : t(locale, 'notes.masterSet')
    : t(locale, 'notes.masterNotSet');

  const isDriveSyncing = effectiveDriveState.status === 'syncing';
  const syncDotClass = !effectiveDriveState.connected
    ? 'is-offline'
    : `is-${effectiveDriveState.status}`;
  const syncAccountName = effectiveDriveState.connected
    ? getAccountDisplayName(driveAccount)
    : t(locale, 'sync.title');
  const syncAccountEmail =
    effectiveDriveState.connected && driveAccount?.email && driveAccount.email !== syncAccountName
      ? driveAccount.email
      : '';
  const syncStatusLabel = formatSyncStatusText(effectiveDriveState, locale);

  return (
    <div
      ref={drawerRef}
      className="cz-modal-backdrop cz-notes-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, 'notes.list')}
      onClick={onClose}
    >
      <aside className="cz-notes-drawer" onClick={(e) => e.stopPropagation()}>
        <header className="cz-notes-drawer-header">
          <div className="cz-notes-drawer-titleblock">
            <h2>{t(locale, 'notes.stickyTitle')}</h2>
            <p className="cz-notes-drawer-meta">
              {hasSiteScope && listScope === 'site' ? (
                t(locale, 'notes.siteRegisteredCount', { count: siteMatchedNotes.length })
              ) : (
                <>
                  {t(locale, 'notes.pinnedCount', {
                    count: notes.filter((n) => n.pinned).length,
                  })}
                  {' · '}
                  {t(locale, 'notes.hiddenCount', {
                    count: notes.filter((n) => !n.pinned).length,
                  })}
                </>
              )}
            </p>
          </div>
          <div className="cz-notes-drawer-head-btns">
            <button
              type="button"
              className="cz-notes-new-btn"
              onClick={() => {
                onCreateNote();
                onClose();
              }}
            >
              <IconPlus size={14} />
              <span>{t(locale, 'notes.newNote')}</span>
            </button>
            <button
              type="button"
              className="cz-icon-pill cz-note-modal-close"
              aria-label={t(locale, 'notes.closeMenu')}
              onClick={onClose}
            >
              <IconClose size={15} />
            </button>
          </div>
        </header>

        {hasSiteScope && (
          <div className="cz-notes-scope-tabs" role="group" aria-label={t(locale, 'notes.list')}>
            <button
              type="button"
              className={`cz-notes-scope-btn${listScope === 'site' ? ' is-active' : ''}`}
              aria-pressed={listScope === 'site'}
              onClick={() => setListScope('site')}
            >
              {t(locale, 'notes.filterThisSite')} ({siteMatchedNotes.length})
            </button>
            <button
              type="button"
              className={`cz-notes-scope-btn${listScope === 'all' ? ' is-active' : ''}`}
              aria-pressed={listScope === 'all'}
              onClick={() => setListScope('all')}
            >
              {t(locale, 'notes.filterAllNotes')} ({notes.length})
            </button>
          </div>
        )}

        <label className="cz-notes-search">
          <IconSearch size={14} />
          <input
            type="search"
            aria-label={t(locale, 'notes.searchPlaceholder')}
            placeholder={t(locale, 'notes.searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <div className="cz-notes-drawer-list cz-custom-scroll">
          {scopedNotes.length === 0 ? (
            <div className="cz-notes-empty-card">
              <p>
                {hasSiteScope && listScope === 'site'
                  ? t(locale, 'notes.siteListEmpty')
                  : t(locale, 'notes.empty')}
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="cz-notes-empty-card">
              <p>{t(locale, 'notes.noMatches')}</p>
            </div>
          ) : (
            filtered.map((note) => {
              const unlocked = unlockedMap[note.id];
              const isLockedView = note.locked && !unlocked;
              const content = note.locked ? unlocked : note.content;
              const previewText = isLockedView
                ? t(locale, 'notes.masterLocked')
                : content?.body.trim().split('\n')[0] ||
                  content?.checklist[0]?.text ||
                  (content && content.media.length > 0
                    ? `${content.media.length} media`
                    : '');
              const title = note.title.trim() || t(locale, 'notes.untitled');

              return (
                <div
                  key={note.id}
                  className={`cz-notes-list-row cz-note-accent-${note.color}${note.pinned ? ' is-pinned' : ''}`}
                >
                  <button
                    type="button"
                    className="cz-notes-list-main"
                    onClick={() => {
                      onFocusNote(note.id);
                      onClose();
                    }}
                  >
                    <span className={`cz-note-dot cz-swatch-${note.color}`} aria-hidden="true" />
                    <span className="cz-notes-list-copy">
                      <span className="cz-notes-list-title">
                        {isLockedView ? (
                          <IconLock size={12} />
                        ) : note.locked ? (
                          <IconUnlock size={12} />
                        ) : null}
                        <span>{title}</span>
                      </span>
                      {previewText && <span className="cz-notes-list-preview">{previewText}</span>}
                      {(note.showOnAllSites || (note.sites?.length ?? 0) > 0) && (
                        <span className="cz-notes-list-sites">
                          <IconGlobe size={11} />
                          <span>
                            {note.showOnAllSites
                              ? t(locale, 'notes.allWebsites')
                              : note.sites!.length === 1
                                ? note.sites![0]
                                : t(locale, 'notes.sitesCount', { count: note.sites!.length })}
                          </span>
                        </span>
                      )}
                      {note.pendingClips && note.pendingClips.length > 0 && (
                        <span className="cz-notes-list-pending">
                          {t(locale, 'notes.pendingClips', { count: note.pendingClips.length })}
                        </span>
                      )}
                    </span>
                  </button>
                  <div className="cz-notes-list-btns">
                    {onUpdateMeta && (
                      <button
                        type="button"
                        className={`cz-sticky-icon-btn${note.showOnAllSites || (note.sites?.length ?? 0) > 0 ? ' is-active' : ''}`}
                        aria-label={t(locale, 'notes.websitesTitle')}
                        title={t(locale, 'notes.websitesTitle')}
                        onClick={() => setSitesNoteId(note.id)}
                      >
                        <IconGlobe size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`cz-sticky-icon-btn${note.pinned ? ' is-active' : ''}`}
                      aria-label={note.pinned ? t(locale, 'notes.hideFromCanvas') : t(locale, 'notes.showOnCanvas')}
                      title={note.pinned ? t(locale, 'notes.hideFromCanvas') : t(locale, 'notes.showOnCanvas')}
                      aria-pressed={note.pinned}
                      onClick={() => onTogglePin(note.id)}
                    >
                      <IconPin size={13} />
                    </button>
                    <button
                      type="button"
                      className="cz-sticky-icon-btn is-danger"
                      aria-label={t(locale, 'notes.delete')}
                      title={t(locale, 'notes.delete')}
                      onClick={() => setConfirmDeleteNote(note)}
                    >
                      <IconTrash size={13} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <footer className="cz-notes-drawer-footer">
          <div className="cz-notes-sync-bar" data-testid="notes-drive-sync-bar">
            <div
              className={`cz-notes-sync-identity${onOpenSyncSettings ? ' is-clickable' : ''}`}
              onClick={onOpenSyncSettings}
              role={onOpenSyncSettings ? 'button' : undefined}
              tabIndex={onOpenSyncSettings ? 0 : undefined}
              onKeyDown={
                onOpenSyncSettings
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenSyncSettings();
                      }
                    }
                  : undefined
              }
            >
              <span className="cz-notes-sync-avatar" aria-hidden="true">
                {avatarSrc && !avatarFailed ? (
                  <img
                    src={avatarSrc}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                  />
                ) : effectiveDriveState.connected ? (
                  <span className="cz-notes-sync-initials">
                    {getAccountInitials(driveAccount)}
                  </span>
                ) : (
                  <IconCloud size={15} />
                )}
              </span>

              <span className="cz-notes-sync-copy">
                <strong>{syncAccountName}</strong>
                {syncAccountEmail && (
                  <small className="cz-notes-sync-email">{syncAccountEmail}</small>
                )}
                <small className="cz-notes-sync-status">
                  <span className={`cz-notes-sync-dot ${syncDotClass}`} aria-hidden="true" />
                  <span>{syncStatusLabel}</span>
                </small>
              </span>
            </div>

            <div className="cz-notes-sync-actions">
              {effectiveDriveState.connected ? (
                <>
                  {onSyncDriveNow && (
                    <button
                      type="button"
                      className={`cz-sticky-icon-btn${isDriveSyncing ? ' is-spinning' : ''}`}
                      aria-label={t(locale, 'sync.now')}
                      title={t(locale, 'sync.now')}
                      disabled={isDriveSyncing}
                      onClick={onSyncDriveNow}
                    >
                      <IconRefresh size={14} />
                    </button>
                  )}
                  {onDisconnectDrive && (
                    <button
                      type="button"
                      className="cz-sticky-icon-btn"
                      aria-label={t(locale, 'sync.disconnect')}
                      title={t(locale, 'sync.disconnect')}
                      onClick={onDisconnectDrive}
                    >
                      <IconLogOut size={14} />
                    </button>
                  )}
                </>
              ) : (
                onConnectDrive && (
                  <button
                    type="button"
                    className="cz-notes-sync-connect-btn"
                    disabled={isDriveSyncing || effectiveDriveState.configAvailable === false}
                    onClick={onConnectDrive}
                  >
                    {isDriveSyncing ? t(locale, 'sync.connecting') : t(locale, 'sync.connectShort')}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="cz-notes-master-row">
            <button
              type="button"
              className="cz-notes-master-btn"
              onClick={onOpenSecurity}
            >
              <span className={`cz-notes-master-icon${masterStateClass}`} aria-hidden="true">
                <IconKey size={14} />
              </span>
              <span className="cz-notes-master-copy">
                <strong>{t(locale, 'notes.masterPassword')}</strong>
                <small>{masterStatusText}</small>
              </span>
              <span className={`cz-notes-master-dot${masterStateClass}`} aria-hidden="true" />
            </button>
            {hasUnlockedSession && (
              <button
                type="button"
                className="cz-notes-lockall-btn"
                onClick={onLockAll}
              >
                <IconLock size={13} />
                <span>{t(locale, 'notes.lockAll')}</span>
              </button>
            )}
          </div>
        </footer>

        {sitesNote && onUpdateMeta && (
          <div
            className="cz-sticky-internal-backdrop cz-drawer-internal-backdrop"
            onClick={() => setSitesNoteId(null)}
          >
            <div
              className="cz-sticky-internal-dialog cz-drawer-internal-dialog cz-custom-scroll"
              role="dialog"
              aria-modal="true"
              aria-label={t(locale, 'notes.websitesTitle')}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="cz-sticky-dialog-head">
                <h3>
                  <IconGlobe size={15} />
                  <span>{t(locale, 'notes.websitesTitle')}</span>
                </h3>
                <button
                  type="button"
                  className="cz-sticky-icon-btn"
                  aria-label={t(locale, 'notes.closeMenu')}
                  onClick={() => setSitesNoteId(null)}
                >
                  <IconClose size={14} />
                </button>
              </div>
              <p className="cz-sticky-dialog-note-name">
                {sitesNote.title.trim() || t(locale, 'notes.untitled')}
              </p>
              <NoteSitesPanel
                note={sitesNote}
                locale={locale}
                currentPageUrl={currentPageUrl}
                isIncognito={isIncognito}
                onUpdateSites={(id, patch) => onUpdateMeta(id, patch)}
                onClose={() => setSitesNoteId(null)}
              />
            </div>
          </div>
        )}

        {confirmDeleteNote && (
          <div
            className="cz-sticky-internal-backdrop cz-drawer-internal-backdrop"
            onClick={() => setConfirmDeleteNote(null)}
          >
            <div
              className="cz-sticky-internal-dialog cz-drawer-internal-dialog cz-custom-scroll"
              role="alertdialog"
              aria-modal="true"
              aria-label={t(locale, 'notes.deleteConfirm')}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="cz-sticky-dialog-head">
                <h3>
                  <IconTrash size={15} />
                  <span>{t(locale, 'notes.deleteConfirm')}</span>
                </h3>
                <button
                  type="button"
                  className="cz-sticky-icon-btn"
                  aria-label={t(locale, 'notes.closeMenu')}
                  onClick={() => setConfirmDeleteNote(null)}
                >
                  <IconClose size={14} />
                </button>
              </div>
              <p className="cz-sticky-dialog-note-name">
                {confirmDeleteNote.title.trim() || t(locale, 'notes.untitled')}
              </p>
              <p className="cz-sticky-dialog-copy">
                {t(locale, 'notes.deleteConfirmHint')}
              </p>
              <div className="cz-sticky-dialog-right">
                <button
                  type="button"
                  className="cz-sticky-secondary-btn"
                  onClick={() => setConfirmDeleteNote(null)}
                >
                  {t(locale, 'notes.cancel')}
                </button>
                <button
                  type="button"
                  className="cz-sticky-danger-btn"
                  onClick={() => {
                    const id = confirmDeleteNote.id;
                    setConfirmDeleteNote(null);
                    onDeleteNote(id);
                  }}
                >
                  {t(locale, 'notes.delete')}
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
