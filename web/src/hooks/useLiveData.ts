import { useCallback, useEffect, useRef, useState } from 'react';
import { AGE_MS, DATA_URL, LIVE } from '../app/config';
import { keepReading, linkOf, readJson, type Link } from '../app/reading';
import type { DemoData } from '../types';

/** The same file: a corrected one may keep its newest check, so compare it all. */
const sameFile = (a: DemoData, b: DemoData) => JSON.stringify(a) === JSON.stringify(b);

export interface LiveData {
  data: DemoData;
  now: Date;
  link: Link;
  /** Reads the file again at once, for a button. */
  retry: () => void;
}

/**
 * The data file and the clock the followed view is aged by. In live mode the
 * clock moves every minute and the file is asked for every minute and when
 * the tab comes back. A failed request keeps the last data; ageing marks the
 * source stale after stale_after_minutes.
 */
export function useLiveData(initial: DemoData): LiveData {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState(() => new Date());
  const [readAt, setReadAt] = useState(() => Date.now());
  const [failures, setFailures] = useState(0);
  const current = useRef(initial);
  const reading = useRef<ReturnType<typeof keepReading> | null>(null);

  useEffect(() => {
    if (!LIVE) return;
    const r = keepReading({
      read: (signal) => readJson(DATA_URL, { cache: 'no-cache', signal }) as Promise<DemoData>,
      got: (next) => {
        setReadAt(Date.now());
        setFailures(0);
        // Any different file is taken, older ones too: a rollback publishes an earlier check.
        if (sameFile(next, current.current)) return;
        current.current = next;
        setData(next);
      },
      lost: (err, n) => {
        console.warn('IMGW refresh failed', err);
        setFailures(n);
      },
      tick: () => setNow(new Date()),
      every: AGE_MS,
      skipFirst: true,
      hidden: true,
    });
    reading.current = r;
    return r.stop;
  }, []);

  const retry = useCallback(() => {
    setFailures(0);
    reading.current?.now();
  }, []);
  return { data, now, link: linkOf(now, readAt, failures), retry };
}
