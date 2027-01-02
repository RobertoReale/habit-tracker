/** Pauses, goals with days of rest, and the hour when the day ends. */
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/core/analytics.js');
const Sync = require('../src/core/sync.js');

const LAST = '2026-12-20'; // a Sunday
const DAYS = A.listDatesBetween('2026-10-05', LAST); // eleven whole weeks

function habit(more) {
  return Object.assign({
    item_id: 'h', name: 'Run', block: 'habits', group: '', input_type: 'boolean', active: true, order: 1, weekly_goal: '',
    polarity: 'positive', parent_id: '', created_at: '', archived_at: '', daily_goal: '', paused: ''
  }, more);
}

/** `answer(date, index)`: 1 done, -1 not done, 0 nothing. The mood is there every day. */
function report(item, answer, dates) {
  const core = {};
  const log = {};
  DAYS.forEach((d, i) => {
    core[d] = { date: d, mood: 4 };
    log[d] = answer(d, i) ? { h: answer(d, i) } : {};
  });
  return A.computeActivitiesGoalsAndStreaks(dates || DAYS, LAST, [item], core, log, false).activities[0];
}

const isIll = (d) => d >= '2026-12-07';
const weekday = (d) => A.getWeekdayIndexMondayFirst(d);

afterEach(() => A.setDayEnd(3));

test('two weeks of illness take away nothing, if they are a pause', () => {
  const well = report(habit(), () => 1);
  const ill = report(habit(), (d) => (isIll(d) ? 0 : 1));
  assert.deepEqual([ill.currentStreak, ill.pct < 85, ill.strength < 60], [0, true, true], 'without a pause they weigh');
  for (const answer of [0, -1]) { // also when ✗ was put there before thinking of a pause
    for (const paused of ['2026-12-07/', '2026-12-07/2026-12-20']) {
      const kept = report(habit({ paused }), (d) => (isIll(d) ? answer : 1));
      assert.deepEqual([kept.currentStreak, kept.maxStreak, kept.pct], [63, 63, 100]);
      assert.ok(well.strength - kept.strength <= 3, 'strength ' + kept.strength);
    }
  }
});

test('what is done during a pause counts, and the days in a row go on after it', () => {
  const item = habit({ paused: '2026-11-02/2026-11-08' });
  const after = report(item, (d) => (d >= '2026-11-02' && d <= '2026-11-08' ? 0 : 1));
  assert.deepEqual([after.currentStreak, after.maxStreak], [70, 70]);
  assert.equal(report(item, (d) => (d >= '2026-11-02' && d <= '2026-11-08' && d !== '2026-11-04' ? 0 : 1)).currentStreak, 71);
  assert.equal(report(item, (d) => (d >= '2026-11-02' && d <= '2026-11-09' ? 0 : 1)).currentStreak, 41, 'a day missed right after it breaks them');
});

test('a goal of three times a week, always reached, is 100%', () => {
  const three = (d) => ([0, 2, 4].includes(weekday(d)) ? 1 : -1);
  assert.equal(report(habit({ weekly_goal: 3 }), three).pct, 100);
  for (let n = 1; n <= 40; n++) assert.equal(report(habit({ weekly_goal: 3 }), (d) => (weekday(d) % 2 === 0 && weekday(d) < 6 ? 1 : -1), DAYS.slice(-n - 2, -2)).pct, 100, n + ' days, up to a Friday');
  assert.equal(report(habit(), three).pct, 43, 'without a goal it is the share of the days');
  assert.equal(report(habit({ weekly_goal: 3 }), (d) => (weekday(d) === 0 ? 1 : -1)).pct, 33);
  assert.equal(report(habit({ weekly_goal: 7 }), (d) => (weekday(d) < 6 ? 1 : -1)).pct, 86);
  assert.equal(report(habit({ weekly_goal: 3 }), () => 0).pct, 0);
});

test('something allowed twice a week, kept within it, is 100%', () => {
  const item = habit({ polarity: 'negative', weekly_goal: 2 });
  assert.equal(report(item, (d) => (weekday(d) > 4 ? 1 : -1)).pct, 100);
  assert.equal(report(item, () => 1).pct, 29);
  assert.equal(report(Object.assign({}, item, { weekly_goal: '' }), (d) => (weekday(d) > 4 ? 1 : -1)).pct, 71);
});

