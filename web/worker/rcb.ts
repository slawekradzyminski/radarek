/**
 * Alert RCB has no API, only a list of articles with ten on a page. This reads
 * the list and the articles of the last three days; what they mean is decided
 * in importer/src/rcb.rs.
 */
import { readFeed, TIMEOUT_MS, type FetchInput } from './feed.ts';

const SITE = 'https://www.gov.pl';
/** Today and the two days before: a message about tomorrow is then still listed. */
const DAYS = 3;
const MAX_PAGES = 4;

interface Entry {
  date: string;
  path: string;
  title: string;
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

function oldestDay(at: Date): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(at);
  return new Date(Date.parse(today) - (DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * All of it or a failure: a list with an article missing would look as if RCB
 * had taken an alert down.
 */
async function readAll(url: string, at: Date, fetcher: typeof fetch): Promise<FetchInput> {
  const oldest = oldestDay(at);
  const recent: Entry[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await readFeed(page === 1 ? url : `${url}?page=${page}&size=10`, fetcher, 'text/html');
    if ('failed' in r) return r;
    const listed = entries(r.body);
    // The page changed its layout, or is not the list.
    if (!listed.length) return { failed: 'invalid_response: no entries on the RCB list' };
    // An entry moves to the next page when a new one comes in between the reads.
    recent.push(...listed.filter((e) => iso(e.date) >= oldest && !recent.some((x) => x.path === e.path)));
    if (listed.some((e) => iso(e.date) < oldest)) break;
    if (page === MAX_PAGES) return { failed: `invalid_response: more than ${MAX_PAGES} pages of recent RCB entries` };
  }
  const articles = [];
  // A few at a time, to be gentle to gov.pl and within the Worker's connection limit.
  for (let i = 0; i < recent.length; i += 4) {
    const part = await Promise.all(recent.slice(i, i + 4).map(async (e) => ({ e, r: await readFeed(SITE + e.path, fetcher, 'text/html') })));
    for (const { e, r } of part) {
      if ('failed' in r) return r;
      articles.push({ ...e, html: articleBody(r.body) ?? '' });
    }
  }
  return { body: JSON.stringify({ articles }) };
}

/**
 * One time limit for all the pages together. Several slow ones in a row would
 * otherwise outlast the cycle (MAX_CYCLE_MS) and lose the other sources too.
 */
export async function readRcb(url: string, at: Date, fetcher: typeof fetch = fetch, limit = TIMEOUT_MS): Promise<FetchInput> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const late = new Promise<FetchInput>((done) => {
    timer = setTimeout(() => done({ failed: `timeout: no answer within ${limit / 1000} s` }), limit);
  });
  try {
    return await Promise.race([readAll(url, at, fetcher), late]);
  } finally {
    clearTimeout(timer);
  }
}
