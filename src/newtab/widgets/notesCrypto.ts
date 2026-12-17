export interface EncryptedBlob {
  salt: string;
  iv: string;
  ciphertext: string;
  iterations: number;
}

export interface EncryptedNoteEnvelope {
  encryptedContent: EncryptedBlob;
  dekWrappedByNote?: EncryptedBlob;
  dekWrappedByMaster?: string; // RSA-OAEP base64 ciphertext
}

export interface MasterPasswordConfig {
  version: 1;
  publicKeySpki: string; // base64 SPKI
  encryptedPrivateKeyPkcs8: EncryptedBlob;
  verifier: EncryptedBlob; // verifies master password quickly
}

export const PBKDF2_ITERATIONS = 100_000;

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return subtle;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKeyFromPassword(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(password)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

async function encryptBytesWithPassword(
  plaintext: Uint8Array,
  password: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<EncryptedBlob> {
  const subtle = getSubtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKeyFromPassword(password, salt, iterations, ['encrypt']);
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext),
  );
  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    iterations,
  };
}

async function decryptBytesWithPassword(
  blob: EncryptedBlob,
  password: string,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const salt = base64ToBytes(blob.salt);
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);
  const key = await deriveAesKeyFromPassword(password, salt, blob.iterations, ['decrypt']);
  const plainBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ciphertext),
  );
  return new Uint8Array(plainBuffer);
}

async function encryptBytesWithRawKey(
  plaintext: Uint8Array,
  rawDekBytes: Uint8Array,
): Promise<EncryptedBlob> {
  const subtle = getSubtle();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await subtle.importKey(
    'raw',
    toArrayBuffer(rawDekBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext),
  );
  return {
    salt: '',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    iterations: 0,
  };
}

async function decryptBytesWithRawKey(
  blob: EncryptedBlob,
  rawDekBytes: Uint8Array,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);
  const key = await subtle.importKey(
    'raw',
    toArrayBuffer(rawDekBytes),
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const plainBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ciphertext),
  );
  return new Uint8Array(plainBuffer);
}

async function wrapDekWithMasterPublicKey(
  rawDekBytes: Uint8Array,
  publicKeySpki: string,
): Promise<string> {
  const subtle = getSubtle();
  const pubKey = await subtle.importKey(
    'spki',
    toArrayBuffer(base64ToBytes(publicKeySpki)),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );
  const wrapped = await subtle.encrypt({ name: 'RSA-OAEP' }, pubKey, toArrayBuffer(rawDekBytes));
  return bytesToBase64(new Uint8Array(wrapped));
}

async function unwrapDekWithMasterPrivateKey(
  wrappedBase64: string,
  privateKey: CryptoKey,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const plainBuffer = await subtle.decrypt(
    { name: 'RSA-OAEP' },
    privateKey,
    toArrayBuffer(base64ToBytes(wrappedBase64)),
  );
  return new Uint8Array(plainBuffer);
}

export function isValidEncryptedBlob(value: unknown): value is EncryptedBlob {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.salt === 'string' &&
    typeof v.iv === 'string' &&
    typeof v.ciphertext === 'string' &&
    typeof v.iterations === 'number' &&
    Number.isFinite(v.iterations) &&
    v.iterations >= 0
  );
}

export function isValidMasterConfig(value: unknown): value is MasterPasswordConfig {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.version === 1 &&
    typeof v.publicKeySpki === 'string' &&
    v.publicKeySpki.length > 0 &&
    isValidEncryptedBlob(v.encryptedPrivateKeyPkcs8) &&
    isValidEncryptedBlob(v.verifier)
  );
}

export function isValidEncryptedEnvelope(value: unknown): value is EncryptedNoteEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (!isValidEncryptedBlob(v.encryptedContent)) return false;
  if (v.dekWrappedByNote !== undefined && !isValidEncryptedBlob(v.dekWrappedByNote)) {
    return false;
  }
  if (v.dekWrappedByMaster !== undefined && typeof v.dekWrappedByMaster !== 'string') {
    return false;
  }
  return Boolean(v.dekWrappedByNote || v.dekWrappedByMaster);
}

