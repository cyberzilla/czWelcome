import { t } from '../../core/i18n';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  isValidSettings,
  migrateSettings,
} from '../../core/storage';
import type { AppSettings, Locale, StorageAdapter } from '../../core/types';
import {
  DEFAULT_QUICK_LINKS,
  isValidQuickLinks,
} from '../quickLinks';
import type { QuickLink } from '../quickLinks';
import { isValidMasterConfig } from '../widgets/notesCrypto';
import type { MasterPasswordConfig } from '../widgets/notesCrypto';
import {
  isValidStickyNote,
  normalizeNoteContent,
} from '../widgets/notesStore';
import type { StickyNote } from '../widgets/notesStore';

export const GDRIVE_STATE_STORAGE_KEY = 'czw_gdrive_state_v1';
export const GDRIVE_CUSTOM_CONFIG_STORAGE_KEY = 'czw_gdrive_custom_config_v1';
export const NOTES_TOMBSTONES_STORAGE_KEY = 'czw_notes_tombstones_v1';
export const SYNC_META_STORAGE_KEY = 'czw_sync_meta_v1';
export const GOOGLE_DRIVE_SYNC_FILENAME = 'czwelcome-sync-v1.json';
export const SECRET_JSON_RELATIVE_PATH = 'secret/secret.json';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const;

const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_TOMBSTONES = 500;

export type DriveSyncMode = 'merge' | 'push' | 'pull';
export type GoogleDriveSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';
export type DriveConfigSource = 'file' | 'custom' | 'manifest' | 'none';

export interface GoogleOAuthClientConfig {
  clientId: string;
  clientSecret: string;
  authUri: string;
  tokenUri: string;
  tokenProxyUrl?: string;
  redirectUris: string[];
  projectId?: string;
}

export interface GoogleAccountProfile {
  email: string;
  name?: string;
  picture?: string;
  avatarDataUrl?: string;
}

export interface GoogleDriveUiState {
  version: 1;
  connected: boolean;
  account: GoogleAccountProfile | null;
  autoSync: boolean;
  status: GoogleDriveSyncStatus;
  lastSyncAt: number | null;
  lastError: string;
  remoteFileId?: string | null;
  notesCount?: number;
  configAvailable?: boolean;
  configSource?: DriveConfigSource;
  proxyConfigured?: boolean;
  redirectUri?: string;
}

export interface DeletedNoteTombstone {
  id: string;
  deletedAt: number;
}

export interface GoogleDriveSyncMeta {
  deviceId: string;
  settingsUpdatedAt: number;
  linksUpdatedAt: number;
  masterUpdatedAt: number;
}

export interface GoogleDriveSyncPayload {
  schemaVersion: 1;
  syncedAt: number;
  deviceId: string;
  settings: {
    updatedAt: number;
    data: AppSettings;
  };
  links: {
    updatedAt: number;
    data: QuickLink[];
  };
  notes: StickyNote[];
  deletedNotes: DeletedNoteTombstone[];
  masterConfig: {
    updatedAt: number;
    data: MasterPasswordConfig | null;
  };
}

