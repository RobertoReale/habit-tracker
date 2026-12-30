'use strict';

/** The named options of a habit or symptom: when they count, what they are compared with, and how they leave the app. */

var test = require('node:test');
var assert = require('node:assert/strict');
var analytics = require('../src/core/analytics.js');
var exporter = require('../src/core/export.js');
require('../src/core/i18n.js');
require('../src/ui/charts.js');
var reports = require('../src/ui/exporter.js');

function item(id, more) {
  return Object.assign({
    item_id: id, name: id, block: 'habits', group: '', input_type: 'boolean', active: true, order: 1, weekly_goal: '',
    polarity: 'positive', parent_id: '', created_at: '', archived_at: '', daily_goal: '', paused: '', detail_mode: '', detail_prompt: ''
  }, more);
}

/** Exercise, with some options. */
function exercise(options, more) {
  return [item('ex', Object.assign({ name: 'Exercise' }, more))].concat(options.map(function (name, i) {
    return item(name.toLowerCase(), { name: name, parent_id: 'ex', order: i + 2 });
  }));
}

/**
 * One day for each entry, from 1 February 2026: { mood, ex: 1, weights: 1, text } gives the mood, the values, and the text
 * noted on the habit.
 */
function days(items, entries) {
  var core = [];
  var log = [];
  entries.forEach(function (e, i) {
    var d = analytics.addDays('2026-02-01', i);
    core.push({ date: d, mood: e.mood || '' });
    items.forEach(function (v) {
      if (e[v.item_id]) log.push(Object.assign({ date: d, item_id: v.item_id, value: e[v.item_id] }, v.item_id === 'ex' && e.text ? { detail: e.text } : {}));
    });
  });
  var maps = analytics.buildMaps(core, log, items);
  return Object.assign({ dates: core.map(function (c) { return c.date; }), last: core[core.length - 1].date, core: core, log: log, configItems: items }, maps);
}

/** What the report and the files are made from. */
function whatOf(d, more) {
  return Object.assign({
    dates: d.dates, period: 'February', today: d.last, configItems: d.configItems, coreMap: d.coreMap, logMap: d.logMap, detailMap: d.detailMap,
    includeHidden: false, symptoms: true, notes: true, compact: false, mode: 'line', highlight: null, focus: null, wholeYears: false
  }, more);
}

test('Options: the report to print says how often each one was chosen', function () {
  var d = days(exercise(['Running', 'Weights']), [{ mood: 4, ex: 1, running: 1 }, { mood: 3, ex: 1, weights: 1 }, { mood: 4, ex: 1, running: 1 }, { mood: 4, ex: 1, running: 1 }]);
  var html = reports.reportHtml(whatOf(d));
  assert.ok(html.indexOf('undefined') === -1);
  assert.match(html, /<td>Running<\/td><td>3<\/td><td>75%<\/td>/);
});

test('Options: one left behind on a day without its habit does not count, nor does it make the day look logged', function () {
  var items = exercise(['Running', 'Weights']);
  // Not done in the end, then cleared; the options were ticked elsewhere.
  var d = days(items, [{ ex: 1, running: 1 }, { ex: -1, running: 1 }, { running: 1 }]);
  assert.deepEqual(d.dates.map(function (x) { return analytics.isCheckinDay(x, d.coreMap, d.logMap); }), [true, true, false]);
  assert.deepEqual(analytics.datesWithData(d.coreMap, d.logMap), d.dates.slice(0, 2));
  assert.deepEqual(d.log.length, 5, 'what is saved stays as it is');

  // The report does the same with days that come straight from a file.
  var raw = analytics.buildMaps(d.core, d.log);
  var rep = analytics.computeItemDetailsReport('ex', d.dates, d.last, items, raw.coreMap, raw.logMap, raw.detailMap, false);
  assert.deepEqual([rep.children[0].totalCount, rep.children[0].periodCount, rep.children[0].weekCount, rep.children[0].lastDate], [1, 1, 0, d.dates[0]]);
  assert.deepEqual(rep.allEntries.map(function (e) { return e.date; }), [d.dates[0]]);

  // Without its habit in the list there is nothing it was left behind by.
  var alone = analytics.buildMaps([], [{ date: d.dates[0], item_id: 'running', value: 1 }], items.slice(1));
  assert.equal(alone.logMap[d.dates[0]].running, 1);
});

