/**
 * /api/powiadomienia: a browser turns notifications on or off for one county.
 * No account: whoever knows the secret address a push service gave a browser
 * is that browser. The address is never logged.
 */
import counties from '../../wasm/powiaty-index.json';
import { countyPlaces, type Place } from '../src/model/slugs.ts';
import type { Database } from './notices';
import { browserKey, fromBase64Url, send, toBase64Url, type Vapid } from './webpush';

export const PUSH_API = '/api/powiadomienia';

export const placeOf = new Map<string, Place>(countyPlaces(counties as { teryt: string; label: string }[]).map((p) => [p.code, p]));

/** Only the push services of browsers, so that nobody can point the Worker at another server. */
const SERVICES = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

export function knownService(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1500 || !URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && SERVICES.some((s) => s.test(url.hostname));
}

export const idOf = async (endpoint: string): Promise<string> => toBase64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));

async function validKeys(keys: { p256dh?: unknown; auth?: unknown } | undefined): Promise<boolean> {
  try {
    if (typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string' || fromBase64Url(keys.auth).length !== 16) return false;
    await browserKey(keys.p256dh);
    return fromBase64Url(keys.p256dh).length === 65;
  } catch {
    return false;
  }
}

interface Body {
  subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  county?: unknown;
  /** The address this one replaces, when the browser changed it by itself. */
  old?: unknown;
  /** Send a message at once, so that the person sees that it works. */
  test?: unknown;
  endpoint?: unknown;
}

const MAX_BODY = 6_000;
const no = (status: number, error: string) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });
const yes = (body: unknown) => Response.json(body, { headers: { 'cache-control': 'no-store' } });

export interface Api {
  db: Database;
  /** Null until the key is set: then notifications are not offered at all. */
  vapid: Vapid | null;
  allowed: () => Promise<boolean>;
  fetcher?: typeof fetch;
}

export async function pushApi(request: Request, { db, vapid, allowed, fetcher }: Api, now = new Date()): Promise<Response> {
  if (request.method === 'GET') return Response.json({ key: vapid?.publicKey ?? null }, { headers: { 'cache-control': 'public, max-age=300' } });
  if (request.method !== 'POST' && request.method !== 'DELETE') return no(405, 'method_not_allowed');
  // Another site must not change anything in a visitor's name.
  if (request.headers.get('origin') !== new URL(request.url).origin) return no(403, 'other_origin');
  if (!(await allowed())) return no(429, 'too_many_requests');
  const text = await request.text();
  if (text.length > MAX_BODY) return no(413, 'too_long');
  let body: Body | null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object') return no(400, 'invalid_json');

  if (request.method === 'DELETE') {
    if (typeof body.endpoint !== 'string') return no(400, 'invalid_endpoint');
    await db.prepare('DELETE FROM subscriptions WHERE id = ?').bind(await idOf(body.endpoint)).all();
    return yes({ ok: true });
  }

  if (!vapid) return no(503, 'not_available');
  const { subscription: sub } = body;
  if (!knownService(sub?.endpoint)) return no(400, 'unknown_service');
  if (!(await validKeys(sub.keys))) return no(400, 'invalid_keys');
  const to = { endpoint: sub.endpoint, p256dh: sub.keys!.p256dh as string, auth: sub.keys!.auth as string };
  const old = typeof body.old === 'string' ? await idOf(body.old) : null;
  const county = body.county ?? (old && (await db.prepare('SELECT county FROM subscriptions WHERE id = ?').bind(old).all<{ county: string }>()).results[0]?.county);
  const place = typeof county === 'string' ? placeOf.get(county) : undefined;
  if (!place) return no(400, 'unknown_county');

  if (body.test === true) {
    const push = { text: message('Powiadomienia włączone', `${place.label}. Tak będzie wyglądać powiadomienie o ostrzeżeniu.`, place, 'test'), ttl: 300, urgency: 'high' as const };
    const sent = await send(push, to, vapid, now, fetcher);
    // An address that does not take messages is of no use to anyone.
    if (sent.is === 'gone' || sent.is === 'refused') {
      console.error(`push test: ${sent.is === 'gone' ? 'gone' : sent.why}`);
      return no(502, 'not_delivered');
    }
  }
  const id = await idOf(to.endpoint);
  await db.batch([
    ...(old && old !== id ? [db.prepare('DELETE FROM subscriptions WHERE id = ?').bind(old)] : []),
    db
      .prepare(
        `INSERT INTO subscriptions (id, endpoint, p256dh, auth, county, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, county = excluded.county`,
      )
      .bind(id, to.endpoint, to.p256dh, to.auth, place.code, now.toISOString()),
  ]);
  return yes({ ok: true, county: place.code });
}

/** Declarative Web Push: Safari shows it by itself, others through public/sw.js. */
export const message = (title: string, body: string, place: Place, tag: string): string =>
  JSON.stringify({ web_push: 8030, notification: { title, body, lang: 'pl', navigate: `https://radarek.pl/${place.slug}`, tag, silent: false } });
