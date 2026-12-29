import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The page in its default mode: IMGW warnings from /data/imgw.json. The data
// file is the adapter's output for the fictional response
// examples/imgw/01-dwa-ostrzezenia.json, read at 16:30 Polish time.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8');
const view = fixture('imgw-view');

test.beforeEach(async ({ page }) => {
  // Just after the check in the data file, so the page sees it as current.
  await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
});

test('IMGW mode names the source, says the data is processed and links to how', async ({ page }) => {
  await page.goto('/?powiat=1263');
  await expect(page.getByText('Demo · dane fikcyjne')).toHaveCount(0);

  const attribution = page.locator('#attribution');
  // IMGW's required words are one tap away; the footer itself stays short.
  const imgwSource = attribution.getByText('Źródłem pochodzenia danych jest');
  await expect(imgwSource).toBeHidden();
  await attribution.getByText('Źródła danych, zakres i licencje').click();
  await expect(imgwSource).toBeVisible();
  await expect(attribution).toContainText(
    'Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy.',
  );
  await expect(attribution).toContainText(
    'Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.',
  );
  await expect(attribution.getByRole('link', { name: 'Pełny opis i kod na GitHubie' })).toHaveAttribute(
    'href',
    'https://github.com/slawekradzyminski/radarek/blob/main/docs/przetwarzanie-danych.md',
  );
  // The map's own sources are here too, with nothing over the map.
  await expect(attribution.locator('#attribution-map')).toContainText('PRG, GUGiK');
  await expect(attribution.locator('#attribution-map')).toContainText('CC BY 3.0 IGO');
  // The history draws the same data, so it names the same sources.
  await page.getByRole('button', { name: 'Historia' }).click();
  await expect(attribution).toContainText('zostały przetworzone');
});

test('IMGW card shows the issuer fields and Polish time only', async ({ page }) => {
  await page.goto('/?powiat=1263');
  const card = page.locator('#cards article').first();
  await expect(card).toContainText('Gęsta mgła');
  await expect(card).toContainText('prawdopodobieństwo 80%');
  await expect(card).toContainText('Biuro testowe (fikcyjne)');
  // 16:00 Polish time in the feed, never shown as UTC.
  await expect(card).toContainText('16:00');
  await expect(page.locator('#health')).toContainText('Ostatnie sprawdzenie: 16:30');
  await expect(page.locator('body')).not.toContainText('UTC');
});

test('a missing data file says so instead of showing an empty map', async ({ page }) => {
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (route) => route.fulfill({ status: 503, body: '{}' }));
  await page.goto('/');
  await expect(page.locator('#load-error')).toContainText('Nie udało się wczytać ostrzeżeń IMGW');
});

test('scripts missing right after a deployment leave no blank page, and it loads when they come', async ({ page }) => {
  let missing = true;
  await page.route('**/assets/index-*.js', (route) => (missing ? route.fulfill({ status: 404, body: '' }) : route.continue()));
  await page.goto('/');
  await expect(page.locator('#loading')).toBeVisible();
  await expect(page.locator('#loading')).toContainText('Wczytuję ostrzeżenia');
  missing = false;
  await expect(page.locator('#map svg path.area').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#loading')).toHaveCount(0);
});

test('the first check still to come and missing boundaries have their own texts', async ({ page }) => {
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no_data_yet: the first IMGW check has not run yet"}' }),
  );
  await page.goto('/');
  await expect(page.locator('#load-error')).toContainText('pierwsze sprawdzenie jeszcze się nie odbyło');
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  await page.route('**/geo/powiaty.geojson', (route) => route.fulfill({ status: 500, body: '' }));
  await page.goto('/');
  await expect(page.locator('#load-error')).toContainText('granic powiatów');
});

