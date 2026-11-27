/**
 * Seal hosted account storage at rest.
 *
 * While a hosted account is signed in, its profile keys live in plain
 * ``localStorage`` as before. On sign-out they are encrypted into one blob
 * under a separate key and the plaintext is removed; the AES-GCM key comes
 * from the server after login and is dropped on sign-out. On the next login
 * the blob is decrypted and the plaintext keys return.
 *
 * Local desktop profiles never call this module: they are single-user and
 * unscoped.
 */

import { deviceStorage } from "./profileStorage";

const SEALED_ROOT = "fsrs-cards.sealed.";
const PROFILE_ROOT = "fsrs-cards.profile.";
const SEALED_VERSION = 1;

let activeKey: CryptoKey | null = null;
let activeUserId: string | null = null;
let activeFingerprint: string | null = null;

interface SealedPayload {
  v: number;
  iv: string;
  data: string;
}

function base64Bytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function bytesBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function sealedKey(userId: string, fingerprint: string): string {
  return `${SEALED_ROOT}${userId}.${fingerprint}.v1`;
}

function profilePrefix(userId: string): string {
  return `${PROFILE_ROOT}${userId}.`;
}

function collectProfileEntries(
  storage: Storage,
  userId: string,
): Record<string, string> {
  const prefix = profilePrefix(userId);
  const entries: Record<string, string> = {};
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key !== null && key.startsWith(prefix)) {
      keys.push(key);
    }
  }
  for (const key of keys) {
    const value = storage.getItem(key);
    if (value !== null) {
      entries[key.slice(prefix.length)] = value;
    }
  }
  return entries;
}

async function importKey(
  keyBase64: string,
): Promise<{ key: CryptoKey; fingerprint: string }> {
  const raw = base64Bytes(keyBase64);
  const key = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
  const digest = await crypto.subtle.digest("SHA-256", raw);
  const fingerprint = bytesBase64(new Uint8Array(digest))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .slice(0, 16);
  return { key, fingerprint };
}

/** Fetch the account key and decrypt any sealed blob left by sign-out. */
export async function unlockHostedStorage(
  userId: string,
  keyBase64: string,
  storage: Storage | null = null,
): Promise<boolean> {
  const target = deviceStorage(storage);
  const { key, fingerprint } = await importKey(keyBase64);
  activeKey = key;
  activeUserId = userId;
  activeFingerprint = fingerprint;
  if (!target) {
    return false;
  }
  const stored = target.getItem(sealedKey(userId, fingerprint));
  if (!stored) {
    return false;
  }
  try {
    const payload = JSON.parse(stored) as SealedPayload;
    if (payload.v !== SEALED_VERSION) {
      return false;
    }
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64Bytes(payload.iv) },
      key,
      base64Bytes(payload.data),
    );
    const entries = JSON.parse(new TextDecoder().decode(plain)) as Record<
      string,
      string
    >;
    const prefix = profilePrefix(userId);
    for (const [name, value] of Object.entries(entries)) {
      target.setItem(`${prefix}${name}`, value);
    }
    target.removeItem(sealedKey(userId, fingerprint));
    return true;
  } catch {
    // Leave the sealed blob in place: a rotated secret must not silently
    // destroy the only copy of the account's local data.
    return false;
  }
}

/** Encrypt the account's profile keys and remove their plaintext copies. */
export async function sealHostedStorage(
  userId: string,
  storage: Storage | null = null,
): Promise<boolean> {
  const target = deviceStorage(storage);
  if (
    !target ||
    !activeKey ||
    activeUserId !== userId ||
    activeFingerprint === null
  ) {
    return false;
  }
  const entries = collectProfileEntries(target, userId);
  if (Object.keys(entries).length === 0) {
    return true;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(entries));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    activeKey,
    encoded,
  );
  const payload: SealedPayload = {
    v: SEALED_VERSION,
    iv: bytesBase64(iv),
    data: bytesBase64(new Uint8Array(encrypted)),
  };
  target.setItem(
    sealedKey(userId, activeFingerprint),
    JSON.stringify(payload),
  );
  const prefix = profilePrefix(userId);
  for (const name of Object.keys(entries)) {
    target.removeItem(`${prefix}${name}`);
  }
  return true;
}

/** Forget the in-memory key when an account is signed out or switched. */
export function clearHostedStorageKey(): void {
  activeKey = null;
  activeUserId = null;
  activeFingerprint = null;
}

/** Remove plaintext profile keys for one account (fallback only). */
export function purgeProfileStorage(
  userId: string,
  storage: Storage | null = null,
): void {
  const target = deviceStorage(storage);
  if (!target) {
    return;
  }
  const prefix = profilePrefix(userId);
  const keys: string[] = [];
  for (let index = 0; index < target.length; index += 1) {
    const key = target.key(index);
    if (key !== null && key.startsWith(prefix)) {
      keys.push(key);
    }
  }
  for (const key of keys) {
    target.removeItem(key);
  }
}
