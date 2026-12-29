'use strict';

/** Counts without goals, named details on habits (recency / "days since"), and text details ("What?"). */
const { test, expect, check, start, go, saved, restore, daysAgo } = require('./page.js');

const cell = (page, id, date) => page.locator('[data-action=cycle-habit][data-id="' + id + '"][data-date="' + date + '"]');

test('Counts without goals are visible in Today menu, Stats habits and Weekly all-items', async ({ page }) => {
  await start(page);
  const d0 = await daysAgo(page, 0);
  const d1 = await daysAgo(page, 1);
  const d10 = await daysAgo(page, 10);
  await restore(page, {
    configItems: [
      { item_id: 'hab_read', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1, weekly_goal: '', polarity: 'positive' },
      { item_id: 'hab_cook', name: 'Cook', block: 'habits', input_type: 'boolean', active: true, order: 2, weekly_goal: '', polarity: 'positive' },
      { item_id: 'met_flag', name: 'No screens', block: 'metrics', input_type: 'boolean', active: true, order: 1, polarity: 'positive' }
    ],
    dailyCore: [d10, d1, d0].map((date) => ({ date, mood: 4 })),
    dailyLog: [
      { date: d10, item_id: 'hab_read', value: 1 },
      { date: d1, item_id: 'hab_read', value: 1 },
      { date: d0, item_id: 'hab_read', value: 1 },
      { date: d0, item_id: 'met_flag', value: 1 }
    ]
  });

  await go(page, 'today');
  await page.locator('.habit-name[data-id=hab_read]').click();
  const quick = page.locator('.item-quick-stats');
  await expect(quick).toContainText('This week');
  await expect(quick).toContainText('3 days');
  await expect(quick).toContainText('Today');
  await check(page, 'item menu quick stats');
  await page.locator('.modal-card [data-action=close-modal]').click();

  await go(page, 'stats');
  const readLine = page.locator('.activity-line', { hasText: 'Read' });
  await expect(readLine).toContainText('this week');
  await expect(readLine).toContainText('3 total');
  const allWeekBtn = page.locator('[data-action=toggle-more][data-key=weekAll]');
  if (await allWeekBtn.count()) {
    await allWeekBtn.click();
    await expect(page.locator('.week-all-list')).toContainText('Cook');
    await expect(page.locator('.week-all-list')).toContainText('No screens');
  }
  await check(page, 'stats counts without goals');

  await page.locator('[data-subtab=numbers]').click();
  await expect(page.locator('#app-root')).toContainText('No screens');
  await expect(page.locator('#app-root')).toContainText('1 total');
});

