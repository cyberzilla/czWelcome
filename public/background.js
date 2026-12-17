const STICKY_NOTES_STORAGE_KEY = 'czw_sticky_notes_v2';
const FOCUS_NOTE_ID_KEY = 'czw_focus_note_id';
const NOTE_COLORS = ['amber', 'sage', 'rose', 'purple', 'sky', 'slate'];
const MAX_MENU_NOTES = 25;

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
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

async function readNotesState() {
  const result = await chrome.storage.local.get(STICKY_NOTES_STORAGE_KEY);
  const raw = result && result[STICKY_NOTES_STORAGE_KEY];
  if (raw && raw.version === 2 && Array.isArray(raw.notes)) {
    return raw;
  }
  return { version: 2, notes: [] };
}

async function writeNotesState(state) {
  await chrome.storage.local.set({ [STICKY_NOTES_STORAGE_KEY]: state });
}

function extractHostFromUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    return u.port ? `${host}:${u.port}` : host;
  } catch {
    return null;
  }
}

function doesSitePatternMatchUrl(rawPattern, rawUrl) {
  if (typeof rawPattern !== 'string' || typeof rawUrl !== 'string') return false;
  let u;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const targetHost = u.hostname.toLowerCase();
  const targetHostPort = u.port ? `${targetHost}:${u.port}` : targetHost;
  const targetPath = u.pathname || '/';

  const pat = rawPattern.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!pat) return false;

  const slashIdx = pat.indexOf('/');
  const patHost = slashIdx === -1 ? pat : pat.slice(0, slashIdx);
  const patPath = slashIdx === -1 ? '' : pat.slice(slashIdx);

  let hostMatches = false;
  if (patHost.startsWith('*.')) {
    const base = patHost.slice(2);
    hostMatches = targetHost === base || targetHost.endsWith(`.${base}`);
  } else if (patHost.includes(':')) {
    hostMatches = targetHostPort === patHost;
  } else {
    hostMatches = targetHost === patHost || targetHost.endsWith(`.${patHost}`);
  }
  if (!hostMatches) return false;
  if (!patPath) return true;
  return targetPath === patPath || targetPath.startsWith(`${patPath}/`);
}

function doesNoteMatchUrlRule(note, rawUrl) {
  if (!extractHostFromUrl(rawUrl)) return false;
  if (note && note.showOnAllSites) return true;
  if (!note || !Array.isArray(note.sites) || note.sites.length === 0) return false;
  return note.sites.some((pat) => doesSitePatternMatchUrl(pat, rawUrl));
}

function sendTabWebNoteCommand(tabId, payload, onUnavailable) {
  if (typeof tabId !== 'number' || !chrome.tabs || !chrome.tabs.sendMessage) {
    if (typeof onUnavailable === 'function') onUnavailable();
    return;
  }
  try {
    chrome.tabs.sendMessage(tabId, payload, (response) => {
      const err = chrome.runtime.lastError;
      if ((err || !response || response.ok !== true) && typeof onUnavailable === 'function') {
        onUnavailable();
      }
    });
  } catch {
    if (typeof onUnavailable === 'function') onUnavailable();
  }
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(view) {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

async function deriveAesKeyFromPassword(password, salt, iterations, usages) {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(password)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

async function decryptBytesWithPassword(blob, password) {
  const salt = base64ToBytes(blob.salt);
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);
  const key = await deriveAesKeyFromPassword(password, salt, blob.iterations, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(ciphertext));
  return new Uint8Array(plain);
}

async function encryptBytesWithPassword(plaintext, password, iterations = 100000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKeyFromPassword(password, salt, iterations, ['encrypt']);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(plaintext));
  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
    iterations,
  };
}

async function encryptBytesWithRawKey(plaintext, rawDekBytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(rawDekBytes), { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(plaintext));
  return {
    salt: '',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
    iterations: 0,
  };
}

async function decryptBytesWithRawKey(blob, rawDekBytes) {
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(rawDekBytes), { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(ciphertext));
  return new Uint8Array(plain);
}

async function wrapDekWithMasterPublicKey(rawDekBytes, publicKeySpki) {
  const pubKey = await crypto.subtle.importKey(
    'spki',
    toArrayBuffer(base64ToBytes(publicKeySpki)),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );
  const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pubKey, toArrayBuffer(rawDekBytes));
  return bytesToBase64(new Uint8Array(wrapped));
}

