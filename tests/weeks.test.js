/** Goals of some days a week: the weeks in a row in which they were kept. */
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/core/analytics.js');
const I18n = require('../src/core/i18n.js');

const MONDAY = '2026-11-02'; // the first of the weeks below
const week = (n) => A.addDays(MONDAY, 7 * n);

function habit(goal, more) {
  return Object.assign({
    item_id: 'h', name: 'Run', block: 'habits', group: '', input_type: 'boolean', active: true, order: 1, weekly_goal: goal,
    polarity: 'positive', parent_id: '', created_at: '', archived_at: '', daily_goal: '', paused: ''
  }, more);
}

/** A week each, seven characters from Monday: v done, x not done, anything else no answer. */
function logOf(weeks, monday) {
  const log = {};
  weeks.forEach((text, w) => [...text].forEach((c, i) => {
    if (c === 'v' || c === 'x') log[A.addDays(monday || MONDAY, 7 * w + i)] = { h: c === 'v' ? 1 : -1 };
  }));
  return log;
}

function rowOf(item, log, today) {
  const row = A.weeksInARow(item, Object.keys(log).sort(), today, log, A.buildTrackedTest([item], log));
  return [row.current, row.best];
}

const activity = (item, log, today) => A.computeActivitiesGoalsAndStreaks(Object.keys(log).sort(), today, [item], {}, log, true).activities[0];
const row = (a) => [a.streakUnit, a.currentStreak, a.maxStreak];

afterEach(() => {
  A.setDayEnd(3);
  I18n.setLanguage('en');
});

test('a week counts when the goal is kept, whatever the goal, the days and the day of today', () => {
  for (let goal = 1; goal <= 6; goal++) {
    for (let done = 0; done <= 7; done++) {
      for (const text of ['v'.repeat(done).padEnd(7, 'x'), 'v'.repeat(done).padStart(7, '-')]) {
        const log = logOf(['vvvvvvv', text, 'vvvvvvv']);
        const kept = done >= goal;
        assert.deepEqual(rowOf(habit(goal), log, A.addDays(week(3), -1)), kept ? [3, 3] : [1, 1], goal + ' ' + text);
      }
    }
    for (let today = 0; today < 7; today++) { // two weeks kept, then the one of today up to that day
      const log = logOf(['vvvvvvv', 'vvvvvvv', 'v'.repeat(today)]);
      for (const answer of ['', 'v', 'x']) {
        const now = Object.assign({}, log, logOf([''.padEnd(today, '-') + answer], week(2)));
        const days = today + (answer === 'v' ? 1 : 0);
        assert.deepEqual(rowOf(habit(goal), now, A.addDays(week(2), today)), days >= goal ? [3, 3] : [2, 2], goal + ', day ' + today + ' ' + answer);
      }
    }
  }
});

test('this week breaks nothing even when it is too late, and does once it is over', () => {
  const log = logOf(['vvv----', 'vvv----', 'xxxxxx-']);
  assert.deepEqual(rowOf(habit(3), log, A.addDays(week(3), -1)), [2, 2]);
  assert.deepEqual(rowOf(habit(3), log, week(3)), [0, 2]);
});

test('a week with nothing breaks the row, and the best one stays', () => {
  const log = logOf(['vvv----', 'vvv----', 'vvv----', '-------', 'vvv----']);
  assert.deepEqual(rowOf(habit(3), log, week(5)), [1, 3]);
  assert.deepEqual(rowOf(habit(3), log, week(6)), [0, 3], 'also when it is the last one');
  assert.deepEqual(rowOf(habit(3), {}, week(6)), [0, 0]);
  assert.deepEqual(rowOf(habit(3), logOf(['xxxxxxx']), week(6)), [0, 0]);
});

test('the week belongs to Monday until three in the night', () => {
  const log = logOf(['vvv----', 'vv-----']);
  const at = (h) => rowOf(habit(3), log, A.dayOf(new Date(2026, 10, 16, h, 0)));
  assert.deepEqual(at(2), [1, 1], 'two in the night of Monday is still Sunday');
  assert.deepEqual(at(3), [0, 1]);
  A.setDayEnd(0);
  assert.deepEqual(at(2), [0, 1]);
});

test('weeks go on from one year to the next, and when the clocks change', () => {
  const across = logOf(['v--v---', '---v-v-', 'v-----v'], '2026-12-21'); // the second one goes from December 28 to January 3
  assert.deepEqual(rowOf(habit(2), across, '2027-01-10'), [3, 3]);
  assert.deepEqual(rowOf(habit(2), logOf(Array(60).fill('v-----v'), '2026-01-05'), '2027-02-28'), [60, 60]);
});

