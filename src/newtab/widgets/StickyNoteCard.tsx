import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  IconBulletList,
  IconCheckSquare,
  IconClose,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconGlobe,
  IconImage,
  IconList,
  IconLock,
  IconMaximize,
  IconMinimize,
  IconMoreHorizontal,
  IconNote,
  IconPlus,
  IconTrash,
  IconUnlock,
  IconVideo,
} from '../../components/Icons';
import { makeUniqueId } from '../../core/id';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';
import {
  applyRangeToSelection,
  bindEscapeKey,
  bindOutsideMouseDown,
  getRangeInsideContainer,
  getSelectionForNode,
} from './shadowDom';
import { NoteSitesPanel } from './NoteSitesPanel';
import {
  MAX_NOTE_HEIGHT,
  MAX_NOTE_WIDTH,
  MIN_NOTE_HEIGHT,
  MIN_NOTE_WIDTH,
  NOTE_COLORS,
  clampNoteOpacity,
  clampNotePosition,
  createInlineCheckElement,
  createInlineMediaElement,
  elementChildrenToSafeHtml,
  getEffectiveNoteHtml,
  htmlStringToFragment,
  htmlToPlainText,
  normalizeImageSrc,
  normalizeSafeHttpUrl,
  parseVideoSource,
  plainTextToHtml,
  readImageFileAsDataUrl,
  readVideoFileAsDataUrl,
  sanitizeNoteHtml,
} from './notesStore';
import type { NoteColorId, NoteContentPayload, NoteMediaItem, StickyNote } from './notesStore';

const COLOR_LABELS: Record<NoteColorId, Record<Locale, string>> = {
  amber: { en: 'Yellow', id: 'Kuning', ar: 'أصفر' },
  sage: { en: 'Green', id: 'Hijau', ar: 'أخضر' },
  rose: { en: 'Pink', id: 'Merah muda', ar: 'وردي' },
  purple: { en: 'Purple', id: 'Ungu', ar: 'بنفسجي' },
  sky: { en: 'Blue', id: 'Biru', ar: 'أزرق' },
  slate: { en: 'Charcoal', id: 'Abu gelap', ar: 'رمادي داكن' },
  transparent: { en: 'Transparent', id: 'Transparan', ar: 'شفاف' },
};

interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeThrough: boolean;
  insertUnorderedList: boolean;
}

const DEFAULT_FORMATS: ActiveFormats = {
  bold: false,
  italic: false,
  underline: false,
  strikeThrough: false,
  insertUnorderedList: false,
};

function queryActiveFormats(): ActiveFormats {
  if (typeof document === 'undefined' || typeof document.queryCommandState !== 'function') {
    return DEFAULT_FORMATS;
  }
  const safeQuery = (cmd: string): boolean => {
    try {
      return Boolean(document.queryCommandState(cmd));
    } catch {
      return false;
    }
  };
  return {
    bold: safeQuery('bold'),
    italic: safeQuery('italic'),
    underline: safeQuery('underline'),
    strikeThrough: safeQuery('strikeThrough'),
    insertUnorderedList: safeQuery('insertUnorderedList'),
  };
}

function placeCaretAt(node: Node, atEnd = false, scopeEl?: HTMLElement | null): void {
  const sel = getSelectionForNode(scopeEl ?? node);
  if (!sel) return;
  const range = document.createRange();
  if (node.nodeType === Node.TEXT_NODE) {
    const len = (node.textContent ?? '').length;
    range.setStart(node, atEnd ? len : 0);
  } else {
    range.selectNodeContents(node);
  }
  range.collapse(!atEnd);
  sel.removeAllRanges();
  sel.addRange(range);
}

function isRangeAtStartOf(range: Range, container: HTMLElement): boolean {
  if (!range.collapsed) return false;
  const testRange = document.createRange();
  testRange.selectNodeContents(container);
  testRange.setEnd(range.startContainer, range.startOffset);
  return testRange.toString().length === 0;
}

export const LOCKED_NOTE_WIDTH = 312;
export const COLLAPSED_BUBBLE_SIZE = 48;

export interface StickyNoteCardProps {
  note: StickyNote;
  unlockedContent?: NoteContentPayload;
  masterConfigExists: boolean;
  masterSessionUnlocked: boolean;
  locale: Locale;
  isFocused?: boolean;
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
  onPreviewImage: (item: NoteMediaItem) => void;
  onContextMenuOnNote?: (event: React.MouseEvent, noteId: string) => void;
}

