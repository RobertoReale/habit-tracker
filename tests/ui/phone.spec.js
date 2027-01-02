'use strict';

/** The page inside the Android app, with a phone made of paper: what it says about the values that arrive by themselves. */
const { test, expect, go, check, restore, DAYS } = require('./page.js');

/** What the app would give: `days` as in Handoff.java, `report` as in HealthReader.java. Each reading takes the next. */
async function withPhone(page, readings, health, more) {
  await page.addInitScript(({ readings, health, more }) => {
    const files = {};
    let now = -1;
    const next = () => {
      now = Math.min(now + 1, readings.length - 1);
      window.TrackerPage.resume();
      window.TrackerPage.checked();
    };
    const paper = {
      read: (key) => files[key] || '', write: (key, value) => { files[key] = value; return true; },
      info: () => JSON.stringify(Object.assign({ languages: ['en'], language: '', reminder: {}, updates: {}, widget: {}, lock: {}, health, usage: false }, more, window.phoneNow)),
      setYesterday: (on, time) => { window.phoneNow = { yesterday: { on, time } }; },
      openDay: () => { const day = window.askedDay || ''; window.askedDay = ''; return day; },
      values: () => (now < 0 || !readings[now].days ? '' : '#auto=' + btoa(JSON.stringify({ v: 1, days: readings[now].days })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')),
      report: () => (now < 0 ? '' : JSON.stringify(readings[now].report || {})),
      answers: () => '[]', ask: (text) => { window.lastAsk = JSON.parse(text); }, logged: (day) => { window.lastLogged = day; }, refresh: () => { window.asked = (window.asked || 0) + 1; setTimeout(next, 50); }
    };
    window.TrackerApp = new Proxy(paper, { get: (all, name) => all[name] || (() => '') });
    window.firstReading = next;
  }, { readings, health: health || { sleep: true, steps: true, heart: true }, more: more || {} });
  await page.goto('/');
  for (const step of ['skip-welcome', 'save-picker', 'finish-setup']) await page.locator('[data-action=' + step + ']').click();
  await expect(page.locator('[data-mood="4"]').first()).toBeVisible();
  await page.evaluate(() => window.firstReading());
}

const row = (page, key) => page.locator('[data-source=' + key + ']');
const clock = Number(new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Rome' }).slice(0, 2));
const at = (n) => Date.now() - (clock < 3 ? 3 * 3600000 : 0) - n * 86400000; // at night the page is still on the day before
const ymd = (n) => new Date(at(n)).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }); // the one of the page
const FITBIT = [{ app: 'Google Health', device: 'watch', model: 'X' }];

test('Says what arrived last, when, and that it comes from the watch', async ({ page }) => {
  await withPhone(page, [{
    days: { [ymd(0)]: { sleep: 7.25, steps: 6430 }, [ymd(1)]: { heart: 58 } },
    report: { sleep: { at: at(0), from: FITBIT }, steps: { at: at(0), from: FITBIT.concat({ app: '', device: 'phone', model: '' }), isCounted: true }, heart: { at: at(1), from: FITBIT } }
  }]);
  await go(page, 'settings');
  await expect(row(page, 'sleep')).toContainText('it arrives');
  await expect(row(page, 'sleep')).toContainText('7h15, last night · Google Health (watch)');
  await expect(row(page, 'steps')).toContainText(/6,430, today until \d\d:\d\d · Google Health \(watch\), the phone/);
  await expect(row(page, 'heart')).toContainText('58 bpm, yesterday · Google Health (watch)');
  await expect(row(page, 'usage')).toContainText('off');
  await expect(page.locator('#phone-sources .setting-warn')).toHaveCount(0);
  await page.locator('[data-action=check-sources]').click();
  await expect(page.locator('#source-result')).toContainText('Everything that is turned on arrives.');
});

test('Without a watch: steps of the phone only, and the check says what is missing', async ({ page }) => {
  await withPhone(page, [{
    days: { [ymd(0)]: { steps: 1200 } },
    report: { sleep: {}, steps: { at: at(0), from: [{ app: '', device: 'phone', model: '' }], isCounted: true }, heart: {} }
  }]);
  await go(page, 'settings');
  await expect(row(page, 'sleep')).toContainText('nothing yet');
  await expect(page.locator('#phone-sources')).toContainText('For now the steps are counted by the phone, not by a watch.');
  await page.locator('[data-action=check-sources]').click();
  await expect(page.locator('#source-result')).toContainText('Missing: sleep, resting heart rate.');
});

test('After two days with nothing it says so, in Today too, and the way to the reason', async ({ page }) => {
  await withPhone(page, [{ days: { [ymd(2)]: { sleep: 7 } }, report: { sleep: { at: at(2), from: FITBIT } } }], { sleep: true });
  await expect(page.locator('.mood-card')).toContainText('Nothing after');
  await page.locator('.mood-card [data-action=see-sources]').click();
  await expect(row(page, 'sleep')).toContainText('it does not arrive any more');
  await expect(page.locator('#phone-sources .setting-warn')).toContainText('let it sync');
});

test('One day with nothing is still on its way', async ({ page }) => {
  await withPhone(page, [{ days: { [ymd(1)]: { sleep: 7 } }, report: {} }], { sleep: true });
  await expect(page.locator('.mood-card')).toContainText('Not here yet: it fills in by itself');
});

test('A reading that failed is not “nothing yet”, and trying again puts it right', async ({ page }) => {
  await withPhone(page, [
    { report: { sleep: { error: 7 }, steps: { error: 0 }, heart: {} } },
    { days: { [ymd(0)]: { sleep: 8 } }, report: { sleep: { at: at(0), from: FITBIT }, steps: { at: at(0), from: FITBIT, isCounted: false }, heart: {} } }
  ]);
  await go(page, 'settings');
  await expect(row(page, 'sleep')).toContainText('not read');
  await expect(page.locator('#phone-sources .setting-warn')).toContainText('Health Connect did not answer');
  const check = page.locator('[data-action=check-sources]');
  await check.click();
  await expect(row(page, 'sleep')).toContainText('it arrives');
  await expect(row(page, 'steps')).toContainText('not counted');
  await expect(page.locator('#phone-sources .setting-warn')).toContainText('Data sources and priority');
  await expect(check).toBeEnabled();
});

test('The widget and the reminder leave out a habit on pause, unless it was done all the same', async ({ page }) => {
  await withPhone(page, [{}]);
  const asked = () => page.evaluate(() => window.lastAsk.habits.map((h) => h.id));
  const all = await asked();
  expect(await page.evaluate(() => window.lastAsk.dayEnd)).toBe(3);
  await page.locator('.day-cell.selected[data-id=' + all[0] + ']').click();
  for (const id of all.slice(0, 2)) {
    await page.locator('.habit-name[data-id=' + id + ']').click();
    await page.locator('[data-action=pause-item]').click();
    await page.locator('#pause-form [type=submit]').click();
  }
  expect(await asked()).toEqual([all[0]].concat(all.slice(2)));
  await expect(page.locator('.day-progress')).toContainText('1 of ' + (all.length - 1));
});

test('A name written by another app is only text', async ({ page }) => {
  await withPhone(page, [{ days: { [ymd(0)]: { sleep: 7 } }, report: { sleep: { at: at(0), from: [{ app: '<img src=x onerror=alert(1)>', device: '', model: '<b>m</b>' }] } } }], { sleep: true });
  await go(page, 'settings');
  await expect(row(page, 'sleep')).toContainText('<img src=x onerror=alert(1)> (<b>m</b>)');
  expect(page.asked).toEqual([]);
});

test('Everything the app adds can be read, reached and fits, whatever the state', async ({ page }) => {
  const long = [{ app: 'An app with a very long name indeed', device: 'watch', model: '' }, { app: 'W'.repeat(60), device: 'phone', model: '' }];
  await withPhone(page, [
    { days: { [ymd(3)]: { sleep: 7, steps: 5000, heart: 60 } }, report: { sleep: { at: at(3), from: long }, steps: { at: at(0), from: long, isCounted: false }, heart: { error: 7 } } },
    { days: { [ymd(0)]: { sleep: 8, steps: 12345, heart: 60 } }, report: { sleep: { at: at(0), from: long }, steps: { at: at(0), from: long, isCounted: true }, heart: { at: at(0), from: long } } }
  ]);
  await page.locator('[data-action=toggle-details]').click();
  await check(page, 'today, nothing for three days');
  await go(page, 'settings');
  await check(page, 'settings, everything wrong');
  await page.locator('[data-action=check-sources]').click();
  await expect(page.locator('#source-result')).toContainText('Everything');
  await check(page, 'settings, everything arrives');
});

test('Left open, it reads again every ten minutes, but not while an item is being dragged', async ({ page }) => {
  await page.clock.install();
  await withPhone(page, [{ days: { [ymd(0)]: { sleep: 7 } }, report: {} }], { sleep: true });
  const asked = () => page.evaluate(() => window.asked || 0);
  await page.clock.fastForward('05:00');
  expect(await asked()).toBe(0);
  await page.clock.fastForward('07:00');
  expect(await asked()).toBe(1);
  await go(page, 'list');
  const box = await page.locator('#list-habits .drag-handle').first().boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 40, { steps: 4 });
  await page.clock.fastForward('15:00');
  expect(await asked()).toBe(1);
  await expect(page.locator('.dragged')).toHaveCount(1);
  await page.mouse.up();
  await page.clock.fastForward('02:00');
  expect(await asked()).toBe(2);
});