test('a pause holds the row only when its days could have made the difference', () => {
  const log = logOf(['vvv----', 'v------', 'vvv----']);
  const paused = (from, to) => rowOf(habit(3, { paused: A.addDays(week(1), from) + '/' + A.addDays(week(1), to) }), log, week(3));
  assert.deepEqual(paused(1, 1), [1, 1], 'one day more would have made two');
  assert.deepEqual(paused(1, 2), [2, 2]);
  assert.deepEqual(paused(0, 6), [2, 2], 'a day done in a pause counts as done, not twice');
  assert.deepEqual(paused(0, 1), [1, 1]);
  const kept = logOf(['vvv----', 'vvv----', 'vvv----']);
  assert.deepEqual(rowOf(habit(3, { paused: week(1) + '/' + A.addDays(week(1), 6) }), kept, week(3)), [3, 3], 'done all the same');
  const refused = logOf(['vvv----', 'vxx----', 'vvv----']);
  assert.deepEqual(rowOf(habit(3, { paused: A.addDays(week(1), 1) + '/' + A.addDays(week(1), 2) }), refused, week(3)), [2, 2], 'not even a ✗ counts in a pause');
  const long = logOf(['vvv----', '-------', '-------', '-------', 'vvv----']);
  assert.deepEqual(rowOf(habit(3, { paused: week(1) + '/' + A.addDays(week(4), -1) }), long, week(5)), [2, 2]);
  assert.deepEqual(rowOf(habit(3, { paused: week(1) + '/' }), logOf(['vvv----']), week(9)), [1, 1], 'one still going on');
});

test('the week it was created in, and those it was hidden in', () => {
  const log = logOf(['----vv-', 'vvv----']);
  const born = (day) => rowOf(habit(3, { created_at: A.addDays(MONDAY, day) + 'T10:00:00.000Z' }), log, week(2));
  assert.deepEqual([born(4), born(0)], [[1, 1], [1, 1]], 'nothing comes before it, so there is no row to break');
  const late = logOf(['vvv----', '-----v-', 'vvv----']);
  const hidden = (day) => rowOf(habit(3, { active: false, archived_at: A.addDays(week(1), day) + 'T10:00:00.000Z' }), logOf(['vvv----', 'v------']), A.addDays(week(1), 30 + day));
  assert.deepEqual([hidden(4), hidden(5)], [[1, 1], [0, 1]], 'two days hidden could have made three, one could not');
  assert.deepEqual(rowOf(habit(3, { paused: A.addDays(MONDAY, 5) + '/' + A.addDays(week(1), 4) }), late, week(3)), [2, 2], 'back from hidden: those days are a pause');
  assert.deepEqual(rowOf(habit(3, { created_at: MONDAY + 'T10:00:00.000Z' }), logOf(['v------', 'vvv----', 'v------'], A.addDays(MONDAY, -14)), week(1)), [0, 1], 'imported days from before it was created');
});

test('the row says its unit, in the habits and in the summary of the item', () => {
  const log = logOf(['vvv----', 'vvv----', 'vvv----']);
  const item = habit(3);
  assert.deepEqual(row(activity(item, log, week(3))), ['weeks', 3, 3]);
  assert.deepEqual(row(A.computeItemSummary(item, [], week(3), {}, log, A.buildTrackedTest([item], log))), ['weeks', 3, 3]);
});

test('every day, no goal and a habit to avoid still count the days', () => {
  const log = logOf(['vvvvvvv', 'vvvvxvv', 'v------']);
  for (const goal of ['', 0, 7]) assert.deepEqual(row(activity(habit(goal), log, week(2))), ['days', 3, 11], 'goal ' + goal);
  const no = logOf(['xxxxxxx', 'xxvxxxx', 'x------']);
  for (const goal of ['', 2]) assert.deepEqual(row(activity(habit(goal, { polarity: 'negative' }), no, week(2))), ['days', 5, 9], 'at most ' + goal);
});

