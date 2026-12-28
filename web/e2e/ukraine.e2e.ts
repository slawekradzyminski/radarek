import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The shapes are the real file; the alarms are made up.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const NOW = '2026-12-21T15:30:30Z';
const alarm = (id: string, raions: string[], over = {}) => ({ id, raions, part: null, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-21T15:06:00Z', ...over });
const file = (alarms: unknown[], over = {}) => ({ last_check: '2026-12-21T15:30:00Z', last_success: '2026-12-21T15:30:00Z', last_error: null, source_updated: null, last_modified: null, alarms, ...over });
const ALARMS = [alarm('1', ['40']), alarm('2', ['93'], { level: 'red', threats: [] }), alarm('3', ['90'], { part: 'Рава-Руська територіальна громада' }), alarm('4', [], { part: 'Нова громада' })];

async function open(page: Page, answer: () => object | null, url = '/') {
  const reads = { count: 0 };
  await page.clock.install({ time: new Date(NOW) });
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/data/alarmy-ua.json', (route) => {
    reads.count++;
    const body = answer();
    return body ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }) : route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no_data_yet: x"}' });
  });
  await page.goto(url);
  await page.locator('#map svg path.area').first().waitFor();
  return reads;
}
const panel = (page: Page) => page.locator('#ua-panel');

const COUNTRY = [
  { id: '1', region: '8', part: 'Ковельський район', raion: true, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-21T15:06:00Z' },
  { id: '5', region: '25', part: null, raion: false, type: 'air_raid', level: 'red', threats: ['ballistic_missiles'], since: '2026-12-21T15:20:00Z' },
  { id: '6', region: '29', part: null, raion: false, type: 'air_raid', level: 'red', threats: [], since: '2022-12-10T22:00:00Z' },
];

test('the layer is off until asked for, and leaves the Polish alerts as they were', async ({ page }) => {
  await open(page, () => file(ALARMS));
  // The danger of forest fires comes in a file of its own, a moment after the list.
  await expect(page.locator('#fold-fire .fold__note')).not.toBeEmpty();
  const list = await page.locator('#list').innerText();
  const answer = await page.locator('.answer').innerText();
  await expect(page.locator('path.raion')).toHaveCount(0);
  await page.locator('#ua-toggle').click();
  await expect(page.locator('path.raion')).toHaveCount(17);
  await expect(page.locator('path.raion--yellow')).toHaveCount(2);
  await expect(page.locator('path.raion--red')).toHaveCount(1);
  await expect(page.locator('#legend')).toContainText('Ukraina: poziom żółty (drony)');
  await expect(panel(page)).toContainText('nie dla Polski');
  expect(await page.locator('#list').innerText()).toBe(list);
  expect(await page.locator('.answer').innerText()).toBe(answer);
  await expect(page.locator('#ua-toggle')).toHaveCount(0);
  await expect(page.locator('#ua-close')).toBeFocused();
  await page.locator('#ua-close').click();
  await expect(page.locator('#ua-toggle')).toBeFocused();
  await expect(page.locator('path.raion')).toHaveCount(0);
  await expect(page.locator('#legend')).not.toContainText('Ukraina');
});

/** The whole button is on the map. */
const inside = (page: Page) => page.evaluate(() => {
  const [b, m] = ['#ua-toggle', '#map'].map((s) => document.querySelector(s)!.getBoundingClientRect());
  return b.left >= m.left && b.right <= m.right && b.top >= m.top && b.bottom <= m.bottom;
});
/** How many counties lie under the button. */
const covered = (page: Page) => page.evaluate(() => {
  const b = document.querySelector('#ua-toggle')!.getBoundingClientRect();
  return [...document.querySelectorAll<SVGGeometryElement>('path.area')].filter((p) => {
    const to = p.getScreenCTM()!.inverse();
    for (let x = b.left; x <= b.right; x += 6) for (let y = b.top; y <= b.bottom; y += 6) if (p.isPointInFill(new DOMPoint(x, y).matrixTransform(to))) return true;
    return false;
  }).length;
});

test('the button lies beside Poland on the map, and stays in view over another part of it', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await expect(page.locator('#ua-toggle')).toContainText(': 4');
  await page.clock.runFor(1500);
  expect(await inside(page)).toBe(true);
  expect(await covered(page)).toBe(0);
  // The longest of its texts.
  await page.clock.runFor(4 * 60_000);
  await expect(page.locator('#ua-toggle')).toContainText('nie wiemy');
  await expect.poll(() => covered(page)).toBe(0);
  await page.goto('/powiat-klodzki');
  await page.locator('#ua-toggle').waitFor();
  await page.clock.runFor(1500);
  expect(await inside(page)).toBe(true);
});

