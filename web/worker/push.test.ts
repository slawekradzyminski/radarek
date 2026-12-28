import { beforeEach, describe, expect, it } from 'vitest';
import { d1 } from './d1.testing';
import { deliver, enqueue, noticeText, pushHealth, type Job, type Jobs } from './delivery';
import type { Notice } from './notices';
import { idOf, knownService, placeOf, pushApi } from './subscribers';
import { toBase64Url, vapidFrom, type Vapid } from './webpush';

const NOW = new Date('2026-12-28T12:00:00Z');
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
let db: ReturnType<typeof d1>;
let vapid: Vapid;
let p256dh: string;
const auth = toBase64Url(new Uint8Array(16));

beforeEach(async () => {
  db = d1();
  const { privateKey, publicKey } = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  vapid = vapidFrom(JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)), 'mailto:a@example.com');
  p256dh = toBase64Url((await crypto.subtle.exportKey('raw', publicKey)) as ArrayBuffer);
});

const address = (n: number | string) => `https://fcm.googleapis.com/fcm/send/${n}`;
const push = (status: number | ((url: string) => number)) => {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    asked.push({ url, headers: init.headers as Record<string, string> });
    return new Response(null, { status: typeof status === 'number' ? status : status(url) });
  }) as typeof fetch;
  return { asked, fetcher };
};
const call = (method: string, body?: unknown, { origin = 'https://radarek.pl', allowed = true, key = vapid as Vapid | null, status = 201 } = {}) => {
  const service = push(status);
  const request = new Request('https://radarek.pl/api/powiadomienia', { method, headers: { origin }, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return pushApi(request, { db, vapid: key, allowed: async () => allowed, fetcher: service.fetcher }, NOW).then(async (r) => ({ status: r.status, body: (await r.json()) as Record<string, unknown>, asked: service.asked }));
};
const sub = (n: number | string = 1) => ({ endpoint: address(n), keys: { p256dh, auth } });
const saved = () => db.rows('SELECT endpoint, county FROM subscriptions ORDER BY endpoint').map((r) => ({ ...r }));

describe('turning on and off', () => {
  it('gives the public key, or null while there is none', async () => {
    expect((await call('GET')).body).toEqual({ key: vapid.publicKey });
    expect((await call('GET', undefined, { key: null })).body).toEqual({ key: null });
    expect((await call('POST', { subscription: sub(), county: '1465' }, { key: null })).status).toBe(503);
  });

  it('saves once, moves to another county, and forgets', async () => {
    const first = await call('POST', { subscription: sub(), county: '1465', test: true });
    expect(first).toMatchObject({ status: 200, body: { ok: true, county: '1465' } });
    expect(first.asked).toHaveLength(1);
    expect((await call('POST', { subscription: sub(), county: '0620' })).asked).toHaveLength(0);
    expect(saved()).toEqual([{ endpoint: address(1), county: '0620' }]);
    await call('DELETE', { endpoint: address(1) });
    expect(saved()).toEqual([]);
    expect((await call('DELETE', { endpoint: address(1) })).status).toBe(200);
  });

  it('a new address of the same browser keeps its county', async () => {
    await call('POST', { subscription: sub(1), county: '0620' });
    expect((await call('POST', { subscription: sub(2), old: address(1) })).status).toBe(200);
    expect(saved()).toEqual([{ endpoint: address(2), county: '0620' }]);
    expect((await call('POST', { subscription: sub(3), old: address(9) })).body).toEqual({ error: 'unknown_county' });
  });

  it('an address that refuses the test message is not saved', async () => {
    for (const status of [410, 403]) expect((await call('POST', { subscription: sub(), county: '1465', test: true }, { status })).status).toBe(502);
    expect(saved()).toEqual([]);
  });

  it('refuses other sites, too many tries and what is not a subscription', async () => {
    const ok = { subscription: sub(), county: '1465' };
    expect((await call('POST', ok, { origin: 'https://example.com' })).status).toBe(403);
    expect((await call('DELETE', { endpoint: address(1) }, { origin: 'https://example.com' })).status).toBe(403);
    expect((await call('POST', ok, { allowed: false })).status).toBe(429);
    expect((await call('POST', '{')).body).toEqual({ error: 'invalid_json' });
    expect((await call('POST', 'null')).body).toEqual({ error: 'invalid_json' });
    expect((await call('POST', 'x'.repeat(7000))).status).toBe(413);
    expect((await call('POST', { ...ok, county: '9999' })).body).toEqual({ error: 'unknown_county' });
    expect((await call('POST', { ...ok, subscription: { ...sub(), endpoint: 'https://example.com/x' } })).body).toEqual({ error: 'unknown_service' });
    for (const keys of [{ p256dh, auth: 'AAAA' }, { p256dh: toBase64Url(new Uint8Array(65).fill(4)), auth }, { p256dh: '*', auth }, {}]) {
      expect((await call('POST', { ...ok, subscription: { ...sub(), keys } })).body).toEqual({ error: 'invalid_keys' });
    }
    expect(saved()).toEqual([]);
  });

  it('knows the push services by their whole name', () => {
    for (const ok of ['https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x', address(1)]) expect(knownService(ok)).toBe(true);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', 'https://example.com/fcm.googleapis.com', 'https://evilpush.apple.com/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'x', null]) expect(knownService(bad)).toBe(false);
  });
});

const COLUMNS = { alert: 'imgw-meteo/1', county: '1465', rank: 2, reason: 'new', source: 'imgw-meteo', title: 'Silny wiatr', issued_at: '2026-12-28T11:50:00Z', date_only: 0, valid_from: '2026-12-28T17:00:00Z', valid_until: '2026-12-29T15:00:00Z', end_assumed: 0, send: 1 } as const;
const notice = (x: Partial<Notice> = {}): Notice => ({ ...COLUMNS, ...x });
const record = async (x: Partial<Notice> = {}, at = NOW) => {
  const n = { ...notice(x), recorded_at: at.toISOString(), baseline: 0 };
  await db.prepare(`INSERT INTO notices (${Object.keys(n).join(', ')}) VALUES (${Object.keys(n).map(() => '?').join(', ')})`).bind(...Object.values(n)).all();
};
const subscribe = async (count: number, county = '1465', from = 0) => {
  const rows = await Promise.all(Array.from({ length: count }, async (_, i) => [await idOf(address(from + i)), address(from + i), p256dh, auth, county, NOW.toISOString()]));
  await db.batch(rows.map((r) => db.prepare('INSERT INTO subscriptions VALUES (?, ?, ?, ?, ?, ?)').bind(...r)));
};
function jobs() {
  const sent: (Job & { delay?: number })[] = [];
  const api: Jobs = { send: async (j, o) => void sent.push({ ...j, delay: o?.delaySeconds }), sendBatch: async (list) => void sent.push(...list.map((x) => x.body)) };
  return { sent, api };
}
const log = () => db.rows('SELECT queued, sent, gone, failed, dropped FROM push_log').map((r) => Object.values(r).join(' '));

describe('sending', () => {
  it('hands each notice over once, in parts, to its own counties', async () => {
    await subscribe(120);
    await subscribe(3, '0620', 500);
    await record();
    await record({ alert: 'rcb-alert/w', source: 'rcb-alert', rank: 1, send: 0 });
    const q = jobs();
    expect(await enqueue(db, q.api, NOW)).toBe(120);
    expect(q.sent.map((j) => j.to.length)).toEqual([50, 50, 20]);
    expect(JSON.stringify(q.sent)).not.toContain('googleapis');
    expect(await enqueue(db, q.api, later(1))).toBe(0);
    expect(log()).toEqual(['120 0 0 0 0']);
  });

  it('tries again when the queue did not take it, but not for ever', async () => {
    await subscribe(1);
    await record();
    const broken: Jobs = { send: async () => {}, sendBatch: async () => { throw new Error('queue'); } };
    await expect(enqueue(db, broken, NOW)).rejects.toThrow();
    expect(await pushHealth(db, true, later(10))).toBe('ok');
    expect(await pushHealth(db, true, later(30))).toBe('stuck');
    expect(await enqueue(db, jobs().api, later(180))).toBe(0);
    expect(await enqueue(db, jobs().api, later(10))).toBe(1);
  });

  it('forgets who is gone, and asks again only for those that failed', async () => {
    await subscribe(4);
    await record();
    const q = jobs();
    await enqueue(db, q.api, NOW);
    const [job] = q.sent.splice(0);
    const service = push((url) => ({ 0: 201, 1: 410, 2: 503, 3: 400 })[url.at(-1)!]!);
    await deliver(job, { db, jobs: q.api, vapid, fetcher: service.fetcher }, NOW);
    expect(service.asked).toHaveLength(4);
    expect(service.asked[0].headers).toMatchObject({ urgency: 'normal', ttl: '43200' });
    expect(saved().map((s) => s.endpoint)).toEqual([address(0), address(2), address(3)]);
    expect(q.sent).toEqual([{ ...job, to: [[await idOf(address(2)), '1465']], attempt: 1, delay: 60 }]);
    expect(log()).toEqual(['4 1 1 1 0']);
    // The last attempt gives up, so that the log adds up.
    await deliver({ ...q.sent.splice(0)[0], attempt: 4 }, { db, jobs: q.api, vapid, fetcher: push(503).fetcher }, later(30));
    expect(q.sent).toEqual([]);
    expect(log()).toEqual(['4 1 1 2 0']);
    expect(await pushHealth(db, true, later(180))).toBe('failing');
  });

  it('sends nothing that is over, turned off or for another county', async () => {
    await subscribe(1);
    await record({ alert: 'rcb-alert/a', source: 'rcb-alert', rank: 1, title: 'Zagrożenie atakiem z powietrza' });
    await record();
    const q = jobs();
    await enqueue(db, q.api, NOW);
    const threat = q.sent.find((j) => j.rank === 1)!;
    const wind = q.sent.find((j) => j.rank === 2)!;
    const service = push(201);
    const run = (j: Job, at: Date) => deliver(j, { db, jobs: q.api, vapid, fetcher: service.fetcher }, at);
    // Called off before it left the queue.
    await record({ alert: 'rcb-alert/a', source: 'rcb-alert', rank: 9, reason: 'end' });
    await run(threat, later(5));
    await run(wind, new Date('2026-12-29T15:00:00Z'));
    await db.prepare("UPDATE subscriptions SET county = '0620'").bind().all();
    await run(wind, NOW);
    await db.prepare('DELETE FROM subscriptions').bind().all();
    await run(wind, NOW);
    expect(service.asked).toEqual([]);
  });

  it('without a key it is off, or an outage once somebody subscribed', async () => {
    expect(await pushHealth(db, false, NOW)).toBe('off');
    await subscribe(1);
    expect(await pushHealth(db, false, NOW)).toBe('stuck');
  });

  it('a job that never came back is noticed', async () => {
    await subscribe(1);
    await record();
    await enqueue(db, jobs().api, NOW);
    expect(await pushHealth(db, true, later(60))).toBe('ok');
    expect(await pushHealth(db, true, later(130))).toBe('stuck');
  });
});

it('says what, where, whose and until when', () => {
  const place = placeOf.get('1465')!;
  const text = (x: Partial<Notice>) => Object.values(noticeText(notice(x), place)).join(' | ');
  const threat = { source: 'rcb-alert', rank: 1, title: 'Zagrożenie atakiem z powietrza', end_assumed: 1 };
  expect(text({})).toBe(`Silny wiatr, stopień 2 | ${place.label}. IMGW, wydano 28 grudnia 12:50. Obowiązuje od 28 grudnia 18:00 do 29 grudnia 16:00.`);
  expect(text({ rank: 3, reason: 'raised' })).toContain('Silny wiatr: teraz stopień 3 | ');
  expect(text(threat)).toBe(`Zagrożenie atakiem z powietrza | ${place.label}. Alert RCB: 28 grudnia 12:50.`);
  expect(text({ ...threat, rank: 9, reason: 'end' })).toBe(`Odwołano: zagrożenie atakiem z powietrza | ${place.label}. Odwołanie RCB: 28 grudnia 12:50.`);
  expect(text({ source: 'rcb-alert', rank: 1, date_only: 1 })).toContain('Alert RCB: 28 grudnia 2026.');
});
