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
