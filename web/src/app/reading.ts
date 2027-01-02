// How the pages read their files. A phone that wakes often has no network for a
// few seconds, and a request sent before it slept may never end.
import { ANSWER_MS, BEHIND_MS, FETCH_TIMEOUT_MS, RETRY_MS, VISIBLE_REFETCH_MS } from './config';

/** A file the server refused, with the backend's coded error when it sent one. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly coded: string | null,
  ) {
    super(message);
  }
}

/** `answered`: called when the answer begins, before the whole file is here. */
export async function readJson(url: string, init?: RequestInit, answered?: (r: Response) => void): Promise<unknown> {
  const r = await fetch(url, init);
  answered?.(r);
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { error?: unknown } | null;
    throw new HttpError(`${r.url}: HTTP ${r.status}`, typeof body?.error === 'string' ? body.error : null);
  }
  return r.json();
}

const timed = (signal?: AbortSignal) => AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(FETCH_TIMEOUT_MS)]);

/** Gives up early on a silent connection, but not on a file that comes slowly. */
export async function readAnswered(url: string, init: RequestInit = {}, answered?: (r: Response) => void): Promise<unknown> {
  const silent = new AbortController();
  const id = setTimeout(() => silent.abort(), ANSWER_MS);
  try {
    return await readJson(url, { ...init, signal: AbortSignal.any([timed(init.signal ?? undefined), silent.signal]) }, (r) => {
      clearTimeout(id);
      answered?.(r);
    });
  } finally {
    clearTimeout(id);
  }
}

/** A file read once: asked for again within seconds when no answer came. A refusal is an answer. */
export async function readPatiently(url: string, signal?: AbortSignal): Promise<unknown> {
  for (const wait of RETRY_MS) {
    try {
      return await readAnswered(url, { signal });
    } catch (err) {
      if (err instanceof HttpError || signal?.aborted) throw err;
      await new Promise((go) => setTimeout(go, wait));
      signal?.throwIfAborted();
    }
  }
  return readJson(url, { signal: timed(signal) });
}

/** Calls back when the page is seen again or the network returns; gives the clean-up. */
export function onReturn(back: () => void): () => void {
  const seen = () => {
    if (document.visibilityState === 'visible') back();
  };
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('pageshow', seen);
  window.addEventListener('online', seen);
  return () => {
    document.removeEventListener('visibilitychange', seen);
    window.removeEventListener('pageshow', seen);
    window.removeEventListener('online', seen);
  };
}

interface Reading<T> {
  /** `failures`: how many in a row came before. */
  read: (signal: AbortSignal, failures: number) => Promise<T>;
  got: (answer: T) => void;
  /** `failures`: how many in a row. */
  lost: (err: unknown, failures: number) => void;
  /** Before each read, also one that is not due: the time has moved. */
  tick?: () => void;
  every: number;
  /** The page has just read the file: wait for the next turn. */
  skipFirst?: boolean;
  /** Also while the tab is hidden. */
  hidden?: boolean;
}

/**
 * Reads a file again and again: every `every` ms, at once when the page is seen
 * again, and a few times within seconds after a failure. A new request ends the
 * one before, so an old answer never comes after a newer one.
 */
export function keepReading<T>({ read, got, lost, tick, every, skipFirst, hidden }: Reading<T>) {
  let mine: AbortController | null = null;
  let started = Date.now();
  let failures = 0;
  let again: ReturnType<typeof setTimeout> | undefined;
  const seen = () => hidden || document.visibilityState === 'visible';

  const run = async () => {
    clearTimeout(again);
    mine?.abort();
    const me = (mine = new AbortController());
    started = Date.now();
    try {
      const answer = await read(timed(me.signal), failures);
      if (mine !== me) return;
      failures = 0;
      got(answer);
    } catch (err) {
      if (mine !== me) return;
      const wait = RETRY_MS[failures++];
      if (wait && document.visibilityState === 'visible') again = setTimeout(run, wait);
      lost(err, failures);
    }
    mine = null;
  };
  /** At once, for a button. */
  const now = () => {
    failures = 0;
    tick?.();
    void run();
  };

  // A little less than `every`: timers drift.
  const id = setInterval(() => {
    tick?.();
    if (!mine && seen() && Date.now() - started >= every * 0.8) void run();
  }, every);
  const unwatch = onReturn(() => {
    // A request from before the sleep may never end, and one that failed in the background says nothing.
    if (Date.now() - started >= VISIBLE_REFETCH_MS || (failures && !mine)) now();
    else tick?.();
  });
  // Also in a tab opened in the background: the file is there when somebody looks.
  if (!skipFirst) void run();
  return {
    now,
    stop() {
      clearInterval(id);
      clearTimeout(again);
      unwatch();
      mine?.abort();
      mine = null;
    },
  };
}

/**
 * Whether the page keeps up with our server. `reading`: it slept and the new
 * file is on its way; `failed`: it tries, and the file does not come.
 */
export type Link = 'ok' | 'reading' | 'failed';

/** One lost request on a phone that wakes is usual; two are told. */
export const linkOf = (now: Date, readAt: number, failures: number): Link =>
  now.getTime() - readAt <= BEHIND_MS ? 'ok' : failures > 1 ? 'failed' : 'reading';

/** The page's files are here, so the retries in the head of the page stop, and next time start anew. */
export function pageLoaded() {
  (window as Window & { radarekStarted?: boolean }).radarekStarted = true;
  try {
    sessionStorage.removeItem('reload');
  } catch {
    // Storage may be off: then the retries were not counted either.
  }
}

/** The page as the server gives it now, or null without an answer. */
export const servedPage = () =>
  fetch(location.pathname + location.search, { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    .then((r) => (r.ok ? r.text() : null))
    .catch(() => null);

/** Loads the page again after `wait`, but never into the browser's own error page, which would stay. */
export function reloadOnceServed(wait: number) {
  setTimeout(async () => {
    if (await servedPage()) location.reload();
    else reloadOnceServed(60_000);
  }, wait);
}

/** For a page that could not start: once it is seen again or the network returns, and every minute, it tries anew. */
export function reloadOnReturn() {
  reloadOnceServed(60_000);
  // Not at `pageshow`, which also ends the first load.
  window.addEventListener('online', () => location.reload());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && location.reload());
}