export interface DriveActionResult {
  ok: boolean;
  state?: GoogleDriveUiState;
  error?: string;
  configAvailable?: boolean;
  redirectUri?: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    return new URL(raw.trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeAvatarSrc(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) {
    return !trimmed.toLowerCase().startsWith('data:image/svg+xml');
  }
  return isSafeHttpsUrl(trimmed);
}

export function parseGoogleOAuthClientConfig(raw: unknown): GoogleOAuthClientConfig | null {
  if (!isObject(raw)) return null;
  const section = isObject(raw.web) ? raw.web : isObject(raw.installed) ? raw.installed : raw;
  const rawClientId =
    typeof section.client_id === 'string'
      ? section.client_id
      : typeof section.clientId === 'string'
        ? section.clientId
        : '';
  const clientId = rawClientId.trim();
  if (!clientId) return null;

  const rawSecret =
    typeof section.client_secret === 'string'
      ? section.client_secret
      : typeof section.clientSecret === 'string'
        ? section.clientSecret
        : '';
  const clientSecret = rawSecret.trim();
  const authUri = isSafeHttpsUrl(section.auth_uri)
    ? section.auth_uri.trim()
    : isSafeHttpsUrl(section.authUri)
      ? section.authUri.trim()
      : 'https://accounts.google.com/o/oauth2/v2/auth';
  const tokenUri = isSafeHttpsUrl(section.token_uri)
    ? section.token_uri.trim()
    : isSafeHttpsUrl(section.tokenUri)
      ? section.tokenUri.trim()
      : 'https://oauth2.googleapis.com/token';
  const rawProxy =
    section.token_proxy_url ?? section.tokenProxyUrl ?? section.proxy_url ?? raw.token_proxy_url ?? raw.tokenProxyUrl;
  const tokenProxyUrl = isSafeHttpsUrl(rawProxy) ? rawProxy.trim() : undefined;
  const rawRedirects = Array.isArray(section.redirect_uris)
    ? section.redirect_uris
    : Array.isArray(section.redirectUris)
      ? section.redirectUris
      : [];
  const redirectUris = rawRedirects
    .filter((u): u is string => isSafeHttpsUrl(u))
    .map((u) => u.trim());
  const rawProjectId =
    typeof section.project_id === 'string'
      ? section.project_id
      : typeof section.projectId === 'string'
        ? section.projectId
        : '';
  const projectId = rawProjectId.trim() ? rawProjectId.trim() : undefined;

  return {
    clientId,
    clientSecret,
    authUri,
    tokenUri,
    ...(tokenProxyUrl ? { tokenProxyUrl } : {}),
    redirectUris,
    projectId,
  };
}

export function createDefaultGoogleDriveUiState(): GoogleDriveUiState {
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
  };
}

export function isValidGoogleDriveUiState(value: unknown): value is GoogleDriveUiState {
  if (!isObject(value)) return false;
  if (value.version !== 1 || typeof value.connected !== 'boolean') return false;
  if (typeof value.autoSync !== 'boolean') return false;
  if (
    value.status !== 'idle' &&
    value.status !== 'syncing' &&
    value.status !== 'synced' &&
    value.status !== 'error'
  ) {
    return false;
  }
  if (value.lastSyncAt !== null && typeof value.lastSyncAt !== 'number') return false;
  if (typeof value.lastError !== 'string') return false;
  if (value.account !== null) {
    if (!isObject(value.account) || typeof value.account.email !== 'string') return false;
  }
  return true;
}

export function isValidSyncMeta(value: unknown): value is GoogleDriveSyncMeta {
  if (!isObject(value)) return false;
  return (
    typeof value.deviceId === 'string' &&
    typeof value.settingsUpdatedAt === 'number' &&
    typeof value.linksUpdatedAt === 'number' &&
    typeof value.masterUpdatedAt === 'number'
  );
}

export function isValidTombstoneList(value: unknown): value is DeletedNoteTombstone[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isObject(item) &&
        typeof item.id === 'string' &&
        item.id.length > 0 &&
        typeof item.deletedAt === 'number' &&
        Number.isFinite(item.deletedAt),
    )
  );
}

export function pruneTombstones(
  items: DeletedNoteTombstone[],
  now = Date.now(),
): DeletedNoteTombstone[] {
  const byId = new Map<string, number>();
  const cutoff = now - TOMBSTONE_MAX_AGE_MS;
  for (const item of items) {
    if (!item.id || !Number.isFinite(item.deletedAt) || item.deletedAt < cutoff) continue;
    const prev = byId.get(item.id) ?? 0;
    if (item.deletedAt > prev) {
      byId.set(item.id, item.deletedAt);
    }
  }
  return Array.from(byId.entries())
    .map(([id, deletedAt]) => ({ id, deletedAt }))
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, MAX_TOMBSTONES);
}

function sanitizeSettingsSection(
  raw: unknown,
  fallbackSettings: AppSettings,
): { updatedAt: number; data: AppSettings } {
  if (!isObject(raw)) return { updatedAt: 0, data: fallbackSettings };
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
  if (isValidSettings(raw.data)) {
    return { updatedAt, data: raw.data };
  }
  if (isObject(raw.data)) {
    return { updatedAt, data: migrateSettings(raw.data) };
  }
  return { updatedAt: 0, data: fallbackSettings };
}