export function StickyNoteCard({
  note,
  unlockedContent,
  masterConfigExists,
  masterSessionUnlocked,
  locale,
  isFocused = false,
  surfaceMode: _surfaceMode = 'newtab',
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
  onPreviewImage,
  onContextMenuOnNote,
}: StickyNoteCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastHtmlRef = useRef<string>('');
  const savedRangeRef = useRef<Range | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const vidInputRef = useRef<HTMLInputElement | null>(null);
  const unlockInputRef = useRef<HTMLInputElement | null>(null);

  const noteWidthRef = useRef(note.width);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;

  const dragCleanupRef = useRef<(() => void) | null>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const bubbleDraggedRef = useRef(false);
  const prevCollapsedRef = useRef(note.collapsed);
  const liveDragPosRef = useRef<{ x: number; y: number } | null>(null);
  const liveResizeRef = useRef<{ w: number; h: number } | null>(null);

  const [fileDropOver, setFileDropOver] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [internalDialog, setInternalDialog] = useState<
    'none' | 'image' | 'video' | 'delete' | 'lock' | 'notice' | 'sites'
  >('none');
  const [mediaUrlDraft, setMediaUrlDraft] = useState('');
  const [mediaCaptionDraft, setMediaCaptionDraft] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [noticeText, setNoticeText] = useState('');
  const [mediaBusy, setMediaBusy] = useState(false);
  const [activeFormats, setActiveFormats] = useState<ActiveFormats>(DEFAULT_FORMATS);

  // Per-note lock dialog states
  const [lockMode, setLockMode] = useState<'own' | 'master'>('own');
  const [lockPw, setLockPw] = useState('');
  const [lockConfirmPw, setLockConfirmPw] = useState('');
  const [lockError, setLockError] = useState('');
  const [lockBusy, setLockBusy] = useState(false);

  // Unlock states for locked note
  const [passwordDraft, setPasswordDraft] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  const isCurrentlyLocked = note.locked && !unlockedContent;
  const activeContent = note.locked ? unlockedContent : note.content;
  const hasMasterOnly = Boolean(
    note.encrypted?.dekWrappedByMaster && !note.encrypted?.dekWrappedByNote,
  );
  const canMasterSessionUnlock = Boolean(
    masterSessionUnlocked && note.encrypted?.dekWrappedByMaster,
  );
  const pendingCount = note.pendingClips?.length ?? 0;
  const renderWidth = note.collapsed
    ? COLLAPSED_BUBBLE_SIZE
    : isCurrentlyLocked
      ? LOCKED_NOTE_WIDTH
      : note.width;
  noteWidthRef.current = renderWidth;

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      resizeCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    const wasCollapsed = prevCollapsedRef.current;
    prevCollapsedRef.current = note.collapsed;
    if (note.collapsed) {
      setMenuOpen(false);
      return;
    }
    if (wasCollapsed && isCurrentlyLocked) {
      window.requestAnimationFrame(() => {
        unlockInputRef.current?.focus();
      });
    }
  }, [isCurrentlyLocked, note.collapsed]);

  // Keep contentEditable synchronized with external state without jumping the caret
  // Uses DOM fragment insertion rather than innerHTML assignment so Trusted Types (YouTube) are never triggered.
  const incomingHtml = activeContent ? getEffectiveNoteHtml(activeContent) : '';
  useEffect(() => {
    if (isCurrentlyLocked || note.collapsed) {
      lastHtmlRef.current = '';
      return;
    }
    const el = editorRef.current;
    if (!el) return;
    if (lastHtmlRef.current !== incomingHtml) {
      el.replaceChildren(htmlStringToFragment(document, incomingHtml));
      lastHtmlRef.current = incomingHtml;
    }
  }, [incomingHtml, isCurrentlyLocked, note.collapsed, note.id]);

  // Capture image load errors on inline <img> elements (error events do not bubble)
  useEffect(() => {
    const el = editorRef.current;
    if (!el || isCurrentlyLocked || note.collapsed) return;
    const onImgError = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      const figure = target.closest('.cz-inline-media');
      if (!figure || figure.querySelector('.cz-sticky-media-fallback')) return;
      const btn = target.closest('.cz-inline-media-preview');
      const fallback = document.createElement('div');
      fallback.className = 'cz-sticky-media-fallback';
      fallback.setAttribute('role', 'status');
      fallback.textContent = t(locale, 'notes.imageError');
      if (btn) btn.replaceWith(fallback);
    };
    el.addEventListener('error', onImgError, true);
    return () => el.removeEventListener('error', onImgError, true);
  }, [isCurrentlyLocked, locale, note.collapsed]);

  // Close internal dialog on Escape
  useEffect(() => {
    if (internalDialog === 'none') return;
    return bindEscapeKey(cardRef.current, (e) => {
      e.stopPropagation();
      setInternalDialog('none');
    });
  }, [internalDialog]);

  // Close ··· popover on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const unbindMouse = bindOutsideMouseDown(cardRef.current, () => setMenuOpen(false));
    const unbindKey = bindEscapeKey(cardRef.current, (e) => {
      e.stopPropagation();
      setMenuOpen(false);
    });
    return () => {
      unbindMouse();
      unbindKey();
    };
  }, [menuOpen]);

  const saveCurrentRange = useCallback(() => {
    const range = getRangeInsideContainer(editorRef.current);
    if (range) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  // Track active formatting toolbar buttons and caret position
  useEffect(() => {
    if (isCurrentlyLocked || note.collapsed) return;
    const onSelectionChange = () => {
      const el = editorRef.current;
      const range = getRangeInsideContainer(el);
      if (!el || !range) return;
      saveCurrentRange();
      setActiveFormats(queryActiveFormats());
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [isCurrentlyLocked, note.collapsed, saveCurrentRange]);

  const emitEditorContent = useCallback(() => {
    const el = editorRef.current;
    if (!el || !activeContent) return;
    const cleanHtml = elementChildrenToSafeHtml(el);
    const plain = htmlToPlainText(cleanHtml);
    lastHtmlRef.current = cleanHtml;
    onUpdateContent(note.id, {
      ...activeContent,
      body: plain,
      bodyHtml: cleanHtml,
      checklist: [],
      media: [],
    });
  }, [activeContent, note.id, onUpdateContent]);

  const insertNodesAtCaret = useCallback(
    (nodes: Node[], focusNode?: Node, caretAtEnd = false) => {
      const el = editorRef.current;
      if (!el || nodes.length === 0) return;
      el.focus();

      let range = savedRangeRef.current;
      if (!range || !el.contains(range.commonAncestorContainer)) {
        range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
      }

      // If caret is inside an atomic media block or checklist row, insert cleanly right after that block
      const blockHost =
        range.startContainer instanceof Element
          ? range.startContainer.closest('.cz-inline-media, .cz-inline-check')
          : range.startContainer.parentElement?.closest('.cz-inline-media, .cz-inline-check');
      if (blockHost && blockHost.parentElement) {
        range = document.createRange();
        range.setStartAfter(blockHost);
        range.collapse(true);
      }

      range.deleteContents();
      const frag = document.createDocumentFragment();
      nodes.forEach((n) => frag.appendChild(n));
      range.insertNode(frag);

      if (focusNode && el.contains(focusNode)) {
        placeCaretAt(focusNode, caretAtEnd, el);
      } else {
        const last = nodes[nodes.length - 1];
        const nextRange = document.createRange();
        nextRange.setStartAfter(last);
        nextRange.collapse(true);
        applyRangeToSelection(el, nextRange);
      }

      saveCurrentRange();
      emitEditorContent();
    },
    [emitEditorContent, saveCurrentRange],
  );

  const insertMediaBlock = useCallback(
    (item: { kind: 'image' | 'video'; src: string; caption?: string; sourceUrl?: string }) => {
      const fig = createInlineMediaElement(document, item);
      if (!fig) return false;
      const trailingPara = document.createElement('p');
      trailingPara.appendChild(document.createElement('br'));
      insertNodesAtCaret([fig, trailingPara], trailingPara, false);
      return true;
    },
    [insertNodesAtCaret],
  );

  const handleInsertChecklist = () => {
    const el = editorRef.current;
    if (!el || !activeContent) return;
    const row = createInlineCheckElement(document, false);
    const textHost = row.querySelector('.cz-inline-check-text') ?? row;
    insertNodesAtCaret([row], textHost, false);
  };

  const execFormat = (command: keyof ActiveFormats) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)) {
      applyRangeToSelection(el, savedRangeRef.current);
    }
    try {
      if (typeof document.execCommand === 'function') {
        document.execCommand(command, false);
      }
    } catch {
      // Fallback safely in environments without execCommand
    }
    saveCurrentRange();
    setActiveFormats(queryActiveFormats());
    emitEditorContent();
  };

  const handleEditorClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target || !editorRef.current) return;

    // 1. Toggle inline checklist checkbox
    if (target instanceof HTMLInputElement && target.classList.contains('cz-inline-checkbox')) {
      const row = target.closest('.cz-inline-check');
      if (row) {
        const checked = target.checked;
        row.setAttribute('data-checked', checked ? 'true' : 'false');
        if (checked) target.setAttribute('checked', '');
        else target.removeAttribute('checked');
        emitEditorContent();
      }
      return;
    }

    // 2. Remove inline checklist item
    const checkActionEl = target.closest<HTMLElement>('[data-check-action="remove"]');
    if (checkActionEl) {
      event.preventDefault();
      const row = checkActionEl.closest('.cz-inline-check');
      if (row) {
        row.remove();
        emitEditorContent();
      }
      return;
    }

    // 3. Inline media actions (preview, move up, move down, remove)
    const mediaActionEl = target.closest<HTMLElement>('[data-media-action]');
    if (mediaActionEl) {
      event.preventDefault();
      const action = mediaActionEl.getAttribute('data-media-action');
      const figure = mediaActionEl.closest('.cz-inline-media');
      if (!figure) return;

      if (action === 'preview') {
        const src = figure.getAttribute('data-src');
        if (src) {
          onPreviewImage({
            id: makeUniqueId('media'),
            kind: 'image',
            src,
            caption: figure.getAttribute('data-caption') ?? undefined,
            sourceUrl: figure.getAttribute('data-source') ?? undefined,
            addedAt: Date.now(),
          });
        }
      } else if (action === 'remove') {
        figure.remove();
        emitEditorContent();
      } else if (action === 'up') {
        const prev = figure.previousElementSibling;
        if (prev && figure.parentElement) {
          figure.parentElement.insertBefore(figure, prev);
          emitEditorContent();
        }
      } else if (action === 'down') {
        const next = figure.nextElementSibling;
        if (next && figure.parentElement) {
          figure.parentElement.insertBefore(next, figure);
          emitEditorContent();
        }
      }
      return;
    }

    // 4. Clicking empty top/bottom area around media blocks creates a typing paragraph
    if (target === editorRef.current) {
      const first = editorRef.current.firstElementChild;
      if (first && first.classList.contains('cz-inline-media')) {
        const firstRect = first.getBoundingClientRect();
        if (event.clientY < firstRect.top) {
          const p = document.createElement('p');
          p.appendChild(document.createElement('br'));
          editorRef.current.prepend(p);
          placeCaretAt(p, false, editorRef.current);
          emitEditorContent();
          return;
        }
      }
      const last = editorRef.current.lastElementChild;
      if (last && last.classList.contains('cz-inline-media')) {
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        editorRef.current.appendChild(p);
        placeCaretAt(p, false, editorRef.current);
        emitEditorContent();
      }
    }
  };

  const handleEditorPaste = async (event: React.ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.clipboardData?.items ?? []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    const file =
      imgItem?.getAsFile() ??
      Array.from(event.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
    if (file) {
      event.preventDefault();
      try {
        const src = await readImageFileAsDataUrl(file);
        insertMediaBlock({ kind: 'image', src, caption: file.name || undefined });
      } catch {
        setNoticeText(t(locale, 'notes.imageTooLarge'));
        setInternalDialog('notice');
      }
      return;
    }

    event.preventDefault();
    const rawHtml = event.clipboardData.getData('text/html');
    const rawText = event.clipboardData.getData('text/plain');
    const safeHtml = rawHtml ? sanitizeNoteHtml(rawHtml) : plainTextToHtml(rawText);
    const frag = htmlStringToFragment(document, safeHtml);
    const inserted = Array.from(frag.childNodes);
    if (inserted.length > 0) {
      insertNodesAtCaret(inserted, inserted[inserted.length - 1], true);
    }
  };

  const handleEditorDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    setFileDropOver(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    const mediaFile = files.find((f) => f.type.startsWith('image/') || f.type.startsWith('video/'));
    if (!mediaFile) return;

    event.preventDefault();
    event.stopPropagation();
    try {
      if (mediaFile.type.startsWith('image/')) {
        const src = await readImageFileAsDataUrl(mediaFile);
        insertMediaBlock({ kind: 'image', src, caption: mediaFile.name });
      } else {
        const src = await readVideoFileAsDataUrl(mediaFile);
        insertMediaBlock({ kind: 'video', src, caption: mediaFile.name });
      }
    } catch (err) {
      setNoticeText(
        err instanceof Error && err.message === 'VIDEO_TOO_LARGE'
          ? t(locale, 'notes.videoTooLarge')
          : t(locale, 'notes.imageTooLarge'),
      );
      setInternalDialog('notice');
    }
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey) {
      const k = event.key.toLowerCase();
      if (k === 'b') {
        event.preventDefault();
        execFormat('bold');
        return;
      }
      if (k === 'i') {
        event.preventDefault();
        execFormat('italic');
        return;
      }
      if (k === 'u') {
        event.preventDefault();
        execFormat('underline');
        return;
      }
    }

    const range = getRangeInsideContainer(editorRef.current);
    if (!range) return;
    const anchorEl =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    const checkRow = anchorEl?.closest<HTMLElement>('.cz-inline-check');
    if (!checkRow) return;

    const textHost = checkRow.querySelector<HTMLElement>('.cz-inline-check-text') ?? checkRow;
    const textValue = (textHost.textContent ?? '').replace(/\u200B/g, '').trim();

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (textValue === '') {
        // Exit checklist into normal paragraph like MS Word
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        checkRow.replaceWith(p);
        placeCaretAt(p, false, editorRef.current);
      } else {
        const nextRow = createInlineCheckElement(document, false);
        checkRow.after(nextRow);
        const nextTextHost = nextRow.querySelector('.cz-inline-check-text') ?? nextRow;
        placeCaretAt(nextTextHost, false, editorRef.current);
      }
      saveCurrentRange();
      emitEditorContent();
      return;
    }

    if (event.key === 'Backspace' && textValue === '' && isRangeAtStartOf(range, textHost)) {
      event.preventDefault();
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      checkRow.replaceWith(p);
      placeCaretAt(p, false, editorRef.current);
      saveCurrentRange();
      emitEditorContent();
    }
  };

  const handleDragPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('.cz-sticky-bar-btn, .cz-sticky-overflow-menu, input, a')) {
      return;
    }

    event.preventDefault();
    onBringToFront(note.id);
    dragCleanupRef.current?.();

    const captureTarget = event.currentTarget;
    const pointerId = event.pointerId;
    try {
      captureTarget.setPointerCapture?.(pointerId);
    } catch {
      // Synthetic pointer events in JSDOM ignore pointer capture
    }

    const startX = event.clientX;
    const startY = event.clientY;
    const origX = note.x;
    const origY = note.y;
    const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 720;
    const effW = Math.min(noteWidthRef.current, Math.max(200, vw - 16));
    const maxX = Math.max(8, vw - effW - 8);
    const maxY = Math.max(8, vh - 68);
    const clampFast = (rx: number, ry: number) => ({
      x: Math.round(Math.min(Math.max(8, rx), maxX)),
      y: Math.round(Math.min(Math.max(8, ry), maxY)),
    });

    cardRef.current?.classList.add('is-dragging');
    document.documentElement.classList.add('cz-note-dragging');

    const onWindowMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const next = clampFast(origX + (ev.clientX - startX), origY + (ev.clientY - startY));
      liveDragPosRef.current = next;
      if (cardRef.current) {
        cardRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
      }
    };

    const onWindowUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const next = clampFast(origX + (ev.clientX - startX), origY + (ev.clientY - startY));
      cleanup();
      if (cardRef.current) {
        cardRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
      }
      onMoveRef.current(note.id, next.x, next.y, true);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowMove, { capture: true });
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
      try {
        if (captureTarget.hasPointerCapture?.(pointerId)) {
          captureTarget.releasePointerCapture?.(pointerId);
        }
      } catch {
        // Ignore
      }
      liveDragPosRef.current = null;
      cardRef.current?.classList.remove('is-dragging');
      document.documentElement.classList.remove('cz-note-dragging');
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onWindowMove, { capture: true, passive: true });
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
  };

  const handleDragKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 48 : 16;
    let dx = 0;
    let dy = 0;
    if (event.key === 'ArrowLeft') dx = -step;
    else if (event.key === 'ArrowRight') dx = step;
    else if (event.key === 'ArrowUp') dy = -step;
    else if (event.key === 'ArrowDown') dy = step;
    else return;

    event.preventDefault();
    onBringToFront(note.id);
    const next = clampNotePosition(note.x + dx, note.y + dy, noteWidthRef.current);
    onMove(note.id, next.x, next.y, true);
  };

  const handleBubblePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    onBringToFront(note.id);
    dragCleanupRef.current?.();
    bubbleDraggedRef.current = false;

    const captureTarget = event.currentTarget;
    const pointerId = event.pointerId;
    try {
      captureTarget.setPointerCapture?.(pointerId);
    } catch {
      // Synthetic pointer events in JSDOM ignore pointer capture
    }

    const startX = event.clientX;
    const startY = event.clientY;
    const origX = note.x;
    const origY = note.y;
    const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 720;
    const maxX = Math.max(8, vw - COLLAPSED_BUBBLE_SIZE - 8);
    const maxY = Math.max(8, vh - 68);
    const clampFast = (rx: number, ry: number) => ({
      x: Math.round(Math.min(Math.max(8, rx), maxX)),
      y: Math.round(Math.min(Math.max(8, ry), maxY)),
    });
    let moved = false;

    const onWindowMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) {
        moved = true;
        bubbleDraggedRef.current = true;
        cardRef.current?.classList.add('is-dragging');
        document.documentElement.classList.add('cz-note-dragging');
      }
      const next = clampFast(origX + dx, origY + dy);
      liveDragPosRef.current = next;
      if (cardRef.current) {
        cardRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
      }
    };

    const onWindowUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      cleanup();
      if (moved) {
        const next = clampFast(origX + dx, origY + dy);
        if (cardRef.current) {
          cardRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
        }
        onMoveRef.current(note.id, next.x, next.y, true);
        window.setTimeout(() => {
          bubbleDraggedRef.current = false;
        }, 0);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowMove, { capture: true });
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
      try {
        if (captureTarget.hasPointerCapture?.(pointerId)) {
          captureTarget.releasePointerCapture?.(pointerId);
        }
      } catch {
        // Ignore
      }
      liveDragPosRef.current = null;
      cardRef.current?.classList.remove('is-dragging');
      document.documentElement.classList.remove('cz-note-dragging');
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onWindowMove, { capture: true, passive: true });
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
  };

  const handleBubbleClick = () => {
    if (bubbleDraggedRef.current) {
      bubbleDraggedRef.current = false;
      return;
    }
    onBringToFront(note.id);
    onToggleCollapse(note.id);
  };

  const handleResizePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || note.collapsed || isCurrentlyLocked) return;
    event.preventDefault();
    event.stopPropagation();
    onBringToFront(note.id);
    resizeCleanupRef.current?.();

    const captureTarget = event.currentTarget;
    const pointerId = event.pointerId;
    try {
      captureTarget.setPointerCapture?.(pointerId);
    } catch {
      // Synthetic pointer events in JSDOM ignore pointer capture
    }

    const startX = event.clientX;
    const startY = event.clientY;
    const origW = note.width;
    const rect = cardRef.current?.getBoundingClientRect();
    const origH = note.height ?? Math.round(rect?.height ?? 310);

    const calcSize = (ev: PointerEvent) => ({
      w: Math.min(MAX_NOTE_WIDTH, Math.max(MIN_NOTE_WIDTH, Math.round(origW + (ev.clientX - startX)))),
      h: Math.min(MAX_NOTE_HEIGHT, Math.max(MIN_NOTE_HEIGHT, Math.round(origH + (ev.clientY - startY)))),
    });

    cardRef.current?.classList.add('is-dragging');
    document.documentElement.classList.add('cz-note-dragging');

    const onWindowMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const size = calcSize(ev);
      liveResizeRef.current = size;
      if (cardRef.current) {
        cardRef.current.style.width = `min(${size.w}px, calc(100vw - 16px))`;
        cardRef.current.style.height = `${size.h}px`;
      }
    };

    const onWindowUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const { w, h } = calcSize(ev);
      cleanup();
      if (cardRef.current) {
        cardRef.current.style.width = `min(${w}px, calc(100vw - 16px))`;
        cardRef.current.style.height = `${h}px`;
      }
      onResizeRef.current(note.id, w, h, true);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowMove, { capture: true });
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
      try {
        if (captureTarget.hasPointerCapture?.(pointerId)) {
          captureTarget.releasePointerCapture?.(pointerId);
        }
      } catch {
        // Ignore
      }
      liveResizeRef.current = null;
      cardRef.current?.classList.remove('is-dragging');
      document.documentElement.classList.remove('cz-note-dragging');
      resizeCleanupRef.current = null;
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onWindowMove, { capture: true, passive: true });
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
  };

  const handleUnlockSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!passwordDraft || unlockBusy) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const ok = await onUnlockWithPassword(note.id, passwordDraft);
      if (!ok) {
        setUnlockError(t(locale, 'notes.wrongPassword'));
      } else {
        setPasswordDraft('');
      }
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleMasterUnlockClick = async () => {
    if (unlockBusy) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const ok = await onUnlockWithMasterSession(note.id);
      if (!ok) {
        setUnlockError(t(locale, 'notes.wrongPassword'));
      }
    } finally {
      setUnlockBusy(false);
    }
  };

  const openMediaDialog = (kind: 'image' | 'video') => {
    saveCurrentRange();
    setMediaUrlDraft('');
    setMediaCaptionDraft('');
    setMediaError('');
    if (note.collapsed) onToggleCollapse(note.id);
    setInternalDialog((prev) => (prev === kind ? 'none' : kind));
  };

  const openLockDialog = () => {
    setLockMode('own');
    setLockPw('');
    setLockConfirmPw('');
    setLockError('');
    if (note.collapsed) onToggleCollapse(note.id);
    setInternalDialog('lock');
  };

  const handleLockSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLockError('');
    if (lockMode === 'own') {
      if (lockPw.length < 4) {
        setLockError(t(locale, 'notes.passwordTooShort'));
        return;
      }
      if (lockPw !== lockConfirmPw) {
        setLockError(t(locale, 'notes.passwordMismatch'));
        return;
      }
    }
    setLockBusy(true);
    try {
      await onLockNote(note.id, {
        mode: lockMode,
        password: lockMode === 'own' ? lockPw : undefined,
      });
      setLockPw('');
      setLockConfirmPw('');
      setInternalDialog('none');
    } catch {
      setLockError(t(locale, 'notes.securityError'));
    } finally {
      setLockBusy(false);
    }
  };

  const handleAddMediaUrl = (event: FormEvent) => {
    event.preventDefault();
    if (!activeContent) return;
    setMediaError('');
    if (internalDialog === 'image') {
      const src = normalizeImageSrc(mediaUrlDraft);
      if (!src) {
        setMediaError(t(locale, 'notes.invalidMediaUrl'));
        return;
      }
      insertMediaBlock({
        kind: 'image',
        src,
        caption: mediaCaptionDraft.trim() || undefined,
      });
    } else if (internalDialog === 'video') {
      const parsed = parseVideoSource(mediaUrlDraft);
      if (!parsed) {
        setMediaError(t(locale, 'notes.invalidMediaUrl'));
        return;
      }
      insertMediaBlock({
        kind: 'video',
        src: mediaUrlDraft.trim(),
        caption: mediaCaptionDraft.trim() || undefined,
      });
    }
    setMediaUrlDraft('');
    setMediaCaptionDraft('');
    setInternalDialog('none');
  };

  const handleImageFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activeContent) return;
    setMediaBusy(true);
    setMediaError('');
    try {
      const src = await readImageFileAsDataUrl(file);
      insertMediaBlock({ kind: 'image', src, caption: file.name });
      setInternalDialog('none');
    } catch {
      setMediaError(t(locale, 'notes.imageTooLarge'));
    } finally {
      setMediaBusy(false);
    }
  };

  const handleVideoFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activeContent) return;
    setMediaBusy(true);
    setMediaError('');
    try {
      const src = await readVideoFileAsDataUrl(file);
      insertMediaBlock({ kind: 'video', src, caption: file.name });
      setInternalDialog('none');
    } catch (err) {
      setMediaError(
        err instanceof Error && err.message === 'VIDEO_TOO_LARGE'
          ? t(locale, 'notes.videoTooLarge')
          : t(locale, 'notes.invalidMediaUrl'),
      );
    } finally {
      setMediaBusy(false);
    }
  };

  const effectiveOpacity = clampNoteOpacity(
    note.opacity,
    note.color === 'transparent' ? 32 : 100,
  );
  const clampedPos = clampNotePosition(note.x, note.y, renderWidth);
  const activePos = liveDragPosRef.current ?? clampedPos;
  const liveSize = liveResizeRef.current;
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const tooltipBelow = note.collapsed && activePos.y < 52;
  const tooltipAlignStart = note.collapsed && activePos.x < 88;
  const tooltipAlignEnd = note.collapsed && !tooltipAlignStart && activePos.x > vw - 132;

  const style = {
    transform: `translate3d(${activePos.x}px, ${activePos.y}px, 0)`,
    width: note.collapsed
      ? `${COLLAPSED_BUBBLE_SIZE}px`
      : `min(${liveSize ? liveSize.w : renderWidth}px, calc(100vw - 16px))`,
    height: note.collapsed
      ? `${COLLAPSED_BUBBLE_SIZE}px`
      : !isCurrentlyLocked && (liveSize ? liveSize.h : note.height)
        ? `${liveSize ? liveSize.h : note.height}px`
        : undefined,
    zIndex: note.zIndex,
    '--cz-note-alpha': String(effectiveOpacity / 100),
  } as React.CSSProperties;

  const displayTitle = note.title.trim() || t(locale, 'notes.untitled');
  const hasInlineBlocks = Boolean(
    activeContent?.bodyHtml && /data-cz-(?:media|check)=/.test(activeContent.bodyHtml),
  );
  const isEditorEmpty = !activeContent || (!hasInlineBlocks && !activeContent.body.trim());
  const showHeaderTitle = Boolean(note.title.trim() || isCurrentlyLocked || note.collapsed);

  return (
    <article
      ref={cardRef}
      className={[
        'cz-sticky-note',
        `cz-note-color-${note.color}`,
        note.collapsed ? 'is-collapsed' : '',
        isCurrentlyLocked ? 'is-locked' : '',
        isFocused ? 'is-focused' : '',
        tooltipBelow ? 'is-tooltip-below' : '',
        tooltipAlignStart ? 'is-tooltip-start' : '',
        tooltipAlignEnd ? 'is-tooltip-end' : '',
        effectiveOpacity < 88 || note.color === 'transparent' ? 'is-translucent' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
      data-testid={`sticky-note-${note.id}`}
      aria-label={displayTitle}
      onMouseDown={() => onBringToFront(note.id)}
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target?.isContentEditable ||
          target?.closest?.('[contenteditable="true"]')
        ) {
          return;
        }
        onContextMenuOnNote?.(e, note.id);
      }}
    >
      {note.collapsed ? (
        <button
          type="button"
          className="cz-sticky-bubble"
          data-drag-handle={note.id}
          aria-label={`${t(locale, 'notes.expand')}: ${displayTitle}`}
          aria-expanded={false}
          onPointerDown={handleBubblePointerDown}
          onClick={handleBubbleClick}
          onKeyDown={handleDragKeyDown}
        >
          <span className="cz-sticky-bubble-icon" aria-hidden="true">
            {isCurrentlyLocked ? (
              <IconLock size={19} strokeWidth={1.7} />
            ) : note.locked ? (
              <IconUnlock size={19} strokeWidth={1.7} />
            ) : (
              <IconNote size={19} strokeWidth={1.7} />
            )}
          </span>
          <span className="cz-sticky-bubble-tooltip" role="tooltip">
            {note.locked && <IconLock size={11} strokeWidth={1.6} />}
            <span className="cz-sticky-bubble-tooltip-text">{displayTitle}</span>
          </span>
        </button>
      ) : (
        <>
          {/* Subtle masking tape accent centered on top of the Windows Sticky Notes bar */}
          <div className="cz-sticky-tape" aria-hidden="true" />
          {/* Authentic Windows Sticky Notes top accent header bar (borderless) */}
          <header
            className="cz-sticky-header"
            onPointerDown={handleDragPointerDown}
          >
        <button
          type="button"
          className="cz-sticky-bar-btn"
          aria-label={t(locale, 'notes.newNote')}
          title={t(locale, 'notes.newNote')}
          onClick={() => onCreateNote(clampedPos.x + 28, clampedPos.y + 28)}
        >
          <IconPlus size={16} strokeWidth={1.35} />
        </button>

        <button
          type="button"
          className="cz-sticky-drag-zone"
          data-drag-handle={note.id}
          aria-label={t(locale, 'notes.dragHandle')}
          title={t(locale, 'notes.dragHandle')}
          onKeyDown={handleDragKeyDown}
        >
          {showHeaderTitle && (
            <span className="cz-sticky-header-title">
              {note.locked && <IconLock size={11} strokeWidth={1.45} />}
              <span>{displayTitle}</span>
            </span>
          )}
        </button>

        <div className="cz-sticky-bar-right">
          <div className="cz-sticky-menu-wrap">
            <button
              type="button"
              className="cz-sticky-bar-btn"
              aria-label={t(locale, 'notes.menu')}
              title={t(locale, 'notes.menu')}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <IconMoreHorizontal size={16} />
            </button>

            {menuOpen && (
              <div
                className="cz-sticky-overflow-menu"
                role="menu"
                aria-label={t(locale, 'notes.menu')}
              >
                <div className="cz-sticky-swatch-row" role="group" aria-label={t(locale, 'notes.color')}>
                  {NOTE_COLORS.map((colorId) => (
                    <button
                      key={colorId}
                      type="button"
                      className={`cz-note-swatch cz-swatch-${colorId}${note.color === colorId ? ' is-active' : ''}`}
                      aria-label={COLOR_LABELS[colorId][locale]}
                      title={COLOR_LABELS[colorId][locale]}
                      aria-pressed={note.color === colorId}
                      onClick={() => {
                        const nextOpacity =
                          colorId === 'transparent'
                            ? 32
                            : note.color === 'transparent'
                              ? 100
                              : note.opacity;
                        onUpdateMeta(note.id, { color: colorId, opacity: nextOpacity });
                      }}
                    />
                  ))}
                </div>

                <label className="cz-sticky-opacity-control">
                  <span>
                    {t(locale, 'notes.opacity')} ({effectiveOpacity}%)
                  </span>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    step={5}
                    value={effectiveOpacity}
                    onChange={(e) => onUpdateMeta(note.id, { opacity: Number(e.target.value) })}
                  />
                </label>

                <label className="cz-sticky-menu-title-field">
                  <span>{t(locale, 'notes.noteTitlePlaceholder')}</span>
                  <input
                    type="text"
                    value={note.title}
                    placeholder={t(locale, 'notes.noteTitlePlaceholder')}
                    onChange={(e) => onUpdateMeta(note.id, { title: e.target.value })}
                  />
                </label>

                <div className="cz-sticky-menu-divider" />

                <button
                  type="button"
                  role="menuitem"
                  className="cz-sticky-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenNotesList();
                  }}
                >
                  <IconList size={14} />
                  <span>{t(locale, 'notes.list')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="cz-sticky-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    if (note.collapsed) onToggleCollapse(note.id);
                    setInternalDialog('sites');
                  }}
                >
                  <IconGlobe size={14} />
                  <span className="cz-sticky-menu-item-label">{t(locale, 'notes.websitesTitle')}</span>
                  {(note.showOnAllSites || (note.sites?.length ?? 0) > 0) && (
                    <span className="cz-sticky-menu-badge">
                      {note.showOnAllSites ? t(locale, 'notes.allWebsites') : note.sites!.length}
                    </span>
                  )}
                </button>

                {!isCurrentlyLocked && (
                  <button
                    type="button"
                    role="menuitem"
                    className="cz-sticky-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      if (note.locked) {
                        onLockNow(note.id);
                      } else {
                        openLockDialog();
                      }
                    }}
                  >
                    {note.locked ? <IconUnlock size={14} /> : <IconLock size={14} />}
                    <span>{t(locale, 'notes.lock')}</span>
                  </button>
                )}

                {note.locked && !isCurrentlyLocked && (
                  <button
                    type="button"
                    role="menuitem"
                    className="cz-sticky-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      openLockDialog();
                    }}
                  >
                    <IconLock size={14} />
                    <span>{t(locale, 'notes.securityTitle')}</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  className="cz-sticky-menu-item is-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    if (note.collapsed) onToggleCollapse(note.id);
                    setInternalDialog('delete');
                  }}
                >
                  <IconTrash size={14} />
                  <span>{t(locale, 'notes.delete')}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="cz-sticky-bar-btn"
            aria-label={note.collapsed ? t(locale, 'notes.expand') : t(locale, 'notes.collapse')}
            title={note.collapsed ? t(locale, 'notes.expand') : t(locale, 'notes.collapse')}
            aria-expanded={!note.collapsed}
            onClick={() => onToggleCollapse(note.id)}
          >
            {note.collapsed ? (
              <IconMaximize size={13} strokeWidth={1.35} />
            ) : (
              <IconMinimize size={15} strokeWidth={1.35} />
            )}
          </button>

          <button
            type="button"
            className="cz-sticky-bar-btn"
            aria-label={t(locale, 'notes.hideFromCanvas')}
            title={t(locale, 'notes.hideFromCanvas')}
            onClick={() => (onHideNote ?? onTogglePin)(note.id)}
          >
            <IconEyeOff size={15} strokeWidth={1.35} />
          </button>
        </div>
      </header>

      <div className="cz-sticky-body cz-custom-scroll">
            {isCurrentlyLocked ? (
              <form className="cz-sticky-lock-screen" onSubmit={handleUnlockSubmit}>
                <div className="cz-sticky-lock-icon">
                  <IconLock size={22} />
                </div>
                <p className="cz-sticky-lock-hint">
                  {hasMasterOnly
                    ? t(locale, 'notes.lockedMasterOnlyHint')
                    : t(locale, 'notes.lockedHint')}
                </p>
                {pendingCount > 0 && (
                  <p className="cz-sticky-pending-badge" role="status">
                    {t(locale, 'notes.pendingClips', { count: pendingCount })}
                  </p>
                )}
                <div className="cz-sticky-pw-row">
                  <input
                    ref={unlockInputRef}
                    type={showPassword ? 'text' : 'password'}
                    aria-label={t(locale, 'notes.password')}
                    placeholder={t(locale, 'notes.password')}
                    value={passwordDraft}
                    onChange={(e) => {
                      setPasswordDraft(e.target.value);
                      if (unlockError) setUnlockError('');
                    }}
                  />
                  <button
                    type="button"
                    className="cz-sticky-icon-btn"
                    aria-label={
                      showPassword ? t(locale, 'notes.hidePassword') : t(locale, 'notes.showPassword')
                    }
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? <IconEyeOff size={14} /> : <IconEye size={14} />}
                  </button>
                </div>
                {unlockError && (
                  <p className="cz-sticky-error" role="alert">
                    {unlockError}
                  </p>
                )}
                <div className="cz-sticky-lock-actions">
                  <button
                    type="submit"
                    className="cz-sticky-primary-btn"
                    disabled={unlockBusy || !passwordDraft}
                  >
                    {unlockBusy ? t(locale, 'notes.decrypting') : t(locale, 'notes.unlock')}
                  </button>
                  {canMasterSessionUnlock && (
                    <button
                      type="button"
                      className="cz-sticky-secondary-btn"
                      disabled={unlockBusy}
                      onClick={handleMasterUnlockClick}
                    >
                      {t(locale, 'notes.unlockWithMaster')}
                    </button>
                  )}
                </div>
              </form>
            ) : activeContent ? (
              <>
                <div
                  ref={editorRef}
                  className={`cz-sticky-editor${fileDropOver ? ' is-drop-over' : ''}`}
                  contentEditable
                  suppressContentEditableWarning
                  role="textbox"
                  aria-multiline="true"
                  aria-label={t(locale, 'notes.bodyPlaceholder')}
                  data-placeholder={t(locale, 'notes.bodyPlaceholder')}
                  data-empty={isEditorEmpty ? 'true' : 'false'}
                  onInput={() => {
                    saveCurrentRange();
                    emitEditorContent();
                  }}
                  onChange={(e) => {
                    const tEl = e.target as unknown;
                    if (tEl instanceof HTMLInputElement && tEl.classList.contains('cz-inline-checkbox')) {
                      const row = tEl.closest('.cz-inline-check');
                      if (row) {
                        row.setAttribute('data-checked', tEl.checked ? 'true' : 'false');
                        if (tEl.checked) tEl.setAttribute('checked', '');
                        else tEl.removeAttribute('checked');
                        emitEditorContent();
                      }
                    }
                  }}
                  onClick={handleEditorClick}
                  onPaste={handleEditorPaste}
                  onDragOver={(e) => {
                    if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
                      e.preventDefault();
                      setFileDropOver(true);
                    }
                  }}
                  onDragLeave={() => setFileDropOver(false)}
                  onDrop={handleEditorDrop}
                  onKeyDown={handleEditorKeyDown}
                  onKeyUp={() => {
                    saveCurrentRange();
                    setActiveFormats(queryActiveFormats());
                  }}
                  onMouseUp={() => {
                    saveCurrentRange();
                    setActiveFormats(queryActiveFormats());
                  }}
                  onBlur={saveCurrentRange}
                  onFocus={() => setActiveFormats(queryActiveFormats())}
                />

                {activeContent.sourceUrl && normalizeSafeHttpUrl(activeContent.sourceUrl) && (
                  <a
                    className="cz-sticky-source-link"
                    href={normalizeSafeHttpUrl(activeContent.sourceUrl) ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={activeContent.sourceUrl}
                  >
                    <IconExternalLink size={11} />
                    <span>{t(locale, 'notes.source')}</span>
                  </a>
                )}
              </>
            ) : null}
          </div>

          {/* Authentic Windows Sticky Notes bottom WYSIWYG formatting bar */}
          {!isCurrentlyLocked && activeContent && (
            <footer className="cz-sticky-toolbar" role="toolbar" aria-label={t(locale, 'notes.stickyTitle')}>
              <button
                type="button"
                className={`cz-fmt-btn cz-fmt-bold${activeFormats.bold ? ' is-active' : ''}`}
                aria-label={t(locale, 'notes.formatBold')}
                title={t(locale, 'notes.formatBold')}
                aria-pressed={activeFormats.bold}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execFormat('bold')}
              >
                B
              </button>
              <button
                type="button"
                className={`cz-fmt-btn cz-fmt-italic${activeFormats.italic ? ' is-active' : ''}`}
                aria-label={t(locale, 'notes.formatItalic')}
                title={t(locale, 'notes.formatItalic')}
                aria-pressed={activeFormats.italic}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execFormat('italic')}
              >
                I
              </button>
              <button
                type="button"
                className={`cz-fmt-btn cz-fmt-underline${activeFormats.underline ? ' is-active' : ''}`}
                aria-label={t(locale, 'notes.formatUnderline')}
                title={t(locale, 'notes.formatUnderline')}
                aria-pressed={activeFormats.underline}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execFormat('underline')}
              >
                U
              </button>
              <button
                type="button"
                className={`cz-fmt-btn cz-fmt-strike${activeFormats.strikeThrough ? ' is-active' : ''}`}
                aria-label={t(locale, 'notes.formatStrike')}
                title={t(locale, 'notes.formatStrike')}
                aria-pressed={activeFormats.strikeThrough}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execFormat('strikeThrough')}
              >
                ab
              </button>
              <button
                type="button"
                className={`cz-fmt-btn${activeFormats.insertUnorderedList ? ' is-active' : ''}`}
                aria-label={t(locale, 'notes.formatList')}
                title={t(locale, 'notes.formatList')}
                aria-pressed={activeFormats.insertUnorderedList}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execFormat('insertUnorderedList')}
              >
                <IconBulletList size={15} strokeWidth={1.35} />
              </button>

              <span className="cz-fmt-sep" aria-hidden="true" />

              <button
                type="button"
                className="cz-fmt-btn"
                aria-label={t(locale, 'notes.addTask')}
                title={t(locale, 'notes.addTask')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleInsertChecklist}
              >
                <IconCheckSquare size={15} strokeWidth={1.35} />
              </button>
              <button
                type="button"
                className={`cz-fmt-btn${internalDialog === 'image' ? ' is-active' : ''}`}
                aria-label={t(locale, 'notes.addImage')}
                title={t(locale, 'notes.addImage')}
                aria-pressed={internalDialog === 'image'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openMediaDialog('image')}
              >
                <IconImage size={15} strokeWidth={1.35} />
              </button>
              <button
                type="button"
                className={`cz-fmt-btn${internalDialog === 'video' ? ' is-active' : ''}`}
                aria-label={t(locale, 'notes.addVideo')}
                title={t(locale, 'notes.addVideo')}
                aria-pressed={internalDialog === 'video'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openMediaDialog('video')}
              >
                <IconVideo size={15} strokeWidth={1.35} />
              </button>

              <button
                type="button"
                className="cz-sticky-resize-handle"
                aria-label="Resize note"
                onPointerDown={handleResizePointerDown}
              />
            </footer>
          )}

          {/* Internal scoped dialogs inside the sticky note card */}
          {internalDialog !== 'none' && (
            <div
              className="cz-sticky-internal-backdrop"
              onClick={() => setInternalDialog('none')}
            >
              {(internalDialog === 'image' || internalDialog === 'video') && (
                <div
                  className="cz-sticky-internal-dialog cz-custom-scroll"
                  role="dialog"
                  aria-modal="true"
                  aria-label={
                    internalDialog === 'image'
                      ? t(locale, 'notes.insertImageTitle')
                      : t(locale, 'notes.insertVideoTitle')
                  }
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="cz-sticky-dialog-head">
                    <h3>
                      {internalDialog === 'image' ? <IconImage size={15} /> : <IconVideo size={15} />}
                      <span>
                        {internalDialog === 'image'
                          ? t(locale, 'notes.insertImageTitle')
                          : t(locale, 'notes.insertVideoTitle')}
                      </span>
                    </h3>
                    <button
                      type="button"
                      className="cz-sticky-icon-btn"
                      aria-label={t(locale, 'notes.closeMenu')}
                      onClick={() => setInternalDialog('none')}
                    >
                      <IconClose size={14} />
                    </button>
                  </div>
                  <form className="cz-sticky-dialog-form" onSubmit={handleAddMediaUrl}>
                    <label className="cz-sticky-dialog-field">
                      <span>
                        {internalDialog === 'image'
                          ? t(locale, 'notes.imageUrlLabel')
                          : t(locale, 'notes.videoUrlLabel')}
                      </span>
                      <input
                        type="text"
                        value={mediaUrlDraft}
                        onChange={(e) => {
                          setMediaUrlDraft(e.target.value);
                          if (mediaError) setMediaError('');
                        }}
                        placeholder={
                          internalDialog === 'image'
                            ? 'https://example.com/photo.jpg'
                            : 'https://youtube.com/watch?v=...'
                        }
                        autoFocus
                      />
                    </label>
                    <label className="cz-sticky-dialog-field">
                      <span>{t(locale, 'notes.mediaCaptionPlaceholder')}</span>
                      <input
                        type="text"
                        value={mediaCaptionDraft}
                        onChange={(e) => setMediaCaptionDraft(e.target.value)}
                      />
                    </label>
                    {mediaError && (
                      <p className="cz-sticky-error" role="alert">
                        {mediaError}
                      </p>
                    )}
                    <div className="cz-sticky-dialog-actions-row">
                      <button
                        type="button"
                        className="cz-sticky-secondary-btn"
                        disabled={mediaBusy}
                        onClick={() =>
                          internalDialog === 'image'
                            ? imgInputRef.current?.click()
                            : vidInputRef.current?.click()
                        }
                      >
                        {internalDialog === 'image'
                          ? t(locale, 'notes.uploadImage')
                          : t(locale, 'notes.uploadVideo')}
                      </button>
                      <div className="cz-sticky-dialog-right">
                        <button
                          type="button"
                          className="cz-sticky-secondary-btn"
                          onClick={() => setInternalDialog('none')}
                        >
                          {t(locale, 'notes.cancel')}
                        </button>
                        <button type="submit" className="cz-sticky-primary-btn" disabled={mediaBusy}>
                          {t(locale, 'notes.add')}
                        </button>
                      </div>
                    </div>
                    <input
                      ref={imgInputRef}
                      type="file"
                      accept="image/*"
                      className="cz-sr-only"
                      tabIndex={-1}
                      onChange={handleImageFileChange}
                    />
                    <input
                      ref={vidInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/ogg"
                      className="cz-sr-only"
                      tabIndex={-1}
                      onChange={handleVideoFileChange}
                    />
                  </form>
                </div>
              )}

              {internalDialog === 'delete' && (
                <div
                  className="cz-sticky-internal-dialog cz-custom-scroll"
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
                      onClick={() => setInternalDialog('none')}
                    >
                      <IconClose size={14} />
                    </button>
                  </div>
                  <p className="cz-sticky-dialog-copy">
                    {t(locale, 'notes.deleteConfirmHint')}
                  </p>
                  <div className="cz-sticky-dialog-right">
                    <button
                      type="button"
                      className="cz-sticky-secondary-btn"
                      onClick={() => setInternalDialog('none')}
                    >
                      {t(locale, 'notes.cancel')}
                    </button>
                    <button
                      type="button"
                      className="cz-sticky-danger-btn"
                      onClick={() => {
                        setInternalDialog('none');
                        onDelete(note.id);
                      }}
                    >
                      {t(locale, 'notes.delete')}
                    </button>
                  </div>
                </div>
              )}

              {internalDialog === 'lock' && (
                <div
                  className="cz-sticky-internal-dialog cz-custom-scroll"
                  role="dialog"
                  aria-modal="true"
                  aria-label={t(locale, 'notes.lock')}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="cz-sticky-dialog-head">
                    <h3>
                      <IconLock size={15} />
                      <span>{t(locale, 'notes.lock')}</span>
                    </h3>
                    <button
                      type="button"
                      className="cz-sticky-icon-btn"
                      aria-label={t(locale, 'notes.closeMenu')}
                      onClick={() => setInternalDialog('none')}
                    >
                      <IconClose size={14} />
                    </button>
                  </div>
                  <form className="cz-sticky-dialog-form" onSubmit={handleLockSubmit}>
                    {masterConfigExists && (
                      <div className="cz-note-seg-tabs" role="tablist">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={lockMode === 'own'}
                          className={lockMode === 'own' ? 'is-active' : ''}
                          onClick={() => {
                            setLockError('');
                            setLockMode('own');
                          }}
                        >
                          {t(locale, 'notes.protectOwn')}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={lockMode === 'master'}
                          className={lockMode === 'master' ? 'is-active' : ''}
                          onClick={() => {
                            setLockError('');
                            setLockMode('master');
                          }}
                        >
                          {t(locale, 'notes.protectMaster')}
                        </button>
                      </div>
                    )}

                    {lockMode === 'own' ? (
                      <>
                        <label className="cz-sticky-dialog-field">
                          <span>{t(locale, 'notes.password')}</span>
                          <input
                            type="password"
                            value={lockPw}
                            onChange={(e) => setLockPw(e.target.value)}
                            autoFocus
                          />
                        </label>
                        <label className="cz-sticky-dialog-field">
                          <span>{t(locale, 'notes.confirmPassword')}</span>
                          <input
                            type="password"
                            value={lockConfirmPw}
                            onChange={(e) => setLockConfirmPw(e.target.value)}
                          />
                        </label>
                        {masterConfigExists && (
                          <p className="cz-sticky-dialog-copy">
                            {t(locale, 'notes.protectOwnWithMasterNote')}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="cz-sticky-dialog-copy">
                        {t(locale, 'notes.lockedMasterOnlyHint')}
                      </p>
                    )}

                    {note.locked && !isCurrentlyLocked && (
                      <button
                        type="button"
                        className="cz-sticky-secondary-btn"
                        disabled={lockBusy}
                        onClick={async () => {
                          setLockBusy(true);
                          await onRemoveNoteLock(note.id);
                          setLockBusy(false);
                          setInternalDialog('none');
                        }}
                      >
                        {t(locale, 'notes.removeLock')}
                      </button>
                    )}

                    {lockError && (
                      <p className="cz-sticky-error" role="alert">
                        {lockError}
                      </p>
                    )}

                    <div className="cz-sticky-dialog-right">
                      <button
                        type="button"
                        className="cz-sticky-secondary-btn"
                        onClick={() => setInternalDialog('none')}
                      >
                        {t(locale, 'notes.cancel')}
                      </button>
                      <button type="submit" className="cz-sticky-primary-btn" disabled={lockBusy}>
                        {lockBusy ? t(locale, 'notes.encrypting') : t(locale, 'notes.lock')}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {internalDialog === 'sites' && (
                <div
                  className="cz-sticky-internal-dialog cz-custom-scroll"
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
                      onClick={() => setInternalDialog('none')}
                    >
                      <IconClose size={14} />
                    </button>
                  </div>
                  <NoteSitesPanel
                    note={note}
                    locale={locale}
                    currentPageUrl={currentPageUrl}
                    isIncognito={isIncognito}
                    onUpdateSites={(id, patch) => onUpdateMeta(id, patch)}
                    onClose={() => setInternalDialog('none')}
                  />
                </div>
              )}

              {internalDialog === 'notice' && (
                <div
                  className="cz-sticky-internal-dialog cz-custom-scroll"
                  role="alertdialog"
                  aria-modal="true"
                  aria-label={t(locale, 'notes.noticeTitle')}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="cz-sticky-dialog-head">
                    <h3>{t(locale, 'notes.noticeTitle')}</h3>
                    <button
                      type="button"
                      className="cz-sticky-icon-btn"
                      aria-label={t(locale, 'notes.closeMenu')}
                      onClick={() => setInternalDialog('none')}
                    >
                      <IconClose size={14} />
                    </button>
                  </div>
                  <p className="cz-sticky-dialog-copy">{noticeText}</p>
                  <div className="cz-sticky-dialog-right">
                    <button
                      type="button"
                      className="cz-sticky-primary-btn"
                      onClick={() => setInternalDialog('none')}
                    >
                      {t(locale, 'notes.ok')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </article>
  );
}