test('Habit named details: quick-add in Today, recency sorting in Stats, and parent-child consistency', async ({ page }) => {
  await start(page);
  const d0 = await daysAgo(page, 0);
  const d2 = await daysAgo(page, 2);
  const d12 = await daysAgo(page, 12);
  await restore(page, {
    configItems: [
      { item_id: 'hab_friends', name: 'Call friends', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive', detail_mode: 'tags', detail_prompt: 'Which ones?' },
      { item_id: 'hab_f1', name: 'Alex', block: 'habits', input_type: 'boolean', active: true, order: 2, polarity: 'positive', parent_id: 'hab_friends' },
      { item_id: 'hab_f2', name: 'Sam', block: 'habits', input_type: 'boolean', active: true, order: 3, polarity: 'positive', parent_id: 'hab_friends' }
    ],
    dailyCore: [d12, d2, d0].map((date) => ({ date, mood: 4 })),
    dailyLog: [
      { date: d12, item_id: 'hab_friends', value: 1 },
      { date: d12, item_id: 'hab_f1', value: 1 },
      { date: d2, item_id: 'hab_friends', value: 1 },
      { date: d2, item_id: 'hab_f2', value: 1 }
    ]
  });

  await go(page, 'today');
  // Child names are not shown as top-level rows in the habit grid.
  await expect(page.locator('.habit-grid button.habit-name')).toHaveCount(1);
  await cell(page, 'hab_friends', d0).click();
  await expect(page.locator('.habit-detail-bar')).toContainText('Which ones?');
  await page.locator('[data-action=toggle-subtheme][data-id=hab_f2]').click();
  await page.locator('[data-action=quick-detail-open][data-id=hab_friends]').click();
  await page.locator('#quick-detail-input-hab_friends').fill('Jordan');
  await page.locator('[data-quick-detail-form=hab_friends] [type=submit]').click();
  await expect(page.locator('.habit-detail-bar')).toContainText('Jordan');
  await expect(page.locator('#quick-detail-input-hab_friends')).toBeVisible();
  await page.locator('[data-quick-detail-form=hab_friends] [data-action=quick-detail-open]').click();
  await check(page, 'today habit named details');

  await page.reload();
  await expect(page.locator('[data-action=toggle-subtheme][data-id=hab_f2]')).toHaveAttribute('aria-pressed', 'true');
  const jordan = (await saved(page)).configItems.find((v) => v.name === 'Jordan');
  expect(jordan.parent_id).toBe('hab_friends');
  expect((await saved(page)).dailyLog.some((l) => l.date === d0 && l.item_id === jordan.item_id && l.value === 1)).toBe(true);

  // Shortcut from Item Menu jumps straight to the Details card in Stats.
  await page.locator('.habit-name[data-id=hab_friends]').click();
  await page.locator('.modal-card [data-action=open-item-details]').click();
  const card = page.locator('#item-details-card');
  await expect(card).toContainText('Details: Call friends');
  // Default sort: longest since last time -> Alex (12 days ago) comes before Sam (Today).
  const names = await card.locator('.detail-stat-main strong').allTextContents();
  expect(names[0]).toBe('Alex');
  await expect(card.locator('.detail-stat-row').first()).toContainText('12 days ago');
  await card.locator('[data-action=details-sort][data-sort=frequency]').click();
  expect(await card.locator('.detail-stat-main strong').first().textContent()).toBe('Sam');
  await check(page, 'stats item details recency and frequency');

  // Unticking parent on today clears its child logs on today.
  await go(page, 'today');
  await cell(page, 'hab_friends', d0).click(); // ✓ -> ✗
  await expect(page.locator('.habit-detail-bar')).toHaveCount(0);
  const afterLogs = (await saved(page)).dailyLog.filter((l) => l.date === d0 && l.value > 0);
  expect(afterLogs).toEqual([]);
});

test('Habit text details ("What?"): live save, Stats Details log, and Notes search', async ({ page }) => {
  await start(page);
  const d0 = await daysAgo(page, 0);
  const d1 = await daysAgo(page, 1);
  const d2 = await daysAgo(page, 2);
  await restore(page, {
    configItems: [
      { item_id: 'hab_happy', name: 'Happy about something', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive' }
    ],
    dailyCore: [d2, d1, d0].map((date) => ({ date, mood: 5 })),
    dailyLog: [
      { date: d2, item_id: 'hab_happy', value: 1 },
      { date: d1, item_id: 'hab_happy', value: 1 }
    ]
  });

  // Turn on text details via Edit dialog.
  await go(page, 'today');
  await page.locator('.habit-name[data-id=hab_happy]').click();
  await page.locator('.modal-card [data-action=open-edit-item]').click();
  await page.locator('#m-detail-mode').selectOption('note');
  await page.locator('#m-detail-prompt').fill('What?');
  await check(page, 'edit dialog with detail mode');
  await page.locator('#item-modal-form [type=submit]').click();

  await cell(page, 'hab_happy', d0).click();
  const detailInput = page.locator('[data-item-detail=hab_happy]');
  await expect(detailInput).toBeVisible();
  await detailInput.fill('Finished the big project');
  await page.reload();
  await expect(page.locator('[data-item-detail=hab_happy]')).toHaveValue('Finished the big project');

  await go(page, 'stats');
  await expect(page.locator('#item-details-card')).toContainText('Finished the big project');
  await page.locator('[data-subtab=notes]').click();
  await expect(page.locator('#note-list')).toContainText('Happy about something');
  await expect(page.locator('#note-list')).toContainText('Finished the big project');
  await page.locator('#note-search').fill('project');
  await expect(page.locator('#note-list .note-line')).toHaveCount(1);
  await check(page, 'stats notes with item text details');
});
