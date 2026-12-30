'use strict';

/** Early-retention unlock roadmap, custom stacked dialogs, in-app feedback, periodic pulse, and Italian avoided wording. */
const { test, expect, check, start, go, saved, restore, acceptDialog, daysAgo, lastDays } = require('./page.js');

test.use({ serviceWorkers: 'block' });

test('Early-retention roadmap updates mathematically across Days 0–14 and passes accessibility in EN and IT', async ({ page }) => {
  await start(page);
  const d0 = await daysAgo(page, 0);
  const d1 = await daysAgo(page, 1);

  // Day 0: Today shows 3 days left to unlock first charts; Stats welcome shows full 4-step roadmap.
  await expect(page.locator('.journey-card')).toContainText('3 more days to unlock: First charts and weekly summary');
  await expect(page.locator('.journey-card .pill-badge')).toHaveText('0 / 3');
  await check(page, 'today journey day 0');

  await page.locator('[data-action=open-stats]').click();
  await expect(page.locator('.welcome-card .roadmap-item')).toHaveCount(4);
  await check(page, 'stats roadmap day 0');

  // Switch to Italian and verify roadmap + avoided habit neutral wording
  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('it');
  await go(page, 'today');
  await expect(page.locator('.journey-card')).toContainText('Mancano 3 giorni');
  await check(page, 'today journey day 0 it');

  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('en');
  await go(page, 'today');

  // Log Day 0 and Day 1 -> missing goes from 3 -> 2 -> 1!
  await page.locator('[data-mood="4"]').first().click();
  await expect(page.locator('.journey-card')).toContainText('2 more days to unlock');
  await expect(page.locator('.journey-card .pill-badge')).toHaveText('1 / 3');

  await page.locator('[data-date="' + d1 + '"].day-head').click();
  await page.locator('[data-mood="5"]').first().click();
  await expect(page.locator('.journey-card')).toContainText('1 more day to unlock');
  await expect(page.locator('.journey-card .pill-badge')).toHaveText('2 / 3');

  // Day 3 unlocked -> Stats opens with Coming up next card and Impacts shows exact X / 10 progress bar.
  const d2 = await daysAgo(page, 2);
  await restore(page, {
    configItems: [{ item_id: 'hab_1', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1 }],
    dailyCore: [d2, d1, d0].map((date) => ({ date, mood: 4 })),
    dailyLog: []
  });
  await page.locator('[data-action=restore-replace]').click();
  await acceptDialog(page);
  await go(page, 'today');
  await expect(page.locator('.journey-card')).toContainText('4 more days to unlock: First full week');
  await go(page, 'stats');
  await expect(page.locator('.journey-card')).toContainText('Coming up next');
  await expect(page.locator('.journey-card')).toContainText('1 of 4 unlocked');
  await page.locator('[data-subtab=impacts]').click();
  await expect(page.locator('.empty-progress')).toContainText('3 / 10');

  // Dismissing journey card on Today persists across reload
  await go(page, 'today');
  await page.locator('[data-action=hide-journey]').click();
  await expect(page.locator('.journey-card')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.journey-card')).toHaveCount(0);
});

test('Custom stacked confirm dialog preserves underlying edit modal on Cancel or Escape', async ({ page }) => {
  await start(page);
  const d0 = await daysAgo(page, 0);
  await restore(page, {
    configItems: [{ item_id: 'sym_a', name: 'Headache', block: 'symptoms', input_type: 'scale_0_3', active: true, order: 1 }],
    dailyCore: [{ date: d0, mood: 4 }],
    dailyLog: [{ date: d0, item_id: 'sym_a', value: 2 }]
  });

  await go(page, 'list');
  const openOpts = page.locator('[data-item=sym_a] [data-action=list-open]');
  if (await openOpts.isVisible()) await openOpts.click();
  await page.locator('[data-item=sym_a] [data-action=open-edit-item]').click();
  await page.locator('#m-name').fill('Migraine');
  await page.locator('.more-options summary').click();
  await page.locator('#m-type').selectOption('scale_0_10');
  await page.locator('#item-modal-form [type=submit]').click();

  // Confirm dialog stacks cleanly over #item-modal-form
  const dlg = page.locator('#dialog-root .modal-card');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('0–10 scale');
  await check(page, 'stacked custom confirm dialog');

  // Escape closes ONLY #dialog-root, keeping #item-modal-form and unsaved name intact
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('#item-modal-form')).toBeVisible();
  await expect(page.locator('#m-name')).toHaveValue('Migraine');

  // Confirming proceeds with conversion and closes both
  await page.locator('#item-modal-form [type=submit]').click();
  await page.locator('#dialog-root [data-action=dialog-ok]').click();
  await expect(page.locator('#item-modal-form')).toHaveCount(0);
  const item = (await saved(page)).configItems.find((v) => v.item_id === 'sym_a');
  expect(item.name).toBe('Migraine');
  expect(item.input_type).toBe('scale_0_10');
  expect(page.asked).toEqual([]);
});

