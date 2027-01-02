'use strict';

/** The named options of a habit or symptom: when they count, renaming them, their place in Month and in Stats. */
const { test, check, expect, start, go, saved, restore, acceptDialog, daysAgo, lastDays } = require('./page.js');

const item = (id, name, more) => Object.assign({
  item_id: id, name, block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive', parent_id: '', created_at: '2026-01-01T00:00:00.000Z'
}, more);
const EXERCISE = [item('ex', 'Exercise', { detail_mode: 'tags' }), item('run', 'Running', { parent_id: 'ex', order: 2 }), item('wei', 'Weights', { parent_id: 'ex', order: 3 })];

/** "ex=1 run=1" on that day. */
const day = (date, text) => text.split(' ').map((p) => ({ date, item_id: p.split('=')[0], value: Number(p.split('=')[1]) }));
const values = async (page) => (await saved(page)).dailyLog.map((l) => l.date + ' ' + l.item_id + '=' + l.value).sort();

/** Restores these days in place of the ones there. */
async function replaceWith(page, db) {
  await restore(page, db);
  await page.locator('[data-action=restore-replace]').click();
  await acceptDialog(page);
}

test('An option left behind is not shown, and does not come back when the habit is ticked again', async ({ page }) => {
  await start(page);
  const d1 = await daysAgo(page, 1);
  await restore(page, { configItems: EXERCISE, dailyCore: [], dailyLog: day(d1, 'run=1') });
  await go(page, 'month');
  await page.locator('.grid-cell-btn[data-id=ex][data-date="' + d1 + '"]').click();
  await page.locator('.modal-card [data-action=cell-set-val][data-val="1"]').click();
  await expect(page.locator('.modal-card [data-action=toggle-subtheme][data-id=run]')).toHaveAttribute('aria-pressed', 'false');
  expect(await values(page)).toEqual([d1 + ' ex=1']);
});

test('Giving an option the name of another one asks to put them together, with the days of both', async ({ page }) => {
  await start(page);
  const [d1, d2] = await Promise.all([1, 2].map((n) => daysAgo(page, n)));
  await restore(page, { configItems: EXERCISE.concat(item('run2', 'Jogging', { parent_id: 'ex', order: 4 })), dailyCore: [], dailyLog: day(d1, 'ex=1 run=1 run2=1').concat(day(d2, 'ex=1 run=1')) });
  const rename = async () => {
    await page.locator('#item-modal-form #m-name').fill('running');
    await page.locator('#item-modal-form [type=submit]').click();
  };
  await go(page, 'list');
  await page.locator('[data-action=open-edit-item][data-id=run2]').first().click();
  await rename();
  // Not wanted: nothing changes, and the name can be corrected.
  await page.locator('[data-action=dialog-cancel]').click();
  await expect(page.locator('#m-name')).toHaveValue('running');
  expect((await saved(page)).configItems.map((v) => v.name)).toEqual(['Exercise', 'Running', 'Weights', 'Jogging']);
  await rename();
  expect(await acceptDialog(page)).toContain('“Running” is already here');
  await expect.poll(async () => (await saved(page)).configItems.map((v) => v.name)).toEqual(['Exercise', 'Weights', 'running']);
  expect(await values(page)).toEqual([d1 + ' ex=1', d1 + ' run2=1', d2 + ' ex=1', d2 + ' run2=1'].sort());
});

test('Stats says what the share is of, and how the days of an option went against those of the others, only when it can', async ({ page }) => {
  await start(page);
  const dates = await lastDays(page, 24);
  const log = dates.flatMap((d, i) => day(d, 'ex=1 ' + (i % 2 ? 'run=1' : 'wei=1') + (i > 21 ? ' yoga=1' : '')));
  await restore(page, {
    configItems: EXERCISE.concat(item('yoga', 'Yoga', { parent_id: 'ex', order: 4 })), dailyLog: log,
    dailyCore: dates.map((date, i) => ({ date, mood: i % 2 ? 4 + (i % 4 > 1 ? 1 : 0) : 2 + (i % 4 > 1 ? 1 : 0) }))
  });
  await go(page, 'stats');
  const row = (name) => page.locator('#item-details-card .detail-stat-row', { hasText: name });
  await expect(row('Running')).toContainText('50% of the 24 days with one of these');
  await expect(row('Running')).toContainText('mood 4.5, 2.5 with the others (12 and 12 days)');
  await expect(row('Yoga')).toContainText('2 total');
  await expect(row('Yoga')).not.toContainText('mood');
  await expect(page.locator('.details-note')).toHaveCount(0);
  await check(page, 'an option with a clear difference');

  // The same days, with the mood of a coin.
  await replaceWith(page, { configItems: EXERCISE, dailyLog: log.filter((l) => l.item_id !== 'yoga'), dailyCore: dates.map((date, i) => ({ date, mood: [2, 2, 4, 4][i % 4] })) });
  await go(page, 'stats');
  await expect(row('Running')).toContainText('no clear difference in mood');
  await expect(page.locator('.details-note')).toContainText('not that it has no effect');
  await check(page, 'an option without a clear difference');
});

