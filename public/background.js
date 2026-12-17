const STICKY_NOTES_STORAGE_KEY = 'czw_sticky_notes_v2';
const FOCUS_NOTE_ID_KEY = 'czw_focus_note_id';
const SETTINGS_STORAGE_KEY = 'czw_settings_v2';
const QUICK_LINKS_STORAGE_KEY = 'czw_quick_links_v1';
const NOTES_MASTER_KEY = 'czw_notes_master_v1';
const GDRIVE_STATE_STORAGE_KEY = 'czw_gdrive_state_v1';
const GDRIVE_TOKENS_STORAGE_KEY = 'czw_gdrive_tokens_v1';
const GDRIVE_CUSTOM_CONFIG_STORAGE_KEY = 'czw_gdrive_custom_config_v1';
const NOTES_TOMBSTONES_STORAGE_KEY = 'czw_notes_tombstones_v1';
const SYNC_META_STORAGE_KEY = 'czw_sync_meta_v1';
const GOOGLE_DRIVE_SYNC_FILENAME = 'czwelcome-sync-v1.json';
const SECRET_JSON_RELATIVE_PATH = 'secret/secret.json';
const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];
const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_TOMBSTONES = 500;
const MAX_AVATAR_BYTES = 128 * 1024;
const NOTE_COLORS = ['amber', 'sage', 'rose', 'purple', 'sky', 'slate'];
const MAX_MENU_NOTES = 25;

let isApplyingRemoteSync = false;
const remoteWrittenJsonByKey = new Map();
let autoSyncDebounceTimer = null;
let syncInFlightPromise = null;
let syncMetaQueue = Promise.resolve();
let driveStateQueue = Promise.resolve();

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

function readSyncStorageKeys(keys) {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') {
      resolve({});
      return;
    }
    chrome.storage.local.get(keys, (items) => {
      const err = chrome.runtime && chrome.runtime.lastError;
      if (err) {
        resolve({});
        return;
      }
      resolve(items && typeof items === 'object' ? items : {});
    });
  });
}

function writeSyncStorageMap(map) {
  return new Promise((resolve, reject) => {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.set !== 'function') {
      resolve();
      return;
    }
    chrome.storage.local.set(map, () => {
      const err = chrome.runtime && chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message || 'Storage write failed'));
        return;
      }
      resolve();
    });
  });
}

function removeSyncStorageKeys(keys) {
  return new Promise((resolve) => {
    if (
      !chrome.storage ||
      !chrome.storage.local ||
      typeof chrome.storage.local.remove !== 'function'
    ) {
      resolve();
      return;
    }
    chrome.storage.local.remove(keys, () => {
      void (chrome.runtime && chrome.runtime.lastError);
      resolve();
    });
  });
}

function createDefaultDriveUiState(extra = {}) {
  return {
    version: 1,
    connected: false,
    account: null,
    autoSync: true,
    status: 'idle',
    lastSyncAt: null,
    lastError: '',
    remoteFileId: null,
    notesCount: 0,
    configAvailable: true,
    configSource: 'none',
    proxyConfigured: false,
    ...extra,
  };
}

function isValidDriveUiState(value) {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    value.version === 1 &&
    typeof value.connected === 'boolean' &&
    typeof value.autoSync === 'boolean' &&
    typeof value.lastError === 'string'
  );
}

async function readDriveUiState() {
  const items = await readSyncStorageKeys([GDRIVE_STATE_STORAGE_KEY]);
  const raw = items[GDRIVE_STATE_STORAGE_KEY];
  return isValidDriveUiState(raw) ? raw : createDefaultDriveUiState();
}

function updateDriveUiState(patchOrUpdater) {
  driveStateQueue = driveStateQueue
    .catch(() => undefined)
    .then(async () => {
      const current = await readDriveUiState();
      const next =
        typeof patchOrUpdater === 'function'
          ? patchOrUpdater(current)
          : { ...current, ...patchOrUpdater, version: 1 };
      await writeSyncStorageMap({ [GDRIVE_STATE_STORAGE_KEY]: next });
      return next;
    });
  return driveStateQueue;
}

