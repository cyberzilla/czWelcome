import {
  base64ToBytes,
  bytesToBase64,
  changeMasterPasswordConfig,
  createMasterPasswordConfig,
  decryptNoteJson,
  encryptNoteJson,
  reencryptEnvelopeContent,
  rewrapNoteEnvelopeWithMaster,
  unlockMasterPrivateKey,
} from './notesCrypto';
import type {
  DecryptEnvelopeResult,
  EncryptedNoteEnvelope,
  MasterPasswordConfig,
} from './notesCrypto';

export interface MasterSessionHandle {
  privateKey: CryptoKey | null;
  workerPassword?: string;
}

function hasSubtleCrypto(): boolean {
  return Boolean(globalThis.crypto?.subtle);
}

function sendBackgroundMessage<T>(payload: Record<string, unknown>): Promise<T | null> {
  const g = globalThis as {
    chrome?: {
      runtime?: {
        sendMessage?: (msg: unknown, cb: (res: unknown) => void) => void;
        lastError?: unknown;
      };
    };
  };
  const send = g.chrome?.runtime?.sendMessage;
  if (typeof send !== 'function') return Promise.resolve(null);

  return new Promise<T | null>((resolve) => {
    try {
      send(payload, (res) => {
        if (g.chrome?.runtime?.lastError) {
          resolve(null);
          return;
        }
        resolve((res as T) ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

export async function decryptNoteJsonBridge(
  envelope: EncryptedNoteEnvelope,
  opts: {
    password?: string;
    masterConfig?: MasterPasswordConfig | null;
    unlockedMasterPrivateKey?: CryptoKey | null;
  },
): Promise<DecryptEnvelopeResult> {
  if (hasSubtleCrypto()) {
    return decryptNoteJson(envelope, opts);
  }
  const res = await sendBackgroundMessage<{
    ok: boolean;
    payloadJson?: string;
    via?: 'note' | 'master' | 'master-session';
    rawDekBase64?: string;
  }>({
    type: 'CZW_CRYPTO_DECRYPT',
    envelope,
    password: opts.password,
    masterConfig: opts.masterConfig ?? null,
  });

  if (!res?.ok || typeof res.payloadJson !== 'string' || typeof res.rawDekBase64 !== 'string') {
    return { ok: false };
  }
  return {
    ok: true,
    payloadJson: res.payloadJson,
    via: res.via ?? 'note',
    rawDekBytes: base64ToBytes(res.rawDekBase64),
  };
}

export async function encryptNoteJsonBridge(
  payloadJson: string,
  opts: {
    notePassword?: string;
    masterPublicKeySpki?: string;
    existingDekBytes?: Uint8Array;
  },
): Promise<{ envelope: EncryptedNoteEnvelope; rawDekBytes: Uint8Array }> {
  if (hasSubtleCrypto()) {
    return encryptNoteJson(payloadJson, opts);
  }
  const res = await sendBackgroundMessage<{
    ok: boolean;
    envelope?: EncryptedNoteEnvelope;
    rawDekBase64?: string;
  }>({
    type: 'CZW_CRYPTO_ENCRYPT',
    payloadJson,
    notePassword: opts.notePassword,
    masterPublicKeySpki: opts.masterPublicKeySpki,
    existingDekBase64: opts.existingDekBytes ? bytesToBase64(opts.existingDekBytes) : undefined,
  });

  if (!res?.ok || !res.envelope || !res.rawDekBase64) {
    throw new Error('Web Crypto service unavailable.');
  }
  return {
    envelope: res.envelope,
    rawDekBytes: base64ToBytes(res.rawDekBase64),
  };
}

export async function reencryptEnvelopeContentBridge(
  envelope: EncryptedNoteEnvelope,
  payloadJson: string,
  rawDekBytes: Uint8Array,
): Promise<EncryptedNoteEnvelope> {
  if (hasSubtleCrypto()) {
    return reencryptEnvelopeContent(envelope, payloadJson, rawDekBytes);
  }
  const res = await sendBackgroundMessage<{
    ok: boolean;
    envelope?: EncryptedNoteEnvelope;
  }>({
    type: 'CZW_CRYPTO_REENCRYPT',
    envelope,
    payloadJson,
    rawDekBase64: bytesToBase64(rawDekBytes),
  });
  if (!res?.ok || !res.envelope) {
    throw new Error('Web Crypto service unavailable.');
  }
  return res.envelope;
}

export async function rewrapNoteEnvelopeWithMasterBridge(
  envelope: EncryptedNoteEnvelope,
  rawDekBytes: Uint8Array,
  masterPublicKeySpki: string,
): Promise<EncryptedNoteEnvelope> {
  if (hasSubtleCrypto()) {
    return rewrapNoteEnvelopeWithMaster(envelope, rawDekBytes, masterPublicKeySpki);
  }
  const res = await sendBackgroundMessage<{
    ok: boolean;
    envelope?: EncryptedNoteEnvelope;
  }>({
    type: 'CZW_CRYPTO_REWRAP',
    envelope,
    rawDekBase64: bytesToBase64(rawDekBytes),
    masterPublicKeySpki,
  });
  if (!res?.ok || !res.envelope) {
    throw new Error('Web Crypto service unavailable.');
  }
  return res.envelope;
}

export async function createMasterPasswordConfigBridge(
  password: string,
): Promise<{ config: MasterPasswordConfig; session: MasterSessionHandle }> {
  if (hasSubtleCrypto()) {
    const { config, privateKey } = await createMasterPasswordConfig(password);
    return { config, session: { privateKey } };
  }
  const res = await sendBackgroundMessage<{ ok: boolean; config?: MasterPasswordConfig }>({
    type: 'CZW_CRYPTO_MASTER_CREATE',
    password,
  });
  if (!res?.ok || !res.config) {
    throw new Error('Web Crypto service unavailable.');
  }
  return {
    config: res.config,
    session: { privateKey: null, workerPassword: password },
  };
}

export async function unlockMasterSessionBridge(
  config: MasterPasswordConfig,
  password: string,
): Promise<MasterSessionHandle | null> {
  if (hasSubtleCrypto()) {
    const pk = await unlockMasterPrivateKey(config, password);
    return pk ? { privateKey: pk } : null;
  }
  const res = await sendBackgroundMessage<{ ok: boolean }>({
    type: 'CZW_CRYPTO_MASTER_VERIFY',
    config,
    password,
  });
  return res?.ok ? { privateKey: null, workerPassword: password } : null;
}

export async function changeMasterPasswordConfigBridge(
  config: MasterPasswordConfig,
  currentPassword: string,
  newPassword: string,
): Promise<{ config: MasterPasswordConfig; session: MasterSessionHandle } | null> {
  if (hasSubtleCrypto()) {
    const res = await changeMasterPasswordConfig(config, currentPassword, newPassword);
    return res ? { config: res.config, session: { privateKey: res.privateKey } } : null;
  }
  const res = await sendBackgroundMessage<{ ok: boolean; config?: MasterPasswordConfig }>({
    type: 'CZW_CRYPTO_MASTER_CHANGE',
    config,
    currentPassword,
    newPassword,
  });
  if (!res?.ok || !res.config) return null;
  return {
    config: res.config,
    session: { privateKey: null, workerPassword: newPassword },
  };
}

export async function decryptNoteWithMasterSessionBridge(
  envelope: EncryptedNoteEnvelope,
  session: MasterSessionHandle,
  masterConfig: MasterPasswordConfig | null,
): Promise<DecryptEnvelopeResult> {
  if (session.privateKey) {
    return decryptNoteJsonBridge(envelope, {
      unlockedMasterPrivateKey: session.privateKey,
    });
  }
  if (session.workerPassword && masterConfig) {
    return decryptNoteJsonBridge(envelope, {
      password: session.workerPassword,
      masterConfig,
    });
  }
  return { ok: false };
}