test('the report to print says weeks or days for each row', () => {
  require('../src/ui/charts.js');
  const exporter = require('../src/ui/exporter.js');
  require('../src/i18n/it.js');
  const log = logOf(['vvv----', 'vvv----']);
  const html = (items) => {
    Object.keys(log).forEach((d) => { log[d].b = 1; });
    return exporter.reportHtml({
      dates: Object.keys(log).sort(), period: '', today: week(2), configItems: items, coreMap: {}, logMap: log, detailMap: {}, includeHidden: false,
      symptoms: false, notes: false, compact: false, mode: 'line', highlight: null, focus: null, wholeYears: false
    });
  };
  const items = [habit(3), habit('', { item_id: 'b', name: 'Read' })];
  const rows = (page) => page.match(/<tbody>.*?<\/tbody>/)[0].split('</tr>').map((r) => r.replace(/<[^>]+>/g, ' ').trim().split(/\s{2,}/)).filter((r) => r[1])
    .map((r) => [r[0], r[r.length - 1]]).sort();
  assert.deepEqual(rows(html(items)), [['Read', '3 days'], ['Run', '2 weeks']]);
  assert.match(html(items), /<th>Longest row<\/th>/);
  assert.match(html(items), /the longest row is in weeks/);
  assert.doesNotMatch(html(items.slice(1)), /weeks/);
  I18n.setLanguage('it');
  assert.deepEqual(rows(html(items)), [['Read', '3 giorni'], ['Run', '2 settimane']]);
});

/** The days left said in Today, for the week of `text` (as in logOf) seen from that day of it, 0 for Monday. */
function leftOf(item, text, day) {
  const log = logOf([text]);
  return A.goalDaysLeft(item, A.addDays(MONDAY, day), log, A.buildTrackedTest([item], log));
}

test('the days left are said when they are all needed, for every goal and every day', () => {
  for (let goal = 1; goal <= 6; goal++) {
    for (let day = 0; day < 7; day++) {
      for (let before = 0; before <= day; before++) {
        for (const answer of ['-', 'v', 'x']) {
          const done = before + (answer === 'v' ? 1 : 0);
          const usable = 6 - day + (answer === '-' ? 1 : 0);
          const need = goal - done;
          const text = 'v'.repeat(before).padEnd(day, 'x') + answer;
          assert.equal(leftOf(habit(goal), text, day), need === usable && need >= 1 && need <= 3 ? need : 0, goal + ' ' + text);
        }
      }
    }
  }
});

test('the days left, one case at a time', () => {
  assert.equal(leftOf(habit(3), 'v----', 5), 2, 'Saturday, both days are needed');
  assert.equal(leftOf(habit(3), 'v----', 4), 0, 'on Friday there is still one to skip');
  assert.equal(leftOf(habit(3), 'v----v', 5), 1);
  assert.equal(leftOf(habit(3), 'v----x', 5), 0, 'too late');
  assert.equal(leftOf(habit(6), 'xv', 1), 0, 'five are too many to say');
  assert.equal(leftOf(habit(3), 'vvv', 6), 0, 'reached');
  for (const goal of ['', 0, 7]) assert.equal(leftOf(habit(goal), '------', 6), 0, 'goal ' + goal);
  assert.equal(leftOf(habit(1, { polarity: 'negative' }), '------', 6), 0, 'to avoid');
});

test('the days left at two in the night of Monday, and across the end of the year', () => {
  const log = logOf(['v---v--'], '2026-12-28');
  const at = (date) => A.goalDaysLeft(habit(3), A.dayOf(date), log, A.buildTrackedTest([habit(3)], log));
  assert.equal(at(new Date(2027, 0, 3, 12, 0)), 1);
  assert.equal(at(new Date(2027, 0, 4, 2, 0)), 1, 'still Sunday');
  assert.equal(at(new Date(2027, 0, 4, 3, 0)), 0, 'a new week');
});

test('the days left with a pause, in the week it was created in and when it is hidden', () => {
  const day = (n) => A.addDays(MONDAY, n);
  assert.equal(leftOf(habit(3, { paused: day(5) + '/' }), 'v', 5), 0, 'on pause today');
  assert.equal(leftOf(habit(3, { paused: day(6) + '/' + day(6) }), 'v', 4), 2, 'on Friday, with Sunday on pause, two are all those left');
  assert.equal(leftOf(habit(4, { paused: day(6) + '/' + day(6) }), 'v', 4), 0, 'too late already');
  assert.equal(leftOf(habit(5, { paused: day(1) + '/' + day(1) }), 'v-v--', 4), 3, 'a day of pause is not enough to save this week');
  assert.equal(leftOf(habit(3, { paused: day(1) + '/' + day(3) }), 'v', 5), 0, 'three are');
  assert.equal(leftOf(habit(3, { created_at: day(4) + 'T10:00:00.000Z' }), '', 4), 0, 'created on Friday');
  assert.equal(leftOf(habit(5, { created_at: day(1) + 'T10:00:00.000Z' }), '-vv', 4), 3, 'on Tuesday');
  assert.equal(leftOf(habit(3, { active: false, archived_at: day(3) + 'T10:00:00.000Z' }), 'v', 5), 0, 'hidden');
});
