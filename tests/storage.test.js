'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var FakeGoogle = require('./helpers/fake-google.js');

var SOURCES = ['../src/data/seed.js', '../src/ui/storage-adapter.js'].map(function (f) {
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
      arg.forEach(function (d) { srv.days[d.date] = Object.assign(srv.days[d.date] || {}, d.corePatch); });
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
