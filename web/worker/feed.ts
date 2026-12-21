/** Reading the IMGW list. Kept apart from the wasm so it can be tested in Node. */

export const FEED = 'https://danepubliczne.imgw.pl/api/data/warningsmeteo';
export const HYDRO_FEED = 'https://danepubliczne.imgw.pl/api/data/warningshydro';
export const TIMEOUT_MS = 20_000;

export type FetchInput = { body: string } | { failed: string };

/**
 * One request to the feed. Only HTTP 200 counts as the full list: a 206
 * (partial content) or 204 with a valid-looking body is still rejected, so the
 * adapter keeps the last good data instead of treating every warning as gone.
 */
export async function readFeed(fetcher: typeof fetch = fetch, url = FEED): Promise<FetchInput> {
  try {
    const r = await fetcher(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json', 'user-agent': 'radarek-importer/0.1' },
    });
    if (r.status !== 200) return { failed: `http: HTTP ${r.status}` };
    return { body: await r.text() };
  } catch (e) {
    const name = (e as Error).name;
    if (name === 'TimeoutError' || name === 'AbortError') return { failed: `timeout: no answer within ${TIMEOUT_MS / 1000} s` };
    return { failed: `network: ${(e as Error).message}` };
  }
}
