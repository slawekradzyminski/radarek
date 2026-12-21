import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FEEDS } from '../../worker/feed';

it('every feed has an adapter with the same id and address', () => {
  const rust = ['imgw', 'imgw_hydro', 'gios'].map((m) => readFileSync(new URL(`../../../importer/src/${m}.rs`, import.meta.url), 'utf8'));
  const adapters = rust.map((s) => [/SOURCE_ID: &str = "([^"]+)"/.exec(s)?.[1], /FEED_URL: &str = "([^"]+)"/.exec(s)?.[1]]);
  expect(FEEDS.map((f) => [f.id, f.url])).toEqual(adapters);
});