/** 40 days: every other one with Exercise and Headache, and then always with an option of each. Those days go better. */
function linked() {
  var items = exercise(['Running']).concat([
    item('head', { name: 'Headache', block: 'symptoms', polarity: 'negative' }),
    item('glare', { name: 'Glare', block: 'symptoms', polarity: 'negative', parent_id: 'head' }),
    item('tired', { name: 'Tiredness', block: 'symptoms', polarity: 'negative' }),
    item('late', { name: 'Late night', block: 'symptoms', polarity: 'negative', parent_id: 'tired' })
  ]);
  return days(items, Array.from({ length: 40 }, function (_, i) {
    var on = i % 4 < 2;
    var is = i % 2 ? 1 : 0;
    return { mood: on ? 5 : 2, ex: on ? 1 : -1, running: on ? 1 : 0, head: on ? 1 : 0, glare: on ? 1 : 0, tired: is, late: is };
  }));
}

test('Options: they are not compared with the days without their habit or symptom, whatever is looked at', function () {
  var d = linked();
  ['mood', 'symptom_index', 'tired', 'glare'].forEach(function (target) {
    [0, 1].forEach(function (lagDays) {
      var ids = analytics.computeImpacts({ dates: d.dates, outcomeTarget: target, lagDays: lagDays, configItems: d.configItems, coreMap: d.coreMap, logMap: d.logMap })
        .factors.map(function (f) { return f.id; });
      assert.ok(ids.indexOf('ex') !== -1, target);
      ['running', 'glare', 'late'].forEach(function (id) { assert.equal(ids.indexOf(id), -1, target + ' ' + lagDays + ' ' + id); });
    });
  });
});

test('Options: the report on a symptom looks at its own details, not at those of the others', function () {
  var d = linked();
  var rep = analytics.computeFocusReport('tired', d.dates, d.configItems, d.coreMap, d.logMap, false, d.last);
  var triggers = rep.triggerFactors.map(function (f) { return f.id; });
  assert.ok(triggers.indexOf('late') !== -1, 'its own');
  assert.equal(triggers.indexOf('glare'), -1);
  var helps = rep.protectiveFactors.map(function (f) { return f.id; });
  ['running', 'glare', 'late'].forEach(function (id) { assert.equal(helps.indexOf(id), -1, id); });

  var head = analytics.computeFocusReport('head', d.dates, d.configItems, d.coreMap, d.logMap, false, d.last);
  assert.ok(head.triggerFactors.some(function (f) { return f.id === 'glare' && f.isDetail && f.isClear; }));
});

/** The columns of the CSV by their title. */
function csvOf(d, more) {
  var rows = exporter.toCsv(whatOf(d, more)).slice(1).trim().split('\r\n').map(function (r) { return r.split(','); });
  return rows[0].reduce(function (all, title, i) {
    all[title] = rows.slice(1).map(function (r) { return r[i]; });
    return all;
  }, {});
}

test('Options: they follow the pause of what they belong to', function () {
  var d = days(exercise(['Running'], { paused: '2026-02-02/2026-02-03' }), [{ mood: 3, ex: 1, running: 1 }, { mood: 3 }, { mood: 3, ex: 1, running: 1 }, { mood: 3, ex: 1 }]);
  var wasTracked = analytics.buildTrackedTest(d.configItems, d.logMap);
  assert.deepEqual(d.dates.map(function (x) { return wasTracked('running', x); }), [true, false, true, true]);
});

