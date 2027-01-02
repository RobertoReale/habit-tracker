'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var seed = require('../src/data/seed.js');
var FakeGoogle = require('./helpers/fake-google.js');

var AUTO_JS = fs.readFileSync(path.join(__dirname, '../src/core/auto.js'), 'utf8');

/** `prepare(services)` can fill the sheets before the script starts, as an older version left them. */
function startBackend(prepare) {
  var services = FakeGoogle.createServices();
  if (prepare) prepare(services);
  var ctx = vm.createContext(services);
  var code = fs.readFileSync(path.join(__dirname, '../src/gas/Code.gs'), 'utf8')
    .replace('/* __SEED_CONFIG_ITEMS__ */ []', function () { return JSON.stringify(seed.INITIAL_CONFIG_ITEMS); })
    .replace('/* __INJECT_AUTO_JS__ */', function () { return AUTO_JS; });
  vm.runInContext(code, ctx);
  return {
    // The script's global scope: its functions and the fake services.
    services: ctx,
    sheets: services.sheets,
    call: function (name, arg, more) {
      var res = ctx[name](arg === undefined ? undefined : JSON.parse(JSON.stringify(arg)), more);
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
  assert.throws(function () { b.call('apiSaveConfigItems', null); }, /Invalid item list/);
  assert.equal(b.call('apiGetBootstrap').dailyCore.length, 2);

  var res = b.call('apiImportBackup', {
    configItems: seed.INITIAL_CONFIG_ITEMS.slice(0, 3),
    dailyCore: [{ date: '2026-06-01', mood: 5 }],
    dailyLog: []
  });
  assert.equal(res.configItems.length, 3);
  assert.deepEqual(res.dailyCore.map(function (c) { return c.date; }), ['2026-06-01']);
  assert.deepEqual(res.dailyLog, []);

  // Mood and sleep only: an empty list is a choice, not an error
  b.call('apiSaveConfigItems', []);
  assert.deepEqual(b.call('apiGetBootstrap').configItems, []);
  assert.equal(b.call('apiGetBootstrap').dailyCore.length, 1);
});

test('The "not done" answer (-1) is saved, read back and can be cleared', function () {
  var b = startBackend();
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: null, logPatches: { hab_exercise: -1 } }]);
  assert.deepEqual(b.call('apiGetBootstrap').dailyLog.map(function (l) { return [l.item_id, l.value]; }), [['hab_exercise', -1]]);
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: null, logPatches: { hab_exercise: 0 } }]);
  assert.deepEqual(b.call('apiGetBootstrap').dailyLog, []);
});

test('Automatic values: a typed value wins, an automatic one follows the next', function () {
  var b = startBackend();
  // Typed on the PC, then the phone sends what it had queued
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: { sleep_hours: 6 }, logPatches: { met_steps: 300 } }]);
  b.call('apiSaveDays', [
    { date: '2026-05-01', corePatch: {}, logPatches: {}, autoValues: { sleep_hours: 8, 'item:met_steps': 9000 } },
    { date: '2026-05-02', corePatch: {}, logPatches: {}, autoValues: { sleep_hours: 7.1, screen_phone: 1, 'item:met_steps': 4000 } }
  ]);
  b.call('apiSaveDays', [{ date: '2026-05-02', autoValues: { screen_pc: 2 } }]);
  var boot = b.call('apiGetBootstrap');
  var core = boot.dailyCore;
  assert.equal(core[0].sleep_hours, 6);
  assert.equal(core[0].sleep_source, 'manual');
  assert.equal(JSON.parse(core[0].auto).sleep_hours, 8);
  assert.equal(core[1].sleep_hours, 7);
  assert.equal(core[1].sleep_source, 'health_connect');
  assert.equal(core[1].screen_hours, 3);
  assert.deepEqual(boot.dailyLog.map(function (l) { return [l.date, l.item_id, l.value]; }),
    [['2026-05-01', 'met_steps', 300], ['2026-05-02', 'met_steps', 4000]]);

  // A change and an automatic value in the same call: the change counts first
  b.call('apiSaveDays', [{ date: '2026-05-02', corePatch: { sleep_hours: '' }, logPatches: {}, autoValues: { sleep_hours: 9 } }]);
  assert.equal(b.call('apiGetBootstrap').dailyCore[1].sleep_hours, '');
});

