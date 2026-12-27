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

async function open(page: Page, answer: () => object | null, rcb: string | null = view) {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (r) => (rcb ? r.fulfill({ contentType: 'application/json', body: rcb }) : r.fulfill({ status: 503, json: { error: 'no_data_yet: x' } })));
  await page.route('**/data/alarmy-ua.json', (r) => {
    const body = answer();
    return body ? r.fulfill({ json: body }) : r.fulfill({ status: 503, json: { error: 'no_data_yet: x' } });
  });
  await page.goto('/ukraina');
}
const near = (page: Page) => page.getByRole('button', { name: 'Przy Polsce' }).click();
const verdict = (page: Page) => page.locator('#verdict');
/** The RCB file with one alert in force of this title. */
const withAlert = (title: string) => {
  const data = JSON.parse(view);
  const snap = data.snapshots.at(-1);
  const like = snap.alerts.find((a: { source: string }) => a.source === 'rcb-alert');
  snap.alerts = [{ ...like, key: 'rcb-alert/x', title, exercise: false, state: 'active', areas: ['0662'], valid_from: '2026-12-21T15:00:00Z', valid_until: '2026-12-21T20:00:00Z', issued_at: '2026-12-21T15:00:00Z' }];
  return JSON.stringify(data);
};

test('says first whether there is an alarm near Poland, then where and how far', async ({ page }) => {
  await open(page, () => file());
  await expect(verdict(page).locator('h2')).toHaveText('Alarm w 3 rejonach przy Polsce');
  await expect(verdict(page)).toContainText('Pierwszy trwa od 16:06. Najwyższy poziom: czerwony');
  await near(page);
  const rows = page.locator('#ua-list li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Rejon jaworowski');
  await expect(rows.nth(0)).toContainText('źródło podało tylko poziom');
  await expect(rows.nth(0)).toContainText('Obwód lwowski, przy granicy z Polską');
  await expect(page.locator('[data-uid="39"]').last()).toContainText('część rejonu');
  await expect(page.locator('#ua-list')).toContainText('ok. 30 km od Polski');
  await expect(page.locator('.sm-legend')).toContainText('Jaśniejszy kolor: część rejonu');
  await expect(page.locator('.um-place')).toHaveCount(17);
  await expect(page.locator('.um-place--yellow')).toHaveCount(2);
  await expect(page.locator('.um-place--red')).toHaveCount(1);
});

