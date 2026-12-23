/** Reading the source lists. Kept apart from the wasm so it can be tested in Node. */

export const TIMEOUT_MS = 20_000;

export type FetchInput = { body: string } | { failed: string };

/**
 * GIOŚ allows two reads an hour. The cron runs every 10 minutes, so the list is
 * read in the cycles of minutes 0-9 and 30-39. A fixed slot, not "30 minutes
 * since the last check": a cycle that saved nothing must not read again at once.
 */
const twiceAnHour = (at: Date) => Math.floor(at.getUTCMinutes() / 10) % 3 === 0;

export interface Feed {
  /** The source id in importer/src/sources.rs. */
  id: string;
  url: string;
  /** Whether the cycle at this time reads it; every cycle if not set. */
  due?: (at: Date) => boolean;
}

export const FEEDS: Feed[] = [
  { id: 'imgw-meteo', url: 'https://danepubliczne.imgw.pl/api/data/warningsmeteo' },
  { id: 'imgw-hydro', url: 'https://danepubliczne.imgw.pl/api/data/warningshydro' },
  { id: 'gios-air', url: 'https://api.gios.gov.pl/pjp-api/v1/rest/levels/getWarnings', due: twiceAnHour },
  // Read by worker/rcb.ts: a list and its articles, not one file.
  { id: 'rcb-alert', url: 'https://www.gov.pl/web/rcb/komunikaty' },
];

/**
 * One request to the feed. Only HTTP 200 counts as the full list: a 206
 * (partial content) or 204 with a valid-looking body is still rejected, so the
 * adapter keeps the last good data instead of treating every warning as gone.
 */
export async function readFeed(url: string, fetcher: typeof fetch = fetch, accept = 'application/json', limit = TIMEOUT_MS): Promise<FetchInput> {
  try {
    const r = await fetcher(url, {
      signal: AbortSignal.timeout(limit),
      headers: { accept, 'user-agent': 'radarek-importer/0.1' },
    });
    if (r.status !== 200) return { failed: `http: HTTP ${r.status}` };
    return { body: await r.text() };
  } catch (e) {
    const name = (e as Error).name;
    if (name === 'TimeoutError' || name === 'AbortError') return { failed: `timeout: no answer within ${limit / 1000} s` };
    return { failed: `network: ${(e as Error).message}` };
  }
}
