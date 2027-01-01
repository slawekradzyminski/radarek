import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The shapes are the real files; the alarms are made up.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const T = '2026-12-21T15:30:00Z';
const alarm = (id: string, raions: string[], over = {}) => ({ id, raions, part: null, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-21T15:06:00Z', ...over });
const far = (id: string, region: string, over = {}) => ({ id, region, part: null, raion: false, type: 'air_raid', level: 'red', threats: [], since: '2026-12-21T15:20:00Z', ...over });
const ALARMS = [alarm('1', ['40']), alarm('2', ['93'], { level: 'red', threats: [] }), alarm('3', ['39'], { part: 'Громада' })];
const COUNTRY = [far('1', '8', { part: 'Ковельський район', raion: true, level: 'yellow' }), far('5', '25', { threats: ['ballistic_missiles'] }), far('6', '29', { since: '2022-12-10T22:00:00Z' })];
const file = (alarms: unknown[] = ALARMS, over = {}) => ({ last_check: T, last_success: T, last_error: null, source_updated: null, last_modified: null, alarms, country: COUNTRY, abroad: [], ...over });

const drone = (id: string, lat: number, lon: number, over = {}) => ({ id, kind: 'uav', model: null, at: { lat, lon }, heading: 250, place: 'Ковель', toward: true, region: '8', count: null, reports: 2, within_km: 4, seen: '2026-12-21T15:28:00Z', old: false, ...over });

async function open(page: Page, answer: () => object | null, drones: () => object[] | null = () => []) {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/alarmy-ua.json', (r) => {
    const body = answer();
    return body ? r.fulfill({ json: body }) : r.fulfill({ status: 503, json: { error: 'no_data_yet: x' } });
  });
  await page.route('**/data/drony-ua.json', (r) => {
    const list = drones();
    return list ? r.fulfill({ json: { source_time: T, drones: list, missed: 0 } }) : r.fulfill({ status: 502, json: { error: 'network: x' } });
  });
  await page.goto('/ukraina');
}
const verdict = (page: Page) => page.locator('#verdict');

test('says in how many places there is an alarm, and nothing about Poland', async ({ page }) => {
  await open(page, () => file());
  await expect(verdict(page).locator('h2')).toHaveText('Alarm w 2 obwodach');
  await expect(verdict(page)).toContainText('Najwyższy poziom: czerwony');
  // Only its name on the map, as of any neighbour, and that no drones are shown there.
  await expect(page.locator('main').getByText(/Polsk|Polsce/)).toHaveText(['Polska', /Nie pokazujemy pozycji nad Polską/, /^Dotyczy Ukrainy, nie Polski/]);
  await expect(page).toHaveTitle('Alarmy na Ukrainie · Radarek');
});

test('the map is as wide as the page', { tag: '@phone' }, async ({ page }) => {
  await open(page, () => file());
  await page.locator('.um-place').first().waitFor();
  const map = await page.locator('.ua-map').boundingBox();
  const main = await page.locator('main').boundingBox();
  expect(map!.width).toBeGreaterThanOrEqual(main!.width - 40);
  // No name is cut at the edge.
  await expect(page.locator('.ua-map .land-label', { hasText: 'Polska' })).toBeVisible();
  for (const name of await page.locator('.ua-map .land-label:visible').all()) expect((await name.boundingBox())!.x).toBeGreaterThanOrEqual(map!.x);
});

test('the map colours raions, and the list tells of oblasts', async ({ page }) => {
  await open(page, () => file());
  await expect(page.locator('.um-oblast')).toHaveCount(27);
  await expect(page.locator('#ua-list li')).toHaveCount(2);
  await expect(page.locator('#ua-list')).toContainText('Alarm powietrzny: rakiety balistyczne');
  await expect(page.locator('#ua-standing')).toContainText('Alarmy dłuższe niż dwa tygodnie: 1');
  await expect(page.locator('.um-city, .raion-label')).toHaveText(['Kijów', 'Lwów', 'Charków', 'Odessa', 'Dniepr', 'Krym']);
  // Poland is a neighbour like the others, without its voivodeships.
  await expect(page.locator('.um-poland')).toHaveCount(1);
  for (const name of ['Polska', 'Białoruś', 'Rosja', 'Słowacja', 'Węgry', 'Rumunia', 'Mołdawia', 'Morze Czarne']) await expect(page.locator(`.ua-map .land-label[data-name="${name}"]`)).toHaveCount(1);
  await expect(page.locator('.um-place--standing')).toHaveCount(10);
  // One raion of Volyn, and all five of the oblast of Chernihiv.
  await expect(page.locator('.um-place--yellow')).toHaveCount(1);
  await expect(page.locator('.um-place--red')).toHaveCount(5);
  await expect(page.locator('#ua-key-alarms')).toContainText('stałe 1');
  await page.locator('.um-place[data-uid="29"]').first().click();
  await expect(page.locator('#ua-picked')).toHaveText('Krym: alarm trwa stale od 10 grudnia 2022');
});

