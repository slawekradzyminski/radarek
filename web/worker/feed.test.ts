import { describe, expect, it } from 'vitest';
import { readFeed } from './feed';

const URL = 'https://example.test/list';
const answer = (status: number, body: string | null) => (async () => new Response(body, { status })) as typeof fetch;

describe('review 2: only HTTP 200 is the full IMGW list', () => {
  it('rejects a partial 206 answer even when its body is a valid empty list', async () => {
    expect(await readFeed(URL, answer(206, '[]'))).toEqual({ failed: 'http: HTTP 206' });
  });
  it('rejects 204 and 500', async () => {
    expect(await readFeed(URL, answer(204, null))).toEqual({ failed: 'http: HTTP 204' });
    expect(await readFeed(URL, answer(500, 'oops'))).toEqual({ failed: 'http: HTTP 500' });
  });
  it('still accepts an empty list with 200', async () => {
    expect(await readFeed(URL, answer(200, '[]'))).toEqual({ body: '[]' });
  });
  it('reports a network error', async () => {
    const broken = (async () => {
      throw new TypeError('offline');
    }) as typeof fetch;
    expect(await readFeed(URL, broken)).toEqual({ failed: 'network: offline' });
  });
});