test.describe('review 2: a page left open', () => {
  test('ages the frozen data by the clock: stale source, then an ended warning leaves the list', async ({ page }) => {
    await page.goto('/?powiat=1263');
    const card = page.locator('#cards article').first();
    await expect(card.locator('.state')).toHaveText('Obowiązuje');
    await expect(page.locator('#banner')).toBeHidden();

    // 96 minutes on, the Worker gives the same file: no check for over 90 minutes.
    await page.clock.fastForward('01:36:00');
    await expect(page.locator('#banner')).toContainText('brak aktualnych danych');
    await expect(page.locator('#banner')).toContainText('ostatni poprawny odczyt 16:30');

    // 22.12, 10:16 Polish time: the fog warning ended at 10:00.
    await page.clock.setSystemTime(new Date('2026-12-22T09:16:00Z'));
    await page.clock.fastForward('01:00');
    await expect(card).toHaveCount(0);
    await expect(page.locator('#answer')).not.toContainText('Nie ma też ostrzeżeń');
    await expect(page.locator('#banner')).toContainText('brak danych nie oznacza braku zagrożeń');
    await expect(page.locator('#banner')).toContainText(/ostatni poprawny odczyt 21 grudnia(,| o)? 16:30/);
  });

  test('fetches new data every few minutes and follows the newest check', async ({ page }) => {
    let calls = 0;
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => {
      calls += 1;
      route.fulfill({ contentType: 'application/json', body: calls === 1 ? view : fixture('imgw-view-next') });
    });
    await page.goto('/?powiat=1206');
    // Rendered, so the refresh timer is running before the clock moves.
    await expect(page.locator('#health')).toContainText('16:30');
    await expect(page.locator('#cards article')).toHaveCount(0);

    await page.clock.fastForward('05:00');
    await expect(page.locator('#cards article').first()).toContainText('Gęsta mgła');
    await expect(page.locator('#health')).toContainText('16:40');
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test('catches up when the tab becomes visible again', async ({ page }) => {
    let calls = 0;
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => {
      calls += 1;
      route.fulfill({ contentType: 'application/json', body: view });
    });
    await page.goto('/');
    await expect(page.locator('#health')).toContainText('16:30');
    await page.clock.setSystemTime(new Date('2026-12-21T15:32:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => calls).toBe(2);
  });

  test('a failed refresh keeps the last data', async ({ page }) => {
    await page.goto('/?powiat=1263');
    await expect(page.locator('#cards article').first().locator('.state')).toHaveText('Obowiązuje');
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.abort());
    await page.clock.fastForward('05:00');
    await expect(page.locator('#cards article').first().locator('.state')).toHaveText('Obowiązuje');
    await expect(page.locator('#banner')).toBeHidden();
  });
});

test.describe('phase 3: coverage and delay are visible', () => {
  test('the page states what it covers', async ({ page }) => {
    await page.goto('/');
    // A file with the meteo source only says so; with hydro, see phase 4.
    await expect(page.locator('#coverage')).toContainText('ostrzeżenia meteorologiczne IMGW-PIB dla powiatów');
    await expect(page.locator('#coverage')).toContainText('Ostrzeżenia hydrologiczne nie są jeszcze podłączone. Komunikaty Alert RCB nie są jeszcze podłączone');
  });

  test('the check time comes with how long ago it was, updated while open', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#health')).toContainText('16:30 · przed chwilą');
    await page.clock.fastForward('03:00');
    await expect(page.locator('#health')).toContainText('16:30 · 3 min temu');
  });
});

