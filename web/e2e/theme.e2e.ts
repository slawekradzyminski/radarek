import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const view = readFileSync(new URL('./fixtures/imgw-view.json', import.meta.url), 'utf8');
const WHITE = 'rgb(255, 255, 255)';
const NIGHT = 'rgb(15, 23, 42)';

const background = (page: Page, color: string) => expect(page.locator('body')).toHaveCSS('background-color', color);

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
});

for (const path of ['/', '/syreny', '/prywatnosc']) {
  test(`${path} follows the system, also while open`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(path);
    await background(page, NIGHT);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0f172a');
    await expect(page.getByRole('button', { name: 'Włącz tryb jasny' })).toBeVisible();
    await page.emulateMedia({ colorScheme: 'light' });
    await background(page, WHITE);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#fff');
  });
}

test('the map changes with the page', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const county = page.locator('path.area-1001');
  await expect(county).toHaveCSS('fill', 'rgb(30, 41, 59)');
  await page.getByRole('button', { name: 'Włącz tryb jasny' }).click();
  await expect(county).toHaveCSS('fill', WHITE);
});

test("the reader's choice is kept on both pages; undoing it follows the system again", async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Włącz tryb ciemny' }).click();
  await background(page, NIGHT);
  await page.goto('/syreny');
  await background(page, NIGHT);
  await page.getByRole('button', { name: 'Włącz tryb jasny' }).click();
  await background(page, WHITE);
  await page.emulateMedia({ colorScheme: 'dark' });
  await background(page, NIGHT);
});

test('without storage the button still works', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('denied', 'SecurityError'); } });
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Włącz tryb ciemny' }).click();
  await background(page, NIGHT);
});

test('a page printed in the dark is dark on white', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  await page.goto('/');
  await background(page, WHITE);
});
