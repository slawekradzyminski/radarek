import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Notifications for a county. The API and the browser's push service are
// played here; public/sw.js is the real one. All data is made up.
const view = readFileSync(new URL('./fixtures/imgw-view.json', import.meta.url), 'utf8');
const KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const COUNTY = '/?powiat=1263';

interface Asked { method: string; body: Record<string, unknown> }

async function open(page: Page, { key = KEY as string | null, permission = 'granted', path = COUNTY, api = true, answer = 200 } = {}) {
  const asked: Asked[] = [];
  await page.route('**/data/imgw.json', (r) => r.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/api/powiadomienia', (r) => {
    const q = r.request();
    if (q.method() === 'GET') return r.fulfill({ json: { key } });
    asked.push({ method: q.method(), body: q.postDataJSON() });
    return r.fulfill({ status: answer, json: answer === 200 ? { ok: true } : { error: 'not_delivered' } });
  });
  await page.addInitScript(({ permission, api }) => {
    if (!api) {
      delete (window as { PushManager?: unknown }).PushManager;
      return;
    }
    Object.defineProperty(Notification, 'permission', { get: () => permission });
    Notification.requestPermission = async () => permission as NotificationPermission;
    // The subscription outlives a reload, as in a browser.
    const saved = () => {
      const key = localStorage.getItem('test/sub');
      if (!key) return null;
      const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', options: { applicationServerKey: Uint8Array.from(JSON.parse(key)).buffer }, unsubscribe: async () => (localStorage.removeItem('test/sub'), true) };
      return { ...sub, toJSON: () => ({ endpoint: sub.endpoint, keys: { p256dh: 'p', auth: 'a' } }) };
    };
    PushManager.prototype.getSubscription = async () => saved() as unknown as PushSubscription;
    PushManager.prototype.subscribe = async (o) => {
      localStorage.setItem('test/sub', JSON.stringify([...(o!.applicationServerKey as Uint8Array)]));
      return saved() as unknown as PushSubscription;
    };
  }, { permission, api });
  await page.goto(path);
  await expect(page.locator('#answer')).toBeVisible();
  return asked;
}
const button = (page: Page) => page.locator('#notify');

test('turned on for a county, kept after a reload, moved to another and turned off', { tag: '@phone' }, async ({ page }) => {
  const asked = await open(page);
  await button(page).click();
  await expect(page.locator('#notify-panel')).toContainText('Nie zastępują SMS-ów od RCB');
  await page.locator('#notify-on').click();
  await expect(page.locator('#toast')).toHaveText('Włączono. Wysłaliśmy wiadomość próbną');
  await expect(button(page)).toHaveText('Powiadomienia włączone');
  expect(asked).toEqual([{ method: 'POST', body: { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: 'p', auth: 'a' } }, county: '1263', test: true } }]);

  await page.goto('/?powiat=1465');
  await expect(button(page)).toContainText('Powiadomienia: ');
  await button(page).click();
  await page.getByRole('button', { name: /^Zmień na: / }).click();
  await expect(button(page)).toHaveText('Powiadomienia włączone');
  expect(asked[1].body).toMatchObject({ county: '1465', test: false });

  // Also from the page of all Poland.
  await page.locator('#clear').click();
  await button(page).click();
  await expect(page.locator('#notify-on')).toHaveCount(0);
  await page.locator('#notify-off').click();
  await expect(button(page)).toHaveCount(0);
  expect(asked[2]).toEqual({ method: 'DELETE', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/test' } });
  expect(await page.evaluate(() => [localStorage.getItem('test/sub'), localStorage.getItem('radarek/powiadomienia')])).toEqual([null, null]);
});

/** Notifications on, as an earlier visit left them; `confirmed`: the address the server knew. */
const left = (page: Page, confirmed: string | null, hoursAgo = 1) =>
  page.addInitScript(({ confirmed, hoursAgo, key }) => {
    // Registered by that visit too.
    navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: () => PushManager.prototype.getSubscription() } }) as unknown as ServiceWorkerRegistration;
    if (localStorage.getItem('radarek/powiadomienia')) return;
    localStorage.setItem('radarek/powiadomienia', '1263');
    localStorage.setItem('test/sub', JSON.stringify([...Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))]));
    if (confirmed) localStorage.setItem('radarek/powiadomienia-zapis', JSON.stringify({ endpoint: confirmed, at: Date.now() - hoursAgo * 3_600_000 }));
  }, { confirmed, hoursAgo, key: KEY });
const NOW = 'https://fcm.googleapis.com/fcm/send/test';

test('an address the browser changed is told to the server, once', async ({ page }) => {
  await left(page, 'https://fcm.googleapis.com/fcm/send/old');
  const asked = await open(page);
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ method: 'POST', body: { subscription: { endpoint: NOW }, county: '1263', old: 'https://fcm.googleapis.com/fcm/send/old' } });
  expect(asked[0].body.test).toBeUndefined();
  await expect(button(page)).toHaveText('Powiadomienia włączone');
  await page.reload();
  await expect(button(page)).toHaveText('Powiadomienia włączone');
  await page.waitForTimeout(300);
  expect(asked).toHaveLength(1);
});

