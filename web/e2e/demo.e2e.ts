import { expect, test, type Page } from '@playwright/test';

const T = (hhmm: string) => `2026-01-01T${hhmm}:00Z`;
const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) <= 760;

/** The fictional demo (`?dane=demo`); `query` is the rest of the query string. */
async function open(page: Page, query = '') {
  const rest = query.replace(/^\?/, '');
  await page.goto(`/?dane=demo${rest ? `&${rest}` : ''}`);
  await expect(page.locator('path.area-1216')).toHaveCount(1);
}

const handle = (page: Page) => page.locator('#sheet-toggle');

async function openSheet(page: Page) {
  if (!isMobile(page)) return;
  if ((await handle(page).getAttribute('aria-expanded')) !== 'true') await handle(page).click();
  await expect(handle(page)).toHaveAttribute('aria-expanded', 'true');
}

async function closeSheet(page: Page) {
  if (!isMobile(page)) return;
  if ((await handle(page).getAttribute('aria-expanded')) === 'true') await handle(page).click();
  await expect(handle(page)).toHaveAttribute('aria-expanded', 'false');
}

test.describe('acceptance from PLAN.md', () => {
  test('powiat tarnowski: two independent alerts through the demo clock', async ({ page }) => {
    await open(page, `?powiat=1216&czas=${T('10:00')}`);
    const cards = page.locator('#cards .card');
    await expect(cards).toHaveCount(2);
    await expect(page.locator('#panel-head')).toContainText('2 obowiązujące alerty');
    // A shared link fills the search field with the county it opens.
    await expect(page.getByRole('combobox', { name: /Szukaj/ })).toHaveValue('powiat tarnowski');

    await page.getByRole('button', { name: 'Pokaż stan o 12:00 czasu polskiego' }).click();
    await expect(cards).toHaveCount(2);
    await expect(page.locator('#panel-head')).toContainText('1 obowiązujący alert · 1 odwołany');
    await expect(cards.filter({ hasText: 'Odwołane przez wydawcę' })).toHaveCount(1);
    await expect(cards.filter({ hasText: 'Demo · komunikat RCB' })).toContainText('Obowiązuje');

    await page.getByRole('button', { name: 'Pokaż stan o 12:30 czasu polskiego' }).click();
    await expect(page.locator('#banner')).toContainText('HTTP 500');
    await expect(page.locator('#banner')).toContainText('brak danych nie oznacza braku zagrożeń');
  });

  test('area B sees only the update and the cancellation', async ({ page }) => {
    await open(page, `?powiat=1206&czas=${T('11:00')}`);
    const items = page.locator('#cards .card .history li');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Dodano powiat krakowski');
    await expect(items.nth(1)).toContainText('Odwołano');
  });

  test('page has no horizontal overflow', async ({ page }) => {
    await open(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('review 1, bug 1: filter must not hide an alert silently', () => {
  test('Meteo filter in powiat bocheński says one RCB alert is hidden', async ({ page }) => {
    await open(page, '?powiat=1201');
    await closeSheet(page);
    await page.getByRole('button', { name: /^Pogoda/ }).click();

    const empty = page.locator('#cards .empty--filter');
    await expect(empty).toContainText('Brak wyników dla filtra Pogoda');
    await expect(empty).toContainText('Ukryto 1 alert RCB');
    await expect(page.locator('#cards')).not.toContainText('nie zgłaszają ostrzeżeń');
    await expect(page.locator('#panel-head')).toContainText('Brak wyników dla filtra Pogoda · ukryto 1 alert RCB');

    await openSheet(page);
    await page.getByRole('button', { name: 'Pokaż wszystkie rodzaje' }).click();
    await expect(page.locator('#cards .card')).toHaveCount(1);
    await expect(page.locator('#cards .card')).toContainText('Demo · komunikat RCB');
  });

  test('visible cards come with a note when the filter hides others', async ({ page }) => {
    await open(page, '?powiat=1216');
    await closeSheet(page);
    await page.getByRole('button', { name: /^Pogoda/ }).click();
    await expect(page.locator('#cards .card')).toHaveCount(1);
    await expect(page.locator('#cards .filter-note')).toContainText('ukrywa 1 alert RCB');
  });

  test('map tooltip tells about the hidden alert', async ({ page }) => {
    test.skip(isMobile(page), 'hover tooltips are a desktop feature');
    await open(page);
    await page.getByRole('button', { name: /^Pogoda/ }).click();
    await page.locator('path.area-1201').hover();
    await expect(page.locator('.area-tip')).toContainText('Brak wyników dla filtra · ukryto 1 alert RCB');
  });
});

test.describe('review 1, bug 4: search field follows the selection', () => {
  test('clearing the selection empties the field; a map click fills it', async ({ page }) => {
    await open(page);
    const search = page.getByRole('combobox', { name: /Szukaj/ });
    await search.fill('tarnow');
    await page.getByRole('option', { name: /^powiat tarnowski/ }).click();
    await expect(page).toHaveURL(/powiat=1216/);
    await expect(search).toHaveValue('powiat tarnowski');

    await page.getByRole('button', { name: 'Wróć do całej Polski' }).click();
    await expect(search).toHaveValue('');
    await expect(page).toHaveURL(/\/\?dane=demo$/);
    await expect(page.locator('#panel-head h1')).toHaveText('Teraz w Polsce');

    await closeSheet(page);
    await page.locator('path.area-1201').click();
    await expect(search).toHaveValue('powiat bocheński');
    await expect(page).toHaveURL(/powiat=1201/);
  });
});

test.describe('review 1, bug 3: mobile sheet', () => {
  test.beforeEach(({ page }) => {
    test.skip(!isMobile(page), 'the sheet exists only on phones');
  });

  async function drag(page: Page, dy: number) {
    const box = (await handle(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + (dy * i) / 8);
    await page.mouse.up();
  }

  test('a drag opens and closes it once, without the trailing click undoing it', async ({ page }) => {
    await open(page);
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'false');

    await drag(page, -160);
    await page.waitForTimeout(500); // past the click that follows pointerup
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#panel')).toHaveClass(/is-open/);

    await drag(page, 160);
    await page.waitForTimeout(500);
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('a drag under the threshold acts like a tap', async ({ page }) => {
    await open(page);
    await drag(page, -10);
    await page.waitForTimeout(500);
    // Under the 40 px threshold the browser's click toggles it, as a tap would.
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'true');
  });

  test('click, tap and keyboard each toggle once', async ({ page }) => {
    await open(page);
    await handle(page).click();
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'true');
    await handle(page).click();
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'false');

    await handle(page).tap();
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'true');
    await handle(page).tap();
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'false');

    await handle(page).focus();
    await page.keyboard.press('Enter');
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Space');
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'false');
  });
});
