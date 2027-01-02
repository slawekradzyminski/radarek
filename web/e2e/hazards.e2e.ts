import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The fictional RCB fixture, read at 16:30 Polish time, with one wind from RCB and three warnings of it from IMGW.
const file = JSON.parse(readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8'));
const snap = file.snapshots.at(-1);
const base = { ...structuredClone(snap.alerts[0]), state: 'active', title: 'Silny wiatr', exercise: false, unassigned: [], area_notes: {}, date_only: false, measurement: undefined, url: undefined };
const add = (key: string, areas: string[], x: object) => {
  const history = [{ ...base.history[0], revision: 1, status: 'active', areas, change: null }];
  return { ...base, key, event: key, revision: 1, areas, history, valid_from: '2026-12-21T12:00:00Z', end_assumed: false, ...x };
};
const meteo = { source: 'imgw-meteo', level: '1', text: 'W porywach do 80 km/h.' };
snap.alerts = [
  add('m1', ['0201', '0202'], { ...meteo, valid_until: '2026-12-21T19:00:00Z' }),
  add('m2', ['0203'], { ...meteo, valid_until: '2026-12-21T19:00:00Z' }),
  add('m3', ['0204'], { ...meteo, valid_until: '2026-12-21T21:00:00Z' }),
  add('r1', ['0201', '0205'], { source: 'rcb-alert', level: null, text: 'Uwaga! Silny wiatr.', valid_until: '2026-12-21T23:00:00Z', end_assumed: true }),
];
snap.by_area = {};
for (const a of snap.alerts) for (const code of a.areas) (snap.by_area[code] ??= []).push({ key: a.key, covers_now: true, revisions: [1] });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(file) }));
});

test('one wind is one card with every warning inside, and no number on the map', { tag: '@phone' }, async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#answer .card--hazard');
  await expect(card).toHaveCount(1);
  await expect(page.locator('#cards article')).toHaveCount(0);
  await expect(card.locator('.card__head').first()).toContainText('5 powiatów w 1 województwie');
  await expect(card.locator('.hazard__from')).toHaveText('Alert RCB, 2 powiaty');
  await expect(card.locator('.hazard__times li')).toHaveText([/Alert RCB · 2 powiaty.*koniec niepodany/, /IMGW, stopień 1 · 1 powiat.*do 22:00/, /IMGW, stopień 1 · 3 powiaty.*do 20:00/]);
  await card.locator('.hazard__all > summary').click();
  await expect(card.locator('.card__group .card')).toHaveCount(4);
  await expect(page.locator('.warning-label')).toHaveText(['Silny wiatr']);
  await expect(page.locator('.count-pin')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a county has only its own warnings, with the words of both issuers open', async ({ page }) => {
  await page.goto('/?powiat=0201');
  const card = page.locator('#answer .card--hazard');
  await expect(card.locator('.card__group .card')).toHaveCount(2);
  await expect(card.getByText('Uwaga! Silny wiatr.')).toBeVisible();
  await expect(card.getByText('W porywach do 80 km/h.')).toBeVisible();
  await page.goto('/?powiat=0203');
  await expect(page.locator('.card--hazard')).toHaveCount(0);
  await expect(page.locator('#cards article')).toHaveCount(1);
});
