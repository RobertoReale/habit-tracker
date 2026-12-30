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
