'use strict';

/** Counts without goals, named details on habits (recency / "days since"), and text details ("What?"). */
const { test, expect, check, start, go, saved, restore, acceptDialog, daysAgo } = require('./page.js');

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

test('Month view edits habit/metric details inline, Export Notes toggle detects item details, and Apple Health imports cleanly', async ({ page }) => {
  await start(page);
  const d0 = await daysAgo(page, 0);
  const d1 = await daysAgo(page, 1);
  await restore(page, {
    configItems: [
      { item_id: 'hab_friends', name: 'Call friends', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive', detail_mode: 'both', detail_prompt: 'Who and what?' },
      { item_id: 'hab_f1', name: 'Alex', block: 'habits', input_type: 'boolean', active: true, order: 2, polarity: 'positive', parent_id: 'hab_friends' },
      { item_id: 'met_water', name: 'Water', block: 'metrics', input_type: 'number', active: true, order: 1, polarity: 'positive', detail_mode: 'note', detail_prompt: 'Brand?' }
    ],
    dailyCore: [
      { date: d1, mood: 4, sleep_hours: 8 },
      { date: d0, mood: 4 }
    ],
    dailyLog: []
  });

  // 1. Month view: edit habit with both named options and text detail on yesterday.
  await go(page, 'month');
  await page.locator('#grid-block-filter').selectOption('all');
  await page.locator('.grid-cell-btn[data-id=hab_friends][data-date="' + d1 + '"]').click();
  await expect(page.locator('.modal-card')).toContainText('Call friends');
  await page.locator('.modal-card [data-action=cell-set-val][data-val="1"]').click();
  await page.locator('.modal-card [data-action=toggle-subtheme][data-id=hab_f1]').click();
  await page.locator('.modal-card [data-item-detail=hab_friends]').fill('Long catch-up');
  await check(page, 'month cell detail modal');
  await page.locator('.modal-card [data-action=close-modal]').first().click();
  await expect(page.locator('.grid-cell-btn[data-id=hab_friends][data-date="' + d1 + '"]')).toHaveClass(/has-detail/);

  // 2. Month view: edit number metric + text detail in #grid-number-form.
  await page.locator('.grid-cell-btn[data-id=met_water][data-date="' + d1 + '"]').click();
  await page.locator('#grid-number-input').fill('2.5');
  await page.locator('#grid-number-detail').fill('Sparkling');
  await page.locator('#grid-number-form [type=submit]').click();
  await expect(page.locator('.grid-cell-btn[data-id=met_water][data-date="' + d1 + '"]')).toHaveClass(/has-detail/);

  await page.reload();
  const afterEdit = await saved(page);
  expect(afterEdit.dailyLog.find((l) => l.date === d1 && l.item_id === 'hab_friends').detail).toBe('Long catch-up');
  expect(afterEdit.dailyLog.find((l) => l.date === d1 && l.item_id === 'hab_f1').value).toBe(1);
  expect(afterEdit.dailyLog.find((l) => l.date === d1 && l.item_id === 'met_water')).toMatchObject({ value: 2.5, detail: 'Sparkling' });

  // 3. Export dialog shows Notes checkbox even with zero dailyCore notes (only item text details).
  await go(page, 'settings');
  await page.locator('[data-action=export-all]').click();
  await expect(page.locator('#export-notes')).toBeVisible();
  await expect(page.locator('#export-notes')).toBeChecked();
  await page.locator('.modal-card [data-action=close-modal]').click();

  // 4. Apple Health XML import: imports sleep/steps/heart and keeps manually typed sleep (8h) on d1.
  await page.locator('[data-action=toggle-more][data-key=olderData]').click();
  const prevDay = await daysAgo(page, 2);
  const appleXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<HealthData locale="en_US">',
    `<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="${prevDay} 23:00:00 +0100" endDate="${d1} 05:30:00 +0100" value="HKCategoryValueSleepAnalysisAsleepCore"/>`,
    `<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="${d1} 23:00:00 +0100" endDate="${d0} 06:30:00 +0100" value="HKCategoryValueSleepAnalysisAsleepCore"/>`,
    `<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Apple Watch" device="name:Apple Watch" startDate="${d0} 10:00:00 +0100" endDate="${d0} 10:20:00 +0100" value="7200"/>`,
    `<Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" device="name:iPhone" startDate="${d0} 10:05:00 +0100" endDate="${d0} 10:20:00 +0100" value="5000"/>`,
    `<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Apple Watch" startDate="${d0} 08:00:00 +0100" endDate="${d0} 08:00:00 +0100" value="61"/>`,
    '</HealthData>'
  ].join('\n');
  await page.locator('#import-apple-input').setInputFiles({
    name: 'export.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(appleXml, 'utf8')
  });
  await acceptDialog(page);
  await expect.poll(async () => {
    const db = await saved(page);
    return db.dailyLog.find((l) => l.date === d0 && l.item_id === 'met_steps')?.value;
  }).toBe(7.2);
  const afterApple = await saved(page);
  expect(afterApple.dailyCore.find((c) => c.date === d1).sleep_hours).toBe(8);
  expect(afterApple.dailyCore.find((c) => c.date === d0).sleep_hours).toBe(7.5);
  expect(afterApple.dailyLog.find((l) => l.date === d0 && l.item_id === 'met_heart').value).toBe(61);
});