async function unlockMasterPrivateKeyInWorker(config, masterPassword) {
  try {
    const verifierBytes = await decryptBytesWithPassword(config.verifier, masterPassword);
    if (new TextDecoder().decode(verifierBytes) !== 'czwelcome-master-verified-v1') return null;
    const pkcs8 = await decryptBytesWithPassword(config.encryptedPrivateKeyPkcs8, masterPassword);
    return await crypto.subtle.importKey(
      'pkcs8',
      toArrayBuffer(pkcs8),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt'],
    );
  } catch {
    return null;
  }
}

async function handleWorkerMasterCreate(password) {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );
  const spkiBuffer = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const pkcs8Buffer = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey);
  const encryptedPrivateKeyPkcs8 = await encryptBytesWithPassword(new Uint8Array(pkcs8Buffer), password);
  const verifier = await encryptBytesWithPassword(new TextEncoder().encode('czwelcome-master-verified-v1'), password);
  return {
    ok: true,
    config: {
      version: 1,
      publicKeySpki: bytesToBase64(new Uint8Array(spkiBuffer)),
      encryptedPrivateKeyPkcs8,
      verifier,
    },
  };
}

async function handleWorkerMasterVerify(config, password) {
  const pk = await unlockMasterPrivateKeyInWorker(config, password);
  return { ok: Boolean(pk) };
}

async function handleWorkerMasterChange(config, currentPassword, newPassword) {
  const pk = await unlockMasterPrivateKeyInWorker(config, currentPassword);
  if (!pk) return { ok: false };
  const pkcs8Buffer = await crypto.subtle.exportKey('pkcs8', pk);
  const encryptedPrivateKeyPkcs8 = await encryptBytesWithPassword(new Uint8Array(pkcs8Buffer), newPassword);
  const verifier = await encryptBytesWithPassword(new TextEncoder().encode('czwelcome-master-verified-v1'), newPassword);
  return {
    ok: true,
    config: {
      ...config,
      encryptedPrivateKeyPkcs8,
      verifier,
    },
  };
}

async function handleWorkerDecrypt(envelope, password, masterConfig) {
  if (!password) return { ok: false };
  if (envelope && envelope.dekWrappedByNote) {
    try {
      const rawDekBytes = await decryptBytesWithPassword(envelope.dekWrappedByNote, password);
      const plainBytes = await decryptBytesWithRawKey(envelope.encryptedContent, rawDekBytes);
      return {
        ok: true,
        payloadJson: new TextDecoder().decode(plainBytes),
        via: 'note',
        rawDekBase64: bytesToBase64(rawDekBytes),
      };
    } catch {
      // Fall through to master check
    }
  }
  if (masterConfig && envelope && envelope.dekWrappedByMaster) {
    try {
      const pk = await unlockMasterPrivateKeyInWorker(masterConfig, password);
      if (!pk) return { ok: false };
      const plainDek = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, pk, toArrayBuffer(base64ToBytes(envelope.dekWrappedByMaster)));
      const rawDekBytes = new Uint8Array(plainDek);
      const plainBytes = await decryptBytesWithRawKey(envelope.encryptedContent, rawDekBytes);
      return {
        ok: true,
        payloadJson: new TextDecoder().decode(plainBytes),
        via: 'master',
        rawDekBase64: bytesToBase64(rawDekBytes),
      };
    } catch {
      return { ok: false };
    }
  }
  return { ok: false };
}

function createNoteObject(existingNotes, overrides) {
  const count = existingNotes.length;
  const maxZ = existingNotes.reduce((m, n) => Math.max(m, n.zIndex || 10), 10);
  const now = Date.now();
  return {
    id: makeId('sn'),
    title: overrides.title || '',
    color: NOTE_COLORS[count % NOTE_COLORS.length],
    x: 28 + (count % 5) * 28,
    y: 82 + (count % 5) * 26,
    width: 320,
    zIndex: maxZ + 1,
    collapsed: false,
    pinned: overrides.pinned !== undefined ? Boolean(overrides.pinned) : true,
    locked: false,
    sites: overrides.sites,
    showOnAllSites: Boolean(overrides.showOnAllSites),
    webHidden: Boolean(overrides.webHidden),
    content: overrides.content || { body: '', checklist: [], media: [] },
    createdAt: now,
    updatedAt: now,
  };
}

