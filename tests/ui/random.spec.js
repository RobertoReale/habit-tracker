'use strict';

/**
 * Somebody who taps and types at random. No order of taps may break the page, leave broken words on the screen, or show
 * something different from what is kept. More of them, to look for faults: RANDOM_USERS=40 npx playwright test random
 */
const { test, expect, start, go, saved, restore, lastDays } = require('./page.js');

const USERS = Number(process.env.RANDOM_USERS || 2);
const FIRST = Number(process.env.RANDOM_FIRST || 1);
const STEPS = 220;

/** The same numbers for the same user, so a fault can be seen again. */
function dice(seed) {
  let a = seed * 2654435761 >>> 0;
  return () => {
    a = a + 0x6D2B79F5 >>> 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Taps or fills in one of the things on the screen, then checks for broken words. What leaves the page, or deletes everything, is left out. */
function step(args) {
  const NOT = /^(export-(save|share|json)|lock-open|cloud-|reset-|update-|damaged-|load-demo|tour-|restore-|stop-demo|set-language|feedback-send|pulse-send)/;
  const [tab, which, what, how] = args;
  if (tab) {
    const dlgCancel = document.querySelector('#dialog-root [data-action=dialog-cancel], #dialog-root [data-action=dialog-ok]');
    if (dlgCancel) dlgCancel.click();
    const close = document.querySelector('.modal-card [data-action=close-modal]') || document.querySelector('[data-action=cancel-picker]');
    if (close) close.click();
    document.querySelector('[data-nav=' + tab + ']').click();
  }
  const box = document.querySelector('#dialog-root .modal-card') || document.querySelector('#modal-root .modal-card') || document.body;
  const seen = [...box.querySelectorAll('button, select, input, textarea')].filter((el) => {
    const action = el.getAttribute('data-action') || '';
    return !el.disabled && el.offsetParent !== null && !NOT.test(action) && el.type !== 'file' && el.id !== 'pref-language' && el.id !== 'sync-status-btn';
  });
  const el = seen[Math.floor(which * seen.length)];
  let name = 'nothing';
  if (el) {
    name = (el.getAttribute('data-action') || el.id || el.name || el.className) + ' ' + (el.getAttribute('data-id') || el.getAttribute('data-date') || el.value || '');
    if (el.tagName === 'SELECT') {
      el.value = el.options[Math.floor(what * el.options.length)].value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.tagName === 'BUTTON' || /checkbox|radio/.test(el.type)) {
      el.click();
    } else {
      const texts = el.type === 'date' ? ['', '0002-01-01', '0202-12-28', TrackerAnalytics.addDays(TrackerAnalytics.todayYMD(), -Math.floor(how * 90)), '2999-01-01']
        : el.type === 'time' ? ['08:15', ''] : ['', '0', '7:30', '3', '2.2', '12', '-4', 'abc', '99999', 'A note & <b>more</b>', '   '];
      el.focus();
      el.value = texts[Math.floor(what * texts.length)];
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (el.form && el.form.id !== 'feedback-form' && how > 0.5 && el.form.requestSubmit) el.form.requestSubmit();
      else el.blur();
    }
  }
  const text = document.body.innerText + [...document.querySelectorAll('[aria-label], title')].map((node) => node.getAttribute('aria-label') || node.textContent).join('\n');
  const broken = /.{0,40}(undefined|NaN|\[object|Infinity|\bnull\b|\{\w+\}).{0,40}/.exec(text);
  return { name, broken: broken ? broken[0] : null };
}

/** Some of everything, on some of the last days. */
function invented(random, dates) {
  const types = { habits: ['boolean', 'boolean', 'scale_0_3', 'scale_0_10'], symptoms: ['boolean', 'scale_0_3', 'scale_0_10'], metrics: ['number', 'number', 'boolean'] };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const configItems = [];
  for (const block of Object.keys(types)) {
    for (let i = 0; i < 4; i++) {
      const input_type = pick(types[block]);
      configItems.push({
        item_id: block + i, name: block + ' ' + i, block, input_type, active: random() > 0.2, order: i + 1, polarity: pick(['positive', 'negative']),
        weekly_goal: block === 'habits' && random() > 0.5 ? 1 + Math.floor(random() * 7) : '', daily_goal: input_type === 'number' && random() > 0.5 ? 2 : '',
        parent_id: block === 'symptoms' && i > 1 ? 'symptoms0' : ''
      });
    }
  }
  configItems.push({ item_id: 'met_screen', name: 'Screen', block: 'metrics', input_type: pick(['number', 'boolean']), active: true, order: 9, polarity: 'negative', daily_goal: 2 });
  const often = random();
  const days = dates.filter(() => random() < often);
  const top = { boolean: 1, scale_0_3: 3, scale_0_10: 10, number: 9 };
  return {
    configItems,
    dailyCore: days.map((date) => ({
      date, mood: random() > 0.3 ? 1 + Math.floor(random() * 5) : '', sleep_hours: random() > 0.3 ? Math.round(random() * 48) / 4 : '',
      screen_hours: random() > 0.5 ? Math.round(random() * 20) / 4 : '', note: random() > 0.8 ? 'A note' : ''
    })),
    dailyLog: [].concat(...days.map((date) => configItems.filter((v) => v.item_id !== 'met_screen' && random() > 0.5).map((v) => ({
      date, item_id: v.item_id, value: v.block !== 'symptoms' && random() > 0.7 ? -1 : 1 + Math.floor(random() * top[v.input_type])
    }))))
  };
}

for (let user = FIRST; user < FIRST + USERS; user++) {
  test('A user who taps at random, number ' + user, async ({ page }) => {
    test.slow();
    const random = dice(user);
    await start(page);
    if (user % 4) await restore(page, invented(random, await lastDays(page, [3, 20, 120][user % 3])));
    await go(page, 'today');
    const done = [];
    const wrong = [];
    page.on('pageerror', (e) => wrong.push(String(e.stack || e)));
    for (let i = 0; i < STEPS; i++) {
      const tab = i % 12 === 0 ? ['today', 'month', 'stats', 'list', 'today', 'stats'][Math.floor(random() * 6)] : '';
      const res = await page.evaluate(step, [tab, random(), random(), random()]);
      done.push(tab + ' ' + res.name);
      expect([res.broken, wrong], done.slice(-8).join(' > ')).toEqual([null, []]);
    }

    // What is kept is clean, and opened again it is what was on the screen.
    await page.evaluate(() => {
      const dlg = document.querySelector('#dialog-root [data-action=dialog-cancel], #dialog-root [data-action=dialog-ok]');
      if (dlg) dlg.click();
      const close = document.querySelector('.modal-card [data-action=close-modal]') || document.querySelector('[data-action=cancel-picker]');
      if (close) close.click();
      document.querySelector('[data-nav=month]').click();
    });
    const kept = await saved(page);
    const clean = await page.evaluate((db) => {
      const plain = (list, keys) => list.map((x) => keys.map((k) => x[k]).join('|')).sort();
      const keys = [['item_id', 'name', 'block', 'input_type', 'active', 'weekly_goal', 'daily_goal', 'parent_id'], ['date', 'item_id', 'value']];
      const again = TrackerAnalytics.normalizeBackup(db).data;
      return [plain(db.configItems, keys[0]), plain(again.configItems, keys[0]), plain(db.dailyLog, keys[1]), plain(again.dailyLog, keys[1]),
        db.dailyCore.concat(db.dailyLog).filter((x) => x.date < '2000-01-01' || x.date > TrackerAnalytics.todayYMD()).length];
    }, kept);
    expect(clean[0], 'items, as cleaned by a backup').toEqual(clean[1]);
    expect(clean[2], 'days, as cleaned by a backup').toEqual(clean[3]);
    expect(clean[4], 'days that cannot be').toBe(0);
    const screen = async () => {
      await go(page, 'month');
      await page.locator('#grid-block-filter').selectOption('all');
      return page.locator('.grid-table').innerText();
    };
    await page.locator('[data-action=grid-current-month]').dispatchEvent('click'); // on a phone it hides when it is not needed
    if (await page.locator('#grid-show-hidden').count()) await page.locator('#grid-show-hidden').uncheck();
    const before = await screen();
    await page.reload();
    expect(await screen()).toBe(before);
  });
}
