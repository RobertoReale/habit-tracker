'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var FakeGoogle = require('./helpers/fake-google.js');
var Auto = require('../src/core/auto.js');

var SOURCES = ['../src/data/seed.js', '../src/core/auto.js', '../src/ui/storage-adapter.js'].map(function (f) {
  return fs.readFileSync(path.join(__dirname, f), 'utf8');
});

function fakeLocalStorage(store, opts) {
  return {
    getItem: function (k) { return k in store ? store[k] : null; },
    setItem: function (k, v) {
      if (opts && opts.full) throw new Error('QuotaExceededError');
      store[k] = String(v);
    },
    removeItem: function (k) { delete store[k]; }
  };
}

/** Opens "a tab": same `store` = same browser. */
function openTab(store, opts) {
  var ctx = { localStorage: fakeLocalStorage(store, opts), setTimeout: setTimeout, clearTimeout: clearTimeout };
  ctx.addEventListener = function () {};
  if (opts && opts.app) ctx.TrackerApp = opts.app;
  if (opts && opts.server) ctx.google = FakeGoogle.createScriptRun(opts.server, 5);
  vm.createContext(ctx);
  SOURCES.forEach(function (src) { vm.runInContext(src, ctx); });
  var statuses = [];
  var adapter = ctx.TrackerStorage.createStorageAdapter();
  adapter.onSyncStatus(function (s) { statuses.push(s); });
  return { adapter: adapter, statuses: statuses };
}

function plain(x) {
  return JSON.parse(JSON.stringify(x));
}

function createServer() {
  var srv = { online: true, days: {}, saves: 0 };
  srv.call = function (name, arg) {
    if (!srv.online) throw new Error('offline');
    if (name === 'apiGetBootstrap') {
      return {
        configItems: [{ item_id: 'hab_exercise', name: 'x', active: true }],
        dailyCore: Object.keys(srv.days).map(function (d) { return Object.assign({ date: d }, srv.days[d]); }),
        dailyLog: []
      };
    }
    if (name === 'apiSaveDays') {
      srv.saves++;
      arg.forEach(function (d) {
        srv.days[d.date] = Object.assign(srv.days[d.date] || {}, d.corePatch);
        // Like Code.gs: automatic values are merged with the row as it is now
        var typed = Auto.typedFields(d.corePatch, d.logPatches);
        srv.days[d.date] = Object.assign(srv.days[d.date], Auto.merge(srv.days[d.date], {}, d.autoValues || {}, typed).corePatch);
      });
      return { ok: true };
    }
    throw new Error('unexpected: ' + name);
  };
  return srv;
}

