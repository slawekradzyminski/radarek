import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The shapes are the real file; the alarms are made up.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const NOW = '2026-12-21T15:30:30Z';
const alarm = (id: string, region: string | null, over = {}) => ({ id, region, part: null, raion: false, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-21T15:06:00Z', ...over });
/** The same alarms as the Worker gives them for the oblasts next to Poland: the button counts these. */
const near = (id: string, raions: string[], level = 'yellow') => ({ id, raions, part: null, type: 'air_raid', level, threats: ['drones'], since: '2026-12-21T15:06:00Z' });
const NEAR = [near('1', ['40']), near('2', ['88', '89', '90', '91', '92', '93', '94'], 'red')];
const file = (country: unknown[] | null, over = {}) => ({ last_check: '2026-12-21T15:30:00Z', last_success: '2026-12-21T15:30:00Z', last_error: null, source_updated: null, last_modified: null, alarms: country?.length ? NEAR : [], country, ...over });
const ALARMS = [
  alarm('1', '8', { part: 'Ковельський район', raion: true }),
  alarm('2', '27', { level: 'red', threats: [] }),
  alarm('3', '25', { level: 'red', threats: ['ballistic_missiles'], since: '2026-12-21T15:20:00Z' }),
  alarm('4', null, { part: 'Нова громада' }),
  alarm('5', '29', { level: 'red', threats: [], since: '2022-12-10T22:00:00Z' }),
];

const drone = (id: string, lat: number, lon: number, over = {}) => ({ id, kind: 'uav', model: null, at: { lat, lon }, heading: 250, place: 'Ковель', toward: true, region: '8', count: null, reports: 2, within_km: 4, seen: '2026-12-21T15:28:00Z', old: false, ...over });
const sky = (drones: unknown[], over = {}) => ({ source_time: '2026-12-21T15:30:00Z', drones, missed: 0, ...over });
const DRONES = [
  drone('1', 51.2, 24.9),
  drone('2', 51.6, 31.2, { region: '25', heading: null, toward: false, seen: '2026-12-21T15:20:00Z' }),
  drone('3', 0, 0, { region: '25', at: null, heading: null, place: null }),
  // Lublin: not shown.
  drone('4', 51.25, 22.57),
];

async function open(page: Page, answer: () => object | null, url = '/', drones: () => object | null = () => sky([])) {
  const reads = { count: 0 };
  await page.clock.install({ time: new Date(NOW) });
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/data/alarmy-ua.json', (route) => {
    reads.count++;
    const body = answer();
    return body ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }) : route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no_data_yet: x"}' });
  });
  await page.route('**/data/drony-ua.json', (route) => {
    const body = drones();
    return body ? route.fulfill({ json: body }) : route.fulfill({ status: 502, json: { error: 'network: x' } });
  });
  await page.goto(url);
  await page.locator('#map svg path.area').first().waitFor();
  return reads;
}
const panel = (page: Page) => page.locator('#ua-panel');
const openList = (page: Page) => page.locator('#ua-regions > summary').click();
const row = (page: Page, key: 'alarms' | 'drones' | 'missiles') => page.locator(`#ua-key-${key}`);