test.describe('review 3: a slow request', () => {
  /** First request answered at once; later ones wait until the test releases them. */
  async function holdLater(page: import('@playwright/test').Page) {
    const waiting: import('@playwright/test').Route[] = [];
    let calls = 0;
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => {
      calls += 1;
      if (calls === 1) return route.fulfill({ contentType: 'application/json', body: view });
      waiting.push(route);
    });
    return { waiting, calls: () => calls };
  }

  test('a late answer to an earlier request cannot replace a newer file', async ({ page }) => {
    const net = await holdLater(page);
    await page.goto('/?powiat=1206');
    await expect(page.locator('#health')).toContainText('16:30');

    // Request 2 hangs; the page gives up on it after 20 s and sends no other meanwhile.
    await page.clock.fastForward('05:00');
    await expect.poll(() => net.waiting.length).toBe(1);
    await page.clock.fastForward('01:00');
    expect(net.calls()).toBe(2);

    // Request 3 brings the 16:40 file.
    await page.clock.fastForward('05:00');
    await expect.poll(() => net.waiting.length).toBe(2);
    await net.waiting[1].fulfill({ contentType: 'application/json', body: fixture('imgw-view-next') });
    const health = page.locator('#health');
    await expect(health).toContainText('16:40');

    // The answer to request 2 (16:30) arrives last: it must not take the page back.
    await net.waiting[0].fulfill({ contentType: 'application/json', body: view }).catch(() => {});
    await page.clock.fastForward('01:00');
    await expect(health).toContainText('16:40');
    await expect(page.locator('#cards article').first()).toContainText('Gęsta mgła');
  });

  test('the data turns stale on time while a request hangs', async ({ page }) => {
    const net = await holdLater(page);
    await page.goto('/?powiat=1263');
    await expect(page.locator('#cards article').first().locator('.state')).toHaveText('Obowiązuje');
    await page.clock.fastForward('05:00');
    await expect.poll(() => net.waiting.length).toBe(1);

    // The page is behind, which is not the source's fault.
    await page.clock.fastForward('01:31:00');
    await expect(page.locator('#banner')).toContainText('widzisz stan z 16:30');
    await expect(page.locator('#banner')).not.toContainText('brak aktualnych danych');
    await expect(page.locator('#health')).toContainText('stan z 16:30');
  });
});

