import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The page in its default mode: IMGW warnings from /data/imgw.json. The data
// file is the adapter's output for the fictional response
// examples/imgw/01-dwa-ostrzezenia.json, read at 16:30 Polish time.
const view = readFileSync(new URL('./fixtures/imgw-view.json', import.meta.url), 'utf8');

test.beforeEach(async ({ page }) => {
  await page.route('**/data/imgw.json', (route) => route.fulfill({ contentType: 'application/json', body: view }));
});

test('IMGW mode names the source, says the data is processed and links to how', async ({ page }) => {
  await page.goto('/?powiat=1263');
  await expect(page.locator('.demo-badge')).toHaveText('Dane IMGW-PIB');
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