test('Evening reminder stays active on partial day until mood and all unpaused habits are answered', async ({ page }) => {
  await withPhone(page, [{}]);
  const asked = () => page.evaluate(() => window.lastAsk.habits.map((h) => h.id));
  const ids = await asked();
  const today = await page.evaluate(() => window.lastAsk.day);

  // Initially empty -> reminder active (lastLogged === '')
  expect(await page.evaluate(() => window.lastLogged)).toBe('');

  // Ticking only one habit leaves reminder active and records only that habit in ask.done
  await page.locator('.day-cell.selected[data-id=' + ids[0] + ']').click();
  expect(await page.evaluate(() => window.lastLogged)).toBe('');
  expect(await page.evaluate(() => window.lastAsk.done)).toEqual([ids[0]]);

  // Logging mood alone still leaves remaining habits -> reminder still active
  await page.locator('[data-mood="4"]').first().click();
  expect(await page.evaluate(() => window.lastLogged)).toBe('');

  // Answering remaining unpaused habits completes the day -> reminder suppressed
  for (const id of ids.slice(1)) {
    await page.locator('.day-cell.selected[data-id=' + id + ']').click();
  }
  expect(await page.evaluate(() => window.lastLogged)).toBe(today);

  // Clearing one habit re-enables the reminder
  await page.locator('.day-cell.selected[data-id=' + ids[0] + ']').click();
  await page.locator('.day-cell.selected[data-id=' + ids[0] + ']').click();
  expect(await page.evaluate(() => window.lastLogged)).toBe('');
});