test('the map moves, zooms and tells of a place as the one of the home page', async ({ page }) => {
  await open(page, () => file());
  const lviv = page.locator('.um-place[data-uid="27"]').first();
  await lviv.hover();
  await expect(page.locator('.area-tip')).toHaveText('obwód lwowskibez alarmu');
  const width = async () => (await lviv.boundingBox())!.width;
  const before = await width();
  await page.getByRole('button', { name: 'Przybliż' }).click();
  await expect.poll(width).toBeGreaterThan(before * 1.3);
  await expect(page.locator('.ua-map .leaflet-zoom-anim')).toHaveCount(0);
  const x = async () => (await lviv.boundingBox())!.x;
  const [at, box] = [await x(), (await page.locator('.ua-map').boundingBox())!];
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 400, box.y + 200, { steps: 5 });
  // Held still first, so the map does not glide on.
  await page.clock.runFor(200);
  await page.mouse.up();
  await expect.poll(x).toBeGreaterThan(at + 50);
  // A new read recolours the map and leaves it where the person moved it.
  const moved = await x();
  await page.clock.runFor(61_000);
  expect(Math.abs((await x()) - moved)).toBeLessThan(2);
});

test('without the list for the whole country it is unknown where', async ({ page }) => {
  await open(page, () => file(ALARMS, { country: null }));
  await expect(verdict(page).locator('h2')).toHaveText('Nie wiemy, gdzie na Ukrainie trwają alarmy');
  await expect(verdict(page)).toContainText('Nie mamy teraz listy alarmów dla całej Ukrainy');
  await expect(page.locator('.um-place--red, .um-place--yellow')).toHaveCount(0);
});

test('a place picked on the map is told under it, also one without an alarm', { tag: '@phone' }, async ({ page }) => {
  await open(page, () => file());
  await page.locator('.um-place[data-uid="27"]').first().click();
  await expect(page.locator('#ua-picked')).toHaveText('Obwód lwowski: bez alarmu');
  await page.locator('.um-place[data-uid="25"]').first().click();
  await expect(page.locator('#ua-picked')).toHaveText('Obwód czernihowski: poziom czerwony');
  await expect(page.locator('#ua-list .is-picked')).toContainText('Obwód czernihowski');
});

test('no alarm is said only of a fresh read; a failed one leaves it unknown', async ({ page }) => {
  let body: object | null = file([], { country: [] });
  await open(page, () => body);
  await expect(verdict(page).locator('h2')).toHaveText('Na Ukrainie nie ma teraz nowych alarmów');
  body = null;
  await page.clock.runFor(4 * 60_000);
  await expect(verdict(page).locator('h2')).toHaveText('Nie wiemy, gdzie na Ukrainie trwają alarmy');
  await expect(verdict(page)).toContainText('Ostatni udany odczyt jest z 16:30');
  await page.clock.fastForward(60 * 60_000);
  await expect(verdict(page)).toContainText('Nie mamy aktualnych danych');
});

test('out of date alarms lose their colours and how long they last', async ({ page }) => {
  let up = true;
  await open(page, () => (up ? file() : null));
  await expect(page.locator('.um-place--red')).toHaveCount(5);
  up = false;
  await page.clock.runFor(4 * 60_000);
  await expect(page.locator('.um-place--stale')).toHaveCount(6);
  await expect(page.locator('.um-place--red')).toHaveCount(0);
  await expect(page.locator('#ua-list')).not.toContainText('trwa');
});

