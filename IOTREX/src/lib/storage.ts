import { showNotice } from '@/lib/notice';

/** Saves JSON to this device and tells the user when it could not be saved. */
export function saveJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error(`Could not save ${key}`, err);
    showNotice({
      tone: 'error',
      text: 'Your latest change could not be saved because this browser is out of storage. Export a backup in Settings, then free up space.',
    });
    return false;
  }
}

/**
 * Loads JSON and checks its shape. Unreadable data is copied to "<key>_backup" first,
 * because the next save would otherwise overwrite it for good.
 */
export function loadJson<T>(key: string, isValid: (value: unknown) => value is T, fallback: T): T {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (isValid(parsed)) return parsed;
  } catch (err) {
    console.error(`Could not read ${key}`, err);
  }
  if (raw !== null) {
    try {
      localStorage.setItem(`${key}_backup`, raw);
    } catch {
      // No room for a copy.
    }
  }
  return fallback;
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
