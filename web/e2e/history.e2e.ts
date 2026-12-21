import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The 14-day history: fictional alerts in the shape the Worker stores.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const rev = (revision: number, time: string, areas: string[], x: object = {}) => ({ revision, time, areas, status: 'active', text: 'Fikcyjny komunikat testowy.', change: null, ...x });
const base = { level: '2', text: 'Fikcyjny komunikat testowy.', unassigned: [], recorded_at: '2026-12-19T08:30:00Z' };
const history = JSON.stringify({
  since: '2026-12-18T10:00:00Z',
  days: 14,
  areas: { '06': { label: 'województwo lubelskie' } },
  alerts: [
    {
      ...base, key: 'imgw-meteo/w', source: 'imgw-meteo', event: 'w', state: 'expired', revision: 2, title: 'Silny wiatr', areas: ['1215', '1217'],
      issued_at: '2026-12-19T08:30:00Z', valid_from: '2026-12-19T10:00:00Z', valid_until: '2026-12-20T10:00:00Z',
      history: [
        rev(1, '2026-12-19T08:30:00Z', ['1215']),
        rev(2, '2026-12-19T11:10:00Z', ['1215', '1217'], { status: 'updated', change: { added: ['1217'], removed: [], status_from: 'active', text_changed: false } }),
      ],
    },
    {
      ...base, key: 'rcb-alert/a', source: 'rcb-alert', event: 'a', state: 'cancelled', revision: 2, title: 'Zagrożenie atakiem z powietrza', level: null, areas: ['0662'],
      issued_at: '2026-12-19T16:28:00Z', valid_from: '2026-12-19T16:28:00Z', valid_until: '2026-12-20T16:28:00Z', end_assumed: true,
      history: [
        rev(1, '2026-12-19T16:28:00Z', ['0662']),
        rev(2, '2026-12-19T16:41:00Z', ['0662'], { status: 'cancelled', change: { added: [], removed: [], status_from: 'active', text_changed: false } }),
      ],
    },
  ],
});

const openSheet = async (page: Page, isMobile: boolean) => {
  const toggle = page.locator('#sheet-toggle');
  if (isMobile && (await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
};
const openDay = async (page: Page, isMobile: boolean) => {
  await openSheet(page, isMobile);
  await page.getByRole('button', { name: 'Historia', exact: true }).click();
  await page.locator('[data-day="2026-12-19"]').click();
};

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (r) => r.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/data/history.json', (r) => r.fulfill({ contentType: 'application/json', body: history }));
});

test('a day lists its changes, newest first, in Polish time', async ({ page, isMobile }) => {
  await page.goto('/');
  await openDay(page, isMobile);
  await expect(page.locator('.past__title')).toHaveText('Sobota, 19 grudnia');
  await expect(page.locator('.past__list time')).toHaveText(['17:41', '17:28', '12:10', '09:30']);
  await expect(page.locator('.past__list li').first()).toContainText('Odwołano');
  // Fourteen days, and those before the record began are not shown as quiet.
  await expect(page.locator('.past__days button')).toHaveCount(14);
  await expect(page.getByRole('button', { name: 'Czwartek, 17 grudnia: brak zapisu' })).toBeDisabled();
});

test('a picked change puts the map back to its moment, and "Wróć do teraz" returns', async ({ page, isMobile }) => {
  await page.goto('/');
  await openDay(page, isMobile);
  const rcb = page.locator('#filters button', { hasText: 'Alert RCB' });
  await page.locator('.past__list button').nth(1).click();
  await expect(page.locator('#past-moment')).toContainText('19 grudnia');
  await expect(page.locator('#past-moment')).toContainText('17:28');
  await expect(rcb).toContainText('1');
  // On a phone the sheet makes way for the map.
  if (isMobile) await expect(page.locator('#sheet-toggle')).toHaveAttribute('aria-expanded', 'false');
  await openSheet(page, isMobile);
  await page.locator('.past__list button').first().click();
  await expect(page.locator('#past-moment')).toContainText('17:41');
  await expect(rcb).toContainText('0');
  // Issued at 09:30 for 11:00: drawn, and said to be only announced.
  await openSheet(page, isMobile);
  await page.locator('.past__list button').last().click();
  await expect(page.locator('#past-moment')).toContainText('Zapowiedź, od 19 grudnia 11:00');
  await expect(page.locator('#filters button', { hasText: 'Pogoda' })).toContainText('1');
  await page.getByRole('button', { name: 'Wróć do teraz' }).click();
  await expect(page.locator('#past-moment')).toHaveCount(0);
  await expect(page.locator('#panel h1')).toHaveText('Teraz w Polsce');
});

test('a county shows its own history, and the filters apply', async ({ page, isMobile }) => {
  await page.goto('/?powiat=0662');
  await openDay(page, isMobile);
  await expect(page.locator('.past__list li')).toHaveCount(2);
  await page.goto('/?powiat=1217');
  await openDay(page, isMobile);
  await expect(page.locator('.past__list li')).toHaveCount(1);
  await page.locator('[data-day="2026-12-18"]').click();
  await expect(page.locator('#history')).toContainText('Tego dnia nie było zmian dla tego powiatu.');
});

test('a history that cannot be read says so and leaves the present working', async ({ page, isMobile }) => {
  await page.unroute('**/data/history.json');
  await page.route('**/data/history.json', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no_data_yet"}' }));
  await page.goto('/');
  await openSheet(page, isMobile);
  await page.getByRole('button', { name: 'Historia', exact: true }).click();
  await expect(page.locator('#panel-scroll')).toContainText('Nie udało się wczytać historii');
  await page.getByRole('button', { name: 'Teraz', exact: true }).click();
  await expect(page.locator('#cards')).toBeVisible();
});
