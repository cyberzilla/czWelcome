import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createStorageAdapter, DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../src/core/storage';
import { WebNotesOverlay } from '../../src/content/WebNotesOverlay';
import type { WebNotesCommandDetail } from '../../src/content/WebNotesOverlay';
import { adaptNotesCssForShadow } from '../../src/content/shadowCss';
import { PopupApp } from '../../src/popup/PopupApp';

async function loadNotesWidgetsCss(): Promise<string> {
  const fsMod = (await import('node:fs' as string)) as {
    readFileSync: (path: string, encoding: 'utf8') => string;
  };
  return fsMod.readFileSync('src/newtab/widgets/notesWidgets.css', 'utf8');
}
import {
  STICKY_NOTES_STORAGE_KEY,
  createStickyNote,
  doesSitePatternMatchUrl,
  extractClipFromContextTarget,
  normalizeSitePattern,
  sanitizeNoteHtml,
  shouldNoteShowOnWebUrl,
} from '../../src/newtab/widgets/notesStore';

describe('Web page Notes injection, per-note site matching, Shadow DOM CSS, and Popup', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('normalizes and matches per-note domain, wildcard subdomain, and path patterns accurately', () => {
    expect(normalizeSitePattern('https://GitHub.com/cyberzilla/czGreeting/')).toBe(
      'github.com/cyberzilla/czGreeting',
    );
    expect(normalizeSitePattern('*.wikipedia.org')).toBe('*.wikipedia.org');
    expect(normalizeSitePattern('javascript:alert(1)')).toBeNull();
    expect(normalizeSitePattern('chrome://extensions')).toBeNull();

    expect(doesSitePatternMatchUrl('github.com', 'https://github.com/explore')).toBe(true);
    expect(doesSitePatternMatchUrl('github.com', 'https://www.github.com/login')).toBe(true);
    expect(doesSitePatternMatchUrl('github.com', 'https://gitlab.com/explore')).toBe(false);

    expect(doesSitePatternMatchUrl('*.wikipedia.org', 'https://en.wikipedia.org/wiki/Paint')).toBe(
      true,
    );
    expect(doesSitePatternMatchUrl('*.wikipedia.org', 'https://wikipedia.org')).toBe(true);

    expect(
      doesSitePatternMatchUrl(
        'developer.mozilla.org/en-US/docs',
        'https://developer.mozilla.org/en-US/docs/Web/API',
      ),
    ).toBe(true);
    expect(
      doesSitePatternMatchUrl(
        'developer.mozilla.org/en-US/docs',
        'https://developer.mozilla.org/en-US/blog',
      ),
    ).toBe(false);

    const siteNote = createStickyNote({
      id: 'sn-gh',
      title: 'Repo checklist',
      sites: ['github.com'],
    });
    expect(shouldNoteShowOnWebUrl(siteNote, 'https://github.com/cyberzilla')).toBe(true);
    expect(shouldNoteShowOnWebUrl(siteNote, 'https://news.ycombinator.com/')).toBe(false);
    expect(
      shouldNoteShowOnWebUrl({ ...siteNote, webHidden: true }, 'https://github.com/cyberzilla'),
    ).toBe(false);

    const globalNote = createStickyNote({
      id: 'sn-global',
      title: 'Global scratchpad',
      showOnAllSites: true,
    });
    expect(shouldNoteShowOnWebUrl(globalNote, 'https://any-example.com/page')).toBe(true);
    expect(shouldNoteShowOnWebUrl(globalNote, 'chrome://newtab')).toBe(false);
  });

  it('adapts notes CSS cleanly for Shadow DOM root scoping and fixed px typography (including leading-dot minified rems)', async () => {
    const out = adaptNotesCssForShadow(
      "html[data-theme='light'] .cz-sticky-note{font-size:.9375rem;gap:.78rem;padding:.85rem .71rem;margin:.79rem 0 .86rem}\nhtml[dir='rtl'] .cz-notes-drawer{gap:1rem}",
      '.cz-web-notes-root { color: #fff; }',
    );
    expect(out).toContain(".cz-web-notes-root[data-theme='light'] .cz-sticky-note");
    expect(out).toContain(".cz-web-notes-root[dir='rtl'] .cz-notes-drawer");
    expect(out).toContain('font-size:15px');
    expect(out).toContain('gap:12.48px');
    expect(out).toContain('padding:13.6px 11.36px');
    expect(out).toContain('margin:12.64px 0 13.76px');
    expect(out).toContain('gap:16px');
    expect(out).not.toMatch(/(?:^|[^a-zA-Z0-9_-])(?:\d*\.\d+|\d+)rem\b/);

    const notesWidgetsCss = await loadNotesWidgetsCss();
    const fullShadowCss = adaptNotesCssForShadow(notesWidgetsCss, '.cz-web-notes-root { color: #fff; }');
    expect(fullShadowCss.length).toBeGreaterThan(200);
    expect(fullShadowCss).not.toMatch(/(?:^|[^a-zA-Z0-9_-])(?:\d*\.\d+|\d+)rem\b/);
  });

  it('scopes drawer and modal backdrop rules above base .cz-modal-backdrop across split CSS chunks', async () => {
    const notesWidgetsCss = await loadNotesWidgetsCss();
    expect(notesWidgetsCss).toContain('.cz-modal-backdrop.cz-notes-drawer-backdrop');
    expect(notesWidgetsCss).toContain("html[dir='rtl'] .cz-modal-backdrop.cz-notes-drawer-backdrop");
    expect(notesWidgetsCss).toContain('.cz-modal-backdrop.cz-note-modal-backdrop');
    expect(notesWidgetsCss).toContain('.cz-modal-backdrop.cz-lightbox-backdrop');
    expect(notesWidgetsCss).toContain('.cz-icon-pill.cz-lightbox-close');
    expect(notesWidgetsCss).not.toMatch(/(?:^|\n)\s*\.cz-notes-drawer-backdrop\s*\{/);
    expect(notesWidgetsCss).toMatch(/\.cz-sticky-header\s*\{[^}]*background:\s*transparent;/);
    expect(notesWidgetsCss).toMatch(/\.cz-sticky-note\s*\{[^}]*linear-gradient\([^}]*--cz-note-bar-rgb[^}]*36px[^}]*--cz-note-bg-rgb/s);
  });

  it('renders only matching site notes inside Shadow DOM and allows adding/removing site rules', async () => {
    const storage = createStorageAdapter(undefined);
    const ghNote = createStickyNote({
      id: 'sn-web-1',
      title: 'GitHub Tasks',
      sites: ['github.com'],
      content: { body: 'Review PR #12', checklist: [], media: [] },
    });
    const docsNote = createStickyNote({
      id: 'sn-web-2',
      title: 'MDN Docs Only',
      sites: ['developer.mozilla.org'],
      content: { body: 'Shadow DOM selection APIs', checklist: [], media: [] },
    });

    await storage.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      locale: 'en',
      widgets: { ...DEFAULT_SETTINGS.widgets, webNotesEnabled: true },
    });
    await storage.set(STICKY_NOTES_STORAGE_KEY, {
      version: 2,
      notes: [ghNote, docsNote],
    });

    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);
    const shadow = hostEl.attachShadow({ mode: 'open' });
    const mount = document.createElement('div');
    shadow.appendChild(mount);

    let sendCmd: ((cmd: WebNotesCommandDetail) => void) | null = null;
    render(
      <WebNotesOverlay
        pageUrl="https://github.com/cyberzilla/czGreeting"
        storage={storage}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          locale: 'en',
          widgets: { ...DEFAULT_SETTINGS.widgets, webNotesEnabled: true },
        }}
        initialNotesState={{ version: 2, notes: [ghNote, docsNote] }}
        onRegisterCommand={(fn) => {
          sendCmd = fn;
          return () => {
            sendCmd = null;
          };
        }}
      />,
      { container: mount },
    );

    // Only github.com note appears on github.com; developer.mozilla.org stays hidden
    await waitFor(() => {
      expect(shadow.querySelector('[data-testid="sticky-note-sn-web-1"]')).toBeInTheDocument();
      expect(shadow.querySelector('[data-testid="sticky-note-sn-web-2"]')).toBeNull();
    });

    // Triggering "create-here" command creates a new note scoped to github.com and NOT pinned to New Tab
    sendCmd!({ type: 'create-here', x: 100, y: 120 });
    await waitFor(() => {
      expect(shadow.querySelectorAll('article.cz-sticky-note')).toHaveLength(2);
    });

    const saved = await storage.get(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [] as typeof ghNote[] });
    const createdNote = saved.notes.find((n) => n.id !== 'sn-web-1' && n.id !== 'sn-web-2');
    expect(createdNote?.sites).toEqual(['github.com']);
    expect(createdNote?.pinned).toBe(false);

    // Website Notes List defaults to showing ONLY notes registered on github.com
    sendCmd!({ type: 'open-list' });
    await waitFor(() => {
      expect(shadow.querySelector('[role="dialog"][aria-label="Notes list"]')).toBeInTheDocument();
    });
    const drawerEl = shadow.querySelector('[role="dialog"][aria-label="Notes list"]')!;
    expect(drawerEl.textContent).toContain('GitHub Tasks');
    expect(drawerEl.textContent).not.toContain('MDN Docs Only');

    // Switching to "All notes" reveals non-matching notes too
    const allNotesTab = Array.from(drawerEl.querySelectorAll('button')).find((b) =>
      /all notes/i.test(b.textContent || ''),
    )!;
    fireEvent.click(allNotesTab);
    expect(drawerEl.textContent).toContain('MDN Docs Only');

    hostEl.remove();
  });

  it('lets the extension Popup attach or detach any note to the active website', async () => {
    const note = createStickyNote({
      id: 'sn-pop-1',
      title: 'Reading Note',
      sites: [],
    });
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: 'en' }),
    );
    window.localStorage.setItem(
      STICKY_NOTES_STORAGE_KEY,
      JSON.stringify({ version: 2, notes: [note] }),
    );

    const g = globalThis as { chrome?: unknown };
    const prevChrome = g.chrome;
    const sendMessage = vi.fn();
    g.chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 7, url: 'https://docs.python.org/3/tutorial/' }]),
        sendMessage,
        create: vi.fn(),
      },
      runtime: {},
    };

    try {
      render(<PopupApp />);
      await waitFor(() => {
        expect(screen.getByText(/notes on docs\.python\.org/i)).toBeInTheDocument();
      });

      const showHereBtn = screen.getByRole('button', { name: /show here/i });
      fireEvent.click(showHereBtn);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /remove from site/i })).toBeInTheDocument();
      });
    } finally {
      g.chrome = prevChrome;
    }
  });

  it('queues create-here before hydration completes so existing notes in storage are preserved', async () => {
    const storage = createStorageAdapter(undefined);
    const existing = createStickyNote({
      id: 'sn-existing-1',
      title: 'Keep Me',
      sites: ['github.com'],
      content: { body: 'Important note', checklist: [], media: [] },
    });
    await storage.set(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [existing] });

    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);
    render(
      <WebNotesOverlay
        pageUrl="https://en.wikipedia.org/wiki/Data_Matrix"
        storage={storage}
        onRegisterCommand={(fn) => {
          fn({ type: 'create-here', x: 80, y: 90 });
          return () => {};
        }}
      />,
      { container: hostEl },
    );

    await waitFor(async () => {
      const saved = await storage.get(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [] as typeof existing[] });
      expect(saved.notes).toHaveLength(2);
      expect(saved.notes.some((n) => n.id === 'sn-existing-1')).toBe(true);
      const added = saved.notes.find((n) => n.id !== 'sn-existing-1');
      expect(added?.sites).toEqual(['en.wikipedia.org']);
    });

    hostEl.remove();
  });

  it('falls back to saving a site note directly to storage when popup sendMessage fails on an unrefreshed tab', async () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: 'en' }),
    );
    window.localStorage.setItem(
      STICKY_NOTES_STORAGE_KEY,
      JSON.stringify({ version: 2, notes: [] }),
    );

    const g = globalThis as { chrome?: unknown };
    const prevChrome = g.chrome;
    const runtimeMock: { lastError?: { message: string } } = {};
    g.chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 12, url: 'https://en.wikipedia.org/wiki/Data_Matrix' }]),
        sendMessage: vi.fn((_tabId: number, _payload: unknown, cb?: (res?: unknown) => void) => {
          runtimeMock.lastError = { message: 'Receiving end does not exist.' };
          cb?.(undefined);
        }),
        create: vi.fn(),
      },
      runtime: runtimeMock,
    };

    try {
      render(<PopupApp />);
      await screen.findByText('en.wikipedia.org');
      const createBtn = screen.getByRole('button', { name: /new note here/i });
      fireEvent.click(createBtn);

      await waitFor(() => {
        const raw = window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY);
        const parsed = raw
          ? (JSON.parse(raw) as { notes: Array<{ sites?: string[]; showOnAllSites?: boolean; pinned?: boolean }> })
          : null;
        expect(parsed?.notes).toHaveLength(1);
        expect(parsed?.notes[0]?.sites).toEqual(['en.wikipedia.org']);
        expect(parsed?.notes[0]?.showOnAllSites).toBe(false);
        expect(parsed?.notes[0]?.pinned).toBe(false);
      });
    } finally {
      g.chrome = prevChrome;
    }
  });

  it('persists per-site hide state across reloads, syncs with Extension Popup, and isolates Regular from Private context', async () => {
    const storage = createStorageAdapter(undefined);
    const wikiNote = createStickyNote({
      id: 'sn-wiki-tab-hide',
      title: 'Wiki Tab Note',
      sites: ['en.wikipedia.org'],
      content: { body: 'Visible here', checklist: [], media: [] },
    });
    await storage.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      locale: 'en',
      widgets: { ...DEFAULT_SETTINGS.widgets, webNotesEnabled: true },
    });
    await storage.set(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [wikiNote] });

    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);

    const view = render(
      <WebNotesOverlay
        pageUrl="https://en.wikipedia.org/wiki/Data_Matrix"
        storage={storage}
        initialIsIncognito={false}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          locale: 'en',
          widgets: { ...DEFAULT_SETTINGS.widgets, webNotesEnabled: true },
        }}
        initialNotesState={{ version: 2, notes: [wikiNote] }}
      />,
      { container: hostEl },
    );

    const card = await waitFor(() => screen.getByTestId('sticky-note-sn-wiki-tab-hide'));
    expect(card).toBeInTheDocument();

    const hideBtn = screen.getByRole('button', { name: /hide from tab/i });
    fireEvent.click(hideBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('sticky-note-sn-wiki-tab-hide')).toBeNull();
    });

    // Persisted per-host in regular context (survives browser refresh) while Private context stays visible
    const persisted = await storage.get(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [] as typeof wikiNote[] });
    expect(persisted.notes[0]?.hiddenSites).toEqual(['en.wikipedia.org']);
    expect(persisted.notes[0]?.privateHiddenSites).toBeUndefined();
    expect(shouldNoteShowOnWebUrl(persisted.notes[0], 'https://en.wikipedia.org/wiki/Data_Matrix', false)).toBe(false);
    expect(shouldNoteShowOnWebUrl(persisted.notes[0], 'https://en.wikipedia.org/wiki/Data_Matrix', true)).toBe(true);

    // Simulating a page refresh with persisted state keeps the note hidden in regular context
    view.unmount();
    const hostEl2 = document.createElement('div');
    document.body.appendChild(hostEl2);
    const refreshedView = render(
      <WebNotesOverlay
        pageUrl="https://en.wikipedia.org/wiki/Data_Matrix"
        storage={storage}
        initialIsIncognito={false}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          locale: 'en',
          widgets: { ...DEFAULT_SETTINGS.widgets, webNotesEnabled: true },
        }}
      />,
      { container: hostEl2 },
    );
    await waitFor(() => {
      expect(screen.queryByTestId('sticky-note-sn-wiki-tab-hide')).toBeNull();
    });
    refreshedView.unmount();
    hostEl2.remove();

    // Opening Popup on the same regular Wikipedia tab reflects the synced hidden state ("Show on tab")
    const g = globalThis as { chrome?: unknown };
    const prevChrome = g.chrome;
    try {
      g.chrome = {
        tabs: {
          query: vi.fn().mockResolvedValue([
            { id: 55, url: 'https://en.wikipedia.org/wiki/Data_Matrix', incognito: false },
          ]),
          sendMessage: vi.fn(),
          create: vi.fn(),
        },
        runtime: {},
      };
      const regularPopup = render(<PopupApp />);
      const showBtn = await screen.findByRole('button', { name: /show on tab/i });
      expect(showBtn).toHaveAttribute('aria-pressed', 'true');

      // Clicking "Show on tab" in Popup clears hiddenSites for regular Wikipedia
      fireEvent.click(showBtn);
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /hide from tab/i })).toHaveAttribute('aria-pressed', 'false');
      });
      const afterUnhide = await storage.get(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [] as typeof wikiNote[] });
      expect(shouldNoteShowOnWebUrl(afterUnhide.notes[0], 'https://en.wikipedia.org/wiki/Data_Matrix', false)).toBe(true);
      regularPopup.unmount();

      // Re-hide regular tab, then open Popup in Private window -> Private Popup still shows "Hide from tab" (visible)
      const noteRegHidden = { ...afterUnhide.notes[0], hiddenSites: ['en.wikipedia.org'] };
      await storage.set(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [noteRegHidden] });
      g.chrome = {
        tabs: {
          query: vi.fn().mockResolvedValue([
            { id: 99, url: 'https://en.wikipedia.org/wiki/Data_Matrix', incognito: true },
          ]),
          sendMessage: vi.fn(),
          create: vi.fn(),
        },
        runtime: {},
      };
      const privatePopup = render(<PopupApp />);
      const privHideBtn = await screen.findByRole('button', { name: /hide from tab/i });
      expect(privHideBtn).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(privHideBtn);
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /show on tab/i })).toHaveAttribute('aria-pressed', 'true');
      });
      const afterPrivHide = await storage.get(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [] as typeof wikiNote[] });
      expect(afterPrivHide.notes[0]?.privateHiddenSites).toEqual(['en.wikipedia.org']);
      expect(afterPrivHide.notes[0]?.hiddenSites).toEqual(['en.wikipedia.org']);
      privatePopup.unmount();
    } finally {
      g.chrome = prevChrome;
    }

    hostEl.remove();
  });

  it('avoids TrustedHTML DOMParser/innerHTML sinks during note sanitization and extracts YouTube video clips without element src', () => {
    const domParserSpy = vi.spyOn(globalThis, 'DOMParser');
    const clean = sanitizeNoteHtml('<p>Hello <b>YouTube</b> &amp; friends</p><script>alert(1)</script>');
    expect(clean).toBe('<p>Hello <b>YouTube</b> &amp; friends</p>');
    expect(domParserSpy).not.toHaveBeenCalled();
    domParserSpy.mockRestore();

    const vid = document.createElement('video');
    // blob: URL simulates YouTube MSE video element where .src is blob:... or empty
    Object.defineProperty(vid, 'currentSrc', { value: 'blob:https://www.youtube.com/1234', configurable: true });
    const clip = extractClipFromContextTarget(
      vid,
      'YouTube Demo Video',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
    expect(clip?.kind).toBe('video');
    expect(clip?.src).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });

  it('keeps website-saved clips unpinned from New Tab and filters website context menu list to matching site', async () => {
    const storage = createStorageAdapter(undefined);
    const ghNote = createStickyNote({
      id: 'sn-site-only',
      title: 'GitHub Only Note',
      pinned: false,
      sites: ['github.com'],
      content: { body: 'Stay off New Tab', checklist: [], media: [] },
    });
    const otherNote = createStickyNote({
      id: 'sn-newtab-only',
      title: 'Personal Home Note',
      pinned: true,
      sites: [],
      content: { body: 'New Tab only', checklist: [], media: [] },
    });
    await storage.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      locale: 'en',
      widgets: { ...DEFAULT_SETTINGS.widgets, webNotesEnabled: true, notesEnabled: true },
    });
    await storage.set(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [ghNote, otherNote] });

    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);

    render(
      <WebNotesOverlay
        pageUrl="https://github.com/cyberzilla/czGreeting"
        storage={storage}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          locale: 'en',
          widgets: { ...DEFAULT_SETTINGS.widgets, webNotesEnabled: true },
        }}
        initialNotesState={{ version: 2, notes: [ghNote, otherNote] }}
      />,
      { container: hostEl },
    );

    const card = await waitFor(() => screen.getByTestId('sticky-note-sn-site-only'));
    fireEvent.contextMenu(card, { clientX: 90, clientY: 100 });
    const ctxMenu = screen.getByRole('menu');
    expect(ctxMenu.textContent).toContain('GitHub Only Note');
    expect(ctxMenu.textContent).not.toContain('Personal Home Note');
    expect(ctxMenu.textContent).toContain('(1)');

    // Clip to existing website note -> must remain pinned: false
    const saveToExistingBtn = Array.from(ctxMenu.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('GitHub Only Note'),
    )!;
    fireEvent.click(saveToExistingBtn);

    await waitFor(async () => {
      const saved = await storage.get(STICKY_NOTES_STORAGE_KEY, { version: 2, notes: [] as typeof ghNote[] });
      const updated = saved.notes.find((n) => n.id === 'sn-site-only');
      expect(updated?.pinned).toBe(false);
    });

    hostEl.remove();
  });

  it('registers contextMenus root before children and avoids unchecked lastError or redundant rebuilds during drag', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync: (path: string, encoding: 'utf8') => string;
    };
    const vmMod = (await import('node:vm' as string)) as {
      runInNewContext: (code: string, sandbox: Record<string, unknown>) => unknown;
    };
    const bgCode = fsMod.readFileSync('public/background.js', 'utf8');

    const menuItems = new Map<string, Record<string, unknown>>();
    const errors: string[] = [];
    let uncheckedError: string | undefined;
    let removeAllCalls = 0;

    let storedState = {
      version: 2,
      notes: [
        createStickyNote({
          id: 'sn-menu-1',
          title: 'First Note',
          x: 40,
          y: 50,
          content: { body: 'Hi', checklist: [], media: [] },
        }),
      ],
    };

    const listeners: {
      installed?: () => void;
      storageChanged?: (changes: Record<string, unknown>, area: string) => void;
    } = {};

    const runtimeObj: {
      lastError?: { message: string };
      onInstalled: { addListener: (fn: () => void) => void };
      onStartup: { addListener: (fn: () => void) => void };
      onMessage: { addListener: () => void };
      getURL: (p: string) => string;
    } = {
      onInstalled: { addListener: (fn) => { listeners.installed = fn; } },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: () => {} },
      getURL: (p) => `chrome-extension://test/${p}`,
    };

    let lastErrorRead = true;
    Object.defineProperty(runtimeObj, 'lastError', {
      configurable: true,
      get() {
        lastErrorRead = true;
        return this._err;
      },
      set(val) {
        this._err = val;
        lastErrorRead = !val;
      },
    });

    const chromeMock = {
      runtime: runtimeObj,
      extension: { inIncognitoContext: false },
      storage: {
        local: {
          get: async () => ({ czw_sticky_notes_v2: storedState }),
          set: async () => {},
        },
        onChanged: {
          addListener: (fn: (changes: Record<string, unknown>, area: string) => void) => {
            listeners.storageChanged = fn;
          },
        },
      },
      contextMenus: {
        removeAll: (cb?: () => void) => {
          removeAllCalls += 1;
          setTimeout(() => {
            menuItems.clear();
            cb?.();
          }, 4);
        },
        create: (props: Record<string, unknown>, cb?: () => void) => {
          setTimeout(() => {
            const parentId = props.parentId as string | undefined;
            if (parentId && !menuItems.has(parentId)) {
              const msg = `Cannot find menu item with id ${parentId}`;
              errors.push(msg);
              runtimeObj.lastError = { message: msg };
            } else {
              menuItems.set(String(props.id), props);
              runtimeObj.lastError = undefined;
            }
            cb?.();
            if (!lastErrorRead) {
              uncheckedError = (runtimeObj as { _err?: { message: string } })._err?.message;
            }
          }, 4);
        },
        onClicked: { addListener: () => {} },
      },
      tabs: { create: () => {} },
      commands: { onCommand: { addListener: () => {} } },
    };

    vmMod.runInNewContext(bgCode, {
      chrome: chromeMock,
      crypto: globalThis.crypto,
      TextEncoder,
      TextDecoder,
      URL,
      Set,
      Map,
      Promise,
      console,
      setTimeout,
      clearTimeout,
      atob: globalThis.atob,
      btoa: globalThis.btoa,
    });

    // Fire onInstalled and an immediate storage change concurrently
    listeners.installed?.();
    listeners.storageChanged?.({ czw_sticky_notes_v2: { newValue: storedState } }, 'local');

    await new Promise((r) => setTimeout(r, 80));

    expect(errors).toEqual([]);
    expect(uncheckedError).toBeUndefined();
    expect(menuItems.has('czw-notes-root')).toBe(true);
    expect(menuItems.has('czw-save-note:sn-menu-1')).toBe(true);

    // Moving note coordinates without changing id/title/locked skips rebuilding context menus
    const countBeforeMove = removeAllCalls;
    storedState = {
      version: 2,
      notes: [{ ...storedState.notes[0], x: 300, y: 310 }],
    };
    listeners.storageChanged?.({ czw_sticky_notes_v2: { newValue: storedState } }, 'local');
    await new Promise((r) => setTimeout(r, 30));
    expect(removeAllCalls).toBe(countBeforeMove);
  });
});