for (const [width, height] of [[768, 1024], [1024, 768]])
  test(`the button covers no county in a window of ${width}×${height}`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'The size is set here; once is enough.');
    await page.setViewportSize({ width, height });
    await open(page, () => file(ALARMS));
    await page.clock.runFor(1500);
    expect(await inside(page)).toBe(true);
    expect(await covered(page)).toBe(0);
  });

test('the button follows its own width, which changes when the font arrives', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.clock.runFor(1500);
  const right = () => page.locator('#ua-toggle').evaluate((b) => Math.round(document.querySelector('#map')!.getBoundingClientRect().right - b.getBoundingClientRect().right));
  const before = await right();
  await page.locator('#ua-toggle').evaluate((b) => (b.style.paddingLeft = '40px'));
  await expect.poll(right).toBeGreaterThanOrEqual(Math.min(before, 8));
});

test('all 17 raions fit on the map after the switch, and the panel hides no county', async ({ page, isMobile }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await page.clock.runFor(1500);
  await expect
    .poll(() => page.evaluate(() => {
      const m = document.querySelector('#map')!.getBoundingClientRect();
      return [...document.querySelectorAll('path.raion')].filter((p) => { const b = p.getBoundingClientRect(); return b.left < m.left || b.right > m.right || b.top < m.top || b.bottom > m.bottom; }).length;
    }))
    .toBe(0);
  if (isMobile) return;
  const covered = await page.evaluate(() => {
    const right = document.querySelector('#ua-panel')!.getBoundingClientRect().right;
    return [...document.querySelectorAll('path.area')].filter((p) => p.getBoundingClientRect().left < right).length;
  });
  expect(covered).toBe(0);
});

test('the button says without a click whether there is an alarm near Poland', async ({ page }) => {
  let body: object | null = file(ALARMS);
  await open(page, () => body);
  const button = page.locator('#ua-toggle');
  await expect(button).toContainText(': 4');
  await expect(button).toHaveClass(/ua-toggle--red/);
  body = file([], { last_success: '2026-12-21T15:31:00Z' });
  await page.clock.runFor(61_000);
  await expect(button).toContainText(': brak');
  await expect(button).toHaveClass(/ua-toggle--none/);
  body = null;
  await page.clock.runFor(5 * 60_000);
  await expect(button).toContainText('nie wiemy');
});

test('the levels are explained', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await expect(panel(page).getByRole('button', { name: /Rejon kowelski/ })).toContainText('Alarm powietrzny: drony');
  await page.locator('#ua-more summary').click();
  await expect(page.locator('#ua-more')).toContainText('Trzeba od razu zejść do schronu');
});

test('all of Ukraine by oblast, and back', async ({ page }) => {
  await open(page, () => file(ALARMS, { country: COUNTRY }));
  await page.locator('#ua-toggle').click();
  await expect(page.locator('path.raion')).toHaveCount(17);
  await panel(page).getByRole('button', { name: 'Cała Ukraina' }).click();
  await expect(page.locator('path.raion')).toHaveCount(27);
  await expect(page.locator('path.raion--red')).toHaveCount(1);
  await expect(page.locator('path.raion--yellow')).toHaveCount(1);
  await expect(panel(page).getByRole('button', { name: /Obwód wołyński/ })).toContainText('część obwodu');
  await expect(page.locator('#ua-standing')).toContainText('Alarmy dłuższe niż dwa tygodnie: 1');
  await expect(page.locator('path.raion--standing')).toHaveCount(1);
  await expect(page.locator('#legend')).toContainText('alarm trwa stale');
  await page.clock.runFor(1500);
  await expect
    .poll(() => page.evaluate(() => {
      const m = document.querySelector('#map')!.getBoundingClientRect();
      return [...document.querySelectorAll('path.raion')].filter((p) => { const b = p.getBoundingClientRect(); return b.left < m.left || b.right > m.right || b.top < m.top || b.bottom > m.bottom; }).length;
    }))
    .toBe(0);
  await panel(page).getByRole('button', { name: /Obwód czernihowski/ }).click();
  await expect(panel(page)).toContainText('Alarm powietrzny: rakiety balistyczne');
  await panel(page).getByRole('button', { name: 'Wszystkie obwody' }).click();
  await panel(page).getByRole('button', { name: 'Przy Polsce' }).click();
  await expect(page.locator('path.raion')).toHaveCount(17);
});

