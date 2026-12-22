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
  // Also on the map itself, which is visible without opening the panel.
  await expect(page.locator('.leaflet-control-attribution')).toContainText('Ostrzeżenia: IMGW-PIB (dane przetworzone)');
});

test('IMGW card shows the issuer fields and Polish time only', async ({ page }) => {
  await page.goto('/?powiat=1263');
  const card = page.locator('#cards article').first();
  await expect(card).toContainText('Gęsta mgła');
  await expect(card).toContainText('prawdopodobieństwo 80%');
  await expect(card).toContainText('Biuro testowe (fikcyjne)');
  // 16:00 Polish time in the feed, never shown as UTC.
  await expect(card).toContainText('16:00');
  await expect(page.getByRole('button', { name: 'Pokaż stan o 16:30 czasu polskiego' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('UTC');
  await expect(page.locator('.clock__label')).toContainText('Sprawdzenia IMGW');
});

test('a missing data file says so instead of showing an empty map', async ({ page }) => {
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (route) => route.fulfill({ status: 503, body: '{}' }));
  await page.goto('/');
  await expect(page.locator('#load-error')).toContainText('Nie udało się wczytać ostrzeżeń IMGW');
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
    await expect(page.locator('.empty--nodata')).toContainText('Brak danych nie oznacza braku zagrożeń');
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
    await expect(page.locator('.clock__step')).toHaveCount(1);
    await expect(page.locator('#cards article')).toHaveCount(0);

    await page.clock.fastForward('05:00');
    await expect(page.locator('#cards article').first()).toContainText('Gęsta mgła');
    await expect(page.getByRole('button', { name: 'Pokaż stan o 16:40 czasu polskiego' })).toHaveAttribute('aria-pressed', 'true');
    expect(calls).toBeGreaterThanOrEqual(2);

    // A moment picked by hand stays put while the page keeps refreshing.
    await page.getByRole('button', { name: 'Pokaż stan o 16:30 czasu polskiego' }).click();
    await page.clock.fastForward('05:00');
    await expect(page.getByRole('button', { name: 'Pokaż stan o 16:30 czasu polskiego' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#cards article')).toHaveCount(0);
  });

  test('catches up when the tab becomes visible again', async ({ page }) => {
    let calls = 0;
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => {
      calls += 1;
      route.fulfill({ contentType: 'application/json', body: view });
    });
    await page.goto('/');
    await expect(page.locator('.clock__step')).toHaveCount(1);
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

test('review 2: a check before midnight shows its own day', async ({ page }) => {
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: fixture('imgw-midnight') }),
  );
  await page.clock.setSystemTime(new Date('2026-12-21T23:00:30Z'));
  await page.goto('/');
  const label = page.locator('.clock__label');
  await expect(label).toContainText('22');
  const before = page.getByRole('button', { name: 'Pokaż stan o 23:50 czasu polskiego, 21 grudnia 2026' });
  await expect(before).toHaveText('21.12 23:50');
  await expect(page.getByRole('button', { name: 'Pokaż stan o 00:00 czasu polskiego, 22 grudnia 2026' })).toHaveText(
    '22.12 00:00',
  );
  await before.click();
  await expect(label).toContainText(/21(\.12\.2026| grudnia 2026)/);
  await expect(label).not.toContainText('22');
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

  test('a moment picked on the clock shows no delay', async ({ page }) => {
    await page.route('**/data/imgw.json', (route) =>
      route.fulfill({ contentType: 'application/json', body: fixture('imgw-view-next') }),
    );
    await page.clock.setSystemTime(new Date('2026-12-21T15:40:30Z'));
    await page.goto('/');
    await page.getByRole('button', { name: 'Pokaż stan o 16:30 czasu polskiego' }).click();
    await expect(page.locator('#health')).not.toContainText('temu');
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
    await expect(page.locator('.clock__step')).toHaveCount(1);

    // Request 2 hangs; the page gives up on it after 20 s and sends no other meanwhile.
    await page.clock.fastForward('05:00');
    await expect.poll(() => net.waiting.length).toBe(1);
    await page.clock.fastForward('01:00');
    expect(net.calls()).toBe(2);

    // Request 3 brings the 16:40 file.
    await page.clock.fastForward('05:00');
    await expect.poll(() => net.waiting.length).toBe(2);
    await net.waiting[1].fulfill({ contentType: 'application/json', body: fixture('imgw-view-next') });
    const at1640 = page.getByRole('button', { name: 'Pokaż stan o 16:40 czasu polskiego' });
    await expect(at1640).toHaveAttribute('aria-pressed', 'true');

    // The answer to request 2 (16:30) arrives last: it must not take the page back.
    await net.waiting[0].fulfill({ contentType: 'application/json', body: view }).catch(() => {});
    await page.clock.fastForward('01:00');
    await expect(at1640).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#cards article').first()).toContainText('Gęsta mgła');
  });

  test('the data turns stale on time while a request hangs', async ({ page }) => {
    const net = await holdLater(page);
    await page.goto('/?powiat=1263');
    await expect(page.locator('#cards article').first().locator('.state')).toHaveText('Obowiązuje');
    await page.clock.fastForward('05:00');
    await expect.poll(() => net.waiting.length).toBe(1);

    await page.clock.fastForward('01:31:00');
    await expect(page.locator('#banner')).toContainText('brak aktualnych danych');
    await expect(page.locator('#health')).toContainText('1 źródło bez aktualnych danych');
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
    await expect(regional.locator('.regional__title')).toHaveText('Województwo łódzkie · rzeki');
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
    await expect(page.locator('#legend-body')).toContainText('nie muszą obejmować każdego powiatu');
    // lubelskie, podkarpackie, łódzkie, opolskie; a county there gets the pale tint, not an alert colour.
    await expect(page.locator('.map-frame .leaflet-marker-pane .region-pin')).toHaveCount(4);
    await expect(page.locator('.region-pin[data-woj="10"]')).toHaveText('1');
    await expect(page.locator('path.area-1001')).toHaveAttribute('fill', '#DDF1FD');
    await expect(page.locator('path.area-0201')).toHaveAttribute('fill', '#FFFFFF');
    // The Meteo filter takes hydro off the map.
    await page.getByRole('button', { name: /^Pogoda/ }).click();
    await expect(page.locator('.region-pin[data-woj]')).toHaveCount(0);
    await expect(page.locator('path.area-1001')).toHaveAttribute('fill', '#FFFFFF');
  });

  test('a changed text shows what was added and removed, word by word', async ({ page }) => {
    await page.goto('/?powiat=0663');
    const card = page.locator('.regional article', { hasText: 'Wezbranie' });
    await expect(card.locator('.card__rev')).toHaveText('wersja 2');
    await expect(card.locator('.history')).toContainText('Dodano województwo podkarpackie; zmieniono treść');
    // On a phone the list is in a sheet that opens first.
    const toggle = page.locator('#sheet-toggle');
    if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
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

  test('review 4: the Hydro filter opens every hydro warning, in the panel', async ({ page, isMobile }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Rzeki: 2/ }).click();
    const regional = page.getByRole('region', { name: 'Ostrzeżenia hydrologiczne dla województw' });
    await expect(regional).toBeInViewport();
    await expect(regional.locator('.regional__title')).toHaveText('Rzeki · 2');
    await expect(regional.locator('article', { hasText: 'Wezbranie' })).toContainText('lubelskie, podkarpackie');
    await expect(regional.locator('article', { hasText: 'Susza' })).toContainText('łódzkie, opolskie');
    // On a phone the list is a sheet: the filter opens it.
    if (isMobile) await expect(page.locator('#panel')).toHaveClass(/is-open/);
  });

  test('warnings of one name are one row that opens to their basins', async ({ page, isMobile }) => {
    const data = JSON.parse(fixture('imgw-hydro'));
    const snap = data.snapshots.at(-1);
    data.areas['14'] = { label: 'województwo mazowieckie' };
    const drought = snap.alerts.find((a: { title: string }) => a.title === 'Susza hydrologiczna');
    snap.alerts.push({ ...drought, key: 'imgw-hydro/second', event: 'second', areas: ['14'], area_notes: { '14': 'mazowieckie, zlewnia rzeki Z (fikcyjna), susza hydrologiczna' } });
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.goto('/');
    if (isMobile) await page.locator('#sheet-toggle').click();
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

  test('the Hydro filter with a county that has none leads to the country list', async ({ page, isMobile }) => {
    await page.goto('/?powiat=0264');
    const chip = page.getByRole('button', { name: /^Rzeki: 2/ });
    // Fully on screen without scrolling the row, also on a phone.
    await expect(chip).toBeInViewport({ ratio: 1 });
    await chip.click();
    if (isMobile) await expect(page.locator('#panel')).toHaveClass(/is-open/);
    await expect(page.locator('#cards')).toContainText('W tym województwie nie ma ostrzeżeń hydrologicznych');
    await page.getByRole('button', { name: 'Cała Polska: 2 ostrzeżenia hydrologiczne' }).click();
    await expect(page.locator('.regional__title')).toHaveText('Rzeki · 2');
    await expect(page.locator('.regional__title')).toBeInViewport();
    await expect(page).not.toHaveURL(/powiat/);
  });

  test('review 4.1: from Meteo, one click on Hydro shows only hydro', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Pogoda/ }).click();
    await page.getByRole('button', { name: /^Rzeki/ }).click({ force: true });
    await expect(page.getByRole('button', { name: /^Rzeki/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /^Pogoda/ })).toHaveAttribute('aria-pressed', 'false');
  });

  test('review 4.1: Hydro with a county shows its list; another county starts at the top', async ({ page, isMobile }) => {
    await page.goto('/?powiat=1001');
    await page.getByRole('button', { name: /^Rzeki/ }).click();
    await expect(page.locator('.regional__title')).toBeInViewport();
    if (isMobile) return void (await expect(page.locator('#sheet-toggle')).toHaveAttribute('aria-expanded', 'true'));
    await page.locator('#clear').click();
    await expect(page.locator('.regional__title')).toHaveText('Rzeki · 2');
    const scroll = page.locator('#panel-scroll');
    await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect(await scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.locator('path.area-1001').click();
    await expect(page).toHaveURL(/\/powiat-belchatowski$/);
    expect(await scroll.evaluate((el) => el.scrollTop)).toBe(0);
  });

  test('review 4: the tooltip agrees with the panel for a county with only hydro', async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover tooltips are a desktop feature');
    await page.goto('/?powiat=1001');
    await expect(page.locator('.panel__summary')).toContainText('Brak obowiązujących alertów dla powiatu · 1 ostrzeżenie hydrologiczne w województwie');
    await page.locator('.area-1001').hover();
    const tip = page.locator('.area-tip');
    // The map still settles under the pointer: tooltips of counties passed on the way fade out first.
    await expect(tip).toHaveCount(1);
    await expect(tip).toContainText('Brak alertów dla powiatu w podłączonych źródłach');
    await expect(tip).toContainText('1 ostrzeżenie hydrologiczne w województwie (lista w panelu)');
    // Hydro hidden by the filter: no claim about it either way.
    await page.getByRole('button', { name: /^Pogoda/ }).click();
    await expect(tip).toHaveCount(0);
    await page.locator('.area-1001').hover({ force: true });
    await expect(tip).toHaveCount(1);
    await expect(tip).toContainText('Brak alertów dla powiatu');
    await expect(tip).not.toContainText('hydro');
  });

  test('review 4: a file that adds hydro shows it, even with a filter on', async ({ page }) => {
    await page.unroute('**/data/imgw.json');
    let calls = 0;
    await page.route('**/data/imgw.json', (route) =>
      route.fulfill({ contentType: 'application/json', body: ++calls === 1 ? view : fixture('imgw-hydro') }),
    );
    await page.goto('/?powiat=1001');
    await expect(page.getByRole('button', { name: /Rzeki · niepodłączone/ })).toBeDisabled();
    // With one source, clicking it is "all kinds"; that choice must cover a new source.
    await page.getByRole('button', { name: /^Pogoda/ }).click();
    await page.clock.fastForward('06:00');
    await expect(page.getByRole('button', { name: /^Rzeki: 2/ })).toBeEnabled();
    await expect(page.locator('.panel__summary')).toContainText('1 ostrzeżenie hydrologiczne w województwie');
    await expect(page.getByRole('region', { name: 'Ostrzeżenia hydrologiczne dla województw' })).toBeVisible();
  });

  test('review 4.1: a filter or a moment lost with one file does not come back with the next', async ({ page }) => {
    const both = fixture('imgw-hydro');
    // The same file without its earlier moment and without hydro.
    const d = JSON.parse(both);
    d.sources = d.sources.filter((s: { id: string }) => s.id !== 'imgw-hydro');
    d.snapshots = d.snapshots.slice(-1);
    d.snapshots[0].sources = d.snapshots[0].sources.filter((s: { id: string }) => s.id !== 'imgw-hydro');
    d.snapshots[0].alerts = d.snapshots[0].alerts.filter((a: { source: string }) => a.source !== 'imgw-hydro');
    d.snapshots[0].by_area = {};
    d.clock = d.clock.slice(-1);
    const files = [both, JSON.stringify(d), both];
    let calls = 0;
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: files[Math.min(calls++, 2)] }));
    await page.goto('/');
    await page.getByRole('button', { name: /^Pogoda/ }).click();
    await page.locator('.clock button').first().click();
    await expect(page).toHaveURL(/czas=/);
    await page.clock.fastForward('06:00');
    await expect(page.getByRole('button', { name: /Rzeki · niepodłączone/ })).toBeDisabled();
    await page.clock.fastForward('06:00');
    await expect(page.getByRole('button', { name: /^Rzeki: 2/ })).toBeEnabled();
    await expect(page.getByRole('button', { name: /^Pogoda/ })).toHaveAttribute('aria-pressed', 'false');
    await expect(page).not.toHaveURL(/czas=/);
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
    await expect(page.locator('[data-station="20468"]')).toBeVisible();
    await expect(page.locator('.station-pin[data-station]')).toHaveCount(2);
    await expect(page.locator('.area-0210')).toHaveAttribute('fill', '#FFFFFF');
  });

  test('the air filter opens the country list and names its source', async ({ page, isMobile }) => {
    await page.goto('/?powiat=1263');
    await page.locator('[data-cat="air"]').click();
    if (isMobile) await expect(page.locator('#panel')).toHaveClass(/is-open/);
    await page.locator('#country-air').click();
    // The alert level first; a row opens the station's county with the full card.
    const rows = page.locator('#air .station-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('poziom alarmowy');
    await expect(page.locator('.station-pin--alarm[data-station]')).toHaveCount(1);
    await expect(page.locator('.count-pin:not(.legend__pin)')).toHaveCount(0);
    await expect(page.locator('#attribution-gios')).toContainText('Źródło danych: GIOŚ - EKOINFONET');
    await expect(page.locator('.leaflet-control-attribution')).toContainText('GIOŚ - EKOINFONET');
    await rows.first().click();
    await expect(page.locator('.panel h1')).toHaveText('powiat kłodzki');
    await expect(page.locator('#air article')).toHaveCount(1);
  });

  test('a notice stops being the newest by the clock of an open page', async ({ page }) => {
    await page.goto('/?powiat=0210');
    await page.clock.setSystemTime(new Date('2026-12-22T06:05:00Z'));
    await page.clock.fastForward('01:00');
    await expect(page.locator('#air .state')).toHaveText('Wcześniejsze powiadomienie');
    await expect(page.locator('.station-pin[data-station]')).toHaveCount(0);
  });
});

