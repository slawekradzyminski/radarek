import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const view = readFileSync(new URL('./fixtures/imgw-view.json', import.meta.url), 'utf8');

test.describe('stage 6: the remembered county', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  });

  test('opens the page next time, a link to another county wins, and it can be forgotten', async ({ page }) => {
    const title = page.locator('h1');
    await page.goto('/?powiat=1263');
    const star = page.locator('#toggle-home');
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');

    await page.goto('/');
    await expect(title).toHaveText('Tarnów');
    await page.goto('/?powiat=0224');
    await expect(title).toHaveText('powiat ząbkowicki');

    // The whole country stays one click away, and so does the way back.
    await page.locator('#clear').click();
    await expect(title).toHaveText('Teraz w Polsce');
    await page.locator('#go-home').click();
    await expect(title).toHaveText('Tarnów');

    await star.click();
    await page.goto('/');
    await expect(title).toHaveText('Teraz w Polsce');
    await expect(page.locator('#go-home')).toHaveCount(0);
  });

  test('blocked storage does not break the page', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('denied', 'SecurityError'); } });
    });
    await page.goto('/?powiat=1263');
    await page.locator('#toggle-home').click();
    await expect(page.getByText('Przeglądarka nie pozwala zapamiętać powiatu')).toBeVisible();
    await expect(page.locator('h1')).toHaveText('Tarnów');
  });
});

test('every page says where to write and links the privacy policy', async ({ page }) => {
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/data/drony-ua.json', (r) => r.fulfill({ json: { source_time: '2026-12-21T15:30:00Z', drones: [], missed: 0 } }));
  for (const path of ['/', '/syreny', '/ukraina', '/schronienie']) {
    await page.goto(path);
    await expect(page.locator('.contact').getByRole('link', { name: 'kontakt@radarek.pl' })).toHaveAttribute('href', 'mailto:kontakt@radarek.pl');
    await page.locator('.contact').getByRole('link', { name: 'Polityka prywatności' }).click();
    await expect(page).toHaveURL(/\/prywatnosc$/);
    await expect(page.locator('h1')).toHaveText('Polityka prywatności');
    await expect(page.locator('main')).toContainText('Cloudflare Web Analytics');
  }
});
