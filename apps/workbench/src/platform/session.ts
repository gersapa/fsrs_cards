export const SESSION_TOKEN_KEY = "fsrs-cards.session.token.v1";

export interface TokenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function browserStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSessionToken(storage: TokenStorage | null): string | null {
  if (!storage) {
    return null;
  }
  try {
    const token = storage.getItem(SESSION_TOKEN_KEY);
    return token && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

export function saveSessionToken(
  storage: TokenStorage | null,
  token: string | null,
): void {
  if (!storage) {
    return;
  }
  try {
    if (token) {
      storage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      storage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // Blocked or full storage: keep the session in memory only.
  }
}