test.describe('review 5', () => {
  test('a failing source is named in the header while others are fresh', async ({ page, isMobile }) => {
    const data = JSON.parse(fixture('imgw-air'));
    const now = Date.parse(data.default_time);
    const meteo = data.snapshots.at(-1).sources.find((s: { id: string }) => s.id === 'imgw-meteo');
    Object.assign(meteo, { state: 'current', last_success: new Date(now - 40 * 60_000).toISOString(), last_error: 'http: HTTP 500' });
    await page.clock.install({ time: new Date(now + 30_000) });
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.goto('/');
    const health = page.locator(isMobile ? '#clock-health' : '#health');
    await expect(health).toContainText('Pogoda:');
    await expect(health).toContainText('40 min temu');
    await expect(page.locator('#sources')).toContainText('kolejna próba nieudana');
  });

  test('the counties are not tab stops and the clock is not called a demo', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('path.area').first()).toBeAttached();
    expect(await page.locator('path.area:not([tabindex="-1"])').count()).toBe(0);
    await expect(page.locator('#clock')).toHaveAttribute('aria-label', 'Sprawdzenia źródeł');
  });
});

test('a warning for many counties folds its list, and far out its "1" does not cover the colour', async ({ page }) => {
  const data = JSON.parse(view);
  const snap = data.snapshots.at(-1);
  const alert = snap.alerts[0];
  alert.areas = ['0201', '0202', '0203', '0204', '0205', '0206', '0207', '0208', '0209', '0210', '0211', '0212', '0213', '0214'];
  for (const code of alert.areas) snap.by_area[code] = [{ key: alert.key, covers_now: true, revisions: [alert.revision] }];
  await page.unroute('**/data/imgw.json');
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
  await page.goto('/');
  await expect(page.locator('#cards .facts summary', { hasText: '14 powiatów' })).toHaveCount(1);
  await expect(page.locator('.count-pin--one').first()).toBeHidden();
});

