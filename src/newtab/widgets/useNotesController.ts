import { useCallback, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { StorageAdapter } from '../../core/types';
import {
  changeMasterPasswordConfigBridge,
  createMasterPasswordConfigBridge,
  decryptNoteJsonBridge,
  decryptNoteWithMasterSessionBridge,
  encryptNoteJsonBridge,
  reencryptEnvelopeContentBridge,
  rewrapNoteEnvelopeWithMasterBridge,
  unlockMasterSessionBridge,
} from './cryptoBridge';
import type { MasterSessionHandle } from './cryptoBridge';
import type { MasterPasswordConfig } from './notesCrypto';
import {
  addSitePatternToList,
  buildWebHidePatch,
  createStickyNote,
  emptyNoteContent,
  extractSiteHost,
  isValidNoteContent,
  mergeClipIntoContent,
  mergePendingClips,
  nextZIndex,
  normalizeNoteContent,
  saveMasterPasswordConfig,
  saveStickyNotesState,
} from './notesStore';
import type { NoteContentPayload, PendingNoteClip, StickyNote, StickyNotesState } from './notesStore';
import { recordDeletedNoteTombstones } from '../sync/driveSync';

export type UnlockedSessionsMap = Record<
  string,
  { content: NoteContentPayload; rawDekBytes: Uint8Array }
>;

export type NoteMetaPatch = Partial<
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
>;

export interface NotesControllerOptions {
  storage: StorageAdapter;
  onBeforeShowNote?: () => void;
}

export function useNotesController({ storage, onBeforeShowNote }: NotesControllerOptions) {
  const [notesState, setNotesState] = useState<StickyNotesState>({ version: 2, notes: [] });
  const [masterConfig, setMasterConfig] = useState<MasterPasswordConfig | null>(null);
  const [masterSession, setMasterSession] = useState<MasterSessionHandle | null>(null);
  const masterPrivateKey = masterSession?.privateKey ?? null;
  const masterSessionUnlocked = Boolean(masterSession);
  const [unlockedSessions, setUnlockedSessions] = useState<UnlockedSessionsMap>({});
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);

  const encryptSeqRef = useRef<Record<string, number>>({});
  const notesStateRef = useRef<StickyNotesState>(notesState);
  notesStateRef.current = notesState;
  const focusTimerRef = useRef<number | null>(null);

  const setSyncedNotesState: Dispatch<SetStateAction<StickyNotesState>> = useCallback(
    (updater) => {
      setNotesState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        notesStateRef.current = next;
        return next;
      });
    },
    [],
  );

  const commitNotesState = useCallback(
    (updater: (prev: StickyNotesState) => StickyNotesState, persist = true) => {
      setNotesState((prev) => {
        const next = updater(prev);
        notesStateRef.current = next;
        if (persist) {
          void saveStickyNotesState(storage, next);
        }
        return next;
      });
    },
    [storage],
  );

  const unlockedMap = useMemo(() => {
    const out: Record<string, NoteContentPayload> = {};
    for (const [id, entry] of Object.entries(unlockedSessions)) {
      out[id] = entry.content;
    }
    return out;
  }, [unlockedSessions]);

  const pulseFocusNote = useCallback((noteId: string) => {
    setFocusedNoteId(noteId);
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => setFocusedNoteId(null), 1600);
  }, []);

  const handleCreateNoteAt = useCallback(
    (
      x?: number,
      y?: number,
      initialContent?: NoteContentPayload,
      initialTitle?: string,
      extraOverrides?: Partial<StickyNote>,
    ) => {
      onBeforeShowNote?.();
      let createdId = '';
      commitNotesState((prev) => {
        const note = createStickyNote({
          notesForLayout: prev.notes,
          x,
          y,
          title: initialTitle ?? '',
          content: initialContent ?? emptyNoteContent(),
          ...extraOverrides,
        });
        createdId = note.id;
        return { ...prev, notes: [...prev.notes, note] };
      });
      if (createdId) pulseFocusNote(createdId);
      return createdId;
    },
    [commitNotesState, onBeforeShowNote, pulseFocusNote],
  );

  const handleFocusNote = useCallback(
    (noteId: string) => {
      onBeforeShowNote?.();
      commitNotesState((prev) => {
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
    [commitNotesState, onBeforeShowNote, pulseFocusNote],
  );

  const handleSaveClipToExisting = useCallback(
    (noteId: string, clip: PendingNoteClip, siteUrl?: string, isIncognito = false): StickyNote | null => {
      onBeforeShowNote?.();
      const target = notesStateRef.current.notes.find((n) => n.id === noteId);
      if (!target) return null;
      const clipHost = siteUrl ? extractSiteHost(siteUrl) : null;
      const withSite = (n: StickyNote) =>
        clipHost && !n.showOnAllSites ? addSitePatternToList(n.sites, clipHost) : n.sites;
      const unhidePatch = (n: StickyNote) =>
        siteUrl
          ? buildWebHidePatch(n, siteUrl, false, isIncognito)
          : isIncognito
            ? { privateWebHidden: false }
            : { webHidden: false };

      if (target.locked) {
        const session = unlockedSessions[noteId];
        if (session && target.encrypted) {
          const nextContent = mergeClipIntoContent(session.content, clip);
          setUnlockedSessions((prev) => ({
            ...prev,
            [noteId]: { ...session, content: nextContent },
          }));
          void reencryptEnvelopeContentBridge(
            target.encrypted,
            JSON.stringify(nextContent),
            session.rawDekBytes,
          ).then((encrypted) => {
            commitNotesState((prev) => {
              const z = nextZIndex(prev.notes);
              return {
                ...prev,
                notes: prev.notes.map((n) =>
                  n.id === noteId
                    ? {
                        ...n,
                        pinned: siteUrl ? n.pinned : true,
                        collapsed: false,
                        sites: withSite(n),
                        ...unhidePatch(n),
                        zIndex: z,
                        encrypted,
                        updatedAt: Date.now(),
                      }
                    : n,
                ),
              };
            });
          });
        } else {
          commitNotesState((prev) => {
            const z = nextZIndex(prev.notes);
            return {
              ...prev,
              notes: prev.notes.map((n) =>
                n.id === noteId
                  ? {
                      ...n,
                      pinned: siteUrl ? n.pinned : true,
                      collapsed: false,
                      sites: withSite(n),
                      ...unhidePatch(n),
                      zIndex: z,
                      pendingClips: [...(n.pendingClips ?? []), clip],
                      updatedAt: Date.now(),
                    }
                  : n,
              ),
            };
          });
        }
      } else {
        commitNotesState((prev) => {
          const z = nextZIndex(prev.notes);
          return {
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === noteId
                ? {
                    ...n,
                    pinned: siteUrl ? n.pinned : true,
                    collapsed: false,
                    sites: withSite(n),
                    ...unhidePatch(n),
                    zIndex: z,
                    content: mergeClipIntoContent(n.content, clip),
                    updatedAt: Date.now(),
                  }
                : n,
            ),
          };
        });
      }
      return target;
    },
    [commitNotesState, onBeforeShowNote, unlockedSessions],
  );

  const handleBringToFront = useCallback(
    (id: string) => {
      const current = notesStateRef.current.notes;
      const target = current.find((n) => n.id === id);
      if (!target) return;
      const maxZ = current.reduce((m, n) => Math.max(m, n.zIndex), 10);
      if (target.zIndex >= maxZ) return;
      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => (n.id === id ? { ...n, zIndex: nextZIndex(prev.notes) } : n)),
      }));
    },
    [commitNotesState],
  );

  const handleMoveNote = useCallback(
    (id: string, x: number, y: number, commit: boolean) => {
      commitNotesState(
        (prev) => ({
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === id ? { ...n, x, y, updatedAt: commit ? Date.now() : n.updatedAt } : n,
          ),
        }),
        commit,
      );
    },
    [commitNotesState],
  );

  const handleResizeNote = useCallback(
    (id: string, width: number, height: number, commit: boolean) => {
      commitNotesState(
        (prev) => ({
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === id ? { ...n, width, height, updatedAt: commit ? Date.now() : n.updatedAt } : n,
          ),
        }),
        commit,
      );
    },
    [commitNotesState],
  );

  const handleUpdateNoteMeta = useCallback(
    (id: string, patch: NoteMetaPatch) => {
      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)),
      }));
    },
    [commitNotesState],
  );

  const handleToggleCollapse = useCallback(
    (id: string) => {
      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === id ? { ...n, collapsed: !n.collapsed, updatedAt: Date.now() } : n,
        ),
      }));
    },
    [commitNotesState],
  );

  const handleTogglePin = useCallback(
    (id: string) => {
      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === id ? { ...n, pinned: !n.pinned, updatedAt: Date.now() } : n,
        ),
      }));
    },
    [commitNotesState],
  );

  const handleHideFromWeb = useCallback(
    (id: string, pageUrl?: string, isIncognito = false) => {
      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => {
          if (n.id !== id) return n;
          const patch = pageUrl
            ? buildWebHidePatch(n, pageUrl, true, isIncognito)
            : isIncognito
              ? { privateWebHidden: true }
              : { webHidden: true };
          return { ...n, ...patch, updatedAt: Date.now() };
        }),
      }));
    },
    [commitNotesState],
  );

  const handleUpdateNoteContent = useCallback(
    (id: string, content: NoteContentPayload) => {
      const target = notesStateRef.current.notes.find((n) => n.id === id);
      if (!target) return;
      if (target.locked) {
        const session = unlockedSessions[id];
        if (!session || !target.encrypted) return;
        const seq = (encryptSeqRef.current[id] ?? 0) + 1;
        encryptSeqRef.current[id] = seq;
        setUnlockedSessions((prev) => ({ ...prev, [id]: { ...session, content } }));
        void reencryptEnvelopeContentBridge(
          target.encrypted,
          JSON.stringify(content),
          session.rawDekBytes,
        ).then((encrypted) => {
          if (encryptSeqRef.current[id] !== seq) return;
          commitNotesState((prev) => ({
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === id ? { ...n, encrypted, updatedAt: Date.now() } : n,
            ),
          }));
        });
        return;
      }

      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === id ? { ...n, content, updatedAt: Date.now() } : n,
        ),
      }));
    },
    [commitNotesState, unlockedSessions],
  );

  const handleDeleteNote = useCallback(
    (id: string) => {
      setUnlockedSessions((prev) => {
        if (!(id in prev)) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      void recordDeletedNoteTombstones([id], storage);
      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.filter((n) => n.id !== id),
      }));
    },
    [commitNotesState, storage],
  );

  const handleLockNow = useCallback((id: string) => {
    setUnlockedSessions((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }, []);

  const clearMasterSession = useCallback(() => {
    setMasterSession(null);
  }, []);

  const handleLockAll = useCallback(() => {
    setUnlockedSessions({});
    setMasterSession(null);
  }, []);

  const finishDecryptNote = useCallback(
    async (
      note: StickyNote,
      payloadJson: string,
      rawDekBytes: Uint8Array,
    ): Promise<boolean> => {
      try {
        const parsed = JSON.parse(payloadJson) as unknown;
        if (!isValidNoteContent(parsed)) return false;

        let merged = normalizeNoteContent(parsed);
        let nextEncrypted = note.encrypted;
        const hadPending = Boolean(note.pendingClips && note.pendingClips.length > 0);
        if (hadPending) {
          merged = mergePendingClips(note, merged);
        }
        if (nextEncrypted && masterConfig && !nextEncrypted.dekWrappedByMaster) {
          nextEncrypted = await rewrapNoteEnvelopeWithMasterBridge(
            nextEncrypted,
            rawDekBytes,
            masterConfig.publicKeySpki,
          );
        }
        if (hadPending && nextEncrypted) {
          nextEncrypted = await reencryptEnvelopeContentBridge(
            nextEncrypted,
            JSON.stringify(merged),
            rawDekBytes,
          );
        }

        setUnlockedSessions((prev) => ({
          ...prev,
          [note.id]: { content: merged, rawDekBytes },
        }));

        if (hadPending || nextEncrypted !== note.encrypted) {
          commitNotesState((prev) => ({
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === note.id
                ? { ...n, encrypted: nextEncrypted, pendingClips: undefined, updatedAt: Date.now() }
                : n,
            ),
          }));
        }
        return true;
      } catch {
        return false;
      }
    },
    [commitNotesState, masterConfig],
  );

  const handleUnlockNoteWithPassword = useCallback(
    async (noteId: string, password: string): Promise<boolean> => {
      const note = notesStateRef.current.notes.find((n) => n.id === noteId);
      if (!note?.encrypted) return false;
      const res = await decryptNoteJsonBridge(note.encrypted, {
        password,
        masterConfig,
        unlockedMasterPrivateKey: masterSession?.privateKey ?? null,
      });
      if (!res.ok) return false;
      return finishDecryptNote(note, res.payloadJson, res.rawDekBytes);
    },
    [finishDecryptNote, masterConfig, masterSession],
  );

  const handleUnlockNoteWithMasterSession = useCallback(
    async (noteId: string): Promise<boolean> => {
      const note = notesStateRef.current.notes.find((n) => n.id === noteId);
      if (!note?.encrypted || !masterSession) return false;
      const res = await decryptNoteWithMasterSessionBridge(
        note.encrypted,
        masterSession,
        masterConfig,
      );
      if (!res.ok) return false;
      return finishDecryptNote(note, res.payloadJson, res.rawDekBytes);
    },
    [finishDecryptNote, masterConfig, masterSession],
  );

  const handleLockNote = useCallback(
    async (noteId: string, opts: { mode: 'own' | 'master'; password?: string }) => {
      const note = notesStateRef.current.notes.find((n) => n.id === noteId);
      if (!note) return;
      const session = unlockedSessions[noteId];
      const plainContent = note.locked ? session?.content : note.content;
      if (!plainContent) return;

      const { envelope } = await encryptNoteJsonBridge(JSON.stringify(plainContent), {
        notePassword: opts.mode === 'own' ? opts.password : undefined,
        masterPublicKeySpki: masterConfig?.publicKeySpki,
      });

      setUnlockedSessions((prev) => {
        if (!(noteId in prev)) return prev;
        const copy = { ...prev };
        delete copy[noteId];
        return copy;
      });

      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                locked: true,
                content: emptyNoteContent(),
                encrypted: envelope,
                updatedAt: Date.now(),
              }
            : n,
        ),
      }));
    },
    [commitNotesState, masterConfig, unlockedSessions],
  );

  const handleRemoveNoteLock = useCallback(
    async (noteId: string) => {
      const session = unlockedSessions[noteId];
      if (!session) return;
      setUnlockedSessions((prev) => {
        const copy = { ...prev };
        delete copy[noteId];
        return copy;
      });
      commitNotesState((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                locked: false,
                content: session.content,
                encrypted: undefined,
                pendingClips: undefined,
                updatedAt: Date.now(),
              }
            : n,
        ),
      }));
    },
    [commitNotesState, unlockedSessions],
  );

  const handleCreateMaster = useCallback(
    async (password: string) => {
      const { config, session } = await createMasterPasswordConfigBridge(password);
      setMasterConfig(config);
      setMasterSession(session);
      await saveMasterPasswordConfig(storage, config);

      const entries = Object.entries(unlockedSessions);
      if (entries.length > 0) {
        commitNotesState((prev) => ({
          ...prev,
          notes: prev.notes,
        }));
        for (const [id, unlockedEntry] of entries) {
          const target = notesStateRef.current.notes.find((n) => n.id === id);
          if (target?.encrypted && !target.encrypted.dekWrappedByMaster) {
            const wrapped = await rewrapNoteEnvelopeWithMasterBridge(
              target.encrypted,
              unlockedEntry.rawDekBytes,
              config.publicKeySpki,
            );
            commitNotesState((prev) => ({
              ...prev,
              notes: prev.notes.map((n) => (n.id === id ? { ...n, encrypted: wrapped } : n)),
            }));
          }
        }
      }
    },
    [commitNotesState, storage, unlockedSessions],
  );

  const handleUnlockMaster = useCallback(
    async (password: string): Promise<boolean> => {
      if (!masterConfig) return false;
      const session = await unlockMasterSessionBridge(masterConfig, password);
      if (!session) return false;
      setMasterSession(session);
      return true;
    },
    [masterConfig],
  );

  const handleChangeMaster = useCallback(
    async (currentPassword: string, newPassword: string): Promise<boolean> => {
      if (!masterConfig) return false;
      const res = await changeMasterPasswordConfigBridge(masterConfig, currentPassword, newPassword);
      if (!res) return false;
      setMasterConfig(res.config);
      setMasterSession(res.session);
      await saveMasterPasswordConfig(storage, res.config);
      return true;
    },
    [masterConfig, storage],
  );

  const handleRemoveMaster = useCallback(
    async (currentPassword: string): Promise<boolean> => {
      if (!masterConfig) return false;
      const session = await unlockMasterSessionBridge(masterConfig, currentPassword);
      if (!session) return false;
      setMasterConfig(null);
      setMasterSession(null);
      await saveMasterPasswordConfig(storage, null);
      return true;
    },
    [masterConfig, storage],
  );

  const unlockedSessionsRef = useRef<UnlockedSessionsMap>(unlockedSessions);
  unlockedSessionsRef.current = unlockedSessions;

  const syncUnlockedFromState = useCallback(
    async (notes: StickyNote[]) => {
      const currentSessions = unlockedSessionsRef.current;
      const lockedIds = Object.keys(currentSessions);
      if (lockedIds.length === 0) return;

      const updates: Record<string, { content: NoteContentPayload; rawDekBytes: Uint8Array }> = {};
      for (const id of lockedIds) {
        const session = currentSessions[id];
        const note = notes.find((n) => n.id === id);
        if (!note || !note.locked || !note.encrypted || !session) continue;

        try {
          const res = await decryptNoteJsonBridge(note.encrypted, {
            masterConfig,
            unlockedMasterPrivateKey: masterSession?.privateKey ?? null,
          });
          let payloadJson: string | null = res.ok ? res.payloadJson : null;
          const nextRawDek = res.ok ? res.rawDekBytes : session.rawDekBytes;
          if (!payloadJson && globalThis.crypto?.subtle && note.encrypted.encryptedContent) {
            const { decryptNoteWithRawDek } = await import('./notesCrypto');
            const dec = await decryptNoteWithRawDek(note.encrypted, session.rawDekBytes);
            if (dec !== null) payloadJson = dec;
          }
          if (!payloadJson) continue;
          const parsed = JSON.parse(payloadJson) as unknown;
          if (!isValidNoteContent(parsed)) continue;
          const normalized = normalizeNoteContent(parsed);
          if (JSON.stringify(normalized) !== JSON.stringify(session.content)) {
            updates[id] = { content: normalized, rawDekBytes: nextRawDek };
          }
        } catch {
          // Ignore cross-tab decryption mismatch when key differs
        }
      }

      if (Object.keys(updates).length > 0) {
        setUnlockedSessions((prev) => ({ ...prev, ...updates }));
      }
    },
    [masterConfig, masterSession],
  );

  return {
    notesState,
    notesStateRef,
    setNotesState: setSyncedNotesState,
    masterConfig,
    setMasterConfig,
    masterPrivateKey,
    masterSessionUnlocked,
    clearMasterSession,
    unlockedSessions,
    setUnlockedSessions,
    unlockedMap,
    syncUnlockedFromState,
    focusedNoteId,
    pulseFocusNote,
    commitNotesState,
    handleCreateNoteAt,
    handleFocusNote,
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
  };
}
