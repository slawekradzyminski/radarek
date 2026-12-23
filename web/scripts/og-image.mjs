// Draws public/og.png, the picture shown with a shared link: the map and the
// name, without any warnings, because a picture would keep them after they end.
//   npm run grafika
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const read = (path) => readFile(new URL(path, import.meta.url));
const font = async (path) => `url(data:font/woff2;base64,${(await read(`../node_modules/${path}`)).toString('base64')}) format('woff2')`;
const shapes = async (name) => JSON.parse(await read(`../public/geo/${name}.geojson`)).features;

const [counties, voivodeships] = await Promise.all([shapes('powiaty'), shapes('wojewodztwa')]);
const polygons = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
// Degrees of longitude are shorter than those of latitude by the cosine of 52°.
const flat = ([lon, lat]) => [lon * Math.cos((52 * Math.PI) / 180), -lat];
const points = voivodeships.flatMap(polygons).flat(2).map(flat);
const range = (i) => points.reduce(([lo, hi], p) => [Math.min(lo, p[i]), Math.max(hi, p[i])], [Infinity, -Infinity]);
const [[left, right], [top, bottom]] = [range(0), range(1)];
const scale = 540 / Math.max(right - left, bottom - top);
const at = (p) => flat(p).map((v, i) => ((v - [left, top][i]) * scale).toFixed(1)).join(' ');
const path = (features) => features.flatMap(polygons).flat().map((ring) => `M${ring.map(at).join('L')}Z`).join('');

const html = `<!doctype html><html lang="pl"><meta charset="utf-8"><style>
@font-face { font-family: Space; font-weight: 700; src: ${await font('@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2')}; }
@font-face { font-family: Inter; font-weight: 100 900; src: ${await font('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')}; unicode-range: U+0-FF; }
@font-face { font-family: Inter; font-weight: 100 900; src: ${await font('@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2')}; unicode-range: U+100-24F; }
body { margin: 0; width: 1200px; height: 630px; position: relative; overflow: hidden; background: #0f172a; color: #fff; font-family: Inter; }
.words { position: absolute; left: 72px; top: 0; bottom: 0; width: 500px; display: flex; flex-direction: column; justify-content: center; }
.brand { display: flex; align-items: center; gap: 20px; font: 700 76px/1 Space; letter-spacing: -2px; }
.brand svg { width: 80px; }
p { margin: 34px 0 0; font-size: 38px; line-height: 1.3; font-weight: 600; }
small { margin-top: 26px; font-size: 25px; line-height: 1.45; color: #cbd5e1; }
.map { position: absolute; right: 50px; top: 45px; width: 540px; height: 540px; overflow: visible; }
</style><div class="words"><div class="brand">${await read('../public/favicon.svg')}Radarek</div>
<p>Ostrzeżenia dla Twojego powiatu na jednej mapie</p>
<small>Alerty RCB, pogoda, rzeki, powietrze i&nbsp;syreny</small></div>
<svg class="map" viewBox="0 0 540 540"><path d="${path(counties)}" fill="#1e293b" stroke="#475569" stroke-width=".8"/><path d="${path(voivodeships)}" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linejoin="round"/></svg></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: new URL('../public/og.png', import.meta.url).pathname });
await browser.close();
