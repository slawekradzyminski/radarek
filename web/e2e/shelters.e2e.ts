import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const place = (x: object) => ({ city: 'Testowo', street: 'Długa', number: '5', x: '21', y: '52', jednostka: '{Polska,mazowieckie,testowy,Testowo}', ...x });

/** Nothing leaves for the state services or the real list of points. */
async function open(page: Page, geocoder: Record<string, object[]> | null) {
  await page.route('https://mapy.geoportal.gov.pl/**', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('https://services.gugik.gov.pl/**', (r) => {
    if (!geocoder) return r.fulfill({ status: 503, body: '' });
    const rows = geocoder[new URL(r.request().url()).searchParams.get('address')!] ?? [];
    return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { results: rows.length ? Object.fromEntries(rows.map((x, i) => [i + 1, x])) : null } });
  });
  await page.route('**/schronienie/*.json', (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop();
    if (name === 'index.json') return r.fulfill({ json: { date: '2026-12-21', total: 90044, unplaced: 49, counties: { '1412': [52.001, 21, 52.01, 21], '1465': [51.999, 21, 51.999, 21] } } });
    return r.fulfill({ json: name === '1465.json' ? [[51.999, 21, 'ul. Sąsiednia 1, Obok', 0, 2]] : [[52.005, 21, 'ul. Druga 2, Testowo', 1], [52.01, 21, 'ul. Trzecia 3, Testowo', 2]] });
  });
  await page.route('**/adresy/*.json', (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop();
    if (name === 'index.json') return r.fulfill({ json: { date: '2026-12-22', files: ['dl', 'te'], regions: ['powiat testowy', 'powiat inny'] } });
    const p = [['Testowo', 0, '0000001', 9], ['Testowo', 1, '0000002', 2]];
    return r.fulfill({ json: name === 'te.json' ? { p, m: [0, 1], s: [] } : { p, m: [], s: [['Długa', '00007', [0, 1]]] } });
  });
  await page.goto('/schronienie');
}
async function find(page: Page, text: string) {
  await page.getByLabel('Twój adres').fill(text);
  await page.getByRole('button', { name: 'Szukaj' }).click();
}

test('an address leads to the nearest points, also in the next county', { tag: '@phone' }, async ({ page }) => {
  await open(page, { 'Testowo, Długa 5': [place({})] });
  await expect(page.locator('#shelter-date')).toContainText('21 grudnia 2026');
  const own: string[] = [];
  page.on('request', (r) => new URL(r.url()).pathname.startsWith('/schronienie/') && own.push(r.url()));
  await find(page, 'Długa 5, Testowo');
  const list = page.locator('#shelter-list > li');
  await expect(list).toHaveCount(3);
  await expect(list.first()).toContainText('ul. Sąsiednia 1, Obok');
  await expect(list.first()).toContainText('Całodobowo, 2 punkty pod tym adresem');
  await expect(list.first()).toContainText('110 m');
  await expect(list.nth(1)).toContainText('Na żądanie');
  await expect(page.locator('.shelter-pin')).toHaveCount(3);
  await expect(page.locator('#answer')).toBeFocused();
  // The address stays between the browser and the geocoder.
  await expect(page).toHaveURL(/\/schronienie$/);
  expect(own.join()).not.toMatch(/D%C5%82uga|Testowo/);

  await page.getByRole('button', { name: 'Pokaż na mapie punkt 2' }).click();
  await expect(page.locator('.shelter-pin.is-picked')).toHaveText('2');
  await page.getByRole('button', { name: 'Tylko całodobowe' }).click();
  await expect(list).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('of several places the person chooses; an unknown number is said', async ({ page }) => {
  await open(page, {
    Testowo: [place({ street: null, number: null }), place({ street: null, number: null, jednostka: '{Polska,opolskie,inny,Inna}' })],
    'Testowo, Długa': [place({ number: null })],
  });
  await find(page, 'Testowo');
  await expect(page.locator('#answer h2')).toHaveText('Które miejsce?');
  await page.getByRole('button', { name: /gmina Testowo/ }).click();
  await expect(page.locator('#rough')).toContainText('od środka miejscowości');
  await find(page, 'Długa 999, Testowo');
  await expect(page.locator('#rough')).toContainText('nie znamy numeru domu');
});

test('a missing address and a silent geocoder are different answers', async ({ page }) => {
  await open(page, {});
  await find(page, 'Nieznana 1, Nigdzie');
  await expect(page.locator('#answer h2')).toHaveText('Nie znaleźliśmy tego adresu');
  await page.unrouteAll();
  await open(page, null);
  await find(page, 'Długa 5, Testowo');
  await expect(page.locator('#answer h2')).toHaveText('Wyszukiwarka adresów nie odpowiada');
  await expect(page.locator('#answer').getByRole('link', { name: 'oficjalnej mapy PSP' })).toBeVisible();
});

test('suggestions: a street is picked by keyboard, then its number is typed', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => r.url().includes('gugik') && asked.push(new URL(r.url()).searchParams.get('address')!));
  // Both villages have this street; the picked code says which one is meant.
  await open(page, { 'Testowo, Długa 5': [place({ simc: '0000002', ulic: '00007', y: '53' }), place({ simc: '0000001', ulic: '00007' })] });
  const field = page.getByRole('combobox', { name: 'Twój adres' });
  await field.pressSequentially('dlug');
  await expect(page.getByRole('option')).toHaveCount(2);
  await expect(field).toHaveAttribute('aria-expanded', 'true');
  await field.press('ArrowDown');
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await field.press('Enter');
  await expect(field).toHaveValue('Długa , Testowo');
  await expect(page.locator('#address-hint')).toContainText('Dopisz numer domu');
  // The caret is before the comma, so the number lands in its place.
  await field.pressSequentially('5');
  await expect(field).toHaveValue('Długa 5, Testowo');
  // What is typed goes to the geocoder only with the search.
  expect(asked).toEqual([]);
  await field.press('Enter');
  await expect(page.locator('#answer h2')).toHaveText('Najbliżej: Długa 5, Testowo');
  await expect(page.locator('#shelter-list > li').first()).toContainText('110 m');
  expect(asked).toEqual(['Testowo, Długa 5']);
});

