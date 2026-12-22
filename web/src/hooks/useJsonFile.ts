import { useEffect, useState } from 'react';
import { FETCH_TIMEOUT_MS } from '../app/config';
import { readJson } from './useLiveData';

export interface JsonFile<T> {
  data: T | null;
  failed: boolean;
}

/**
 * An extra file of the page, read once `wanted` and again when `version`
 * changes. A failed read keeps the last data and says so.
 */
export function useJsonFile<T>(url: string, wanted: boolean, version = ''): JsonFile<T> {
  const [state, setState] = useState<JsonFile<T>>({ data: null, failed: false });
  useEffect(() => {
    if (!wanted) return;
    const abort = new AbortController();
    readJson(url, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) })
      .then((x) => setState({ data: x as T, failed: false }))
      .catch((err) => {
        if (abort.signal.aborted) return;
        console.warn(`${url} failed`, err);
        setState((s) => ({ ...s, failed: true }));
      });
    return () => abort.abort();
  }, [url, wanted, version]);
  return state;
}
