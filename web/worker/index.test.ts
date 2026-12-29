import { expect, it } from 'vitest';
import worker from './index';
import { VIEW_KEY } from './refresh';

const AT = '2026-12-21T15:30:00Z';
const env = (view: string | null) =>
  ({
    RADAREK: { getWithMetadata: async (key: string) => ({ value: key === VIEW_KEY ? view : null, metadata: view && { at: AT } }), get: async () => null },
    ASSETS: { fetch: async () => new Response('page') },
  }) as unknown as Parameters<typeof worker.fetch>[1];
const ask = (path: string, headers: Record<string, string> = {}, view: string | null = '{"a":1}') => worker.fetch(new Request(`https://radarek.pl${path}`, { headers }), env(view));

it('says "not changed" only to a page that has this very version', async () => {
  const first = await ask('/data/imgw.json');
  expect([first.status, await first.text()]).toEqual([200, '{"a":1}']);
  const etag = first.headers.get('etag')!;
  expect(etag).toContain(AT);
  expect((await ask('/data/imgw.json', { 'if-none-match': etag })).status).toBe(304);
  const older = await ask('/data/imgw.json', { 'if-none-match': 'W/"2026-12-21T15:20:00Z"' });
  expect([older.status, await older.text()]).toEqual([200, '{"a":1}']);
});

it('a file not read yet is an error no browser keeps, never an empty answer', async () => {
  for (const file of ['imgw', 'history', 'syreny', 'wodowskazy', 'pozary', 'alarmy-ua']) {
    const r = await ask(`/data/${file}.json`, {}, null);
    expect([r.status, r.headers.get('cache-control')], file).toEqual([503, 'no-store']);
    expect(((await r.json()) as { error: string }).error, file).toMatch(/^no_data_yet/);
  }
});
