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
