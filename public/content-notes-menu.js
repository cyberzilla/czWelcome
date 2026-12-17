/* Fallback Notes Context Menu for websites that disable native right-click.
   Only activates when event.defaultPrevented === true, leaving native context menu untouched when available. */
(() => {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;

  const HOST_ID = 'czw-notes-fallback-menu-host';
  const COLOR_HEX = {
    amber: '#e6b905',
    sage: '#6fcf7f',
    rose: '#e88db6',
    purple: '#b69ae8',
    sky: '#78b7e8',
    slate: '#64748b',
    transparent: 'rgba(255,255,255,0.45)',
  };

  let activeHost = null;

  function removeMenu() {
    if (activeHost) {
      activeHost.remove();
      activeHost = null;
    }
    const stale = document.getElementById(HOST_ID);
    if (stale) stale.remove();
  }

  function isSafeHttpUrl(raw) {
    if (typeof raw !== 'string') return false;
    try {
      const u = new URL(raw.trim());
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function extractClipFromEvent(target) {
    const pageTitle = document.title || '';
    const sourceUrl = window.location.href;
    const selection = window.getSelection ? String(window.getSelection()).trim() : '';

    if (target instanceof HTMLImageElement && isSafeHttpUrl(target.currentSrc || target.src)) {
      return {
        kind: 'image',
        src: target.currentSrc || target.src,
        sourceUrl,
        pageTitle,
      };
    }

    if (target instanceof HTMLVideoElement) {
      const src = target.currentSrc || target.src;
      if (isSafeHttpUrl(src)) {
        return { kind: 'video', src, sourceUrl, pageTitle };
      }
      const sourceEl = target.querySelector('source[src]');
      if (sourceEl && isSafeHttpUrl(sourceEl.src)) {
        return { kind: 'video', src: sourceEl.src, sourceUrl, pageTitle };
      }
      if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)$/i.test(window.location.hostname) && isSafeHttpUrl(sourceUrl)) {
        return { kind: 'video', src: sourceUrl, sourceUrl, pageTitle };
      }
    }

    if (selection) {
      return {
        kind: 'text',
        text: selection,
        sourceUrl,
        pageTitle,
      };
    }

    if (isSafeHttpUrl(sourceUrl)) {
      return {
        kind: 'text',
        text: pageTitle ? `${pageTitle}\n${sourceUrl}` : sourceUrl,
        sourceUrl,
        pageTitle,
      };
    }
    return null;
  }

  function isTargetInsideCzwOverlay(target) {
    if (!target || typeof target !== 'object') return false;
    if (target instanceof Element) {
      if (target.id === 'czw-web-notes-host' || target.closest('#czw-web-notes-host')) {
        return true;
      }
      const root = target.getRootNode && target.getRootNode();
      if (root instanceof ShadowRoot && root.host && root.host.id === 'czw-web-notes-host') {
        return true;
      }
    }
    return false;
  }

  function makeMenuButton(label, opts, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = opts.sub ? 'item sub' : opts.bold ? 'item bold' : 'item';
    if (opts.dotColor) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = COLOR_HEX[opts.dotColor] || COLOR_HEX.amber;
      btn.appendChild(dot);
    }
    const text = document.createElement('span');
    text.className = 'label';
    text.textContent = label;
    btn.appendChild(text);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  function showToast(shadowRoot, message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    shadowRoot.appendChild(toast);
    window.setTimeout(() => removeMenu(), 1100);
  }

  function renderFallbackMenu(x, y, clip, notes) {
    removeMenu();

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      .menu {
        position: fixed;
        pointer-events: auto;
        width: 260px;
        max-height: 400px;
        overflow-y: auto;
        padding: 6px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,0.22);
        background: rgba(15, 23, 42, 0.94);
        backdrop-filter: blur(14px);
        color: #f8fafc;
        font-family: system-ui, -apple-system, Segoe UI, sans-serif;
        font-size: 13px;
        box-shadow: 0 18px 42px rgba(0,0,0,0.45);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .heading {
        padding: 6px 10px 4px;
        font-size: 11px;
        font-weight: 700;
        color: rgba(248,250,252,0.68);
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .close-x {
        border: none;
        background: transparent;
        color: rgba(248,250,252,0.75);
        cursor: pointer;
        font-size: 14px;
        padding: 2px 6px;
        border-radius: 6px;
      }
      .close-x:hover { background: rgba(255,255,255,0.12); color: #fff; }
      .item {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 7px 10px;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: #f8fafc;
        text-align: left;
        cursor: pointer;
        font: inherit;
      }
      .item:hover, .item:focus-visible {
        background: rgba(245, 158, 11, 0.22);
        outline: none;
      }
      .item.bold { font-weight: 700; }
      .item.sub { padding: 6px 10px 6px 18px; font-size: 12px; }
      .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
      .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
      .divider { height: 1px; margin: 4px 6px; background: rgba(255,255,255,0.14); }
      .toast {
        position: fixed;
        bottom: 24px;
        left: 50%;
        transform: translateX(-50%);
        pointer-events: auto;
        padding: 10px 16px;
        border-radius: 999px;
        background: #0f172a;
        border: 1px solid rgba(255,255,255,0.22);
        color: #f8fafc;
        font-family: system-ui, sans-serif;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 10px 28px rgba(0,0,0,0.35);
      }
    `;
    shadow.appendChild(style);

    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.setAttribute('role', 'menu');
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    menu.style.left = `${Math.max(8, Math.min(x, vw - 270))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, vh - 360))}px`;

    const heading = document.createElement('div');
    heading.className = 'heading';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = 'Notes';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'close-x';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', removeMenu);
    heading.appendChild(titleSpan);
    heading.appendChild(closeBtn);
    menu.appendChild(heading);

    if (clip) {
      menu.appendChild(
        makeMenuButton('+ New Note here', { bold: true }, () => {
          document.dispatchEvent(
            new CustomEvent('czw-web-command', {
              detail: { type: 'create-here', x, y },
            }),
          );
          removeMenu();
        }),
      );

      menu.appendChild(
        makeMenuButton('+ Save to new note', { bold: true }, () => {
          chrome.runtime.sendMessage(
            { type: 'CZW_SAVE_CLIP', targetNoteId: 'new', clip },
            (res) => {
              if (chrome.runtime.lastError) {
                removeMenu();
                return;
              }
              menu.remove();
              showToast(shadow, res && res.ok ? 'Saved to new note' : 'Could not save note');
            },
          );
        }),
      );

      for (const note of notes.slice(0, 12)) {
        const prefix = note.locked ? '[Locked] ' : '';
        menu.appendChild(
          makeMenuButton(
            `Save to: ${prefix}${note.title}`,
            { sub: true, dotColor: note.color },
            () => {
              chrome.runtime.sendMessage(
                { type: 'CZW_SAVE_CLIP', targetNoteId: note.id, clip },
                (res) => {
                  if (chrome.runtime.lastError) {
                    removeMenu();
                    return;
                  }
                  menu.remove();
                  showToast(shadow, res && res.ok ? `Saved to ${note.title}` : 'Could not save note');
                },
              );
            },
          ),
        );
      }
    }

    shadow.appendChild(menu);
    document.documentElement.appendChild(host);
    activeHost = host;
  }

  window.addEventListener(
    'contextmenu',
    (event) => {
      const target = event.target;
      if (
        isTargetInsideCzwOverlay(target) ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLInputElement &&
          !['button', 'checkbox', 'radio', 'submit', 'reset', 'image', 'file'].includes(target.type)) ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }

      const x = event.clientX;
      const y = event.clientY;
      const clip = extractClipFromEvent(target);

      window.setTimeout(() => {
        // Native context menu is available -> let Chrome's native contextMenus handle it.
        if (!event.defaultPrevented) return;
        // Native right-click was disabled by the website -> open our fallback Notes menu.
        try {
          chrome.runtime.sendMessage(
            { type: 'CZW_GET_NOTES', pageUrl: window.location.href },
            (res) => {
            if (chrome.runtime.lastError) return;
            const notes = res && Array.isArray(res.notes) ? res.notes : [];
            renderFallbackMenu(x, y, clip, notes);
          });
        } catch {
          // Ignore invalidated extension context
        }
      }, 0);
    },
    true,
  );

  document.addEventListener('mousedown', (event) => {
    if (activeHost && event.target !== activeHost) {
      removeMenu();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && activeHost) {
      removeMenu();
    }
  });
})();