function sanitizeLinksSection(
  raw: unknown,
  fallbackLinks: QuickLink[],
): { updatedAt: number; data: QuickLink[] } {
  if (!isObject(raw)) return { updatedAt: 0, data: fallbackLinks };
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
  if (isValidQuickLinks(raw.data)) {
    return { updatedAt, data: raw.data };
  }
  return { updatedAt: 0, data: fallbackLinks };
}

function sanitizeMasterSection(
  raw: unknown,
  fallbackMaster: MasterPasswordConfig | null,
): { updatedAt: number; data: MasterPasswordConfig | null } {
  if (!isObject(raw)) return { updatedAt: 0, data: fallbackMaster };
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
  if (raw.data === null) {
    return { updatedAt, data: null };
  }
  if (isValidMasterConfig(raw.data)) {
    return { updatedAt, data: raw.data };
  }
  return { updatedAt: 0, data: fallbackMaster };
}

function sanitizeNotesList(raw: unknown): StickyNote[] {
  if (!Array.isArray(raw)) return [];
  const out: StickyNote[] = [];
  for (const item of raw) {
    if (!isValidStickyNote(item)) continue;
    out.push(item.locked ? item : { ...item, content: normalizeNoteContent(item.content) });
  }
  return out;
}

export function parseRemoteSyncPayload(raw: unknown): GoogleDriveSyncPayload | null {
  if (!isObject(raw) || raw.schemaVersion !== 1) return null;
  const syncedAt =
    typeof raw.syncedAt === 'number' && Number.isFinite(raw.syncedAt) ? raw.syncedAt : Date.now();
  const deviceId = typeof raw.deviceId === 'string' && raw.deviceId ? raw.deviceId : 'remote';
  const settings = sanitizeSettingsSection(raw.settings, DEFAULT_SETTINGS);
  const links = sanitizeLinksSection(raw.links, DEFAULT_QUICK_LINKS);
  const notes = sanitizeNotesList(raw.notes);
  const deletedNotes = isValidTombstoneList(raw.deletedNotes)
    ? pruneTombstones(raw.deletedNotes, syncedAt)
    : [];
  const masterConfig = sanitizeMasterSection(raw.masterConfig, null);

  return {
    schemaVersion: 1,
    syncedAt,
    deviceId,
    settings,
    links,
    notes,
    deletedNotes,
    masterConfig,
  };
}

/**
 * Merges local extension data and remote Google Drive payload deterministically:
 * - 'merge': newer timestamp wins per section (settings, quick links, master config),
 *   and sticky notes merge per-ID using `updatedAt` vs `deletedNotes` tombstones.
 * - 'push': local snapshot overwrites remote.
 * - 'pull': remote snapshot restores over local (falling back safely if remote is empty).
 */
export function mergeDriveSyncPayloads(
  local: GoogleDriveSyncPayload,
  remote: GoogleDriveSyncPayload | null,
  mode: DriveSyncMode = 'merge',
  now = Date.now(),
): GoogleDriveSyncPayload {
  if (!remote || mode === 'push') {
    return {
      ...local,
      schemaVersion: 1,
      syncedAt: now,
      deletedNotes: pruneTombstones(local.deletedNotes, now),
    };
  }

  if (mode === 'pull') {
    return {
      ...remote,
      schemaVersion: 1,
      syncedAt: now,
      deviceId: local.deviceId,
      deletedNotes: pruneTombstones(remote.deletedNotes, now),
    };
  }

  const settings =
    remote.settings.updatedAt > local.settings.updatedAt ? remote.settings : local.settings;
  const links = remote.links.updatedAt > local.links.updatedAt ? remote.links : local.links;

  let masterConfig = local.masterConfig;
  if (remote.masterConfig.data && !local.masterConfig.data && local.masterConfig.updatedAt === 0) {
    masterConfig = remote.masterConfig;
  } else if (remote.masterConfig.updatedAt > local.masterConfig.updatedAt) {
    masterConfig = remote.masterConfig;
  }

  const mergedTombstones = pruneTombstones(
    [...local.deletedNotes, ...remote.deletedNotes],
    now,
  );
  const deletedMap = new Map<string, number>();
  for (const tEntry of mergedTombstones) {
    deletedMap.set(tEntry.id, tEntry.deletedAt);
  }

  const noteById = new Map<string, StickyNote>();
  for (const rNote of remote.notes) {
    noteById.set(rNote.id, rNote);
  }
  for (const lNote of local.notes) {
    const existing = noteById.get(lNote.id);
    if (!existing || lNote.updatedAt >= existing.updatedAt) {
      noteById.set(lNote.id, lNote);
    }
  }

  const mergedNotes: StickyNote[] = [];
  for (const note of noteById.values()) {
    const delAt = deletedMap.get(note.id) ?? 0;
    if (delAt > note.updatedAt) continue;
    mergedNotes.push(note);
  }
  mergedNotes.sort((a, b) => a.createdAt - b.createdAt);

  return {
    schemaVersion: 1,
    syncedAt: now,
    deviceId: local.deviceId,
    settings,
    links,
    notes: mergedNotes,
    deletedNotes: mergedTombstones,
    masterConfig,
  };
}

