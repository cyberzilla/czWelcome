import { useEffect, useRef, useState } from 'react';
import {
  IconKey,
  IconList,
  IconLock,
  IconNote,
  IconPin,
  IconPlus,
  IconSettings,
} from '../../components/Icons';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';
import { doesNoteMatchWebUrlRule } from './notesStore';
import type { PendingNoteClip, StickyNote } from './notesStore';
import { bindEscapeKey, bindOutsideMouseDown, getActiveElementInRoot } from './shadowDom';

export interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  clip?: PendingNoteClip | null;
}

export interface NotesContextMenuProps {
  menu: ContextMenuState;
  locale: Locale;
  notes: StickyNote[];
  currentPageUrl?: string;
  notesEnabled: boolean;
  hasUnlockedSession: boolean;
  onClose: () => void;
  onCreateNoteAt: (x: number, y: number) => void;
  onSaveClipToNew: (clip: PendingNoteClip, x: number, y: number) => void;
  onSaveClipToExisting: (noteId: string, clip: PendingNoteClip) => void;
  onFocusNote: (noteId: string) => void;
  onOpenNotesList: () => void;
  onToggleNotesVisibility: () => void;
  onOpenSecurity: () => void;
  onLockAll: () => void;
  onOpenSettings: () => void;
}