test.describe('a tab that slept', () => {
  /** The page's own reads after the first, answered by `later`; the tab comes back after three hours. */
  async function comeBack(page: import('@playwright/test').Page, later: (route: import('@playwright/test').Route, call: number) => unknown) {
    let calls = 0;
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => {
      calls += 1;
      return calls === 1 ? route.fulfill({ contentType: 'application/json', body: view }) : later(route, calls - 1);
    });
    await page.goto('/?powiat=1206');
    await expect(page.locator('#health')).toContainText('16:30');
    // Only the clock moves: the timers of a frozen tab do not run.
    await page.clock.setSystemTime(new Date('2026-12-21T18:30:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  }
  /** The next file as the Worker would have it three hours later. */
  const fresh = () => fixture('imgw-view-next').replaceAll('2026-12-21T15:40:00Z', '2026-12-21T18:30:00Z');

  test('says it is reading, and does not blame the source, until the answer comes', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await comeBack(page, async (route) => {
      await held;
      await route.fulfill({ contentType: 'application/json', body: fresh() });
    });
    const banner = page.locator('#banner');
    await expect(banner).toContainText('Wczytuję najnowsze dane');
    await expect(banner).toContainText('16:30');
    await expect(banner).not.toContainText('brak aktualnych danych');
    await expect(page.locator('#health')).toContainText('Wczytuję najnowsze dane');
    release();
    await expect(banner).toBeHidden();
    await expect(page.locator('#health')).toContainText('19:30');
  });

  test('a first read lost to a waking network is repeated within seconds', async ({ page }) => {
    await comeBack(page, (route, call) => (call === 1 ? route.abort() : route.fulfill({ contentType: 'application/json', body: fresh() })));
    await expect(page.locator('#health')).toContainText('19:30');
    await expect(page.locator('#banner')).toBeHidden();
  });

  test('without a connection it says so and gives a button that reads again', async ({ page }) => {
    let online = false;
    await comeBack(page, (route) => (online ? route.fulfill({ contentType: 'application/json', body: fresh() }) : route.abort()));
    const banner = page.locator('#banner');
    await expect(banner).toContainText('Nie udało się pobrać nowych danych', { timeout: 10_000 });
    await expect(banner).toContainText('brak danych nie oznacza braku zagrożeń');
    online = true;
    await banner.getByRole('button', { name: 'Spróbuj ponownie' }).click();
    await expect(banner).toBeHidden();
    await expect(page.locator('#health')).toContainText('19:30');
  });

  test('a request frozen with the tab does not hold up the new one', async ({ page }) => {
    let calls = 0;
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => {
      calls += 1;
      if (calls === 1) return route.fulfill({ contentType: 'application/json', body: view });
      if (calls === 3) return route.fulfill({ contentType: 'application/json', body: fresh() });
    });
    await page.goto('/?powiat=1206');
    await expect(page.locator('#health')).toContainText('16:30');
    await page.clock.setSystemTime(new Date('2026-12-21T15:32:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => calls).toBe(2);
    await page.clock.setSystemTime(new Date('2026-12-21T18:30:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#health')).toContainText('19:30');
  });
});

test.describe('phase 4: IMGW hydro warnings', () => {
  // Meteo as in imgw-view plus the hydro feed (examples/imgw-hydro): checks at
  // 16:20 (01) and 16:30 (02), where the flood warning got new text and area.
  test.beforeEach(async ({ page }) => {
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) =>
      route.fulfill({ contentType: 'application/json', body: fixture('imgw-hydro') }),
    );
  });

  test('a county gets its voivodeship hydro warnings apart, with the basin and a caveat', async ({ page }) => {
    await page.goto('/?powiat=1061');
    await expect(page.locator('.panel__summary')).toContainText('1 ostrzeżenie hydrologiczne w województwie');
    const regional = page.getByRole('region', { name: 'Ostrzeżenia hydrologiczne dla województw' });
    await expect(page.locator('#fold-hydro > summary')).toHaveText(/Rzeki, województwo łódzkie\s*1 ostrzeżenie/);
    await expect(regional).toBeHidden();
    await page.locator('#fold-hydro > summary').click();
    await expect(regional).toContainText('nie wie, czy ostrzeżenie obejmuje ten powiat');
    const card = regional.locator('article');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('Susza hydrologiczna');
    await expect(card).toContainText('województwo łódzkie (łódzkie, zlewnia rzeki A (fikcyjna))');
    await expect(card).toContainText('Do odwołania');
    await expect(card).toContainText('IMGW-PIB · ostrzeżenia hydrologiczne');
  });

  test('hydro marks whole voivodeships with a count, apart from county alerts', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.panel__summary')).toContainText('w 3 powiatach, 2 ostrzeżenia hydrologiczne w województwach');
    // Rivers wait folded and off the map until their list is opened.
    await expect(page.locator('.region-pin')).toHaveCount(0);
    await expect(page.locator('path.area-1001')).toHaveCSS('fill', 'rgb(255, 255, 255)');
    await page.locator('#fold-hydro > summary').click();
    await expect(page.locator('#legend')).toContainText('nie w każdym powiecie');
    // lubelskie, podkarpackie, łódzkie, opolskie; a county there gets the pale tint, not an alert colour.
    await expect(page.locator('.leaflet-marker-pane .region-pin')).toHaveCount(4);
    await expect(page.locator('.region-pin[data-woj="10"]')).toHaveText('1');
    await expect(page.locator('path.area-1001')).toHaveCSS('fill', 'rgb(221, 241, 253)');
    // Announced frost is paler than a warning in force, and the rivers do not cover it.
    await expect(page.locator('path.area-0201')).toHaveCSS('fill', 'rgb(253, 230, 138)');
    await page.locator('#fold-hydro > summary').click();
    await expect(page.locator('.region-pin[data-woj]')).toHaveCount(0);
    await expect(page.locator('path.area-1001')).toHaveCSS('fill', 'rgb(255, 255, 255)');
  });

  test('a changed text shows what was added and removed, word by word', async ({ page }) => {
    await page.goto('/?powiat=0663');
    const card = page.locator('#regional article', { hasText: 'Wezbranie' });
    await expect(card.getByText('Szczegóły i zmiany')).toHaveCount(1);
    await expect(card.locator('.history')).toContainText('Dodano województwo podkarpackie; zmieniono treść');
    await page.locator('#fold-hydro > summary').click();
    await card.locator('.card__head').click();
    await card.getByText('Szczegóły i zmiany').click();
    await card.getByText('Pokaż zmiany w treści').click();
    const diff = card.locator('.diff p').first();
    await expect(diff.locator('ins').first()).toContainText('dalszy');
    await expect(diff.locator('ins').last()).toContainText('możliwe przekroczenie stanów alarmowych.');
    await expect(diff.locator('del')).toContainText(['B.']);
    await expect(card.locator('.diff__legend')).toContainText('porównanie słowo po słowie z wersją 1');
  });

  test('the scope and the processing notes name hydro', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#coverage')).toContainText('ostrzeżenia hydrologiczne IMGW-PIB dla województw i zlewni rzek');
    await expect(page.locator('#coverage')).toContainText('Komunikaty Alert RCB nie są jeszcze podłączone');
    await expect(page.locator('#attribution')).toContainText('meteorologicznych i hydrologicznych');
    await expect(page.locator('#attribution')).toContainText('jednym z 16 województw PRG');
  });

  test('a warning of the highest level leaves "less urgent" and is on the map at once', async ({ page }) => {
    const data = JSON.parse(fixture('imgw-hydro'));
    data.snapshots.at(-1).alerts.find((a: { title: string }) => a.title.startsWith('Wezbranie')).level = '3';
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.goto('/');
    await expect(page.locator('#cards #fold-hydro > summary')).toContainText('1 ostrzeżenie najwyższego stopnia');
    // lubelskie and podkarpackie only: the drought still waits.
    await expect(page.locator('.region-pin')).toHaveCount(2);
    await page.locator('#fold-hydro > summary').click();
    await expect(page.locator('.region-pin')).toHaveCount(4);
  });

  test('warnings of one name are one row that opens to their basins', async ({ page }) => {
    const data = JSON.parse(fixture('imgw-hydro'));
    const snap = data.snapshots.at(-1);
    data.areas['14'] = { label: 'województwo mazowieckie' };
    const drought = snap.alerts.find((a: { title: string }) => a.title === 'Susza hydrologiczna');
    snap.alerts.push({ ...drought, key: 'imgw-hydro/second', event: 'second', areas: ['14'], area_notes: { '14': 'mazowieckie, zlewnia rzeki Z (fikcyjna), susza hydrologiczna' } });
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.goto('/');
    await page.locator('#fold-hydro > summary').click();
    const group = page.getByRole('group', { name: 'Susza hydrologiczna' });
    await expect(group).toContainText('2 ostrzeżenia w 3 województwach');
    await expect(group.locator('article')).toHaveCount(2);
    await expect(group.locator('article').first()).toBeHidden();
    await group.locator('.card__head').first().click();
    await expect(group.locator('article').last()).toContainText('Zlewnia rzeki Z (fikcyjna)');
    // The issuer's own words are one more tap away.
    await group.locator('article .card__head').last().click();
    await expect(group.locator('article').last().locator('.card__text')).toBeVisible();
  });

  test('a county without river warnings says so, and another place starts at the top', async ({ page }) => {
    await page.goto('/?powiat=0264');
    await expect(page.locator('#fold-hydro > summary')).toContainText('brak ostrzeżeń');
    await page.locator('#fold-hydro > summary').click();
    await expect(page.locator('#fold-hydro')).toContainText('IMGW nie ogłasza teraz ostrzeżeń hydrologicznych w tym województwie');
    await page.locator('#attribution').scrollIntoViewIfNeeded();
    await page.evaluate(() => scrollTo(0, 60));
    await page.locator('#clear').evaluate((el: HTMLElement) => el.click());
    await expect(page).not.toHaveURL(/powiat/);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    // The open list stays open: the person asked for rivers.
    await expect(page.getByRole('region', { name: 'Ostrzeżenia hydrologiczne dla województw' })).toBeVisible();
  });

  test('review 4: the tooltip agrees with the panel for a county with only hydro', async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover tooltips are a desktop feature');
    await page.goto('/?powiat=1001');
    await expect(page.locator('.panel__summary')).toContainText('Brak obowiązujących alertów dla powiatu · 1 ostrzeżenie hydrologiczne w województwie');
    const tip = page.locator('.area-tip');
    // The map may still move under the pointer and open a neighbour's tooltip: point again until it stands.
    await expect(async () => {
      await page.mouse.move(0, 0);
      await page.locator('.area-1001').hover();
      await expect(tip).toHaveCount(1, { timeout: 1000 });
      await expect(tip).toHaveText(/powiat bełchatowski.*Brak alertów w tym powiecie.*1 ostrzeżenie hydrologiczne w województwie/s, { timeout: 1000 });
    }).toPass({ timeout: 10_000 });
  });

  test('a file that adds hydro shows it', async ({ page }) => {
    await page.unroute('**/data/imgw.json');
    let calls = 0;
    await page.route('**/data/imgw.json', (route) =>
      route.fulfill({ contentType: 'application/json', body: ++calls === 1 ? view : fixture('imgw-hydro') }),
    );
    await page.goto('/?powiat=1001');
    await expect(page.locator('#health')).toContainText('16:30');
    await expect(page.locator('#fold-hydro')).toHaveCount(0);
    await page.clock.fastForward('06:00');
    await expect(page.locator('#fold-hydro > summary')).toContainText('1 ostrzeżenie');
  });

  test('backend error codes are shown in Polish', async ({ page }) => {
    const data = JSON.parse(fixture('imgw-hydro'));
    const last = data.snapshots.at(-1);
    const hydro = last.sources.find((x: { id: string }) => x.id === 'imgw-hydro');
    // Last good read two hours before the check: the page ages it to stale.
    Object.assign(hydro, { state: 'stale', last_success: '2026-12-21T13:30:00Z', last_error: 'invalid_response: H1: empty text' });
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.goto('/');
    await expect(page.locator('#banner')).toContainText('niepoprawna odpowiedź źródła');
    await expect(page.locator('body')).not.toContainText('empty text');
  });

  test('each source has its own status line', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#sources')).toContainText('IMGW-PIB · ostrzeżenia meteorologiczne');
    await expect(page.locator('#sources')).toContainText('IMGW-PIB · ostrzeżenia hydrologiczne');
  });
});