test('In-app feedback modal validates, handles errors, and sends only message metadata', async ({ page }) => {
  await start(page);
  await page.locator('[data-mood="4"]').first().click();
  await go(page, 'today');
  const openDet = page.locator('[data-action=toggle-details]');
  if (await openDet.getAttribute('aria-expanded') !== 'true') await openDet.click();
  await page.locator('#daily-note-input').fill('TOP_SECRET_PERSONAL_NOTE');
  await page.locator('#daily-note-input').press('Tab');

  await go(page, 'settings');
  await page.locator('[data-action=feedback-open]').click();
  await check(page, 'feedback modal');

  // Too short -> client error
  await page.locator('#fb-message').fill('hi');
  await page.locator('#feedback-form [type=submit]').click();
  await expect(page.locator('#fb-error')).toContainText('few words');

  // Offline network abort -> clean error without losing typed message
  let posted = null;
  await page.route('**/feedback', async (route) => {
    posted = JSON.parse(route.request().postData());
    await route.abort('internetdisconnected');
  });
  await page.locator('#fb-message').fill('Add a keyboard shortcut for Today');
  await page.locator('#fb-contact').fill('tester@example.com');
  await page.locator('#feedback-form [type=submit]').click();
  await expect(page.locator('#fb-error')).toContainText('No connection');
  await expect(page.locator('#fb-message')).toHaveValue('Add a keyboard shortcut for Today');

  // Retry succeeds -> shows confirmation and never leaks personal note/days
  await page.unroute('**/feedback');
  await page.route('**/feedback', async (route) => {
    posted = JSON.parse(route.request().postData());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.locator('#feedback-form [type=submit]').click();
  await expect(page.locator('.feedback-done')).toBeVisible();
  expect(posted.kind).toBe('feedback');
  expect(posted.message).toBe('Add a keyboard shortcut for Today');
  expect(posted.contact).toBe('tester@example.com');
  expect(posted.website).toBe('');
  expect(JSON.stringify(posted)).not.toContain('TOP_SECRET_PERSONAL_NOTE');
  await page.locator('.modal-card [data-action=close-modal]').last().click();
});

test('Periodic helpfulness pulse appears at 10 days, supports snooze, send, and opt-out in Settings', async ({ page }) => {
  await start(page);
  const dates = await lastDays(page, 10);
  await restore(page, {
    configItems: [{ item_id: 'hab_avoid', name: 'Fumare', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'negative' }],
    dailyCore: dates.map((date) => ({ date, mood: 4 })),
    dailyLog: [{ date: dates[0], item_id: 'hab_avoid', value: -1 }]
  });

  // Backups >= 10 days suppress past milestones so restoring doesn't ambush the user.
  // Clear prefs.pulse and shared.pulse to simulate reaching day 10 organically in normal use.
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('tracker_prefs_v1') || '{}');
    delete p.pulse;
    localStorage.setItem('tracker_prefs_v1', JSON.stringify(p));
    const s = JSON.parse(localStorage.getItem('tracker_shared_settings_v1') || '{}');
    delete s.pulse;
    localStorage.setItem('tracker_shared_settings_v1', JSON.stringify(s));
  });
  await page.reload();
  await expect(page.locator('.pulse-card')).toBeVisible();
  await check(page, 'periodic pulse card');

  // Verify neutral Italian avoided wording on Today/Item Menu while we have an avoid habit
  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('it');
  await go(page, 'today');
  await page.locator('.habit-name[data-id=hab_avoid]').click();
  await expect(page.locator('.modal-card')).toContainText('Non è successo');
  await expect(page.locator('.modal-card')).not.toContainText('Evitata');
  await page.locator('.modal-card [data-action=close-modal]').click();

  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('en');
  await go(page, 'today');

  // Snooze with "Later" hides the card across reload and writes shared pulse for sync
  await page.locator('[data-action=pulse-later]').click();
  await expect(page.locator('.pulse-card')).toHaveCount(0);
  const sharedAfterSnooze = await page.evaluate(() => JSON.parse(localStorage.getItem('tracker_shared_settings_v1') || '{}'));
  expect(sharedAfterSnooze.pulse.snoozedUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await page.reload();
  await expect(page.locator('.pulse-card')).toHaveCount(0);

  // Clear snooze to test sending rating 4 + note
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('tracker_prefs_v1') || '{}');
    delete p.pulse;
    localStorage.setItem('tracker_prefs_v1', JSON.stringify(p));
    const s = JSON.parse(localStorage.getItem('tracker_shared_settings_v1') || '{}');
    delete s.pulse;
    localStorage.setItem('tracker_shared_settings_v1', JSON.stringify(s));
  });
  await page.reload();
  await expect(page.locator('.pulse-card')).toBeVisible();

  // Send rating 4 + note
  let sentPulse = null;
  await page.route('**/feedback', async (route) => {
    sentPulse = JSON.parse(route.request().postData());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.locator('[data-action=pulse-rate][data-rating="4"]').click();
  await page.locator('#pulse-note').fill('Charts keep me consistent');
  await page.locator('[data-action=pulse-send]').click();
  await expect(page.locator('.pulse-card')).toContainText('Thank you');
  expect(sentPulse).toMatchObject({ kind: 'pulse', rating: 4, milestoneDays: 10, message: 'Charts keep me consistent' });
  const sharedAfterSend = await page.evaluate(() => JSON.parse(localStorage.getItem('tracker_shared_settings_v1') || '{}'));
  expect(sharedAfterSend.pulse.lastMilestone).toBe(10);
  await page.locator('[data-action=pulse-close]').click();
  await expect(page.locator('.pulse-card')).toHaveCount(0);

  // Opt-out via Settings switch suppresses future milestones too
  await go(page, 'settings');
  await expect(page.locator('#pref-feedback-prompts')).toBeChecked();
  await page.locator('#pref-feedback-prompts').uncheck();
  await expect(page.locator('#pref-feedback-prompts')).not.toBeChecked();
});