test('Automatic values never fill a field set or cleared in the same call', function () {
  var b = startBackend();
  // A fresh day: no automatic value saved yet
  b.call('apiSaveDays', [{ date: '2026-05-03', corePatch: { sleep_hours: '' }, logPatches: { met_steps: 0 }, autoValues: { sleep_hours: 8, 'item:met_steps': 5000 } }]);
  // A typed value equal to the previous automatic one, sent with a newer automatic value
  b.call('apiSaveDays', [{ date: '2026-05-04', autoValues: { screen_phone: 2 } }]);
  b.call('apiSaveDays', [
    { date: '2026-05-04', corePatch: { screen_hours: 2 }, logPatches: {} },
    { date: '2026-05-04', autoValues: { screen_phone: 3 } }
  ]);
  var boot = b.call('apiGetBootstrap');
  assert.equal(boot.dailyCore[0].sleep_hours, '');
  assert.deepEqual(JSON.parse(boot.dailyCore[0].auto), { sleep_hours: 8, 'item:met_steps': 5000, typed: ['sleep_hours', 'item:met_steps'] });
  assert.deepEqual(boot.dailyLog, []);
  assert.equal(boot.dailyCore[1].screen_hours, 2);
  assert.deepEqual(JSON.parse(boot.dailyCore[1].auto), { screen_phone: 3, typed: ['screen_hours'] });

  // Later calls keep them, since `auto` now has a value for them
  b.call('apiSaveDays', [{ date: '2026-05-03', autoValues: { sleep_hours: 9 } }, { date: '2026-05-04', autoValues: { screen_phone: 4 } }]);
  boot = b.call('apiGetBootstrap');
  assert.equal(boot.dailyCore[0].sleep_hours, '');
  assert.equal(boot.dailyCore[1].screen_hours, 2);
});

test('An old Sheet without the auto column gains it and keeps its data', function () {
  var old = ['date', 'mood', 'sleep_hours', 'sleep_source', 'screen_hours', 'note', 'no_symptoms_confirmed', 'symptom_time', 'symptom_context', 'updated_at'];
  var b = startBackend(function (services) {
    var ss = services.SpreadsheetApp.getActiveSpreadsheet();
    ss.insertSheet('Config_Items');
    ss.insertSheet('Daily_Log');
    var core = ss.insertSheet('Daily_Core');
    core.maxColumns = 10; // the unused columns were deleted
    core.formats[1] = '@';
    core.getRange(1, 1, 2, old.length).setValues([old, ['2026-04-01', 4, 7.5, 'manual', 2, 'old note', false, '', '', '']]);
  });
  b.call('apiSaveDays', [{ date: '2026-04-01', autoValues: { screen_phone: 5 } }]);
  var core = b.call('apiGetBootstrap').dailyCore;
  assert.equal(b.sheets.Daily_Core.getRange(1, 11, 1, 1).getValues()[0][0], 'auto');
  assert.equal(core.length, 1);
  assert.equal(core[0].mood, 4);
  assert.equal(core[0].note, 'old note');
  assert.equal(core[0].screen_hours, 2);
  assert.deepEqual(JSON.parse(core[0].auto), { screen_phone: 5, typed: ['screen_hours'] });
});

test('An old Sheet without the goal of the day gains it and keeps its items', function () {
  var old = ['item_id', 'name', 'block', 'group', 'input_type', 'active', 'order', 'weekly_goal', 'polarity', 'parent_id', 'created_at', 'archived_at'];
  var b = startBackend(function (services) {
    var config = services.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Config_Items');
    config.maxColumns = 12;
    config.getRange(1, 1, 2, old.length).setValues([old, ['met_a', 'A', 'metrics', '', 'number', true, 1, '', 'negative', '', '', '']]);
  });
  var list = b.call('apiGetBootstrap').configItems;
  assert.deepEqual([list.length, list[0].name, list[0].daily_goal], [1, 'A', '']);
  list[0].daily_goal = 4;
  list[0].paused = '2026-12-01/2026-12-03 2026-12-10/';
  b.call('apiSaveConfigItems', list, ['met_a']);
  assert.equal(b.sheets.Config_Items.getRange(1, 13, 1, 1).getValues()[0][0], 'daily_goal');
  assert.equal(b.call('apiGetBootstrap').configItems[0].daily_goal, 4);
  assert.equal(b.call('apiGetBootstrap').configItems[0].paused, '2026-12-01/2026-12-03 2026-12-10/');
});

