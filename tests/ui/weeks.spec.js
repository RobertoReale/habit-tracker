'use strict';

/** Goals of some days a week: what Today and Stats say about them. */
const { test, expect, check, start, go, restore } = require('./page.js');

const item = (id, goal, more) => Object.assign({ item_id: id, name: 'Habit ' + id, block: 'habits', input_type: 'boolean', active: true, order: 1, weekly_goal: goal }, more);
const done = (id, dates) => dates.map((date) => ({ date, item_id: id, value: 1 }));

/** The page at that moment, in Rome, with these items and days. */
async function open(page, time, configItems, dailyLog) {
  await page.clock.install({ time: new Date(time + '+01:00') });
  await start(page);
  await restore(page, { configItems, dailyCore: [], dailyLog });
}

test('Stats counts the weeks in which the goal was kept, and leaves out what is zero', async ({ page }) => {
  const first = ['2026-11-23', '2026-11-25', '2026-11-30', '2026-12-02', '2026-12-07', '2026-12-08'];
  const line = (id) => page.locator('.activity-line', { hasText: 'Habit ' + id }).locator('small').first();
  await open(page, '2026-12-23T20:00:00', [item('a', 2), item('b', 2, { order: 2 }), item('c', 2, { order: 3 }), item('d', 7, { order: 4 }), item('e', '', { order: 5 })], [].concat(
    done('a', first.concat('2026-12-15', '2026-12-16', '2026-12-21')), done('b', first), done('c', ['2026-12-21']),
    done('d', ['2026-12-21', '2026-12-22', '2026-12-23']), done('e', ['2026-12-22', '2026-12-23'])
  ));
  await go(page, 'stats');
  await expect(line('a')).toHaveText('goal 2× a week · 4 weeks in a row · best 4');
  await expect(line('b')).toHaveText('goal 2× a week · best 3 weeks');
  await expect(line('c')).toHaveText('goal 2× a week');
  await expect(line('d')).toHaveText('3 days in a row · best 3');
  await expect(line('e')).toHaveText('2 days in a row · best 2');
  await check(page, 'stats, weeks in a row');
});

const hint = (page, id) => page.locator('.habit-name[data-id=' + id + '] small');
const cell = (page, id, date) => page.locator('.day-cell[data-id=' + id + '][data-date="' + date + '"]');

test('Today says the days left when all of them are needed, and only today', async ({ page }) => {
  await open(page, '2026-12-19T20:00:00', [item('a', 3), item('b', 1, { order: 2 }), item('c', 2, { order: 3, paused: '2026-12-19/' })], done('a', ['2026-12-14']).concat(done('c', ['2026-12-14'])));
  await go(page, 'today');
  await expect(hint(page, 'a')).toHaveText('1/3 this week · 2 days left');
  await expect(hint(page, 'b')).toHaveText('0/1 this week');
  await expect(hint(page, 'c')).toHaveText('on pause');
  await check(page, 'today, days left');
  await cell(page, 'a', '2026-12-19').click();
  await expect(hint(page, 'a')).toHaveText('2/3 this week · 1 day left');
  await cell(page, 'a', '2026-12-19').click();
  await expect(hint(page, 'a')).toHaveText('1/3 this week');
  await cell(page, 'a', '2026-12-19').click();
  await page.locator('.day-head[data-date="2026-12-18"]').click();
  await expect(hint(page, 'a')).toHaveText('1/3 this week');
});

test('At two in the night of Monday the days left are those of the week before', async ({ page }) => {
  await open(page, '2026-12-21T02:00:00', [item('a', 3)], done('a', ['2026-12-14', '2026-12-15']));
  await go(page, 'today');
  await expect(hint(page, 'a')).toHaveText('2/3 this week · 1 day left');
  await page.clock.fastForward('01:01:00');
  await expect(hint(page, 'a')).toHaveText('0/3 this week');
});

test('The window of a habit asks for days a week, not times', async ({ page }) => {
  await open(page, '2026-12-19T20:00:00', [item('a', 3), item('b', 2, { order: 2, polarity: 'negative' })], []);
  await go(page, 'today');
  await page.locator('.habit-name[data-id=a]').click();
  await expect(page.locator('.modal-card')).toContainText('Name, days a week, details, how you log it.');
  await page.locator('[data-action=open-edit-item]').click();
  await expect(page.locator('label[for=m-goal]')).toHaveText('Days a week (optional)');
  expect(await page.locator('#m-goal option').allTextContents()).toEqual(['No goal', '1 day', '2 days', '3 days', '4 days', '5 days', '6 days', 'Every day']);
  await expect(page.locator('#m-goal')).toHaveValue('3');
  await page.locator('.modal-card [data-action=close-modal]').first().click();
  await page.locator('.habit-name[data-id=b]').click();
  await page.locator('[data-action=open-edit-item]').click();
  await expect(page.locator('label[for=m-goal]')).toHaveText('At most, days a week');
  await expect(page.locator('#m-goal')).toHaveValue('2');
});

test('A number can be how many times a day', async ({ page }) => {
  await start(page);
  await page.locator('[data-action=open-add-item]').first().click();
  await page.locator('label', { has: page.locator('input[name=m-block][value=metrics]') }).click();
  await expect(page.locator('#m-block-hint')).toHaveText('Hours, an amount, or how many times a day');
});

test('The days left fit in a narrow screen, in Italian too', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, '2026-12-19T20:00:00', [item('a', 3, { name: 'Exercise' })], done('a', ['2026-12-14']));
  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('it');
  await go(page, 'today');
  await expect(hint(page, 'a')).toHaveText('1/3 questa settimana · mancano 2 giorni');
  const fits = await page.locator('.habit-name[data-id=a]').evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight);
  expect(fits).toBe(true);
  await check(page, 'today at 320');
});