test('a pause does not pull down the strength of a weekly goal in the days after it', () => {
  const three = (d) => ([0, 2, 4].includes(weekday(d)) ? 1 : 0);
  const paused = '2026-11-30/2026-12-13';
  const kept = report(habit({ weekly_goal: 3, paused }), (d) => (d >= '2026-11-30' && d <= '2026-12-13' ? 0 : three(d)));
  assert.ok(report(habit({ weekly_goal: 3 }), three).strength - kept.strength <= 4, 'strength ' + kept.strength);
});

test('pauses are kept in order, together when they touch, and wrong ones are dropped', () => {
  const add = (paused, from, to) => A.addPause({ paused }, from, to);
  assert.equal(add('', '2026-12-10', ''), '2026-12-10/');
  assert.equal(add('2026-12-10/2026-12-12', '2026-12-01', '2026-12-03'), '2026-12-01/2026-12-03 2026-12-10/2026-12-12');
  assert.equal(add('2026-12-10/2026-12-12', '2026-12-13', '2026-12-15'), '2026-12-10/2026-12-15');
  assert.equal(add('2026-12-10/', '2026-12-12', '2026-12-15'), '2026-12-10/');
  assert.equal(add('2026-12-10/2026-12-12', '2026-12-05', ''), '2026-12-05/');
  assert.equal(A.pausesText(A.parsePauses('x 2026-12-10 2026-13-01/ 2026-12-09/2026-12-01 <b>/ 2026-12-20/2026-12-21/3')), '');
  assert.equal(A.endPause({ paused: '2026-12-01/2026-12-03 2026-12-10/' }, '2026-12-15'), '2026-12-01/2026-12-03 2026-12-10/2026-12-14');
  assert.equal(A.endPause({ paused: '2026-12-15/' }, '2026-12-15'), '', 'one that begins and ends today was never there');
  assert.equal(A.endPause({ paused: '2026-12-20/2026-12-25' }, '2026-12-15'), '2026-12-20/2026-12-25', 'a holiday still to come stays');
  assert.deepEqual([A.isPaused(habit({ paused: '2026-12-01/2026-12-03' }), '2026-12-03'), A.isPaused(habit({ paused: '2026-12-01/2026-12-03' }), '2026-12-04'), A.isPaused(null, '2026-12-04')], [true, false, false]);
});

test('a pause goes through a backup and to the other devices', () => {
  const db = (item) => ({ configItems: [item], dailyCore: [], dailyLog: [{ date: LAST, item_id: 'h', value: 1, updated_at: '' }] });
  assert.equal(A.normalizeBackup(db(habit({ paused: '2026-12-01/ junk' }))).data.configItems[0].paused, '2026-12-01/');
  const old = habit();
  delete old.paused;
  assert.equal(A.normalizeBackup(db(old)).data.configItems[0].paused, '');
  const before = Sync.stamp({}, Sync.flatten(db(habit())), 1000);
  const changed = Sync.stamp(before, Sync.flatten(db(habit({ paused: '2026-12-01/' }))), 9000);
  assert.equal(Sync.inflate(changed).configItems[0].paused, '2026-12-01/');
});

test('until the hour chosen it is still the day before', () => {
  const at = (h, m) => A.dayOf(new Date(2026, 11, 29, h, m));
  assert.deepEqual([at(0, 20), at(2, 59), at(3, 0), at(23, 50)], ['2026-12-28', '2026-12-28', '2026-12-29', '2026-12-29']);
  A.setDayEnd(0);
  assert.equal(at(0, 0), '2026-12-29');
  A.setDayEnd(5);
  assert.equal(at(4, 59), '2026-12-28');
  for (const wrong of [-1, 7, 2.5, '4', null, undefined]) {
    A.setDayEnd(wrong);
    assert.equal(A.getDayEnd(), 3);
  }
  assert.equal(A.dayOf(new Date(NaN)), '');
  assert.equal(A.dayOf(new Date(2027, 0, 1, 1, 0)), '2026-12-31');
});
