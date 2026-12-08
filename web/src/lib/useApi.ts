import { useCallback, useEffect, useState } from 'react';

/** Loads data once (and on demand), exposing loading / failed states for skeletons and retry. */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[] = [], enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => {
    if (!enabled) return;
    setFailed(false);
    fn().then(setData).catch(() => setFailed(true));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);
  useEffect(() => { reload(); }, [reload]);
  return { data, setData, failed, reload };
}
