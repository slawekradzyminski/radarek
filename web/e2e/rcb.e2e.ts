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
