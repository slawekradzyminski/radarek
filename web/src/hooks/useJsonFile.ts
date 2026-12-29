import { useEffect, useState } from 'react';
import { onReturn, readPatiently } from '../app/reading';

export interface JsonFile<T> {
  data: T | null;
  failed: boolean;
}

/**
 * An extra file of the page, read once `wanted` and again when `version`
 * changes. A failed read keeps the last data and says so, and is tried again
 * when the page is seen again.
 */
export function useJsonFile<T>(url: string, wanted: boolean, version = ''): JsonFile<T> {
  const [state, setState] = useState<JsonFile<T>>({ data: null, failed: false });
  useEffect(() => {
    if (!wanted) return;
    const abort = new AbortController();
    let lost = false;
    const read = () => {
      lost = false;
      readPatiently(url, abort.signal)
        .then((x) => !abort.signal.aborted && setState({ data: x as T, failed: false }))
        .catch((err) => {
          if (abort.signal.aborted) return;
          console.warn(`${url} failed`, err);
          lost = true;
          setState((s) => ({ ...s, failed: true }));
        });
    };
    read();
    const unwatch = onReturn(() => lost && read());
    return () => {
      abort.abort();
      unwatch();
    };
  }, [url, wanted, version]);
  return state;
}
