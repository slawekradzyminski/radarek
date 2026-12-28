import { expect, it } from 'vitest';
import { articleBody, copiesIn, entries, readAlerts, readRcb } from './rcb';
import type { SirenFile, SirenMessage } from './rso';

const URL = 'https://www.gov.pl/web/rcb/komunikaty';
const entry = (date: string, path: string, title = 'Alert RCB - test') =>
  `<li><div class="event"><span class="date">\n${date}\n</span></div><div class="title">\n<a href="/web/rcb/${path}"> ${title} </a></div><div class="intro">x</div></li>`;
const article = (text: string) => `<nav>menu</nav><article><div class="editor-content"><p>${text}</p></div></article><footer>x</footer>`;
const at = new Date('2026-12-21T23:30:00Z'); // already 22 December in Poland

function site(pages: Record<string, string | number>) {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url.replace('https://www.gov.pl/web/rcb/', ''));
    const p = pages[asked.at(-1)!] ?? 404;
    return typeof p === 'number' ? new Response('', { status: p }) : new Response(p);
  }) as unknown as typeof fetch;
  return { fetcher, asked };
}

it('reads the articles of the last three Polish days, over as many pages as needed', async () => {
  const { fetcher, asked } = site({
    komunikaty: entry('22.12.2026', 'a') + entry('21.12.2026', 'b'),
    'komunikaty?page=2&size=10': entry('21.12.2026', 'b') + entry('20.12.2026', 'c') + entry('19.12.2026', 'd'),
    a: article('A'),
    b: article('B'),
    c: article('C'),
  });
  const r = (await readRcb(URL, at, fetcher)) as { body: string };
  expect(asked).toEqual(['komunikaty', 'komunikaty?page=2&size=10', 'a', 'b', 'c']);
  const { articles } = JSON.parse(r.body);
  expect(articles.map((a: { path: string }) => a.path)).toEqual(['/web/rcb/a', '/web/rcb/b', '/web/rcb/c']);
  expect(articles[0]).toMatchObject({ date: '22.12.2026', title: 'Alert RCB - test', html: '<div class="editor-content"><p>A</p></div>' });
});

it('one unread article fails the whole read, so no alert seems to have been taken down', async () => {
  const { fetcher } = site({ komunikaty: entry('22.12.2026', 'a') + entry('22.12.2026', 'b') + entry('01.12.2026', 'c'), a: article('A'), b: 500 });
  expect(await readRcb(URL, at, fetcher)).toEqual({ failed: 'http: HTTP 500 (/web/rcb/b, 2 tries)' });
});

it('a page that is not the list is a failure, a list with nothing recent is not', async () => {
  expect(await readRcb(URL, at, site({ komunikaty: '<html>Przerwa techniczna</html>' }).fetcher)).toEqual({
    failed: 'invalid_response: no entries on the RCB list',
  });
  expect(await readRcb(URL, at, site({ komunikaty: entry('01.12.2026', 'c') }).fetcher)).toEqual({ body: '{"articles":[]}' });
});

it('takes titles and bodies as they are', () => {
  expect(entries(entry('22.12.2026', 'a', 'Alert RCB &quot;x&quot; &amp; y'))[0].title).toBe('Alert RCB "x" & y');
  expect(articleBody('<p>nothing</p>')).toBeNull();
});

it('slow pages together have one time limit, so the other sources are not lost', async () => {
  const slow = (() => new Promise(() => {})) as unknown as typeof fetch;
  expect(await readRcb(URL, at, slow, 20)).toEqual({ failed: 'timeout: not all pages within 0.02 s (waiting for /web/rcb/komunikaty)' });
});

/** Answers from the list in turn; null hangs until the reader gives up. */
function inTurn(...answers: (string | number | null)[]) {
  let asked = 0;
  const fetcher = ((_: string, init: RequestInit) => {
    const a = answers[asked++];
    if (a === null) return new Promise((_, fail) => init.signal!.addEventListener('abort', () => fail(init.signal!.reason)));
    return Promise.resolve(typeof a === 'number' ? new Response('', { status: a }) : new Response(a));
  }) as unknown as typeof fetch;
  return { fetcher, asked: () => asked };
}

it('asks once more for a page that hung or failed on the server', async () => {
  const list = entry('01.12.2026', 'c');
  for (const first of [null, 503]) {
    const s = inTurn(first, list);
    expect(await readRcb(URL, at, s.fetcher, 5000, 20)).toEqual({ body: '{"articles":[]}' });
    expect(s.asked()).toBe(2);
  }
});

it('names the page that hung twice, and does not repeat a request that was refused', async () => {
  const hung = inTurn(null, null);
  expect(await readRcb(URL, at, hung.fetcher, 5000, 20)).toEqual({ failed: 'timeout: no answer within 0.02 s (/web/rcb/komunikaty, 2 tries)' });
  expect(hung.asked()).toBe(2);
  const refused = inTurn(429);
  expect(await readRcb(URL, at, refused.fetcher)).toEqual({ failed: 'http: HTTP 429 (/web/rcb/komunikaty)' });
  expect(refused.asked()).toBe(1);
});

it('an article from before yesterday is not asked for again when we have it', async () => {
  const { fetcher, asked } = site({ komunikaty: entry('21.12.2026', 'b') + entry('20.12.2026', 'c') + entry('19.12.2026', 'd'), b: article('B') });
  const kept = { date: '20.12.2026', path: '/web/rcb/c', title: 'Alert RCB - test', html: 'C' };
  const r = (await readRcb(URL, at, fetcher, undefined, undefined, [kept])) as { body: string };
  expect(asked).toEqual(['komunikaty', 'b']);
  expect(JSON.parse(r.body).articles[1]).toEqual(kept);
});

