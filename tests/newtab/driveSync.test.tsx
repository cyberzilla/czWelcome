import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DEFAULT_SETTINGS } from '../../src/core/storage';
import { DEFAULT_QUICK_LINKS } from '../../src/newtab/quickLinks';
import { SettingsDrawer } from '../../src/newtab/settings/SettingsDrawer';
import {
  createDefaultGoogleDriveUiState,
  mergeDriveSyncPayloads,
  parseGoogleOAuthClientConfig,
} from '../../src/newtab/sync/driveSync';
import type { GoogleDriveSyncPayload } from '../../src/newtab/sync/driveSync';
import { createStickyNote } from '../../src/newtab/widgets/notesStore';
import { NotesListDrawer } from '../../src/newtab/widgets/NotesListDrawer';

function makeDummySecretJson() {
  return {
    web: {
      client_id: '000000000000-unit_test_client.apps.googleusercontent.com',
      project_id: 'unit-test-project',
      auth_uri: 'https://accounts.google.com/o/oauth2/auth',
      token_uri: 'https://oauth2.googleapis.com/token',
      auth_provider_x509_cert_url: 'https://www.googleapis.com/oauth2/v1/certs',
      client_secret: 'GOCSPX-unit-test-secret-only',
      redirect_uris: ['https://unit-test-extension-id.chromiumapp.org/'],
    },
  };
}

function makeBasePayload(overrides: Partial<GoogleDriveSyncPayload> = {}): GoogleDriveSyncPayload {
  return {
    schemaVersion: 1,
    syncedAt: 1000,
    deviceId: 'dev_local',
    settings: {
      updatedAt: 1000,
      data: DEFAULT_SETTINGS,
    },
    links: {
      updatedAt: 1000,
      data: DEFAULT_QUICK_LINKS,
    },
    notes: [],
    deletedNotes: [],
    masterConfig: {
      updatedAt: 0,
      data: null,
    },
    ...overrides,
  };
}

