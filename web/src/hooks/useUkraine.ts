import { useEffect, useState } from 'react';
import { FETCH_TIMEOUT_MS, UKRAINE_URL } from '../app/config';
import type { UaFile } from '../model/ukraine';

export interface UkraineData {
  file: UaFile | null;
  failed: boolean;
  /** The server's time: a visitor's clock a few minutes off would age the data wrongly. */
  now: Date;
}

/**
 * The alarms in Ukraine, read every `every` ms while the tab is visible and
 * they can be shown. A failed read keeps the last file, which then goes out of date.
 */
export function useUkraine(on: boolean, every: number): UkraineData {
  const [state, setState] = useState<UkraineData>(() => ({ file: null, failed: false, now: new Date() }));
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    let ahead = 0;
    let busy = false;
    const read = async () => {
      setState((s) => ({ ...s, now: new Date(Date.now() + ahead) }));
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const r = await fetch(UKRAINE_URL, { cache: 'no-store', signal: AbortSignal.any([stop.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const file = (await r.json()) as UaFile;
        const date = Date.parse(r.headers.get('date') ?? '');
        if (!Number.isNaN(date)) ahead = date - Date.now();
        setState({ file, failed: false, now: new Date(Date.now() + ahead) });
      } catch (err) {
        if (stop.signal.aborted) return;
        console.warn('alarms in Ukraine failed', err);
        setState((s) => ({ ...s, failed: true }));
      } finally {
        busy = false;
      }
    };
    void read();
    const id = setInterval(read, every);
    document.addEventListener('visibilitychange', read);
    return () => {
      stop.abort();
      clearInterval(id);
      document.removeEventListener('visibilitychange', read);
    };
  }, [on, every]);
  return state;
}
