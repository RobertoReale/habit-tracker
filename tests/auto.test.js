'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var Auto = require('../src/core/auto.js');
var analytics = require('../src/core/analytics.js');

/** Applies a merge result, as the storage and the server do. */
function apply(core, log, res) {
  return {
    core: Object.assign({}, core || {}, res.corePatch),
    log: Object.assign({}, log || {}, res.logPatch)
  };
}

test('Auto: an empty field is filled in, sleep rounded to a quarter of an hour', function () {
  var res = Auto.merge(undefined, {}, { sleep_hours: 7.38, screen_phone: 1.236, 'item:met_steps': 8000 });
  assert.equal(res.corePatch.sleep_hours, 7.5);
  assert.equal(res.corePatch.sleep_source, 'health_connect');
  assert.equal(res.corePatch.screen_hours, 1.24);
  assert.deepEqual(res.logPatch, { met_steps: 8000 });
  assert.deepEqual(JSON.parse(res.corePatch.auto), { sleep_hours: 7.38, screen_phone: 1.24, 'item:met_steps': 8000 });
});

test('Auto: a typed value is kept, only the automatic value is recorded', function () {
  var core = { sleep_hours: 6, sleep_source: 'manual', screen_hours: 2, auto: '' };
  var res = Auto.merge(core, { met_steps: 500 }, { sleep_hours: 8, screen_pc: 3, 'item:met_steps': 9000 });
  assert.deepEqual(Object.keys(res.corePatch), ['auto']);
  assert.deepEqual(res.logPatch, {});
  var day = apply(core, { met_steps: 500 }, res);
  assert.equal(Auto.isAutomatic(day.core, day.log, 'sleep_hours'), false);
  assert.equal(Auto.isAutomatic(day.core, day.log, 'item:met_steps'), false);

  // The next automatic value does not touch it either
  var again = Auto.merge(day.core, day.log, { sleep_hours: 9 });
  assert.equal(again.corePatch.sleep_hours, undefined);
});

test('Auto: a value emptied by the user stays empty', function () {
  var day = apply(undefined, {}, Auto.merge(undefined, {}, { sleep_hours: 7, 'item:met_steps': 4000 }));
  day.core.sleep_hours = '';
  delete day.log.met_steps;
  var res = Auto.merge(day.core, day.log, { sleep_hours: 7.5, 'item:met_steps': 6000 });
  assert.equal(res.corePatch.sleep_hours, undefined);
  assert.deepEqual(res.logPatch, {});
  assert.equal(JSON.parse(res.corePatch.auto).sleep_hours, 7.5);
});

test('Auto: an automatic value is updated by a later one', function () {
  var day = apply(undefined, {}, Auto.merge(undefined, {}, { sleep_hours: 6.9, 'item:met_steps': 4000 }));
  assert.equal(day.core.sleep_hours, 7);
  assert.equal(Auto.isAutomatic(day.core, day.log, 'sleep_hours'), true);
  var res = Auto.merge(day.core, day.log, { sleep_hours: 7.6, 'item:met_steps': 6000.123 });
  assert.equal(res.corePatch.sleep_hours, 7.5);
  assert.deepEqual(res.logPatch, { met_steps: 6000.12 });
});

test('Auto: phone and PC time are added up, even when they arrive apart', function () {
  var day = apply(undefined, {}, Auto.merge(undefined, {}, { screen_phone: 1.5 }));
  assert.equal(day.core.screen_hours, 1.5);
  day = apply(day.core, day.log, Auto.merge(day.core, day.log, { screen_pc: 2.25 }));
  assert.equal(day.core.screen_hours, 3.75);
  assert.equal(Auto.isAutomatic(day.core, day.log, 'screen_hours'), true);
  // 0 is a real screen time
  day = apply(day.core, day.log, Auto.merge(day.core, day.log, { screen_phone: 0 }));
  assert.equal(day.core.screen_hours, 2.25);
});

test('Auto: 0 for an item is ignored, invalid values too', function () {
  var res = Auto.merge(undefined, {}, { 'item:met_steps': 0, sleep_hours: -1, screen_pc: NaN, other: 3, 'item:': 2 });
  assert.deepEqual(res, { corePatch: {}, logPatch: {} });
});

test('Auto: no change at all gives empty patches', function () {
  var day = apply(undefined, {}, Auto.merge(undefined, {}, { sleep_hours: 7, screen_pc: 1, 'item:met_steps': 10 }));
  assert.deepEqual(Auto.merge(day.core, day.log, { sleep_hours: 7, screen_pc: 1, 'item:met_steps': 10 }), { corePatch: {}, logPatch: {} });
  assert.deepEqual(Auto.merge(day.core, day.log, {}), { corePatch: {}, logPatch: {} });
});

test('Auto: broken JSON counts as empty and never throws', function () {
  ['{', 'null', '[1]', '"x"', '{"sleep_hours":"a"}'].forEach(function (raw) {
    var res = Auto.merge({ auto: raw, sleep_hours: '' }, {}, { sleep_hours: 8 });
    assert.equal(res.corePatch.sleep_hours, 8);
    assert.deepEqual(JSON.parse(res.corePatch.auto), { sleep_hours: 8 });
    assert.equal(Auto.isAutomatic({ auto: raw, sleep_hours: 8 }, {}, 'sleep_hours'), false);
  });
});