describe('Google Drive Sync helpers, UI footer placement, and background OAuth/Drive worker', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('parses Google OAuth client config safely from secret JSON formats', () => {
    const webParsed = parseGoogleOAuthClientConfig(makeDummySecretJson());
    expect(webParsed).not.toBeNull();
    expect(webParsed?.clientId).toBe('000000000000-unit_test_client.apps.googleusercontent.com');
    expect(webParsed?.clientSecret).toBe('GOCSPX-unit-test-secret-only');
    expect(webParsed?.redirectUris).toEqual(['https://unit-test-extension-id.chromiumapp.org/']);

    expect(
      parseGoogleOAuthClientConfig({
        installed: {
          client_id: 'installed-id',
          redirect_uris: ['http://insecure.example.com/', 'https://ext.chromiumapp.org/'],
        },
      }),
    ).toMatchObject({
      clientId: 'installed-id',
      redirectUris: ['https://ext.chromiumapp.org/'],
    });
    expect(
      parseGoogleOAuthClientConfig({
        client_id: 'public-client-only',
        token_proxy_url: 'https://oauth-broker.example.workers.dev/token',
      }),
    ).toMatchObject({
      clientId: 'public-client-only',
      clientSecret: '',
      tokenProxyUrl: 'https://oauth-broker.example.workers.dev/token',
    });
    expect(
      parseGoogleOAuthClientConfig({
        client_id: 'public-client-insecure-proxy',
        token_proxy_url: 'http://insecure.example.com/token',
      })?.tokenProxyUrl,
    ).toBeUndefined();
    expect(parseGoogleOAuthClientConfig({})).toBeNull();
  });

  it('merges settings, links, master config, sticky notes, and deletion tombstones deterministically', () => {
    const noteKeep = createStickyNote({
      id: 'n-keep',
      title: 'Local newer title',
      createdAt: 100,
      updatedAt: 500,
    });
    const noteRemoteNewer = createStickyNote({
      id: 'n-remote',
      title: 'Remote newer title',
      createdAt: 200,
      updatedAt: 900,
    });
    const noteDeleted = createStickyNote({
      id: 'n-deleted',
      title: 'Should be deleted remotely',
      createdAt: 150,
      updatedAt: 400,
    });

    const local = makeBasePayload({
      settings: {
        updatedAt: 1000,
        data: { ...DEFAULT_SETTINGS, locale: 'en' },
      },
      links: {
        updatedAt: 3000,
        data: [
          {
            id: 'l1',
            title: 'Local Link',
            url: 'https://local.example.com',
            accentColor: '#3b82f6',
            createdAt: 100,
          },
        ],
      },
      notes: [noteKeep, { ...noteRemoteNewer, title: 'Stale local', updatedAt: 400 }, noteDeleted],
      deletedNotes: [],
    });

    const remote = makeBasePayload({
      deviceId: 'dev_remote',
      settings: {
        updatedAt: 2500,
        data: { ...DEFAULT_SETTINGS, locale: 'id' },
      },
      links: {
        updatedAt: 1500,
        data: DEFAULT_QUICK_LINKS,
      },
      notes: [{ ...noteKeep, title: 'Older remote' }, noteRemoteNewer],
      deletedNotes: [{ id: 'n-deleted', deletedAt: 800 }],
      masterConfig: {
        updatedAt: 2000,
        data: {
          version: 1,
          publicKeySpki: 'spki',
          encryptedPrivateKeyPkcs8: { salt: 's', iv: 'i', ciphertext: 'c', iterations: 100000 },
          verifier: { salt: 's2', iv: 'i2', ciphertext: 'c2', iterations: 100000 },
        },
      },
    });

    const merged = mergeDriveSyncPayloads(local, remote, 'merge', 5000);
    expect(merged.settings.data.locale).toBe('id');
    expect(merged.links.data[0]?.title).toBe('Local Link');
    expect(merged.masterConfig.data?.publicKeySpki).toBe('spki');
    expect(merged.notes.map((n) => n.id)).toEqual(['n-keep', 'n-remote']);
    expect(merged.notes.find((n) => n.id === 'n-keep')?.title).toBe('Local newer title');
    expect(merged.notes.find((n) => n.id === 'n-remote')?.title).toBe('Remote newer title');
    expect(merged.deletedNotes).toEqual([{ id: 'n-deleted', deletedAt: 800 }]);

    const pushed = mergeDriveSyncPayloads(local, remote, 'push', 6000);
    expect(pushed.settings.data.locale).toBe('en');
    expect(pushed.notes.map((n) => n.id)).toContain('n-deleted');

    const pulled = mergeDriveSyncPayloads(local, remote, 'pull', 7000);
    expect(pulled.settings.data.locale).toBe('id');
    expect(pulled.links.data.length).toBe(DEFAULT_QUICK_LINKS.length);
  });

  it('renders Google Drive avatar, account email, status, and actions inside NotesListDrawer footer near Master Password', () => {
    const onConnect = vi.fn();
    const onSyncNow = vi.fn();
    const onDisconnect = vi.fn();
    const onOpenSyncSettings = vi.fn();

    const { rerender } = render(
      <NotesListDrawer
        open={true}
        locale="en"
        notes={[]}
        unlockedMap={{}}
        masterConfig={null}
        masterSessionUnlocked={false}
        onClose={() => {}}
        onCreateNote={() => {}}
        onFocusNote={() => {}}
        onTogglePin={() => {}}
        onDeleteNote={() => {}}
        onOpenSecurity={() => {}}
        onLockAll={() => {}}
        driveState={createDefaultGoogleDriveUiState()}
        onConnectDrive={onConnect}
        onDisconnectDrive={onDisconnect}
        onSyncDriveNow={onSyncNow}
        onOpenSyncSettings={onOpenSyncSettings}
      />,
    );

    const header = document.querySelector('header.cz-notes-drawer-header');
    expect(header).not.toBeNull();
    expect(header?.querySelector('.cz-notes-master-trigger')).not.toBeNull();

    const footer = document.querySelector('footer.cz-notes-drawer-footer');
    expect(footer).not.toBeNull();
    const syncBar = footer?.querySelector('.cz-notes-sync-bar');
    expect(syncBar).not.toBeNull();
    expect(footer?.querySelector('.cz-notes-master-row')).toBeNull();

    const connectBtn = screen.getByRole('button', { name: 'Connect' });
    fireEvent.click(connectBtn);
    expect(onConnect).toHaveBeenCalledTimes(1);

    rerender(
      <NotesListDrawer
        open={true}
        locale="en"
        notes={[]}
        unlockedMap={{}}
        masterConfig={null}
        masterSessionUnlocked={false}
        onClose={() => {}}
        onCreateNote={() => {}}
        onFocusNote={() => {}}
        onTogglePin={() => {}}
        onDeleteNote={() => {}}
        onOpenSecurity={() => {}}
        onLockAll={() => {}}
        driveState={{
          version: 1,
          connected: true,
          account: {
            email: 'tester@example.com',
            name: 'Test User',
            avatarDataUrl: 'data:image/png;base64,AA==',
          },
          autoSync: true,
          status: 'synced',
          lastSyncAt: Date.now(),
          lastError: '',
          remoteFileId: 'drive-file-1',
          notesCount: 2,
          configAvailable: true,
        }}
        onConnectDrive={onConnect}
        onDisconnectDrive={onDisconnect}
        onSyncDriveNow={onSyncNow}
        onOpenSyncSettings={onOpenSyncSettings}
      />,
    );

    const avatarImg = footer?.querySelector('.cz-notes-sync-avatar img') as HTMLImageElement | null;
    expect(avatarImg).not.toBeNull();
    expect(avatarImg?.getAttribute('src')).toBe('data:image/png;base64,AA==');
    expect(screen.getByText('tester@example.com')).toBeInTheDocument();
    expect(screen.getByText('Synced just now')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(onSyncNow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });

  it('connects OAuth PKCE flow, merges remote Drive appDataFolder JSON, refreshes 401 tokens, and disconnects cleanly in background.js', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync: (path: string, encoding: 'utf8') => string;
    };
    const vmMod = (await import('node:vm' as string)) as {
      runInNewContext: (code: string, ctx: Record<string, unknown>) => unknown;
    };
    const bgCode = fsMod.readFileSync('public/background.js', 'utf8');

    const dummySecret = makeDummySecretJson();
    const redirectBase = dummySecret.web.redirect_uris[0];
    const store: Record<string, unknown> = {
      czw_sticky_notes_v2: {
        version: 2,
        notes: [
          createStickyNote({
            id: 'local-note-1',
            title: 'Local draft',
            createdAt: 1000,
            updatedAt: 2000,
          }),
        ],
      },
      czw_settings_v2: { ...DEFAULT_SETTINGS, locale: 'en' },
    };

    let driveRemoteContent: Record<string, unknown> = {
      schemaVersion: 1,
      syncedAt: 3000,
      deviceId: 'remote-dev',
      settings: {
        updatedAt: Date.now() + 60_000,
        data: { ...DEFAULT_SETTINGS, locale: 'id' },
      },
      links: {
        updatedAt: 500,
        data: DEFAULT_QUICK_LINKS,
      },
      notes: [
        createStickyNote({
          id: 'remote-note-1',
          title: 'Remote synced note',
          createdAt: 900,
          updatedAt: 3000,
        }),
      ],
      deletedNotes: [],
      masterConfig: { updatedAt: 0, data: null },
    };

    let onMessageHandler:
      | ((msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void)
      | undefined;
    let tokenCounter = 0;
    let forceDrive401Once = false;
    let uncheckedError: string | undefined;
    let lastErrorRead = true;

    const runtimeObj: {
      id: string;
      getURL: (p: string) => string;
      onInstalled: { addListener: () => void };
      onStartup: { addListener: () => void };
      onMessage: {
        addListener: (
          fn: (msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void,
        ) => void;
      };
      _err?: { message: string };
      lastError?: { message: string };
    } = {
      id: 'unit-test-ext',
      getURL: (p) => `chrome-extension://unit-test-ext/${p}`,
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: {
        addListener: (fn) => {
          onMessageHandler = fn;
        },
      },
    };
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

    const storageListeners: Array<(changes: Record<string, unknown>, area: string) => void> = [];

    const chromeMock = {
      runtime: runtimeObj,
      extension: { inIncognitoContext: false },
      identity: {
        getRedirectURL: () => redirectBase,
        launchWebAuthFlow: (
          opts: { url: string },
          cb: (redirectUrl?: string) => void,
        ) => {
          const authUrl = new URL(opts.url);
          const state = authUrl.searchParams.get('state') || '';
          expect(authUrl.searchParams.get('client_id')).toBe(dummySecret.web.client_id);
          expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
          runtimeObj.lastError = undefined;
          setTimeout(() => {
            cb(`${redirectBase}?code=auth_code_123&state=${encodeURIComponent(state)}`);
            if (!lastErrorRead) uncheckedError = 'launchWebAuthFlow lastError unread';
          }, 2);
        },
      },
      storage: {
        local: {
          get: (
            keys: string[] | string | null,
            cb?: (items: Record<string, unknown>) => void,
          ) => {
            const result: Record<string, unknown> = {};
            const keyList = Array.isArray(keys)
              ? keys
              : typeof keys === 'string'
                ? [keys]
                : Object.keys(store);
            for (const k of keyList) {
              if (k in store) result[k] = store[k];
            }
            if (cb) {
              runtimeObj.lastError = undefined;
              cb(result);
              if (!lastErrorRead) uncheckedError = 'storage.get lastError unread';
              return;
            }
            return Promise.resolve(result);
          },
          set: (map: Record<string, unknown>, cb?: () => void) => {
            const changes: Record<string, { oldValue: unknown; newValue: unknown }> = {};
            for (const [k, v] of Object.entries(map)) {
              changes[k] = { oldValue: store[k], newValue: v };
              store[k] = v;
            }
            if (cb) {
              runtimeObj.lastError = undefined;
              cb();
              if (!lastErrorRead) uncheckedError = 'storage.set lastError unread';
            }
            for (const fn of storageListeners) {
              fn(changes, 'local');
            }
            if (!cb) return Promise.resolve();
          },
          remove: (keys: string[] | string, cb?: () => void) => {
            const keyList = Array.isArray(keys) ? keys : [keys];
            for (const k of keyList) {
              delete store[k];
            }
            if (cb) {
              runtimeObj.lastError = undefined;
              cb();
              if (!lastErrorRead) uncheckedError = 'storage.remove lastError unread';
            }
          },
        },
        onChanged: {
          addListener: (fn: (changes: Record<string, unknown>, area: string) => void) => {
            storageListeners.push(fn);
          },
        },
      },
      contextMenus: {
        removeAll: (cb?: () => void) => cb?.(),
        create: (_p: unknown, cb?: () => void) => cb?.(),
        onClicked: { addListener: () => {} },
      },
      tabs: { create: () => {} },
      commands: { onCommand: { addListener: () => {} } },
    };

    const mockResponse = (status: number, jsonBody: unknown, headers: Record<string, string> = {}) =>
      ({
        ok: status >= 200 && status < 300,
        status,
        headers: {
          get: (name: string) => headers[name.toLowerCase()] ?? 'application/json',
        },
        json: async () => jsonBody,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      }) as Response;

    const mockFetch = async (input: string, init?: { method?: string; body?: string }) => {
      if (input.endsWith('/secret/secret.json')) {
        return mockResponse(200, dummySecret);
      }
      if (input === dummySecret.web.token_uri) {
        tokenCounter += 1;
        return mockResponse(200, {
          access_token: `access_${tokenCounter}`,
          refresh_token: 'refresh_token_abc',
          expires_in: 3600,
          token_type: 'Bearer',
        });
      }
      if (input.includes('/oauth2/v2/userinfo')) {
        return mockResponse(200, {
          email: 'driveuser@example.com',
          name: 'Drive User',
          picture: 'https://lh3.googleusercontent.com/avatar.png',
        });
      }
      if (input === 'https://lh3.googleusercontent.com/avatar.png') {
        return mockResponse(200, {}, { 'content-type': 'image/png' });
      }
      if (input.includes('/drive/v3/files?spaces=appDataFolder')) {
        if (forceDrive401Once) {
          forceDrive401Once = false;
          return mockResponse(401, { error: { message: 'Expired' } });
        }
        return mockResponse(200, {
          files: [{ id: 'file_appdata_1', name: 'czwelcome-sync-v1.json', modifiedTime: '2026-12-17T00:00:00Z' }],
        });
      }
      if (input.includes('/drive/v3/files/file_appdata_1?alt=media')) {
        return mockResponse(200, driveRemoteContent);
      }
      if (input.includes('/upload/drive/v3/files/file_appdata_1')) {
        const bodyText = String(init?.body || '');
        const parts = bodyText.split('\r\n\r\n');
        const payloadPart = parts[2]?.split('\r\n--')[0];
        if (payloadPart) {
          driveRemoteContent = JSON.parse(payloadPart) as Record<string, unknown>;
        }
        return mockResponse(200, { id: 'file_appdata_1', modifiedTime: '2026-12-17T00:00:05Z' });
      }
      if (input.includes('oauth2.googleapis.com/revoke')) {
        return mockResponse(200, {});
      }
      throw new Error(`Unexpected fetch URL: ${input}`);
    };

    vmMod.runInNewContext(bgCode, {
      chrome: chromeMock,
      fetch: mockFetch,
      crypto: globalThis.crypto,
      TextEncoder,
      TextDecoder,
      URL,
      URLSearchParams,
      Response,
      Set,
      Map,
      Promise,
      console,
      setTimeout,
      clearTimeout,
      atob: globalThis.atob,
      btoa: globalThis.btoa,
    });

    const sendWorker = (msg: Record<string, unknown>) =>
      new Promise<{ ok: boolean; state?: Record<string, unknown>; error?: string }>((resolve) => {
        onMessageHandler?.(msg, {}, (res) => resolve(res as { ok: boolean; state?: Record<string, unknown>; error?: string }));
      });

    const connectRes = await sendWorker({ type: 'CZW_GDRIVE_CONNECT' });
    expect(connectRes.ok).toBe(true);
    expect(connectRes.state?.connected).toBe(true);
    expect((connectRes.state?.account as { email?: string })?.email).toBe('driveuser@example.com');
    expect((connectRes.state?.account as { avatarDataUrl?: string })?.avatarDataUrl).toMatch(
      /^data:image\/png;base64,/,
    );
    expect((store.czw_settings_v2 as { locale?: string }).locale).toBe('id');
    const syncedNotes = (store.czw_sticky_notes_v2 as { notes: Array<{ id: string }> }).notes;
    expect(syncedNotes.map((n) => n.id)).toEqual(['remote-note-1', 'local-note-1']);
    expect(
      ((driveRemoteContent.notes as Array<{ id: string }>) || []).map((n) => n.id),
    ).toEqual(['remote-note-1', 'local-note-1']);

    // Force a 401 once and ensure refresh token recovers silently
    forceDrive401Once = true;
    const resync = await sendWorker({ type: 'CZW_GDRIVE_SYNC_NOW', mode: 'merge' });
    expect(resync.ok).toBe(true);
    expect(tokenCounter).toBe(2);

    const disconnectRes = await sendWorker({ type: 'CZW_GDRIVE_DISCONNECT' });
    expect(disconnectRes.ok).toBe(true);
    expect(disconnectRes.state?.connected).toBe(false);
    expect(store.czw_gdrive_tokens_v1).toBeUndefined();
    expect(uncheckedError).toBeUndefined();
  });

  it('allows configuring OAuth JSON + proxy URL in Settings when secret.json is missing', async () => {
    const onSaveDriveConfig = vi.fn().mockResolvedValue({ ok: true });
    const onClearDriveConfig = vi.fn().mockResolvedValue({ ok: true });
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const { rerender } = render(
      <SettingsDrawer
        open={true}
        initialTab="gamesBackup"
        settings={DEFAULT_SETTINGS}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={() => {}}
        onImportBackup={() => {}}
        driveState={{
          ...createDefaultGoogleDriveUiState(),
          configAvailable: false,
          configSource: 'none',
          redirectUri: 'https://fork-ext-id.chromiumapp.org/',
        }}
        onConnectDrive={() => {}}
        onSaveDriveConfig={onSaveDriveConfig}
        onClearDriveConfig={onClearDriveConfig}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText('https://fork-ext-id.chromiumapp.org/')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeTextMock).toHaveBeenCalledWith('https://fork-ext-id.chromiumapp.org/');

    fireEvent.change(screen.getByLabelText(/Or paste secret\.json/i), {
      target: { value: 'public-fork-client-id' },
    });
    fireEvent.change(screen.getByLabelText(/Token proxy URL/i), {
      target: { value: 'https://oauth.example.workers.dev/token' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save OAuth config' }));

    await waitFor(() => {
      expect(onSaveDriveConfig).toHaveBeenCalledWith(
        { client_id: 'public-fork-client-id' },
        'https://oauth.example.workers.dev/token',
      );
    });

    rerender(
      <SettingsDrawer
        open={true}
        initialTab="gamesBackup"
        settings={DEFAULT_SETTINGS}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={() => {}}
        onImportBackup={() => {}}
        driveState={{
          ...createDefaultGoogleDriveUiState(),
          configAvailable: true,
          configSource: 'custom',
          proxyConfigured: true,
          redirectUri: 'https://fork-ext-id.chromiumapp.org/',
        }}
        onConnectDrive={() => {}}
        onSaveDriveConfig={onSaveDriveConfig}
        onClearDriveConfig={onClearDriveConfig}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Configure OAuth/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear custom config' }));
    await waitFor(() => {
      expect(onClearDriveConfig).toHaveBeenCalledTimes(1);
    });
  });

  it('supports custom token proxy without client_secret, manifest.oauth2 Chrome getAuthToken, and hybrid Edge/Brave fallback', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync: (path: string, encoding: 'utf8') => string;
    };
    const vmMod = (await import('node:vm' as string)) as {
      runInNewContext: (code: string, ctx: Record<string, unknown>) => unknown;
    };
    const bgCode = fsMod.readFileSync('public/background.js', 'utf8');

    const proxyBodies: string[] = [];
    const removedChromeTokens: string[] = [];
    let manifestOauth2: { client_id: string; scopes: string[] } | undefined;
    let shouldGetAuthTokenFail = false;
    let chromeAuthCounter = 0;
    const store: Record<string, unknown> = {};
    let onMessageHandler:
      | ((msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void)
      | undefined;

    const chromeMock = {
      runtime: {
        id: 'store-ext-id',
        lastError: undefined as { message: string } | undefined,
        getURL: (p: string) => `chrome-extension://store-ext-id/${p}`,
        getManifest: () => ({
          manifest_version: 3,
          ...(manifestOauth2 ? { oauth2: manifestOauth2 } : {}),
        }),
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
        onMessage: {
          addListener: (
            fn: (msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void,
          ) => {
            onMessageHandler = fn;
          },
        },
      },
      extension: { inIncognitoContext: false },
      identity: {
        getRedirectURL: () => 'https://store-ext-id.chromiumapp.org/',
        getAuthToken: (
          _opts: { interactive?: boolean },
          cb: (res?: string | { token?: string }) => void,
        ) => {
          if (shouldGetAuthTokenFail) {
            chromeMock.runtime.lastError = { message: 'Unsupported on Edge/Brave' };
            cb(undefined);
            return;
          }
          chromeMock.runtime.lastError = undefined;
          chromeAuthCounter += 1;
          cb({ token: `chrome_token_${chromeAuthCounter}` });
        },
        removeCachedAuthToken: (details: { token: string }, cb?: () => void) => {
          removedChromeTokens.push(details.token);
          chromeMock.runtime.lastError = undefined;
          cb?.();
        },
        launchWebAuthFlow: (opts: { url: string }, cb: (redirectUrl?: string) => void) => {
          const state = new URL(opts.url).searchParams.get('state') || '';
          chromeMock.runtime.lastError = undefined;
          cb(`https://store-ext-id.chromiumapp.org/?code=proxy_code_1&state=${encodeURIComponent(state)}`);
        },
      },
      storage: {
        local: {
          get: (keys: string[] | string, cb?: (items: Record<string, unknown>) => void) => {
            const out: Record<string, unknown> = {};
            for (const k of Array.isArray(keys) ? keys : [keys]) {
              if (k in store) out[k] = store[k];
            }
            if (cb) {
              chromeMock.runtime.lastError = undefined;
              cb(out);
              return;
            }
            return Promise.resolve(out);
          },
          set: (map: Record<string, unknown>, cb?: () => void) => {
            Object.assign(store, map);
            if (cb) {
              chromeMock.runtime.lastError = undefined;
              cb();
              return;
            }
            return Promise.resolve();
          },
          remove: (keys: string[] | string, cb?: () => void) => {
            for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
            if (cb) {
              chromeMock.runtime.lastError = undefined;
              cb();
            }
          },
        },
        onChanged: { addListener: () => {} },
      },
      contextMenus: {
        removeAll: (cb?: () => void) => cb?.(),
        create: (_p: unknown, cb?: () => void) => cb?.(),
        onClicked: { addListener: () => {} },
      },
      tabs: { create: () => {} },
      commands: { onCommand: { addListener: () => {} } },
    };

    const mockResponse = (status: number, body: unknown) =>
      ({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => 'application/json' },
        json: async () => body,
      }) as unknown as Response;

    let remoteFileBody: Record<string, unknown> | null = null;
    let force401Once = false;

    const mockFetch = async (input: string, init?: { body?: string }) => {
      if (input.endsWith('/secret/secret.json')) {
        return mockResponse(404, {});
      }
      if (input === 'https://oauth.example.workers.dev/token') {
        proxyBodies.push(String(init?.body || ''));
        return mockResponse(200, {
          access_token: `proxied_access_${proxyBodies.length}`,
          refresh_token: 'proxied_refresh_1',
          expires_in: 3600,
          token_type: 'Bearer',
        });
      }
      if (input.includes('/oauth2/v2/userinfo')) {
        return mockResponse(200, { email: 'storeuser@example.com', name: 'Store User' });
      }
      if (input.includes('/drive/v3/files?spaces=appDataFolder')) {
        if (force401Once) {
          force401Once = false;
          return mockResponse(401, { error: { message: 'Token expired' } });
        }
        return mockResponse(200, { files: remoteFileBody ? [{ id: 'f1' }] : [] });
      }
      if (input.includes('/drive/v3/files/f1?alt=media')) {
        return mockResponse(200, remoteFileBody || {});
      }
      if (input.includes('/upload/drive/v3/files')) {
        const parts = String(init?.body || '').split('\r\n\r\n');
        remoteFileBody = JSON.parse(parts[2].split('\r\n--')[0]) as Record<string, unknown>;
        return mockResponse(200, { id: 'f1' });
      }
      if (input.includes('oauth2.googleapis.com/revoke')) {
        return mockResponse(200, {});
      }
      throw new Error(`Unexpected fetch URL: ${input}`);
    };

    vmMod.runInNewContext(bgCode, {
      chrome: chromeMock,
      fetch: mockFetch,
      crypto: globalThis.crypto,
      TextEncoder,
      TextDecoder,
      URL,
      URLSearchParams,
      Response,
      Set,
      Map,
      Promise,
      console,
      setTimeout,
      clearTimeout,
      atob: globalThis.atob,
      btoa: globalThis.btoa,
    });

    const sendWorker = (msg: Record<string, unknown>) =>
      new Promise<{ ok: boolean; state?: Record<string, unknown>; error?: string }>((resolve) => {
        onMessageHandler?.(msg, {}, (res) =>
          resolve(res as { ok: boolean; state?: Record<string, unknown>; error?: string }),
        );
      });

    // 1. Neither secret.json nor custom config nor manifest.oauth2 -> configAvailable false
    const checkNone = await sendWorker({ type: 'CZW_GDRIVE_CHECK_CONFIG' });
    expect(checkNone.ok).toBe(false);
    expect(checkNone.state?.configSource).toBe('none');
    expect(checkNone.state?.redirectUri).toBe('https://store-ext-id.chromiumapp.org/');

    // 2. Save custom config with token_proxy_url (no client_secret!) -> connects via proxy cleanly
    const saved = await sendWorker({
      type: 'CZW_GDRIVE_SET_CUSTOM_CONFIG',
      config: { client_id: 'public-client.apps.googleusercontent.com' },
      tokenProxyUrl: 'https://oauth.example.workers.dev/token',
    });
    expect(saved.ok).toBe(true);
    expect(saved.state?.configSource).toBe('custom');
    expect(saved.state?.proxyConfigured).toBe(true);

    const proxyConnect = await sendWorker({ type: 'CZW_GDRIVE_CONNECT' });
    expect(proxyConnect.ok).toBe(true);
    expect(proxyBodies.length).toBe(1);
    expect(proxyBodies[0]).not.toContain('client_secret');
    expect(proxyBodies[0]).toContain('client_id=public-client.apps.googleusercontent.com');

    force401Once = true;
    const proxyResync = await sendWorker({ type: 'CZW_GDRIVE_SYNC_NOW', mode: 'merge' });
    expect(proxyResync.ok).toBe(true);
    expect(proxyBodies.length).toBe(2);
    expect(proxyBodies[1]).toContain('grant_type=refresh_token');
    expect(proxyBodies[1]).not.toContain('client_secret');

    await sendWorker({ type: 'CZW_GDRIVE_DISCONNECT' });

    // 3. Clear custom config, enable manifest.oauth2 -> native Chrome getAuthToken without secret.json
    manifestOauth2 = {
      client_id: 'cws-client.apps.googleusercontent.com',
      scopes: ['https://www.googleapis.com/auth/drive.appdata'],
    };
    const cleared = await sendWorker({ type: 'CZW_GDRIVE_CLEAR_CUSTOM_CONFIG' });
    expect(cleared.ok).toBe(true);
    expect(cleared.state?.configSource).toBe('manifest');

    const chromeConnect = await sendWorker({ type: 'CZW_GDRIVE_CONNECT' });
    expect(chromeConnect.ok).toBe(true);
    expect(chromeConnect.state?.configSource).toBe('manifest');
    expect(chromeAuthCounter).toBe(1);

    force401Once = true;
    const chromeResync = await sendWorker({ type: 'CZW_GDRIVE_SYNC_NOW', mode: 'merge' });
    expect(chromeResync.ok).toBe(true);
    expect(removedChromeTokens).toContain('chrome_token_1');
    expect(chromeAuthCounter).toBe(2);

    await sendWorker({ type: 'CZW_GDRIVE_DISCONNECT' });

    // 4. Hybrid fallback: when getAuthToken fails (Edge/Brave), fallback to launchWebAuthFlow if custom/file config exists
    await sendWorker({
      type: 'CZW_GDRIVE_SET_CUSTOM_CONFIG',
      config: { client_id: 'hybrid-client', token_proxy_url: 'https://oauth.example.workers.dev/token' },
    });
    shouldGetAuthTokenFail = true;
    const hybridConnect = await sendWorker({ type: 'CZW_GDRIVE_CONNECT' });
    expect(hybridConnect.ok).toBe(true);
    expect(proxyBodies.length).toBe(3);
  });
});