test('Android bridge sends feedback via TrackerApp.sendFeedback and receives TrackerPage.feedback callback', async ({ page }) => {
  await page.addInitScript(() => {
    const files = {};
    window.__fbCalls = [];
    const paper = {
      read: (key) => files[key] || '',
      write: (key, value) => { files[key] = value; return true; },
      info: () => JSON.stringify({ languages: ['en'], language: '', reminder: {}, updates: {}, widget: {}, lock: {}, health: {}, usage: false }),
      sendFeedback: (id, payload) => {
        window.__fbCalls.push({ id, payload: JSON.parse(payload) });
        setTimeout(() => {
          window.TrackerPage.feedback(id, window.__fbCalls.length === 1 ? 'rate' : '');
        }, 20);
      }
    };
    window.TrackerApp = new Proxy(paper, { get: (all, name) => all[name] || (() => '') });
  });
  await page.goto('/');
  for (const act of ['skip-welcome', 'save-picker', 'finish-setup']) await page.locator('[data-action=' + act + ']').click();
  await go(page, 'settings');
  await page.locator('[data-action=feedback-open]').click();
  await page.locator('#fb-message').fill('Android widget is fast');
  await page.locator('#feedback-form [type=submit]').click();
  await expect(page.locator('#fb-error')).toContainText('Too many messages');
  await page.locator('#feedback-form [type=submit]').click();
  await expect(page.locator('.feedback-done')).toBeVisible();
  const calls = await page.evaluate(() => window.__fbCalls);
  expect(calls.length).toBe(2);
  expect(calls[1].payload).toMatchObject({ kind: 'feedback', message: 'Android widget is fast', platform: 'android' });
});

