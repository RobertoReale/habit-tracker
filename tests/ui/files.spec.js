'use strict';

const fs = require('node:fs');
const { test, expect, start, go, openDemo, saved, restore, acceptDialog } = require('./page.js');

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), text: fs.readFileSync(await file.path()) };
}

test('A backup brings the days back', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  const before = await saved(page);
  await go(page, 'settings');
  const backup = await download(page, page.locator('[data-action=export-json]').first());
  expect(backup.name).toMatch(/^tracker_backup_.*\.json$/);
  await page.locator('[data-action=reset-local]').click();
  await acceptDialog(page);
  expect((await saved(page)).dailyCore).toEqual([]);
  await restore(page, backup.text.toString());
  await expect.poll(async () => (await saved(page)).dailyCore.map((c) => [c.date, c.mood])).toEqual(before.dailyCore.map((c) => [c.date, c.mood]));
  expect((await saved(page)).configItems.length).toBe(before.configItems.length);
});

test('Without the app the reminder is an event for the calendar, at the time chosen', async ({ page, isMobile, browserName }) => {
  await page.addInitScript(() => { window.open = (url) => { window.opened = url; return null; }; });
  await start(page);
  await go(page, 'settings');
  await page.locator('#pref-calendar-time').fill('22:15');
  await page.locator('#pref-calendar-time').blur();
  const file = await download(page, page.locator('[data-action=calendar-file]'));
  expect(file.name).toBe('habit-tracker-reminder.ics');
  expect(file.text.toString()).toMatch(/DTSTART:\d{8}T221500\r\n/);
  // On an iPhone the page of the link is not the one on the Home Screen, where the days are.
  expect(/URL:http/.test(file.text.toString())).toBe(!(isMobile && browserName === 'webkit'));
  await page.locator('[data-action=calendar-google]').click();
  expect(await page.evaluate(() => window.opened)).toContain('T221500');
  await page.reload();
  await go(page, 'settings');
  await expect(page.locator('#pref-calendar-time')).toHaveValue('22:15');
});

test('A backup with a password opens only with that password', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  await go(page, 'settings');
  await page.locator('[data-action=lock-open]').click();
  await page.locator('#lock-password').fill('correct horse');
  await page.locator('#lock-again').fill('correct horse');
  const backup = await download(page, page.locator('#lock-form [type=submit]'));
  expect(backup.text.toString()).not.toContain('mood');
  await expect(page.locator('.modal-card')).toHaveCount(0);
  await page.locator('[data-action=reset-local]').click();
  await acceptDialog(page);
  await restore(page, backup.text.toString());
  await page.locator('#lock-password').fill('wrong horse');
  await page.locator('#lock-form [type=submit]').click();
  await expect(page.locator('#lock-form')).toBeVisible();
  await page.locator('#lock-password').fill('correct horse');
  await page.locator('#lock-form [type=submit]').click();
  await acceptDialog(page, false);
  await expect(page.locator('#dialog-root .modal-card')).toContainText('Backup restored.');
  await acceptDialog(page);
  await expect.poll(async () => (await saved(page)).dailyCore.map((c) => c.mood)).toEqual([4]);
});

test('A backup can be put together with the days already here', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  await restore(page, { configItems: [{ item_id: 'x', name: 'Other', block: 'habits' }], dailyCore: [{ date: '2026-01-05', mood: 2 }], dailyLog: [{ date: '2026-01-05', item_id: 'x', value: 1 }] });
  await page.locator('[data-action=restore-merge]').click();
  await acceptDialog(page);
  await expect.poll(async () => (await saved(page)).dailyCore.map((c) => c.mood)).toEqual([2, 4]);
});

test('A file that is not a backup changes nothing', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  const before = await saved(page);
  const alerts = [];
  for (const text of ['not json', '{}', '[1,2]']) alerts.push(await restore(page, text));
  expect(alerts.length).toBe(3);
  expect(alerts.every((msg) => /Restore failed/i.test(msg))).toBe(true);
  expect(page.asked).toEqual([]);
  expect(await saved(page)).toEqual(before);
});

test('The exports: spreadsheet, table and picture', async ({ page }) => {
  await openDemo(page);
  await go(page, 'settings');
  await page.locator('[data-action=export-all]').click();
  const formats = page.locator('[data-action=export-format]');
  const starts = { xlsx: /^PK/, csv: /^\uFEFFdate,/, png: /^.PNG/ };
  for (let i = 0; i < await formats.count(); i++) {
    await formats.nth(i).click();
    const save = page.locator('[data-action=export-save]');
    if (!await save.count() || /print|pdf/i.test(await save.innerText())) continue;
    const file = await download(page, save);
    const kind = file.name.split('.').pop();
    expect(file.text.toString(kind === 'csv' ? 'utf8' : 'latin1')).toMatch(starts[kind]);
    if (!await page.locator('[data-action=export-format]').count()) await page.locator('[data-action=export-all]').click();
  }
});
