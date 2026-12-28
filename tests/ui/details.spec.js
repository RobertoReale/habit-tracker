'use strict';

/** Small faults that were found once: each of these would come back in silence. */
const { test, expect, start, go, openDemo, saved, restore, daysAgo, lastDays, openDetails } = require('./page.js');

const habit = { item_id: 'h', name: 'Reading', block: 'habits', input_type: 'boolean', active: true, order: 1 };

test('Mood count and weekdays are in plain sight, and the rest stays open once opened', async ({ page }) => {
  await openDemo(page);
  await expect(page.locator('#mood-count')).toBeVisible();
  await expect(page.locator('#mood-weekday')).toContainText('Best day');
  await expect(page.getByRole('heading', { name: 'Mood stability' })).toHaveCount(0);
  await page.locator('[data-key=moodCharts]').click();
  await expect(page.getByRole('heading', { name: 'Mood stability' })).toBeVisible();
  await page.reload();
  await go(page, 'stats');
  await expect(page.getByRole('heading', { name: 'Mood stability' })).toBeVisible();
});

test('With a few days there are bars, but no best day and no verdict', async ({ page }) => {
  await start(page);
  await restore(page, { configItems: [habit], dailyCore: (await lastDays(page, 5)).map((date, i) => ({ date, mood: [3, 2, 2, 2, 5][i] })), dailyLog: [] });
  await go(page, 'stats');
  await expect(page.locator('#mood-weekday svg').first()).toBeVisible();
  await expect(page.locator('#mood-weekday')).toContainText('The best day appears when');
  await expect(page.locator('#mood-weekday')).not.toContainText('★');
  await page.locator('[data-key=moodCharts]').click();
  await expect(page.locator('#app-root')).toContainText('It takes at least 14 days with a mood');
  await expect(page.locator('#app-root')).not.toContainText('Very stable');
});

test('“No symptoms” tapped by mistake can be taken back', async ({ page }) => {
  await start(page);
  await restore(page, { configItems: [habit, { item_id: 's', name: 'Headache', block: 'symptoms', input_type: 'boolean', active: true, order: 1 }], dailyCore: [], dailyLog: [] });
  await go(page, 'today');
  await openDetails(page);
  const none = page.locator('[data-action=all-calm-today]');
  await none.click();
  await expect(page.locator('.calm-banner')).toBeVisible();
  await page.locator('[data-action=expand-symptoms]').click();
  await expect(none).toHaveAttribute('aria-pressed', 'true');
  await none.click();
  await expect(none).toHaveAttribute('aria-pressed', 'false');
  expect((await saved(page)).dailyCore.every((c) => !c.no_symptoms_confirmed)).toBe(true);
  await none.click();
  await expect(page.locator('.calm-banner')).toBeVisible();
});

test('The password window closes with Esc and keeps the focus inside', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  await go(page, 'settings');
  await page.locator('[data-action=lock-open]').click();
  await expect(page.locator('#lock-password')).toBeFocused();
  for (let i = 0; i < 9; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('.modal-card')))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal-card')).toHaveCount(0);
});

