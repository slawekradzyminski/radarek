import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The shapes and rivers are the real files; the warnings and levels are made up.
const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/imgw-hydro.json', import.meta.url), 'utf8'));
const BRYNICA = 'Z_K_SL_2126_A';
const levels = {
  last_check: '2026-12-21T15:30:00Z', last_success: '2026-12-21T15:30:00Z', last_error: null,
  stations: [
    { id: 'g1', name: 'Wodowskaz A', river: 'Brynica', lat: 50.45, lon: 19.0, level: 190, at: '2026-12-21T14:20:00Z', warning: 180, alarm: 220 },
    { id: 'g2', name: 'Wodowskaz B', river: 'Wisła', lat: 52.24, lon: 21.03, level: 700, at: '2026-12-21T14:20:00Z', warning: 600, alarm: 650 },
    { id: 'g3', name: 'Wodowskaz C', river: 'Wisła', lat: 52.25, lon: 21.02, level: 100, at: '2026-12-21T14:20:00Z', warning: 600, alarm: 650 },
  ],
};

/** The flood warning moves to the upper Brynica; the drought keeps codes nobody knows. */
async function open(page: Page, url: string, parts = [BRYNICA]) {
  const data = fixture();
  data.areas['24'] = { label: 'województwo śląskie', kind: 'voivodeship' };
  const snap = data.snapshots.at(-1);
  const flood = snap.alerts.find((a: { title: string }) => a.title.startsWith('Wezbranie'));
  Object.assign(flood, { areas: ['24'], parts, area_notes: { '24': 'śląskie, górna część zlewni Brynicy' } });
  for (const code of ['06', '18']) snap.by_area[code] = [];
  snap.by_area['24'] = [{ key: flood.key, covers_now: true, revisions: [flood.revision] }];
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
  await page.goto(url);
  await page.locator('#fold-hydro > summary').click();
}

test.beforeEach(({ page }) => page.route('**/data/wodowskazy.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(levels) })));

test('a warning is drawn in its area; one with unknown codes still marks the voivodeship', async ({ page }) => {
  await open(page, '/');
  await expect(page.locator('path.hydro-area--high')).toHaveCount(1);
  await expect(page.locator('.region-pin[data-woj="24"]')).toHaveCount(0);
  await expect(page.locator('.region-pin[data-woj="10"]')).toHaveText('1');
  await expect(page.locator('#legend')).toContainText('Rzeki: wezbranie lub wzrost wody');
  await page.locator('#fold-hydro > summary').click();
  await expect(page.locator('path.hydro-area')).toHaveCount(0);
});

test('one unknown code: the whole warning falls back to the voivodeship', async ({ page }) => {
  await open(page, '/', [BRYNICA, 'Z_X_SL_NOWY']);
  await expect(page.locator('.region-pin[data-woj="24"]')).toHaveText('1');
  await expect(page.locator('path.hydro-area')).toHaveCount(0);
});

test('without the file of areas the warning falls back too', async ({ page }) => {
  await page.route('**/geo/obszary-hydro.json', (route) => route.fulfill({ status: 500, body: '' }));
  await open(page, '/');
  await expect(page.locator('.region-pin[data-woj="24"]')).toHaveText('1');
});

test('a county in the area has the warning; another in the voivodeship has it apart', async ({ page }) => {
  await open(page, '/?powiat=2413');
  const regional = page.locator('#regional');
  await expect(regional.locator('> article')).toContainText('Wezbranie');
  await expect(regional).toContainText('może obejmować tylko część powiatu');
  await expect(regional).not.toContainText('nie wie, czy');

  await page.goto('/?powiat=2417');
  await page.locator('#fold-hydro > summary').click();
  await expect(regional).toContainText('Żadne z ostrzeżeń hydrologicznych w województwie nie obejmuje tego powiatu');
  await expect(regional.locator('article')).toBeHidden();
  await regional.getByText('W województwie, poza tym powiatem · 1').click();
  await expect(regional.locator('article')).toBeVisible();
});

test('gauges over a threshold are on the map and listed; a county lists all of its own', async ({ page }) => {
  await open(page, '/');
  await expect(page.locator('.leaflet-marker-pane .gauge-pin')).toHaveCount(2);
  await expect(page.locator('.leaflet-marker-pane .gauge-pin--alarm')).toHaveCount(1);
  const rows = page.locator('#gauges .gauge-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Wisła, Wodowskaz B');
  await expect(rows.first()).toContainText('stan alarmowy');
  // A measurement is not a warning: the count of warnings stays.
  await expect(page.locator('#fold-hydro > summary')).toContainText('2 ostrzeżenia');

  await page.goto('/?powiat=1465');
  await page.locator('#fold-hydro > summary').click();
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText('poniżej stanu ostrzegawczego');
});

test('unread levels are said to be unknown, not normal', async ({ page }) => {
  await page.route('**/data/wodowskazy.json', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no_data_yet: x"}' }));
  await open(page, '/');
  await expect(page.locator('.gauges__empty')).toHaveText('Nie mamy aktualnych stanów wody z wodowskazów.');
});

test('rivers are on the map from the start and let clicks through', async ({ page }) => {
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture()) }));
  await page.goto('/');
  await expect(page.locator('path.river').first()).toBeAttached();
  await expect(page.locator('.leaflet-rivers-pane')).toHaveCSS('pointer-events', 'none');
});
