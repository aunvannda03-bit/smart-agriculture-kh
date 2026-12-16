import { useCallback, useEffect, useState } from 'react';

/** Loads data once (and on demand), exposing loading / failed states for skeletons and retry. */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[] = [], enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => {
    if (!enabled) return;
    setFailed(false); setError(null);
    fn().then(setData).catch((e) => { setError(e); setFailed(true); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);
  useEffect(() => { reload(); }, [reload]);
  return { data, setData, failed, error, reload };
}

/** The value, updated only after it has stopped changing for `ms` (for search boxes). */
export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}
