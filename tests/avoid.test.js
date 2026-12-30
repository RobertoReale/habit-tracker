'use strict';

/** Habits to avoid, where the good answer is ✗, and the goals of the numbers. */

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var analytics = require('../src/core/analytics.js');
var exporter = require('../src/core/export.js');
var seed = require('../src/data/seed.js');
var Sync = require('../src/core/sync.js');


function item(id, more) {
  return Object.assign({
    item_id: id, name: id, block: 'habits', group: '', input_type: 'boolean', active: true, order: 1, weekly_goal: '',
    polarity: 'positive', parent_id: '', created_at: '', archived_at: '', daily_goal: '', paused: ''
  }, more);
}

function avoid(more) {
  return item('a', Object.assign({ polarity: 'negative' }, more));
}

/** One day per letter: x avoided, o it happened, . logged without an answer. */
function days(pattern) {
  var core = [];
  var log = [];
  pattern.split('').forEach(function (c, i) {
    var d = analytics.addDays('2026-02-02', i); // a Monday
    core.push({ date: d, mood: c === 'o' ? 2 : 4 });
    if (c !== '.') log.push({ date: d, item_id: 'a', value: c === 'x' ? -1 : 1 });
  });
  var maps = analytics.buildMaps(core, log);
  return { dates: core.map(function (c) { return c.date; }), last: core[core.length - 1].date, coreMap: maps.coreMap, logMap: maps.logMap };
}

function activity(pattern, more) {
  var d = days(pattern);
  var res = analytics.computeActivitiesGoalsAndStreaks(d.dates, d.last, [avoid(more)], d.coreMap, d.logMap, false);
  return Object.assign({ goal: res.goals[0] }, res.activities[0]);
}

test('To avoid: only a habit can be, and its good answer is ✗', function () {
  assert.ok(analytics.isAvoid(avoid()));
  assert.ok(!analytics.isAvoid(item('b')));
  assert.ok(!analytics.isAvoid(item('s', { block: 'symptoms', polarity: 'negative' })));
  assert.deepEqual([-1, 0, 1].map(function (v) { return analytics.isGood(avoid(), v); }), [true, false, false]);
  assert.deepEqual([-1, 0, 1].map(function (v) { return analytics.isGood(item('b'), v); }), [false, false, true]);
});

test('To avoid: the days without count from the last time, and a day without an answer does not start over', function () {
  var without = function (pattern) {
    var d = days(pattern);
    return analytics.daysWithout('a', d.last, d.logMap);
  };
  assert.equal(without('xxoxx.x'), 3);
  assert.equal(without('xxo'), 0);
  assert.equal(without('...'), 0);
  assert.equal(without('xxx'), 3);
  var d = days('xxoxx');
  assert.equal(analytics.daysWithout('a', d.dates[1], d.logMap), 2, 'on a day in the past, what came later does not count');
});

test('To avoid: the statistics reward the days without it', function () {
  var res = activity('xxoxxx.x');
  assert.deepEqual([res.count, res.slips, res.pct, res.currentStreak, res.maxStreak], [6, 1, 86, 4, 4]);
  assert.equal(activity('x'.repeat(30)).strength, 80);
  assert.equal(activity('o'.repeat(30)).strength, 0);
  assert.equal(activity('x'.repeat(30) + '....').strength, 80, 'a day without an answer changes nothing');
  assert.ok(activity('x'.repeat(30) + 'ox').strength > 74, 'one slip costs little');
});

test('To avoid: a weekly goal is a limit', function () {
  assert.equal(activity('xoxoxxx', { weekly_goal: 2 }).goal.achieved, true);
  assert.equal(activity('xoxooxx', { weekly_goal: 2 }).goal.achieved, false);
  assert.equal(activity('xxxxxxx', { weekly_goal: 2 }).goal.achieved, true, 'never is within the limit');
  assert.ok(activity('xoxoxxx'.repeat(5), { weekly_goal: 2 }).strength > 80);
  assert.ok(activity('xoxoxxx'.repeat(5)).strength < 80);
});