export function getAccountDisplayName(account: GoogleAccountProfile | null): string {
  if (!account) return '';
  return account.name?.trim() || account.email.trim();
}

export function getAccountInitials(account: GoogleAccountProfile | null): string {
  if (!account) return 'G';
  const raw = account.name?.trim() || account.email.trim();
  if (!raw) return 'G';
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return raw[0].toUpperCase();
}

export function formatSyncStatusText(
  state: GoogleDriveUiState,
  locale: Locale,
  now = Date.now(),
): string {
  if (!state.connected) {
    if (state.configAvailable === false) {
      return t(locale, 'sync.configMissing');
    }
    return t(locale, 'sync.notConnected');
  }
  if (state.status === 'syncing') {
    return t(locale, 'sync.statusSyncing');
  }
  if (state.status === 'error' && state.lastError) {
    return `${t(locale, 'sync.statusError')}: ${state.lastError}`;
  }
  if (state.lastSyncAt) {
    if (now - state.lastSyncAt < 60_000) {
      return t(locale, 'sync.statusSyncedJustNow');
    }
    const locTag = locale === 'id' ? 'id-ID' : locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US';
    const timeStr = new Date(state.lastSyncAt).toLocaleTimeString(locTag, {
      hour: '2-digit',
      minute: '2-digit',
    });
    return t(locale, 'sync.statusSyncedAt', { time: timeStr });
  }
  return t(locale, 'sync.statusIdle');
}

function getChromeRuntime(): {
  sendMessage?: (msg: unknown, cb: (res?: unknown) => void) => void;
  lastError?: { message?: string };
} | null {
  const g = globalThis as {
    chrome?: {
      runtime?: {
        sendMessage?: (msg: unknown, cb: (res?: unknown) => void) => void;
        lastError?: { message?: string };
      };
    };
  };
  return g.chrome?.runtime ?? null;
}

export function hasExtensionDriveBridge(): boolean {
  const g = globalThis as {
    chrome?: {
      runtime?: { id?: string; sendMessage?: unknown };
    };
  };
  return Boolean(g.chrome?.runtime?.id && typeof g.chrome.runtime.sendMessage === 'function');
}

export async function sendDriveWorkerMessage(
  payload: Record<string, unknown>,
  timeoutMs = 90_000,
): Promise<DriveActionResult> {
  const runtime = getChromeRuntime();
  if (!runtime?.sendMessage || !hasExtensionDriveBridge()) {
    return { ok: false, error: 'EXTENSION_UNAVAILABLE' };
  }

  return new Promise<DriveActionResult>((resolve) => {
    let settled = false;
    const finish = (res: DriveActionResult) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => finish({ ok: false, error: 'Sync timed out.' }), timeoutMs)
        : undefined;

    try {
      runtime.sendMessage!(payload, (response) => {
        if (timer !== undefined) window.clearTimeout(timer);
        const err = runtime.lastError;
        if (err) {
          finish({ ok: false, error: err.message || 'Runtime error' });
          return;
        }
        if (isObject(response) && typeof response.ok === 'boolean') {
          finish(response as unknown as DriveActionResult);
          return;
        }
        finish({ ok: false, error: 'Empty response from background worker.' });
      });
    } catch (err) {
      if (timer !== undefined) window.clearTimeout(timer);
      finish({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not contact background worker.',
      });
    }
  });
}