test('A date still being typed is not a day', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  const type = (value) => page.evaluate((v) => {
    const el = document.getElementById('today-date-picker');
    el.value = v;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  for (const half of ['0002-12-20', '0202-12-20']) await type(half);
  await expect(page.locator('.day-head.selected')).toHaveAttribute('data-date', today);
  const before = await daysAgo(page, 40);
  await type(before);
  await expect(page.locator('.day-head.selected')).toHaveAttribute('data-date', before);
});

test('The month does not go past today', async ({ page }) => {
  await start(page);
  await go(page, 'month');
  const next = page.locator('[data-action=grid-shift-month][data-delta="1"]');
  await expect(next).toBeDisabled();
  await page.locator('[data-action=grid-shift-month][data-delta="-1"]').click();
  await next.click();
  await expect(next).toBeDisabled();
});

test('One less than 2.2 is 1.2, within a limit of 1.2', async ({ page }) => {
  await start(page);
  await restore(page, {
    configItems: [habit, { item_id: 'n', name: 'Coffee', block: 'metrics', input_type: 'number', active: true, order: 1, daily_goal: 1.2, polarity: 'negative' }], dailyCore: [], dailyLog: []
  });
  await go(page, 'today');
  await openDetails(page);
  await page.locator('#metric-n').fill('2.2');
  await page.locator('#metric-n').press('Tab');
  await page.locator('[data-action=step-metric][data-delta="-1"]').click();
  await expect(page.locator('.goal-note')).toHaveClass(/met/);
  expect((await saved(page)).dailyLog[0].value).toBe(1.2);
});

test('Changing the kind of file while a picture is being drawn', async ({ page }) => {
  await openDemo(page);
  await page.locator('[data-action=export-open]').click();
  await page.evaluate(() => {
    for (const format of ['picture', 'csv']) document.querySelector('[data-format=' + format + ']').click();
  });
  await page.waitForTimeout(1500); // a picture drawn for nobody would fail in here, and the test with it
  await expect(page.locator('[data-format=csv]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-format=picture]').click();
  await expect(page.locator('#export-preview img')).toBeVisible({ timeout: 15000 });
});

test('At New Year, a page left open moves on to the new one', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T02:50:00+01:00') });
  await start(page);
  await restore(page, { configItems: [habit], dailyCore: (await lastDays(page, 5)).map((date) => ({ date, mood: 4 })), dailyLog: [] });
  await go(page, 'stats');
  const year = page.locator('.card', { has: page.locator('.year-grid') });
  await expect(year).toContainText('2026');
  await page.clock.runFor('20:00');
  await expect(year.locator('.toolbar-group strong')).toHaveText('2027');
  await go(page, 'month');
  await expect(page.locator('.grid-month')).toContainText('January 2027');
});

test('An item written by hand and hidden is still there after choosing from the suggestions', async ({ page }) => {
  await start(page);
  await restore(page, { configItems: [habit, { ...habit, item_id: 'mine', name: 'My own', active: false }], dailyCore: [], dailyLog: [] });
  await go(page, 'list');
  await page.locator('[data-action=open-picker]').click();
  await page.locator('[data-action=save-picker]').click();
  expect((await saved(page)).configItems.map((v) => v.item_id)).toContain('mine');
});

test('“Undo” still works after looking into the menu of an item', async ({ page }) => {
  await start(page);
  await page.locator('[data-action=fill-yes]').click();
  expect((await saved(page)).dailyLog.filter((row) => row.value !== 0).length).toBeGreaterThan(0);
  await page.locator('button.habit-name').first().click();
  await page.locator('.modal-card [data-action=close-modal]').click();
  await page.locator('[data-action=undo-fill]').click();
  await expect(page.locator('[data-action=undo-fill]')).toHaveCount(0);
  expect((await saved(page)).dailyLog.filter((row) => row.value !== 0)).toEqual([]);
});

test('Tapping a grouped point on a long-period chart opens a valid day', async ({ page }) => {
  await start(page);
  const dates = await lastDays(page, 120);
  await restore(page, {
    configItems: [habit],
    dailyCore: dates.map((date, i) => ({ date, mood: 1 + (i % 5) })),
    dailyLog: []
  });
  await go(page, 'stats');
  await page.locator('#stats-period-select').selectOption('all');
  await page.locator('.tip-area svg').first().click();
  const openBtn = page.locator('.chart-tip [data-action=open-day]');
  await expect(openBtn).toBeVisible();
  const pickedDate = await openBtn.getAttribute('data-date');
  expect(pickedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await openBtn.click();
  await expect(page.locator('.habit-card .date-heading')).toBeVisible();
  await expect(page.locator('.day-head.selected')).toHaveAttribute('data-date', pickedDate);
});

test('A number cell in Month can be edited and cleared inline without leaving Month', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  await restore(page, {
    configItems: [
      habit,
      { item_id: 'met_coffee', name: 'Coffees', block: 'metrics', input_type: 'number', active: true, order: 1 },
      { item_id: 'met_screen', name: 'Screen time', block: 'metrics', input_type: 'number', active: true, order: 2 }
    ],
    dailyCore: [],
    dailyLog: []
  });
  await go(page, 'month');
  await page.locator('#grid-block-filter').selectOption('all');
  const coffeeCell = page.locator('.grid-cell-btn[data-id=met_coffee][data-date="' + today + '"]');
  await coffeeCell.click();
  await expect(page.locator('#grid-number-form')).toBeVisible();
  await page.locator('[data-action=step-grid-number][data-delta="1"]').click();
  await page.locator('#grid-number-form [type=submit]').click();
  await expect(page.locator('#grid-block-filter')).toBeVisible();
  await expect(coffeeCell).toHaveText('1');
  await coffeeCell.click();
  await page.locator('[data-action=clear-grid-number]').click();
  await expect(coffeeCell).toHaveText('');

  const screenCell = page.locator('.grid-cell-btn[data-id=met_screen][data-date="' + today + '"]');
  await screenCell.click();
  await page.locator('[data-action=chip-grid-number][data-val="1"]').click();
  await page.locator('#grid-number-form [type=submit]').click();
  await expect(screenCell).toHaveText('1');
});
