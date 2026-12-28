// State that outlives a page: kept for the app session, so work started on a page (a photo being
// analysed, a form half filled) is still there — and still finishing — when the farmer comes back.
import { useCallback, useSyncExternalStore } from 'react';

const values = new Map<string, unknown>();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function getSessionState<T>(key: string, init: T): T { return (values.has(key) ? values.get(key) : init) as T; }
export function setSessionState<T>(key: string, v: T | ((prev: T) => T), init?: T) {
  const prev = getSessionState(key, init as T);
  values.set(key, typeof v === 'function' ? (v as (p: T) => T)(prev) : v);
  listeners.forEach((l) => l());
}
export function useSessionState<T>(key: string, init: T): [T, (v: T | ((prev: T) => T)) => void] {
  if (!values.has(key)) values.set(key, init); // a stable snapshot from the first render on
  const value = useSyncExternalStore(subscribe, () => values.get(key) as T);
  const set = useCallback((v: T | ((prev: T) => T)) => setSessionState(key, v, init), [key, init]);
  return [value, set];
}
/** Tests: forget everything. */
export function resetSessionState() { values.clear(); listeners.forEach((l) => l()); }
