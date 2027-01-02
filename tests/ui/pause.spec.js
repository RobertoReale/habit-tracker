'use strict';

/** The end of the day, the pauses, the days of rest and the week that has just begun. */
const { test, expect, check, start, go, restore, saved } = require('./page.js');

const cell = (page, id, date) => page.locator('.day-cell[data-id=' + id + '][data-date="' + date + '"]');
const item = (id, more) => Object.assign({ item_id: id, name: 'Habit ' + id, block: 'habits', input_type: 'boolean', active: true, order: 1, weekly_goal: '' }, more);

/** Opens the page at that moment, in Rome. */
async function startAt(page, time) {
  await page.clock.install({ time: new Date(time + '+01:00') });
  await start(page);
}

async function openPause(page, id) {
  await page.locator('.habit-name[data-id=' + id + ']').click();
  await page.locator('[data-action=pause-item]').click();
}

test('After midnight it is still the day before, until three', async ({ page }) => {
  await startAt(page, '2026-12-29T00:20:00');
  await expect(page.locator('.date-heading')).toContainText('28');
  await expect(page.locator('.tap-tip')).toContainText('past midnight');
  await page.locator('[data-mood="4"]').first().click();
  expect((await saved(page)).dailyCore.map((d) => d.date)).toEqual(['2026-12-28']);
  await page.clock.fastForward('02:41:00');
  await expect(page.locator('.date-heading')).toContainText('29');
  await expect(page.locator('.mood-btn.selected')).toHaveCount(0);
});

test('The end of the day can be changed, and stays so', async ({ page }) => {
  await startAt(page, '2026-12-29T00:20:00');
  await go(page, 'settings');
  await page.locator('#pref-day-end').selectOption('0');
  await go(page, 'today');
  await expect(page.locator('.date-heading')).toContainText('29');
  await page.reload();
  await expect(page.locator('.date-heading')).toContainText('29');
  await go(page, 'settings');
  await expect(page.locator('#pref-day-end')).toHaveValue('0');
  await check(page, 'settings');
});