test('the layer is off until asked for, and leaves the Polish alerts as they were', { tag: '@phone' }, async ({ page, isMobile }) => {
  await open(page, () => file(ALARMS));
  // The danger of forest fires comes in a file of its own, a moment after the list.
  await expect(page.locator('#fold-fire .fold__note')).not.toBeEmpty();
  const list = await page.locator('#list').innerText();
  const answer = await page.locator('.answer').innerText();
  await expect(page.locator('path.raion')).toHaveCount(0);
  await page.locator('#ua-toggle').click();
  await expect(page.locator('path.raion')).toHaveCount(27);
  await expect(page.locator('path.raion--yellow')).toHaveCount(1);
  await expect(page.locator('path.raion--red')).toHaveCount(2);
  await expect(row(page, 'alarms')).toContainText('3 obwody');
  await expect(row(page, 'alarms')).toContainText('drony 1');
  // The panel is the legend: nothing is said twice.
  await expect(page.locator('#legend')).not.toContainText('Ukraina');
  await expect(panel(page)).toContainText('Dotyczy Ukrainy, nie Polski');
  // Poland folds to one line, and an alert in force stays in sight in it.
  await expect(page.locator('.answer')).toBeHidden();
  await expect(page.locator('#pl-open')).toContainText('Alert RCB w 5 powiatach');
  await expect(page.locator('#pl-open')).toContainText('Zagrożenie atakiem z powietrza');
  await expect(page.locator(isMobile ? '.switch__side--alarm' : '.line--alarm')).toHaveCount(1);
  if (isMobile) await page.locator('#pl-open').click();
  else {
    await expect(page.locator('#ua-toggle')).toHaveCount(0);
    await expect(page.locator('#ua-close')).toBeFocused();
    await page.locator('#ua-close').click();
    await expect(page.locator('#ua-toggle')).toBeFocused();
  }
  expect(await page.locator('#list').innerText()).toBe(list);
  expect(await page.locator('.answer').innerText()).toBe(answer);
  await expect(page.locator('path.raion')).toHaveCount(0);
});

test('one country is open at a time; a county picked on the map unfolds Poland', { tag: '@phone' }, async ({ page, isMobile }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await expect(page.locator('h1:visible')).toHaveText('Ukraina teraz');
  await page.locator('#pl-open').click();
  await expect(page.locator('h1:visible')).toHaveText('Teraz w Polsce');
  await expect(panel(page)).toHaveCount(0);
  await page.locator('#ua-toggle').click();
  await page.clock.runFor(1500);
  const county = page.locator('path.area-0662');
  if (isMobile) await county.tap();
  else await county.click();
  await expect(page.locator('h1:visible')).toHaveText('Chełm');
  await expect(panel(page)).toHaveCount(0);
});

test('a phone has one switch between the countries, always in the same place', { tag: '@phone' }, async ({ page, isMobile }) => {
  await open(page, () => file(ALARMS));
  const [poland, ukraine] = [page.locator('#pl-open'), page.locator('#ua-toggle')];
  if (!isMobile) return expect(page.locator('.switch')).toHaveCount(0);
  await expect(page.locator('#ua-map-toggle')).toHaveCount(0);
  await expect(ukraine).toContainText('alarm: 3 obwody');
  await expect(ukraine).toContainText('przy Polsce: 8');
  await expect(poland).toHaveAttribute('aria-pressed', 'true');
  const place = await ukraine.boundingBox();
  await ukraine.click();
  await expect(panel(page)).toBeVisible();
  // Nothing else opens or closes a country.
  await expect(page.locator('#ua-close')).toHaveCount(0);
  await expect(ukraine).toHaveAttribute('aria-pressed', 'true');
  await expect(poland).toHaveAttribute('aria-pressed', 'false');
  await expect(ukraine).toBeFocused();
  expect(await ukraine.boundingBox()).toEqual(place);
  // The open country again: nothing changes.
  await ukraine.click();
  await expect(panel(page)).toBeVisible();
  await poland.click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('.answer')).toBeVisible();
  await expect(poland).toBeFocused();
  // A picked county gives its name to the side of Poland.
  await page.goto('/powiat-klodzki');
  await expect(poland).toContainText('kłodzki');
});

test('folded Poland says that there is no alert, when there is none', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.unroute('**/data/imgw.json');
  const data = JSON.parse(view);
  const snap = data.snapshots.at(-1);
  const gone = new Set(snap.alerts.filter((a: { source: string }) => data.sources.find((s: { id: string }) => s.id === a.source).category === 'rcb').map((a: { key: string }) => a.key));
  snap.alerts = snap.alerts.filter((a: { key: string }) => !gone.has(a.key));
  for (const code in snap.by_area) snap.by_area[code] = snap.by_area[code].filter((x: { key: string }) => !gone.has(x.key));
  await page.route('**/data/imgw.json', (r) => r.fulfill({ json: data }));
  await page.reload();
  await page.locator('#ua-toggle').click();
  await expect(page.locator('#pl-open')).toContainText('Brak alertów');
  await expect(page.locator('.line--calm')).toHaveCount(1);
});

