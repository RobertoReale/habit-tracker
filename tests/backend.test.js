'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var seed = require('../src/data/seed.js');
var FakeGoogle = require('./helpers/fake-google.js');

function startBackend() {
  var services = FakeGoogle.createServices();
  var ctx = vm.createContext(services);
  var code = fs.readFileSync(path.join(__dirname, '../src/gas/Code.gs'), 'utf8')
    .replace('/* __SEED_CONFIG_ITEMS__ */ []', function () { return JSON.stringify(seed.INITIAL_CONFIG_ITEMS); });
  vm.runInContext(code, ctx);
  return {
    sheets: services.sheets,
    call: function (name, arg) {
      var res = ctx[name](arg === undefined ? undefined : JSON.parse(JSON.stringify(arg)));
      return JSON.parse(JSON.stringify(res));
    }
  };
}

function dayAt(i) {
  return new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
}

test('First start: creates the three sheets and the initial list', function () {
  var b = startBackend();
  var boot = b.call('apiGetBootstrap');
  assert.deepEqual(Object.keys(b.sheets).sort(), ['Config_Items', 'Daily_Core', 'Daily_Log']);
  assert.deepEqual(boot.configItems, JSON.parse(JSON.stringify(seed.INITIAL_CONFIG_ITEMS)));
  assert.deepEqual(boot.dailyLog, []);
});

test('Later saves update the same rows and leave other fields alone', function () {
  var b = startBackend();
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: { mood: 4, note: 'hello' }, logPatches: { hab_exercise: 1, sym_headache: 2 } }]);
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: { sleep_hours: 7.5 }, logPatches: { hab_exercise: 0, sym_headache: 3, hab_walk: 0 } }]);
  var boot = b.call('apiGetBootstrap');
  assert.equal(boot.dailyCore.length, 1);
  assert.equal(boot.dailyCore[0].mood, 4);
  assert.equal(boot.dailyCore[0].note, 'hello');
  assert.equal(boot.dailyCore[0].sleep_hours, 7.5);
  assert.deepEqual(boot.dailyLog.map(function (l) { return [l.item_id, l.value]; }), [['sym_headache', 3]]);
  assert.equal(b.sheets.Daily_Log.getLastRow(), 3, 'two rows plus the header');
});

test('Goes past the initial 1000 rows of a Google sheet', function () {
  var b = startBackend();
  for (var i = 0; i < 90; i++) {
    var log = {};
    for (var k = 0; k < 15; k++) log['item_' + k] = 1;
    b.call('apiSaveDays', [{ date: dayAt(i), corePatch: {}, logPatches: log }]);
  }
  assert.equal(b.call('apiGetBootstrap').dailyLog.length, 1350);
});

test('A year of sleep is saved with a single write', function () {
  var b = startBackend();
  b.call('apiGetBootstrap');
  var before = b.sheets.Daily_Core.writes;
  var days = [];
  for (var i = 0; i < 365; i++) days.push({ date: dayAt(i), corePatch: { sleep_hours: 7 }, logPatches: {} });
  b.call('apiSaveDays', days);
  assert.equal(b.sheets.Daily_Core.writes - before, 1);
  assert.equal(b.call('apiGetBootstrap').dailyCore.length, 365);
});

test('User text stays text: no formulas, no automatic dates', function () {
  var b = startBackend();
  ['=1+1', '7/12', '+39 02'].forEach(function (note, i) {
    b.call('apiSaveDays', [{ date: dayAt(i), corePatch: { note: note }, logPatches: {} }]);
  });
  // A second save rewrites the existing block
  b.call('apiSaveDays', [
    { date: dayAt(0), corePatch: { mood: 3 }, logPatches: {} },
    { date: dayAt(2), corePatch: { mood: 3 }, logPatches: {} }
  ]);
  assert.deepEqual(
    b.call('apiGetBootstrap').dailyCore.map(function (c) { return [c.date, c.note]; }),
    [[dayAt(0), '=1+1'], [dayAt(1), '7/12'], [dayAt(2), '+39 02']]
  );
});

test('An invalid restore deletes nothing; a valid one replaces everything', function () {
  var b = startBackend();
  b.call('apiSaveDays', [
    { date: '2026-05-01', corePatch: { mood: 4 }, logPatches: { hab_exercise: 1 } },
    { date: '2026-05-02', corePatch: { mood: 2 }, logPatches: { hab_exercise: 1 } }
  ]);
  assert.throws(function () { b.call('apiImportBackup', {}); }, /Invalid backup/);
  assert.throws(function () { b.call('apiSaveConfigItems', []); }, /Invalid item list/);
  assert.equal(b.call('apiGetBootstrap').dailyCore.length, 2);

  var res = b.call('apiImportBackup', {
    configItems: seed.INITIAL_CONFIG_ITEMS.slice(0, 3),
    dailyCore: [{ date: '2026-06-01', mood: 5 }],
    dailyLog: []
  });
  assert.equal(res.configItems.length, 3);
  assert.deepEqual(res.dailyCore.map(function (c) { return c.date; }), ['2026-06-01']);
  assert.deepEqual(res.dailyLog, []);
});

test('The "not done" answer (-1) is saved, read back and can be cleared', function () {
  var b = startBackend();
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: null, logPatches: { hab_exercise: -1 } }]);
  assert.deepEqual(b.call('apiGetBootstrap').dailyLog.map(function (l) { return [l.item_id, l.value]; }), [['hab_exercise', -1]]);
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: null, logPatches: { hab_exercise: 0 } }]);
  assert.deepEqual(b.call('apiGetBootstrap').dailyLog, []);
});