test('alerts of other countries have their own list, without those of Poland', async ({ page }) => {
  const abroad = (id: string, place: string, poland: boolean) => ({ id, place, within: null, poland, type: 'air_raid', threats: ['drones'], since: '2026-12-21T15:10:00Z' });
  let body = file(ALARMS, { abroad: [abroad('70', 'Vilniaus apskritis', false), abroad('71', 'Люблінське воєводство', true)] });
  await open(page, () => body);
  await expect(page.locator('#ua-abroad li')).toHaveCount(1);
  await expect(page.locator('#ua-abroad')).toContainText('Vilniaus apskritis');
  await expect(page.locator('#ua-abroad')).toContainText('Alarm powietrzny: drony, od 16:10');
  await expect(verdict(page).locator('h2')).toHaveText('Alarm w 2 obwodach');
  body = file(ALARMS, { last_success: '2026-12-21T15:31:00Z' });
  await page.clock.runFor(31_000);
  await expect(page.locator('#ua-abroad')).toHaveCount(0);
});

test('without the shapes the list is complete', async ({ page }) => {
  await page.route('**/geo/rejony-cale-ua.json', (r) => r.fulfill({ status: 500, body: '' }));
  await open(page, () => file());
  await expect(page.locator('.ua-page__map')).toContainText('Nie udało się wczytać mapy');
  await expect(page.locator('#ua-list li')).toHaveCount(2);
});

test('nothing runs off the screen, and the pages lead to it', { tag: '@phone' }, async ({ page }) => {
  await open(page, () => file());
  await page.locator('#ua-regions > summary').click();
  await page.locator('#ua-list').waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  // That page needs the file of alerts, and a fresh checkout has none.
  await page.route('**/data/imgw.json', (r) => r.fulfill({ contentType: 'application/json', body: view }));
  await page.goto('/syreny');
  await page.getByRole('link', { name: 'Alarmy na Ukrainie' }).click();
  await expect(page).toHaveURL(/\/ukraina$/);
  await expect(page.locator('h1')).toHaveText('Alarmy na Ukrainie');
});

test('a read lost when the tab wakes is repeated within seconds', async ({ page }) => {
  let calls = 0;
  await open(page, () => {
    calls += 1;
    if (calls === 2) return null;
    return calls === 1 ? file() : file(ALARMS, { last_success: '2026-12-21T18:30:00Z' });
  });
  await expect(verdict(page)).toContainText('Sprawdzone: 16:30');
  await page.clock.setSystemTime(new Date('2026-12-21T18:30:00Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(verdict(page)).toContainText('Sprawdzone: 19:30');
});

test('drones are on the map, in words under it, and can be turned off', async ({ page }) => {
  // The third is in Lublin: not shown.
  await open(page, () => file(), () => [drone('1', 51.2, 24.9), drone('2', 48.5, 33, { kind: 'recon', heading: null, region: '15', place: 'Знам’янка', toward: false }), drone('3', 51.25, 22.57)]);
  await expect(page.locator('.ua-map .drone')).toHaveCount(2);
  await expect(page.locator('.ua-map .drone .drone-mark__beak')).toHaveCount(1);
  await expect(page.locator('#ua-key-drones')).toContainText('rozpoznawcze 1');
  await page.locator('.ua-map .drone-mark__shape').first().click();
  await expect(page.locator('#ua-picked')).toContainText(/^Dron uderzeniowy\. Leci w stronę: Kowel, obwód wołyński\. Ok\. \d+0 km od Polski\./);
  await page.locator('.um-place[data-uid="15"]').first().click();
  await expect(page.locator('#ua-picked')).toHaveText('Obwód kirowohradzki: bez alarmu');
  await page.locator('#ua-regions > summary').click();
  await page.locator('#ua-list .is-picked summary').click();
  await expect(page.locator('#ua-list .is-picked .ua__reports')).toContainText('Miejsce zgłoszenia: Znamjanka, obwód kirowohradzki');
  await page.getByLabel('Drony').click();
  await expect(page.locator('.ua-map .drone')).toHaveCount(0);
});

test('without the drones the alarms stay, and nothing is claimed of drones', async ({ page }) => {
  await open(page, () => file(), () => null);
  await expect(page.locator('#ua-key-drones')).toContainText('nie wiemy');
  await expect(page.locator('#ua-list li')).toHaveCount(2);
});
