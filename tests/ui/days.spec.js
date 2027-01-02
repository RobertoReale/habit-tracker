'use strict';

const { test, expect, start, go, saved, restore, acceptDialog, daysAgo, openDetails } = require('./page.js');

const cell = (page, id, date) => page.locator('[data-action=cycle-habit][data-id="' + id + '"][data-date="' + date + '"]');

test('The first time: welcome, choice of the items, then Today', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome!' })).toBeVisible();
  await page.locator('[data-action=set-language][data-key=it]').click();
  await expect(page.getByRole('heading', { name: 'Ciao!' })).toBeVisible();
  await page.locator('[data-action=set-language][data-key=en]').click();
  await page.locator('[data-action=skip-welcome]').click();
  await page.locator('[data-action=save-picker]').click();
  const today = await daysAgo(page, 0);
  await expect(cell(page, 'hab_exercise', today)).toBeVisible();
  await page.reload();
  await expect(cell(page, 'hab_exercise', today)).toBeVisible(); // it does not ask again
});

test('The guided tour goes through all its steps and leaves nothing behind', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action=tour-start]').click();
  const next = page.locator('#tour-root [data-action=tour-step][data-delta="1"], #tour-root .btn-solid, #tour-root .btn-primary').last();
  for (let i = 0; i < 12 && await page.locator('#tour-root > *').count(); i++) await next.click();
  await expect(page.locator('#tour-root > *')).toHaveCount(0);
  await expect(page.locator('[data-action=save-picker]')).toBeVisible();
  const days = await saved(page);
  expect(days ? days.dailyCore : []).toEqual([]);
});

test('A day is still there after the page is opened again', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  const yesterday = await daysAgo(page, 1);
  await cell(page, 'hab_exercise', today).click();
  await cell(page, 'hab_walk', yesterday).click();
  await cell(page, 'hab_walk', yesterday).click(); // the second tap is "not done"
  if (await page.locator('[data-action=go-today]').count()) await page.locator('[data-action=go-today]').click();
  await page.locator('[data-mood="4"]').first().click();
  await page.locator('#sleep-input').fill('7:30');
  await page.locator('#sleep-input').press('Tab');
  await openDetails(page);
  await page.locator('#daily-note-input').fill('A quiet day');
  await page.locator('#daily-note-input').press('Tab');
  await page.reload();
  await expect(cell(page, 'hab_exercise', today)).toHaveClass(/yes/);
  await expect(cell(page, 'hab_walk', yesterday)).toHaveClass(/ no/);
  await expect(page.locator('#sleep-input')).toHaveValue('7:30');
  const days = await saved(page);
  const core = days.dailyCore.find((c) => c.date === today);
  expect([core.mood, core.sleep_hours, core.note]).toEqual([4, 7.5, 'A quiet day']);
  expect(days.dailyLog.map((l) => [l.date, l.item_id, l.value]).sort()).toEqual([[yesterday, 'hab_walk', -1], [today, 'hab_exercise', 1]]);
});

test('“All done” answers for the whole day, and can be undone', async ({ page }) => {
  await start(page);
  await page.locator('[data-action=fill-yes]').click();
  expect((await saved(page)).dailyLog.length).toBeGreaterThan(3);
  await page.locator('[data-action=undo-fill]').click();
  expect((await saved(page)).dailyLog).toEqual([]);
});

test('A symptom with its strength', async ({ page }) => {
  await start(page);
  await restore(page, { configItems: [{ item_id: 'sym_a', name: 'Ache', block: 'symptoms', input_type: 'scale_0_3', active: true, order: 1, polarity: 'negative' }], dailyCore: [], dailyLog: [] });
  await go(page, 'today');
  await openDetails(page);
  await page.locator('[data-action=toggle-item][data-id=sym_a]').click();
  await page.locator('[data-action=set-item-val][data-id=sym_a][data-val="2"]').click();
  expect((await saved(page)).dailyLog.map((l) => [l.item_id, l.value])).toEqual([['sym_a', 2]]);
});

test('An item can be added, renamed, hidden and deleted', async ({ page }) => {
  await start(page);
  await page.locator('[data-action=open-add-item]').first().click();
  await page.locator('#m-name').fill('Water the plants');
  await page.locator('#item-modal-form [type=submit]').click();
  const name = page.locator('.habit-name', { hasText: 'Water the plants' });
  await name.click();
  await page.locator('.modal-card [data-action=open-edit-item]').click();
  await page.locator('#m-name').fill('Plants');
  await page.locator('#item-modal-form [type=submit]').click();
  const today = await daysAgo(page, 0);
  const id = (await saved(page)).configItems.find((v) => v.name === 'Plants').item_id;
  await cell(page, id, today).click();
  await page.locator('.habit-name', { hasText: 'Plants' }).click();
  await page.locator('.modal-card [data-action=toggle-archive]').click();
  await expect(cell(page, id, today)).toHaveCount(0);
  await go(page, 'list');
  await page.locator('[data-action=toggle-hidden-section]').click();
  await page.locator('[data-action=toggle-archive][data-id="' + id + '"]').click();
  await go(page, 'today');
  await expect(cell(page, id, today)).toHaveClass(/yes/); // hiding keeps the days
  await page.locator('.habit-name', { hasText: 'Plants' }).click();
  await page.locator('.modal-card [data-action=delete-item]').click();
  expect(await acceptDialog(page)).toContain('Plants');
  expect(page.asked).toEqual([]);
  const left = await saved(page);
  expect(left.configItems.some((v) => v.item_id === id)).toBe(false);
  expect(left.dailyLog).toEqual([]);
});

test('Start again from zero leaves nothing', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  await go(page, 'settings');
  await page.locator('[data-action=reset-all]').click();
  await page.locator('[data-action=reset-here]').click();
  await acceptDialog(page);
  await expect(page.locator('[data-action=save-picker], [data-action=skip-welcome]').first()).toBeVisible();
  const kept = await page.evaluate(() => JSON.stringify(localStorage));
  expect(kept).not.toContain('"mood":4');
  expect((await saved(page) || { dailyCore: [] }).dailyCore).toEqual([]);
});

test('The demo does not touch the days', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="2"]').first().click();
  const before = await saved(page);
  await go(page, 'settings');
  await page.locator('[data-action=load-demo]').click();
  await go(page, 'today');
  await page.locator('[data-mood="5"]').first().click();
  await go(page, 'settings');
  await page.locator('[data-action=stop-demo]').click();
  expect(await saved(page)).toEqual(before);
});
