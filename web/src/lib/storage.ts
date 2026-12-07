// Safe wrappers around localStorage: storage can be unavailable (private mode, embedded views).
export function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(`sa:${key}`);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeStore<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(`sa:${key}`, JSON.stringify(value));
  } catch {
    /* storage unavailable: keep in-memory state only */
  }
}
