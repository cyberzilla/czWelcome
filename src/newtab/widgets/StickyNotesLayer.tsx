import { useEffect, useRef, useState } from 'react';
import { IconClose } from '../../components/Icons';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';
import { StickyNoteCard } from './StickyNoteCard';
import { shouldNoteShowOnWebUrl } from './notesStore';
import { bindEscapeKey } from './shadowDom';
import type { NoteContentPayload, NoteMediaItem, StickyNote } from './notesStore';

export interface StickyNotesLayerProps {
  visible: boolean;
  notes: StickyNote[];
  unlockedMap: Record<string, NoteContentPayload>;
  masterConfigExists: boolean;
  masterSessionUnlocked: boolean;
  focusedNoteId: string | null;
  locale: Locale;
  surfaceMode?: 'newtab' | 'web';
  currentPageUrl?: string;
  isIncognito?: boolean;
  onBringToFront: (id: string) => void;
  onCreateNote: (x?: number, y?: number) => void;
  onOpenNotesList: () => void;
  onMove: (id: string, x: number, y: number, commit: boolean) => void;
  onResize: (id: string, width: number, height: number, commit: boolean) => void;
  onUpdateMeta: (
    id: string,
    patch: Partial<
      Pick<
        StickyNote,
        | 'title'
        | 'color'
        | 'opacity'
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
  onUpdateContent: (id: string, content: NoteContentPayload) => void;
  onToggleCollapse: (id: string) => void;
  onTogglePin: (id: string) => void;
  onHideNote?: (id: string) => void;
  onDelete: (id: string) => void;
  onLockNote: (id: string, opts: { mode: 'own' | 'master'; password?: string }) => Promise<void>;
  onRemoveNoteLock: (id: string) => Promise<void>;
  onLockNow: (id: string) => void;
  onUnlockWithPassword: (id: string, password: string) => Promise<boolean>;
  onUnlockWithMasterSession: (id: string) => Promise<boolean>;
  onContextMenuOnNote?: (event: React.MouseEvent, noteId: string) => void;
}

export function StickyNotesLayer({
  visible,
  notes,
  unlockedMap,
  masterConfigExists,
  masterSessionUnlocked,
  focusedNoteId,
  locale,
  surfaceMode = 'newtab',
  currentPageUrl,
  isIncognito = false,
  onBringToFront,
  onCreateNote,
  onOpenNotesList,
  onMove,
  onResize,
  onUpdateMeta,
  onUpdateContent,
  onToggleCollapse,
  onTogglePin,
  onHideNote,
  onDelete,
  onLockNote,
  onRemoveNoteLock,
  onLockNow,
  onUnlockWithPassword,
  onUnlockWithMasterSession,
  onContextMenuOnNote,
}: StickyNotesLayerProps) {
  const [previewMedia, setPreviewMedia] = useState<NoteMediaItem | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!previewMedia) return;
    return bindEscapeKey(layerRef.current, (event) => {
      event.stopPropagation();
      setPreviewMedia(null);
    });
  }, [previewMedia]);

  if (!visible) return null;

  const visibleNotes =
    surfaceMode === 'web' && currentPageUrl
      ? notes.filter((n) => shouldNoteShowOnWebUrl(n, currentPageUrl, isIncognito))
      : notes.filter((n) => n.pinned);

  return (
    <>
      <div
        ref={layerRef}
        className="cz-sticky-layer"
        aria-label={t(locale, 'notes.stickyTitle')}
      >
        {visibleNotes.map((note) => (
          <StickyNoteCard
            key={note.id}
            note={note}
            unlockedContent={unlockedMap[note.id]}
            masterConfigExists={masterConfigExists}
            masterSessionUnlocked={masterSessionUnlocked}
            locale={locale}
            isFocused={focusedNoteId === note.id}
            surfaceMode={surfaceMode}
            currentPageUrl={currentPageUrl}
            isIncognito={isIncognito}
            onBringToFront={onBringToFront}
            onCreateNote={onCreateNote}
            onOpenNotesList={onOpenNotesList}
            onMove={onMove}
            onResize={onResize}
            onUpdateMeta={onUpdateMeta}
            onUpdateContent={onUpdateContent}
            onToggleCollapse={onToggleCollapse}
            onTogglePin={onTogglePin}
            onHideNote={onHideNote}
            onDelete={onDelete}
            onLockNote={onLockNote}
            onRemoveNoteLock={onRemoveNoteLock}
            onLockNow={onLockNow}
            onUnlockWithPassword={onUnlockWithPassword}
            onUnlockWithMasterSession={onUnlockWithMasterSession}
            onPreviewImage={setPreviewMedia}
            onContextMenuOnNote={onContextMenuOnNote}
          />
        ))}
      </div>

      {previewMedia && (
        <div
          className="cz-modal-backdrop cz-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={previewMedia.caption || t(locale, 'notes.previewImage')}
          onClick={() => setPreviewMedia(null)}
        >
          <div className="cz-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="cz-icon-pill cz-lightbox-close"
              aria-label={t(locale, 'notes.closePreview')}
              onClick={() => setPreviewMedia(null)}
            >
              <IconClose size={16} />
            </button>
            <img src={previewMedia.src} alt={previewMedia.caption || t(locale, 'notes.previewImage')} />
            {previewMedia.caption && <p>{previewMedia.caption}</p>}
          </div>
        </div>
      )}
    </>
  );
}
