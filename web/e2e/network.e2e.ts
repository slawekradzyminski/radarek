import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';

// A phone that wakes, a lost request, a browser without storage: the page gets by.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const AT = '2026-12-21T15:30:00Z';
const LATER = '2026-12-21T18:30:00Z';
const quiet = (() => {
  const data = JSON.parse(view);
  for (const s of data.snapshots) s.alerts = [];
  return JSON.stringify(data);
})();
const rso = (at: string, messages: object[] = []) => ({ since: '2026-12-20T10:00:00Z', last_check: at, last_success: at, last_error: null, messages });
const json = (body: string) => ({ contentType: 'application/json', body });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (r) => r.fulfill(json(view)));
  await page.route('**/data/syreny.json', (r) => r.fulfill({ json: rso(AT) }));
  await page.route('**/data/drony-ua.json', (r) => r.fulfill({ json: { source_time: '2026-12-21T15:30:00Z', drones: [], missed: 0 } }));
  await page.route('**/data/history.json', (r) => r.fulfill({ json: { since: '2026-12-20T10:00:00Z', days: 14, areas: {}, alerts: [] } }));
});

/** The first request for a file is lost, as on a phone without a network yet. */
async function loseFirst(page: Page, url: string, answer: (r: Route) => Promise<void> = (r) => r.fallback()) {
  let lost = false;
  await page.route(url, (r) => (lost ? answer(r) : ((lost = true), r.abort())));
}
async function wake(page: Page, at = LATER) {
  await page.clock.setSystemTime(new Date(at));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

for (const [path, sign] of [['/', '#health'], ['/syreny', '#verdict'], ['/ukraina', '#verdict'], ['/schronienie', '#address']] as const)
  test(`${path} works when the browser blocks storage`, async ({ page }) => {
    await page.addInitScript(() => {
      for (const name of ['sessionStorage', 'localStorage'])
        Object.defineProperty(window, name, { get() { throw new DOMException('blocked', 'SecurityError'); } });
    });
    await page.goto(path);
    await expect(page.locator(sign)).toBeVisible();
    await expect(page.locator('#load-error')).toHaveCount(0);
  });

for (const file of ['**/data/imgw.json', '**/geo/powiaty.geojson'])
  test(`the map opens although the first request for ${file} is lost`, async ({ page }) => {
    await loseFirst(page, file);
    await page.goto('/');
    await expect(page.locator('#health')).toBeVisible({ timeout: 10_000 });
  });

test('the page of sirens opens although the first request is lost', async ({ page }) => {
  await loseFirst(page, '**/data/imgw.json');
  await page.goto('/syreny');
  await expect(page.locator('#verdict')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#load-error')).toHaveCount(0);
});

test('a link to a commune keeps its place although the first request is lost', async ({ page }) => {
  await loseFirst(page, '**/geo/gminy.json');
  await page.goto('/zakopane');
  await expect(page).toHaveTitle(/^Zakopane, powiat tatrzański/, { timeout: 10_000 });
  await expect(page).toHaveURL(/\/zakopane$/);
});

test('the offer of notifications comes although the first request is lost', async ({ page }) => {
  await loseFirst(page, '**/api/powiadomienia', (r) => r.fulfill({ json: { key: 'BAAA' } }));
  await page.goto('/?powiat=1206');
  await expect(page.locator('#notify')).toBeVisible({ timeout: 10_000 });
});

test('an extra file lost once is read again within seconds', async ({ page }) => {
  await loseFirst(page, '**/geo/rejony-cale-ua.json');
  await page.route('**/data/alarmy-ua.json', (r) => r.fulfill({ json: { last_check: AT, last_success: AT, last_error: null, source_updated: null, last_modified: null, alarms: [], country: [], abroad: [] } }));
  await page.goto('/ukraina');
  await expect(page.locator('.um-place').first()).toBeVisible({ timeout: 10_000 });
});

test("sirens: a voivode's message comes within a minute, without a new data file", async ({ page }) => {
  await page.route('**/data/imgw.json', (r) => r.fulfill(json(quiet)));
  let messages: object[] = [];
  await page.route('**/data/syreny.json', (r) => r.fulfill({ json: rso(AT, messages) }));
  await page.goto('/syreny');
  await expect(page.locator('#verdict h2')).toContainText('Nie znaleźliśmy');
  messages = [{ id: '1', kind: 'threat', title: 'Zagrożenie z powietrza', text: 'Treść', from: AT, to: '2026-12-21T20:00:00Z', published: AT, voivodeships: ['06'] }];
  await page.clock.fastForward('01:05');
  await expect(page.locator('#verdict h2')).toHaveText('Wojewoda ostrzega o zagrożeniu z powietrza');
});

test('sirens: after a sleep the voivodes are not blamed while their file is on its way', async ({ page }) => {
  let slept = false;
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/data/imgw.json', (r) => r.fulfill(json(slept ? quiet.replaceAll(AT, LATER) : quiet)));
  await page.route('**/data/syreny.json', async (r) => {
    if (slept) await held;
    await r.fulfill({ json: rso(slept ? LATER : AT) });
  });
  await page.goto('/syreny');
  await expect(page.locator('#verdict h2')).toContainText('Nie znaleźliśmy');
  slept = true;
  await wake(page);
  await expect(page.locator('#verdict')).toContainText('RCB 19:30');
  await expect(page.locator('#verdict h2')).toHaveText('Sprawdzam komunikaty…');
  release();
  await expect(page.locator('#verdict h2')).toContainText('Nie znaleźliśmy');
});

test('a request for the alarms in Ukraine frozen with the tab does not hold up the new one', async ({ page }) => {
  let calls = 0;
  await page.route('**/data/alarmy-ua.json', (r) => {
    calls += 1;
    const at = calls === 1 ? AT : LATER;
    if (calls !== 2) return r.fulfill({ json: { last_check: at, last_success: at, last_error: null, source_updated: null, last_modified: null, alarms: [], country: [], abroad: [] } });
  });
  await page.goto('/ukraina');
  await expect(page.locator('#verdict')).toContainText('Sprawdzone: 16:30');
  await wake(page, '2026-12-21T15:32:00Z');
  await expect.poll(() => calls).toBe(2);
  await wake(page);
  await expect(page.locator('#verdict')).toContainText('Sprawdzone: 19:30');
});

const alarms = (at = AT) => ({ last_check: at, last_success: at, last_error: null, source_updated: null, last_modified: null, alarms: [], country: [], abroad: [] });

for (const path of ['/', '/ukraina'])
  test(`${path} opened in a background tab has the alarms in Ukraine when somebody looks`, async ({ page }) => {
    let asked = 0;
    await page.addInitScript(() => Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }));
    await page.route('**/data/alarmy-ua.json', (r) => (asked++, r.fulfill({ json: alarms() })));
    await page.goto(path);
    await expect(page.locator(path === '/' ? '#ua-toggle' : '#verdict')).toContainText(path === '/' ? 'bez nowych alarmów' : 'nie ma teraz nowych alarmów');
    // Nobody looks, so it is not asked again.
    await page.clock.runFor(150_000);
    expect(asked).toBe(1);
  });