test('A habit that becomes an option of another keeps its days', async ({ page }) => {
  await start(page);
  const [d1, d2, d3] = await Promise.all([1, 2, 3].map((n) => daysAgo(page, n)));
  await restore(page, {
    configItems: [EXERCISE[0], item('swim', 'Swimming', { order: 5 })], dailyCore: [],
    dailyLog: day(d1, 'swim=1').concat(day(d2, 'swim=1 ex=1'), day(d3, 'swim=1 ex=-1'))
  });
  await go(page, 'list');
  await page.locator('[data-item=swim] [data-action=list-open]:visible').click({ timeout: 1000 }).catch(() => {});
  await page.locator('[data-item=swim] [data-action=open-edit-item]').first().click();
  await page.locator('#m-parent').selectOption('ex');
  await page.locator('#item-modal-form [type=submit]').click();
  expect(await acceptDialog(page)).toContain('“Exercise” will also be marked on 1 day');
  await expect(page.locator('.detail-chip')).toContainText('Swimming');
  expect(await values(page)).toEqual([d1 + ' ex=1', d1 + ' swim=1', d2 + ' ex=1', d2 + ' swim=1', d3 + ' ex=-1', d3 + ' swim=1'].sort());
});

test('Month keeps the options behind a choice, off until it is wanted, and only when there are some', async ({ page }) => {
  await start(page);
  const d0 = await daysAgo(page, 0);
  const head = [item('head', 'Headache', { block: 'symptoms', polarity: 'negative' }), item('left', 'Left side', { block: 'symptoms', polarity: 'negative', parent_id: 'head', order: 2 })];
  await restore(page, { configItems: [EXERCISE[0]], dailyCore: [{ date: d0, mood: 3 }], dailyLog: day(d0, 'ex=-1') });
  await go(page, 'month');
  await expect(page.locator('#grid-show-details')).toHaveCount(0);

  await replaceWith(page, { configItems: EXERCISE.concat(head), dailyCore: [{ date: d0, mood: 3 }], dailyLog: day(d0, 'ex=-1') });
  await go(page, 'month');
  const box = page.locator('#grid-show-details');
  const cell = (id) => page.locator('.grid-cell-btn[data-id=' + id + '][data-date="' + d0 + '"]');
  await expect(box).not.toBeChecked();
  await expect(cell('ex')).toHaveCount(1);
  await expect(cell('run')).toHaveCount(0);

  // A symptom opens its options from its own cell, as a habit does.
  await page.locator('#grid-block-filter').selectOption('symptoms');
  await cell('head').click();
  await page.locator('.modal-card [data-action=cell-set-val][data-val="1"]').click();
  await page.locator('.modal-card [data-action=toggle-subtheme][data-id=left]').click();
  await page.locator('.modal-card [data-action=close-modal]').first().click();
  expect(await values(page)).toEqual([d0 + ' ex=-1', d0 + ' head=1', d0 + ' left=1']);

  await page.locator('#grid-block-filter').selectOption('all');
  await box.check();
  await expect(cell('left')).toHaveText('✓');
  await expect(cell('run'), 'nobody asked about it on a day without its habit').toHaveText('');
  await check(page, 'month with the details');
  await go(page, 'today');
  await go(page, 'month');
  await expect(box).toBeChecked();
  await cell('run').click();
  expect(await values(page)).toContain(d0 + ' ex=1');
  await expect(cell('wei')).toHaveText('·');
});