export async function loadGoogleDriveUiState(storage: StorageAdapter): Promise<GoogleDriveUiState> {
  return storage.get<GoogleDriveUiState>(
    GDRIVE_STATE_STORAGE_KEY,
    createDefaultGoogleDriveUiState(),
    isValidGoogleDriveUiState,
  );
}

export function subscribeGoogleDriveUiState(
  callback: (next: GoogleDriveUiState) => void,
): () => void {
  const g = globalThis as {
    chrome?: {
      storage?: {
        onChanged?: {
          addListener: (
            cb: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void,
          ) => void;
          removeListener: (
            cb: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void,
          ) => void;
        };
      };
    };
  };

  const onChromeChanged = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[GDRIVE_STATE_STORAGE_KEY]) return;
    const val = changes[GDRIVE_STATE_STORAGE_KEY].newValue;
    if (isValidGoogleDriveUiState(val)) {
      callback(val);
    } else if (val === undefined || val === null) {
      callback(createDefaultGoogleDriveUiState());
    }
  };

  const onWindowStorage = (event: StorageEvent) => {
    if (event.key !== GDRIVE_STATE_STORAGE_KEY) return;
    if (!event.newValue) {
      callback(createDefaultGoogleDriveUiState());
      return;
    }
    try {
      const parsed = JSON.parse(event.newValue) as unknown;
      if (isValidGoogleDriveUiState(parsed)) callback(parsed);
    } catch {
      // Ignore invalid JSON
    }
  };

  g.chrome?.storage?.onChanged?.addListener(onChromeChanged);
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onWindowStorage);
  }

  return () => {
    g.chrome?.storage?.onChanged?.removeListener(onChromeChanged);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onWindowStorage);
    }
  };
}

export async function recordDeletedNoteTombstones(
  noteIds: string[],
  storage: StorageAdapter,
): Promise<void> {
  if (noteIds.length === 0) return;
  const now = Date.now();
  const existing = await storage.get<DeletedNoteTombstone[]>(
    NOTES_TOMBSTONES_STORAGE_KEY,
    [],
    isValidTombstoneList,
  );
  const next = pruneTombstones(
    [...existing, ...noteIds.map((id) => ({ id, deletedAt: now }))],
    now,
  );
  await storage.set(NOTES_TOMBSTONES_STORAGE_KEY, next);
}

export async function connectGoogleDrive(): Promise<DriveActionResult> {
  return sendDriveWorkerMessage({ type: 'CZW_GDRIVE_CONNECT' });
}

export async function disconnectGoogleDrive(): Promise<DriveActionResult> {
  return sendDriveWorkerMessage({ type: 'CZW_GDRIVE_DISCONNECT' });
}

export async function syncGoogleDriveNow(mode: DriveSyncMode = 'merge'): Promise<DriveActionResult> {
  return sendDriveWorkerMessage({ type: 'CZW_GDRIVE_SYNC_NOW', mode });
}

export async function setGoogleDriveAutoSync(autoSync: boolean): Promise<DriveActionResult> {
  return sendDriveWorkerMessage({ type: 'CZW_GDRIVE_SET_AUTO_SYNC', autoSync });
}

export async function deleteGoogleDriveBackup(): Promise<DriveActionResult> {
  return sendDriveWorkerMessage({ type: 'CZW_GDRIVE_DELETE_REMOTE' });
}

export async function checkGoogleDriveConfig(): Promise<DriveActionResult> {
  return sendDriveWorkerMessage({ type: 'CZW_GDRIVE_CHECK_CONFIG' }, 5000);
}

export async function saveCustomGoogleOAuthConfig(
  rawConfig: unknown,
  proxyUrl?: string,
): Promise<DriveActionResult> {
  return sendDriveWorkerMessage(
    {
      type: 'CZW_GDRIVE_SET_CUSTOM_CONFIG',
      config: rawConfig,
      ...(proxyUrl !== undefined ? { tokenProxyUrl: proxyUrl } : {}),
    },
    10_000,
  );
}

export async function clearCustomGoogleOAuthConfig(): Promise<DriveActionResult> {
  return sendDriveWorkerMessage({ type: 'CZW_GDRIVE_CLEAR_CUSTOM_CONFIG' }, 10_000);
}

export { SETTINGS_STORAGE_KEY };