test('suggestions: a tap on a whole address searches at once; Escape closes the list', { tag: '@phone' }, async ({ page }) => {
  await open(page, { 'Testowo, Długa 5': [place({ simc: '0000001', ulic: '00007' })] });
  const field = page.getByRole('combobox', { name: 'Twój adres' });
  await field.pressSequentially('długa 5');
  await expect(page.getByRole('listbox')).toBeVisible();
  await field.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(field).toHaveValue('długa 5');
  await field.press('ArrowDown');
  await page.getByRole('option', { name: /Długa 5, Testowo\s*powiat testowy/ }).click();
  await expect(page.locator('#shelter-list > li')).toHaveCount(3);
});

test('without the names the search still works', async ({ page }) => {
  await open(page, { 'Testowo, Długa 5': [place({})] });
  await page.route('**/adresy/*.json', (r) => r.fulfill({ status: 503, body: '' }));
  await find(page, 'Długa 5, Testowo');
  await expect(page.locator('#shelter-list > li')).toHaveCount(3);
});

test('the position is asked for by the button only and stays in the browser', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 52, longitude: 21, accuracy: 20 });
  await page.addInitScript(() => {
    const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...a) => ((window as unknown as { asked: number }).asked = 1, real(...a));
  });
  const sent: string[] = [];
  page.on('request', (r) => sent.push(r.url()));
  await open(page, {});
  await expect(page.locator('#shelter-date')).toBeVisible();
  expect(await page.evaluate(() => 'asked' in window)).toBe(false);
  await page.getByRole('button', { name: 'Użyj mojej lokalizacji' }).click();
  await expect(page.locator('#answer h2')).toHaveText('Najbliżej Ciebie');
  await expect(page.locator('#shelter-list > li').first()).toContainText('ul. Sąsiednia 1, Obok');
  await expect(page.locator('#rough-position')).toHaveCount(0);
  expect(sent.filter((u) => u.includes('services.gugik'))).toEqual([]);

  await context.setGeolocation({ latitude: 52, longitude: 21, accuracy: 900 });
  await page.reload();
  await page.getByRole('button', { name: 'Użyj mojej lokalizacji' }).click();
  await expect(page.locator('#rough-position')).toContainText('około 900 m');

  await context.setGeolocation({ latitude: 48.2, longitude: 16.4, accuracy: 20 });
  await page.reload();
  await page.getByRole('button', { name: 'Użyj mojej lokalizacji' }).click();
  await expect(page.locator('#answer h2')).toHaveText('Jesteś poza Polską');
});

for (const [code, title] of [[1, 'Przeglądarka nie udostępniła lokalizacji'], [2, 'Nie udało się ustalić lokalizacji']] as const)
  test(`position problem ${code} leads back to the address`, async ({ page }) => {
    await page.addInitScript((c) => {
      navigator.geolocation.getCurrentPosition = (_, fail) => fail!({ code: c } as GeolocationPositionError);
    }, code);
    await open(page, { 'Testowo, Długa 5': [place({})] });
    await page.getByRole('button', { name: 'Użyj mojej lokalizacji' }).click();
    await expect(page.locator('#answer h2')).toHaveText(title);
    await find(page, 'Długa 5, Testowo');
    await expect(page.locator('#shelter-list > li')).toHaveCount(3);
  });

test('the page says that a point is no shelter, and how few shelters there are', async ({ page }) => {
  await open(page, {});
  await expect(page.locator('#why')).toContainText('Punkt schronienia to nie schron.');
  await expect(page.locator('#why')).toContainText('w październiku 2026 działały w całej Polsce 2 schrony');
});

test('the page of the sirens leads here', async ({ page }) => {
  await page.route('**/data/imgw.json', (r) => r.fulfill({ contentType: 'application/json', body: view }));
  await page.goto('/syreny');
  await page.getByRole('link', { name: 'Znajdź najbliższy punkt schronienia' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gdzie się schronić?');
});

test('shorter and misspelt addresses lead to the page', async ({ request, page }) => {
  for (const path of ['/schron', '/Schrony', '/schroni%C4%87', '/schranianie', '/ukrycie', '/schronienie/']) {
    const res = await request.get(path);
    expect(new URL(res.url()).pathname, path).toBe('/schronienie');
    expect(res.status(), path).toBe(200);
  }
  await page.goto('/schron');
  await expect(page.locator('h1')).toHaveText('Gdzie się schronić?');
  // The data of the counties lies under the same word.
  expect((await request.get('/schronienie/index.json')).headers()['content-type']).toContain('json');
});
