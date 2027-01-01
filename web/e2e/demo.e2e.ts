import { expect, test, type Page } from '@playwright/test';

const T = (hhmm: string) => `2026-01-01T${hhmm}:00Z`;

/** The fictional demo (`?dane=demo`); `query` is the rest of the query string. */
async function open(page: Page, query = '') {
  const rest = query.replace(/^\?/, '');
  await page.goto(`/?dane=demo${rest ? `&${rest}` : ''}`);
  await expect(page.locator('path.area-1216')).toHaveCount(1);
}

test.describe('acceptance from PLAN.md', () => {
  test('powiat tarnowski: two independent alerts through the demo clock', async ({ page }) => {
    await open(page, `?powiat=1216&czas=${T('10:00')}`);
    const cards = page.locator('.answer .card, #cards .card');
    await expect(cards).toHaveCount(2);
    await expect(page.locator('#answer')).toContainText('2 obowiązujące alerty');
    // A shared link fills the search field with the county it opens.
    await expect(page.getByRole('combobox', { name: /Szukaj/ })).toHaveValue('powiat tarnowski');

    await page.getByRole('button', { name: 'Pokaż stan o 12:00 czasu polskiego' }).click();
    await expect(cards).toHaveCount(2);
    await expect(page.locator('#answer')).toContainText('1 obowiązujący alert · 1 odwołany');
    await expect(cards.filter({ hasText: 'Odwołano:' })).toHaveCount(1);
    await expect(cards.filter({ hasText: 'Demo · komunikat RCB' })).toContainText('Obowiązuje');

    await page.getByRole('button', { name: 'Pokaż stan o 12:30 czasu polskiego' }).click();
    await expect(page.locator('#banner')).toContainText('HTTP 500');
    await expect(page.locator('#banner')).toContainText('Brak danych nie oznacza braku zagrożeń');
  });

  test('area B sees only the update and the cancellation', async ({ page }) => {
    await open(page, `?powiat=1206&czas=${T('11:00')}`);
    const items = page.locator('.card .history li');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Dodano powiat krakowski');
    await expect(items.nth(1)).toContainText('Odwołano');
  });

  test('page has no horizontal overflow', { tag: '@phone-only' }, async ({ page }) => {
    await open(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('review 1, bug 4: search field follows the selection', () => {
  test('clearing the selection empties the field; a map click fills it', { tag: '@phone' }, async ({ page }) => {
    await open(page);
    const search = page.getByRole('combobox', { name: /Szukaj/ });
    await search.fill('tarnow');
    await page.getByRole('option', { name: /^powiat tarnowski/ }).click();
    await expect(page).toHaveURL(/powiat=1216/);
    await expect(search).toHaveValue('powiat tarnowski');

    await page.getByRole('button', { name: 'Wróć do całej Polski' }).click();
    await expect(search).toHaveValue('');
    await expect(page).toHaveURL(/\/\?dane=demo$/);
    await expect(page.locator('h1')).toHaveText('Teraz w Polsce');

    await page.locator('path.area-1201').click();
    await expect(search).toHaveValue('powiat bocheński');
    await expect(page).toHaveURL(/powiat=1201/);
  });
});