/** The whole button is on the map. */
const inside = (page: Page) => page.evaluate(() => {
  const [b, m] = ['#ua-map-toggle', '#map'].map((s) => document.querySelector(s)!.getBoundingClientRect());
  // The column lies over the left of the map.
  const left = document.querySelector('.box')!.getBoundingClientRect().right;
  return b.left >= left && b.right <= m.right && b.top >= m.top && b.bottom <= m.bottom;
});
/** How many counties lie under the button. */
const covered = (page: Page) => page.evaluate(() => {
  const b = document.querySelector('#ua-map-toggle')!.getBoundingClientRect();
  return [...document.querySelectorAll<SVGGeometryElement>('path.area')].filter((p) => {
    const to = p.getScreenCTM()!.inverse();
    for (let x = b.left; x <= b.right; x += 6) for (let y = b.top; y <= b.bottom; y += 6) if (p.isPointInFill(new DOMPoint(x, y).matrixTransform(to))) return true;
    return false;
  }).length;
});

test('the button lies beside Poland on the map, and stays in view over another part of it', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await expect(page.locator('#ua-map-toggle')).toContainText('przy Polsce: 8');
  await page.clock.runFor(1500);
  expect(await inside(page)).toBe(true);
  expect(await covered(page)).toBe(0);
  await page.clock.runFor(4 * 60_000);
  await expect(page.locator('#ua-map-toggle')).toContainText('nie wiemy');
  await expect.poll(() => covered(page)).toBe(0);
  await page.goto('/powiat-klodzki');
  await page.locator('#ua-map-toggle').waitFor();
  await page.clock.runFor(1500);
  expect(await inside(page)).toBe(true);
});

test('in windows of other sizes neither the column nor the button hides a county', async ({ page }) => {
  for (const [width, height] of [[768, 1024], [1024, 768], [1920, 900]]) {
    await page.setViewportSize({ width, height });
    await open(page, () => file(ALARMS));
    await page.clock.runFor(1500);
    await expect
      .poll(() => page.evaluate(() => {
        const right = document.querySelector('.box')!.getBoundingClientRect().right;
        return [...document.querySelectorAll('path.area')].filter((p) => { const b = p.getBoundingClientRect(); return b.left < right || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight; }).length;
      }))
      .toBe(0);
    expect(await inside(page)).toBe(true);
    expect(await covered(page)).toBe(0);
  }
});

test('the button follows its own width, which changes when the font arrives', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.clock.runFor(1500);
  const right = () => page.locator('#ua-map-toggle').evaluate((b) => Math.round(document.querySelector('#map')!.getBoundingClientRect().right - b.getBoundingClientRect().right));
  const before = await right();
  await page.locator('#ua-map-toggle').evaluate((b) => (b.style.paddingLeft = '40px'));
  await expect.poll(right).toBeGreaterThanOrEqual(Math.min(before, 8));
});

test('the button on the map opens Ukraine too, and gets the keyboard back', async ({ page }) => {
  await open(page, () => file(ALARMS));
  const button = page.locator('#ua-map-toggle');
  await expect(button).toHaveClass(/ua-toggle--red/);
  await button.click();
  await expect(panel(page)).toBeVisible();
  await expect(button).toHaveCount(0);
  await page.locator('#ua-close').click();
  await expect(button).toBeFocused();
  await page.locator('#ua-toggle').click();
  await page.locator('#ua-close').click();
  await expect(page.locator('#ua-toggle')).toBeFocused();
});

