// Draws the icons of the home screen and of notifications from public/favicon.svg.
//   node scripts/icons.mjs
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const mark = (await readFile(new URL('../public/favicon.svg', import.meta.url), 'utf8')).replace(/<rect[^>]*>/, '');
// Android draws the small one from its opacity alone.
const white = mark.replace(/#0F172A|#E4572E/gi, '#fff').replace('opacity=".45"', '');
const browser = await chromium.launch();
const draw = async (name, size, svg, background, share) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${background}"><div style="width:${share}%;line-height:0">${svg}</div>`);
  await page.screenshot({ path: new URL(`../public/${name}.png`, import.meta.url).pathname, omitBackground: true });
  await page.close();
};
// Systems cut the corners themselves, so the ground is full and the mark keeps clear of them.
for (const [name, size] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) await draw(name, size, mark, '#fff', 86);
await draw('badge', 96, white, 'transparent', 100);
await browser.close();