export function NotesContextMenu({
  menu,
  locale,
  notes,
  currentPageUrl,
  notesEnabled,
  hasUnlockedSession,
  onClose,
  onCreateNoteAt,
  onSaveClipToNew,
  onSaveClipToExisting,
  onFocusNote,
  onOpenNotesList,
  onToggleNotesVisibility,
  onOpenSecurity,
  onLockAll,
  onOpenSettings,
}: NotesContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [showSaveTargets, setShowSaveTargets] = useState(true);
  const [showNotesList, setShowNotesList] = useState(true);

  const visibleNotes = currentPageUrl
    ? notes.filter((n) => doesNoteMatchWebUrlRule(n, currentPageUrl))
    : notes;

  useEffect(() => {
    if (!menu.open) return;
    setShowSaveTargets(Boolean(menu.clip));
    setShowNotesList(visibleNotes.length > 0 && visibleNotes.length <= 8);

    const unbindMouse = bindOutsideMouseDown(menuRef.current, onClose);
    const unbindEsc = bindEscapeKey(menuRef.current, (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    });
    const onArrowKey = (event: KeyboardEvent) => {
      if (!menuRef.current) return;
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = Array.from(
        menuRef.current.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)'),
      );
      if (items.length === 0) return;
      const active = getActiveElementInRoot(menuRef.current) as HTMLButtonElement | null;
      const idx = active ? items.indexOf(active) : -1;
      event.preventDefault();
      if (event.key === 'ArrowDown') {
        items[(idx + 1) % items.length].focus();
      } else {
        items[(idx - 1 + items.length) % items.length].focus();
      }
    };

    const root = menuRef.current?.getRootNode?.() ?? document;
    root.addEventListener('keydown', onArrowKey as EventListener);
    const raf = window.requestAnimationFrame(() => {
      const first = menuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]');
      first?.focus();
    });

    return () => {
      window.cancelAnimationFrame(raf);
      unbindMouse();
      unbindEsc();
      root.removeEventListener('keydown', onArrowKey as EventListener);
    };
  }, [menu.open, menu.clip, visibleNotes.length, onClose]);

  if (!menu.open) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  const menuW = 264;
  const estH = 340;
  const left = Math.max(8, Math.min(menu.x, vw - menuW - 8));
  const top = Math.max(8, Math.min(menu.y, vh - estH - 8));

  const sortedNotes = [...visibleNotes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
  const clip = menu.clip;

  return (
    <div
      ref={menuRef}
      className="cz-context-menu cz-custom-scroll"
      role="menu"
      aria-label={t(locale, 'notes.stickyTitle')}
      style={{ left: `${left}px`, top: `${top}px` }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {clip && (
        <div className="cz-ctx-group">
          <button
            type="button"
            role="menuitem"
            className="cz-ctx-item cz-ctx-section-btn"
            aria-expanded={showSaveTargets}
            onClick={() => setShowSaveTargets((prev) => !prev)}
          >
            <IconNote size={14} />
            <span>{t(locale, 'notes.saveToNotes')}</span>
          </button>
          {showSaveTargets && (
            <div className="cz-ctx-sublist cz-custom-scroll">
              <button
                type="button"
                role="menuitem"
                className="cz-ctx-item cz-ctx-subitem"
                onClick={() => {
                  onSaveClipToNew(clip, menu.x, menu.y);
                  onClose();
                }}
              >
                <IconPlus size={13} />
                <span>{t(locale, 'notes.saveToNewNote')}</span>
              </button>
              {sortedNotes.map((note) => (
                <button
                  key={`save-${note.id}`}
                  type="button"
                  role="menuitem"
                  className="cz-ctx-item cz-ctx-subitem"
                  onClick={() => {
                    onSaveClipToExisting(note.id, clip);
                    onClose();
                  }}
                >
                  <span className={`cz-note-dot cz-swatch-${note.color}`} aria-hidden="true" />
                  <span className="cz-ctx-note-label">
                    {note.title.trim() || t(locale, 'notes.untitled')}
                  </span>
                  {note.locked && <IconLock size={11} />}
                </button>
              ))}
            </div>
          )}
          <div className="cz-ctx-divider" />
        </div>
      )}

      <div className="cz-ctx-group">
        <button
          type="button"
          role="menuitem"
          className="cz-ctx-item"
          onClick={() => {
            onCreateNoteAt(menu.x, menu.y);
            onClose();
          }}
        >
          <IconPlus size={14} />
          <span>{t(locale, 'notes.newNote')}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          className="cz-ctx-item"
          onClick={() => {
            onOpenNotesList();
            onClose();
          }}
        >
          <IconList size={14} />
          <span>
            {t(locale, 'notes.list')} ({visibleNotes.length})
          </span>
        </button>

        {sortedNotes.length > 0 && showNotesList && (
          <div className="cz-ctx-sublist">
            {sortedNotes.map((note) => (
              <button
                key={`open-${note.id}`}
                type="button"
                role="menuitem"
                className="cz-ctx-item cz-ctx-subitem"
                onClick={() => {
                  onFocusNote(note.id);
                  onClose();
                }}
              >
                <span className={`cz-note-dot cz-swatch-${note.color}`} aria-hidden="true" />
                <span className="cz-ctx-note-label">
                  {note.title.trim() || t(locale, 'notes.untitled')}
                </span>
                {note.locked && <IconLock size={11} />}
                {note.pinned && <IconPin size={11} />}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="cz-ctx-divider" />

      <div className="cz-ctx-group">
        <button
          type="button"
          role="menuitem"
          className="cz-ctx-item"
          onClick={() => {
            onToggleNotesVisibility();
            onClose();
          }}
        >
          <IconPin size={14} />
          <span>{t(locale, notesEnabled ? 'notes.hideAllNotes' : 'notes.showAllNotes')}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          className="cz-ctx-item"
          onClick={() => {
            onOpenSecurity();
            onClose();
          }}
        >
          <IconKey size={14} />
          <span>{t(locale, 'notes.masterPassword')}</span>
        </button>

        {hasUnlockedSession && (
          <button
            type="button"
            role="menuitem"
            className="cz-ctx-item"
            onClick={() => {
              onLockAll();
              onClose();
            }}
          >
            <IconLock size={14} />
            <span>{t(locale, 'notes.lockAll')}</span>
          </button>
        )}
      </div>

      <div className="cz-ctx-divider" />

      <button
        type="button"
        role="menuitem"
        className="cz-ctx-item"
        onClick={() => {
          onOpenSettings();
          onClose();
        }}
      >
        <IconSettings size={14} />
        <span>{t(locale, 'notes.openSettings')}</span>
      </button>
    </div>
  );
}