for (const path of ['/', '/ukraina'])
  test(`${path}: alarms in Ukraine without any answer are asked for again within seconds`, async ({ page }) => {
    let asked = 0;
    await page.route('**/data/alarmy-ua.json', (r) => (++asked === 1 ? undefined : r.fulfill({ json: alarms() })));
    await page.goto(path);
    await expect.poll(() => asked).toBe(1);
    await expect(page.locator(path === '/' ? '#ua-toggle' : '#verdict')).toBeVisible();
    await page.clock.runFor(8_500);
    await expect(page.locator(path === '/' ? '#ua-toggle' : '#verdict')).toContainText(path === '/' ? 'bez nowych alarmów' : 'nie ma teraz nowych alarmów');
  });

test('the alarms in Ukraine are asked for before the warnings come, and once', async ({ page }) => {
  let asked = 0;
  let release = () => {};
  const held = new Promise<void>((go) => (release = go));
  await page.route('**/data/imgw.json', async (r) => (await held, r.fulfill(json(view))));
  await page.route('**/data/alarmy-ua.json', (r) => (asked++, r.fulfill({ json: alarms() })));
  await page.goto('/');
  await expect.poll(() => asked).toBe(1);
  release();
  await expect(page.locator('#ua-toggle')).toContainText('bez nowych alarmów');
  expect(asked).toBe(1);
});