function base64ToBase64Url(base64) {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomBase64Url(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64ToBase64Url(bytesToBase64(bytes));
}

async function createPkcePair() {
  const verifier = randomBase64Url(48);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64ToBase64Url(bytesToBase64(new Uint8Array(digest)));
  return { verifier, challenge };
}

function isSafeHttpsUrl(raw) {
  if (typeof raw !== 'string') return false;
  try {
    return new URL(raw.trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

function parseOAuthClientConfigJson(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const candidate =
    raw.installed && typeof raw.installed === 'object'
      ? raw.installed
      : raw.web && typeof raw.web === 'object'
        ? raw.web
        : raw;
  const rawClientId =
    typeof candidate.client_id === 'string'
      ? candidate.client_id
      : typeof candidate.clientId === 'string'
        ? candidate.clientId
        : '';
  const clientId = rawClientId.trim();
  if (!clientId) return null;
  const rawSecret =
    typeof candidate.client_secret === 'string'
      ? candidate.client_secret
      : typeof candidate.clientSecret === 'string'
        ? candidate.clientSecret
        : '';
  const clientSecret = rawSecret.trim();
  const authUri = isSafeHttpsUrl(candidate.auth_uri)
    ? candidate.auth_uri.trim()
    : isSafeHttpsUrl(candidate.authUri)
      ? candidate.authUri.trim()
      : 'https://accounts.google.com/o/oauth2/v2/auth';
  const tokenUri = isSafeHttpsUrl(candidate.token_uri)
    ? candidate.token_uri.trim()
    : isSafeHttpsUrl(candidate.tokenUri)
      ? candidate.tokenUri.trim()
      : 'https://oauth2.googleapis.com/token';
  const rawProxy =
    candidate.token_proxy_url ??
    candidate.tokenProxyUrl ??
    candidate.proxy_url ??
    raw.token_proxy_url ??
    raw.tokenProxyUrl;
  const tokenProxyUrl = isSafeHttpsUrl(rawProxy) ? rawProxy.trim() : '';
  const rawRedirects = Array.isArray(candidate.redirect_uris)
    ? candidate.redirect_uris
    : Array.isArray(candidate.redirectUris)
      ? candidate.redirectUris
      : [];
  const redirectUris = rawRedirects
    .filter((uri) => isSafeHttpsUrl(uri))
    .map((uri) => uri.trim());
  return {
    clientId,
    clientSecret,
    authUri,
    tokenUri,
    tokenProxyUrl,
    redirectUris,
  };
}

function getManifestOAuthConfig() {
  if (!chrome.runtime || typeof chrome.runtime.getManifest !== 'function') {
    return null;
  }
  try {
    const manifest = chrome.runtime.getManifest();
    const oauth2 = manifest && manifest.oauth2;
    if (!oauth2 || typeof oauth2.client_id !== 'string' || !oauth2.client_id.trim()) {
      return null;
    }
    const scopes = Array.isArray(oauth2.scopes)
      ? oauth2.scopes.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim())
      : [];
    return {
      source: 'manifest',
      clientId: oauth2.client_id.trim(),
      clientSecret: '',
      authUri: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUri: 'https://oauth2.googleapis.com/token',
      tokenProxyUrl: '',
      redirectUris: [],
      scopes: scopes.length > 0 ? scopes : [...GOOGLE_DRIVE_SCOPES],
    };
  } catch {
    return null;
  }
}

async function loadBundledSecretFileConfig() {
  if (!chrome.runtime || typeof chrome.runtime.getURL !== 'function') {
    return null;
  }
  try {
    const url = chrome.runtime.getURL(SECRET_JSON_RELATIVE_PATH);
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const raw = await res.json();
    const parsed = parseOAuthClientConfigJson(raw);
    return parsed ? { ...parsed, source: 'file' } : null;
  } catch {
    return null;
  }
}

async function loadOAuthConfigResolution() {
  const customItems = await readSyncStorageKeys([GDRIVE_CUSTOM_CONFIG_STORAGE_KEY]);
  const customParsed = parseOAuthClientConfigJson(customItems[GDRIVE_CUSTOM_CONFIG_STORAGE_KEY]);
  const customConfig = customParsed ? { ...customParsed, source: 'custom' } : null;
  const fileConfig = customConfig ? null : await loadBundledSecretFileConfig();
  const webFlowConfig = customConfig || fileConfig;
  const manifestAuth = getManifestOAuthConfig();

  const preferManifest = Boolean(manifestAuth && !customConfig && !fileConfig);
  const config = preferManifest ? manifestAuth : webFlowConfig || manifestAuth;
  const source = config ? config.source : 'none';
  return {
    webFlowConfig,
    manifestAuth,
    config,
    source,
    proxyConfigured: Boolean(webFlowConfig && webFlowConfig.tokenProxyUrl),
  };
}

async function loadOAuthClientConfig() {
  const res = await loadOAuthConfigResolution();
  return res.config;
}

function resolveOAuthRedirectUri(config) {
  const runtimeRedirect =
    chrome.identity && typeof chrome.identity.getRedirectURL === 'function'
      ? chrome.identity.getRedirectURL()
      : chrome.runtime && chrome.runtime.id
        ? `https://${chrome.runtime.id}.chromiumapp.org/`
        : '';
  const normalizedRuntime = runtimeRedirect.replace(/\/+$/, '');
  if (config && Array.isArray(config.redirectUris) && normalizedRuntime) {
    const exactMatch = config.redirectUris.find(
      (uri) => uri.replace(/\/+$/, '') === normalizedRuntime,
    );
    if (exactMatch) return exactMatch;
  }
  if (runtimeRedirect) return runtimeRedirect;
  if (config && Array.isArray(config.redirectUris) && config.redirectUris[0]) {
    return config.redirectUris[0];
  }
  return '';
}

function pruneTombstoneList(items, now = Date.now()) {
  const map = new Map();
  const cutoff = now - TOMBSTONE_MAX_AGE_MS;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    if (typeof item.deletedAt !== 'number' || !Number.isFinite(item.deletedAt)) continue;
    if (item.deletedAt < cutoff) continue;
    const prev = map.get(item.id) || 0;
    if (item.deletedAt > prev) {
      map.set(item.id, item.deletedAt);
    }
  }
  return Array.from(map.entries())
    .map(([id, deletedAt]) => ({ id, deletedAt }))
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, MAX_TOMBSTONES);
}

function createSyncDeviceId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dev_${crypto.randomUUID()}`;
  }
  return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function mutateSyncMeta(mutator) {
  syncMetaQueue = syncMetaQueue
    .catch(() => undefined)
    .then(async () => {
      const items = await readSyncStorageKeys([
        SYNC_META_STORAGE_KEY,
        SETTINGS_STORAGE_KEY,
        QUICK_LINKS_STORAGE_KEY,
        NOTES_MASTER_KEY,
      ]);
      const now = Date.now();
      const rawMeta = items[SYNC_META_STORAGE_KEY];
      const baseMeta =
        rawMeta && typeof rawMeta === 'object' && typeof rawMeta.deviceId === 'string'
          ? {
              deviceId: rawMeta.deviceId,
              settingsUpdatedAt:
                typeof rawMeta.settingsUpdatedAt === 'number' ? rawMeta.settingsUpdatedAt : 0,
              linksUpdatedAt:
                typeof rawMeta.linksUpdatedAt === 'number' ? rawMeta.linksUpdatedAt : 0,
              masterUpdatedAt:
                typeof rawMeta.masterUpdatedAt === 'number' ? rawMeta.masterUpdatedAt : 0,
              lastSyncedDigest:
                typeof rawMeta.lastSyncedDigest === 'string' ? rawMeta.lastSyncedDigest : '',
            }
          : {
              deviceId: createSyncDeviceId(),
              settingsUpdatedAt: items[SETTINGS_STORAGE_KEY] ? now : 0,
              linksUpdatedAt: items[QUICK_LINKS_STORAGE_KEY] ? now : 0,
              masterUpdatedAt: items[NOTES_MASTER_KEY] ? now : 0,
              lastSyncedDigest: '',
            };
      const nextMeta = mutator(baseMeta, items, now) || baseMeta;
      await writeSyncStorageMap({ [SYNC_META_STORAGE_KEY]: nextMeta });
      return nextMeta;
    });
  return syncMetaQueue;
}

function computePayloadDigest(payload) {
  return JSON.stringify({
    settings: payload.settings,
    links: payload.links,
    notes: payload.notes,
    deletedNotes: payload.deletedNotes,
    masterConfig: payload.masterConfig,
  });
}

function parseRemoteDrivePayload(raw) {
  if (!raw || typeof raw !== 'object' || raw.schemaVersion !== 1) return null;
  const syncedAt =
    typeof raw.syncedAt === 'number' && Number.isFinite(raw.syncedAt) ? raw.syncedAt : Date.now();
  const rawSettings =
    raw.settings && typeof raw.settings === 'object'
      ? {
          updatedAt:
            typeof raw.settings.updatedAt === 'number' && Number.isFinite(raw.settings.updatedAt)
              ? raw.settings.updatedAt
              : 0,
          data: raw.settings.data && typeof raw.settings.data === 'object' ? raw.settings.data : null,
        }
      : { updatedAt: 0, data: null };
  const rawLinks =
    raw.links && typeof raw.links === 'object'
      ? {
          updatedAt:
            typeof raw.links.updatedAt === 'number' && Number.isFinite(raw.links.updatedAt)
              ? raw.links.updatedAt
              : 0,
          data: Array.isArray(raw.links.data) ? raw.links.data : null,
        }
      : { updatedAt: 0, data: null };
  const rawMaster =
    raw.masterConfig && typeof raw.masterConfig === 'object'
      ? {
          updatedAt:
            typeof raw.masterConfig.updatedAt === 'number' &&
            Number.isFinite(raw.masterConfig.updatedAt)
              ? raw.masterConfig.updatedAt
              : 0,
          data:
            raw.masterConfig.data && typeof raw.masterConfig.data === 'object'
              ? raw.masterConfig.data
              : null,
        }
      : { updatedAt: 0, data: null };
  const notes = Array.isArray(raw.notes)
    ? raw.notes.filter((note) => note && typeof note === 'object' && typeof note.id === 'string')
    : [];
  const deletedNotes = pruneTombstoneList(raw.deletedNotes, syncedAt);
  return {
    schemaVersion: 1,
    syncedAt,
    deviceId: typeof raw.deviceId === 'string' && raw.deviceId ? raw.deviceId : 'remote',
    settings: rawSettings,
    links: rawLinks,
    notes,
    deletedNotes,
    masterConfig: rawMaster,
  };
}

function mergeDrivePayloadsInWorker(local, remote, mode = 'merge', now = Date.now()) {
  if (!remote || mode === 'push') {
    return {
      ...local,
      schemaVersion: 1,
      syncedAt: now,
      deletedNotes: pruneTombstoneList(local.deletedNotes, now),
    };
  }
  if (mode === 'pull') {
    return {
      schemaVersion: 1,
      syncedAt: now,
      deviceId: local.deviceId,
      settings: remote.settings.data ? remote.settings : local.settings,
      links: remote.links.data ? remote.links : local.links,
      notes: remote.notes,
      deletedNotes: pruneTombstoneList(remote.deletedNotes, now),
      masterConfig: remote.masterConfig,
    };
  }

  let settings = local.settings;
  if (!local.settings.data && remote.settings.data) {
    settings = remote.settings;
  } else if (remote.settings.data && remote.settings.updatedAt > local.settings.updatedAt) {
    settings = remote.settings;
  }

  let links = local.links;
  if (!local.links.data && remote.links.data) {
    links = remote.links;
  } else if (remote.links.data && remote.links.updatedAt > local.links.updatedAt) {
    links = remote.links;
  }

  let masterConfig = local.masterConfig;
  if (remote.masterConfig.data && !local.masterConfig.data && local.masterConfig.updatedAt === 0) {
    masterConfig = remote.masterConfig;
  } else if (remote.masterConfig.updatedAt > local.masterConfig.updatedAt) {
    masterConfig = remote.masterConfig;
  }

  const deletedNotes = pruneTombstoneList(
    [...local.deletedNotes, ...remote.deletedNotes],
    now,
  );
  const deletedMap = new Map();
  for (const entry of deletedNotes) {
    deletedMap.set(entry.id, entry.deletedAt);
  }

  const noteById = new Map();
  for (const note of remote.notes) {
    noteById.set(note.id, note);
  }
  for (const note of local.notes) {
    const existing = noteById.get(note.id);
    const localUpdated =
      typeof note.updatedAt === 'number' ? note.updatedAt : note.createdAt || 0;
    const existingUpdated = existing
      ? typeof existing.updatedAt === 'number'
        ? existing.updatedAt
        : existing.createdAt || 0
      : -1;
    if (!existing || localUpdated >= existingUpdated) {
      noteById.set(note.id, note);
    }
  }

  const mergedNotes = [];
  for (const note of noteById.values()) {
    const updatedAt = typeof note.updatedAt === 'number' ? note.updatedAt : note.createdAt || 0;
    const deletedAt = deletedMap.get(note.id) || 0;
    if (deletedAt > updatedAt) continue;
    mergedNotes.push(note);
  }
  mergedNotes.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  return {
    schemaVersion: 1,
    syncedAt: now,
    deviceId: local.deviceId,
    settings,
    links,
    notes: mergedNotes,
    deletedNotes,
    masterConfig,
  };
}

function canUseChromeExtensionAuth() {
  return Boolean(chrome.identity && typeof chrome.identity.getAuthToken === 'function');
}

function getChromeExtensionAuthToken(interactive, scopes) {
  return new Promise((resolve, reject) => {
    if (!canUseChromeExtensionAuth()) {
      reject(new Error('chrome.identity.getAuthToken is unavailable'));
      return;
    }
    const opts = {
      interactive: Boolean(interactive),
      ...(Array.isArray(scopes) && scopes.length > 0 ? { scopes } : {}),
    };
    chrome.identity.getAuthToken(opts, (result) => {
      const err = chrome.runtime && chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message || 'Chrome identity sign-in failed'));
        return;
      }
      const token =
        typeof result === 'string'
          ? result
          : result && typeof result.token === 'string'
            ? result.token
            : '';
      if (!token) {
        reject(new Error('Chrome identity did not return an access token'));
        return;
      }
      resolve(token);
    });
  });
}

function removeCachedChromeAuthToken(token) {
  return new Promise((resolve) => {
    if (
      !token ||
      !chrome.identity ||
      typeof chrome.identity.removeCachedAuthToken !== 'function'
    ) {
      resolve();
      return;
    }
    chrome.identity.removeCachedAuthToken({ token }, () => {
      void (chrome.runtime && chrome.runtime.lastError);
      resolve();
    });
  });
}

function launchOAuthWebFlow(authUrl) {
  return new Promise((resolve, reject) => {
    if (!chrome.identity || typeof chrome.identity.launchWebAuthFlow !== 'function') {
      reject(new Error('chrome.identity.launchWebAuthFlow is unavailable'));
      return;
    }
    chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true }, (redirectedUrl) => {
      const err = chrome.runtime && chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message || 'Sign-in cancelled'));
        return;
      }
      if (!redirectedUrl) {
        reject(new Error('Sign-in did not return a redirect URL'));
        return;
      }
      resolve(redirectedUrl);
    });
  });
}

async function readStoredOAuthTokens() {
  const items = await readSyncStorageKeys([GDRIVE_TOKENS_STORAGE_KEY]);
  const raw = items[GDRIVE_TOKENS_STORAGE_KEY];
  return raw && typeof raw === 'object' ? raw : null;
}

async function writeStoredOAuthTokens(tokens) {
  await writeSyncStorageMap({ [GDRIVE_TOKENS_STORAGE_KEY]: tokens });
}

async function parseGoogleJsonError(res, fallbackMsg) {
  try {
    const data = await res.json();
    const errCode =
      typeof data.error === 'string'
        ? data.error
        : data.error && typeof data.error.message === 'string'
          ? data.error.message
          : '';
    const desc =
      typeof data.error_description === 'string' ? data.error_description : '';
    return {
      code: typeof data.error === 'string' ? data.error : '',
      message: desc || errCode || `${fallbackMsg} (${res.status})`,
    };
  } catch {
    return { code: '', message: `${fallbackMsg} (${res.status})` };
  }
}

async function refreshAccessToken(config, refreshToken) {
  const endpoint = config.tokenProxyUrl || config.tokenUri;
  const body = new URLSearchParams({
    client_id: config.clientId,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  if (!config.tokenProxyUrl && config.clientSecret) {
    body.set('client_secret', config.clientSecret);
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) {
    const errInfo = await parseGoogleJsonError(res, 'Failed to refresh Google token');
    const error = new Error(errInfo.message);
    error.code = errInfo.code || (res.status === 400 || res.status === 401 ? 'invalid_grant' : '');
    throw error;
  }
  const data = await res.json();
  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 3600;
  const nextTokens = {
    authMode: 'web_auth_flow',
    accessToken: String(data.access_token || ''),
    refreshToken:
      typeof data.refresh_token === 'string' && data.refresh_token
        ? data.refresh_token
        : refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
    tokenType: String(data.token_type || 'Bearer'),
    scope: String(data.scope || ''),
  };
  await writeStoredOAuthTokens(nextTokens);
  return nextTokens.accessToken;
}

async function getValidAccessToken(config, forceRefresh = false) {
  const tokens = await readStoredOAuthTokens();
  if (!tokens || (!tokens.accessToken && !tokens.refreshToken)) {
    const err = new Error('Google account not signed in');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }
  if (tokens.authMode === 'chrome_identity') {
    if (!canUseChromeExtensionAuth()) {
      const err = new Error('Chrome identity API is unavailable');
      err.code = 'AUTH_REQUIRED';
      throw err;
    }
    if (forceRefresh && tokens.accessToken) {
      await removeCachedChromeAuthToken(tokens.accessToken);
    }
    if (
      !forceRefresh &&
      tokens.accessToken &&
      typeof tokens.expiresAt === 'number' &&
      tokens.expiresAt - Date.now() > 60_000
    ) {
      return tokens.accessToken;
    }
    try {
      const freshToken = await getChromeExtensionAuthToken(false, config && config.scopes);
      await writeStoredOAuthTokens({
        authMode: 'chrome_identity',
        accessToken: freshToken,
        refreshToken: '',
        expiresAt: Date.now() + 45 * 60_000,
        tokenType: 'Bearer',
        scope: Array.isArray(config && config.scopes) ? config.scopes.join(' ') : '',
      });
      return freshToken;
    } catch (cause) {
      const err = new Error(
        cause instanceof Error ? cause.message : 'Google session expired',
      );
      err.code = 'AUTH_REQUIRED';
      throw err;
    }
  }
  if (
    !forceRefresh &&
    tokens.accessToken &&
    typeof tokens.expiresAt === 'number' &&
    tokens.expiresAt - Date.now() > 60_000
  ) {
    return tokens.accessToken;
  }
  if (!tokens.refreshToken) {
    const err = new Error('Google session expired');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }
  return refreshAccessToken(config, tokens.refreshToken);
}

async function driveAuthorizedFetch(url, options, config) {
  let token = await getValidAccessToken(config, false);
  const runRequest = (accessToken) =>
    fetch(url, {
      ...options,
      headers: {
        ...(options && options.headers ? options.headers : {}),
        Authorization: `Bearer ${accessToken}`,
      },
    });
  let res = await runRequest(token);
  if (res.status === 401) {
    token = await getValidAccessToken(config, true);
    res = await runRequest(token);
  }
  return res;
}

async function fetchGoogleAccountProfile(config) {
  const res = await driveAuthorizedFetch(
    'https://www.googleapis.com/oauth2/v2/userinfo',
    { method: 'GET' },
    config,
  );
  if (!res.ok) {
    const errInfo = await parseGoogleJsonError(res, 'Failed to read Google profile');
    throw new Error(errInfo.message);
  }
  const info = await res.json();
  const profile = {
    email: typeof info.email === 'string' ? info.email : '',
    name: typeof info.name === 'string' ? info.name : '',
    picture: typeof info.picture === 'string' ? info.picture : '',
    avatarDataUrl: '',
  };
  if (profile.picture && profile.picture.startsWith('https://')) {
    try {
      const picRes = await fetch(profile.picture, { cache: 'force-cache' });
      const contentType = picRes.headers.get('content-type') || '';
      if (picRes.ok && contentType.startsWith('image/')) {
        const buf = await picRes.arrayBuffer();
        if (buf.byteLength > 0 && buf.byteLength <= MAX_AVATAR_BYTES) {
          const mime = contentType.split(';')[0].trim();
          profile.avatarDataUrl = `data:${mime};base64,${bytesToBase64(new Uint8Array(buf))}`;
        }
      }
    } catch {
      // Fallback to remote picture URL or initials on CSP-restricted pages
    }
  }
  return profile;
}

async function findRemoteDriveFiles(config) {
  const query = encodeURIComponent(`name='${GOOGLE_DRIVE_SYNC_FILENAME}' and trashed=false`);
  const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${query}&fields=files(id,name,modifiedTime,size)&pageSize=10&orderBy=modifiedTime%20desc`;
  const res = await driveAuthorizedFetch(url, { method: 'GET' }, config);
  if (!res.ok) {
    const errInfo = await parseGoogleJsonError(res, 'Failed to query Google Drive appDataFolder');
    throw new Error(errInfo.message);
  }
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

async function downloadRemoteDrivePayload(fileId, config) {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveAuthorizedFetch(url, { method: 'GET' }, config);
  if (res.status === 404) return { missing: true, payload: null };
  if (!res.ok) {
    const errInfo = await parseGoogleJsonError(res, 'Failed to download Google Drive backup');
    throw new Error(errInfo.message);
  }
  try {
    const raw = await res.json();
    return { missing: false, payload: parseRemoteDrivePayload(raw) };
  } catch {
    return { missing: false, payload: null };
  }
}

async function uploadRemoteDrivePayload(fileId, payload, config) {
  const boundary = `czwelcomeSyncBoundary${randomBase64Url(12)}`;
  const metadata = fileId
    ? { name: GOOGLE_DRIVE_SYNC_FILENAME, mimeType: 'application/json' }
    : {
        name: GOOGLE_DRIVE_SYNC_FILENAME,
        parents: ['appDataFolder'],
        mimeType: 'application/json',
      };
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(payload)}\r\n` +
    `--${boundary}--`;
  const targetUrl = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,modifiedTime`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';
  const res = await driveAuthorizedFetch(
    targetUrl,
    {
      method: fileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    config,
  );
  if (res.status === 404 && fileId) {
    return uploadRemoteDrivePayload(null, payload, config);
  }
  if (!res.ok) {
    const errInfo = await parseGoogleJsonError(res, 'Failed to upload sync backup to Google Drive');
    throw new Error(errInfo.message);
  }
  const uploaded = await res.json();
  return uploaded && typeof uploaded.id === 'string' ? uploaded.id : fileId;
}

async function executeDriveSync(mode = 'merge') {
  const resolution = await loadOAuthConfigResolution();
  const redirectUri = resolveOAuthRedirectUri(resolution.config);
  if (!resolution.config) {
    const state = await updateDriveUiState({
      configAvailable: false,
      configSource: 'none',
      proxyConfigured: false,
      redirectUri,
      status: 'error',
      lastError: 'OAuth configuration not found.',
    });
    return { ok: false, error: state.lastError, state };
  }

  const tokens = await readStoredOAuthTokens();
  const syncConfig =
    tokens && tokens.authMode === 'chrome_identity' && resolution.manifestAuth
      ? resolution.manifestAuth
      : resolution.webFlowConfig || resolution.config;
  const activeSource = syncConfig.source || resolution.source;
  const proxyConfigured = Boolean(syncConfig.tokenProxyUrl);

  const currentState = await readDriveUiState();
  if (!currentState.connected) {
    if (!tokens || (!tokens.accessToken && !tokens.refreshToken)) {
      return { ok: false, error: 'Google Drive is not connected.', state: currentState };
    }
  }

  await updateDriveUiState({
    configAvailable: true,
    configSource: activeSource,
    proxyConfigured,
    redirectUri,
    status: 'syncing',
    lastError: '',
  });

  try {
    let account = currentState.account;
    if (!account || !account.email) {
      account = await fetchGoogleAccountProfile(syncConfig);
    }

    const syncMeta = await mutateSyncMeta((meta) => meta);
    const items = await readSyncStorageKeys([
      SETTINGS_STORAGE_KEY,
      QUICK_LINKS_STORAGE_KEY,
      STICKY_NOTES_STORAGE_KEY,
      NOTES_MASTER_KEY,
      NOTES_TOMBSTONES_STORAGE_KEY,
    ]);
    const now = Date.now();
    const localNotesState =
      items[STICKY_NOTES_STORAGE_KEY] &&
      typeof items[STICKY_NOTES_STORAGE_KEY] === 'object' &&
      Array.isArray(items[STICKY_NOTES_STORAGE_KEY].notes)
        ? items[STICKY_NOTES_STORAGE_KEY]
        : { version: 2, notes: [] };
    const localTombstones = pruneTombstoneList(items[NOTES_TOMBSTONES_STORAGE_KEY], now);

    const localPayload = {
      schemaVersion: 1,
      syncedAt: now,
      deviceId: syncMeta.deviceId,
      settings: {
        updatedAt: syncMeta.settingsUpdatedAt,
        data: items[SETTINGS_STORAGE_KEY] || null,
      },
      links: {
        updatedAt: syncMeta.linksUpdatedAt,
        data: Array.isArray(items[QUICK_LINKS_STORAGE_KEY]) ? items[QUICK_LINKS_STORAGE_KEY] : null,
      },
      notes: localNotesState.notes,
      deletedNotes: localTombstones,
      masterConfig: {
        updatedAt: syncMeta.masterUpdatedAt,
        data: items[NOTES_MASTER_KEY] || null,
      },
    };

    const files = await findRemoteDriveFiles(syncConfig);
    let remoteFileId =
      files[0] && typeof files[0].id === 'string' ? files[0].id : currentState.remoteFileId || null;
    if (files.length === 0) remoteFileId = null;

    let remotePayload = null;
    if (remoteFileId) {
      const downloaded = await downloadRemoteDrivePayload(remoteFileId, syncConfig);
      if (downloaded.missing) {
        remoteFileId = null;
      } else {
        remotePayload = downloaded.payload;
      }
    }

    const merged = mergeDrivePayloadsInWorker(localPayload, remotePayload, mode, now);
    const localDigest = computePayloadDigest(localPayload);
    const mergedDigest = computePayloadDigest(merged);
    const remoteDigest = remotePayload ? computePayloadDigest(remotePayload) : '';

    if (localDigest !== mergedDigest) {
      isApplyingRemoteSync = true;
      try {
        const updates = {
          [NOTES_TOMBSTONES_STORAGE_KEY]: merged.deletedNotes,
          [STICKY_NOTES_STORAGE_KEY]: { version: 2, notes: merged.notes },
        };
        if (merged.settings.data) {
          updates[SETTINGS_STORAGE_KEY] = merged.settings.data;
        }
        if (Array.isArray(merged.links.data)) {
          updates[QUICK_LINKS_STORAGE_KEY] = merged.links.data;
        }
        if (merged.masterConfig.data) {
          updates[NOTES_MASTER_KEY] = merged.masterConfig.data;
        }
        for (const [k, v] of Object.entries(updates)) {
          const serialized = JSON.stringify(v);
          remoteWrittenJsonByKey.set(k, serialized);
          setTimeout(() => {
            if (remoteWrittenJsonByKey.get(k) === serialized) {
              remoteWrittenJsonByKey.delete(k);
            }
          }, 10000);
        }
        if (!merged.masterConfig.data && items[NOTES_MASTER_KEY]) {
          remoteWrittenJsonByKey.set(NOTES_MASTER_KEY, 'undefined');
          setTimeout(() => {
            if (remoteWrittenJsonByKey.get(NOTES_MASTER_KEY) === 'undefined') {
              remoteWrittenJsonByKey.delete(NOTES_MASTER_KEY);
            }
          }, 10000);
          await removeSyncStorageKeys([NOTES_MASTER_KEY]);
        }
        await writeSyncStorageMap(updates);
        await mutateSyncMeta((meta) => ({
          ...meta,
          settingsUpdatedAt: merged.settings.updatedAt,
          linksUpdatedAt: merged.links.updatedAt,
          masterUpdatedAt: merged.masterConfig.updatedAt,
          lastSyncedDigest: mergedDigest,
        }));
      } finally {
        isApplyingRemoteSync = false;
      }
      void buildContextMenus(false);
    }

    if (!remoteFileId || !remotePayload || remoteDigest !== mergedDigest || mode === 'push') {
      remoteFileId = await uploadRemoteDrivePayload(remoteFileId, merged, syncConfig);
      await mutateSyncMeta((meta) => ({
        ...meta,
        lastSyncedDigest: mergedDigest,
      }));
    }

    const syncedState = await updateDriveUiState((prev) => ({
      ...prev,
      connected: true,
      account,
      status: 'synced',
      lastSyncAt: now,
      lastError: '',
      remoteFileId,
      notesCount: merged.notes.length,
      configAvailable: true,
      configSource: activeSource,
      proxyConfigured,
      redirectUri,
    }));
    return { ok: true, state: syncedState };
  } catch (err) {
    const code = err && typeof err.code === 'string' ? err.code : '';
    const message = err instanceof Error ? err.message : 'Google Drive sync failed';
    if (code === 'invalid_grant' || code === 'AUTH_REQUIRED') {
      if (tokens && tokens.authMode === 'chrome_identity' && tokens.accessToken) {
        await removeCachedChromeAuthToken(tokens.accessToken);
      }
      await removeSyncStorageKeys([GDRIVE_TOKENS_STORAGE_KEY]);
      const expiredState = await updateDriveUiState((prev) => ({
        ...prev,
        connected: false,
        account: null,
        status: 'error',
        lastError: message,
        configAvailable: true,
        configSource: activeSource,
        proxyConfigured,
        redirectUri,
      }));
      return { ok: false, error: message, state: expiredState };
    }
    const errState = await updateDriveUiState((prev) => ({
      ...prev,
      status: 'error',
      lastError: message,
      configAvailable: true,
      configSource: activeSource,
      proxyConfigured,
      redirectUri,
    }));
    return { ok: false, error: message, state: errState };
  }
}

function runSerializedDriveSync(mode = 'merge') {
  if (autoSyncDebounceTimer !== null) {
    clearTimeout(autoSyncDebounceTimer);
    autoSyncDebounceTimer = null;
  }
  const nextRun = (syncInFlightPromise || Promise.resolve())
    .catch(() => undefined)
    .then(() => executeDriveSync(mode));
  syncInFlightPromise = nextRun.finally(() => {
    if (syncInFlightPromise === nextRun) {
      syncInFlightPromise = null;
    }
  });
  return nextRun;
}

async function scheduleAutoSync() {
  const uiState = await readDriveUiState();
  if (!uiState.connected || !uiState.autoSync) return;
  if (autoSyncDebounceTimer !== null) {
    clearTimeout(autoSyncDebounceTimer);
  }
  autoSyncDebounceTimer = setTimeout(() => {
    autoSyncDebounceTimer = null;
    void runSerializedDriveSync('merge');
  }, 2500);
}

async function handleDriveCheckConfig() {
  const resolution = await loadOAuthConfigResolution();
  const redirectUri = resolveOAuthRedirectUri(resolution.config);
  const state = await updateDriveUiState((prev) => ({
    ...prev,
    configAvailable: Boolean(resolution.config),
    configSource: resolution.source,
    proxyConfigured: resolution.proxyConfigured,
    redirectUri,
  }));
  return { ok: Boolean(resolution.config), state };
}

async function handleDriveSetCustomConfig(rawInput, overrideProxyUrl) {
  let rawObj = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return { ok: false, error: 'OAuth config JSON is empty.' };
    }
    try {
      rawObj = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax.' };
    }
  }
  const parsed = parseOAuthClientConfigJson(rawObj);
  if (!parsed) {
    return { ok: false, error: 'Invalid OAuth config: client_id is required.' };
  }

  let finalProxy = parsed.tokenProxyUrl;
  if (typeof overrideProxyUrl === 'string') {
    const trimmedProxy = overrideProxyUrl.trim();
    if (trimmedProxy) {
      if (!isSafeHttpsUrl(trimmedProxy)) {
        return { ok: false, error: 'Token proxy URL must start with https://.' };
      }
      finalProxy = trimmedProxy;
    } else {
      finalProxy = '';
    }
  }

  const storedConfig = {
    client_id: parsed.clientId,
    ...(finalProxy
      ? { token_proxy_url: finalProxy }
      : parsed.clientSecret
        ? { client_secret: parsed.clientSecret }
        : {}),
    auth_uri: parsed.authUri,
    token_uri: parsed.tokenUri,
    redirect_uris: parsed.redirectUris,
  };
  await writeSyncStorageMap({ [GDRIVE_CUSTOM_CONFIG_STORAGE_KEY]: storedConfig });
  await updateDriveUiState({ lastError: '' });
  return handleDriveCheckConfig();
}

