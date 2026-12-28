// Between the build and the deploy: puts the files of the last releases beside
// the new ones. For a while after a deployment Cloudflare may still give the old
// page, and without its files that page is blank.
//   node scripts/keep-assets.mjs [url]
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../.cloudflare/output/v1/workers/default/assets/', import.meta.url));
const PAGES = ['/', '/syreny', '/ukraina', '/schronienie', '/prywatnosc'];
/** Published beside the files: the names of each release, the newest first. */
const LIST = 'wydania.json';
/** Two deployments within minutes leave two old versions around. */
const KEPT = 3;
/** Fonts and scripts alike carry a hash, so a name never changes its content. */
const NAME = /^[\w.-]+-[\w-]{8}\.\w+$/;

const get = (url) => fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' });

/** The names of the releases on the server. Any answer but the list or "no such file" stops the deployment. */
async function releases(url) {
  const r = await get(new URL(`/assets/${LIST}?${Date.now()}`, url));
  if (r.ok) return (await r.json()).map((names) => names.filter((n) => NAME.test(n)));
  if (r.status !== 404) throw new Error(`${LIST}: HTTP ${r.status}`);
  // A release from before the list: what its pages ask for.
  const pages = await Promise.all(PAGES.map(async (p) => {
    const page = await get(new URL(p, url));
    if (!page.ok) throw new Error(`${p}: HTTP ${page.status}`);
    return page.text();
  }));
  return [[...new Set(pages.flatMap((html) => [...html.matchAll(/\/assets\/([^"]+)"/g)].map((m) => m[1])))].filter((n) => NAME.test(n))];
}

export async function keepAssets(url, out) {
  const dir = join(out, 'assets');
  const mine = readdirSync(dir).filter((n) => NAME.test(n)).sort();
  if (!mine.length) throw new Error(`no build in ${dir}`);
  // The same build deployed again is no new release.
  const before = (await releases(url)).filter((names) => names.some((n) => !mine.includes(n))).slice(0, KEPT);
  const old = [...new Set(before.flat())].filter((n) => !existsSync(join(dir, n)));
  const files = await Promise.all(old.map(async (name) => {
    const r = await get(new URL(`/assets/${name}`, url));
    if (r.ok) return [name, Buffer.from(await r.arrayBuffer())];
    if (r.status !== 404) throw new Error(`${name}: HTTP ${r.status}`);
    console.warn(`${name} is no longer on the server`);
    return null;
  }));
  const got = files.filter(Boolean);
  for (const [name, body] of got) writeFileSync(join(dir, name), body);
  writeFileSync(join(dir, LIST), JSON.stringify([mine, ...before]));
  return { releases: before.length, files: got.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { releases: n, files } = await keepAssets(process.argv[2] ?? 'https://radarek.pl', OUT);
  console.log(`kept ${files} files of ${n} earlier releases`);
}
