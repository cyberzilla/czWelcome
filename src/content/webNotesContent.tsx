import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import notesWidgetsCss from '../newtab/widgets/notesWidgets.css?inline';
import webNotesShadowBaseCss from './webNotesShadowBase.css?inline';
import { adaptNotesCssForShadow } from './shadowCss';
import { WebNotesOverlay } from './WebNotesOverlay';
import type { WebNotesCommandDetail } from './WebNotesOverlay';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, isValidSettings, migrateSettings } from '../core/storage';
import {
  STICKY_NOTES_STORAGE_KEY,
  detectTabIncognitoContext,
  isIncognitoContextSync,
  isValidStickyNotesState,
  shouldNoteShowOnWebUrl,
} from '../newtab/widgets/notesStore';

const HOST_ID = 'czw-web-notes-host';

(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const proto = window.location?.protocol ?? '';
  if (proto !== 'http:' && proto !== 'https:') return;

  const g = globalThis as {
    __czwWebNotesLoaded?: boolean;
    chrome?: {
      runtime?: {
        onMessage?: {
          addListener: (
            cb: (
              msg: unknown,
              sender: unknown,
              sendResponse: (res: unknown) => void,
            ) => boolean | void,
          ) => void;
        };
      };
      storage?: {
        local?: {
          get: (keys: string | string[]) => Promise<Record<string, unknown>>;
        };
        onChanged?: {
          addListener: (
            cb: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void,
          ) => void;
        };
      };
    };
  };

  if (g.__czwWebNotesLoaded) return;
  g.__czwWebNotesLoaded = true;

  let mountedRoot: Root | null = null;
  let mountedUrl = window.location.href;
  let resolvedIncognito = isIncognitoContextSync();
  let incognitoKnown = false;
  let incognitoPromise: Promise<boolean> | null = null;
  let commandHandler: ((cmd: WebNotesCommandDetail) => void) | null = null;
  const queuedCommands: WebNotesCommandDetail[] = [];

  function resolveTabIncognito(): Promise<boolean> {
    if (!incognitoPromise) {
      incognitoPromise = detectTabIncognitoContext().then((val) => {
        resolvedIncognito = val;
        incognitoKnown = true;
        return val;
      });
    }
    return incognitoPromise;
  }

  function renderApp(currentUrl: string) {
    if (!mountedRoot) return;
    mountedRoot.render(
      <WebNotesOverlay
        pageUrl={currentUrl}
        initialIsIncognito={incognitoKnown ? resolvedIncognito : undefined}
        onRegisterCommand={(fn) => {
          commandHandler = fn;
          while (queuedCommands.length > 0) {
            const cmd = queuedCommands.shift();
            if (cmd) fn(cmd);
          }
          return () => {
            commandHandler = null;
          };
        }}
      />,
    );
  }

  function mountIntoDom() {
    if (mountedRoot) return;
    const targetParent = document.documentElement || document.body;
    if (!targetParent) {
      window.addEventListener('DOMContentLoaded', mountIntoDom, { once: true });
      return;
    }
    const stale = document.getElementById(HOST_ID);
    if (stale) stale.remove();

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = [
      'all: initial',
      'position: fixed !important',
      'inset: 0 !important',
      'width: 100% !important',
      'height: 100% !important',
      'max-width: none !important',
      'max-height: none !important',
      'transform: none !important',
      'contain: none !important',
      'filter: none !important',
      'perspective: none !important',
      'z-index: 2147483645 !important',
      'pointer-events: none !important',
    ].join('; ') + ';';

    const shadow = host.attachShadow({ mode: 'open' });
    const cssText = adaptNotesCssForShadow(notesWidgetsCss, webNotesShadowBaseCss);

    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in shadow) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(cssText);
      shadow.adoptedStyleSheets = [sheet];
    } else {
      const style = document.createElement('style');
      style.textContent = cssText;
      shadow.appendChild(style);
    }

    // Prevent host website keyboard shortcuts (YouTube, GitHub, Gmail) from hijacking note typing
    for (const evType of ['keydown', 'keyup', 'keypress']) {
      shadow.addEventListener(evType, (e) => {
        e.stopPropagation();
      });
    }

    const mountPoint = document.createElement('div');
    shadow.appendChild(mountPoint);
    targetParent.appendChild(host);

    mountedRoot = createRoot(mountPoint);
    mountedUrl = window.location.href;
    renderApp(mountedUrl);
  }

  function ensureMounted() {
    if (mountedRoot) return;
    if (document.documentElement || document.body) {
      mountIntoDom();
    } else {
      window.addEventListener('DOMContentLoaded', mountIntoDom, { once: true });
    }
  }

  function dispatchCommand(cmd: WebNotesCommandDetail) {
    ensureMounted();
    if (commandHandler) {
      commandHandler(cmd);
    } else {
      queuedCommands.push(cmd);
    }
  }

  async function evaluateAutoMount() {
    const area = g.chrome?.storage?.local;
    if (!area) return;
    try {
      const raw = await area.get([STICKY_NOTES_STORAGE_KEY, SETTINGS_STORAGE_KEY]);
      const inPrivate = await resolveTabIncognito();
      const notesRaw = raw?.[STICKY_NOTES_STORAGE_KEY];
      const settingsRaw = raw?.[SETTINGS_STORAGE_KEY];
      const resolvedSettings = isValidSettings(settingsRaw)
        ? settingsRaw
        : migrateSettings(settingsRaw ?? DEFAULT_SETTINGS);
      const webEnabled = resolvedSettings.widgets.webNotesEnabled !== false;
      const webCursorEnabled =
        Boolean(resolvedSettings.cursor?.applyOnWebsites) &&
        (resolvedSettings.cursor?.style ?? 'default') !== 'default';

      if (webCursorEnabled) {
        ensureMounted();
        return;
      }

      if (!webEnabled) return;

      if (isValidStickyNotesState(notesRaw)) {
        const url = window.location.href;
        if (notesRaw.notes.some((n) => shouldNoteShowOnWebUrl(n, url, inPrivate))) {
          ensureMounted();
        }
      }
    } catch {
      // Ignore invalidated extension context after extension reload
    }
  }

  function handleUrlChange() {
    const nextUrl = window.location.href;
    if (nextUrl === mountedUrl && mountedRoot) return;
    mountedUrl = nextUrl;
    if (mountedRoot) {
      renderApp(nextUrl);
    } else {
      void evaluateAutoMount();
    }
  }

  void evaluateAutoMount();

  g.chrome?.storage?.onChanged?.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (!mountedRoot && (changes[STICKY_NOTES_STORAGE_KEY] || changes[SETTINGS_STORAGE_KEY])) {
      void evaluateAutoMount();
    }
  });

  g.chrome?.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;
    const payload = msg as { type?: string; noteId?: string; x?: number; y?: number };
    if (payload.type === 'CZW_WEB_CREATE_NOTE_HERE') {
      dispatchCommand({ type: 'create-here', x: payload.x, y: payload.y });
      sendResponse({ ok: true });
      return true;
    }
    if (payload.type === 'CZW_WEB_FOCUS_NOTE' && payload.noteId) {
      dispatchCommand({ type: 'focus-note', noteId: payload.noteId });
      sendResponse({ ok: true });
      return true;
    }
    if (payload.type === 'CZW_WEB_OPEN_LIST') {
      dispatchCommand({ type: 'open-list' });
      sendResponse({ ok: true });
      return true;
    }
    if (payload.type === 'CZW_WEB_TOGGLE_ALL') {
      dispatchCommand({ type: 'toggle-all' });
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  document.addEventListener('czw-web-command', (event) => {
    const custom = event as CustomEvent<WebNotesCommandDetail>;
    if (!custom.detail || custom.detail.type !== 'create-here') return;
    dispatchCommand({ type: 'create-here', x: custom.detail.x, y: custom.detail.y });
  });

  window.addEventListener('popstate', handleUrlChange);
  window.addEventListener('hashchange', handleUrlChange);
  window.addEventListener('yt-navigate-finish', handleUrlChange);
  window.addEventListener('yt-page-data-updated', handleUrlChange);
  const nav = (window as { navigation?: EventTarget }).navigation;
  nav?.addEventListener('navigatesuccess', handleUrlChange);
})();