const VERIFIER_TEXT = 'czwelcome-master-verified-v1';

export async function createMasterPasswordConfig(
  masterPassword: string,
): Promise<{ config: MasterPasswordConfig; privateKey: CryptoKey }> {
  const subtle = getSubtle();
  const keyPair = await subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );

  const spkiBuffer = await subtle.exportKey('spki', keyPair.publicKey);
  const pkcs8Buffer = await subtle.exportKey('pkcs8', keyPair.privateKey);
  const encryptedPrivateKeyPkcs8 = await encryptBytesWithPassword(
    new Uint8Array(pkcs8Buffer),
    masterPassword,
  );
  const verifier = await encryptBytesWithPassword(
    new TextEncoder().encode(VERIFIER_TEXT),
    masterPassword,
  );

  return {
    config: {
      version: 1,
      publicKeySpki: bytesToBase64(new Uint8Array(spkiBuffer)),
      encryptedPrivateKeyPkcs8,
      verifier,
    },
    privateKey: keyPair.privateKey,
  };
}

export async function unlockMasterPrivateKey(
  config: MasterPasswordConfig,
  masterPassword: string,
): Promise<CryptoKey | null> {
  try {
    const subtle = getSubtle();
    const verifierBytes = await decryptBytesWithPassword(config.verifier, masterPassword);
    if (new TextDecoder().decode(verifierBytes) !== VERIFIER_TEXT) {
      return null;
    }
    const pkcs8Bytes = await decryptBytesWithPassword(
      config.encryptedPrivateKeyPkcs8,
      masterPassword,
    );
    return await subtle.importKey(
      'pkcs8',
      toArrayBuffer(pkcs8Bytes),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      true,
      ['decrypt'],
    );
  } catch {
    return null;
  }
}

export async function changeMasterPasswordConfig(
  config: MasterPasswordConfig,
  currentPassword: string,
  newPassword: string,
): Promise<{ config: MasterPasswordConfig; privateKey: CryptoKey } | null> {
  const privateKey = await unlockMasterPrivateKey(config, currentPassword);
  if (!privateKey) return null;

  const subtle = getSubtle();
  const pkcs8Buffer = await subtle.exportKey('pkcs8', privateKey);
  const encryptedPrivateKeyPkcs8 = await encryptBytesWithPassword(
    new Uint8Array(pkcs8Buffer),
    newPassword,
  );
  const verifier = await encryptBytesWithPassword(
    new TextEncoder().encode(VERIFIER_TEXT),
    newPassword,
  );

  return {
    config: {
      ...config,
      encryptedPrivateKeyPkcs8,
      verifier,
    },
    privateKey,
  };
}

export async function encryptNoteJson(
  payloadJson: string,
  opts: {
    notePassword?: string;
    masterPublicKeySpki?: string;
    existingDekBytes?: Uint8Array;
  },
): Promise<{ envelope: EncryptedNoteEnvelope; rawDekBytes: Uint8Array }> {
  const hasNotePassword = Boolean(opts.notePassword && opts.notePassword.length > 0);
  const hasMaster = Boolean(opts.masterPublicKeySpki && opts.masterPublicKeySpki.length > 0);
  if (!hasNotePassword && !hasMaster) {
    throw new Error('Provide a note password or configure a Master Password.');
  }

  const rawDekBytes =
    opts.existingDekBytes ?? globalThis.crypto.getRandomValues(new Uint8Array(32));
  const encryptedContent = await encryptBytesWithRawKey(
    new TextEncoder().encode(payloadJson),
    rawDekBytes,
  );

  const envelope: EncryptedNoteEnvelope = { encryptedContent };
  if (hasNotePassword && opts.notePassword) {
    envelope.dekWrappedByNote = await encryptBytesWithPassword(rawDekBytes, opts.notePassword);
  }
  if (hasMaster && opts.masterPublicKeySpki) {
    envelope.dekWrappedByMaster = await wrapDekWithMasterPublicKey(
      rawDekBytes,
      opts.masterPublicKeySpki,
    );
  }

  return { envelope, rawDekBytes };
}