async function createBlankNoteForUrl(rawUrl) {
  const host = extractHostFromUrl(rawUrl);
  const state = await readNotesState();
  const note = createNoteObject(state.notes, {
    title: '',
    sites: host ? [host] : undefined,
    showOnAllSites: host ? false : true,
    pinned: false,
    webHidden: false,
    content: { body: '', bodyHtml: '', checklist: [], media: [] },
  });
  await writeNotesState({ version: 2, notes: [...state.notes, note] });
}

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyClipToContent(content, clip) {
  const safeContent = {
    body: typeof content.body === 'string' ? content.body : '',
    bodyHtml: typeof content.bodyHtml === 'string' ? content.bodyHtml : '',
    checklist: Array.isArray(content.checklist) ? content.checklist : [],
    media: Array.isArray(content.media) ? content.media : [],
    sourceUrl: content.sourceUrl,
  };
  if (!safeContent.bodyHtml && safeContent.body) {
    safeContent.bodyHtml = escapeHtml(safeContent.body).replace(/\r?\n/g, '<br>');
  }
  const safeSource = isSafeHttpUrl(clip.sourceUrl) ? clip.sourceUrl : undefined;
  const caption = typeof clip.pageTitle === 'string' ? clip.pageTitle.trim().slice(0, 140) : '';

  if (clip.kind === 'text' && typeof clip.text === 'string' && clip.text.trim()) {
    const clean = clip.text.trim();
    safeContent.body = safeContent.body.trim() ? `${safeContent.body.trim()}\n\n${clean}` : clean;
    const esc = escapeHtml(clean).replace(/\r?\n/g, '<br>');
    safeContent.bodyHtml = safeContent.bodyHtml.trim()
      ? `${safeContent.bodyHtml}<p>${esc}</p>`
      : `<p>${esc}</p>`;
    if (!safeContent.sourceUrl && safeSource) safeContent.sourceUrl = safeSource;
  } else if ((clip.kind === 'image' || clip.kind === 'video') && isSafeHttpUrl(clip.src)) {
    const src = clip.src.trim();
    const attrs = [
      'class="cz-inline-media"',
      'contenteditable="false"',
      `data-cz-media="${clip.kind}"`,
      `data-src="${escapeHtml(src)}"`,
      caption ? `data-caption="${escapeHtml(caption)}"` : '',
      safeSource ? `data-source="${escapeHtml(safeSource)}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    safeContent.bodyHtml = `${safeContent.bodyHtml}<figure ${attrs}></figure><p><br></p>`;
    const tag = caption ? `[${clip.kind}: ${caption}]` : `[${clip.kind}]`;
    safeContent.body = safeContent.body.trim() ? `${safeContent.body.trim()}\n${tag}` : tag;
    if (!safeContent.sourceUrl && safeSource) safeContent.sourceUrl = safeSource;
  }
  return safeContent;
}

function isWorkerIncognito() {
  return Boolean(typeof chrome !== 'undefined' && chrome.extension && chrome.extension.inIncognitoContext);
}

function unhidePatchForContext(note, clipHost, isIncognito) {
  if (isIncognito) {
    const prev = Array.isArray(note.privateHiddenSites) ? note.privateHiddenSites : [];
    return {
      privateWebHidden: false,
      privateHiddenSites: clipHost ? prev.filter((h) => h !== clipHost) : prev,
    };
  }
  const prev = Array.isArray(note.hiddenSites) ? note.hiddenSites : [];
  return {
    webHidden: false,
    hiddenSites: clipHost ? prev.filter((h) => h !== clipHost) : prev,
  };
}

async function saveClipToStorage(targetNoteId, clip, isIncognito = isWorkerIncognito()) {
  const state = await readNotesState();
  const now = Date.now();
  const titleSeed =
    typeof clip.pageTitle === 'string' && clip.pageTitle.trim()
      ? clip.pageTitle.trim().slice(0, 48)
      : clip.kind === 'image'
        ? 'Clipped image'
        : clip.kind === 'video'
          ? 'Clipped video'
          : 'Web note';

  const clipHost = extractHostFromUrl(clip.sourceUrl);
  if (targetNoteId === 'new' || !targetNoteId) {
    const note = createNoteObject(state.notes, {
      title: titleSeed,
      sites: clipHost ? [clipHost] : undefined,
      showOnAllSites: clipHost ? false : true,
      pinned: clipHost ? false : true,
      webHidden: false,
      content: applyClipToContent({ body: '', checklist: [], media: [] }, clip),
    });
    const nextState = { version: 2, notes: [...state.notes, note] };
    await writeNotesState(nextState);
    return { ok: true, noteId: note.id, title: note.title };
  }

  let matchedTitle = '';
  let matchedId = '';
  const maxZ = state.notes.reduce((m, n) => Math.max(m, n.zIndex || 10), 10);
  const nextNotes = state.notes.map((note) => {
    if (note.id !== targetNoteId) return note;
    matchedTitle = note.title || 'Untitled note';
    matchedId = note.id;
    const existingSites = Array.isArray(note.sites) ? note.sites : [];
    const nextSites =
      !note.showOnAllSites && clipHost && !existingSites.includes(clipHost)
        ? [...existingSites, clipHost]
        : note.sites;
    const clearHide = unhidePatchForContext(note, clipHost, isIncognito);
    if (note.locked) {
      const pending = Array.isArray(note.pendingClips) ? note.pendingClips : [];
      return {
        ...note,
        pinned: clipHost ? Boolean(note.pinned) : true,
        sites: nextSites,
        ...clearHide,
        zIndex: maxZ + 1,
        updatedAt: now,
        pendingClips: [
          ...pending,
          {
            id: makeId('clip'),
            kind: clip.kind,
            text: clip.text,
            src: clip.src,
            sourceUrl: isSafeHttpUrl(clip.sourceUrl) ? clip.sourceUrl : undefined,
            pageTitle: typeof clip.pageTitle === 'string' ? clip.pageTitle.slice(0, 120) : undefined,
            createdAt: now,
          },
        ],
      };
    }
    return {
      ...note,
      pinned: clipHost ? Boolean(note.pinned) : true,
      collapsed: false,
      sites: nextSites,
      ...clearHide,
      zIndex: maxZ + 1,
      updatedAt: now,
      content: applyClipToContent(note.content || { body: '', checklist: [], media: [] }, clip),
    };
  });

  if (!matchedId) {
    return saveClipToStorage('new', clip);
  }

  await writeNotesState({ version: 2, notes: nextNotes });
  return { ok: true, noteId: matchedId, title: matchedTitle };
}

let menuBuildInFlight = false;
let menuBuildQueued = false;
let menuBuildForceQueued = false;
let lastMenuSignature = null;

function removeAllMenus() {
  return new Promise((resolve) => {
    if (!chrome.contextMenus || !chrome.contextMenus.removeAll) {
      resolve();
      return;
    }
    try {
      chrome.contextMenus.removeAll(() => {
        void chrome.runtime.lastError;
        resolve();
      });
    } catch {
      resolve();
    }
  });
}

function createMenuItem(createProperties) {
  return new Promise((resolve) => {
    if (!chrome.contextMenus || !chrome.contextMenus.create) {
      resolve(false);
      return;
    }
    try {
      chrome.contextMenus.create(createProperties, () => {
        const err = chrome.runtime.lastError;
        resolve(!err);
      });
    } catch {
      resolve(false);
    }
  });
}

async function buildContextMenus(force = false) {
  if (force) menuBuildForceQueued = true;
  if (menuBuildInFlight) {
    menuBuildQueued = true;
    return;
  }
  menuBuildInFlight = true;
  try {
    const state = await readNotesState();
    const sorted = [...state.notes]
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, MAX_MENU_NOTES);

    const signature = sorted
      .map((n) => `${n.id}:${n.locked ? 1 : 0}:${n.title || ''}`)
      .join('\0');

    if (!force && !menuBuildForceQueued && lastMenuSignature === signature) {
      return;
    }
    menuBuildForceQueued = false;

    await removeAllMenus();

    const rootOk = await createMenuItem({
      id: 'czw-notes-root',
      title: 'Notes',
      contexts: ['page', 'selection', 'image', 'video'],
    });
    if (!rootOk) return;

    const childTasks = [
      createMenuItem({
        id: 'czw-new-here',
        parentId: 'czw-notes-root',
        title: '+ New Note on This Page',
        contexts: ['page'],
      }),
      createMenuItem({
        id: 'czw-save-new',
        parentId: 'czw-notes-root',
        title: '+ Save to New Note',
        contexts: ['selection', 'image', 'video', 'page'],
      }),
    ];

    if (sorted.length > 0) {
      childTasks.push(
        createMenuItem({
          id: 'czw-save-sep',
          parentId: 'czw-notes-root',
          type: 'separator',
          contexts: ['selection', 'image', 'video', 'page'],
        }),
      );
      const seenIds = new Set();
      for (const note of sorted) {
        if (!note || !note.id || seenIds.has(note.id)) continue;
        seenIds.add(note.id);
        const label = `${note.locked ? '[Locked] ' : ''}${note.title || 'Untitled note'}`.slice(0, 64);
        childTasks.push(
          createMenuItem({
            id: `czw-save-note:${note.id}`,
            parentId: 'czw-notes-root',
            title: label,
            contexts: ['selection', 'image', 'video', 'page'],
          }),
        );
      }
    }

    await Promise.all(childTasks);
    lastMenuSignature = signature;
  } finally {
    menuBuildInFlight = false;
    if (menuBuildQueued) {
      const nextForce = menuBuildForceQueued;
      menuBuildQueued = false;
      menuBuildForceQueued = false;
      void buildContextMenus(nextForce);
    }
  }
}

chrome.runtime.onInstalled.addListener(() => {
  lastMenuSignature = null;
  void buildContextMenus(true);
});

chrome.runtime.onStartup.addListener(() => {
  lastMenuSignature = null;
  void buildContextMenus(true);
});

if (isWorkerIncognito()) {
  void buildContextMenus(true);
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[STICKY_NOTES_STORAGE_KEY]) {
    void buildContextMenus(false);
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const menuId = String(info.menuItemId || '');
  const sourceUrl = info.pageUrl || (tab && tab.url) || '';
  const pageTitle = (tab && tab.title) || '';

  if (menuId === 'czw-new-here') {
    const targetUrl = (tab && tab.url) || sourceUrl;
    if (tab && typeof tab.id === 'number') {
      sendTabWebNoteCommand(tab.id, { type: 'CZW_WEB_CREATE_NOTE_HERE' }, () => {
        if (isSafeHttpUrl(targetUrl)) {
          void createBlankNoteForUrl(targetUrl);
        }
      });
    } else if (isSafeHttpUrl(targetUrl)) {
      void createBlankNoteForUrl(targetUrl);
    }
    return;
  }

  let clip = null;
  if (info.mediaType === 'image' && isSafeHttpUrl(info.srcUrl)) {
    clip = { kind: 'image', src: info.srcUrl, sourceUrl, pageTitle };
  } else if (info.mediaType === 'video' && isSafeHttpUrl(info.srcUrl)) {
    clip = { kind: 'video', src: info.srcUrl, sourceUrl, pageTitle };
  } else if (typeof info.selectionText === 'string' && info.selectionText.trim()) {
    clip = { kind: 'text', text: info.selectionText.trim(), sourceUrl, pageTitle };
  } else if (isSafeHttpUrl(sourceUrl)) {
    clip = {
      kind: 'text',
      text: pageTitle ? `${pageTitle}\n${sourceUrl}` : sourceUrl,
      sourceUrl,
      pageTitle,
    };
  }

  if (!clip) return;

  const clickIncognito = Boolean((tab && tab.incognito) || isWorkerIncognito());
  if (menuId === 'czw-save-new') {
    void saveClipToStorage('new', clip, clickIncognito).catch(() => {});
  } else if (menuId.startsWith('czw-save-note:')) {
    const noteId = menuId.slice('czw-save-note:'.length);
    void saveClipToStorage(noteId, clip, clickIncognito).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'CZW_GET_TAB_CONTEXT') {
    const tabIncognito =
      _sender && _sender.tab && typeof _sender.tab.incognito === 'boolean'
        ? _sender.tab.incognito
        : isWorkerIncognito();
    sendResponse({ isIncognito: tabIncognito });
    return false;
  }

  if (message.type === 'CZW_GET_NOTES') {
    readNotesState()
      .then((state) => {
        const pageUrl = typeof message.pageUrl === 'string' ? message.pageUrl.trim() : '';
        const scoped = pageUrl
          ? state.notes.filter((n) => doesNoteMatchUrlRule(n, pageUrl))
          : state.notes;
        const notes = [...scoped]
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
          .slice(0, MAX_MENU_NOTES)
          .map((n) => ({
            id: n.id,
            title: n.title || 'Untitled note',
            color: n.color || 'amber',
            locked: Boolean(n.locked),
            pinned: Boolean(n.pinned),
          }));
        sendResponse({ ok: true, notes });
      })
      .catch(() => sendResponse({ ok: false, notes: [] }));
    return true;
  }

  if (message.type === 'CZW_SAVE_CLIP' && message.clip) {
    const msgIncognito =
      _sender && _sender.tab && typeof _sender.tab.incognito === 'boolean'
        ? _sender.tab.incognito
        : isWorkerIncognito();
    saveClipToStorage(message.targetNoteId || 'new', message.clip, msgIncognito)
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'CZW_OPEN_NOTE') {
    const open = () => void chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    if (typeof message.noteId === 'string' && message.noteId) {
      chrome.storage.local
        .set({ [FOCUS_NOTE_ID_KEY]: message.noteId })
        .then(() => {
          open();
          sendResponse({ ok: true });
        })
        .catch(() => sendResponse({ ok: false }));
    } else {
      open();
      sendResponse({ ok: true });
    }
    return true;
  }

  if (message.type === 'CZW_CRYPTO_DECRYPT') {
    handleWorkerDecrypt(message.envelope, message.password, message.masterConfig)
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'CZW_CRYPTO_ENCRYPT') {
    (async () => {
      const rawDekBytes = message.existingDekBase64
        ? base64ToBytes(message.existingDekBase64)
        : crypto.getRandomValues(new Uint8Array(32));
      const encryptedContent = await encryptBytesWithRawKey(
        new TextEncoder().encode(String(message.payloadJson || '')),
        rawDekBytes,
      );
      const envelope = { encryptedContent };
      if (message.notePassword) {
        envelope.dekWrappedByNote = await encryptBytesWithPassword(rawDekBytes, message.notePassword);
      }
      if (message.masterPublicKeySpki) {
        envelope.dekWrappedByMaster = await wrapDekWithMasterPublicKey(rawDekBytes, message.masterPublicKeySpki);
      }
      sendResponse({ ok: true, envelope, rawDekBase64: bytesToBase64(rawDekBytes) });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'CZW_CRYPTO_REENCRYPT') {
    encryptBytesWithRawKey(
      new TextEncoder().encode(String(message.payloadJson || '')),
      base64ToBytes(String(message.rawDekBase64 || '')),
    )
      .then((encryptedContent) => {
        sendResponse({
          ok: true,
          envelope: { ...message.envelope, encryptedContent },
        });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'CZW_CRYPTO_REWRAP') {
    wrapDekWithMasterPublicKey(
      base64ToBytes(String(message.rawDekBase64 || '')),
      String(message.masterPublicKeySpki || ''),
    )
      .then((wrapped) => {
        sendResponse({
          ok: true,
          envelope: { ...message.envelope, dekWrappedByMaster: wrapped },
        });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'CZW_CRYPTO_MASTER_CREATE') {
    handleWorkerMasterCreate(String(message.password || ''))
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'CZW_CRYPTO_MASTER_VERIFY') {
    handleWorkerMasterVerify(message.config, String(message.password || ''))
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'CZW_CRYPTO_MASTER_CHANGE') {
    handleWorkerMasterChange(
      message.config,
      String(message.currentPassword || ''),
      String(message.newPassword || ''),
    )
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command, tab) => {
    if (command !== 'new-note-on-page') return;
    let targetTab = tab && typeof tab.id === 'number' ? tab : undefined;
    if (!targetTab && chrome.tabs && chrome.tabs.query) {
      const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
      targetTab = activeTabs && activeTabs[0] ? activeTabs[0] : undefined;
    }
    if (targetTab && typeof targetTab.id === 'number') {
      sendTabWebNoteCommand(targetTab.id, { type: 'CZW_WEB_CREATE_NOTE_HERE' }, () => {
        if (isSafeHttpUrl(targetTab.url)) {
          void createBlankNoteForUrl(targetTab.url);
        }
      });
    }
  });
}