test('Options: in the files 1 is chosen, 0 is another one or a text, and empty is a day that says nothing about them', function () {
  var entries = [
    { mood: 3, ex: 1, weights: 1 }, { mood: 3, ex: 1, running: 1 }, { mood: 3, ex: 1, text: 'In the park' }, { mood: 3, ex: 1 },
    { mood: 3, ex: -1 }, { mood: 3 }, { mood: 3 }
  ];
  // Something to avoid is the same: its options are not to be avoided, they say what it was.
  [{}, { polarity: 'negative' }].forEach(function (more) {
    var items = exercise(['Running', 'Weights'], Object.assign({ paused: '2026-02-07/2026-02-07' }, more));
    items.slice(1).forEach(function (v) { if (more.polarity) v.polarity = more.polarity; }); // as they were saved until now
    var d = days(items, entries);
    assert.deepEqual(csvOf(d)['Weights (Exercise)'], ['1', '0', '0', '', '', '', '']);
    assert.deepEqual(csvOf(d)['Running (Exercise)'], ['0', '1', '0', '', '', '', '']);
    // Without the notes nothing says that there was one.
    assert.deepEqual(csvOf(d, { notes: false })['Weights (Exercise)'], ['1', '0', '', '', '', '', '']);
  });

  // One that was not in the list yet was not left out.
  var late = exercise(['Running', 'Weights']);
  late[2].created_at = '2026-02-02T12:00:00.000Z';
  assert.deepEqual(csvOf(days(late, [{ ex: 1, running: 1 }, { ex: 1, running: 1 }, { ex: 1, weights: 1 }]))['Weights (Exercise)'], ['', '0', '1']);

  // Hidden options are not in the file, but a day with one of them says that the others were not chosen.
  var hidden = exercise(['Running', 'Weights']);
  hidden[1].active = false;
  assert.deepEqual(csvOf(days(hidden, [{ ex: 1, running: 1 }]))['Weights (Exercise)'], ['0']);
});

test('Options: the same name in two backups is one option, whatever its capitals, with the days of both', function () {
  function backup(items, log) {
    return analytics.normalizeBackup({ configItems: items, dailyCore: [], dailyLog: log.map(function (l) { return { date: '2026-02-0' + l[0], item_id: l[1], value: 1, detail: l[2] }; }) }).data;
  }
  var friends = item('fr', { name: 'Friends' });
  var mine = backup([friends, item('m1', { name: 'Anna', parent_id: 'fr', created_at: '2026-02-02T10:00:00.000Z' }), item('m2', { name: 'Bob', parent_id: 'fr' })],
    [[2, 'fr'], [2, 'm1'], [3, 'fr'], [3, 'm2']]);
  var other = backup([friends, item('o1', { name: ' anna', parent_id: 'fr', created_at: '2026-01-02T10:00:00.000Z' }), item('o2', { name: 'Carl', parent_id: 'fr' }),
    item('alone', { name: 'Anna' }), item('games', { name: 'Games' }), item('o3', { name: 'Bob', parent_id: 'games' })],
  [[1, 'fr'], [1, 'o1'], [2, 'fr'], [2, 'o1'], [3, 'fr'], [3, 'o1'], [4, 'fr'], [4, 'o2'], [4, 'alone'], [4, 'games'], [4, 'o3']]);
  var got = analytics.mergeBackups(mine, other);
  // Only under the same habit: another Bob and a habit with that name are something else.
  assert.deepEqual(got.configItems.map(function (v) { return v.item_id; }), ['fr', 'm1', 'm2', 'o2', 'alone', 'games', 'o3']);
  assert.equal(got.configItems[1].name, 'Anna');
  assert.equal(got.configItems[1].created_at, '2026-01-02T10:00:00.000Z');
  assert.deepEqual(got.dailyLog.filter(function (l) { return l.item_id !== 'fr'; }).map(function (l) { return l.date.slice(-1) + l.item_id; }).sort(),
    ['1m1', '2m1', '3m1', '3m2', '4alone', '4games', '4o2', '4o3']);
  // Putting them together again changes nothing.
  assert.deepEqual(analytics.mergeBackups(got, other), got);
});

test('Options: putting two backups together does not bring one to a day on which its habit was not done', function () {
  var items = exercise(['Running']);
  function backup(log) {
    return analytics.normalizeBackup({ configItems: items, dailyCore: [], dailyLog: log }).data;
  }
  var mine = backup([{ date: '2026-02-01', item_id: 'ex', value: -1 }]);
  var other = backup([
    { date: '2026-02-01', item_id: 'running', value: 1 }, { date: '2026-02-01', item_id: 'ex', value: 1 },
    { date: '2026-02-02', item_id: 'running', value: 1 }, { date: '2026-02-02', item_id: 'ex', value: 1 },
    { date: '2026-02-03', item_id: 'running', value: 1 }
  ]);
  var log = analytics.mergeBackups(mine, other).dailyLog.map(function (l) { return [l.date.slice(-1), l.item_id, l.value]; });
  assert.deepEqual(log.sort(), [['1', 'ex', -1], ['2', 'ex', 1], ['2', 'running', 1]]);
});
