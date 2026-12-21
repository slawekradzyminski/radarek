import { useCallback, useEffect, useRef, useState } from 'react';
import { AGE_MS, DATA_URL, FETCH_TIMEOUT_MS, LIVE, REFETCH_MS, VISIBLE_REFETCH_MS } from '../app/config';
import type { DemoData } from '../types';

/** A file the server refused, with the backend's coded error when it sent one. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly coded: string | null,
  ) {
    super(message);
  }
}

export async function readJson(url: string, init?: RequestInit): Promise<unknown> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { error?: unknown } | null;
    throw new HttpError(`${r.url}: HTTP ${r.status}`, typeof body?.error === 'string' ? body.error : null);
  }
  return r.json();
}

/** The same file: a corrected one may keep its newest check, so compare it all. */
const sameFile = (a: DemoData, b: DemoData) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The data file and the clock the followed view is aged by. In live mode the
 * clock moves every minute and the file is fetched every 5 minutes and when
 * the tab comes back. At most one request runs at a time, so an answer can
 * never arrive after a newer one; a failed request keeps the last data.
 */
export function useLiveData(initial: DemoData) {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState(() => new Date());
  const current = useRef(initial);
  const inFlight = useRef<Promise<void> | null>(null);
  const lastFetch = useRef(Date.now());

  const refetch = useCallback(() => {
    inFlight.current ??= (async () => {
      lastFetch.current = Date.now();
      try {
        const next = (await readJson(DATA_URL, { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })) as DemoData;
        // Any different file is taken, older ones too: a rollback publishes an earlier check.
        if (!sameFile(next, current.current)) {
          current.current = next;
          setData(next);
        }
      } catch (err) {
        // Keep the last data; ageing marks the source stale after stale_after_minutes.
        console.warn('IMGW refresh failed', err);
      }
    })().finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, []);

  useEffect(() => {
    if (!LIVE) return;
    // Age the view at once, then fetch when due (the answer re-renders by itself).
    const tick = (fetchAfterMs: number) => {
      setNow(new Date());
      if (!inFlight.current && Date.now() - lastFetch.current >= fetchAfterMs) void refetch();
    };
    const id = setInterval(() => tick(REFETCH_MS), AGE_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick(VISIBLE_REFETCH_MS);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refetch]);

  return { data, now };
}