test('without the list of the country the page says so, and keeps the raions', async ({ page }) => {
  await open(page, () => file(ALARMS, { country: null }));
  await page.locator('#ua-toggle').click();
  await panel(page).getByRole('button', { name: 'Cała Ukraina' }).click();
  await expect(panel(page)).toContainText('Nie mamy teraz listy alarmów dla całej Ukrainy');
  await expect(panel(page)).not.toContainText('Brak bieżących alarmów');
  await panel(page).getByRole('button', { name: 'Przy Polsce' }).click();
  await expect(panel(page).getByRole('button', { name: /Rejon kowelski/ })).toBeVisible();
});

test('a raion says the threat its source gave, and says so when it gave none', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await panel(page).getByRole('button', { name: /Rejon kowelski/ }).click();
  await expect(panel(page)).toContainText('Alarm powietrzny: drony');
  await expect(panel(page)).toContainText('Poziom żółty, od 16:06, trwa 24 min');
  await panel(page).getByRole('button', { name: 'Wszystkie rejony' }).click();
  await panel(page).getByRole('button', { name: /Rejon jaworowski/ }).click();
  await expect(panel(page)).toContainText('Źródło podało tylko poziom alarmu');
});

test('part of a raion and an unknown place are told apart', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('część rejonu');
  await expect(panel(page)).toContainText('Нова громада');
  await expect(panel(page)).toContainText('Nie umiemy pokazać tego miejsca na mapie');
});

test('a click on a raion of the map opens it', async ({ page, isMobile }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await page.clock.runFor(1500);
  const raion = page.locator('path.raion-41');
  await raion.scrollIntoViewIfNeeded();
  if (isMobile) await raion.tap();
  else await raion.click();
  await expect(panel(page).locator('h2')).toHaveText('Rejon kamieński');
  await expect(panel(page)).toContainText('Bez alarmu.');
});

test('when reads fail the alarms go out of date, not away; after an hour nothing is claimed', async ({ page }) => {
  let up = true;
  await open(page, () => (up ? file(ALARMS) : null));
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('Sprawdzono');
  // The jump of the clock would cut off a shape file still on its way.
  await expect(page.locator('path.raion')).toHaveCount(17);
  up = false;
  await page.clock.runFor(4 * 60_000);
  await expect(panel(page)).toContainText('Dane nieaktualne, z 16:30');
  await expect(page.locator('path.raion--stale')).toHaveCount(3);
  await expect(panel(page)).not.toContainText('trwa');
  await page.clock.fastForward(60 * 60_000);
  await expect(panel(page)).toContainText('Nie wiemy, czy trwają alarmy');
  await expect(page.locator('path.raion--stale')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('Brak alarmów');
});

test('no data at all is not "no alarms", and an empty fresh list is', async ({ page }) => {
  let body: object | null = null;
  await open(page, () => body);
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('Nie wiemy, czy trwają alarmy');
  body = file([], { last_success: '2026-12-21T15:31:00Z' });
  await page.clock.runFor(31_000);
  await expect(panel(page)).toContainText('Brak alarmów w obwodach');
});

test('without the shapes the list still works and the page says what is missing', async ({ page }) => {
  await page.route('**/geo/rejony-ua.json', (route) => route.fulfill({ status: 500, body: '' }));
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('Nie udało się wczytać granic rejonów');
  await expect(panel(page).getByRole('button', { name: /Rejon kowelski/ })).toBeVisible();
  await page.unroute('**/geo/rejony-ua.json');
  await page.locator('#ua-close').click();
  await page.locator('#ua-toggle').click();
  await expect(page.locator('path.raion')).toHaveCount(17);
  await expect(panel(page)).not.toContainText('Nie udało się');
});

test('the history and the demo do not have the layer', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await page.getByRole('button', { name: 'Historia' }).click();
  await expect(page.locator('#ua-toggle')).toHaveCount(0);
  await expect(page.locator('path.raion')).toHaveCount(0);
  await page.goto('/?dane=demo');
  await page.locator('#map svg path.area').first().waitFor();
  await expect(page.locator('#ua-toggle')).toHaveCount(0);
});