/** Some caches of gov.pl say 404 for a while about an article that is on the list. */
it('asks again for a listed article that is not found', async () => {
  const s = inTurn(entry('22.12.2026', 'a') + entry('01.12.2026', 'c'), 404, 404, article('A'));
  const r = (await readRcb(URL, at, s.fetcher)) as { body: string };
  expect(JSON.parse(r.body).articles).toHaveLength(1);
  expect(s.asked()).toBe(4);
});

it('asks for the article under its other addresses, and never takes the home page for it', async () => {
  const redirects: unknown[] = [];
  const asked: string[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    asked.push(url.replace('https://www.gov.pl/web/rcb/', ''));
    redirects.push(init.redirect);
    if (asked.length === 1) return new Response(entry('22.12.2026', 'a') + entry('01.12.2026', 'c'));
    return url.endsWith('/a/') ? new Response(article('A')) : new Response('', { status: 301, headers: { location: '/' } });
  }) as unknown as typeof fetch;
  const r = (await readRcb(URL, at, fetcher)) as { body: string };
  expect(JSON.parse(r.body).articles[0]).toMatchObject({ path: '/web/rcb/a', html: '<div class="editor-content"><p>A</p></div>' });
  expect(asked).toEqual(['komunikaty', 'a', 'a/']);
  expect(redirects).toEqual([undefined, 'manual', 'manual']);
});

it('one article not found does not hold back the others: ours stays, one never read is named', async () => {
  const list = ['new', 'a', 'b'].map((x) => entry('22.12.2026', x)).join('') + entry('01.12.2026', 'c');
  const kept = { date: '22.12.2026', path: '/web/rcb/a', title: 'Alert RCB - test', html: 'A before' };
  const { fetcher } = site({ komunikaty: list, b: article('B') });
  const r = (await readRcb(URL, at, fetcher, undefined, undefined, [kept])) as { body: string };
  const { articles, failed } = JSON.parse(r.body);
  expect(articles.map((x: { path: string }) => x.path)).toEqual(['/web/rcb/a', '/web/rcb/b']);
  expect(articles[0]).toEqual(kept);
  expect(failed).toBe('http: HTTP 404 (/web/rcb/new, 5 tries)');
  // The check is then a failed one, with the articles that were read.
  const out = await readAlerts(JSON.stringify({ articles: [kept], rso: [] }), Promise.resolve({ since: '', last_check: '', last_success: null, last_error: null, messages: [] }), at, async () => r);
  expect(JSON.parse((out.input as { body: string }).body)).toMatchObject({ articles, failed });
  expect(out.changed).toBe(true);
});

const message = (id: string, more: Partial<SirenMessage> = {}): SirenMessage => ({
  id, kind: 'threat', title: 'ALERT RCB - ROZPOCZĘCIE', text: 'x', from: '2026-12-21T20:00:00.000Z', to: '2026-12-21T22:59:00.000Z', published: '2026-12-21T20:02:00.000Z', voivodeships: ['06'], ...more,
});
const file = (...messages: SirenMessage[]): SirenFile => ({ since: '', last_check: '', last_success: '', last_error: null, messages });

it('takes from RSO only recent copies of Alert RCB', () => {
  const list = file(
    message('1'),
    message('2', { title: 'Alert RCB', kind: 'end', gone_at: '2026-12-21T21:00:00.000Z' }),
    message('3', { title: 'Zagrożenie atakiem z powietrza' }),
    message('4', { kind: 'drill' }),
    message('5', { published: '2026-12-19T12:00:00.000Z' }),
    message('6', { title: 'uwaga uwagaALERT RCB - Alarm POWIETRZNY' }),
    message('7', { title: 'Alert-RCB ZAGROŻENIE Z POWIETRZA' }),
    message('8', { title: 'Uwaga', text: 'na terenie województwa wysłano Alert RCB o treści:' }),
  );
  expect(copiesIn(list, at).map((m) => [m.id, m.gone_at])).toEqual([['1', null], ['2', '2026-12-21T21:00:00.000Z'], ['6', null], ['7', null], ['8', null]]);
});

it('RCB and RSO are one reading, and only a difference counts as a change', async () => {
  const rcb = async () => ({ body: '{"articles":[]}' });
  const first = await readAlerts(null, Promise.resolve(file(message('1'))), at, rcb);
  expect(first.changed).toBe(true);
  expect((await readAlerts(first.keep, Promise.resolve(file(message('1'))), at, rcb)).changed).toBe(false);
  expect((await readAlerts(first.keep, Promise.resolve(file(message('1'), message('2'))), at, rcb)).changed).toBe(true);
});

it('gov.pl down does not hold back RSO; RSO without a file fails the reading', async () => {
  const kept = { date: '21.12.2026', path: '/web/rcb/a', title: 'Alert RCB', html: 'A' };
  const before = JSON.stringify({ articles: [kept], rso: [] });
  const down = async () => ({ failed: 'http: HTTP 503' });
  const r = await readAlerts(before, Promise.resolve(file(message('1'))), at, down);
  expect(r.changed).toBe(true);
  expect(JSON.parse((r.input as { body: string }).body)).toMatchObject({ articles: [kept], rso: [{ id: '1' }], failed: 'http: HTTP 503' });
  expect(await readAlerts(null, Promise.resolve(file()), at, down)).toMatchObject({ input: { failed: 'http: HTTP 503' }, changed: false });
  expect(await readAlerts(before, Promise.reject(new Error('KV')), at, down)).toMatchObject({ input: { failed: 'rso: KV' }, changed: false });
});
