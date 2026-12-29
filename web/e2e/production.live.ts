import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// A short look at the deployed site: `npm run test:live`, after a deployment. The rules are
// tested on this computer; here only that the new version is out and each page starts with
// its real data, so nothing here depends on what is in force today.
const index = (html: string) => /\/assets\/index-[\w-]+\.js/.exec(html)?.[0];

/** Errors of the page's own scripts. */
const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};

test('the version built here is the one served', async ({ request }) => {
  test.setTimeout(150_000);
  const mine = index(readFileSync(new URL('../.cloudflare/output/v1/workers/default/assets/index.html', import.meta.url), 'utf8'));
  expect(mine).toBeTruthy();
  // For about a minute after a deployment the old one may still come.
  await expect.poll(async () => index(await (await request.get('/')).text()), { timeout: 120_000, intervals: [2000, 5000] }).toBe(mine);
});

test('the map shows Poland, and Ukraine opens over it', { tag: '@phone' }, async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('/');
  await expect(page.locator('.answer__title')).not.toBeEmpty();
  await expect(page.locator('#health')).toContainText('Ostatnie sprawdzenie');
  await expect(page.locator('#map path.area')).toHaveCount(380);
  await page.locator('#ua-map-toggle').click();
  await expect(page.locator('path.raion')).toHaveCount(27);
  await expect(page.locator('#ua-panel .ua__time')).toHaveText(/\d\d:\d\d/);
  await expect(page.locator('#pl-open')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [path, sign] of [['/syreny', '#verdict h2'], ['/ukraina', '#verdict h2'], ['/schronienie', '#shelter-date']] as const)
  test(`${path} starts with its data`, async ({ page }) => {
    const errors = errorsOf(page);
    await page.goto(path);
    await expect(page.locator(sign)).toHaveText(/\S/);
    await expect(page.locator(sign)).not.toContainText(/Sprawdzam|Nie wiemy/);
    if (path === '/ukraina') await expect(page.locator('.um-place')).toHaveCount(138);
    expect(errors).toEqual([]);
  });
