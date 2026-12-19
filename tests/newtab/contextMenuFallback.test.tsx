import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PopupApp } from '../../src/popup/PopupApp';

let menuScriptCode = '';

beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as {
    readFileSync: (filePath: string, enc: string) => string;
  };
  menuScriptCode = fsMod.readFileSync('public/content-notes-menu.js', 'utf8');
});

function mockRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({ left, top, width, height }),
  } as DOMRect;
}

describe('Website right-click smart detection & per-site fallback menu controls', () => {
  const registeredWinListeners: Array<[string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]> = [];
  const registeredDocListeners: Array<[string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]> = [];
  let origWinAdd: typeof window.addEventListener;
  let origDocAdd: typeof document.addEventListener;
  let origChrome: unknown;
  let origInnerWidth: number;
  let origInnerHeight: number;
  let origElementsFromPoint: typeof document.elementsFromPoint | undefined;
  let origElementFromPoint: typeof document.elementFromPoint | undefined;
  let storageData: Record<string, unknown>;
  let storageListeners: Array<(changes: Record<string, { newValue?: unknown }>, area: string) => void>;
  let sendMessageSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    document.body.innerHTML = '';
    document.getElementById('czw-notes-fallback-menu-host')?.remove();
    storageData = {};
    storageListeners = [];

    origChrome = (globalThis as { chrome?: unknown }).chrome;
    origWinAdd = window.addEventListener.bind(window);
    origDocAdd = document.addEventListener.bind(document);
    origInnerWidth = window.innerWidth;
    origInnerHeight = window.innerHeight;
    origElementsFromPoint = document.elementsFromPoint;
    origElementFromPoint = document.elementFromPoint;

    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

    sendMessageSpy = vi.fn((msg: { type?: string }, cb?: (res: unknown) => void) => {
      if (msg?.type === 'CZW_GET_NOTES') {
        setTimeout(() => {
          cb?.({
            ok: true,
            notes: [
              { id: 'n1', title: 'Work Note', color: 'amber', locked: false, pinned: true },
            ],
          });
        }, 5);
        return;
      }
      cb?.({ ok: true });
    });

    (globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        lastError: undefined,
        sendMessage: sendMessageSpy,
      },
      storage: {
        local: {
          get: (keys: string | string[], cb?: (items: Record<string, unknown>) => void) => {
            const keyList = Array.isArray(keys) ? keys : [keys];
            const out: Record<string, unknown> = {};
            for (const k of keyList) {
              if (k in storageData) out[k] = storageData[k];
            }
            if (typeof cb === 'function') {
              cb(out);
              return;
            }
            return Promise.resolve(out);
          },
          set: (items: Record<string, unknown>, cb?: () => void) => {
            const changes: Record<string, { newValue?: unknown }> = {};
            for (const [k, v] of Object.entries(items)) {
              storageData[k] = v;
              changes[k] = { newValue: v };
            }
            for (const fn of storageListeners) {
              fn(changes, 'local');
            }
            if (typeof cb === 'function') {
              cb();
              return;
            }
            return Promise.resolve();
          },
        },
        onChanged: {
          addListener: (fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void) => {
            storageListeners.push(fn);
          },
        },
      },
    };

    window.addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      registeredWinListeners.push([type, listener, options]);
      origWinAdd(type, listener, options);
    }) as typeof window.addEventListener;

    document.addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      registeredDocListeners.push([type, listener, options]);
      origDocAdd(type, listener, options);
    }) as typeof document.addEventListener;
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const [type, listener, options] of registeredWinListeners.splice(0)) {
      window.removeEventListener(type, listener, options);
    }
    for (const [type, listener, options] of registeredDocListeners.splice(0)) {
      document.removeEventListener(type, listener, options);
    }
    window.addEventListener = origWinAdd;
    document.addEventListener = origDocAdd;
    (globalThis as { chrome?: unknown }).chrome = origChrome;
    Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: origInnerHeight, configurable: true });
    document.elementsFromPoint = origElementsFromPoint as typeof document.elementsFromPoint;
    document.elementFromPoint = origElementFromPoint as typeof document.elementFromPoint;
    document.getElementById('czw-notes-fallback-menu-host')?.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  function loadMenuScript() {
    const runner = new Function(menuScriptCode);
    runner();
  }

  function dispatchRightClick(target: EventTarget, clientX: number, clientY: number) {
    const ev = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX,
      clientY,
    });
    target.dispatchEvent(ev);
    return ev;
  }

  it('does not open fallback menu when native right-click is allowed', async () => {
    loadMenuScript();
    const para = document.createElement('p');
    para.textContent = 'Normal webpage paragraph';
    document.body.appendChild(para);

    dispatchRightClick(para, 180, 140);
    await new Promise((r) => setTimeout(r, 140));

    expect(sendMessageSpy).not.toHaveBeenCalled();
    expect(document.getElementById('czw-notes-fallback-menu-host')).toBeNull();
  });

  it('opens fallback Notes menu when site blocks right-click silently or only shows a distant corner toast', async () => {
    loadMenuScript();
    const article = document.createElement('article');
    article.textContent = 'Protected text';
    document.body.appendChild(article);

    article.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // Distant corner anti-copy toast should NOT fool cursor menu detection
      const toast = document.createElement('div');
      toast.style.position = 'fixed';
      toast.style.right = '24px';
      toast.style.bottom = '24px';
      toast.textContent = 'Right click disabled!';
      toast.getBoundingClientRect = () => mockRect(1020, 650, 220, 44);
      document.body.appendChild(toast);
    });

    dispatchRightClick(article, 220, 180);

    await waitFor(
      () => {
        const host = document.getElementById('czw-notes-fallback-menu-host');
        expect(host).not.toBeNull();
        expect(host?.shadowRoot?.textContent).toContain('+ Save to new note');
        expect(host?.shadowRoot?.textContent).toContain('Work Note');
      },
      { timeout: 1000 },
    );
  });

  it('yields cleanly when AceLite-style Vanilla JS app opens its own stacked tab context menu synchronously', async () => {
    loadMenuScript();
    const tab = document.createElement('div');
    tab.textContent = 'Dashboard';
    tab.getBoundingClientRect = () => mockRect(150, 60, 110, 32);
    document.body.appendChild(tab);

    tab.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const customMenu = document.createElement('div');
      customMenu.style.position = 'fixed';
      customMenu.style.left = '190px';
      customMenu.style.top = '82px';
      customMenu.getBoundingClientRect = () => mockRect(190, 82, 185, 76);

      const item1 = document.createElement('div');
      item1.textContent = 'Close Other Tabs';
      item1.getBoundingClientRect = () => mockRect(190, 86, 185, 32);

      const item2 = document.createElement('div');
      item2.textContent = 'Reload Tab';
      item2.getBoundingClientRect = () => mockRect(190, 118, 185, 32);

      customMenu.appendChild(item1);
      customMenu.appendChild(item2);
      document.body.appendChild(customMenu);
    });

    dispatchRightClick(tab, 185, 86);
    await new Promise((r) => setTimeout(r, 150));

    expect(document.getElementById('czw-notes-fallback-menu-host')).toBeNull();
  });

  it('yields cleanly when a pre-existing hidden menu element is revealed via style attribute mutation', async () => {
    const hiddenMenu = document.createElement('div');
    hiddenMenu.style.position = 'fixed';
    hiddenMenu.style.display = 'none';
    hiddenMenu.getBoundingClientRect = () =>
      hiddenMenu.style.display === 'none' ? mockRect(0, 0, 0, 0) : mockRect(240, 120, 180, 74);

    const btnReload = document.createElement('button');
    btnReload.type = 'button';
    btnReload.textContent = 'Reload Tab';
    btnReload.getBoundingClientRect = () =>
      hiddenMenu.style.display === 'none' ? mockRect(0, 0, 0, 0) : mockRect(244, 124, 170, 30);
    hiddenMenu.appendChild(btnReload);
    document.body.appendChild(hiddenMenu);

    loadMenuScript();

    const target = document.createElement('div');
    target.textContent = 'App Tab';
    document.body.appendChild(target);
    target.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      hiddenMenu.style.left = '240px';
      hiddenMenu.style.top = '120px';
      hiddenMenu.style.display = 'block';
    });

    dispatchRightClick(target, 236, 118);
    await new Promise((r) => setTimeout(r, 150));

    expect(document.getElementById('czw-notes-fallback-menu-host')).toBeNull();
  });

  it('yields cleanly when SPA mounts a role="menu" popup asynchronously ~25ms after contextmenu', async () => {
    loadMenuScript();
    const cell = document.createElement('div');
    cell.textContent = 'Table Row';
    document.body.appendChild(cell);

    cell.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      setTimeout(() => {
        const portalMenu = document.createElement('ul');
        portalMenu.setAttribute('role', 'menu');
        portalMenu.style.position = 'fixed';
        portalMenu.style.left = '305px';
        portalMenu.style.top = '210px';
        portalMenu.getBoundingClientRect = () => mockRect(305, 210, 190, 88);

        const li = document.createElement('li');
        li.setAttribute('role', 'menuitem');
        li.textContent = 'Inspect Row';
        li.getBoundingClientRect = () => mockRect(305, 214, 190, 32);
        portalMenu.appendChild(li);
        document.body.appendChild(portalMenu);
      }, 25);
    });

    dispatchRightClick(cell, 300, 205);
    await new Promise((r) => setTimeout(r, 160));

    expect(document.getElementById('czw-notes-fallback-menu-host')).toBeNull();
  });

  it('supports disabling fallback menu per host and restoring it from PopupApp', async () => {
    loadMenuScript();
    const page = document.createElement('div');
    page.textContent = 'Blocked Canvas';
    document.body.appendChild(page);
    page.addEventListener('contextmenu', (e) => e.preventDefault());

    dispatchRightClick(page, 180, 160);

    await waitFor(
      () => {
        expect(document.getElementById('czw-notes-fallback-menu-host')).not.toBeNull();
      },
      { timeout: 1000 },
    );

    const shadow = document.getElementById('czw-notes-fallback-menu-host')!.shadowRoot!;
    const buttons = Array.from(shadow.querySelectorAll('button.item'));
    const disableBtn = buttons.find((b) => (b.textContent || '').includes('Disable menu on'));
    expect(disableBtn).toBeDefined();

    act(() => {
      fireEvent.click(disableBtn!);
    });

    const hostKey = (window.location.host || window.location.hostname)
      .trim()
      .toLowerCase()
      .replace(/^www\./, '');
    expect(storageData.czw_notes_fallback_disabled_hosts).toEqual([hostKey]);

    // Subsequent blocked right-clicks on the muted host stay suppressed
    await new Promise((r) => setTimeout(r, 1200));
    dispatchRightClick(page, 180, 160);
    await new Promise((r) => setTimeout(r, 140));
    expect(document.getElementById('czw-notes-fallback-menu-host')).toBeNull();

    // Render PopupApp on the same active tab host and toggle fallback menu back ON
    const chromeRef = (globalThis as { chrome: Record<string, unknown> }).chrome;
    chromeRef.tabs = {
      query: async () => [{ id: 7, url: window.location.href, incognito: false }],
    };

    render(<PopupApp />);
    const escapedHost = hostKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hostCheckbox = await screen.findByRole('checkbox', {
      name: new RegExp(`Blocked right-click Notes menu on ${escapedHost}`, 'i'),
    });
    expect(hostCheckbox).not.toBeChecked();

    fireEvent.click(hostCheckbox);
    await waitFor(() => {
      expect(hostCheckbox).toBeChecked();
      expect(storageData.czw_notes_fallback_disabled_hosts).toEqual([]);
    });
  });
});
