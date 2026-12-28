import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The zones are the real file; the degrees are made up.
const view = readFileSync(new URL('./fixtures/imgw-hydro.json', import.meta.url), 'utf8');
const zones: string[] = JSON.parse(readFileSync(new URL('../public/geo/strefy-pozarowe.json', import.meta.url), 'utf8')).features.map((f: { properties: { zone: string } }) => f.properties.zone);
const NOW = '2026-12-21T15:30:00Z';

/** Warsaw lies in the zone 17 B. */
async function open(page: Page, url: string, at: string, code: (zone: string) => number) {
  const file = { last_check: NOW, last_success: NOW, last_error: null, zones: zones.map((zone) => ({ zone, code: zone === 'brak' ? -1 : code(zone), at })) };
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/data/pozary.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(file) }));
  await page.goto(url);
}
const summary = (page: Page) => page.locator('#fold-fire > summary');
const degrees = (zone: string) => (zone === 's_17_b' ? 3 : zone === 's_7_a' ? 2 : 1);

test('the zones are on the map only with their list open, and are no alerts', async ({ page }) => {
  await open(page, '/', '2026-12-21T12:00:00Z', degrees);
  await expect(summary(page)).toContainText('duże w 1 strefie');
  await expect(page.locator('path.fire-zone')).toHaveCount(0);
  const answer = await page.locator('h1').textContent();
  await summary(page).click();
  await expect(page.locator('path.fire-zone')).toHaveCount(60);
  await expect(page.locator('path.fire-zone--3')).toHaveCount(1);
  await expect(page.locator('.leaflet-fire-pane')).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('#legend')).toContainText('Lasy: zagrożenie duże');
  // The counties with fog keep the colour of their warning, above the zones.
  const over = page.locator('path.over-fire');
  await expect(over.first()).toBeAttached();
  expect(await over.evaluateAll((els) => els.map((e) => e.getAttribute('fill')))).toContain('var(--meteo)');
  expect(await page.locator('.leaflet-fire-pane path').last().getAttribute('class')).toContain('over-fire');
  await expect(page.locator('#fire')).toContainText('1 z 60 stref');
  await expect(page.locator('#fire')).toContainText('Instytut Badawczy Leśnictwa');
  expect(await page.locator('h1').textContent()).toBe(answer);
  await summary(page).click();
  await expect(page.locator('path.fire-zone')).toHaveCount(0);
});

test('a county has the degree of its zone', async ({ page }) => {
  await open(page, '/?powiat=1465', '2026-12-21T12:00:00Z', degrees);
  await expect(summary(page)).toContainText('duże');
  await summary(page).click();
  await expect(page.locator('.fire__here')).toContainText('Zagrożenie duże');
});

test('after the season it says so, and does not say there is no danger', async ({ page }) => {
  await open(page, '/', '2026-10-22T11:00:00Z', () => -2);
  await expect(summary(page)).toContainText('sezon zakończony');
  await summary(page).click();
  await expect(page.locator('#fire')).toContainText('To nie znaczy, że zagrożenia nie ma');
  await expect(page.locator('path.fire-zone')).toHaveCount(0);
});

test('without the file the danger is unknown', async ({ page }) => {
  await page.route('**/data/pozary.json', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no_data_yet: x"}' }));
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  await page.goto('/');
  await expect(summary(page)).toContainText('brak aktualnych danych');
});

test('without the shapes the list still works', async ({ page }) => {
  await page.route('**/geo/strefy-pozarowe.json', (route) => route.fulfill({ status: 500, body: '' }));
  await open(page, '/', '2026-12-21T12:00:00Z', degrees);
  await summary(page).click();
  await expect(page.locator('#fire')).toContainText('nie ma ich na mapie');
  await expect(page.locator('.fire__list li')).toHaveCount(3);
});
