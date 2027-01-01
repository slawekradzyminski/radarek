import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The fictional RCB file of rcb.e2e.ts, read at 16:30 Polish time on 21 December 2026.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const AT = '2026-12-21T15:30:00Z';

const message = (id: string, kind: string, voivodeship: string, x: object = {}) => ({
  id, kind, title: `Komunikat ${id}`, text: `Treść ${id}`, from: '2026-12-21T06:00:00Z', to: '2026-12-21T20:00:00Z', published: '2026-12-21T06:00:00Z', voivodeships: [voivodeship], ...x,
});
const rso = (messages: object[], x: object = {}) => ({ since: '2026-12-20T10:00:00Z', last_check: AT, last_success: AT, last_error: null, messages, ...x });

async function open(page: Page, url: string, file: object | null, data = view) {
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (r) => r.fulfill({ contentType: 'application/json', body: data }));
  await page.route('**/data/history.json', (r) => r.fulfill({ json: { since: '2026-12-20T10:00:00Z', days: 14, areas: {}, alerts: JSON.parse(data).snapshots.at(-1).alerts } }));
  await page.route('**/data/syreny.json', (r) => (file ? r.fulfill({ json: file }) : r.fulfill({ status: 503, json: { error: 'no_data_yet: x' } })));
  await page.goto(url);
}