test.describe('review 6', () => {
  test('a closed phone sheet keeps the keyboard out of its hidden list', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the sheet is a phone layout');
    await page.goto('/');
    await expect(page.locator('#panel-scroll')).toHaveAttribute('inert', '');
    await page.locator('#sheet-toggle').click();
    await expect(page.locator('#panel-scroll')).not.toHaveAttribute('inert', '');
  });

  test('going back to the whole country keeps the keyboard in the panel', async ({ page }) => {
    await page.goto('/?powiat=1263');
    await page.locator('#clear').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.panel h1')).toHaveText('Teraz w Polsce');
    await expect(page.locator('.panel h1')).toBeFocused();
  });

  test('with every source stale the banner does not cover the clock', async ({ page }) => {
    const data = JSON.parse(fixture('imgw-air'));
    await page.clock.install({ time: new Date(Date.parse(data.default_time) + 3 * 3_600_000) });
    await page.unroute('**/data/imgw.json');
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.goto('/');
    const banner = page.locator('#banner');
    await expect(banner).toBeVisible();
    await expect(async () => {
      const [b, c] = [(await banner.boundingBox())!, (await page.locator('#clock').boundingBox())!];
      expect(b.y + b.height <= c.y || c.y + c.height <= b.y).toBe(true);
    }).toPass();
  });
});
