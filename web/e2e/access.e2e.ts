import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

// The page by keyboard and by finger. All data here is made up.
const view = readFileSync(new URL('./fixtures/imgw-view.json', import.meta.url), 'utf8');
const NOW = '2026-12-21T15:30:00Z';
const ALARMS = JSON.stringify({
  last_check: NOW, last_success: NOW, last_error: null, source_updated: null, last_modified: null,
  alarms: [],
  country: [{ id: '1', region: '8', part: null, raion: false, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-21T15:06:00Z' }],
});

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (r) => r.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/data/history.json', (r) => r.fulfill({ json: { since: '2026-12-18T10:00:00Z', days: 14, areas: {}, alerts: [] } }));
  await page.route('**/data/alarmy-ua.json', (r) => r.fulfill({ contentType: 'application/json', body: ALARMS }));
  // The Worker would ask the real source.
  await page.route('**/data/drony-ua.json', (r) => r.fulfill({ json: { source_time: new Date().toISOString(), drones: [], missed: 0 } }));
});

const press = async (page: Page, target: Locator) => {
  await target.focus();
  await page.keyboard.press('Enter');
};

test('the skip link moves the keyboard to the list, now and in the history', async ({ page }) => {
  await page.goto('/');
  const skip = page.locator('.skip');
  await expect(skip).toHaveText('Przejdź do listy alertów');
  await press(page, skip);
  await expect(page.locator('#list')).toBeFocused();

  await press(page, page.getByRole('button', { name: 'Historia', exact: true }));
  await expect(page.locator('#history')).toBeVisible();
  await expect(skip).toHaveText('Przejdź do historii');
  await press(page, skip);
  await expect(page.locator('#list')).toBeFocused();
  // The next stop is in the history, not back at the top of the page.
  await page.keyboard.press('Tab');
  await expect(page.locator('#history button:focus')).toHaveCount(1);
});

test('"Wróć do teraz" leaves the keyboard at the heading', async ({ page }) => {
  await page.goto('/');
  await press(page, page.getByRole('button', { name: 'Historia', exact: true }));
  await press(page, page.getByRole('button', { name: 'Wróć do teraz' }));
  await expect(page.locator('h1')).toHaveText('Teraz w Polsce');
  await expect(page.locator('h1')).toBeFocused();
});

test('an oblast and the way back to the list keep the keyboard in the panel', { tag: '@phone' }, async ({ page, isMobile }) => {
  await page.goto('/');
  await press(page, page.locator('#ua-toggle'));
  await expect(page.locator(isMobile ? '#ua-toggle' : '#ua-close')).toBeFocused();
  await press(page, page.locator('#ua-regions > summary'));
  const row = page.locator('#ua-panel').getByRole('button', { name: /Obwód wołyński/ });
  await press(page, row);
  await expect(page.locator('#ua-panel h2')).toBeFocused();
  await press(page, page.getByRole('button', { name: 'Wszystkie obwody' }));
  await expect(row).toBeFocused();
});

test('on a touch screen the small links and folds are 44 px high', { tag: '@phone-only' }, async ({ page }) => {
  await page.goto('/?powiat=1263');
  const card = page.locator('#cards article').first();
  const targets = [card.locator('.card__body > .card__more > summary'), card.locator('.card__links a'), page.locator('.processing > summary').first()];
  for (const target of targets) {
    await expect(target).toBeVisible();
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