test.describe('phase 5: GIOŚ air quality notices', () => {
  test.beforeEach(async ({ page }) => {
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: fixture('imgw-air') }));
  });

  test('a county shows the measurement at its station, with the day, the value and a caveat', async ({ page }) => {
    await page.goto('/?powiat=0210');
    const air = page.locator('#air');
    await expect(air).toContainText('jednej stacji nie opisuje całego powiatu');
    const card = air.locator('article');
    await expect(card).toHaveCount(1);
    await expect(card.locator('.state')).toHaveText('Najnowsze powiadomienie');
    await expect(card).toContainText('PM10: przekroczony poziom informowania');
    await expect(card).toContainText('Lubań, ul. Ludowa');
    await expect(card).toContainText('doba 20 grudnia 2026');
    await expect(card).toContainText('109,8 µg/m³');
    await expect(card).not.toContainText('Obowiązuje');
    await expect(page.locator('.panel__summary')).toContainText('Brak obowiązujących alertów');
  });

  test('stations are marked on the map and the county is not coloured', async ({ page }) => {
    await page.goto('/');
    // The alert level at once, the lower one with its list.
    await expect(page.locator('#map .station-pin')).toHaveCount(1);
    await page.locator('#fold-air > summary').click();
    await expect(page.locator('[data-station="20468"]')).toBeVisible();
    await expect(page.locator('#map .station-pin')).toHaveCount(2);
    await expect(page.locator('.area-0210')).toHaveCSS('fill', 'rgb(255, 255, 255)');
  });

  test('the air list leads to the county of a station and names its source', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#cards #fold-air > summary')).toContainText('1 powiadomienie o poziomie alarmowym');
    await page.locator('#fold-air > summary').click();
    // The alert level first; a row opens the station's county with the full card.
    const rows = page.locator('#air .station-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('poziom alarmowy');
    await expect(page.locator('.station-pin--alarm[data-station]')).toHaveCount(1);
    await expect(page.locator('#attribution-gios')).toContainText('Źródło danych: GIOŚ - EKOINFONET');
    await rows.first().click();
    await expect(page.locator('h1')).toHaveText('powiat kłodzki');
    await expect(page.locator('#air article')).toHaveCount(1);
  });

  test('a notice leaves an open page when it is no longer the newest', async ({ page }) => {
    await page.goto('/?powiat=0210');
    await page.clock.setSystemTime(new Date('2026-12-22T06:05:00Z'));
    await page.clock.fastForward('01:00');
    await expect(page.locator('#air')).toHaveCount(0);
    await expect(page.locator('#fold-air > summary')).toContainText('brak aktualnych danych');
    await expect(page.locator('.station-pin[data-station]')).toHaveCount(0);
  });
});

