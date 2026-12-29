import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deploy, waitForFiles } from './deploy.mjs';

const NAMES = ['index', 'syreny', 'ukraina', 'schronienie', 'prywatnosc'].map((n) => `${n}.html`);
const pagesOf = (file) => Object.fromEntries(NAMES.map((n) => [n, `<script>if (src.indexOf('/assets/') < 0) return; el.innerHTML = '<p id="late">';</script><script src="/assets/${file}"></script>`]));
const [OLD, NEW] = ['index-aaaaaaaa.js', 'index-bbbbbbbb.js'];
let out;
let sent;
let steps;
let lists;
const serve = (files) => vi.stubGlobal('fetch', async (url) => {
  const body = files[new URL(url).pathname];
  return typeof body === 'number' ? new Response('', { status: body }) : new Response(body ?? '', { status: body === undefined ? 404 : 200 });
});
const live = { '/assets/wydania.json': JSON.stringify([[OLD]]), '/assets/strony.json': JSON.stringify(pagesOf(OLD)), [`/assets/${OLD}`]: 'old' };
const page = () => readFileSync(join(out, 'index.html'), 'utf8');
/** What goes out: the page, and whether the pages beside it are the same. */
const send = () => {
  steps.push('send');
  sent.push(page());
  lists.push(JSON.parse(readFileSync(join(out, 'assets/wydania.json'), 'utf8')));
  expect(JSON.parse(readFileSync(join(out, 'assets/strony.json'), 'utf8'))['index.html']).toBe(page());
};
const wait = async (_url, files) => void steps.push(files.join());
const run = (over = {}) => deploy('https://x.test', out, { send, wait, log: () => {}, ...over });

beforeEach(() => {
  [sent, steps, lists] = [[], [], []];
  out = mkdtempSync(join(tmpdir(), 'deploy-'));
  mkdirSync(join(out, 'assets'));
  writeFileSync(join(out, 'assets', NEW), 'new');
  for (const [n, html] of Object.entries(pagesOf(NEW))) writeFileSync(join(out, n), html);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('the new files go out with the old pages, and the new pages after them', async () => {
  serve(live);
  await run();
  expect(steps).toEqual(['send', `assets/${NEW}`, 'send']);
  expect(sent).toEqual([pagesOf(OLD)['index.html'], pagesOf(NEW)['index.html']]);
  // A deployment that stops after the first step waits for the files again when repeated.
  expect(lists).toEqual([[[OLD]], [[NEW], [OLD]]]);
});

it('without new files, or without the live pages, it is one step', async () => {
  serve({ ...live, '/assets/wydania.json': JSON.stringify([[NEW], [OLD]]) });
  await run();
  serve({ ...live, '/assets/strony.json': undefined });
  await run();
  rmSync(join(out, 'assets', OLD));
  // Pages whose files are gone would go out broken.
  serve({ ...live, [`/assets/${OLD}`]: undefined });
  await run();
  expect(sent).toEqual(Array(3).fill(pagesOf(NEW)['index.html']));
});

it('files that do not arrive leave the live pages, and the build is whole again', async () => {
  serve(live);
  await expect(run({ wait: () => Promise.reject(new Error('still missing')) })).rejects.toThrow('still missing');
  expect(sent).toEqual([pagesOf(OLD)['index.html']]);
  expect(page()).toBe(pagesOf(NEW)['index.html']);
  await expect(run({ send: () => { throw new Error('cf deploy ended with 1'); } })).rejects.toThrow('ended with 1');
  expect(page()).toBe(pagesOf(NEW)['index.html']);
});

it('one miss starts the clean time anew, and a file that never comes ends the wait', async () => {
  vi.useFakeTimers();
  const start = Date.now();
  const missingAt = 40_000;
  vi.stubGlobal('fetch', async () => new Response('', { status: Date.now() - start === missingAt ? 404 : 200 }));
  const ended = waitForFiles('https://x.test', ['assets/a.js'], { every: 10_000 }).then(() => Date.now() - start);
  await vi.advanceTimersByTimeAsync(200_000);
  expect(await ended).toBe(missingAt + 60_000);
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
  const never = expect(waitForFiles('https://x.test', ['assets/a.js'])).rejects.toThrow('still missing after 300 s: assets/a.js');
  await vi.advanceTimersByTimeAsync(400_000);
  await never;
});
