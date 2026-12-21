import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FEEDS } from '../../worker/feed';

const rust = (file: string) => readFileSync(new URL(`../../../importer/src/${file}.rs`, import.meta.url), 'utf8');

it('the Worker reads exactly the sources of the Rust registry, with the same id and address', () => {
  // The registry itself, not a list of modules: an entry removed there must fail here.
  const modules = [...rust('sources').matchAll(/\bid: (\w+)::SOURCE_ID/g)].map((m) => m[1]);
  expect(modules.length).toBeGreaterThan(0);
  const adapters = modules.map((m) => [/SOURCE_ID: &str = "([^"]+)"/.exec(rust(m))?.[1], /FEED_URL: &str = "([^"]+)"/.exec(rust(m))?.[1]]);
  expect(FEEDS.map((f) => [f.id, f.url])).toEqual(adapters);
});
