import { expect, it } from 'vitest';
import { articleBody, entries, readRcb } from './rcb';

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