async function handleDriveClearCustomConfig() {
  await removeSyncStorageKeys([GDRIVE_CUSTOM_CONFIG_STORAGE_KEY]);
  return handleDriveCheckConfig();
}

async function connectWithWebAuthFlow(webConfig, redirectUri) {
  const { verifier, challenge } = await createPkcePair();
  const oauthState = randomBase64Url(24);
  const authParams = new URLSearchParams({
    client_id: webConfig.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_DRIVE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: oauthState,
  });
  const authUrl = `${webConfig.authUri}?${authParams.toString()}`;
  const callbackUrlStr = await launchOAuthWebFlow(authUrl);
  const callbackUrl = new URL(callbackUrlStr);
  const returnedError = callbackUrl.searchParams.get('error');
  if (returnedError) {
    throw new Error(`Google sign-in denied: ${returnedError}`);
  }
  const returnedState = callbackUrl.searchParams.get('state');
  if (returnedState !== oauthState) {
    throw new Error('OAuth state mismatch.');
  }
  const code = callbackUrl.searchParams.get('code');
  if (!code) {
    throw new Error('Authorization code missing.');
  }

  const tokenEndpoint = webConfig.tokenProxyUrl || webConfig.tokenUri;
  const tokenBody = new URLSearchParams({
    code,
    client_id: webConfig.clientId,
    redirect_uri: redirectUri,
    code_verifier: verifier,
    grant_type: 'authorization_code',
  });
  if (!webConfig.tokenProxyUrl && webConfig.clientSecret) {
    tokenBody.set('client_secret', webConfig.clientSecret);
  }

  const tokenRes = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
  });
  if (!tokenRes.ok) {
    const errInfo = await parseGoogleJsonError(tokenRes, 'Failed to exchange OAuth code');
    throw new Error(errInfo.message);
  }
  const tokenJson = await tokenRes.json();
  const expiresIn = typeof tokenJson.expires_in === 'number' ? tokenJson.expires_in : 3600;
  await writeStoredOAuthTokens({
    authMode: 'web_auth_flow',
    accessToken: String(tokenJson.access_token || ''),
    refreshToken: String(tokenJson.refresh_token || ''),
    expiresAt: Date.now() + expiresIn * 1000,
    tokenType: String(tokenJson.token_type || 'Bearer'),
    scope: String(tokenJson.scope || ''),
  });

  const account = await fetchGoogleAccountProfile(webConfig);
  await updateDriveUiState((prev) => ({
    ...prev,
    connected: true,
    account,
    status: 'syncing',
    lastError: '',
    configAvailable: true,
    configSource: webConfig.source,
    proxyConfigured: Boolean(webConfig.tokenProxyUrl),
    redirectUri,
  }));
}

