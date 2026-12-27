'use strict';

const base = require('@playwright/test');
const { expect, DAYS } = require('./page.js');

const test = base.test;
const oldPage = (baseURL) => baseURL.replace(/:(\d+)\/$/, (_, port) => ':' + (Number(port) + 1) + '/');
const COPY = 'tracker_local_copy_v1';

const item = (id, name) => ({ item_id: id, name, block: 'habits', group: '', input_type: 'boolean', active: true, order: 1, weekly_goal: '', polarity: 'positive', parent_id: '', created_at: '2026-01-01T00:00:00.000Z', archived_at: '', daily_goal: '' });
const core = (date, mood) => ({ date, mood, sleep_hours: '', sleep_source: 'manual', screen_hours: '', note: 'note of ' + date, no_symptoms_confirmed: false, symptom_time: '', symptom_context: '', updated_at: '2026-01-01T10:00:00.000Z', auto: '' });
const days = (list) => JSON.stringify({ configItems: [item('hab_a', 'Read')], dailyCore: list, dailyLog: [] });

/** Writes in the storage of that address without opening its page. */
async function put(page, address, texts) {
  await page.goto(address + 'version.txt');
  await page.evaluate((all) => Object.keys(all).forEach((k) => localStorage.setItem(k, all[k])), texts);
}

async function keysAt(context, address) {
  const page = await context.newPage();
  await page.goto(address + 'version.txt');
  const all = await page.evaluate(() => Object.assign({}, localStorage));
  await page.close();
  return all;
}

async function move(page) {
  const [there] = await Promise.all([page.waitForEvent('popup'), page.locator('#go').click()]);
  return there;
}

const moods = (page) => page.evaluate((key) => TrackerPack.unpack(JSON.parse(localStorage.getItem(key))).dailyCore.map((c) => c.date + ' ' + c.mood).sort(), DAYS);

test('Without days, the old address goes straight to the new one', async ({ page, baseURL }) => {
  await page.goto(oldPage(baseURL));
  await page.waitForURL(baseURL);
  await expect(page.locator('[data-action=skip-welcome]')).toBeVisible();
});

test('The days move to the new address as they are, and the old one is left empty', async ({ page, context, baseURL }) => {
  const before = {
    [DAYS]: days([core('2026-01-02', 4), core('2026-01-03', 2)]), [COPY]: days([core('2026-01-02', 4)]),
    tracker_prefs_v1: '{"theme":"dark","setupDone":true}', tracker_google_access_v1: '{"email":"a@example.com"}'
  };
  await put(page, oldPage(baseURL), Object.assign({ other_page: 'of another page' }, before));
  await page.goto(oldPage(baseURL));
  await expect(page.locator('#title')).toHaveText('The tracker has a new address');
  const there = await move(page);
  await there.waitForURL(baseURL);
  await expect(there.locator('[data-mood="4"]').first()).toBeVisible();
  expect(await moods(there)).toEqual(['2026-01-02 4', '2026-01-03 2']);
  await expect(page.locator('#title')).toContainText('Done');
  expect(await keysAt(context, oldPage(baseURL))).toEqual({ other_page: 'of another page' });
  const now = await keysAt(context, baseURL);
  expect(JSON.parse(now.tracker_prefs_v1).theme).toBe('dark');
  expect(now.tracker_google_access_v1).toBeUndefined(); // the account is chosen again
});

test('Days already at the new address stay, and the others are added', async ({ page, baseURL }) => {
  await put(page, baseURL, { [DAYS]: days([core('2026-01-03', 5)]), tracker_prefs_v1: '{"setupDone":true}' });
  await put(page, oldPage(baseURL), { [DAYS]: days([core('2026-01-02', 4), core('2026-01-03', 1)]) });
  await page.goto(oldPage(baseURL));
  const there = await move(page);
  await there.locator('#yes').click();
  await there.waitForURL(baseURL);
  await expect.poll(() => moods(there)).toEqual(['2026-01-02 4', '2026-01-03 5']);
  expect(await there.evaluate(() => localStorage.getItem('tracker_brought_v1'))).toBeNull();
  await expect(page.locator('#title')).toContainText('Done');
});

test('What could not be read at the old address is not lost on the way', async ({ page, baseURL }) => {
  await put(page, baseURL, { [DAYS]: days([core('2026-01-03', 5)]), tracker_prefs_v1: '{"setupDone":true}' });
  await put(page, oldPage(baseURL), { [DAYS]: '{"broken' });
  await page.goto(oldPage(baseURL));
  const there = await move(page);
  await there.locator('#yes').click();
  await there.waitForURL(baseURL);
  await expect(there.getByRole('alert')).toContainText('could not be read');
  expect(await moods(there)).toEqual(['2026-01-03 5']);
  expect(await there.evaluate(() => localStorage.getItem('tracker_damaged_v1'))).toBe('{"broken');
});

test('Whoever says no keeps the days where they were', async ({ page, context, baseURL }) => {
  const old = { [DAYS]: days([core('2026-01-02', 4)]) };
  const here = { [DAYS]: days([core('2026-01-03', 5)]) };
  await put(page, baseURL, here);
  await put(page, oldPage(baseURL), old);
  await page.goto(oldPage(baseURL));
  const there = await move(page);
  await there.locator('#no').click();
  await expect(page.locator('#state')).toContainText('Nothing has been moved');
  expect(await keysAt(context, oldPage(baseURL))).toEqual(old);
  expect(await keysAt(context, baseURL)).toEqual(here);
});

test('If they do not fit at the new address, nothing is lost and nothing is left halfway', async ({ page, context, baseURL }) => {
  const old = { [DAYS]: days([core('2026-01-02', 4)]), tracker_prefs_v1: '{"setupDone":true}' };
  await put(page, oldPage(baseURL), old);
  await context.addInitScript((key) => {
    if (!location.pathname.startsWith('/move')) return;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === key) throw new Error('full');
      return set.call(this, k, v);
    };
  }, DAYS);
  await page.goto(oldPage(baseURL));
  await move(page);
  await expect(page.locator('#state')).toContainText('still here');
  expect(await keysAt(context, oldPage(baseURL))).toEqual(old);
  expect(await keysAt(context, baseURL)).toEqual({});
});

test('If the new address does not answer, nothing is deleted and the backup can be downloaded', async ({ page, context, baseURL }) => {
  const old = { [DAYS]: days([core('2026-01-02', 4)]) };
  await put(page, oldPage(baseURL), old);
  await context.route('**/move.html', (route) => route.fulfill({ status: 503, body: 'no' }));
  await page.clock.install();
  await page.goto(oldPage(baseURL));
  await move(page);
  await page.clock.runFor(16000);
  await expect(page.locator('#state')).toContainText('Nothing has been deleted');
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
  expect(JSON.parse(require('node:fs').readFileSync(await file.path(), 'utf8')).dailyCore[0].mood).toBe(4);
  expect(await keysAt(context, oldPage(baseURL))).toEqual(old);
});

test('The new address takes days only from the old one', async ({ page, context, baseURL }) => {
  await put(page, baseURL, {});
  await page.goto(baseURL + 'version.txt'); // not the old address, even if it is the page's own
  const [there] = await Promise.all([page.waitForEvent('popup'), page.evaluate((to) => { window.there = window.open(to); }, baseURL + 'move.html')]);
  await there.waitForLoadState();
  await page.evaluate((texts) => window.there.postMessage({ trackerMove: true, texts }, '*'), { [DAYS]: days([core('2026-01-02', 4)]) });
  await page.waitForTimeout(300);
  expect(await keysAt(context, baseURL)).toEqual({});
});
