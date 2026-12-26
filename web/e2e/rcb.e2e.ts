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

  test('the threat fills the answer, comes once and is dark on the map', async ({ page }) => {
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

  test('a siren exercise is not an alert', async ({ page }) => {
    await page.goto('/?powiat=1261');
    await expect(page.locator('.panel__summary')).toContainText('1 trening syren');
    await expect(page.locator('.panel__summary')).toContainText('Brak obowiązujących alertów');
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
