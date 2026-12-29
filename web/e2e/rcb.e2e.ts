import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Adapter output for examples/rcb/01-powietrze-i-trening.json (fictional), read at 16:30 Polish time.
const view = readFileSync(new URL('./fixtures/imgw-rcb.json', import.meta.url), 'utf8');

test.describe('phase 7: Alert RCB', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-21T15:30:30Z') });
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
  });

  test('an air threat is shown in its counties, with our end marked as ours and a link to the article', async ({ page }) => {
    await page.goto('/?powiat=0662');
    const card = page.locator('.card', { hasText: 'Zagrożenie atakiem z powietrza' }).first();
    await expect(card.locator('.state')).toHaveText('Obowiązuje');
    await expect(card).toContainText('Wydawca nie podał końca. Pokazujemy do 22 grudnia 15:20');
    await expect(card).toContainText('może pojawić się tu z opóźnieniem');
    await expect(card.getByRole('link', { name: /Oryginał/ })).toHaveAttribute('href', 'https://www.gov.pl/web/rcb/alert-rcb---test-powietrze');
    // The watched attack no longer covers this county, only the others.
    await expect(page.locator('.panel__summary')).toContainText('1 obowiązujący alert');
    await page.goto('/?powiat=1863');
    await expect(page.locator('.card', { hasText: 'Atak powietrzny na Ukrainę' }).locator('.state')).toHaveText('Obowiązuje');
  });

  test('the threat fills the answer, comes once and is dark on the map', { tag: '@phone' }, async ({ page }) => {
    await page.goto('/?powiat=0662');
    await expect(page.locator('#answer')).toHaveCSS('background-color', 'rgb(76, 29, 149)');
    await expect(page.locator('#answer .card__text').first()).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.card', { hasText: 'Zagrożenie atakiem z powietrza' })).toHaveCount(1);
    await expect(page.locator('path.area-0662')).toHaveCSS('fill', 'rgb(76, 29, 149)');
    await expect(page.locator('#legend')).toContainText('Zagrożenie z powietrza');
    // An exercise has its own colour and no number of alerts.
    await expect(page.locator('path.area-1261')).toHaveCSS('fill', 'rgb(3, 105, 161)');
    await expect(page.locator('#legend')).toContainText('Trening syren');
  });

  test('a cancelled threat reads as over, and leaves after six hours', async ({ page }) => {
    const file = JSON.parse(view);
    for (const snap of file.snapshots) {
      const a = snap.alerts.find((x: { title: string }) => x.title === 'Zagrożenie atakiem z powietrza');
      if (!a) continue;
      const [first] = a.history;
      a.state = 'cancelled';
      a.text = 'UWAGA! Brak zagrożenia na terenie Polski.';
      a.history = [first, { ...first, revision: 2, status: 'cancelled', time: '2026-12-21T15:04:00Z', observed_at: '2026-12-21T15:20:00Z', date_only: false, text: a.text, change: { added: [], removed: [], status_from: 'active', text_changed: true } }];
      for (const list of Object.values<{ key: string; covers_now: boolean; revisions: number[] }[]>(snap.by_area)) {
        for (const x of list) if (x.key === a.key) Object.assign(x, { covers_now: false, revisions: [1, 2] });
      }
    }
    await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(file) }));
    await page.goto('/');
    const card = page.locator('#cards .card', { hasText: 'Odwołano: zagrożenie atakiem z powietrza' });
    await expect(card).toContainText('Trwało dziś od 15:20 do 16:04');
    await expect(card).not.toContainText('Od dziś');
    await expect(page.locator('#answer')).not.toContainText('Zagrożenie atakiem z powietrza');
    await card.locator('summary').first().click();
    await expect(card).toContainText('Brak zagrożenia na terenie Polski');
    await card.getByText('Pierwotna treść i zmiany').click();
    await expect(card).toContainText('Znajdź bezpieczne miejsce');

    for (const snap of file.snapshots) {
      const a = snap.alerts.find((x: { state: string }) => x.state === 'cancelled');
      if (!a) continue;
      a.valid_from = a.history[0].time = '2026-12-21T08:00:00Z';
      a.history[1].time = '2026-12-21T09:00:00Z';
    }
    await page.goto('/');
    await expect(page.locator('#answer')).toBeVisible();
    await expect(page.locator('#cards .card').first()).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test('the same alert in two voivodeships is one card, and each part ends by itself', async ({ page }) => {
    const file = JSON.parse(view);
    const snap = file.snapshots.at(-1);
    const east = snap.alerts.find((x: { title: string }) => x.title === 'Atak powietrzny na Ukrainę');
    const south = { ...structuredClone(east), key: `${east.key}0`, event: `${east.event}0`, areas: ['1816', '1863'], valid_from: '2026-12-21T15:10:00Z', url: 'https://komunikaty.tvp.pl/komunikaty/podkarpackie/atak-z-powietrza/0' };
    east.areas = ['0619'];
    snap.alerts.push(south);
    for (const code of south.areas) for (const x of snap.by_area[code]) if (x.key === east.key) x.key = south.key;
    const serve = () => page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(file) }));
    await serve();
    await page.goto('/');
    const shared = page.locator('#answer .card--shared');
    await expect(shared).toHaveCount(1);
    await expect(shared.locator('.card__text:visible')).toHaveCount(1);
    const parts = shared.locator('.card__group .card');
    await expect(parts).toHaveCount(2);
    await expect(parts.nth(1)).toContainText('Od dziś, 16:10');
    await parts.nth(1).locator('summary').first().click();
    await expect(parts.nth(1).getByRole('link', { name: 'Treść w RSO' })).toHaveAttribute('href', south.url);
    // In a county only its own alert.
    await page.goto('/?powiat=1863');
    await expect(page.locator('.card', { hasText: 'Atak powietrzny na Ukrainę' })).toHaveCount(1);
    await expect(shared).toHaveCount(0);

    south.state = 'cancelled';
    south.history = [south.history[0], { ...south.history[0], revision: 9, status: 'cancelled', time: '2026-12-21T15:20:00Z', change: { added: [], removed: [], status_from: 'active', text_changed: false } }];
    for (const code of south.areas) for (const x of snap.by_area[code]) if (x.key === south.key) x.covers_now = false;
    await serve();
    await page.goto('/');
    await expect(page.locator('#answer .card', { hasText: 'Atak powietrzny na Ukrainę' })).toHaveCount(1);
    await expect(shared).toHaveCount(0);
    await expect(page.locator('#cards .card', { hasText: 'Odwołano: atak powietrzny na Ukrainę' })).toHaveCount(1);

    // Both over: one row, with the hours of each inside.
    east.state = 'cancelled';
    east.history = [east.history[0], { ...south.history[1], time: '2026-12-21T15:25:00Z' }];
    for (const code of east.areas) for (const x of snap.by_area[code]) if (x.key === east.key) x.covers_now = false;
    await serve();
    await page.goto('/');
    const row = page.locator('#cards > .card', { hasText: 'Odwołano: atak powietrzny na Ukrainę' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Ostatnie odwołanie dziś o 16:25');
    await row.locator('summary').first().click();
    await expect(row.locator('.card__group .card')).toHaveCount(2);
    await expect(row.locator('.card__group .card').nth(1)).toContainText('do 16:20');
  });

  test('a siren exercise is not an alert', async ({ page }) => {
    await page.goto('/?powiat=1261');
    await expect(page.locator('.panel__summary')).toContainText('1 trening syren');
    // Another alert in this data has no recognised county, so "no alerts" would be a guess.
    await expect(page.locator('.panel__summary')).toContainText('nie wiemy, czy dotyczy tego powiatu');
    await expect(page.locator('.panel__summary')).not.toContainText('obowiązując');
    const card = page.locator('#exercises .card');
    await expect(card.locator('.state')).toHaveText('Ćwiczenia od 21 grudnia 17:00');
    // RCB gave the day only, so no hour is made up.
    await expect(card.locator('dt', { hasText: 'Opublikowano' }).locator('+ dd')).toHaveText('21 grudnia 2026');
  });

  test('an article that was not understood is announced in every county', async ({ page }) => {
    await page.goto('/?powiat=0201');
    await expect(page.locator('.answer__title')).toHaveText('Jest alert RCB, ale nie wiemy, czy dotyczy tego miejsca');
    await page.locator('#unplaced').click();
    await expect(page.locator('.card', { hasText: 'Komunikat testowy bez zdania o odbiorcach' })).toBeVisible();
  });

  test('the notes name RCB, its licence and how areas are read', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#attribution-rcb')).toContainText('CC BY-SA 4.0');
    await expect(page.locator('#coverage')).toContainText('Alerty RCB, w tym o zagrożeniu z powietrza');
  });
});
