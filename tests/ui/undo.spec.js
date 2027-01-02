'use strict';

const { test, expect, check, start, go, saved, restore, acceptDialog, daysAgo, openDetails } = require('./page.js');

const cell = (page, id, date) => page.locator('[data-action=cycle-habit][data-id="' + id + '"][data-date="' + date + '"]');

test('Accidental tap on a checked habit shows what changed and Undo restores value, detail and child tags', async ({ page }) => {
  await start(page);
  const yesterday = await daysAgo(page, 1);
  await restore(page, {
    configItems: [
      { item_id: 'hab_friends', name: 'See friends', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive', detail_mode: 'both' },
      { item_id: 'hab_alice', name: 'Alice', block: 'habits', input_type: 'boolean', active: true, order: 2, polarity: 'positive', parent_id: 'hab_friends' }
    ],
    dailyCore: [{ date: yesterday, mood: 4 }],
    dailyLog: [
      { date: yesterday, item_id: 'hab_friends', value: 1, detail: 'Pizza night' },
      { date: yesterday, item_id: 'hab_alice', value: 1 }
    ]
  });
  await go(page, 'today');

  // Accidental tap on yesterday's checked box turns ✓ into ✗ and clears child tags & detail text.
  await cell(page, 'hab_friends', yesterday).click();
  await expect(page.locator('#undo-btn')).toBeVisible();
  await expect(page.locator('.undo-toast')).toContainText('See friends · Yesterday: ✓ → ✗');
  await check(page, 'undo toast on change');

  const afterTap = await saved(page);
  expect(afterTap.dailyLog.find((l) => l.date === yesterday && l.item_id === 'hab_friends').value).toBe(-1);
  expect(afterTap.dailyLog.find((l) => l.date === yesterday && l.item_id === 'hab_friends').detail).toBeUndefined();
  expect(afterTap.dailyLog.find((l) => l.date === yesterday && l.item_id === 'hab_alice')).toBeUndefined();

  // Undo restores ✓, the text detail, and the child tag.
  await page.locator('.undo-toast [data-action=undo-change]').click();
  await expect(page.locator('.undo-toast')).toContainText('Restored: See friends · Yesterday → ✓');
  await expect(page.locator('.undo-toast [data-action=redo-change]')).toBeVisible();
  await expect(cell(page, 'hab_friends', yesterday)).toHaveClass(/yes/);

  const afterUndo = await saved(page);
  const friendRow = afterUndo.dailyLog.find((l) => l.date === yesterday && l.item_id === 'hab_friends');
  const aliceRow = afterUndo.dailyLog.find((l) => l.date === yesterday && l.item_id === 'hab_alice');
  expect(friendRow.value).toBe(1);
  expect(friendRow.detail).toBe('Pizza night');
  expect(aliceRow && aliceRow.value).toBe(1);
});

test('Multi-step Undo walks back repeated accidental taps and supports Redo', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  await restore(page, {
    configItems: [{ item_id: 'hab_ex', name: 'Exercise', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive' }],
    dailyCore: [],
    dailyLog: [{ date: today, item_id: 'hab_ex', value: 1 }]
  });
  await go(page, 'today');

  await cell(page, 'hab_ex', today).click(); // ✓ → ✗
  await expect(page.locator('.undo-toast')).toContainText('Exercise: ✓ → ✗');
  await cell(page, 'hab_ex', today).click(); // ✗ → empty
  await expect(page.locator('.undo-toast')).toContainText('Exercise: ✗ → empty');

  // Step back 1: empty → ✗
  await page.locator('.undo-toast [data-action=undo-change]').click();
  await expect(page.locator('.undo-toast')).toContainText('Restored: Exercise → ✗');
  expect((await saved(page)).dailyLog.find((l) => l.item_id === 'hab_ex').value).toBe(-1);

  // Step back 2: ✗ → ✓
  await page.locator('.undo-toast [data-action=undo-change]').click();
  await expect(page.locator('.undo-toast')).toContainText('Restored: Exercise → ✓');
  expect((await saved(page)).dailyLog.find((l) => l.item_id === 'hab_ex').value).toBe(1);

  // Redo steps forward again: ✓ → ✗
  await page.locator('.undo-toast [data-action=redo-change]').click();
  await expect(page.locator('.undo-toast')).toContainText('Reapplied: Exercise → ✗');
  expect((await saved(page)).dailyLog.find((l) => l.item_id === 'hab_ex').value).toBe(-1);
});

test('New ticks on today stay quiet (no toast), while header Undo and Ctrl+Z still undo them', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  await expect(page.locator('#undo-btn')).toBeHidden();

  // First tick on an empty box on today: no noisy toast, header Undo lights up.
  await cell(page, 'hab_exercise', today).click();
  await expect(page.locator('.undo-toast')).toHaveCount(0);
  await expect(page.locator('#undo-btn')).toBeVisible();

  // Header Undo restores empty state.
  await page.locator('#undo-btn').click();
  await expect(page.locator('.undo-toast')).toContainText('Restored: Exercise → empty');
  expect((await saved(page)).dailyLog).toEqual([]);
  await expect(page.locator('#undo-btn')).toBeHidden();

  // Ctrl+Z also undoes when focus is not inside a text field.
  await cell(page, 'hab_exercise', today).click();
  await expect(page.locator('#undo-btn')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.undo-toast')).toContainText('Restored: Exercise → empty');
  expect((await saved(page)).dailyLog).toEqual([]);
});

test('Accidental tap on a past day in Month view shows toast and Undo restores it', async ({ page }) => {
  await start(page);
  const yesterday = await daysAgo(page, 1);
  const today = await daysAgo(page, 0);
  await restore(page, {
    configItems: [
      { item_id: 'hab_read', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive' }
    ],
    dailyCore: [],
    dailyLog: [{ date: yesterday, item_id: 'hab_read', value: 1 }]
  });
  await go(page, 'month');
  if (yesterday.slice(0, 7) !== today.slice(0, 7)) {
    await page.locator('[data-action=grid-shift-month][data-delta="-1"]').click();
  }

  const gridCell = page.locator('[data-action=grid-toggle][data-id=hab_read][data-date="' + yesterday + '"]');
  await gridCell.click();
  await expect(page.locator('.undo-toast')).toContainText('Read · Yesterday: ✓ → ✗');
  await check(page, 'month undo toast');

  await page.locator('.undo-toast [data-action=undo-change]').click();
  await expect(page.locator('.undo-toast')).toContainText('Restored: Read · Yesterday → ✓');
  expect((await saved(page)).dailyLog.find((l) => l.date === yesterday && l.item_id === 'hab_read').value).toBe(1);
});

test('Accidental “None today” clearing symptoms, time and context is fully undone', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  await restore(page, {
    configItems: [
      { item_id: 'sym_head', name: 'Headache', block: 'symptoms', input_type: 'scale_0_3', active: true, order: 1, polarity: 'negative' }
    ],
    dailyCore: [{ date: today, mood: 3, symptom_time: 'morning', symptom_context: 'Long screen day' }],
    dailyLog: [{ date: today, item_id: 'sym_head', value: 3 }]
  });
  await go(page, 'today');
  await openDetails(page);

  await page.locator('[data-action=all-calm-today]').click();
  await expect(page.locator('.calm-banner')).toBeVisible();
  await expect(page.locator('.undo-toast')).toContainText('No symptoms');

  await page.locator('.undo-toast [data-action=undo-change]').click();
  const after = await saved(page);
  const core = after.dailyCore.find((c) => c.date === today);
  const sym = after.dailyLog.find((l) => l.date === today && l.item_id === 'sym_head');
  expect(core.no_symptoms_confirmed).toBe(false);
  expect(core.symptom_time).toBe('morning');
  expect(core.symptom_context).toBe('Long screen day');
  expect(sym && sym.value).toBe(3);
});

test('Mood change undo and deleting an item cleans its undo history', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  await page.locator('[data-mood="4"]').first().click();
  await page.locator('[data-mood="2"]').first().click();
  await expect(page.locator('.undo-toast')).toContainText('Mood: Good → Bad');
  await page.locator('.undo-toast [data-action=undo-change]').click();
  expect((await saved(page)).dailyCore.find((c) => c.date === today).mood).toBe(4);

  // Add a custom habit, tick it, then delete it: undo entries for that item are cleared.
  await page.locator('[data-action=open-add-item]').first().click();
  await page.locator('#m-name').fill('Temp habit');
  await page.locator('#item-modal-form [type=submit]').click();
  const tempId = (await saved(page)).configItems.find((v) => v.name === 'Temp habit').item_id;
  await cell(page, tempId, today).click();
  await page.locator('.habit-name', { hasText: 'Temp habit' }).click();
  await page.locator('.modal-card [data-action=delete-item]').click();
  await acceptDialog(page);

  // Remaining undo step is the earlier mood tap, not the deleted item.
  const aria = await page.locator('#undo-btn').getAttribute('aria-label');
  expect(aria).not.toContain('Temp habit');
});