test('To avoid: the week says how many days, and does not list it among the habits done', function () {
  var d = days('xoxx.xx');
  var week = analytics.computeWeeklyReport('2026-02-02', [avoid(), item('b')], d.coreMap, d.logMap, false);
  assert.deepEqual(week.avoided, [{ item_id: 'a', name: 'a', count: 5, answered: 6 }]);
  assert.ok(week.topHabits.every(function (h) { return h.item_id !== 'a'; }));
  assert.equal(week.tracksSymptoms, false);
});

test('To avoid: a day without an answer is not a day without it', function () {
  // Happened on the bad days; the others have no answer, so there is nothing to compare.
  var compare = function (pattern) {
    var d = days(pattern);
    return analytics.computeImpacts({
      dates: d.dates, factorCategory: 'habits', outcomeTarget: 'mood', lagDays: 0, configItems: [avoid()], coreMap: d.coreMap, logMap: d.logMap
    }).factors;
  };
  assert.equal(compare('o.'.repeat(15)).length, 0);
  var found = compare('ox'.repeat(15));
  assert.equal(found.length, 1);
});

test('To avoid: the export leaves the days without an answer empty and explains the column', function () {
  var d = days('xo.');
  var what = { dates: d.dates, configItems: [avoid()], coreMap: d.coreMap, logMap: d.logMap, includeHidden: false, symptoms: true, notes: true };
  var table = exporter.dayTable(what);
  var at = table.columns.findIndex(function (c) { return c.key === 'a'; });
  assert.deepEqual(table.rows.map(function (r) { return r[at]; }), [0, 1, '']);
  var text = JSON.stringify(exporter.sheetsOf(what, 'x', '2026-02-10'));
  assert.ok(text.indexOf('Habit to avoid') !== -1);
});

test('Numbers: a goal of the day is something to reach or a limit', function () {
  var steps = item('met_steps', { block: 'metrics', input_type: 'number', daily_goal: 8 });
  var coffee = item('met_coffee', { block: 'metrics', input_type: 'number', daily_goal: 2, polarity: 'negative' });
  assert.deepEqual(analytics.dailyGoal(steps), { value: 8, atLeast: true });
  assert.deepEqual([7.9, 8, 12, ''].map(function (v) { return analytics.meetsGoal(steps, v); }), [false, true, true, null]);
  assert.deepEqual([0, 2, 3].map(function (v) { return analytics.meetsGoal(coffee, v); }), [true, true, false]);
  assert.equal(analytics.dailyGoal(item('met_steps', { block: 'metrics', input_type: 'number' })), null);
  assert.equal(analytics.dailyGoal(item('b', { daily_goal: 3 })), null, 'a habit has none');
  var log = { '2026-02-02': { met_steps: 5 }, '2026-02-03': { met_steps: 9 }, '2026-02-04': { met_steps: 8 } };
  var row = analytics.computeNumbersReport(Object.keys(log), [], [steps], {}, log, false).rows[0];
  assert.deepEqual([row.goalDays, row.count], [2, 3]);
});

test('Numbers: a zero that was written counts, a day without an answer does not', function () {
  var coffee = item('met_coffee', { block: 'metrics', input_type: 'number', daily_goal: 2, polarity: 'negative' });
  assert.deepEqual(['', 0, 3].map(analytics.numberToLog), [0, -1, 3]);
  assert.deepEqual([undefined, 0, -1, 3].map(analytics.loggedNumber), [null, null, 0, 3]);
  var dates = ['2026-02-02', '2026-02-03', '2026-02-04', '2026-02-05'];
  var log = { '2026-02-02': { met_coffee: -1 }, '2026-02-03': { met_coffee: 4 }, '2026-02-04': { met_coffee: 2 } };
  var row = analytics.computeNumbersReport(dates, [], [coffee], {}, log, false).rows[0];
  assert.deepEqual([row.count, row.avg, row.min, row.goalDays], [3, 2, 0, 2]);
  assert.equal(analytics.isCheckinDay('2026-02-02', {}, log), true);
  var table = exporter.dayTable({ dates: dates, configItems: [coffee], coreMap: {}, logMap: log, includeHidden: false, symptoms: true, notes: true });
  var at = table.columns.findIndex(function (c) { return c.key === 'met_coffee'; });
  assert.deepEqual(table.rows.map(function (r) { return r[at]; }), [0, 4, 2]);
  var back = analytics.normalizeBackup({ configItems: [coffee], dailyCore: [], dailyLog: [{ date: dates[0], item_id: 'met_coffee', value: -1 }] });
  assert.equal(back.data.dailyLog[0].value, -1);
});

