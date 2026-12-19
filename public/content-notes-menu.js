/* Fallback Notes Context Menu for websites that disable native right-click.
   Activates when event.defaultPrevented === true AND no custom website context menu
   is detected around the click (smart detection), leaving web app menus untouched. */
(() => {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;

  const HOST_ID = 'czw-notes-fallback-menu-host';
  const DISABLED_HOSTS_KEY = 'czw_notes_fallback_disabled_hosts';
  const OBSERVE_WINDOW_MS = 95;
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
  let disabledHosts = new Set();
  let activePendingCancel = null;

  function normalizeHostname(raw) {
    if (typeof raw !== 'string') return '';
    return raw.trim().toLowerCase().replace(/^www\./, '');
  }

  function loadDisabledHosts() {
    const area = chrome.storage && chrome.storage.local;
    if (!area || typeof area.get !== 'function') return;
    try {
      area.get([DISABLED_HOSTS_KEY], (items) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        const list = items && Array.isArray(items[DISABLED_HOSTS_KEY]) ? items[DISABLED_HOSTS_KEY] : [];
        disabledHosts = new Set(list.map(normalizeHostname).filter(Boolean));
      });
    } catch {
      // Ignore invalidated extension context
    }
  }

  function disableCurrentHost() {
    const host = normalizeHostname(window.location.host || window.location.hostname);
    if (!host) return;
    disabledHosts.add(host);
    const area = chrome.storage && chrome.storage.local;
    if (!area || typeof area.set !== 'function') return;
    try {
      area.get([DISABLED_HOSTS_KEY], (items) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        const prev = items && Array.isArray(items[DISABLED_HOSTS_KEY]) ? items[DISABLED_HOSTS_KEY] : [];
        const merged = Array.from(new Set([...prev.map(normalizeHostname).filter(Boolean), host]));
        area.set({ [DISABLED_HOSTS_KEY]: merged }, () => {
          void (chrome.runtime && chrome.runtime.lastError);
        });
      });
    } catch {
      // Ignore invalidated extension context
    }
  }

  loadDisabledHosts();
  if (chrome.storage && chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local' || !changes[DISABLED_HOSTS_KEY]) return;
        const list = Array.isArray(changes[DISABLED_HOSTS_KEY].newValue)
          ? changes[DISABLED_HOSTS_KEY].newValue
          : [];
        disabledHosts = new Set(list.map(normalizeHostname).filter(Boolean));
      });
    } catch {
      // Ignore invalidated extension context
    }
  }

  function removeMenu() {
    if (activePendingCancel) {
      activePendingCancel();
      activePendingCancel = null;
    }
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

  function isIgnoredOverlayNode(node) {
    if (!node || typeof node !== 'object') return false;
    if (node instanceof Element) {
      if (
        node.id === 'czw-web-notes-host' ||
        node.id === HOST_ID ||
        node.closest('#czw-web-notes-host') ||
        node.closest(`#${HOST_ID}`)
      ) {
        return true;
      }
      const root = node.getRootNode && node.getRootNode();
      if (
        root instanceof ShadowRoot &&
        root.host &&
        (root.host.id === 'czw-web-notes-host' || root.host.id === HOST_ID)
      ) {
        return true;
      }
    }
    return false;
  }

  function isTargetInsideCzwOverlay(target) {
    return isIgnoredOverlayNode(target);
  }

  function safeMatches(el, selector) {
    if (!el || typeof el.matches !== 'function') return false;
    try {
      return el.matches(selector);
    } catch {
      return false;
    }
  }

  function queryOpenPopovers() {
    const out = [];
    try {
      document.querySelectorAll(':popover-open').forEach((el) => out.push(el));
    } catch {
      // :popover-open may throw SyntaxError in older environments/jsdom
    }
    try {
      document.querySelectorAll('dialog[open]').forEach((el) => out.push(el));
    } catch {
      // Ignore query errors
    }
    return out;
  }

  function getElementClassAndId(el) {
    if (!(el instanceof Element)) return '';
    const cls = el.getAttribute('class') || '';
    const id = el.id || '';
    return `${id} ${cls}`.trim();
  }

  function isElementVisibleForMenu(el) {
    if (!(el instanceof Element) || !el.isConnected) return false;
    if (el === document.documentElement || el === document.body) return false;
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const opacity = Number.parseFloat(style.opacity || '1');
    if (Number.isFinite(opacity) && opacity <= 0.02) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 60 && rect.height >= 24;
  }

  function distanceToRect(px, py, rect) {
    const dx = px < rect.left ? rect.left - px : px > rect.right ? px - rect.right : 0;
    const dy = py < rect.top ? rect.top - py : py > rect.bottom ? py - rect.bottom : 0;
    return Math.hypot(dx, dy);
  }

  function isMenuSizedRect(rect, vw, vh) {
    return (
      rect.width >= 68 &&
      rect.height >= 24 &&
      rect.width <= Math.max(580, vw * 0.65) &&
      rect.height <= Math.max(740, vh * 0.88)
    );
  }

  const MENU_NAME_RE =
    /(?:context[-_]?menu|ctx[-_]?menu|tab[-_]?menu|dropdown[-_]?menu|popup[-_]?menu|right[-_]?click|menu[-_]?(?:list|popup|panel|overlay)|popover)/i;

  function hasSemanticMenuTraits(el) {
    if (!(el instanceof Element)) return false;
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'menu' || role === 'menubar' || role === 'listbox') return true;
    if (safeMatches(el, ':popover-open, dialog[open]')) return true;
    return MENU_NAME_RE.test(getElementClassAndId(el));
  }

  function hasInteractiveOrMenuRows(container) {
    const explicitSelector =
      '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], button, a, li, [onclick], [tabindex], [data-action], [data-cmd], [data-command], [data-menu-item], [data-value], [data-key]';
    const explicitItems = container.querySelectorAll(explicitSelector);
    for (let i = 0; i < explicitItems.length && i < 25; i++) {
      const item = explicitItems[i];
      if (!(item instanceof Element)) continue;
      if (item.hasAttribute('hidden') || item.getAttribute('aria-hidden') === 'true') continue;
      const itemStyle = window.getComputedStyle(item);
      if (itemStyle.display === 'none' || itemStyle.visibility === 'hidden') continue;
      const r = item.getBoundingClientRect();
      if (r.width >= 24 && r.height >= 14) {
        return true;
      }
    }

    const rowCandidates = container.querySelectorAll('div, span, p, label');
    for (let i = 0; i < rowCandidates.length && i < 25; i++) {
      const row = rowCandidates[i];
      const text = (row.textContent || '').trim();
      if (text.length < 2 || text.length > 96) continue;
      const rowStyle = window.getComputedStyle(row);
      if (rowStyle.display === 'none' || rowStyle.visibility === 'hidden') continue;
      if (rowStyle.cursor !== 'pointer') continue;
      const r = row.getBoundingClientRect();
      if (r.width >= 36 && r.height >= 16 && r.height <= 64) {
        return true;
      }
    }

    const containerRect = container.getBoundingClientRect();
    let stackedRows = 0;
    let prevRowBottom = -Infinity;
    const children = container.children;
    for (let i = 0; i < children.length && i < 20; i++) {
      const child = children[i];
      if (!(child instanceof Element)) continue;
      const childStyle = window.getComputedStyle(child);
      if (childStyle.display === 'none' || childStyle.visibility === 'hidden') continue;
      const r = child.getBoundingClientRect();
      if (r.height < 18 || r.height > 56) continue;
      if (r.width < Math.max(48, containerRect.width * 0.5)) continue;
      const text = (child.textContent || '').trim();
      if (text.length < 2 || text.length > 64) continue;
      if (r.top >= prevRowBottom - 4) {
        stackedRows += 1;
        prevRowBottom = r.bottom;
        if (stackedRows >= 2) return true;
      }
    }

    return false;
  }

  function looksLikeCustomMenuBox(node, x, y, vw, vh) {
    if (!(node instanceof Element) || isIgnoredOverlayNode(node)) return false;
    if (!isElementVisibleForMenu(node)) return false;
    const rect = node.getBoundingClientRect();
    if (!isMenuSizedRect(rect, vw, vh)) return false;

    const semantic = hasSemanticMenuTraits(node);
    const dist = distanceToRect(x, y, rect);
    if (dist > (semantic ? 140 : 64)) return false;

    const style = window.getComputedStyle(node);
    const zIndex = Number.parseInt(style.zIndex || '0', 10);
    const isFloating =
      style.position === 'fixed' ||
      style.position === 'absolute' ||
      style.position === 'sticky' ||
      (Number.isFinite(zIndex) && zIndex >= 5) ||
      semantic;
    if (!isFloating) return false;

    if (hasInteractiveOrMenuRows(node)) return true;
    return semantic && (node.textContent || '').trim().length >= 2;
  }

  function evaluateElementSubtreeAsMenu(rootEl, x, y, vw, vh) {
    if (!(rootEl instanceof Element) || isIgnoredOverlayNode(rootEl)) return false;
    if (looksLikeCustomMenuBox(rootEl, x, y, vw, vh)) return true;

    const descendants = rootEl.querySelectorAll(
      '[role="menu"], [role="menubar"], [role="listbox"], dialog[open], ul, menu, nav, aside, div',
    );
    const limit = Math.min(descendants.length, 60);
    for (let i = 0; i < limit; i++) {
      if (looksLikeCustomMenuBox(descendants[i], x, y, vw, vh)) {
        return true;
      }
    }
    return false;
  }

  function collectHitElementsNear(x, y, vw, vh) {
    const probes = [
      [x, y],
      [x + 10, y + 10],
      [x - 10, y + 10],
      [x + 10, y - 10],
      [x, y + 20],
    ];
    const found = [];
    const seen = new Set();
    const hasElementsFromPoint = typeof document.elementsFromPoint === 'function';
    const hasElementFromPoint = typeof document.elementFromPoint === 'function';
    if (!hasElementsFromPoint && !hasElementFromPoint) return found;

    for (const [rawPx, rawPy] of probes) {
      const px = Math.max(0, Math.min(vw - 1, rawPx));
      const py = Math.max(0, Math.min(vh - 1, rawPy));
      let list = [];
      try {
        list = hasElementsFromPoint
          ? document.elementsFromPoint(px, py)
          : [document.elementFromPoint(px, py)].filter(Boolean);
      } catch {
        list = [];
      }
      for (const el of list) {
        if (!(el instanceof Element) || isIgnoredOverlayNode(el)) continue;
        if (el === document.documentElement || el === document.body) continue;
        if (!seen.has(el)) {
          seen.add(el);
          found.push(el);
        }
      }
    }
    return found;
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
      .item.muted { color: rgba(248,250,252,0.68); font-size: 11.5px; }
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

    const hostName = normalizeHostname(window.location.host || window.location.hostname);
    if (hostName) {
      const divider = document.createElement('div');
      divider.className = 'divider';
      menu.appendChild(divider);

      const disableBtn = makeMenuButton(`Disable menu on ${hostName}`, {}, () => {
        disableCurrentHost();
        menu.remove();
        showToast(shadow, `Notes menu disabled on ${hostName}`);
      });
      disableBtn.className = 'item muted';
      menu.appendChild(disableBtn);
    }

    shadow.appendChild(menu);
    document.documentElement.appendChild(host);
    activeHost = host;
  }

  window.addEventListener(
    'contextmenu',
    (event) => {
      removeMenu();

      const target = event.target;
      const currentHost = normalizeHostname(window.location.host || window.location.hostname);
      if (
        (currentHost && disabledHosts.has(currentHost)) ||
        isTargetInsideCzwOverlay(target) ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLInputElement &&
          !['button', 'checkbox', 'radio', 'submit', 'reset', 'image', 'file'].includes(target.type)) ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }

      if (
        target instanceof Element &&
        Boolean(target.closest('[role="menu"], [role="menubar"], [role="listbox"]'))
      ) {
        return;
      }

      const x = event.clientX;
      const y = event.clientY;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const clip = extractClipFromEvent(target);

      const preHitSet = new Set(collectHitElementsNear(x, y, vw, vh));
      const preOpenPopovers = new Set(queryOpenPopovers());
      const touchedNodes = new Set();

      let cancelled = false;
      let windowDone = false;
      let notesReady = false;
      let fetchedNotes = [];
      let observeTimer = null;
      let dispatchTimer = null;

      let observer = null;
      const cleanup = () => {
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        if (observeTimer !== null) {
          window.clearTimeout(observeTimer);
          observeTimer = null;
        }
        if (dispatchTimer !== null) {
          window.clearTimeout(dispatchTimer);
          dispatchTimer = null;
        }
      };

      const cancelDetection = () => {
        if (cancelled) return;
        cancelled = true;
        cleanup();
        if (activePendingCancel === cancelDetection) {
          activePendingCancel = null;
        }
      };
      activePendingCancel = cancelDetection;

      const hasDetectedCustomSiteMenu = () => {
        for (const pop of queryOpenPopovers()) {
          if (!preOpenPopovers.has(pop) && !isIgnoredOverlayNode(pop)) {
            if (evaluateElementSubtreeAsMenu(pop, x, y, vw, vh)) return true;
          }
        }

        for (const node of touchedNodes) {
          if (evaluateElementSubtreeAsMenu(node, x, y, vw, vh)) {
            return true;
          }
        }

        const postHits = collectHitElementsNear(x, y, vw, vh);
        for (const hit of postHits) {
          if (preHitSet.has(hit)) continue;
          let walk = hit;
          for (let depth = 0; depth < 6 && walk && walk !== document.body && walk !== document.documentElement; depth++) {
            if (looksLikeCustomMenuBox(walk, x, y, vw, vh)) {
              return true;
            }
            if (
              walk.tagName &&
              walk.tagName.includes('-') &&
              isElementVisibleForMenu(walk) &&
              isMenuSizedRect(walk.getBoundingClientRect(), vw, vh) &&
              distanceToRect(x, y, walk.getBoundingClientRect()) <= 64
            ) {
              return true;
            }
            walk = walk.parentElement;
          }
        }

        return false;
      };

      const maybeFinish = () => {
        if (cancelled) return;
        if (hasDetectedCustomSiteMenu()) {
          cancelDetection();
          return;
        }
        if (windowDone && notesReady) {
          cancelDetection();
          renderFallbackMenu(x, y, clip, fetchedNotes);
        }
      };

      const observeRoot = document.documentElement || document.body;
      if (typeof MutationObserver !== 'undefined' && observeRoot) {
        observer = new MutationObserver((records) => {
          if (cancelled) return;
          for (const rec of records) {
            if (rec.type === 'childList') {
              if (
                rec.addedNodes.length > 0 &&
                rec.target instanceof Element &&
                rec.target !== document.body &&
                rec.target !== document.documentElement &&
                !isIgnoredOverlayNode(rec.target)
              ) {
                touchedNodes.add(rec.target);
              }
              rec.addedNodes.forEach((n) => {
                if (n instanceof Element && !isIgnoredOverlayNode(n)) {
                  touchedNodes.add(n);
                  const parent = n.parentElement;
                  if (
                    parent &&
                    parent !== document.body &&
                    parent !== document.documentElement &&
                    !isIgnoredOverlayNode(parent)
                  ) {
                    touchedNodes.add(parent);
                  }
                }
              });
            } else if (rec.type === 'attributes' && rec.target instanceof Element) {
              if (!isIgnoredOverlayNode(rec.target)) {
                touchedNodes.add(rec.target);
              }
            }
          }
          if (touchedNodes.size > 0 && event.defaultPrevented && hasDetectedCustomSiteMenu()) {
            cancelDetection();
          }
        });
        observer.observe(observeRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: [
            'style',
            'class',
            'hidden',
            'aria-hidden',
            'aria-expanded',
            'open',
            'data-state',
            'data-open',
            'popover',
          ],
        });
      }

      dispatchTimer = window.setTimeout(() => {
        dispatchTimer = null;
        if (cancelled) return;

        // Native context menu is available -> let Chrome's native contextMenus handle it.
        if (!event.defaultPrevented) {
          cancelDetection();
          return;
        }

        // Website prevented native right-click: check synchronously first whether it rendered its own menu.
        if (hasDetectedCustomSiteMenu()) {
          cancelDetection();
          return;
        }

        observeTimer = window.setTimeout(() => {
          observeTimer = null;
          windowDone = true;
          maybeFinish();
        }, OBSERVE_WINDOW_MS);

        try {
          chrome.runtime.sendMessage(
            { type: 'CZW_GET_NOTES', pageUrl: window.location.href },
            (res) => {
              if (cancelled) return;
              if (chrome.runtime.lastError) {
                cancelDetection();
                return;
              }
              fetchedNotes = res && Array.isArray(res.notes) ? res.notes : [];
              notesReady = true;
              maybeFinish();
            },
          );
        } catch {
          cancelDetection();
        }
      }, 0);
    },
    true,
  );

  document.addEventListener('mousedown', (event) => {
    if (activePendingCancel) {
      activePendingCancel();
    }
    if (activeHost && event.target !== activeHost) {
      removeMenu();
    }
  });

  window.addEventListener(
    'scroll',
    () => {
      if (activePendingCancel) {
        activePendingCancel();
      }
    },
    true,
  );

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (activePendingCancel) {
        activePendingCancel();
      }
      if (activeHost) {
        removeMenu();
      }
    }
  });
})();
