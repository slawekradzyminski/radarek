/**
 * Alert RCB has no API, only a list of articles with ten on a page. This reads
 * the list and the articles of the last three days; what they mean is decided
 * in importer/src/rcb.rs.
 */
import { readFeed, TIMEOUT_MS, type FetchInput } from './feed.ts';
import type { SirenFile, SirenMessage } from './rso.ts';

const SITE = 'https://www.gov.pl';
/** Today and the two days before: a message about tomorrow is then still listed. */
const DAYS = 3;
const MAX_PAGES = 4;
/** gov.pl answers in under a second; a page that hangs leaves time for a second try. */
const PAGE_TIMEOUT_MS = 6_000;
/** Worth asking again at once. Not other statuses: 429 means we already ask too often. */
const PASSING = /^(timeout|network|http: HTTP 5\d\d)/;

/**
 * gov.pl answers from several caches, each with its own copy. On 28.12.2026
 * some of them remembered for hours that an article was not there (a redirect
 * to the home page, or 404), though it was on the list. A connection stays with
 * one cache, so asking for the same address again gives the same answer. The
 * same article written otherwise is remembered apart; other parameters are not.
 */
const NOT_FOUND = /^http: HTTP (30[1278]|404)/;
const WRITTEN = ['', '/', '?show-bip=true', '/', ''];
const NOT_FOUND_PAUSE_MS = 250;

interface Entry {
  date: string;
  path: string;
  title: string;
}

export interface Article extends Entry {
  html: string;
}

const ENTRY = /<span class="date">\s*(\d{2}\.\d{2}\.\d{4})\s*<\/span>[\s\S]*?<div class="title">\s*<a href="(\/web\/rcb\/[^"]+)">([\s\S]*?)<\/a>/g;

const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();

export function entries(html: string): Entry[] {
  return [...html.matchAll(ENTRY)].map(([, date, path, title]) => ({ date, path, title: unescape(title) }));
}

/** The article's own text, without the page around it. */
export function articleBody(html: string): string | null {
  const from = html.indexOf('<div class="editor-content">');
  const to = html.indexOf('</article>', from);
  return from < 0 || to < 0 ? null : html.slice(from, to);
}

/** "21.12.2026" → "2026-12-21" */
const iso = (date: string) => date.split('.').reverse().join('-');

const polishDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(at);
const daysBefore = (at: Date, days: number) => new Date(Date.parse(polishDay(at)) - days * 86_400_000).toISOString().slice(0, 10);

type ReadPage = (url: string, listed?: boolean) => Promise<FetchInput>;

/**
 * The list or a failure. An article that cannot be read is the copy we had, or
 * is left out when we never had it, and `failed` says so: the others are still
 * taken, and the check of RCB counts as failed. Without the articles read
 * before (`kept` is null) one unread fails it all, as it would look as if RCB
 * had taken an alert down.
 */
async function readAll(url: string, at: Date, read: ReadPage, kept: Article[] | null, all: boolean): Promise<FetchInput> {
  const oldest = daysBefore(at, DAYS - 1);
  const recent: Entry[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await read(page === 1 ? url : `${url}?page=${page}&size=10`);
    if ('failed' in r) return r;
    const listed = entries(r.body);
    // The page changed its layout, or is not the list.
    if (!listed.length) return { failed: 'invalid_response: no entries on the RCB list' };
    // An entry moves to the next page when a new one comes in between the reads.
    recent.push(...listed.filter((e) => iso(e.date) >= oldest && !recent.some((x) => x.path === e.path)));
    if (listed.some((e) => iso(e.date) < oldest)) break;
    if (page === MAX_PAGES) return { failed: `invalid_response: more than ${MAX_PAGES} pages of recent RCB entries` };
  }
  // An article gets new messages on its own day and in the night after it.
  const done = (e: Entry) => (!all && iso(e.date) < daysBefore(at, 1) ? kept?.find((x) => x.path === e.path && x.title === e.title) : undefined);
  const articles: Article[] = [];
  let failed: string | undefined;
  // A few at a time, to be gentle to gov.pl and within the Worker's connection limit.
  for (let i = 0; i < recent.length; i += 4) {
    const part = await Promise.all(recent.slice(i, i + 4).map(async (e) => {
      const old = done(e);
      return { e, r: old ?? (await read(SITE + e.path, true)) };
    }));
    for (const { e, r } of part) {
      if ('failed' in r) {
        if (!kept) return r;
        failed ??= r.failed;
        const copy = kept.find((x) => x.path === e.path);
        if (copy) articles.push(copy);
        continue;
      }
      articles.push({ ...e, html: 'html' in r ? r.html : (articleBody(r.body) ?? '') });
    }
  }
  return { body: JSON.stringify({ articles, failed }) };
}