test.describe('phase 8: why do the sirens sound', () => {
  test('a commune is found and leads to its county, with the exercise announced there', async ({ page }) => {
    await open(page, '/syreny', rso([]));
    await page.getByRole('combobox').fill('zakopa');
    await page.getByRole('option', { name: /Zakopane.*powiat tatrzański/ }).click();
    await expect(page).toHaveURL(/\/syreny\/zakopane$/);
    await expect(page.locator('#verdict')).toContainText('Zakopane, powiat tatrzański');
    await page.goto('/syreny?powiat=1261');
    await expect(page.locator('#verdict h2')).toHaveText('Dziś zapowiedziano trening syren, od 17:00');
    // An alert of unknown area is current everywhere; the exercise waits in its own view.
    await page.getByRole('button', { name: /^Nadchodzące\s*1/ }).click();
    await expect(page.locator('.siren--drill').first()).toContainText('Dziś, 17:00–');
    // The message itself is one tap away.
    await expect(page.locator('#verdict').getByRole('link', { name: /Zobacz komunikat RCB/ })).toHaveAttribute('href', /gov\.pl/);
  });

  test('a threat goes first, also when an exercise is announced', async ({ page }) => {
    await open(page, '/syreny?powiat=0662', rso([message('1', 'drill', '06')]));
    await expect(page.locator('#verdict h2')).toHaveText('Obowiązuje alert o zagrożeniu z powietrza');
    await expect(page.locator('#verdict')).toHaveCSS('background-color', 'rgb(76, 29, 149)');
  });

  test("a voivode's message is shown with its voivodeship only", async ({ page }) => {
    await open(page, '/syreny?powiat=1601', rso([message('1', 'drill', '16'), message('2', 'drill', '24')]));
    await expect(page.locator('#verdict h2')).toHaveText('Wojewoda zapowiedział trening syren');
    await expect(page.locator('#verdict')).toContainText('Sprawdź, czy dotyczy Twojej gminy');
    const row = page.locator('.siren', { hasText: 'Treść 1' });
    await expect(row.locator('.siren__body')).toBeHidden();
    await row.locator('summary').click();
    await expect(row.locator('.siren__body')).toBeVisible();
    await expect(row).toContainText('województwo opolskie');
    // The ministry asks for the source, the time and a note that the data was processed.
    await expect(page.locator('.siren', { hasText: 'Treść 1' })).toContainText('Opublikowano 21 grudnia 07:00');
    await expect(page.locator('.siren', { hasText: 'Treść 1' })).toContainText('Źródło: MSWiA');
    await expect(page.locator('#source-rso')).toContainText('Dane przetworzyliśmy');
    await expect(page.locator('.siren', { hasText: 'Treść 2' })).toHaveCount(0);
  });

  test('one exercise from both sources is one entry with both texts', async ({ page }) => {
    const data = JSON.parse(view);
    const text = 'Dziś (21.12) w godz. 16:00-18:00 na terenie pow. prudnickiego odbędzie się trening syren.';
    for (const s of data.snapshots) {
      const drill = s.alerts.find((a: { exercise?: boolean }) => a.exercise);
      s.alerts = drill ? [{ ...drill, state: 'active', areas: ['1610'], text, valid_from: '2026-12-21T15:00:00Z', valid_until: '2026-12-21T17:00:00Z', end_assumed: false }] : [];
    }
    await open(page, '/syreny', rso([message('1', 'drill', '16', { text: text.replace('Dziś (21.12)', 'Dnia 21.12.2026 r.') })]), JSON.stringify(data));
    await expect(page.locator('#siren-list > li')).toHaveCount(1);
    const row = page.locator('.siren');
    await expect(row.locator('summary')).toContainText('Trening: powiat prudnicki');
    await row.locator('summary').click();
    await expect(row.getByRole('link', { name: /Oryginał w RCB/ })).toBeVisible();
    await expect(row.getByRole('link', { name: /Źródło: MSWiA/ })).toBeVisible();
    await expect(row).toContainText('Dnia 21.12.2026 r.');
    await expect(page.locator('.sm-region--drill')).toHaveCount(0);
    await expect(page.locator('.sm-county--drill[data-code="1610"]')).toHaveCount(1);
  });

  test('nothing found is not "no alarm", and without fresh data there is no answer', async ({ page }) => {
    await open(page, '/syreny?powiat=0201', rso([]));
    // The fictional file has an article without a recognised area.
    await expect(page.locator('#verdict h2')).toContainText('Jest komunikat, który trzeba przeczytać');
    await expect(page.locator('.siren--read .siren__text')).toBeVisible();
    const placed = JSON.parse(view);
    for (const s of placed.snapshots) s.alerts = s.alerts.filter((a: { areas: string[] }) => a.areas.length);
    await page.route('**/data/imgw.json', (r) => r.fulfill({ json: placed }));
    await page.reload();
    await expect(page.locator('#verdict h2')).toContainText('Nie znaleźliśmy zapowiedzi');
    await expect(page.locator('#verdict')).toContainText('To nie znaczy, że alarmu nie ma');
    await page.unroute('**/data/syreny.json');
    await page.route('**/data/syreny.json', (r) => r.fulfill({ status: 503, json: {} }));
    await page.reload();
    await expect(page.locator('#verdict h2')).toContainText('Nie wiemy');
  });

  test('the map marks the places and selects a county', { tag: '@phone' }, async ({ page }) => {
    await open(page, '/syreny', rso([message('1', 'drill', '16')]));
    await expect(page.locator('.sm-county--threat[data-code="0662"]')).toHaveCount(1);
    await expect(page.locator('.sm-region--drill')).toHaveCount(1);
    // The exercise of the evening is still ahead: it has its own view.
    await expect(page.locator('.sm-county--drill')).toHaveCount(0);
    await page.getByRole('button', { name: /^Nadchodzące/ }).click();
    await expect(page.locator('.sm-county--drill[data-code="1261"]')).toHaveCount(1);
    await expect(page.locator('.sm-county--threat')).toHaveCount(0);
    await expect(page.locator('#verdict')).toContainText('Miejsce: powiat chełmski, Chełm');
    await expect(page.locator('.sm-legend')).toContainText('Trening syren');
    await page.locator('[data-code="1465"]').click();
    await expect(page.locator('#verdict')).toContainText('Warszawa');
    await expect(page.locator('.sm-selected')).toHaveCount(1);
  });

  test('past sirens come from the history and the voivodes, newest first', async ({ page }) => {
    await open(page, '/syreny', rso([message('1', 'drill', '16', { to: '2026-12-21T10:00:00Z' }), message('2', 'threat', '18', { from: '2026-12-19T06:00:00Z', to: '2026-12-19T10:00:00Z' })]));
    await page.getByRole('button', { name: /^Minione\s*2/ }).click();
    await expect(page.locator('#siren-list > li')).toHaveText([/Trening: województwo opolskie/, /Zagrożenie z powietrza: województwo podkarpackie/]);
    await expect(page.locator('.sm-region--threat')).toHaveCount(1);
    await expect(page.locator('.siren-map')).toContainText('Ostatnie 14 dni');
  });

  test('a signal plays, stops, and the other one takes over', async ({ page }) => {
    await open(page, '/syreny', rso([]));
    const alarm = page.locator('.signal--alarm');
    const clear = page.locator('.signal--clear');
    await alarm.getByRole('button', { name: 'Posłuchaj: alarm' }).click();
    await expect(alarm).toHaveClass(/is-playing/);
    await clear.getByRole('button', { name: 'Posłuchaj: odwołanie alarmu' }).click();
    await expect(alarm).not.toHaveClass(/is-playing/);
    await expect(clear).toHaveClass(/is-playing/);
    await clear.getByRole('button', { name: 'Zatrzymaj: odwołanie alarmu' }).click();
    await expect(clear).not.toHaveClass(/is-playing/);
  });

  test('a recording that does not load says so and can be tried again', async ({ page }) => {
    await open(page, '/syreny', rso([]));
    await page.route('**/audio/alarm.wav', (r) => r.fulfill({ status: 404, body: '' }));
    const alarm = page.locator('.signal--alarm');
    await alarm.getByRole('button').click();
    await expect(alarm.getByRole('alert')).toBeVisible();
    await page.unroute('**/audio/alarm.wav');
    await alarm.getByRole('button', { name: 'Posłuchaj: alarm' }).click();
    await expect(alarm).toHaveClass(/is-playing/);
    await expect(alarm.getByRole('alert')).toHaveCount(0);
  });

  test('a script missing right after a deployment is tried again', async ({ page }) => {
    let calls = 0;
    await page.route('**/assets/syreny-*.js', (r) => (++calls === 1 ? r.fulfill({ status: 404, body: '' }) : r.continue()));
    await page.route('**/data/imgw.json', (r) => r.fulfill({ contentType: 'application/json', body: view }));
    await page.goto('/syreny');
    await expect(page.locator('#verdict')).toBeVisible();
    expect(calls).toBe(2);
  });

  test('places have addresses with their names', async ({ page, request }) => {
    await open(page, '/syreny/zakopane', rso([]));
    await expect(page).toHaveTitle('Dlaczego wyją syreny? Zakopane, powiat tatrzański · Radarek');
    await expect(page.getByRole('combobox')).toHaveValue('Zakopane');
    await page.getByRole('link', { name: /Wszystkie ostrzeżenia/ }).click();
    await expect(page).toHaveURL(/pl\/zakopane$|:4173\/zakopane$/);
    await expect(page.locator('h1')).toHaveText('powiat tatrzański');
    await expect(page).toHaveTitle('Zakopane, powiat tatrzański: ostrzeżenia i alerty · Radarek');
    // A shared link names the place too, and its picture exists.
    const shared = await (await request.get('/syreny/zakopane')).text();
    expect(shared).toContain('<meta property="og:title" content="Dlaczego wyją syreny? Zakopane, powiat tatrzański · Radarek"');
    expect(shared).toContain('<meta property="og:url" content="https://radarek.pl/syreny/zakopane"');
    expect((await request.get('/og.png')).headers()['content-type']).toBe('image/png');
    expect((await request.get('/sitemap.xml')).status()).toBe(200);
    // An older link is rewritten to the name.
    await page.goto('/?powiat=1202');
    await expect(page).toHaveURL(/\/powiat-brzeski-malopolskie$/);
    await expect(page).toHaveTitle('powiat brzeski: ostrzeżenia i alerty · Radarek');
    // Two counties are called that: no guessing.
    expect((await request.get('/powiat-brzeski')).status()).toBe(404);
    expect((await request.get('/nie-ma-takiej')).status()).toBe(404);
  });

  test('the map page leads here with the county, and nothing overflows', { tag: '@phone' }, async ({ page }) => {
    await open(page, '/?powiat=1261', rso([]));
    await expect(page.locator('.shelter-link')).toHaveAttribute('href', '/schronienie');
    await page.locator('.siren-link').click();
    await expect(page).toHaveURL(/\/syreny\/krakow$/);
    await expect(page.locator('h1')).toHaveText('Dlaczego wyją syreny?');
    await expect(page.locator('#siren-list')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test('a tab that slept without a connection blames the connection, and reads again on a tap', async ({ page }) => {
  const data = JSON.parse(view);
  for (const s of data.snapshots) s.alerts = [];
  await open(page, '/syreny', rso([]), JSON.stringify(data));
  await expect(page.locator('#verdict h2')).toContainText('Nie znaleźliśmy zapowiedzi');
  let online = false;
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (r) => (online ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }) : r.abort()));
  await page.clock.setSystemTime(new Date('2026-12-21T18:30:00Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#verdict h2')).toHaveText('Sprawdzam komunikaty…');
  await expect(page.locator('#verdict h2')).toHaveText('Nie wiemy, bo nie udało się pobrać nowych danych', { timeout: 10_000 });
  online = true;
  await page.locator('#verdict').getByRole('button', { name: 'Spróbuj ponownie' }).click();
  // Our server answered, with the same old file: now the source is to blame.
  await expect(page.locator('#verdict h2')).toHaveText('Nie wiemy, bo nie mamy aktualnych danych');
});