test('A year of automatic values makes one write per tab', function () {
  var b = startBackend();
  b.call('apiGetBootstrap');
  var before = { core: b.sheets.Daily_Core.writes, log: b.sheets.Daily_Log.writes };
  var days = [{ date: dayAt(10), corePatch: { mood: 3, screen_hours: 4 }, logPatches: { hab_exercise: 1 } }];
  for (var i = 0; i < 365; i++) {
    days.push({ date: dayAt(i), corePatch: {}, logPatches: {}, autoValues: { sleep_hours: 7, screen_phone: 1, 'item:met_steps': 5000 } });
  }
  b.call('apiSaveDays', days);
  assert.equal(b.sheets.Daily_Core.writes - before.core, 1);
  assert.equal(b.sheets.Daily_Log.writes - before.log, 1);
  var boot = b.call('apiGetBootstrap');
  assert.equal(boot.dailyCore.length, 365);
  assert.equal(boot.dailyLog.length, 366);
  assert.equal(boot.dailyCore.find(function (c) { return c.date === dayAt(10); }).screen_hours, 4, 'typed in the same call');
});

var OWNER = 'owner@example.com';
var MENU = /^onOpen$|^menu/;

/** Names a caller can reach: the script's global functions that do not end with "_". */
function publicFunctions(b) {
  return Object.keys(b.services).filter(function (name) {
    return typeof b.services[name] === 'function' && !/_$/.test(name);
  }).sort();
}

/** A snapshot to show that nothing was read from or written to the sheet. */
function sheetUse(b) {
  return {
    opened: b.services.opened,
    writes: Object.keys(b.sheets).reduce(function (n, name) { return n + b.sheets[name].writes; }, 0)
  };
}

test('Access: the page is served only to the owner', function () {
  var b = startBackend();
  [['', OWNER], ['someone@example.com', OWNER], ['', '']].forEach(function (users) {
    b.services.activeUser = users[0];
    b.services.effectiveUser = users[1];
    var out = b.services.doGet();
    assert.equal(out.getContent(), 'This page is private.', users.join(' / '));
    assert.equal(out.getMimeType(), 'TEXT');
  });
  assert.deepEqual(sheetUse(b), { opened: 0, writes: 0 });
  assert.deepEqual(Object.keys(b.sheets), []);

  b.services.activeUser = b.services.effectiveUser = OWNER;
  assert.equal(b.services.doGet().file, 'index');
  assert.deepEqual(Object.keys(b.sheets).sort(), ['Config_Items', 'Daily_Core', 'Daily_Log']);
});

test('Access: every public function but the menu refuses anyone but the owner', function () {
  var b = startBackend();
  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: { mood: 4 }, logPatches: {} }]);
  var names = publicFunctions(b).filter(function (name) { return !MENU.test(name); });
  assert.deepEqual(names, ['apiGetBootstrap', 'apiImportBackup', 'apiSaveConfigItems', 'apiSaveDays', 'doGet']);
  // Valid arguments: only the check can stop them
  var args = {
    apiSaveDays: [{ date: '2026-05-02', corePatch: { mood: 1 }, logPatches: {} }],
    apiSaveConfigItems: seed.INITIAL_CONFIG_ITEMS.slice(0, 1),
    apiImportBackup: { configItems: seed.INITIAL_CONFIG_ITEMS.slice(0, 1), dailyCore: [], dailyLog: [] }
  };
  var before = sheetUse(b);

  ['', 'someone@example.com'].forEach(function (user) {
    b.services.activeUser = user;
    names.forEach(function (name) {
      var out;
      try {
        out = b.services[name](args[name] === undefined ? undefined : JSON.parse(JSON.stringify(args[name])));
      } catch (e) {
        assert.equal(e.message, 'Not allowed.', name);
        return;
      }
      assert.equal(out.getContent(), 'This page is private.', name);
    });
  });

  assert.deepEqual(sheetUse(b), before);
  b.services.activeUser = OWNER;
  assert.deepEqual(b.call('apiGetBootstrap').dailyCore.map(function (c) { return [c.date, c.mood]; }), [['2026-05-01', 4]]);
});