test('all of Ukraine fits on the map after the switch, and the panel hides neither it nor the border', { tag: '@phone' }, async ({ page, isMobile }) => {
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
  const hidden = () => page.evaluate(() => {
    const right = document.querySelector('#ua-panel')!.getBoundingClientRect().right;
    const under = (code: string) => document.querySelector(`path.area-${code}`)!.getBoundingClientRect().left < right;
    // Warsaw and Rzeszów stay beside the panel, so the way to Poland can be judged.
    return { ukraine: [...document.querySelectorAll('path.raion')].filter((r) => r.getBoundingClientRect().left < right).length, poland: ['1465', '1863'].filter(under) };
  });
  // The map may still be on its way.
  await expect.poll(hidden).toEqual({ ukraine: 0, poland: [] });
});

test('folded Ukraine says how many oblasts have an alarm, and whether one is near Poland', async ({ page }) => {
  let body: object | null = file(ALARMS);
  await open(page, () => body);
  const button = page.locator('#ua-toggle');
  await expect(button).toContainText('alarm: 3 obwody');
  await expect(button).toContainText('przy Polsce: 8');
  await expect(button.locator('.ua__mark--red')).toHaveCount(1);
  body = file([], { last_success: '2026-12-21T15:31:00Z' });
  await page.clock.runFor(61_000);
  await expect(button).toContainText('bez nowych alarmów');
  await expect(button).toContainText('przy Polsce: brak');
  body = null;
  await page.clock.runFor(5 * 60_000);
  await expect(button).toContainText('nie wiemy');
  await expect(button).not.toContainText('alarm');
});

test('without the list of the country the page says so, and claims nothing', async ({ page }) => {
  await open(page, () => file(null));
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('Nie mamy teraz listy alarmów dla całej Ukrainy');
  await expect(panel(page)).not.toContainText('brak bieżących');
});

test('an oblast says the threat its source gave, and says so when it gave none', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await openList(page);
  await panel(page).getByRole('button', { name: /Obwód wołyński/ }).click();
  await expect(panel(page)).toContainText('Alarm powietrzny: drony');
  await expect(panel(page)).toContainText('Poziom żółty, od 16:06, trwa 24 min');
  await panel(page).getByRole('button', { name: 'Wszystkie obwody' }).click();
  await panel(page).getByRole('button', { name: /Obwód lwowski/ }).click();
  await expect(panel(page)).toContainText('Źródło podało tylko poziom alarmu');
  await page.locator('#ua-more summary').click();
  await expect(page.locator('#ua-more')).toContainText('Trzeba od razu zejść do schronu');
});

test('part of an oblast, an unknown place and an alarm of years are told apart', async ({ page }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('część obwodu');
  await expect(panel(page)).toContainText('Нова громада');
  await expect(panel(page)).toContainText('Nie umiemy pokazać tego miejsca na mapie');
  await expect(page.locator('#ua-standing')).toContainText('Alarmy dłuższe niż dwa tygodnie: 1');
  await expect(page.locator('path.raion--standing')).toHaveCount(1);
  await expect(row(page, 'alarms')).toContainText('stałe 1');
});

test('a click on an oblast of the map opens it', { tag: '@phone' }, async ({ page, isMobile }) => {
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await page.clock.runFor(1500);
  const raion = page.locator('path.raion-4');
  await raion.scrollIntoViewIfNeeded();
  if (isMobile) await raion.tap();
  else await raion.click();
  await expect(panel(page).locator('h2')).toHaveText('Obwód winnicki');
  await expect(panel(page)).toContainText('Bez alarmu.');
});