/**
 * One time limit for all the pages together. Several slow ones in a row would
 * otherwise outlast the cycle (MAX_CYCLE_MS) and lose the other sources too.
 * `all`: every article again, also those from before yesterday.
 */
export async function readRcb(url: string, at: Date, fetcher: typeof fetch = fetch, limit = TIMEOUT_MS, pageLimit = PAGE_TIMEOUT_MS, kept: Article[] | null = null, all = false): Promise<FetchInput> {
  /** Pages asked for and not answered yet, to name them when the time runs out. */
  const waiting = new Set<string>();
  let over = false;
  const read: ReadPage = async (page, listed = false) => {
    const name = page.replace(SITE, '');
    waiting.add(name);
    let tries = 1;
    // Followed, the redirect would give the home page in place of the article.
    const get: typeof fetch = listed ? (input, init) => fetcher(input, { ...init, redirect: 'manual' }) : fetcher;
    let r = await readFeed(page, get, 'text/html', pageLimit);
    if ('failed' in r && PASSING.test(r.failed) && !over) {
      tries = 2;
      r = await readFeed(page, get, 'text/html', pageLimit);
    }
    while (listed && 'failed' in r && NOT_FOUND.test(r.failed) && tries < WRITTEN.length && !over) {
      await new Promise((go) => setTimeout(go, NOT_FOUND_PAUSE_MS));
      r = await readFeed(page + WRITTEN[tries++], get, 'text/html', pageLimit);
    }
    waiting.delete(name);
    return 'failed' in r ? { failed: `${r.failed} (${name}${tries > 1 ? `, ${tries} tries` : ''})` } : r;
  };
  let timer: ReturnType<typeof setTimeout> | null = null;
  const late = new Promise<FetchInput>((done) => {
    timer = setTimeout(() => {
      over = true;
      done({ failed: `timeout: not all pages within ${limit / 1000} s (waiting for ${[...waiting].join(', ')})` });
    }, limit);
  });
  try {
    return await Promise.race([readAll(url, at, read, kept, all), late]);
  } finally {
    over = true;
    clearTimeout(timer);
  }
}

// ---------- with the copies in RSO ----------

/** The alerts as last taken by the adapter, to tell whether anything changed. */
export const RCB_KEY = 'rcb/read';

/** The fields of a voivode's message that importer/src/rcb.rs reads. */
interface Copy {
  id: string;
  text: string;
  from: string;
  to: string;
  published: string;
  gone_at: string | null;
  voivodeships: string[];
}

/** "Alert RCB", "uwagaALERT RCB - …", "Alert-RCB …", or a letter that says one was sent. */
const isCopyOfRcb = (m: SirenMessage) => /alert[\s\u2013-]*rcb/i.test(m.title) || /wys(ł|l)ano\s+alert[\s\u2013-]*rcb/i.test(m.text);

/** The voivodes repeat Alert RCB in RSO, often sooner than the article comes. */
export function copiesIn(file: SirenFile, at: Date): Copy[] {
  const oldest = daysBefore(at, DAYS - 1);
  return file.messages
    .filter((m) => isCopyOfRcb(m) && (m.kind === 'threat' || m.kind === 'end') && polishDay(new Date(m.published)) >= oldest)
    .map(({ id, text, from, to, published, gone_at, voivodeships }) => ({ id, text, from, to, published, gone_at: gone_at ?? null, voivodeships }));
}

export interface AlertsRead {
  input: FetchInput;
  /** What to keep under RCB_KEY once the adapter took it. */
  keep: string;
  changed: boolean;
}

/**
 * RCB and RSO as one reading. When gov.pl does not answer, its last articles go
 * with the new messages of RSO and the failure is still reported. The messages
 * must come from a file: without it an alert known only from RSO would look
 * taken down, so that fails the reading.
 */
export async function readAlerts(
  before: string | null,
  sirens: Promise<SirenFile>,
  at: Date,
  read: (kept: Article[] | null) => Promise<FetchInput>,
): Promise<AlertsRead> {
  const last: { articles: Article[]; rso: Copy[] } | null = before ? JSON.parse(before) : null;
  const [rcb, file] = await Promise.all([read(last?.articles ?? null), sirens.catch((e: unknown) => ({ failed: `rso: ${(e as Error).message}` }))]);
  if ('failed' in file) return { input: { failed: file.failed }, keep: before ?? '', changed: false };
  if ('failed' in rcb && !last) return { input: rcb, keep: '', changed: false };
  const { articles, failed }: { articles: Article[]; failed?: string } = 'failed' in rcb ? { articles: last!.articles, failed: rcb.failed } : JSON.parse(rcb.body);
  const rso = copiesIn(file, at);
  const keep = JSON.stringify({ articles, rso });
  return { input: { body: JSON.stringify({ articles, rso, failed: failed ?? null }) }, keep, changed: keep !== before };
}