test('all of Ukraine by oblast comes first, the raions next to Poland on request', async ({ page }) => {
  await open(page, () => file());
  await expect(page.getByRole('button', { name: 'Cała Ukraina' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.um-oblast')).toHaveCount(27);
  await expect(page.locator('#ua-list li')).toHaveCount(2);
  await expect(page.locator('#ua-list')).toContainText('Alarm powietrzny: rakiety balistyczne');
  await expect(page.locator('#ua-standing')).toContainText('Alarmy dłuższe niż dwa tygodnie: 1');
  await expect(page.locator('.um-city text')).toHaveText(['Lwów', 'Kijów', 'Charków', 'Odessa', 'Dniepr', 'Krym']);
  // Poland is a neighbour like the others, without its voivodeships.
  await expect(page.locator('.um-poland')).toHaveCount(1);
  await expect(page.locator('.um-land-name')).toHaveText(['Polska', 'Białoruś', 'Rosja', 'Słowacja', 'Węgry', 'Rumunia', 'Mołdawia', 'Morze Czarne']);
  await expect(page.locator('.um-place--standing')).toHaveCount(10);
  // One raion of Volyn, and all five of the oblast of Chernihiv.
  await expect(page.locator('.um-place--yellow')).toHaveCount(1);
  await expect(page.locator('.um-place--red')).toHaveCount(5);
  await expect(page.locator('.sm-legend')).toContainText('Alarm trwa stale');
  await page.locator('.um-place[data-uid="29"]').first().click();
  await expect(page.locator('#ua-picked')).toHaveText('Krym: alarm trwa stale od 10 grudnia 2022');
  await near(page);
  await expect(page.locator('.um-place')).toHaveCount(17);
  await page.getByRole('button', { name: 'Cała Ukraina' }).click();
  await expect(page.locator('.um-oblast')).toHaveCount(27);
});

test('without the list for the whole country the answer for Poland stays', async ({ page }) => {
  await open(page, () => file(ALARMS, { country: null }));
  await expect(page.locator('.ua-page__map')).toContainText('Nie mamy teraz listy alarmów dla całej Ukrainy');
  await expect(verdict(page).locator('h2')).toHaveText('Alarm w 3 rejonach przy Polsce');
  await near(page);
  await expect(page.locator('#ua-list li')).toHaveCount(3);
});

test('a place picked on the map is told under it, also one without an alarm', async ({ page }) => {
  await open(page, () => file());
  await near(page);
  await page.locator('.um-place[data-uid="41"]').click();
  await expect(page.locator('#ua-picked')).toHaveText('Rejon kamieński: bez alarmu');
  await page.locator('.um-place[data-uid="40"]').click();
  await expect(page.locator('#ua-picked')).toHaveText('Rejon kowelski: poziom żółty');
  await expect(page.locator('#ua-list .is-picked')).toContainText('Rejon kowelski');
});

test('no alarm is said only of a fresh read; a failed one leaves it unknown', async ({ page }) => {
  let body: object | null = file([]);
  await open(page, () => body);
  await near(page);
  await expect(verdict(page).locator('h2')).toHaveText('Przy Polsce nie ma teraz alarmu');
  await expect(page.locator('.ua-page__map')).toContainText('Brak alarmów w obwodach');
  body = null;
  await page.clock.runFor(4 * 60_000);
  await expect(verdict(page).locator('h2')).toHaveText('Nie wiemy, czy przy Polsce trwa alarm');
  await expect(verdict(page)).toContainText('Ostatni udany odczyt jest z 16:30');
  await page.clock.fastForward(60 * 60_000);
  await expect(page.locator('.ua-page__map')).toContainText('Nie wiemy, gdzie trwają alarmy');
  await expect(page.locator('.ua-page__map')).not.toContainText('Brak alarmów');
});

test('out of date alarms lose their colours and how long they last', async ({ page }) => {
  let up = true;
  await open(page, () => (up ? file() : null));
  await near(page);
  await expect(page.locator('.um-place--red')).toHaveCount(1);
  up = false;
  await page.clock.runFor(4 * 60_000);
  await expect(page.locator('.um-place--stale')).toHaveCount(3);
  await expect(page.locator('.um-place--red')).toHaveCount(0);
  await expect(page.locator('#ua-list')).not.toContainText('trwa');
});

test('a threat in Poland stands out and is apart from the alarms in Ukraine', async ({ page }) => {
  await open(page, () => file([]), withAlert('Zagrożenie atakiem z powietrza'));
  const poland = page.locator('#poland');
  await expect(poland).toHaveClass(/verdict--threat/);
  await expect(poland).toContainText('Obowiązuje alert RCB o zagrożeniu z powietrza');
  await expect(poland).toContainText('Chełm');
  await expect(poland.getByRole('link', { name: /schronienia/ })).toHaveAttribute('href', '/schronienie');
  await expect(verdict(page).locator('h2')).toHaveText('Przy Polsce nie ma teraz alarmu');
});

test('an attack on Ukraine told by RCB is not a threat in Poland', async ({ page }) => {
  await open(page, () => file(), withAlert('Atak powietrzny na Ukrainę'));
  await expect(page.locator('#poland')).toContainText('W tych powiatach nie ogłoszono zagrożenia');
  await expect(page.locator('#poland')).not.toHaveClass(/verdict--threat/);
});

test('without the file of RCB the alarms still show, and Poland is unknown', async ({ page }) => {
  await open(page, () => file(), null);
  await expect(verdict(page).locator('h2')).toHaveText('Alarm w 3 rejonach przy Polsce');
  await expect(page.locator('#poland')).toContainText('Nie udało się wczytać alertów RCB');
});

test('alerts of other countries have their own list, without those of Poland', async ({ page }) => {
  const abroad = (id: string, place: string, poland: boolean) => ({ id, place, within: null, poland, type: 'air_raid', threats: ['drones'], since: '2026-12-21T15:10:00Z' });
  let body = file(ALARMS, { abroad: [abroad('70', 'Vilniaus apskritis', false), abroad('71', 'Люблінське воєводство', true)] });
  await open(page, () => body);
  await expect(page.locator('#ua-abroad li')).toHaveCount(1);
  await expect(page.locator('#ua-abroad')).toContainText('Vilniaus apskritis');
  await expect(page.locator('#ua-abroad')).toContainText('Alarm powietrzny: drony, od 16:10');
  await expect(verdict(page).locator('h2')).toHaveText('Alarm w 3 rejonach przy Polsce');
  body = file(ALARMS, { last_success: '2026-12-21T15:31:00Z' });
  await page.clock.runFor(31_000);
  await expect(page.locator('#ua-abroad')).toHaveCount(0);
});

test('without the shapes the list is complete', async ({ page }) => {
  await page.route('**/geo/rejony-ua.json', (r) => r.fulfill({ status: 500, body: '' }));
  await open(page, () => file());
  await near(page);
  await expect(page.locator('.ua-page__map')).toContainText('Nie udało się wczytać mapy');
  await expect(page.locator('#ua-list li')).toHaveCount(3);
});

test('nothing runs off the screen, and the pages lead to it', async ({ page }) => {
  await open(page, () => file());
  await page.locator('#ua-list').waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/syreny');
  await page.getByRole('link', { name: 'Alarmy na Ukrainie przy granicy z Polską' }).click();
  await expect(page).toHaveURL(/\/ukraina$/);
  await expect(page.locator('h1')).toHaveText('Alarmy na Ukrainie');
});
