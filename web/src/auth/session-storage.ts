/** localStorage key that keeps the current session token between page loads. */
export const SESSION_TOKEN_STORAGE_KEY = 'cg.session-token';

/** Reads the stored session token; returns null when absent or storage is unavailable. */
export function getSessionToken(): string | null {
  try {
    const token = localStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
    return token !== null && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

/** Stores the session token; a storage failure leaves the session in memory only. */
export function setSessionToken(token: string): void {
  try {
    localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
  } catch {
    // Best-effort persistence: the active session still works until the page is reloaded.
  }
}

/** Removes the stored session token. */
export function clearSessionToken(): void {
  try {
    localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
  } catch {
    // Nothing else can be done if storage is unavailable; the app still signs out locally.
  }
}
