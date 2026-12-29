import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { keepAssets } from './keep-assets.mjs';

/** A server with these files; anything else is a 404. */
const serve = (files) => vi.stubGlobal('fetch', async (url) => {
  const body = files[new URL(url).pathname];
  return typeof body === 'number' ? new Response('', { status: body }) : new Response(body ?? '', { status: body === undefined ? 404 : 200 });
});
const build = (...names) => {
  const out = mkdtempSync(join(tmpdir(), 'keep-'));
  mkdirSync(join(out, 'assets'));
  for (const n of names) writeFileSync(join(out, 'assets', n), 'new');
  return out;
};
const names = (out) => readdirSync(join(out, 'assets')).sort();
const list = (out) => JSON.parse(readFileSync(join(out, 'assets/wydania.json'), 'utf8'));
const pages = Object.fromEntries(['/', '/syreny', '/ukraina', '/schronienie', '/prywatnosc'].map((p) => [p, '<script src="/assets/index-aaaaaaaa.js"></script>']));
afterEach(() => vi.unstubAllGlobals());

it('a release from before the list is read from its pages', async () => {
  serve({ ...pages, '/assets/index-aaaaaaaa.js': 'old' });
  const out = build('index-bbbbbbbb.js');
  expect(await keepAssets('https://x.test', out)).toMatchObject({ releases: 1, files: 1, added: ['index-bbbbbbbb.js'] });
  expect(readFileSync(join(out, 'assets/index-aaaaaaaa.js'), 'utf8')).toBe('old');
  expect(list(out)).toEqual([['index-bbbbbbbb.js'], ['index-aaaaaaaa.js']]);
});

it('three earlier releases are kept, a shared file stays the one just built', async () => {
  const old = ['aaaaaaaa', 'cccccccc', 'dddddddd', 'eeeeeeee'].map((h) => [`index-${h}.js`, 'font-ffffffff.woff2']);
  serve({ '/assets/wydania.json': JSON.stringify(old), ...Object.fromEntries(old.flat().map((n) => [`/assets/${n}`, 'old'])) });
  const out = build('index-bbbbbbbb.js', 'font-ffffffff.woff2');
  await keepAssets('https://x.test', out);
  expect(names(out)).toEqual(['font-ffffffff.woff2', 'index-aaaaaaaa.js', 'index-bbbbbbbb.js', 'index-cccccccc.js', 'index-dddddddd.js', 'wydania.json']);
  expect(readFileSync(join(out, 'assets/font-ffffffff.woff2'), 'utf8')).toBe('new');
});

it('the same build again pushes no release out', async () => {
  serve({ '/assets/wydania.json': JSON.stringify([['index-bbbbbbbb.js'], ['index-aaaaaaaa.js']]), '/assets/index-aaaaaaaa.js': 'old' });
  const out = build('index-bbbbbbbb.js');
  await keepAssets('https://x.test', out);
  expect(list(out)).toEqual([['index-bbbbbbbb.js'], ['index-aaaaaaaa.js']]);
});

it('a file already gone is passed over, but a failing server stops the deployment', async () => {
  serve(pages);
  expect(await keepAssets('https://x.test', build('index-bbbbbbbb.js'))).toMatchObject({ releases: 1, files: 0, added: ['index-bbbbbbbb.js'] });
  serve({ '/assets/wydania.json': 500 });
  await expect(keepAssets('https://x.test', build('index-bbbbbbbb.js'))).rejects.toThrow('HTTP 500');
});