test('A pause from a day of last week to today, for all the habits, and then back', async ({ page }) => {
  test.slow();
  await startAt(page, '2026-12-17T20:00:00');
  const dates = Array.from({ length: 14 }, (x, i) => '2026-12-' + String(i + 4).padStart(2, '0'));
  await restore(page, {
    configItems: [item('a'), item('b', { order: 2 })],
    dailyCore: dates.map((date) => ({ date, mood: 4 })),
    dailyLog: dates.filter((d) => d < '2026-12-15').map((date) => ({ date, item_id: 'a', value: 1 })).concat({ date: '2026-12-16', item_id: 'a', value: -1 })
  });
  await go(page, 'today');
  await openPause(page, 'a');
  await check(page, 'the pause');
  await page.locator('#pause-from').fill('');
  await page.locator('#pause-form [type=submit]').click();
  await expect(page.locator('#pause-from')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#pause-from').fill('2026-12-15');
  await page.locator('#pause-to').fill('2026-12-10');
  await page.locator('#pause-form [type=submit]').click();
  await expect(page.locator('#pause-to')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#pause-to').fill('');
  await page.locator('#pause-all').check();
  await page.locator('#pause-form [type=submit]').click();
  await expect(page.locator('#pause-form')).toHaveCount(0);

  await expect(page.locator('.habit-name[data-id=a]')).toContainText('on pause');
  await expect(cell(page, 'a', '2026-12-17')).toHaveClass(/ off/);
  await expect(cell(page, 'a', '2026-12-16')).toHaveClass(/ rest/);
  await expect(page.locator('.habit-card')).toContainText('2 habits on pause');
  await expect(page.locator('[data-action=fill-yes], [data-action=fill-no], .day-progress')).toHaveCount(0);
  expect((await saved(page)).configItems.map((v) => v.paused)).toEqual(['2026-12-15/', '2026-12-15/']);
  await check(page, 'today, on pause');
  await go(page, 'month');
  await check(page, 'month, on pause');
  await go(page, 'stats');
  await expect(page.locator('.activity-line', { hasText: 'Habit a' })).toContainText('11 days in a row');

  await go(page, 'today');
  await page.locator('[data-action=resume-all]').click();
  expect((await saved(page)).configItems.map((v) => v.paused)).toEqual(['2026-12-15/2026-12-16', '2026-12-15/2026-12-16']);
  await cell(page, 'a', '2026-12-17').click();
  await expect(page.locator('.habit-name[data-id=a]')).toContainText('12 days in a row');

  await openPause(page, 'a');
  await page.locator('[data-action=remove-pause]').click();
  await expect(page.locator('[data-action=remove-pause]')).toHaveCount(0);
  await page.locator('.modal-card [data-action=close-modal]').first().click();
  await expect(page.locator('.habit-name[data-id=a]')).not.toContainText('in a row');
});

test('The days an item was hidden are a pause when it comes back', async ({ page }) => {
  await startAt(page, '2026-12-20T20:00:00');
  await restore(page, {
    configItems: [item('a', { active: false, archived_at: '2026-12-10T10:00:00.000Z' }), item('b', { order: 2 })],
    dailyCore: [], dailyLog: [{ date: '2026-12-10', item_id: 'a', value: 1 }]
  });
  await go(page, 'list');
  await page.locator('[data-action=toggle-hidden-section]').click();
  await page.locator('[data-action=toggle-archive][data-id=a]').click();
  expect((await saved(page)).configItems.find((v) => v.item_id === 'a').paused).toBe('2026-12-11/2026-12-19');
});

test('With a goal for the week a day off is grey and is not asked for', async ({ page }) => {
  await startAt(page, '2026-12-17T20:00:00');
  await restore(page, {
    configItems: [item('a', { weekly_goal: 3 }), item('b', { order: 2 })],
    dailyCore: [], dailyLog: [{ date: '2026-12-17', item_id: 'a', value: -1 }, { date: '2026-12-17', item_id: 'b', value: 1 }, { date: '2026-12-16', item_id: 'b', value: -1 }]
  });
  await go(page, 'today');
  await expect(cell(page, 'a', '2026-12-17')).toHaveClass(/ rest/);
  await expect(cell(page, 'b', '2026-12-16')).toHaveClass(/ no/);
  await expect(page.locator('.day-progress')).toContainText('1 of 1');
});

test('On a Monday the week shown is the one that is over', async ({ page }) => {
  await startAt(page, '2026-12-21T20:00:00');
  await restore(page, {
    configItems: [item('a')],
    dailyCore: ['14', '15', '16', '17', '21'].map((d) => ({ date: '2026-12-' + d, mood: 4 })), dailyLog: []
  });
  await go(page, 'stats');
  const card = page.locator('.card', { has: page.locator('[data-action=report-shift-week]') }).last();
  await expect(card).toContainText('Last week');
  await expect(card).toContainText('14 Dec – 20 Dec');
  await card.locator('[data-action=report-shift-week]').last().click();
  await expect(card).toContainText('This week');
  await expect(card).toContainText('Log at least 2 days this week');
  await card.locator('[data-action=report-shift-week]').first().click();
  await expect(card).toContainText('14 Dec – 20 Dec');
});

test('A habit can be paused and resumed directly from Items', async ({ page }) => {
  await startAt(page, '2026-12-17T20:00:00');
  await restore(page, { configItems: [item('a'), item('b', { order: 2 })], dailyCore: [], dailyLog: [] });
  await go(page, 'list');
  const row = page.locator('.list-item-row[data-item=a]');
  const openBtn = row.locator('.list-open');
  if (await openBtn.isVisible() && await openBtn.getAttribute('aria-expanded') !== 'true') await openBtn.click();
  await row.locator('[data-action=pause-item]').click();
  await page.locator('#pause-form [type=submit]').click();
  await expect(row).toContainText('on pause');
  if (await openBtn.isVisible() && await openBtn.getAttribute('aria-expanded') !== 'true') await openBtn.click();
  await expect(row.locator('[data-action=resume-item]')).toBeVisible();
  await check(page, 'items on pause');
  await row.locator('[data-action=resume-item]').click();
  await expect(row).not.toContainText('on pause');
});