async function handleDriveConnect() {
  const resolution = await loadOAuthConfigResolution();
  const redirectUri = resolveOAuthRedirectUri(resolution.config);
  if (!resolution.config || (!resolution.manifestAuth && !redirectUri)) {
    const state = await updateDriveUiState({
      connected: false,
      configAvailable: Boolean(resolution.config),
      configSource: resolution.source,
      proxyConfigured: resolution.proxyConfigured,
      redirectUri,
      status: 'error',
      lastError: 'OAuth configuration not found. Add secret/secret.json or configure OAuth in Settings.',
    });
    return { ok: false, error: state.lastError, state };
  }

  await updateDriveUiState({
    configAvailable: true,
    configSource: resolution.source,
    proxyConfigured: resolution.proxyConfigured,
    redirectUri,
    status: 'syncing',
    lastError: '',
  });

  try {
    const tryManifestFirst = Boolean(
      resolution.manifestAuth &&
        (!resolution.webFlowConfig || resolution.webFlowConfig.source !== 'custom') &&
        canUseChromeExtensionAuth(),
    );

    if (tryManifestFirst) {
      try {
        const chromeToken = await getChromeExtensionAuthToken(true, resolution.manifestAuth.scopes);
        await writeStoredOAuthTokens({
          authMode: 'chrome_identity',
          accessToken: chromeToken,
          refreshToken: '',
          expiresAt: Date.now() + 45 * 60_000,
          tokenType: 'Bearer',
          scope: resolution.manifestAuth.scopes.join(' '),
        });
        const account = await fetchGoogleAccountProfile(resolution.manifestAuth);
        await updateDriveUiState((prev) => ({
          ...prev,
          connected: true,
          account,
          status: 'syncing',
          lastError: '',
          configAvailable: true,
          configSource: 'manifest',
          proxyConfigured: false,
          redirectUri,
        }));
        return runSerializedDriveSync('merge');
      } catch (chromeErr) {
        if (!resolution.webFlowConfig || !redirectUri) {
          throw chromeErr;
        }
      }
    }

    if (!resolution.webFlowConfig || !redirectUri) {
      throw new Error('Browser does not support Chrome identity auth and no web OAuth fallback is configured.');
    }

    await connectWithWebAuthFlow(resolution.webFlowConfig, redirectUri);
    return runSerializedDriveSync('merge');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google Drive connection failed';
    const nextState = await updateDriveUiState((prev) => ({
      ...prev,
      connected: prev.connected,
      status: prev.connected ? 'error' : 'idle',
      lastError: prev.connected ? message : '',
      configAvailable: true,
      configSource: resolution.source,
      proxyConfigured: resolution.proxyConfigured,
      redirectUri,
    }));
    return { ok: false, error: message, state: nextState };
  }
}