test('a map zoomed with the button stays there when its size changes', async ({ page }) => {
  await page.goto('/');
  const county = page.locator('path.area-1465');
  await expect(county).toBeVisible();
  await page.waitForTimeout(500);
  const width = async () => (await county.boundingBox())!.width;
  const before = await width();
  for (const times of [1.3, 1.9]) {
    await page.getByRole('button', { name: 'Przybliż' }).click();
    await expect.poll(width).toBeGreaterThan(before * times);
    // The end of the zoom's animation: a resize during it would drop the step.
    await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0);
  }
  const near = await width();
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.waitForTimeout(600);
  expect(await width()).toBeGreaterThan(near * 0.95);
});

// A connection that died in the sleep: no error, only silence.
for (const path of ['/', '/syreny', '/ukraina', '/schronienie'])
  test(`${path} is not white when its styles do not come, and loads itself again`, async ({ page }) => {
    let asked = 0;
    let silent = true;
    await page.route('**/assets/*.css', (r) => {
      asked += 1;
      return silent ? undefined : r.fallback();
    });
    await page.goto(path, { waitUntil: 'commit' });
    await expect.poll(() => asked).toBeGreaterThan(0);
    const painted = () => page.evaluate(() => new Promise<boolean>((done) => {
      // The test's clock replaces `performance`, and not this.
      new PerformanceObserver((list) => done(list.getEntriesByName('first-contentful-paint').length > 0)).observe({ type: 'paint', buffered: true });
      const { port1, port2 } = new MessageChannel();
      let turns = 0;
      port1.onmessage = () => (++turns < 200 ? port2.postMessage(0) : done(false));
      port2.postMessage(0);
    }));
    expect(await painted()).toBe(false);
    await page.clock.runFor(5_000);
    await expect.poll(painted).toBe(true);
    await expect(page.locator('#late')).toBeInViewport();
    silent = false;
    await page.clock.runFor(10_000);
    await expect(page.locator({ '/': '#health', '/schronienie': '#address' }[path] ?? '#verdict')).toBeVisible();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('silent'))).toBeNull();
    await expect(page.locator('link[rel="stylesheet"][media="print"]')).toHaveCount(0);
    await expect(page.locator('.silent')).toHaveCount(0);
  });

test('a script that never comes is asked for twice more, then the page says so', async ({ page }) => {
  let asked = 0;
  await page.route('**/assets/index-*.js', () => void (asked += 1));
  await page.goto('/', { waitUntil: 'commit' });
  for (const times of [1, 2, 3]) {
    await expect.poll(() => asked).toBe(times);
    await page.clock.runFor(15_000);
  }
  await expect(page.locator('#load-error')).toContainText('Nie udało się wczytać strony');
  expect(asked).toBe(3);
});

test('warnings without any answer are asked for again within seconds', async ({ page }) => {
  let asked = 0;
  await page.route('**/data/imgw.json', (r) => (++asked === 1 ? undefined : r.fulfill(json(view))));
  await page.goto('/');
  await expect.poll(() => asked).toBe(1);
  await page.clock.runFor(8_500);
  await expect(page.locator('#health')).toBeVisible();
});

test('a refresh does not ask for the scripts and styles again', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const files = [...html.matchAll(/"(\/assets\/[\w.-]+)"/g)].map((m) => m[1]);
  expect(files.length).toBeGreaterThan(2);
  for (const f of files) expect((await request.get(f)).headers()['cache-control'], f).toContain('immutable');
  // One that is not there yet, during a deployment, must not be remembered.
  const missing = await request.get('/assets/none-12345678.js');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['cache-control'] ?? '').not.toContain('immutable');
});
