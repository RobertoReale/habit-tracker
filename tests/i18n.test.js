'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var i18n = require('../src/core/i18n.js');
var italian = require('../src/i18n/it.js');
var seed = require('../src/data/seed.js');
var analytics = require('../src/core/analytics.js');

function read(file) {
  return fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
}

var LITERAL = "'((?:\\\\.|[^'\\\\])*)'";

/** Every text inside tr('…') and trn(n, '…', '…'), the labels of the template and the error messages. */
function textsInSources() {
  var texts = {};
  function add(raw, file) {
    texts[raw.replace(/\\(.)/g, '$1')] = file;
  }
  ['src/ui/app', 'src/ui/charts.js', 'src/core/analytics.js', 'src/ui/storage-adapter.js', 'src/core/sync.js', 'src/ui/cloud.js', 'src/ui/exporter.js', 'src/core/export.js'].forEach(function (file) {
    var code = file === 'src/ui/app' ? require('../scripts/build.js').appJs() : read(file);
    var m;
    var single = new RegExp('\\btr\\((?:[^\'()]*\\? )?' + LITERAL + '(?: : ' + LITERAL + ')?', 'g');
    while ((m = single.exec(code))) [m[1], m[2]].filter(Boolean).forEach(function (t) { add(t, file); });
    var plural = new RegExp('\\btrn\\([^\']*' + LITERAL + ', ' + LITERAL, 'g');
    while ((m = plural.exec(code))) [m[1], m[2]].forEach(function (t) { add(t, file); });
    var error = new RegExp('(?:error: |errors: \\[|fail\\(|failure\\(\'\', |new Error\\()' + LITERAL, 'g');
    var tour = new RegExp('(?:, title|\\btext): ' + LITERAL, 'g');
    while ((m = tour.exec(code))) add(m[1], file);
    while ((m = error.exec(code))) if (/[A-Z].*\.$/.test(m[1])) add(m[1], file);
  });
  read('src/ui/template.html').replace(/data-tr(?:-label)?="([^"]+)"/g, function (_, t) { add(t, 'template.html'); });
  return texts;
}

test('Every text of the page has an Italian translation', function () {
  var texts = textsInSources();
  assert.ok(Object.keys(texts).length > 350, 'the search still finds the texts');
  var labels = [].concat(
    analytics.MONTH_NAMES,
    analytics.WEEKDAY_SHORT,
    seed.MOOD_LEVELS.map(function (m) { return m.label; }),
    seed.TIMES_OF_DAY.map(function (t) { return t.label; }),
    seed.SCALE_0_3_LABELS.negative,
    seed.GROUPS.habits.map(function (g) { return g.label; }),
    seed.STARTER_SETS.map(function (s) { return s.label; }),
    seed.withSuggestions([]).map(function (v) { return v.name; }),
    seed.generateDemoDataset('2026-12-23', 60).dailyCore.map(function (c) { return c.note || c.symptom_context; }).filter(Boolean)
  );
  labels.forEach(function (t) { texts[t] = 'labels'; });
  var missing = Object.keys(texts).filter(function (t) { return !Object.prototype.hasOwnProperty.call(italian, t); });
  assert.deepEqual(missing.map(function (t) { return texts[t] + ': ' + t; }), []);
});

test('A translation keeps the same placeholders and tags', function () {
  function marks(text) {
    return (text.match(/\{\w+\}|<\/?\w+>/g) || []).sort().join(' ');
  }
  Object.keys(italian).forEach(function (t) {
    assert.equal(marks(italian[t]), marks(t), t);
  });
});

test('tr fills the placeholders, trn picks singular or plural, unknown texts stay in English', function () {
  i18n.setLanguage('it');
  assert.equal(i18n.tr('Last backup: {date}.', { date: '3 Mar' }), 'Ultimo backup: 3 Mar.');
  assert.equal(i18n.trn(1, '{n} day', '{n} days'), '1 giorno');
  assert.equal(i18n.trn(3, '{n} day', '{n} days'), '3 giorni');
  assert.equal(i18n.tr('Not in the dictionary {x}', {}), 'Not in the dictionary {x}');
  assert.equal(i18n.tr('constructor'), 'constructor');
  assert.equal(i18n.decimal(7.5), '7,5');
  assert.equal(analytics.monthShort(12), 'dic');
  i18n.setLanguage('en');
  assert.equal(i18n.trn(3, '{n} day', '{n} days'), '3 days');
  assert.equal(i18n.decimal(7.5), '7.5');
});

test('The language is the chosen one, then the first of the device that is available', function () {
  assert.equal(i18n.pick('it', ['en-US']), 'it');
  assert.equal(i18n.pick('', ['de-DE', 'it-IT', 'en']), 'it');
  assert.equal(i18n.pick('', ['de-DE']), 'en');
  assert.equal(i18n.pick('xx', undefined), 'en');
});

test('The starter sets use items that exist', function () {
  var ids = seed.withSuggestions([]).map(function (v) { return v.item_id; });
  seed.STARTER_SETS.forEach(function (s) {
    s.ids.forEach(function (id) { assert.ok(ids.indexOf(id) !== -1, s.key + ': ' + id); });
  });
});