async function handleDriveDisconnect() {
  if (autoSyncDebounceTimer !== null) {
    clearTimeout(autoSyncDebounceTimer);
    autoSyncDebounceTimer = null;
  }
  const tokens = await readStoredOAuthTokens();
  if (tokens && tokens.authMode === 'chrome_identity' && tokens.accessToken) {
    await removeCachedChromeAuthToken(tokens.accessToken);
  }
  const revokeToken =
    (tokens && (tokens.refreshToken || tokens.accessToken)) || '';
  if (revokeToken) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(revokeToken)}`,
        { method: 'POST' },
      );
    } catch {
      // Ignore network failure while revoking token locally
    }
  }
  await removeSyncStorageKeys([GDRIVE_TOKENS_STORAGE_KEY]);
  const resolution = await loadOAuthConfigResolution();
  const nextState = await updateDriveUiState((prev) => ({
    version: 1,
    connected: false,
    account: null,
    autoSync: prev.autoSync,
    status: 'idle',
    lastSyncAt: null,
    lastError: '',
    remoteFileId: null,
    notesCount: 0,
    configAvailable: Boolean(resolution.config),
    configSource: resolution.source,
    proxyConfigured: resolution.proxyConfigured,
    redirectUri: resolveOAuthRedirectUri(resolution.config),
  }));
  return { ok: true, state: nextState };
}

async function handleDriveSetAutoSync(autoSync) {
  const nextState = await updateDriveUiState({ autoSync: Boolean(autoSync) });
  return { ok: true, state: nextState };
}

async function handleDriveDeleteRemote() {
  const resolution = await loadOAuthConfigResolution();
  if (!resolution.config) {
    const state = await updateDriveUiState({
      configAvailable: false,
      configSource: 'none',
      proxyConfigured: false,
    });
    return { ok: false, error: 'OAuth configuration not found.', state };
  }
  const tokens = await readStoredOAuthTokens();
  const activeConfig =
    tokens && tokens.authMode === 'chrome_identity' && resolution.manifestAuth
      ? resolution.manifestAuth
      : resolution.webFlowConfig || resolution.config;
  await updateDriveUiState({ status: 'syncing', lastError: '' });
  try {
    const files = await findRemoteDriveFiles(activeConfig);
    for (const file of files) {
      if (!file || typeof file.id !== 'string') continue;
      const res = await driveAuthorizedFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`,
        { method: 'DELETE' },
        activeConfig,
      );
      if (!res.ok && res.status !== 404) {
        const errInfo = await parseGoogleJsonError(res, 'Failed to delete Google Drive backup');
        throw new Error(errInfo.message);
      }
    }
    const nextState = await updateDriveUiState((prev) => ({
      ...prev,
      status: 'idle',
      lastSyncAt: null,
      lastError: '',
      remoteFileId: null,
      notesCount: 0,
    }));
    return { ok: true, state: nextState };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete Google Drive backup';
    const errState = await updateDriveUiState({ status: 'error', lastError: message });
    return { ok: false, error: message, state: errState };
  }
}