test('Access: menu functions do and reveal nothing outside the Sheet', function () {
  var b = startBackend();
  var menu = publicFunctions(b).filter(function (name) { return MENU.test(name); });
  menu.forEach(function (name) {
    assert.throws(function () { b.services[name](); }, /getUi/, name);
  });
  assert.deepEqual(sheetUse(b), { opened: 0, writes: 0 });
  assert.deepEqual(b.services.properties, {});
  assert.deepEqual(b.services.alerts, []);

  // In the Sheet, the menu offers all of them
  b.services.inSheet = true;
  b.services.onOpen();
  assert.deepEqual(['onOpen'].concat(b.services.menu).sort(), menu);
});

test('What a hand types in the Sheet: dates of its time zone, times, commas; the rest is left out', function () {
  var b = startBackend();
  b.call('apiSaveDays', [{ date: '2026-07-01', corePatch: { mood: 3, sleep_hours: 8, screen_hours: 2 }, logPatches: { hab_exercise: 1 } }]);
  var core = b.sheets.Daily_Core;
  function put(row, values) {
    ['date', 'mood', 'sleep_hours', 'screen_hours'].forEach(function (name, i) {
      for (var c = 1; c <= 26; c++) if (core.cells['1,' + c] === name) core.cells[row + ',' + c] = values[i];
    });
  }
  // Midnight of 15 July in Rome, and 7:30 as Google stores it.
  put(3, [new Date('2026-07-14T22:00:00Z'), 9, new Date('1899-12-30T06:30:00Z'), '1,5']);
  put(4, ['2026-7-5', '4', new Date('2026-07-05T22:00:00Z'), 30]);
  put(5, ['25/12/2026', 4, 7, 1]);
  var days = b.call('apiGetBootstrap').dailyCore.map(function (c) { return [c.date, c.mood, c.sleep_hours, c.screen_hours]; });
  assert.deepEqual(days, [['2026-07-01', 3, 8, 2], ['2026-07-15', '', 7.5, 1.5], ['2026-07-05', 4, '', '']]);
  b.call('apiSaveDays', [{ date: '2026-07-15', corePatch: { mood: 2 }, logPatches: {} }]);
  assert.equal(b.call('apiGetBootstrap').dailyCore[1].date, '2026-07-15', 'saving does not move the day');
  assert.equal(b.call('apiGetBootstrap').dailyCore[1].mood, 2);
});

test('An item added by another device is not lost; one deleted here is', function () {
  var b = startBackend();
  var list = b.call('apiGetBootstrap').configItems;
  var known = list.map(function (v) { return v.item_id; });
  var mine = Object.assign({}, list[0], { item_id: 'hab_a', name: 'A' });
  b.call('apiSaveConfigItems', list.concat(mine), known);
  // The second device never saw hab_a: it deletes one item and adds another.
  var theirs = list.slice(1).concat(Object.assign({}, mine, { item_id: 'hab_b' }));
  b.call('apiSaveConfigItems', theirs, known);
  var ids = b.call('apiGetBootstrap').configItems.map(function (v) { return v.item_id; });
  assert.equal(ids.indexOf('hab_a') !== -1 && ids.indexOf('hab_b') !== -1, true);
  assert.equal(ids.indexOf(list[0].item_id), -1);
});

test('Per-item detail fields and dailyLog detail column save, update and clear in the Sheet', function () {
  var b = startBackend();
  var list = b.call('apiGetBootstrap').configItems;
  list[0].detail_mode = 'note';
  list[0].detail_prompt = 'What?';
  b.call('apiSaveConfigItems', list, list.map(function (v) { return v.item_id; }));
  var boot = b.call('apiGetBootstrap');
  assert.equal(boot.configItems[0].detail_mode, 'note');
  assert.equal(boot.configItems[0].detail_prompt, 'What?');

  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: {}, logPatches: { hab_exercise: 1 }, detailPatches: { hab_exercise: '5k run' } }]);
  assert.equal(b.call('apiGetBootstrap').dailyLog[0].detail, '5k run');

  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: {}, logPatches: {}, detailPatches: { hab_exercise: '10k run' } }]);
  assert.equal(b.call('apiGetBootstrap').dailyLog[0].detail, '10k run');

  b.call('apiSaveDays', [{ date: '2026-05-01', corePatch: {}, logPatches: { hab_exercise: -1 } }]);
  assert.equal(b.call('apiGetBootstrap').dailyLog[0].detail, undefined);
});
