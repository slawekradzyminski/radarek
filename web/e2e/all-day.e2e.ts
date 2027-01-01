import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// A page left open all day comes back to work by itself.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const AT = '2026-12-21T15:30:00Z';
const json = (body: string) => ({ contentType: 'application/json', body });
/** A file of a shape this version cannot draw. */
const strange = JSON.stringify({ ...JSON.parse(view), snapshots: [] });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (r) => r.fulfill(json(view)));
  await page.route('**/data/syreny.json', (r) => r.fulfill({ json: { since: AT, last_check: AT, last_success: AT, last_error: null, messages: [] } }));
  await page.route('**/data/drony-ua.json', (r) => r.fulfill({ json: { source_time: AT, drones: [], missed: 0 } }));
  await page.route('**/data/alarmy-ua.json', (r) => r.fulfill({ json: { last_check: AT, last_success: AT, last_error: null, source_updated: null, last_modified: null, alarms: [], country: [], abroad: [] } }));
  await page.route('**/data/history.json', (r) => r.fulfill({ json: { since: AT, days: 14, areas: {}, alerts: [] } }));
});

/** Counts the loads of the page. */
const loadsOf = (page: Page) => {
  let n = 0;
  page.on('load', () => n++);
  return () => n;
};

for (const [path, sign] of [['/', '#health'], ['/syreny', '#verdict']] as const)
  test(`${path} is not white after data it cannot draw, and comes back when they are good`, async ({ page }) => {
    let body = view;
    await page.route('**/data/imgw.json', (r) => r.fulfill(json(body)));
    await page.goto(path);
    await expect(page.locator(sign)).toBeVisible();
    const loads = loadsOf(page);
    body = strange;
    await page.clock.runFor(61_000);
    await expect(page.locator('#load-error')).toContainText('Coś się zepsuło');
    // Loaded again, it meets the same data: it says so again, and waits longer.
    await page.clock.runFor(5_000);
    await expect.poll(loads).toBe(1);
    await expect(page.locator('#load-error')).toContainText('Coś się zepsuło');
    await page.clock.runFor(30_000);
    expect(loads()).toBe(1);
    body = view;
    await page.clock.runFor(31_000);
    await expect(page.locator(sign)).toBeVisible();
    await expect(page.locator('#load-error')).toHaveCount(0);
  });

test('a page that could not start tries again by itself, once the server answers', async ({ page }) => {
  let down = true;
  await page.route('**/data/imgw.json', (r) => (down ? r.fulfill({ status: 503, json: {} }) : r.fulfill(json(view))));
  await page.goto('/');
  await expect(page.locator('#load-error')).toBeVisible();
  down = false;
  await page.clock.runFor(60_000);
  await expect(page.locator('#health')).toBeVisible();
});

for (const path of ['/krakow', '/syreny', '/ukraina'])
  test(`${path} takes the new version when nobody uses it, and not before`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator(path === '/krakow' ? '#health' : '#verdict')).toBeVisible();
    const loads = loadsOf(page);
    const mine = await page.locator('script[type="module"][src]').getAttribute('src');
    // The same version: nothing to take.
    // Stopped just after the page asks: the test's clock would run past the limit of the request.
    const same = page.waitForResponse((r) => r.url().endsWith(path) && r.request().resourceType() === 'fetch');
    await page.clock.runFor(30 * 60_000 + 1000);
    await (await same).finished();
    expect(loads()).toBe(0);
    let asked = 0;
    await page.route(`**${path}`, async (r) => {
      asked += 1;
      if (r.request().resourceType() !== 'fetch') return r.fallback();
      const now = await r.fetch();
      await r.fulfill({ response: now, body: (await now.text()).replace(mine!, `${mine}?new`) });
    });
    await page.keyboard.press('Shift');
    await page.clock.runFor(29 * 60_000 + 50_000);
    expect([asked, loads()]).toEqual([0, 0]);
    // It looks every ten minutes, and this time half an hour has passed.
    await page.clock.runFor(10 * 60_000 + 10_000);
    await expect.poll(() => asked).toBe(1);
    await expect.poll(loads).toBe(1);
    expect(new URL(page.url()).pathname).toBe(path);
  });