test('when reads fail the alarms go out of date, not away; after an hour nothing is claimed', async ({ page }) => {
  let up = true;
  await open(page, () => (up ? file(ALARMS) : null));
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('Sprawdzono');
  // The jump of the clock would cut off a shape file still on its way.
  await expect(page.locator('path.raion')).toHaveCount(27);
  up = false;
  await page.clock.runFor(4 * 60_000);
  await expect(panel(page)).toContainText('Dane nieaktualne, z 16:30');
  await expect(page.locator('path.raion--stale')).toHaveCount(3);
  await expect(row(page, 'alarms')).toContainText('nieaktualne');
  await expect(page.locator('#ua-regions .ua__list')).not.toContainText('trwa');
  await page.clock.fastForward(60 * 60_000);
  await expect(panel(page)).toContainText('Nie wiemy, czy trwają alarmy');
  await expect(page.locator('path.raion--stale')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('brak bieżących');
});

test('no data at all is not "no alarms", and an empty fresh list is', async ({ page }) => {
  let body: object | null = null;
  await open(page, () => body);
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('Nie wiemy, czy trwają alarmy');
  body = file([], { last_success: '2026-12-21T15:31:00Z' });
  await page.clock.runFor(31_000);
  await expect(panel(page)).toContainText('brak bieżących');
});

test('without the shapes the list still works and the page says what is missing', async ({ page }) => {
  await page.route('**/geo/obwody-ua.json', (route) => route.fulfill({ status: 500, body: '' }));
  await open(page, () => file(ALARMS));
  await page.locator('#ua-toggle').click();
  await expect(panel(page)).toContainText('Nie udało się wczytać granic obwodów');
  await openList(page);
  await expect(panel(page).getByRole('button', { name: /Obwód wołyński/ })).toBeVisible();
  await page.unroute('**/geo/obwody-ua.json');
  await page.locator('#ua-close').click();
  await page.locator('#ua-toggle').click();
  await expect(page.locator('path.raion')).toHaveCount(27);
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

test('drones come with the layer: marked where a point is known, never over Poland', async ({ page }) => {
  let reads = 0;
  await open(page, () => file(ALARMS), '/', () => (reads++, sky(DRONES)));
  expect(reads).toBe(0);
  await page.locator('#ua-toggle').click();
  const drones = row(page, 'drones');
  await expect(page.locator('#map .drone-mark')).toHaveCount(2);
  await expect(page.locator('#map .drone-mark--old')).toHaveCount(1);
  await expect(drones).toContainText('uderzeniowe 3');
  await expect(drones).toContainText('bez świeżej pozycji 1');
  await expect(drones).toContainText('bez miejsca na mapie 1');
  await expect(panel(page)).toContainText(/Najbliżej Polski: dron, ok\. \d+0 km/);
  // Always in view: the source asks for it.
  await expect(panel(page).locator('.ua__note').getByRole('link', { name: 'NEPTUN' })).toHaveAttribute('href', 'https://neptun.in.ua/');
  // The other drone's course is not known: the same mark without a beak.
  await expect(page.locator('#map .drone-mark__beak')).toHaveCount(1);
  await expect(page.locator('#map .drone-mark__shape')).toHaveCount(2);
  await openList(page);
  await expect(page.locator('#ua-regions')).toContainText('Zgłoszenia: 2 drony');
  await panel(page).getByRole('button', { name: /Obwód wołyński/ }).click();
  await expect(panel(page).locator('.ua__reports li')).toContainText('Leci w stronę: Kowel, obwód wołyński. Ok. ');
  await drones.getByLabel('Drony').click();
  await expect(drones).toContainText('ukryte');
  await expect(page.locator('#map .drone-mark')).toHaveCount(0);
  await expect(page.locator('path.raion')).toHaveCount(27);
});

test('a drone on the map tells how old and how exact its position is', { tag: '@phone' }, async ({ page, isMobile }) => {
  await open(page, () => file(ALARMS), '/', () => sky(DRONES));
  await page.locator('#ua-toggle').click();
  await page.clock.runFor(1500);
  const mark = page.locator('#map .drone').first();
  await mark.scrollIntoViewIfNeeded();
  // A tap leaves the pointer over the map, where an oblast may tell its name too.
  const tip = page.locator('.area-tip', { hasText: 'Dron' });
  if (isMobile) await mark.tap();
  else await mark.hover();
  await expect(tip).toContainText('Pozycja przybliżona, do ok. 4 km');
  await expect(tip).toContainText('Leci w stronę: Kowel, obwód wołyński');
  await expect(tip).toContainText(/Ok\. \d+0 km od Polski/);
});

test('no drones reported is not "no drones", and a failure is neither', async ({ page }) => {
  let body: object | null = null;
  await open(page, () => file(ALARMS), '/', () => body);
  await page.locator('#ua-toggle').click();
  const drones = row(page, 'drones');
  await expect(drones).toContainText('nie wiemy');
  body = sky([], { source_time: '2026-12-21T15:31:00Z' });
  await page.clock.runFor(31_000);
  await expect(drones).toContainText('Nie znaczy to, że dronów nie ma');
});

test('drones go out of date, and after ten minutes leave the map', async ({ page }) => {
  let up = true;
  await open(page, () => file(ALARMS), '/', () => (up ? sky(DRONES) : null));
  await page.locator('#ua-toggle').click();
  await expect(page.locator('#map .drone-mark')).toHaveCount(2);
  up = false;
  await page.clock.runFor(4 * 60_000);
  await expect(panel(page)).toContainText('Pozycje nieaktualne');
  await expect(page.locator('#map .drone-mark--old')).toHaveCount(2);
  await page.clock.runFor(7 * 60_000);
  await expect(page.locator('#map .drone-mark')).toHaveCount(0);
  await expect(row(page, 'drones')).toContainText('nie wiemy');
});

test('each kind of drone has its own mark, and the model is told when the source names it', async ({ page }) => {
  await open(page, () => file(ALARMS), '/', () => sky([drone('1', 50.8, 26, { model: 'Shahed' }), drone('2', 49.5, 30, { kind: 'recon' }), drone('3', 47.5, 34, { kind: 'fpv', heading: null })]));
  await page.locator('#ua-toggle').click();
  for (const kind of ['uav', 'recon', 'fpv']) await expect(page.locator(`#map .drone-mark--${kind}`)).toHaveCount(1);
  await expect(row(page, 'drones')).toContainText('uderzeniowe 1');
  await expect(row(page, 'drones')).toContainText('rozpoznawcze 1');
  await expect(row(page, 'drones')).toContainText('FPV 1');
  await openList(page);
  await panel(page).getByRole('button', { name: /Obwód wołyński/ }).click();
  await expect(panel(page).locator('.ua__reports li').first()).toContainText('Dron uderzeniowy Shahed. Leci w stronę: Kowel');
});

test('missiles have their own marks and switch, and leave the map sooner than drones', async ({ page }) => {
  const missiles = [drone('m1', 49.2, 33.2, { kind: 'missile', model: 'Kalibr', region: '19' }), drone('m2', 48.4, 34.3, { kind: 'ballistic', heading: null, region: '9' }), drone('m3', 47.7, 36.3, { kind: 'kab', heading: null, region: '12' })];
  let up = true;
  await open(page, () => file(ALARMS), '/', () => sky(DRONES.slice(0, 1), up ? { missiles } : { missiles, source_time: '2026-12-21T15:40:00Z' }));
  await page.locator('#ua-toggle').click();
  for (const kind of ['missile', 'ballistic', 'kab']) await expect(page.locator(`#map .drone-mark--${kind}`)).toHaveCount(1);
  const line = row(page, 'missiles');
  for (const text of ['manewrujące 1', 'balistyczne 1', 'bomby KAB 1']) await expect(line).toContainText(text);
  await line.getByLabel('Rakiety').click();
  await expect(page.locator('#map .drone-mark')).toHaveCount(1);
  await line.getByLabel('Rakiety').click();
  await expect(page.locator('#map .drone-mark')).toHaveCount(4);
  up = false;
  await page.clock.runFor(9 * 60_000);
  await expect(page.locator('#map .drone-mark')).toHaveCount(1);
  await expect(line).toContainText('Nie znaczy to, że rakiet nie ma');
});

test('the colours of the alarms can be turned off, and the drones stay', async ({ page }) => {
  await open(page, () => file(ALARMS), '/', () => sky(DRONES));
  await page.locator('#ua-toggle').click();
  await expect(page.locator('path.raion--red')).toHaveCount(2);
  await row(page, 'alarms').getByLabel('Alarmy').click();
  await expect(page.locator('path.raion--red, path.raion--yellow, path.raion--standing')).toHaveCount(0);
  await expect(page.locator('#map .drone-mark')).toHaveCount(2);
});
