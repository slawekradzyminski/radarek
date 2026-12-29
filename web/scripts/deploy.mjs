// Sends the build in two steps, so that no page is out before its files. For a
// minute or two after a deployment some of Cloudflare's servers have the new
// version and some the old one: a new page may ask an old server for its script
// or styles and get a 404. The page then loads itself again, until it is lucky.
//   1. the new files, with the pages that are live now;
//   2. once every server has the files, the new pages.
// It stops between the two if the files do not arrive: the live pages then stay.
//   npm run deploy   (the build, then this)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIST, OUT, SITE, get, keepAssets } from './keep-assets.mjs';

const HTML = ['index', 'syreny', 'ukraina', 'schronienie', 'prywatnosc'].map((n) => `${n}.html`);
/** Published beside the files: the pages of the release as built. Those served have Cloudflare's own script added. */
const PAGES = 'assets/strony.json';
/** Only names: the script in each page that loads it again mentions the folder too. */
const filesOf = (html) => [...html.matchAll(/"\/(assets\/[\w.-]+)"/g)].map((m) => m[1]);

/** The pages live now, or null when they cannot go out again. */
export async function livePages(url, out) {
  const r = await get(new URL(`/${PAGES}?${Date.now()}`, url));
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${PAGES}: HTTP ${r.status}`);
  const pages = await r.json();
  const whole = HTML.every((n) => typeof pages[n] === 'string' && filesOf(pages[n]).every((f) => existsSync(join(out, f))));
  return whole ? pages : null;
}

/** Waits until all the files have come without a miss for `clean` ms. */
export async function waitForFiles(url, files, { clean = 60_000, every = 3000, limit = 300_000 } = {}) {
  const start = Date.now();
  let since = start;
  let missed = [];
  while (Date.now() - since < clean) {
    if (Date.now() - start > limit) throw new Error(`still missing after ${limit / 1000} s: ${missed.join(', ')}`);
    const got = await Promise.all(files.map(async (f) => ((await get(new URL(`/${f}`, url)).catch(() => null))?.ok ? null : f)));
    if (got.some(Boolean)) {
      missed = got.filter(Boolean);
      since = Date.now();
    }
    await new Promise((done) => setTimeout(done, every));
  }
}

export async function deploy(url, out, { send, wait = waitForFiles, log = console.log }) {
  const kept = await keepAssets(url, out);
  log(`kept ${kept.files} files of ${kept.releases} earlier releases`);
  const mine = Object.fromEntries(HTML.map((n) => [n, readFileSync(join(out, n), 'utf8')]));
  const list = readFileSync(join(out, 'assets', LIST), 'utf8');
  const put = (pages, releases) => {
    for (const n of HTML) writeFileSync(join(out, n), pages[n]);
    writeFileSync(join(out, PAGES), JSON.stringify(pages));
    writeFileSync(join(out, 'assets', LIST), releases);
  };
  if (kept.added.length) {
    const live = await livePages(url, out);
    if (live) {
      log(`step 1 of 2: ${kept.added.length} new files, with the pages live now`);
      try {
        // Not listed as a release yet: a deployment repeated after a stop here waits for them again.
        put(live, JSON.stringify(kept.there));
        send();
      } finally {
        put(mine, list);
      }
      log('waiting until every server has them, over a minute');
      await wait(url, kept.added.map((n) => `assets/${n}`));
      log('step 2 of 2: the new pages');
    } else log('the pages live now are not known: all in one step');
  }
  put(mine, list);
  send();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const send = () => {
    const { status } = spawnSync('cf', ['deploy', '--prebuilt'], { stdio: 'inherit' });
    if (status !== 0) throw new Error(`cf deploy ended with ${status}`);
  };
  await deploy(SITE, OUT, { send });
}