test.describe('review 5', () => {
  test('a failing source is named under the answer while others are fresh', async ({ page }) => {
    const data = JSON.parse(fixture('imgw-air'));
    const now = Date.parse(data.default_time);
    const meteo = data.snapshots.at(-1).sources.find((s: { id: string }) => s.id === 'imgw-meteo');
    Object.assign(meteo, { state: 'current', last_success: new Date(now - 40 * 60_000).toISOString(), last_error: 'http: HTTP 500' });
    await page.clock.install({ time: new Date(now + 30_000) });
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.goto('/');
    const health = page.locator('#health');
    await expect(health).toContainText('Pogoda:');
    await expect(health).toContainText('40 min temu');
    await expect(page.locator('#sources')).toContainText('kolejna próba nieudana');
  });

  test('the counties are not tab stops', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('path.area').first()).toBeAttached();
    expect(await page.locator('path.area:not([tabindex="-1"])').count()).toBe(0);
    await expect(page.locator('#clock')).toHaveCount(0);
  });
});

test('a warning for many counties folds its list, and no "1" covers the colour', async ({ page }) => {
  const data = JSON.parse(view);
  const snap = data.snapshots.at(-1);
  const alert = snap.alerts[0];
  alert.areas = ['0201', '0202', '0203', '0204', '0205', '0206', '0207', '0208', '0209', '0210', '0211', '0212', '0213', '0214'];
  for (const code of alert.areas) snap.by_area[code] = [{ key: alert.key, covers_now: true, revisions: [alert.revision] }];
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
  await page.goto('/');
  await expect(page.locator('#cards .facts summary', { hasText: '14 powiatów' })).toHaveCount(1);
  await expect(page.locator('.warning-label').first()).toBeVisible();
  await expect(page.locator('.count-pin')).toHaveCount(0);
});

test.describe('review 6', () => {
  test('on a phone the answer comes first and one finger scrolls the page over the map', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a phone layout');
    await page.goto('/');
    const y = async (s: string) => (await page.locator(s).boundingBox())!.y;
    expect(await y('#answer')).toBeLessThan(await y('#map'));
    expect(await y('#map')).toBeLessThan(await y('#cards'));
    await expect(page.locator('#map')).not.toHaveClass(/leaflet-touch-drag/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test('going back to the whole country keeps the keyboard in the panel', async ({ page }) => {
    await page.goto('/?powiat=1263');
    await page.locator('#clear').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('h1')).toHaveText('Teraz w Polsce');
    await expect(page.locator('h1')).toBeFocused();
  });
});
