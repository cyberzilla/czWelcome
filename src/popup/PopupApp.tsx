import { useEffect, useMemo, useState } from 'react';
import { IconEye, IconEyeOff, IconGlobe, IconLock, IconNote, IconPlus } from '../components/Icons';
import { t } from '../core/i18n';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  createStorageAdapter,
  loadSettingsWithMigration,
} from '../core/storage';
import type { AppSettings } from '../core/types';
import { resolveEffectiveTheme } from '../newtab/backgrounds/presets';
import {
  addSitePatternToList,
  createStickyNote,
  doesSitePatternMatchUrl,
  extractSiteHost,
  loadStickyNotesState,
  saveStickyNotesState,
  shouldNoteShowOnWebUrl,
} from '../newtab/widgets/notesStore';
import type { StickyNote, StickyNotesState } from '../newtab/widgets/notesStore';

export interface ActiveTabInfo {
  id?: number;
  url: string;
}

export function PopupApp() {
  const storage = useMemo(() => createStorageAdapter(), []);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [notesState, setNotesState] = useState<StickyNotesState>({ version: 2, notes: [] });
  const [tab, setTab] = useState<ActiveTabInfo>({ url: '' });

  useEffect(() => {
    const g = globalThis as {
      chrome?: {
        tabs?: {
          query?: (q: { active: boolean; currentWindow: boolean }) => Promise<Array<{ id?: number; url?: string }>>;
        };
      };
    };

    Promise.all([
      loadSettingsWithMigration(storage),
      loadStickyNotesState(storage),
      g.chrome?.tabs?.query?.({ active: true, currentWindow: true }) ?? Promise.resolve([]),
    ]).then(([loadedSettings, loadedNotes, tabs]) => {
      setSettings(loadedSettings);
      setNotesState(loadedNotes);
      const first = tabs[0];
      if (first) {
        setTab({ id: first.id, url: first.url || '' });
      }
    });
  }, [storage]);

  const effectiveTheme = resolveEffectiveTheme(settings.themeMode, new Date().getHours());
  useEffect(() => {
    document.documentElement.lang = settings.locale;
    document.documentElement.dir = settings.locale === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = effectiveTheme;
    document.documentElement.style.setProperty('--cz-accent', settings.appearance.accentColor);
    document.documentElement.style.setProperty(
      '--cz-accent-text',
      effectiveTheme === 'light' ? '#ffffff' : '#0f172a',
    );
  }, [effectiveTheme, settings.appearance.accentColor, settings.locale]);

  const sendTabCommand = (msg: Record<string, unknown>): Promise<boolean> => {
    const g = globalThis as {
      chrome?: {
        tabs?: {
          sendMessage?: (
            tabId: number,
            payload: unknown,
            cb?: (response?: { ok?: boolean }) => void,
          ) => void;
        };
        runtime?: { lastError?: unknown };
      };
    };
    if (typeof tab.id !== 'number' || !g.chrome?.tabs?.sendMessage) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      const fallbackTimer = window.setTimeout(() => finish(false), 180);
      try {
        g.chrome!.tabs!.sendMessage!(tab.id!, msg, (response) => {
          const err = g.chrome?.runtime?.lastError;
          window.clearTimeout(fallbackTimer);
          finish(!err && response?.ok === true);
        });
      } catch {
        window.clearTimeout(fallbackTimer);
        finish(false);
      }
    });
  };

  const commitNotes = (updater: (prev: StickyNotesState) => StickyNotesState): Promise<void> => {
    const next = updater(notesState);
    setNotesState(next);
    return saveStickyNotesState(storage, next).then(() => undefined);
  };

  const loc = settings.locale;
  const host = tab.url ? extractSiteHost(tab.url) : null;
  const webEnabled = settings.widgets.webNotesEnabled !== false;
  const sortedNotes = [...notesState.notes].sort((a, b) => b.updatedAt - a.updatedAt);

  const matchingNotes = host
    ? sortedNotes.filter((n) => shouldNoteShowOnWebUrl({ ...n, webHidden: false }, tab.url))
    : [];
  const otherNotes = host
    ? sortedNotes.filter((n) => !shouldNoteShowOnWebUrl({ ...n, webHidden: false }, tab.url))
    : sortedNotes;

  const handleNewNoteHere = async () => {
    if (host && typeof tab.id === 'number') {
      const delivered = await sendTabCommand({ type: 'CZW_WEB_CREATE_NOTE_HERE' });
      if (delivered) {
        window.close();
        return;
      }
    }
    await commitNotes((prev) => ({
      ...prev,
      notes: [
        ...prev.notes,
        createStickyNote({
          notesForLayout: prev.notes,
          sites: host ? [host] : undefined,
          showOnAllSites: host ? false : true,
          webHidden: false,
        }),
      ],
    }));
    window.close();
  };

  const handleToggleAttach = (note: StickyNote) => {
    if (!host) return;
    const isMatched = shouldNoteShowOnWebUrl({ ...note, webHidden: false }, tab.url);
    commitNotes((prev) => ({
      ...prev,
      notes: prev.notes.map((n) => {
        if (n.id !== note.id) return n;
        if (!isMatched) {
          return {
            ...n,
            sites: addSitePatternToList(n.sites, host),
            webHidden: false,
            updatedAt: Date.now(),
          };
        }
        if (n.showOnAllSites) {
          return { ...n, webHidden: !n.webHidden, updatedAt: Date.now() };
        }
        const filtered = (n.sites ?? []).filter((pat) => !doesSitePatternMatchUrl(pat, tab.url));
        return { ...n, sites: filtered, webHidden: false, updatedAt: Date.now() };
      }),
    }));
  };

  const renderNoteRow = (note: StickyNote, inSiteSection: boolean) => {
    const title = note.title.trim() || t(loc, 'notes.untitled');
    const isVisibleHere = inSiteSection && !note.webHidden;
    return (
      <div key={note.id} className={`cz-popup-row cz-note-accent-${note.color}`}>
        <button
          type="button"
          className="cz-popup-row-main"
          onClick={async () => {
            if (host) {
              await commitNotes((prev) => ({
                ...prev,
                notes: prev.notes.map((n) =>
                  n.id === note.id
                    ? {
                        ...n,
                        sites: inSiteSection ? n.sites : addSitePatternToList(n.sites, host),
                        webHidden: false,
                        collapsed: false,
                      }
                    : n,
                ),
              }));
              await sendTabCommand({ type: 'CZW_WEB_FOCUS_NOTE', noteId: note.id });
              window.close();
            }
          }}
        >
          <span className={`cz-note-dot cz-swatch-${note.color}`} aria-hidden="true" />
          {note.locked && <IconLock size={12} />}
          <span className="cz-popup-row-title">{title}</span>
        </button>

        {host && inSiteSection && (
          <button
            type="button"
            className="cz-popup-chip-btn"
            aria-label={isVisibleHere ? t(loc, 'notes.hideFromCanvas') : t(loc, 'notes.showOnCanvas')}
            title={isVisibleHere ? t(loc, 'notes.hideFromCanvas') : t(loc, 'notes.showOnCanvas')}
            onClick={() =>
              commitNotes((prev) => ({
                ...prev,
                notes: prev.notes.map((n) =>
                  n.id === note.id ? { ...n, webHidden: !n.webHidden } : n,
                ),
              }))
            }
          >
            {isVisibleHere ? <IconEyeOff size={12} /> : <IconEye size={12} />}
          </button>
        )}

        {host && (
          <button
            type="button"
            className="cz-popup-chip-btn"
            onClick={() => handleToggleAttach(note)}
          >
            <IconGlobe size={11} />
            <span>
              {inSiteSection && !note.showOnAllSites
                ? t(loc, 'notes.popupDetachSite')
                : t(loc, 'notes.popupAttachSite')}
            </span>
          </button>
        )}
      </div>
    );
  };

  return (
    <main className="cz-popup">
      <header className="cz-popup-header">
        <div className="cz-popup-titleblock">
          <h1>
            <IconNote size={16} />
            <span>{t(loc, 'notes.stickyTitle')}</span>
          </h1>
          <p className="cz-popup-host" title={host ?? ''}>
            {host ?? 'czWelcome'}
          </p>
        </div>

        <button
          type="button"
          className="cz-popup-secondary"
          onClick={() => {
            const g = globalThis as {
              chrome?: {
                tabs?: { create?: (opts: { url: string }) => void };
                runtime?: { getURL?: (path: string) => string };
              };
            };
            const url = g.chrome?.runtime?.getURL?.('index.html') ?? 'chrome://newtab';
            g.chrome?.tabs?.create?.({ url });
            window.close();
          }}
        >
          {t(loc, 'notes.popupOpenNewTab')}
        </button>
      </header>

      <div className="cz-popup-actions">
        <button
          type="button"
          className="cz-popup-primary"
          disabled={!host}
          onClick={handleNewNoteHere}
        >
          <IconPlus size={14} />
          <span>{t(loc, 'notes.newNoteHere')}</span>
        </button>
        {host && (
          <button
            type="button"
            className="cz-popup-secondary"
            onClick={async () => {
              await sendTabCommand({ type: 'CZW_WEB_OPEN_LIST' });
              window.close();
            }}
          >
            {t(loc, 'notes.list')}
          </button>
        )}
      </div>

      <label className="cz-popup-toggle-row">
        <span>{t(loc, 'notes.webNotesEnabled')}</span>
        <input
          type="checkbox"
          checked={webEnabled}
          onChange={(e) => {
            const next: AppSettings = {
              ...settings,
              widgets: { ...settings.widgets, webNotesEnabled: e.target.checked },
            };
            setSettings(next);
            void storage.set(SETTINGS_STORAGE_KEY, next);
          }}
        />
      </label>

      {!host ? (
        <p className="cz-popup-empty">{t(loc, 'notes.popupUnsupportedPage')}</p>
      ) : (
        <div className="cz-popup-list cz-custom-scroll">
          <div>
            <p className="cz-popup-section-label">{t(loc, 'notes.popupOnThisSite', { host })}</p>
            {matchingNotes.length === 0 ? (
              <p className="cz-popup-empty">{t(loc, 'notes.sitesEmpty')}</p>
            ) : (
              <div className="cz-popup-note-list">
                {matchingNotes.map((n) => renderNoteRow(n, true))}
              </div>
            )}
          </div>

          {otherNotes.length > 0 && (
            <div>
              <p className="cz-popup-section-label">{t(loc, 'notes.popupOtherNotes')}</p>
              <div className="cz-popup-note-list">
                {otherNotes.map((n) => renderNoteRow(n, false))}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