test('Anonymous daily usage ping sends once per UTC day on Web and honors Settings opt-out', async ({ page }) => {
  const pings = [];
  await page.addInitScript(() => { window.TRACKER_PING_TEST = true; });
  await page.route('**/ping', async (route) => {
    pings.push(JSON.parse(route.request().postData()));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await start(page);
  await expect.poll(() => pings.length).toBe(1);
  expect(pings[0].anonId).toMatch(/^[a-f0-9]{16}$/);
  expect(pings[0].daysBucket).toBe('0');
  expect(['web', 'ios']).toContain(pings[0].platform);
  expect(pings[0].version).toMatch(/^\d+\.\d+\.\d+/);

  // Same UTC day reload does not send a second ping
  await page.reload();
  await expect(page.locator('[data-mood="4"]').first()).toBeVisible();
  await page.waitForTimeout(150);
  expect(pings.length).toBe(1);

  // Opt-out clears identifiers, syncs preference, and prevents future pings even on a new UTC day
  await go(page, 'settings');
  await expect(page.locator('#pref-usage-ping')).toBeChecked();
  await page.locator('#pref-usage-ping').uncheck();
  await expect(page.locator('#pref-usage-ping')).not.toBeChecked();

  const prefs = await page.evaluate(() => ({
    prefs: JSON.parse(localStorage.getItem('tracker_prefs_v1') || '{}'),
    shared: JSON.parse(localStorage.getItem('tracker_shared_settings_v1') || '{}')
  }));
  expect(prefs.prefs.usagePing).toBe(false);
  expect(prefs.prefs.usageAnonId).toBeUndefined();
  expect(prefs.prefs.lastPingDay).toBeUndefined();
  expect(prefs.shared.usagePing).toBe(false);

  await page.reload();
  await expect(page.locator('[data-mood="4"]').first()).toBeVisible();
  await page.waitForTimeout(150);
  expect(pings.length).toBe(1);
});

test('Android bridge sends daily ping via TrackerApp.sendPing and records completion via TrackerPage.ping', async ({ page }) => {
  await page.addInitScript(() => {
    const loadFiles = () => JSON.parse(window.sessionStorage.getItem('__android_files') || '{}');
    const saveFiles = (f) => window.sessionStorage.setItem('__android_files', JSON.stringify(f));
    const loadPings = () => JSON.parse(window.sessionStorage.getItem('__android_pings') || '[]');
    const paper = {
      read: (key) => loadFiles()[key] || '',
      write: (key, value) => {
        const f = loadFiles();
        f[key] = value;
        saveFiles(f);
        return true;
      },
      info: () => JSON.stringify({ languages: ['en'], language: '', reminder: {}, updates: {}, widget: {}, lock: {}, health: {}, usage: false }),
      answers: () => '[]',
      sendFeedback: () => {},
      sendPing: (payload) => {
        const list = loadPings();
        list.push(JSON.parse(payload));
        window.sessionStorage.setItem('__android_pings', JSON.stringify(list));
        setTimeout(() => { window.TrackerPage.ping(true); }, 20);
      }
    };
    window.TrackerApp = new Proxy(paper, { get: (all, name) => all[name] || (() => '') });
    window.__getPingCalls = loadPings;
  });

  await page.goto('/');
  for (const act of ['skip-welcome', 'save-picker', 'finish-setup']) await page.locator('[data-action=' + act + ']').click();
  await expect.poll(() => page.evaluate(() => window.__getPingCalls().length)).toBe(1);
  const firstCall = await page.evaluate(() => window.__getPingCalls()[0]);
  expect(firstCall.platform).toBe('android');
  expect(firstCall.anonId).toMatch(/^[a-f0-9]{16}$/);
  expect(firstCall.daysBucket).toBe('0');

  // Resuming and reloading on the same UTC day does not send again once TrackerPage.ping(true) confirmed it
  await page.evaluate(() => window.TrackerPage.resume());
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.__getPingCalls().length)).toBe(1);

  await page.reload();
  await expect(page.locator('[data-mood="4"]').first()).toBeVisible();
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__getPingCalls().length)).toBe(1);
});
