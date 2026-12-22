import { useEffect, useState } from 'react';
import { FETCH_TIMEOUT_MS, SIRENS_URL } from '../app/config';
import type { SirenFile } from '../model/sirens';
import { readJson } from './useLiveData';

/** The voivodes' messages, read again after every new data file. */
export function useSirenFile(version: string): { file: SirenFile | null; failed: boolean } {
  const [state, setState] = useState<{ file: SirenFile | null; failed: boolean }>({ file: null, failed: false });
  useEffect(() => {
    const abort = new AbortController();
    readJson(SIRENS_URL, { cache: 'no-store', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) })
      .then((x) => setState({ file: x as SirenFile, failed: false }))
      .catch((err) => {
        if (abort.signal.aborted) return;
        console.warn('sirens failed', err);
        // The last file stays; its age says how old it is.
        setState((s) => ({ ...s, failed: true }));
      });
    return () => abort.abort();
  }, [version]);
  return state;
}