function wait(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

test('Local: data is still there after reopening the browser', function () {
  var store = {};
  openTab(store).adapter.queueDayPatch('2026-12-23', { mood: 4 }, { hab_exercise: 1, sym_headache: 0 });
  var snap = plain(openTab(store).adapter.getCachedBootstrap());
  assert.equal(snap.dailyCore[0].mood, 4);
  assert.deepEqual(snap.dailyLog.map(function (l) { return l.item_id; }), ['hab_exercise']);
});

test('Local: the demo does not touch real data', function () {
  var tab = openTab({});
  tab.adapter.queueDayPatch('2026-12-23', { mood: 2 }, null);
  var demo = tab.adapter.startDemo('2026-12-23');
  assert.equal(demo.demo, true);
  assert.equal(demo.dailyCore.length, 60);
  tab.adapter.queueDayPatch('2026-12-23', { mood: 5 }, null);
  var real = plain(tab.adapter.stopDemo());
  assert.equal(real.demo, false);
  assert.deepEqual(real.dailyCore.map(function (c) { return c.mood; }), [2]);
});

test('Local: if the browser cannot save, it says so', function () {
  var tab = openTab({}, { full: true });
  tab.adapter.queueDayPatch('2026-12-23', { mood: 4 }, null);
  assert.equal(tab.statuses.at(-1), 'error');
  assert.equal(tab.adapter.getCachedBootstrap().dailyCore[0].mood, 4, 'at least kept in memory');
});

test('Google: a change made offline survives closing the app and reaches the server', async function () {
  var store = {};
  var srv = createServer();
  srv.days['2026-12-22'] = { mood: 3 };
  srv.online = false;

  var first = openTab(store, { server: srv.call });
  first.adapter.queueDayPatch('2026-12-23', { mood: 5 }, null);
  await first.adapter.flush();
  assert.equal(first.statuses.at(-1), 'error');

  srv.online = true; // the app is closed and reopened later
  var second = openTab(store, { server: srv.call });
  var snap = plain(await second.adapter.loadBootstrap());
  assert.deepEqual(snap.dailyCore.map(function (c) { return c.mood; }), [3, 5]);
  await second.adapter.flush();
  assert.equal(srv.days['2026-12-23'].mood, 5);
  assert.equal(second.statuses.at(-1), 'saved');
});

test('Google: a change made while loading is not overwritten', async function () {
  var srv = createServer();
  srv.days['2026-12-23'] = { mood: 1, sleep_hours: 7 };
  var tab = openTab({}, { server: srv.call });
  var loading = tab.adapter.loadBootstrap();
  tab.adapter.queueDayPatch('2026-12-23', { mood: 5 }, null);
  var snap = await loading;
  assert.equal(snap.dailyCore[0].mood, 5);
  assert.equal(snap.dailyCore[0].sleep_hours, 7);
  await tab.adapter.flush();
  assert.equal(srv.days['2026-12-23'].mood, 5);
});

test('Google: changing your mind while saving keeps the last value', async function () {
  var srv = createServer();
  var tab = openTab({}, { server: srv.call });
  tab.adapter.queueDayPatch('2026-12-23', { mood: 2 }, null);
  var saving = tab.adapter.flush();
  tab.adapter.queueDayPatch('2026-12-23', { mood: 4 }, null);
  await saving;
  await wait(30);
  assert.equal(srv.days['2026-12-23'].mood, 4);
  assert.equal(srv.saves, 2);
  assert.equal(tab.statuses.at(-1), 'saved');
});

test('Rewriting many days at once keeps other values and reaches the server', async function () {
  var srv = createServer();
  var sent = [];
  var tab = openTab({}, {
    server: function (name, arg) {
      if (name === 'apiSaveDays') sent = plain(arg);
      return srv.call(name, arg);
    }
  });
  tab.adapter.queueDayPatch('2026-12-22', { mood: 3 }, { sym_headache: 2, hab_exercise: 1 });
  var snap = plain(tab.adapter.queueLogChanges({ '2026-12-22': { sym_headache: 5 } }));
  assert.equal(snap.dailyLog.find(function (l) { return l.item_id === 'sym_headache'; }).value, 5);
  assert.equal(snap.dailyLog.find(function (l) { return l.item_id === 'hab_exercise'; }).value, 1);
  await tab.adapter.flush();
  assert.deepEqual(sent[0].logPatches, { sym_headache: 5, hab_exercise: 1 });
});

test('Local: automatic values fill empty fields and keep typed ones', function () {
  var store = {};
  var tab = openTab(store);
  tab.adapter.queueDayPatch('2026-12-22', { sleep_hours: 6 }, null);
  var snap = plain(tab.adapter.queueAutoValues({
    '2026-12-22': { sleep_hours: 8 },
    '2026-12-23': { sleep_hours: 7.4, screen_pc: 2, 'item:met_steps': 3000 }
  }));
  assert.deepEqual(snap.dailyCore.map(function (c) { return [c.date, c.sleep_hours]; }), [['2026-12-22', 6], ['2026-12-23', 7.5]]);
  assert.equal(snap.dailyCore[1].screen_hours, 2);
  assert.deepEqual(snap.dailyLog.map(function (l) { return [l.item_id, l.value]; }), [['met_steps', 3000]]);
  assert.equal(openTab(store).adapter.getCachedBootstrap().dailyCore[1].sleep_source, 'health_connect');
});

test('Google: a value typed elsewhere wins over an automatic value queued offline', async function () {
  var store = {};
  var srv = createServer();
  var sent = [];
  var server = function (name, arg) {
    if (name === 'apiSaveDays') sent.push(plain(arg));
    return srv.call(name, arg);
  };
  srv.online = false;
  var phone = openTab(store, { server: server });
  var local = plain(phone.adapter.queueAutoValues({ '2026-12-23': { sleep_hours: 8, screen_phone: 1 } }));
  assert.equal(local.dailyCore[0].sleep_hours, 8);
  await phone.adapter.flush();
  assert.equal(phone.statuses.at(-1), 'error');
  assert.deepEqual(JSON.parse(store.tracker_gas_outbox_v2).days['2026-12-23'], { core: {}, log: {}, auto: { sleep_hours: 8, screen_phone: 1 } });

  srv.days['2026-12-23'] = { sleep_hours: 6, sleep_source: 'manual' }; // typed on the PC meanwhile
  srv.online = true;
  var reopened = openTab(store, { server: server });
  var snap = plain(await reopened.adapter.loadBootstrap());
  assert.equal(snap.dailyCore[0].sleep_hours, 6);
  assert.equal(snap.dailyCore[0].screen_hours, 1);
  await reopened.adapter.flush();
  assert.deepEqual(sent.at(-1)[0].autoValues, { sleep_hours: 8, screen_phone: 1 });
  assert.equal(srv.days['2026-12-23'].sleep_hours, 6);
  assert.equal(srv.days['2026-12-23'].screen_hours, 1);
  assert.deepEqual(JSON.parse(store.tracker_gas_outbox_v2).days, {});
  assert.equal(reopened.statuses.at(-1), 'saved');
});

test('Google: a field emptied offline stays empty when the app reopens and syncs', async function () {
  var store = {};
  var srv = createServer();
  srv.online = false;
  var phone = openTab(store, { server: srv.call });
  phone.adapter.queueAutoValues({ '2026-12-23': { sleep_hours: 8, screen_phone: 1 } });
  phone.adapter.queueDayPatch('2026-12-23', { sleep_hours: '', sleep_source: 'manual' }, null);
  // A later automatic value queued before any sync does not fill it again
  var local = plain(phone.adapter.queueAutoValues({ '2026-12-23': { sleep_hours: 8.5 } }));
  assert.equal(local.dailyCore[0].sleep_hours, '');
  await phone.adapter.flush();

  srv.online = true;
  var reopened = openTab(store, { server: srv.call });
  var snap = plain(await reopened.adapter.loadBootstrap());
  assert.equal(snap.dailyCore[0].sleep_hours, '');
  assert.equal(snap.dailyCore[0].screen_hours, 1);
  await reopened.adapter.flush();
  assert.equal(srv.days['2026-12-23'].sleep_hours, '');
  assert.equal(srv.days['2026-12-23'].screen_hours, 1);
  assert.deepEqual(JSON.parse(store.tracker_gas_outbox_v2).days, {});
});

test('Google: an outbox saved by the previous version still loads and is sent', async function () {
  var store = {
    tracker_gas_outbox_v2: JSON.stringify({ days: { '2026-12-20': { core: { mood: 4 }, log: { hab_exercise: 1 } } }, config: null })
  };
  var srv = createServer();
  var tab = openTab(store, { server: srv.call });
  var snap = plain(await tab.adapter.loadBootstrap());
  assert.equal(snap.dailyCore[0].mood, 4);
  assert.deepEqual(snap.dailyLog.map(function (l) { return l.item_id; }), ['hab_exercise']);
  await tab.adapter.flush();
  assert.equal(srv.days['2026-12-20'].mood, 4);
  assert.deepEqual(JSON.parse(store.tracker_gas_outbox_v2).days, {});
});

test('Android app: the days are saved by the app, and a failed save is reported', function () {
  var files = {};
  var full = false;
  var app = {
    read: function (key) { return files[key] || ''; },
    write: function (key, value) {
      if (full) return false;
      if (value) files[key] = value;
      else delete files[key];
      return true;
    }
  };
  var browser = {};
  var first = openTab(browser, { app: app });
  first.adapter.queueDayPatch('2026-01-10', { mood: 4 }, { hab_read: 1 });
  assert.equal(openTab(browser, { app: app }).adapter.getCachedBootstrap().dailyCore[0].mood, 4);
  assert.deepEqual(browser, {}, 'nothing in the storage of the browser');

  first.adapter.startDemo('2026-01-10');
  assert.equal(first.adapter.stopDemo().dailyCore.length, 1);

  full = true;
  first.adapter.queueDayPatch('2026-01-11', { mood: 2 }, null);
  assert.equal(first.statuses.pop(), 'error');
  assert.equal(first.adapter.getCachedBootstrap().dailyCore.length, 2, 'still there until the app is closed');
});

test('A list with no items, only mood and sleep, keeps the days', function () {
  var store = {};
  var a = openTab(store).adapter;
  a.saveConfigItems([]);
  a.queueDayPatch('2026-01-10', { mood: 4 }, null);
  var again = openTab(store).adapter.getCachedBootstrap();
  assert.equal(again.dailyCore.length, 1);
  assert.equal(again.configItems.length, 0);
});

test('Local: a restore that cannot be saved is refused, and the old days stay', async function () {
  var opts = {};
  var store = {};
  var a = openTab(store, opts).adapter;
  a.queueDayPatch('2026-01-10', { mood: 4 }, null);
  opts.full = true;
  await assert.rejects(a.importBackup({ configItems: [], dailyCore: [], dailyLog: [] }), /cannot save/);
  assert.equal(a.getCachedBootstrap().dailyCore.length, 1);
});

test('Google: changes still queued never reach the sheet after a restore', async function () {
  var calls = [];
  var a = openTab({}, { server: function (name) {
    calls.push(name);
    return name === 'apiSaveDays' ? { ok: true } : { configItems: [], dailyCore: [], dailyLog: [] };
  } }).adapter;
  a.queueDayPatch('2026-01-10', { mood: 1 }, null);
  var done = a.importBackup({ configItems: [], dailyCore: [], dailyLog: [] });
  a.flush();
  await done;
  await wait(500);
  assert.deepEqual(calls, ['apiImportBackup']);
});

test('Local: a failed save is tried again, and then it is on disk', function () {
  var opts = { full: true };
  var store = {};
  var tab = openTab(store, opts);
  tab.adapter.queueDayPatch('2026-01-10', { mood: 4 }, null);
  tab.adapter.flush();
  assert.equal(tab.statuses.pop(), 'error');
  opts.full = false;
  tab.adapter.flush();
  assert.equal(tab.statuses.pop(), 'saved');
  assert.equal(openTab(store).adapter.getCachedBootstrap().dailyCore[0].mood, 4);
});

test('Google: a load that started before a restore does not bring the old days back', async function () {
  var restored = false;
  var db = function (mood) { return { configItems: [], dailyCore: [{ date: '2026-01-10', mood: mood }], dailyLog: [] }; };
  var a = openTab({}, { server: function (name) {
    if (name === 'apiImportBackup') restored = true;
    return name === 'apiImportBackup' ? db(5) : db(restored ? 5 : 1);
  } }).adapter;
  var loading = a.loadBootstrap();
  var restoring = a.importBackup(db(5));
  await Promise.all([loading, restoring]);
  assert.equal(a.getCachedBootstrap().dailyCore[0].mood, 5);
});

test('Google: a saved list says which items this device knew, also after two changes', async function () {
  var sent = [];
  var item = function (id) { return { item_id: id, name: id, active: true }; };
  var a = openTab({}, { server: function (name, arg, more) {
    if (name === 'apiGetBootstrap') return { configItems: [item('a'), item('b')], dailyCore: [], dailyLog: [] };
    sent.push([name, arg.map(function (v) { return v.item_id; }), more]);
    return { ok: true };
  } }).adapter;
  await a.loadBootstrap();
  a.saveConfigItems([item('a')]);
  a.saveConfigItems([item('a'), item('c')]);
  await a.flush();
  assert.deepEqual(plain(sent), [['apiSaveConfigItems', ['a', 'c'], ['a', 'b']]]);
  a.saveConfigItems([item('c')]);
  await a.flush();
  assert.deepEqual(plain(sent[1]), ['apiSaveConfigItems', ['c'], ['a', 'c']]);
});

test('The answers given in the notification go among the days at the time they were given', function () {
  var ctx = { TrackerAuto: Auto };
  vm.createContext(ctx);
  SOURCES.forEach(function (src) { vm.runInContext(src, ctx); });
  var at = Date.parse('2026-05-02T19:30:00.000Z');
  var day = '2026-05-02';
  var db = { configItems: [{ item_id: 'a' }, { item_id: 'b' }], dailyCore: [], dailyLog: [{ date: day, item_id: 'b', value: 1, updated_at: '2026-05-02T20:00:00.000Z' }] };
  var answers = [
    { day: day, what: 'mood', value: 4, time: at }, { day: day, what: 'a', value: -1, time: at + 1000 },
    { day: day, what: 'b', value: -1, time: at + 2000 }, { day: day, what: 'gone', value: 1, time: at + 3000 }
  ];
  var out = plain(ctx.TrackerStorage.applyAnswers(plain(db), answers));
  assert.deepEqual([out.dailyCore[0].mood, out.dailyCore[0].updated_at], [4, '2026-05-02T19:30:00.000Z']);
  assert.deepEqual(out.dailyLog.map(function (l) { return [l.item_id, l.value, l.updated_at]; }), [
    ['b', 1, '2026-05-02T20:00:00.000Z'], // changed later: it stays
    ['a', -1, '2026-05-02T19:30:01.000Z']
  ]);
  assert.deepEqual(plain(ctx.TrackerStorage.applyAnswers(plain(out), answers)), out, 'twice is the same as once');
  out.dailyCore[0].mood = 2;
  out.dailyCore[0].updated_at = '2026-05-02T21:00:00.000Z';
  assert.equal(ctx.TrackerStorage.applyAnswers(out, answers).dailyCore[0].mood, 2);
});

test('Answers are kept by the app until they are saved', function () {
  var files = { tracker_local_db_v2: JSON.stringify({ configItems: [], dailyCore: [], dailyLog: [] }) };
  var full = true;
  var app = { read: function (k) { return files[k] || ''; }, write: function (k, v) { if (full) return false; files[k] = v; return true; } };
  var tab = openTab({}, { app: app });
  var answers = [{ day: '2026-05-02', what: 'mood', value: 4, time: 1777750000000 }];
  assert.equal(tab.adapter.takeAnswers(answers), false);
  full = false;
  assert.equal(tab.adapter.takeAnswers(answers), true);
  assert.equal(JSON.parse(files.tracker_local_db_v2).dailyCore[0].mood, 4);
});