test('The phone knows what is missing from yesterday, until the user leaves it as it is', async ({ page }) => {
  await withPhone(page, [{}]);
  const ask = () => page.evaluate(() => window.lastAsk);
  const ids = (await ask()).habits.map((h) => h.id);
  expect(await ask()).toMatchObject({ logged: [], usesMood: false, leave: '', before: { day: ymd(1), values: {} } });

  // A habit that began today was not there yesterday; one with a scale can only be asked by the page.
  await page.evaluate(({ DAYS, ids, now }) => {
    const db = TrackerPack.unpack(JSON.parse(window.TrackerApp.read(DAYS)));
    db.configItems.find((v) => v.item_id === ids[0]).created_at = now;
    db.configItems.find((v) => v.item_id === ids[1]).input_type = 'scale_0_3';
    window.restored = db;
  }, { DAYS, ids, now: new Date(at(0)).toISOString() });
  const db = await page.evaluate(() => window.restored);
  await restore(page, { configItems: db.configItems, dailyCore: [{ date: ymd(1), mood: 4 }], dailyLog: [{ date: ymd(1), item_id: ids[2], value: 1 }] });
  await go(page, 'today');
  const before = (await ask()).before;
  expect(before.habits.map((h) => h.id)).toEqual(ids.slice(2));
  expect(before.scales).toEqual([ids[1]]);
  expect(before.values).toEqual({ [ids[2]]: 1, mood: 4 });
  expect(await ask()).toMatchObject({ logged: [ymd(1)], usesMood: true, leave: '' });

  await page.locator('[data-action=dismiss-yesterday]').click();
  expect((await ask()).leave).toBe(ymd(1));
});

test('From the question about yesterday the page opens on that day, once', async ({ page }) => {
  await withPhone(page, [{}]);
  await go(page, 'stats');
  await page.evaluate((day) => { window.askedDay = day; window.TrackerPage.resume(); }, ymd(1));
  await expect(page.locator('.day-nav')).toContainText('Yesterday');
  await page.locator('[data-action=go-today]').click();
  await page.evaluate(() => window.TrackerPage.resume());
  await expect(page.locator('.day-nav')).toContainText('Today');
  for (const wrong of ['x', '2999-01-01']) {
    await page.evaluate((day) => { window.askedDay = day; window.TrackerPage.resume(); }, wrong);
    await expect(page.locator('.day-nav')).toContainText('Today');
  }
});

test('The question about yesterday can be turned off and moved to another time', async ({ page }) => {
  await withPhone(page, [{}], null, { reminder: { on: true, time: '21:30' }, yesterday: { on: true, time: '10:00' } });
  const now = () => page.evaluate(() => window.phoneNow && window.phoneNow.yesterday);
  await go(page, 'settings');
  await check(page, 'settings, with the question about yesterday');
  await page.locator('#pref-yesterday-time').fill('08:15');
  await page.locator('#pref-yesterday-time').dispatchEvent('change');
  expect(await now()).toEqual({ on: true, time: '08:15' });
  await page.locator('#pref-yesterday').uncheck();
  expect(await now()).toEqual({ on: false, time: '08:15' });
  await expect(page.locator('#pref-yesterday-time')).toHaveCount(0);
  await expect(page.locator('#pref-reminder')).toBeChecked();
  await page.locator('#pref-yesterday').check();
  await expect(page.locator('#pref-yesterday-time')).toHaveValue('08:15');
});
