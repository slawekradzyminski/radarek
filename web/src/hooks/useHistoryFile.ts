import { useEffect, useState } from 'react';
import { FETCH_TIMEOUT_MS, HISTORY_URL } from '../app/config';
import type { HistoryFile } from '../model/history';
import { readJson } from './useLiveData';

/** The history file, read when the history is open and again after every new data file. */
export function useHistoryFile(open: boolean, version: string): { file: HistoryFile | null; failed: boolean } {
  const [file, setFile] = useState<HistoryFile | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    readJson(HISTORY_URL, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) })
      .then((x) => {
        setFile(x as HistoryFile);
        setFailed(false);
      })
      .catch((err) => {
        if (abort.signal.aborted) return;
        console.warn('history failed', err);
        setFailed(true);
      });
    return () => abort.abort();
  }, [open, version]);
  return { file, failed };
}
