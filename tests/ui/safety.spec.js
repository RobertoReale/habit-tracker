'use strict';

const { test, expect, DAYS, start, go, saved, restore, acceptDialog, lastDays, openDetails } = require('./page.js');

test('Without a network the page opens again, with its days', async ({ page, context }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('habit-tracker-page')).keys()).length)).toBe(1);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-mood="4"]').first()).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-mood="2"]').first().click();
  await context.setOffline(false);
  await page.reload();
  expect((await saved(page)).dailyCore.map((c) => c.mood)).toEqual([2]);
});

test('A new version is shown at the first opening, not at the second', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'here the tests cannot answer in the place of the server');
  await start(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.route('**/', async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replace('<title>Habit Tracker', '<title>Newer') });
  });
  await page.reload();
  await expect(page).toHaveTitle('Newer');
});

test('Days that cannot be read are not lost: a warning, the copy of before, the file to download', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  await page.reload(); // makes the copy
  await openDetails(page);
  await page.locator('#daily-note-input').fill('written later');
  await page.locator('#daily-note-input').press('Tab');
  const broken = await page.evaluate((key) => {
    const text = localStorage.getItem(key).slice(0, -3);
    localStorage.setItem(key, text);
    return text;
  }, DAYS);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('could not be read');
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 0.9 });
  await expect(page.locator('[data-mood="4"]').first()).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-mood="2"]').first().click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action=damaged-save]').click()]);
  expect(require('node:fs').readFileSync(await file.path(), 'utf8')).toBe(broken);
  await page.locator('[data-action=damaged-hide]').click();
  await page.reload();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await go(page, 'settings');
  await page.locator('[data-action=damaged-delete]').click();
  await acceptDialog(page);
  await expect(page.locator('[data-action=damaged-delete]')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('written later');
});

const COFFEE = { item_id: 'met_coffee', name: 'Coffees', block: 'metrics', input_type: 'number', active: true, order: 1, polarity: 'negative', daily_goal: 2 };

test('Zero can be written in a number, and is not the same as nothing', async ({ page }) => {
  await start(page);
  await restore(page, { configItems: [COFFEE], dailyCore: [], dailyLog: [] });
  await go(page, 'today');
  await openDetails(page);
  const field = page.locator('#metric-met_coffee');
  const step = (by) => page.locator('[data-action=step-metric][data-delta="' + by + '"]').click();
  const values = async () => (await saved(page)).dailyLog.map((l) => l.value);
  await field.fill('0');
  await field.press('Tab');
  await expect(page.locator('.goal-note')).toHaveClass(/met/);
  await page.reload();
  await openDetails(page);
  await expect(field).toHaveValue('0');
  await go(page, 'month');
  await page.locator('#grid-block-filter').selectOption('all');
  await expect(page.locator('.grid-mark-num.met')).toHaveText(['0']);
  await go(page, 'today');
  await openDetails(page);
  await field.fill('');
  await field.press('Tab');
  expect(await values()).toEqual([]);
  await expect(page.locator('.goal-note')).not.toHaveClass(/met/);
  await step(-1); // from nothing to zero
  await expect(field).toHaveValue('0');
  await step(1);
  await expect(field).toHaveValue('1');
  await step(-1);
  await step(-1); // and back to nothing
  await expect(field).toHaveValue('');
  expect(await values()).toEqual([]);
});

test('Impacts: what may be chance is told apart, and there are no percentages', async ({ page }) => {
  await start(page);
  const dates = await lastDays(page, 40);
  await restore(page, {
    configItems: ['true', 'chance'].map((name, i) => ({ item_id: name, name, block: 'habits', input_type: 'boolean', active: true, order: i, polarity: 'positive' })),
    dailyCore: dates.map((date, i) => ({ date, mood: (i % 2 ? 4 : 2) + (i % 4 === 0 ? 1 : 0) })),
    dailyLog: [].concat(...dates.map((date, i) => [{ date, item_id: 'true', value: i % 2 ? 1 : -1 }, { date, item_id: 'chance', value: i % 5 < 2 ? 1 : -1 }]))
  });
  await go(page, 'stats');
  await page.locator('[data-subtab=impacts]').click();
  const better = page.locator('.card', { has: page.getByRole('heading', { name: 'When things go better' }) });
  await expect(better.locator('.impact-name')).toHaveText(['true']);
  await expect(better.locator('.impact-delta')).toHaveText(['+1.5 pt']);
  await page.locator('[data-action=toggle-more][data-key=rest]').click();
  await expect(page.locator('.impact-row', { hasText: 'chance' }).locator('.pill-badge')).toHaveText('Could be chance');
  await expect(page.locator('.impact-row', { hasText: 'chance' }).locator('.impact-delta')).not.toHaveClass(/good|bad/);
  expect(await page.locator('.impact-delta').allInnerTexts()).not.toContainEqual(expect.stringContaining('%'));
});
