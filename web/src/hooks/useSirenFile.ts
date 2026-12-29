import { useCallback, useEffect, useRef, useState } from 'react';
import { AGE_MS, SIRENS_URL } from '../app/config';
import { keepReading, readJson } from '../app/reading';
import type { SirenFile } from '../model/sirens';

interface State {
  file: SirenFile | null;
  failed: boolean;
  /** Failed reads in a row. */
  failures: number;
  /** When our server last answered. */
  readAt: number;
}

/**
 * The voivodes' messages, read every minute, as the Worker does: a new one does
 * not change the data file. A new data file is a reason to read at once.
 */
export function useSirenFile(version: string): State & { retry: () => void } {
  const [state, setState] = useState<State>({ file: null, failed: false, failures: 0, readAt: 0 });
  const reading = useRef<ReturnType<typeof keepReading> | null>(null);
  useEffect(() => {
    const r = keepReading({
      read: (signal) => readJson(SIRENS_URL, { cache: 'no-store', signal }) as Promise<SirenFile>,
      got: (file) => setState({ file, failed: false, failures: 0, readAt: Date.now() }),
      lost: (err, failures) => {
        console.warn('sirens failed', err);
        // The last file stays; its age says how old it is.
        setState((s) => ({ ...s, failed: true, failures }));
      },
      every: AGE_MS,
    });
    reading.current = r;
    return r.stop;
  }, [version]);
  const retry = useCallback(() => {
    setState((s) => ({ ...s, failures: 0 }));
    reading.current?.now();
  }, []);
  return { ...state, retry };
}
