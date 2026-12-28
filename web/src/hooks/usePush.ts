import { useCallback, useEffect, useState } from 'react';
import { FETCH_TIMEOUT_MS, LIVE, PUSH_URL } from '../app/config';
import { pushSupport, type PushError, type PushSupport } from '../model/push';

/** The county of this browser's notifications: the server never tells it back. */
const KEY = 'radarek/powiadomienia';
const WORKER = '/sw.js';

const readCounty = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const keepCounty = (code: string | null) => {
  try {
    if (code) localStorage.setItem(KEY, code);
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage notifications work, and the page only forgets their county.
  }
};

const support = (): PushSupport =>
  pushSupport({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    standalone: matchMedia('(display-mode: standalone)').matches,
    api: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  });

const current = async () => (await (await navigator.serviceWorker.getRegistration(WORKER))?.pushManager.getSubscription()) ?? null;

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sameKey = (sub: PushSubscription, key: string) => {
  const [a, b] = [new Uint8Array(sub.options.applicationServerKey ?? new ArrayBuffer(0)), bytes(key)];
  return a.length === b.length && a.every((x, i) => x === b[i]);
};

async function ask(method: 'POST' | 'DELETE', body: unknown): Promise<PushError | null> {
  try {
    const r = await fetch(PUSH_URL, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (r.ok) return null;
    const { error } = (await r.json()) as { error?: string };
    return error === 'not_delivered' || error === 'too_many_requests' ? error : 'failed';
  } catch {
    return 'failed';
  }
}

export interface PushState {
  support: PushSupport;
  /** The county they are on for; null when off. */
  county: string | null;
  busy: boolean;
  error: PushError | null;
  /** Also moves them from another county. True when it worked. */
  turnOn: (county: string) => Promise<boolean>;
  turnOff: () => Promise<boolean>;
  clearError: () => void;
}

/** Null until the server says that it sends notifications at all. */
export function usePush(hasArea: (code: string) => boolean): PushState | null {
  const [key, setKey] = useState<string | null>(null);
  const [county, setCounty] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PushError | null>(null);

  useEffect(() => {
    if (!LIVE) return;
    let gone = false;
    (async () => {
      const r = await fetch(PUSH_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      const { key } = (await r.json()) as { key: string | null };
      const saved = readCounty();
      // Turned off in the browser's settings, or signed for a key we no longer have.
      const sub = key && saved && support() === 'yes' && Notification.permission === 'granted' ? await current() : null;
      if (gone) return;
      setCounty(sub && saved && hasArea(saved) && sameKey(sub, key!) ? saved : null);
      setKey(key);
    })().catch(() => {}); // The page works without them.
    return () => void (gone = true);
  }, []);

  const run = useCallback(async (what: () => Promise<PushError | null>) => {
    setBusy(true);
    setError(null);
    const failed = await what().catch((e: unknown): PushError => (console.warn('push failed', e), 'blocked'));
    setError(failed);
    setBusy(false);
    return !failed;
  }, []);

  if (!key) return null;
  return {
    support: support(),
    county,
    busy,
    error,
    clearError: () => setError(null),
    turnOn: (code) =>
      run(async () => {
        // First of all: Safari asks only right after the click.
        if ((await Notification.requestPermission()) !== 'granted') return 'denied';
        await navigator.serviceWorker.register(WORKER);
        const { pushManager } = await navigator.serviceWorker.ready;
        const old = await pushManager.getSubscription();
        if (old && !sameKey(old, key)) await old.unsubscribe();
        const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
        const failed = await ask('POST', { subscription, county: code, test: county === null });
        if (failed) {
          // Turned on for another county before: that one stays.
          if (county === null) await subscription.unsubscribe();
          return failed;
        }
        keepCounty(code);
        setCounty(code);
        return null;
      }),
    turnOff: () =>
      run(async () => {
        const sub = await current();
        // The server first: without the address nobody could delete it there.
        const failed = sub && (await ask('DELETE', { endpoint: sub.endpoint }));
        if (failed) return failed;
        await sub?.unsubscribe();
        keepCounty(null);
        setCounty(null);
        return null;
      }),
  };
}
