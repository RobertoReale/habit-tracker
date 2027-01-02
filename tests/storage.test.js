'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var FakeGoogle = require('./helpers/fake-google.js');
var Auto = require('../src/core/auto.js');
var Pack = require('../src/core/pack.js');
var Lock = require('../src/core/lock.js');

var SOURCES = ['../src/data/seed.js', '../src/core/auto.js', '../src/core/pack.js', '../src/ui/storage-adapter.js'].map(function (f) {
  return fs.readFileSync(path.join(__dirname, f), 'utf8');
});

function fakeLocalStorage(store, opts) {
  return {
    getItem: function (k) { return k in store ? store[k] : null; },
    setItem: function (k, v) {
      if (opts && opts.full) throw new Error('QuotaExceededError');
      var used = Object.keys(store).reduce(function (n, other) { return n + (other === k ? 0 : store[other].length); }, 0);
      if (opts && opts.room < used + v.length) throw new Error('QuotaExceededError');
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
  assert.deepEqual(JSON.parse(store.tracker_gas_outbox_v2).days['2026-12-23'], { core: {}, log: {}, auto: { sleep_hours: 8, screen_phone: 1 }, detail: {} });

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
  var cleared = ctx.TrackerStorage.applyAnswers(plain(out), [{ day: day, what: 'a', value: 0, time: at + 4000 }, { day: day, what: 'b', value: 0, time: at }]);
  assert.deepEqual(plain(cleared.dailyLog).map(function (l) { return l.item_id; }), ['b'], '0 clears, unless it was changed later');
  out.dailyCore[0].mood = 2;
  out.dailyCore[0].updated_at = '2026-05-02T21:00:00.000Z';
  assert.equal(ctx.TrackerStorage.applyAnswers(out, answers).dailyCore[0].mood, 2);

  // Mood set earlier (19:00 in seen), then a note bumped rec.updated_at to 20:00: widget mood at 19:30 still wins.
  var withNote = {
    configItems: [],
    dailyCore: [{ date: day, mood: 3, note: 'later', updated_at: '2026-05-02T20:00:00.000Z' }],
    dailyLog: []
  };
  var seen = { 'day|2026-05-02|mood': [Date.parse('2026-05-02T19:00:00.000Z'), 3] };
  var widgetMood = [{ day: day, what: 'mood', value: 5, time: Date.parse('2026-05-02T19:30:00.000Z') }];
  assert.equal(ctx.TrackerStorage.applyAnswers(plain(withNote), widgetMood, seen).dailyCore[0].mood, 5);
  var newerSeen = { 'day|2026-05-02|mood': [Date.parse('2026-05-02T19:45:00.000Z'), 3] };
  assert.equal(ctx.TrackerStorage.applyAnswers(plain(withNote), widgetMood, newerSeen).dailyCore[0].mood, 3);
  var localChanged = {
    configItems: [],
    dailyCore: [{ date: day, mood: 1, note: 'later', updated_at: '2026-05-02T20:00:00.000Z' }],
    dailyLog: []
  };
  assert.equal(ctx.TrackerStorage.applyAnswers(plain(localChanged), widgetMood, seen).dailyCore[0].mood, 1);
});

test('An answer that takes a habit away takes its options and its text too, as a tap in the page does', function () {
  var ctx = { TrackerAuto: Auto };
  vm.createContext(ctx);
  SOURCES.forEach(function (src) { vm.runInContext(src, ctx); });
  var day = '2026-05-02';
  var before = '2026-05-02T10:00:00.000Z';
  var db = {
    configItems: [{ item_id: 'ex' }, { item_id: 'run', parent_id: 'ex' }, { item_id: 'other' }],
    dailyCore: [],
    dailyLog: [
      { date: day, item_id: 'ex', value: 1, detail: 'In the park', updated_at: before }, { date: day, item_id: 'run', value: 1, updated_at: before },
      { date: day, item_id: 'other', value: 1, updated_at: before }, { date: '2026-05-01', item_id: 'run', value: 1, updated_at: before }
    ]
  };
  function after(value, change) {
    var from = plain(db);
    if (change) change(from);
    return plain(ctx.TrackerStorage.applyAnswers(from, [{ day: day, what: 'ex', value: value, time: Date.parse('2026-05-02T19:30:00.000Z') }])).dailyLog
      .map(function (l) { return l.date.slice(-1) + ' ' + l.item_id + ' ' + l.value + (l.detail ? ' ' + l.detail : ''); }).sort();
  }
  assert.deepEqual(after(-1), ['1 run 1', '2 ex -1', '2 other 1']);
  assert.deepEqual(after(0), ['1 run 1', '2 other 1']);
  assert.deepEqual(after(1), ['1 run 1', '2 ex 1 In the park', '2 other 1', '2 run 1']);
  // An option ticked after the answer says that the habit was done: the answer is the old one.
  assert.deepEqual(after(-1, function (x) { x.dailyLog[1].updated_at = '2026-05-02T20:00:00.000Z'; }), ['1 run 1', '2 ex 1 In the park', '2 other 1', '2 run 1']);
});

test('Answers are kept by the app until they are saved', function () {
  var files = { tracker_local_db_v3: JSON.stringify(Pack.packDays({ configItems: [], dailyCore: [], dailyLog: [] })) };
  var full = true;
  var app = { read: function (k) { return files[k] || ''; }, write: function (k, v) { if (full) return false; files[k] = v; return true; } };
  var tab = openTab({}, { app: app });
  var answers = [{ day: '2026-05-02', what: 'mood', value: 4, time: 1777750000000 }];
  assert.equal(tab.adapter.takeAnswers(answers), false);
  full = false;
  assert.equal(tab.adapter.takeAnswers(answers), true);
  assert.equal(Pack.unpack(JSON.parse(files.tracker_local_db_v3)).dailyCore[0].mood, 4);
});

/* ---------- Days that can no longer be read ---------- */

var DB = 'tracker_local_db_v3';
var COPY = 'tracker_local_copy_v1';

/** As if the page had last been opened on an earlier day. */
function anotherDay(store) {
  if (store.tracker_local_copy_day_v1) store.tracker_local_copy_day_v1 = '2026-01-01';
}

test('Unreadable days are never written over: they go aside, and the copy of the last day takes their place', function () {
  var store = {};
  openTab(store).adapter.queueDayPatch('2026-05-01', { mood: 3, note: 'first' }, null);
  openTab(store).adapter.queueDayPatch('2026-05-02', { mood: 4, note: 'second' }, null); // this opening makes the copy
  assert.ok(store[COPY].indexOf('second') === -1 && store[COPY].indexOf('first') !== -1);
  var broken = store[DB] = store[DB].slice(0, -5);
  var tab = openTab(store).adapter;
  assert.deepEqual(plain(tab.getCachedBootstrap().dailyCore).map(function (c) { return c.note; }), ['first']);
  assert.deepEqual([tab.damaged().from, tab.damagedText()], ['copy', broken]);
  assert.match(tab.damaged().day, /^\d{4}-\d{2}-\d{2}$/);
  tab.queueDayPatch('2026-05-03', { mood: 2 }, null);
  assert.equal(openTab(store).adapter.damagedText(), broken, 'still there after a change');

  // A second accident does not take away the first.
  store[DB] = '{"half';
  var again = openTab(store).adapter;
  assert.equal(again.damagedText(), broken + '\n{"half');
  again.hideDamaged();
  assert.equal(openTab(store).adapter.damaged().isSeen, true);
  again.forgetDamaged();
  assert.equal(openTab(store).adapter.damaged(), null);
});

test('Unreadable days without a copy: the page starts empty, and the text is kept', function () {
  ['{"packed":"days","core":[[', 'null', '{}', '[]', '"x"'].forEach(function (text) {
    var store = {};
    store[DB] = text;
    var tab = openTab(store).adapter;
    assert.equal(tab.getCachedBootstrap().dailyCore.length, 0);
    assert.deepEqual([tab.damaged().from, tab.damagedText()], ['', text]);
    tab.queueDayPatch('2026-05-03', { mood: 2 }, null);
    assert.equal(tab.damagedText(), text);
  });
});

test('Unreadable days with the sync on are left to the sync, which knows newer ones', function () {
  var store = {};
  openTab(store).adapter.queueDayPatch('2026-05-01', { mood: 3 }, null);
  openTab(store);
  assert.ok(store[COPY]);
  store.tracker_cloud_state_v1 = JSON.stringify({ on: true });
  store.tracker_cloud_seen_v2 = JSON.stringify({ 'core|2026-05-01|mood': [1777665600000, 3] });
  store[DB] = 'x';
  var tab = openTab(store).adapter;
  assert.equal(tab.hasDays(), false);
  assert.equal(tab.damaged().from, 'sync');
});

test('The copy is made once a day, gives up its place when there is no room, and goes with the days', function () {
  var store = {};
  openTab(store).adapter.queueDayPatch('2026-05-01', { note: 'one' }, null);
  openTab(store).adapter.queueDayPatch('2026-05-01', { note: 'two' }, null);
  openTab(store);
  assert.ok(store[COPY].indexOf('one') !== -1, 'the same day it stays as it was');
  anotherDay(store);
  openTab(store);
  assert.equal(store[COPY], store[DB]);

  var used = Object.keys(store).reduce(function (n, k) { return n + store[k].length; }, 0);
  var tight = openTab(store, { room: used + 20 }).adapter;
  tight.queueDayPatch('2026-05-02', { note: 'a longer text than the room that is left' }, null);
  assert.ok(store[DB].indexOf('a longer text') !== -1);
  assert.equal(store[COPY], undefined);

  ['resetLocalData', 'resetAll'].forEach(function (how) {
    var full = {};
    openTab(full).adapter.queueDayPatch('2026-05-01', { note: 'secret' }, null);
    full.tracker_damaged_v1 = 'secret';
    openTab(full).adapter[how]();
    assert.equal(JSON.stringify(full).indexOf('secret'), -1, how + ' leaves nothing');
  });
  var other = {};
  openTab(other).adapter.queueDayPatch('2026-05-01', { note: 'secret' }, null);
  openTab(other).adapter.writeDays({ configItems: [], dailyCore: [], dailyLog: [] }); // deleted from another device
  assert.equal(JSON.stringify(other).indexOf('secret'), -1);
});

/* ---------- The days of the versions before 1.9 ---------- */

function oldDays() {
  return {
    configItems: [{ item_id: 'a', name: 'A', block: 'habits', active: true, order: 1, created_at: '' }],
    dailyCore: [{ date: '2026-05-01', mood: 3, sleep_hours: 7, sleep_source: 'manual', screen_hours: '', note: 'x', no_symptoms_confirmed: false, symptom_time: '', symptom_context: '', updated_at: '2026-05-01T20:00:00.000Z', auto: '' }],
    dailyLog: [{ date: '2026-05-01', item_id: 'a', value: 1, updated_at: '2026-05-01T20:00:00.000Z' }]
  };
}

test('The days written by an older version are moved, and a tab still open on it loses nothing', function () {
  var seen = { 'log|2026-05-01|a': [1777665600000, 1] };
  var store = { tracker_local_db_v2: JSON.stringify(oldDays()), tracker_cloud_seen_v1: JSON.stringify(seen) };
  var tab = openTab(store);
  assert.deepEqual(plain(tab.adapter.readDays()), oldDays());
  assert.deepEqual(plain(tab.adapter.store.read('tracker_cloud_seen_v2')), seen);
  assert.ok(store.tracker_local_db_v2, 'the old tab still finds its days');
  // Here a day is deleted and one added; in the old tab another one is added.
  tab.adapter.queueDayPatch('2026-05-01', null, { a: 0 });
  tab.adapter.queueDayPatch('2026-05-02', { mood: 5 }, null);
  var old = JSON.parse(store.tracker_local_db_v2);
  var later = new Date(Date.now() + 5000).toISOString();
  old.dailyLog.push({ date: '2026-05-03', item_id: 'a', value: 1, updated_at: later });
  old.dailyCore.push(Object.assign({}, old.dailyCore[0], { date: '2026-05-02', mood: 1, updated_at: '2020-01-01T00:00:00.000Z' }));
  store.tracker_local_db_v2 = JSON.stringify(old);
  var days = plain(openTab(store).adapter.readDays());
  assert.deepEqual(days.dailyLog, [{ date: '2026-05-03', item_id: 'a', value: 1, updated_at: later }], 'the deleted one does not come back');
  assert.deepEqual(days.dailyCore.map(function (c) { return [c.date, c.mood]; }), [['2026-05-01', 3], ['2026-05-02', 5]]);
  assert.deepEqual(Object.keys(store).filter(function (k) { return /_v2$|seen_v1|moved/.test(k); }), ['tracker_cloud_seen_v2']);
});

test('Old days do not come back after a restore or a new start', function () {
  ['resetAll', 'resetLocalData', 'importBackup'].forEach(function (what) {
    var store = { tracker_local_db_v2: JSON.stringify(oldDays()) };
    openTab(store).adapter[what]({ configItems: [], dailyCore: [], dailyLog: [] });
    assert.equal(openTab(store).adapter.readDays().dailyLog.length, 0, what);
  });
});

test('Without room for two copies, the new one takes the place of the old one', function () {
  var store = { tracker_local_db_v2: JSON.stringify(oldDays()) };
  var room = store.tracker_local_db_v2.length + 200;
  var ctx = openTab(store, { room: room });
  assert.deepEqual(plain(ctx.adapter.readDays()), oldDays());
  assert.ok(store.tracker_local_db_v3);
  assert.equal(store.tracker_local_db_v2, undefined);
});

test('Three years of many items take a fifth of the space, and come back the same', function () {
  var db = { configItems: [], dailyCore: [], dailyLog: [] };
  for (var i = 0; i < 1095; i++) {
    var date = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
    var at = new Date(Date.UTC(2024, 0, 1 + i, 20, 1, 2, i % 1000)).toISOString();
    db.dailyCore.push(Object.assign({}, oldDays().dailyCore[0], { date: date, updated_at: at }));
    for (var j = 0; j < 20; j++) db.dailyLog.push({ date: date, item_id: 'hab_' + j, value: 1, updated_at: at });
  }
  var text = JSON.stringify(Pack.packDays(db));
  assert.deepEqual(Pack.unpack(JSON.parse(text)), db);
  assert.ok(text.length * 5 < JSON.stringify(db).length, text.length + ' of ' + JSON.stringify(db).length);
});

test('What is unusual is packed without changing it', function () {
  var db = oldDays();
  db.dailyLog.push({ date: '2026-05-01', item_id: 'a', value: 2, updated_at: '' }, { date: '2026-05-01', item_id: 'b', value: 1, updated_at: '2026-05-01T20:00:00Z', more: 1 });
  db.dailyCore.push(Object.assign({}, db.dailyCore[0], { date: '2026-05-02', updated_at: 'yesterday', later: { x: 1 } }));
  assert.deepEqual(Pack.unpack(JSON.parse(JSON.stringify(Pack.packDays(db)))), db);
  var state = { 'day|2026-05-01|sleep': [2, [7, 'manual'], 1], 'log|2026-05-01|a': [1777665600000, null], 'typed|2026-05-01|item:met_steps': [1777665600001, true],
    'pref|language': [1, 'it'], 'item|a': [1, { name: 'A' }], 'day|2026-05-02|mood': [1, 3], 'day|2026-05-01|new:kind': [5, 'x'] };
  assert.deepEqual(Pack.unpack(JSON.parse(JSON.stringify(Pack.packState(state)))), state);
});

test('Only a large file goes to Google compressed, and a damaged one is recognised', async function () {
  assert.equal(await Pack.squeeze('{"small":1}'), '{"small":1}');
  assert.equal(await Pack.unsqueeze('{"small":1}'), '{"small":1}');
  var large = JSON.stringify({ format: 'habit-tracker-sync', version: 1, data: 'perché '.repeat(200000) });
  var sent = await Pack.squeeze(large);
  assert.ok(sent.length * 8 < large.length);
  assert.equal(await Pack.unsqueeze(sent), large);
  assert.throws(function () { require('../src/core/sync.js').decode(sent); }, /newer version/, 'what an older version says');
  await assert.rejects(Pack.unsqueeze(sent.slice(0, 400) + '"}'), /cannot be read/);
});

test('A backup with a password opens only with it', async function () {
  var text = JSON.stringify(oldDays());
  var file = await Lock.lock(text, 'perché no');
  assert.ok(file.indexOf('2026-05-01') === -1);
  var parsed = JSON.parse(file);
  assert.equal(Lock.isLocked(parsed), true);
  assert.equal(Lock.isLocked(JSON.parse(text)), false);
  assert.equal(await Lock.unlock(parsed, 'perche\u0301 no'), text, 'the same letters from another keyboard');
  await assert.rejects(Lock.unlock(parsed, 'perche no'), /Wrong password/);
  await assert.rejects(Lock.unlock(Object.assign({}, parsed, { data: 'AAAA' + parsed.data.slice(4) }), 'perché no'), /Wrong password/);
  await assert.rejects(Lock.unlock(Object.assign({}, parsed, { rounds: 1e12 }), 'perché no'), /damaged/);
  await assert.rejects(Lock.unlock(Object.assign({}, parsed, { version: 2 }), 'perché no'), /newer version/);
  assert.notEqual(JSON.parse(await Lock.lock(text, 'perché no')).data, parsed.data);
});

test('Local and Google: per-item text details save, pack and clear when turned off', function () {
  var store = {};
  var tab = openTab(store).adapter;
  tab.queueDayPatch('2026-12-20', null, { hab_read: 1 }, { hab_read: 'Chapter 5' });
  var reopened = openTab(store).adapter.getCachedBootstrap();
  assert.equal(reopened.dailyLog[0].detail, 'Chapter 5');

  // Updating value > 0 preserves existing detail; turning off (-1 or 0) drops it.
  tab.queueDayPatch('2026-12-20', null, { hab_read: 2 });
  assert.equal(openTab(store).adapter.getCachedBootstrap().dailyLog[0].detail, 'Chapter 5');
  tab.queueDayPatch('2026-12-20', null, { hab_read: -1 });
  assert.equal(openTab(store).adapter.getCachedBootstrap().dailyLog[0].detail, undefined);
});