test('A day with only automatic values is not a check-in', function () {
  var day = apply(undefined, {}, Auto.merge(undefined, {}, { sleep_hours: 7, screen_phone: 2, 'item:met_steps': 5000 }));
  var coreMap = { '2026-03-01': day.core };
  var logMap = { '2026-03-01': day.log };
  assert.equal(analytics.isCheckinDay('2026-03-01', coreMap, logMap), false);
  assert.equal(analytics.isDayCompiled('2026-03-01', coreMap, logMap), true);

  // A typed value makes it one
  logMap['2026-03-01'].hab_exercise = 1;
  assert.equal(analytics.isCheckinDay('2026-03-01', coreMap, logMap), true);
  delete logMap['2026-03-01'].hab_exercise;
  coreMap['2026-03-01'].screen_hours = 3;
  assert.equal(analytics.isCheckinDay('2026-03-01', coreMap, logMap), true);
});

test('Backup: an old one loads, the automatic values and their source are kept', function () {
  var items = [{ item_id: 'met_steps', name: 'Steps', block: 'metrics', input_type: 'number' }];
  var old = analytics.normalizeBackup({
    configItems: items,
    dailyCore: [{ date: '2026-02-01', mood: 3, sleep_hours: 7, sleep_source: 'fitbit_import' }],
    dailyLog: [{ date: '2026-02-01', item_id: 'met_steps', value: 10 }]
  });
  assert.equal(old.ok, true);
  assert.equal(old.data.dailyCore[0].auto, '');
  assert.equal(old.data.dailyCore[0].sleep_source, 'fitbit_import');

  var res = analytics.normalizeBackup({
    configItems: items,
    dailyCore: [
      { date: '2026-02-02', sleep_hours: 7.5, sleep_source: 'health_connect', auto: '{"sleep_hours":7.4,"bad":1}' },
      { date: '2026-02-03', sleep_hours: 6, sleep_source: 'unknown', auto: '{broken' }
    ],
    dailyLog: []
  });
  assert.equal(res.data.dailyCore[0].sleep_source, 'health_connect');
  assert.deepEqual(JSON.parse(res.data.dailyCore[0].auto), { sleep_hours: 7.4 });
  assert.equal(res.data.dailyCore[1].sleep_source, 'manual');
  assert.equal(res.data.dailyCore[1].auto, '');
});

test('Auto: an item value that rounds to 0 is ignored and blocks nothing', function () {
  var res = Auto.merge(undefined, {}, { 'item:met_steps': 0.004 });
  assert.deepEqual(res, { corePatch: {}, logPatch: {} });
  var day = { core: { auto: '{"item:met_steps":0}' }, log: {} };
  assert.deepEqual(Auto.parseAuto(day.core.auto), {});
  assert.deepEqual(Auto.merge(day.core, day.log, { 'item:met_steps': 300 }).logPatch, { met_steps: 300 });
});

test('Auto: fields set or cleared by hand along with the values win', function () {
  var typed = Auto.typedFields({ sleep_hours: '', mood: 3 }, { met_steps: 0 });
  assert.deepEqual(typed, ['sleep_hours', 'item:met_steps']);
  var res = Auto.merge(undefined, {}, { sleep_hours: 8, screen_pc: 1, 'item:met_steps': 5000 }, typed);
  assert.deepEqual(res.logPatch, {});
  assert.equal(res.corePatch.sleep_hours, undefined);
  assert.equal(res.corePatch.sleep_source, undefined);
  assert.equal(res.corePatch.screen_hours, 1);
  assert.deepEqual(JSON.parse(res.corePatch.auto), { sleep_hours: 8, screen_pc: 1, 'item:met_steps': 5000, typed: ['sleep_hours', 'item:met_steps'] });
});

test('Auto: a typed value stays even if an automatic one was the same for a while', function () {
  var day = { core: { sleep_hours: 7.5, screen_hours: 3 }, log: { met_steps: 6 } };
  [
    { sleep_hours: 7.45, screen_phone: 3, 'item:met_steps': 6 },
    { sleep_hours: 8.1, screen_phone: 4.2, 'item:met_steps': 9 }
  ].forEach(function (values) {
    day = apply(day.core, day.log, Auto.merge(day.core, day.log, values));
    assert.equal(day.core.sleep_hours, 7.5);
    assert.equal(day.core.screen_hours, 3);
    assert.equal(day.log.met_steps, 6);
    ['sleep_hours', 'screen_hours', 'item:met_steps'].forEach(function (field) {
      assert.equal(Auto.isAutomatic(day.core, day.log, field), false);
    });
  });
  // Nothing new: nothing to save
  assert.deepEqual(Auto.merge(day.core, day.log, { sleep_hours: 8.1 }), { corePatch: {}, logPatch: {} });
});

test('Auto: a value typed over an automatic one stays when the automatic one catches up', function () {
  var day = apply(undefined, {}, Auto.merge(undefined, {}, { sleep_hours: 8 }));
  day.core.sleep_hours = 7;
  day = apply(day.core, day.log, Auto.merge(day.core, day.log, { sleep_hours: 7 }));
  day = apply(day.core, day.log, Auto.merge(day.core, day.log, { sleep_hours: 9 }));
  assert.equal(day.core.sleep_hours, 7);
});

test('Auto: phone and PC time together never exceed a day', function () {
  var day = apply(undefined, {}, Auto.merge(undefined, {}, { screen_phone: 14, screen_pc: 11 }));
  assert.equal(day.core.screen_hours, 24);
  assert.equal(Auto.isAutomatic(day.core, day.log, 'screen_hours'), true);
});

test('Auto: the list of typed fields is cleaned', function () {
  assert.deepEqual(Auto.parseAuto('{"typed":["sleep_hours","sleep_hours","mood",3,"item:a"]}'), { typed: ['sleep_hours', 'item:a'] });
  assert.deepEqual(Auto.parseAuto('{"typed":"sleep_hours"}'), {});
});