test('the same address is confirmed once a day', async ({ page }) => {
  await left(page, NOW, 25);
  const asked = await open(page);
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0].body.old).toBeUndefined();
});

test('an address the server did not take is not shown as on, until it does', async ({ page }) => {
  await left(page, 'https://fcm.googleapis.com/fcm/send/old');
  const asked = await open(page, { answer: 502 });
  await expect(button(page)).toHaveText('Powiadomienia: brak potwierdzenia');
  await button(page).click();
  await expect(page.locator('#notify-panel')).toContainText('mogą nie przychodzić');
  await page.unroute('**/api/powiadomienia');
  await page.route('**/api/powiadomienia', (r) => r.fulfill({ json: { ok: true } }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(button(page)).toHaveText('Powiadomienia włączone');
  expect(asked).toHaveLength(1);
});

test('a refusal in the browser or by the push service leaves them off, and says why', async ({ page }) => {
  const asked = await open(page, { permission: 'denied' });
  await button(page).click();
  await page.locator('#notify-on').click();
  await expect(page.getByRole('alert')).toContainText('Przeglądarka blokuje powiadomienia');
  expect(asked).toEqual([]);
});

test('a test message that did not arrive leaves them off', async ({ page }) => {
  await open(page, { answer: 502 });
  await button(page).click();
  await page.locator('#notify-on').click();
  await expect(page.getByRole('alert')).toContainText('Wiadomość próbna nie dotarła');
  await expect(button(page)).toHaveText('Powiadamiaj mnie');
  expect(await page.evaluate(() => localStorage.getItem('test/sub'))).toBeNull();
});

test('an old browser says it cannot', async ({ page }) => {
  await open(page, { api: false });
  await button(page).click();
  await expect(page.locator('#notify-panel')).toContainText('nie obsługuje powiadomień');
  await expect(page.locator('#notify-on')).toHaveCount(0);
});

test('without a key, in the demo and for all of Poland there is no button', async ({ page }) => {
  await open(page, { key: null });
  await expect(button(page)).toHaveCount(0);
  await page.goto('/?dane=demo&powiat=1216');
  await expect(page.locator('#answer')).toBeVisible();
  await expect(button(page)).toHaveCount(0);
  await page.unroute('**/api/powiadomienia');
  await page.route('**/api/powiadomienia', (r) => r.fulfill({ json: { key: KEY } }));
  await page.goto('/');
  await expect(page.locator('#answer')).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

test.describe('on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1' });
  test('Safari says how to add the page to the home screen', { tag: '@phone-only' }, async ({ page }) => {
    await open(page, { api: false });
    await button(page).click();
    await expect(page.locator('#notify-panel')).toContainText('Do ekranu początkowego');
    await expect(page.locator('#notify-on')).toHaveCount(0);
    const manifest = await (await page.request.get('/manifest.webmanifest')).json();
    for (const { src } of manifest.icons) expect((await page.request.get(src)).headers()['content-type']).toBe('image/png');
  });
});

test('the service worker shows a notification, and its end takes its place', async ({ playwright, launchOptions, baseURL }) => {
  // The headless shell of the other tests refuses notifications; the whole Chromium does not.
  const browser = await playwright.chromium.launch({ ...launchOptions, channel: 'chromium' });
  const context = await browser.newContext({ baseURL });
  await context.grantPermissions(['notifications']);
  const page = await context.newPage();
  await open(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  const cdp = await context.newCDPSession(page);
  const id = new Promise<string>((done) => cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => e.registrations[0] && done(e.registrations[0].registrationId)));
  await cdp.send('ServiceWorker.enable');
  const registrationId = await id;
  const push = (title: string, tag: string) =>
    cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(baseURL!).origin, registrationId, data: JSON.stringify({ web_push: 8030, notification: { title, body: 'powiat testowy', navigate: 'https://radarek.pl/krakow', tag } }) });
  // The list of what is shown is kept here. The browser's own is not reliable on a Mac: all
  // browsers share one notification centre and close each other's, and Chromium drops from
  // its list a notification that is only just being shown when somebody reads the list.
  const worker = context.serviceWorkers()[0];
  await worker.evaluate(() => {
    const sw = self as unknown as { registration: ServiceWorkerRegistration; list: Pick<Notification, 'title' | 'tag' | 'close'>[] };
    const show = sw.registration.showNotification.bind(sw.registration);
    sw.list = [];
    sw.registration.showNotification = async (title, options) => {
      await show(title, options);
      const tag = options!.tag!;
      const shown = { title, tag, close: () => void (sw.list = sw.list.filter((n) => n !== shown)) };
      sw.list = [...sw.list.filter((n) => n.tag !== tag), shown];
    };
    sw.registration.getNotifications = async () => [...sw.list] as Notification[];
  });
  const shown = () => worker.evaluate(() => (self as unknown as { list: Notification[] }).list.map((n) => n.title).sort());
  await push('Silny wiatr', 'imgw-meteo/1#2');
  await push('Zagrożenie', 'rcb-alert/a#1');
  await expect.poll(shown).toEqual(['Silny wiatr', 'Zagrożenie']);
  await push('Odwołano: zagrożenie', 'rcb-alert/a#9');
  await expect.poll(shown).toEqual(['Odwołano: zagrożenie', 'Silny wiatr']);
  await browser.close();
});