test('A goal of the day is kept by a backup, and a wrong one is dropped', function () {
  var goalAfter = function (goal) {
    return analytics.normalizeBackup({
      configItems: [item('met_steps', { block: 'metrics', input_type: 'number', daily_goal: goal })],
      dailyCore: [{ date: '2026-02-02', mood: 3 }], dailyLog: []
    }).data.configItems[0].daily_goal;
  };
  assert.equal(goalAfter(8.5), 8.5);
  assert.equal(goalAfter('many'), '');
  assert.equal(goalAfter(-1), '');
  assert.equal(goalAfter(undefined), '');
});

test('Updating the app is not a change to the list: a device that is behind does not win over another', function () {
  var old = item('b');
  delete old.daily_goal;
  delete old.paused;
  var db = function (v) { return { configItems: [v], dailyCore: [], dailyLog: [] }; };
  var before = Sync.stamp({}, Sync.flatten(db(old)), 5000);
  var after = Sync.stamp(before, Sync.flatten(db(item('b'))), 9000);
  assert.deepEqual(after['item|b'], before['item|b']);
  var changed = Sync.stamp(before, Sync.flatten(db(item('b', { daily_goal: 3 }))), 9000);
  assert.equal(changed['item|b'][0], 9000);
  assert.equal(Sync.inflate(changed).configItems[0].daily_goal, 3);
});


test('The ready-made things to avoid exist and are such', function () {
  var ideas = seed.withSuggestions([]).filter(analytics.isAvoid).map(function (v) { return v.item_id; });
  assert.ok(ideas.length >= 3);
  var set = seed.STARTER_SETS.filter(function (s) { return s.key === 'less'; })[0];
  assert.ok(set.ids.every(function (id) { return ideas.indexOf(id) !== -1; }));
});

test('The phone app reads what the page sends', function () {
  // The names of the fields are written twice, in the page and in the Java of the app.
  var page = require('../scripts/build.js').appJs();
  var app = ['Today', 'PageBridge', 'TrackerActivity'].map(function (f) {
    return fs.readFileSync(path.join(__dirname, '../android/java/io/github/habittracker/' + f + '.java'), 'utf8');
  }).join('\n');
  assert.ok(/avoid: true/.test(page) && /optBoolean\("avoid"\)/.test(app));
  assert.ok(/phone\.setLock\(/.test(page) && /public void setLock\(boolean/.test(app));
  assert.ok(/info\.lock/.test(page) && /put\("lock"/.test(app));
  assert.ok(/phone\.sendFeedback\(/.test(page) && /public void sendFeedback\(String/.test(app));
  assert.ok(/feedback:\s*onPhoneFeedback/.test(page));
});

test('No native browser window.alert or window.confirm remains in app UI, and Italian avoided wording is gender-neutral', function () {
  var page = require('../scripts/build.js').appJs();
  assert.equal(/window\.(alert|confirm)\s*\(/.test(page), false);
  var it = require('../src/i18n/it.js');
  assert.equal(it.avoided, 'non è successo');
  assert.equal(it['Never: I want to avoid it'], 'Mai: voglio evitare');
  assert.equal(it['{name} (avoided)'], '{name} (senza)');
  var itXml = fs.readFileSync(path.join(__dirname, '../android/res/values-it/values.xml'), 'utf8');
  assert.ok(itXml.indexOf('>Non è successo<') !== -1);
  assert.ok(itXml.indexOf('>non è successo<') !== -1);
});

test('In the sample data today is still open for the thing to avoid, whatever day it is: the tour asks to try it', function () {
  for (var d = 1; d <= 28; d++) {
    var day = '2027-02-' + String(d).padStart(2, '0');
    var log = seed.generateDemoDataset(day, 60).dailyLog.filter(function (r) { return r.item_id === 'hab_junk'; });
    assert.equal(log.length, 59);
    assert.ok(log.every(function (r) { return r.date !== day; }));
  }
});