export async function rewrapNoteEnvelopeWithMaster(
  envelope: EncryptedNoteEnvelope,
  rawDekBytes: Uint8Array,
  masterPublicKeySpki: string,
): Promise<EncryptedNoteEnvelope> {
  if (envelope.dekWrappedByMaster) return envelope;
  const wrapped = await wrapDekWithMasterPublicKey(rawDekBytes, masterPublicKeySpki);
  return {
    ...envelope,
    dekWrappedByMaster: wrapped,
  };
}

export async function reencryptEnvelopeContent(
  envelope: EncryptedNoteEnvelope,
  payloadJson: string,
  rawDekBytes: Uint8Array,
): Promise<EncryptedNoteEnvelope> {
  const encryptedContent = await encryptBytesWithRawKey(
    new TextEncoder().encode(payloadJson),
    rawDekBytes,
  );
  return {
    ...envelope,
    encryptedContent,
  };
}

export type DecryptEnvelopeResult =
  | { ok: true; payloadJson: string; via: 'note' | 'master' | 'master-session'; rawDekBytes: Uint8Array }
  | { ok: false };

export async function decryptNoteWithRawDek(
  envelope: EncryptedNoteEnvelope,
  rawDekBytes: Uint8Array,
): Promise<string | null> {
  try {
    const plainBytes = await decryptBytesWithRawKey(envelope.encryptedContent, rawDekBytes);
    return new TextDecoder().decode(plainBytes);
  } catch {
    return null;
  }
}

export async function decryptNoteJson(
  envelope: EncryptedNoteEnvelope,
  opts: {
    password?: string;
    masterConfig?: MasterPasswordConfig | null;
    unlockedMasterPrivateKey?: CryptoKey | null;
  },
): Promise<DecryptEnvelopeResult> {
  // 1. Only use the active Master session key when no explicit password was entered
  if (!opts.password && opts.unlockedMasterPrivateKey && envelope.dekWrappedByMaster) {
    try {
      const rawDekBytes = await unwrapDekWithMasterPrivateKey(
        envelope.dekWrappedByMaster,
        opts.unlockedMasterPrivateKey,
      );
      const plainBytes = await decryptBytesWithRawKey(envelope.encryptedContent, rawDekBytes);
      return {
        ok: true,
        payloadJson: new TextDecoder().decode(plainBytes),
        via: 'master-session',
        rawDekBytes,
      };
    } catch {
      // Fall through to password check
    }
  }

  if (!opts.password) {
    return { ok: false };
  }

  // 2. Try per-note password
  if (envelope.dekWrappedByNote) {
    try {
      const rawDekBytes = await decryptBytesWithPassword(envelope.dekWrappedByNote, opts.password);
      const plainBytes = await decryptBytesWithRawKey(envelope.encryptedContent, rawDekBytes);
      return {
        ok: true,
        payloadJson: new TextDecoder().decode(plainBytes),
        via: 'note',
        rawDekBytes,
      };
    } catch {
      // Wrong per-note password, try Master Password next
    }
  }

  // 3. Try Master Password
  if (opts.masterConfig && envelope.dekWrappedByMaster) {
    try {
      const privateKey = await unlockMasterPrivateKey(opts.masterConfig, opts.password);
      if (!privateKey) return { ok: false };
      const rawDekBytes = await unwrapDekWithMasterPrivateKey(
        envelope.dekWrappedByMaster,
        privateKey,
      );
      const plainBytes = await decryptBytesWithRawKey(envelope.encryptedContent, rawDekBytes);
      return {
        ok: true,
        payloadJson: new TextDecoder().decode(plainBytes),
        via: 'master',
        rawDekBytes,
      };
    } catch {
      return { ok: false };
    }
  }

  return { ok: false };
}