if (chrome.runtime && chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    void readDriveUiState().then((uiState) => {
      if (uiState.connected && uiState.autoSync) {
        void runSerializedDriveSync('merge');
      }
    });
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes[STICKY_NOTES_STORAGE_KEY]) {
    void buildContextMenus(false);
  }
  if (isApplyingRemoteSync) return;

  const wasRemoteWrite = (key, change) => {
    if (!change) return false;
    const expected = remoteWrittenJsonByKey.get(key);
    if (!expected) return false;
    const actual = change.newValue === undefined ? 'undefined' : JSON.stringify(change.newValue);
    if (actual === expected) {
      remoteWrittenJsonByKey.delete(key);
      return true;
    }
    return false;
  };

  let shouldScheduleSync = false;
  if (changes[STICKY_NOTES_STORAGE_KEY] && !wasRemoteWrite(STICKY_NOTES_STORAGE_KEY, changes[STICKY_NOTES_STORAGE_KEY])) {
    shouldScheduleSync = true;
    const oldNotes =
      changes[STICKY_NOTES_STORAGE_KEY].oldValue &&
      Array.isArray(changes[STICKY_NOTES_STORAGE_KEY].oldValue.notes)
        ? changes[STICKY_NOTES_STORAGE_KEY].oldValue.notes
        : [];
    const newNotes =
      changes[STICKY_NOTES_STORAGE_KEY].newValue &&
      Array.isArray(changes[STICKY_NOTES_STORAGE_KEY].newValue.notes)
        ? changes[STICKY_NOTES_STORAGE_KEY].newValue.notes
        : [];
    const newIds = new Set(newNotes.map((n) => n && n.id).filter(Boolean));
    const removedIds = oldNotes
      .map((n) => n && n.id)
      .filter((id) => typeof id === 'string' && id && !newIds.has(id));
    if (removedIds.length > 0) {
      const now = Date.now();
      void readSyncStorageKeys([NOTES_TOMBSTONES_STORAGE_KEY]).then((items) => {
        const nextTombstones = pruneTombstoneList(
          [
            ...(Array.isArray(items[NOTES_TOMBSTONES_STORAGE_KEY])
              ? items[NOTES_TOMBSTONES_STORAGE_KEY]
              : []),
            ...removedIds.map((id) => ({ id, deletedAt: now })),
          ],
          now,
        );
        return writeSyncStorageMap({ [NOTES_TOMBSTONES_STORAGE_KEY]: nextTombstones });
      });
    }
  }
  if (changes[SETTINGS_STORAGE_KEY] && !wasRemoteWrite(SETTINGS_STORAGE_KEY, changes[SETTINGS_STORAGE_KEY])) {
    shouldScheduleSync = true;
    void mutateSyncMeta((meta, _items, now) => ({ ...meta, settingsUpdatedAt: now }));
  }
  if (changes[QUICK_LINKS_STORAGE_KEY] && !wasRemoteWrite(QUICK_LINKS_STORAGE_KEY, changes[QUICK_LINKS_STORAGE_KEY])) {
    shouldScheduleSync = true;
    void mutateSyncMeta((meta, _items, now) => ({ ...meta, linksUpdatedAt: now }));
  }
  if (changes[NOTES_MASTER_KEY] && !wasRemoteWrite(NOTES_MASTER_KEY, changes[NOTES_MASTER_KEY])) {
    shouldScheduleSync = true;
    void mutateSyncMeta((meta, _items, now) => ({ ...meta, masterUpdatedAt: now }));
  }
  if (
    changes[NOTES_TOMBSTONES_STORAGE_KEY] &&
    !wasRemoteWrite(NOTES_TOMBSTONES_STORAGE_KEY, changes[NOTES_TOMBSTONES_STORAGE_KEY])
  ) {
    shouldScheduleSync = true;
  }

  if (shouldScheduleSync) {
    void scheduleAutoSync();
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

  if (message.type === 'CZW_GDRIVE_CHECK_CONFIG') {
    handleDriveCheckConfig()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Check failed' }),
      );
    return true;
  }

  if (message.type === 'CZW_GDRIVE_SET_CUSTOM_CONFIG') {
    handleDriveSetCustomConfig(message.config, message.tokenProxyUrl)
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Config save failed' }),
      );
    return true;
  }

  if (message.type === 'CZW_GDRIVE_CLEAR_CUSTOM_CONFIG') {
    handleDriveClearCustomConfig()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Config clear failed' }),
      );
    return true;
  }

  if (message.type === 'CZW_GDRIVE_CONNECT') {
    handleDriveConnect()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Connect failed' }),
      );
    return true;
  }

  if (message.type === 'CZW_GDRIVE_DISCONNECT') {
    handleDriveDisconnect()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Disconnect failed' }),
      );
    return true;
  }

  if (message.type === 'CZW_GDRIVE_SYNC_NOW') {
    const mode =
      message.mode === 'push' || message.mode === 'pull' ? message.mode : 'merge';
    runSerializedDriveSync(mode)
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Sync failed' }),
      );
    return true;
  }

  if (message.type === 'CZW_GDRIVE_SET_AUTO_SYNC') {
    handleDriveSetAutoSync(Boolean(message.autoSync))
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Update failed' }),
      );
    return true;
  }

  if (message.type === 'CZW_GDRIVE_DELETE_REMOTE') {
    handleDriveDeleteRemote()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Delete failed' }),
      );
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
