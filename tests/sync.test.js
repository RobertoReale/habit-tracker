'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var Sync = require('../src/core/sync.js');
var Auto = require('../src/core/auto.js');

var CLOUD = ['../src/core/auto.js', '../src/core/pack.js', '../src/core/sync.js', '../src/ui/cloud.js'].map(function (f) {
  return fs.readFileSync(path.join(__dirname, f), 'utf8');
});

function plain(x) {
  return JSON.parse(JSON.stringify(x));
}

function item(id, name) {
  return {
    item_id: id, name: name || id, block: 'habits', group: '', input_type: 'boolean', active: true, order: 1,
    weekly_goal: '', polarity: 'positive', parent_id: '', created_at: '', archived_at: '', daily_goal: '', paused: '',
    detail_mode: '', detail_prompt: ''
  };
}

function day(date, fields) {
  return Object.assign({
    date: date, mood: '', sleep_hours: '', sleep_source: 'manual', screen_hours: '', note: '', no_symptoms_confirmed: false,
    symptom_time: '', symptom_context: '', updated_at: '2026-12-01T10:00:00.000Z', auto: ''
  }, fields);
}

function emptyDb(items) {
  return { configItems: items || [item('a')], dailyCore: [], dailyLog: [] };
}

/** The file in Google Drive, shared by the devices of one user. */
function createDrive() {
  return { text: '', online: true, signedIn: true, writes: 0, reads: 0, looks: 0 };
}

/** A device with its own days. `edit` changes them as the page does. */
function createDevice(drive, db) {
  var timers = [];
  var ctx = {
    setTimeout: function (run, ms) { return timers.push({ run: run, ms: ms }); },
    clearTimeout: function (id) { if (id) timers[id - 1] = null; }
  };
  vm.createContext(ctx);
  CLOUD.forEach(function (src) { vm.runInContext(src, ctx); });
  var files = {};
  var device = { db: db || emptyDb(), busy: false, shown: 0, files: files, settings: {}, visible: true };
  var known = '';
  function reach(answer) {
    return function (arg) {
      return new Promise(function (resolve, reject) {
        setImmediate(function () {
          var code = !drive.online ? 'offline' : !drive.signedIn ? 'signin' : '';
          if (code) return reject(Object.assign(new Error(code), { code: code }));
          resolve(answer(arg));
        });
      });
    };
  }
  /** Runs the timer that asks Google every few seconds. */
  device.tick = async function () {
    var i = timers.findIndex(function (t) { return t && t.ms >= 3000 && t.ms <= 10000; });
    var timer = timers[i];
    timers[i] = null;
    timer.run();
    for (var n = 0; n < 30; n++) await new Promise(setImmediate);
  };
  device.link = {
    connect: reach(function () { return 'me@example.com'; }),
    disconnect: function () { return Promise.resolve(''); },
    read: reach(function () { drive.reads++; known = drive.text; return drive.text; }),
    write: reach(function (text) { drive.writes++; known = drive.text = text; return ''; }),
    changed: reach(function () { drive.looks++; return drive.text !== known; })
  };
  device.cloud = ctx.TrackerCloud.createCloud(device.link, {
    store: {
      read: function (k) { return files[k] ? JSON.parse(files[k]) : null; },
      write: function (k, v) { files[k] = JSON.stringify(v); return true; },
      remove: function (k) { delete files[k]; }
    },
    readDays: function () { return Object.assign(plain(device.db), { settings: plain(device.settings) }); },
    takeSettings: function (settings) { Object.assign(device.settings, plain(settings)); },
    isVisible: function () { return device.visible; },
    hasDays: function () { return !device.lost; },
    writeDays: function (next) {
      if (device.full) return false;
      device.db = plain(next);
      device.lost = false;
      return true;
    },
    isEmpty: function () { return device.db.dailyCore.length + device.db.dailyLog.length === 0; },
    isBusy: function () { return device.busy; },
    onDays: function () { device.shown++; device.busy = false; },
    onStatus: function () {}
  });
  device.edit = function (change) {
    change(device.db);
    device.cloud.changed();
  };
  device.set = function (date, fields) {
    device.edit(function (d) {
      var row = d.dailyCore.filter(function (c) { return c.date === date; })[0];
      if (!row) d.dailyCore.push(row = day(date, {}));
      Object.assign(row, fields, { updated_at: new Date().toISOString() });
    });
  };
  device.get = function (date) {
    return device.db.dailyCore.filter(function (c) { return c.date === date; })[0] || {};
  };
  return device;
}

function content(device) {
  var db = plain(device.db);
  db.dailyCore.forEach(function (c) { delete c.updated_at; });
  db.dailyLog.forEach(function (l) { delete l.updated_at; });
  var byKey = function (a, b) { return JSON.stringify(a) < JSON.stringify(b) ? -1 : 1; };
  return { configItems: db.configItems.sort(byKey), dailyCore: db.dailyCore.sort(byKey), dailyLog: db.dailyLog.sort(byKey) };
}

test('Days, items and log come back the same after a trip through the file', function () {
  var db = {
    configItems: [item('a', 'Exercise'), Object.assign(item('b'), { order: 2, weekly_goal: 3, active: false })],
    dailyCore: [
      day('2026-12-01', { mood: 4, sleep_hours: 7.5, screen_hours: 2, note: 'Hi | "there"', no_symptoms_confirmed: true }),
      day('2026-12-02', { mood: 2, sleep_hours: 0, sleep_source: 'fitbit_import', symptom_time: 'morning', symptom_context: 'x' })
    ],
    dailyLog: [{ date: '2026-12-01', item_id: 'a', value: 1, updated_at: '2026-12-01T10:00:00.000Z' }],
    settings: { language: 'it', tipDone: true, extras: { list: [item('a')] } }
  };
  var state = Sync.stamp({}, Sync.flatten(db), 5e12);
  assert.deepEqual(plain(Sync.inflate(Sync.decode(Sync.encode(state)))), db);
  assert.equal(Sync.encode(Sync.stamp(state, Sync.flatten(db), 6e12)), Sync.encode(state), 'nothing changed, nothing to write');
});

test('A file that is not understood is an error, never an empty one', function () {
  assert.deepEqual(Sync.decode(''), {});
  assert.throws(function () { Sync.decode('{"format":"habit-tracker-sync"'); }, /cannot be read/);
  assert.throws(function () { Sync.decode('{}'); }, /cannot be read/);
  assert.throws(function () { Sync.decode('{"format":"habit-tracker-sync","version":2,"data":{}}'); }, /newer version/);
  var odd = Sync.decode(JSON.stringify({ format: 'habit-tracker-sync', version: 1, data: {
    'day|2026-12-01|mood': [5, 3], 'day|2026-12-01|other': [5, 3], 'item|"><b>': [5, item('x')], 'log|x|a': [5, 1], 'log|2026-12-01|a': ['5', 1], 'day|2026-12-02|mood': [5, {}]
  } }));
  assert.deepEqual(Object.keys(odd), ['day|2026-12-01|mood', 'day|2026-12-01|other']);
  assert.equal(Sync.inflate(odd).dailyCore[0].other, undefined, 'kept for the newer versions, not used');
});

test('A new device takes what is in Google instead of adding the list it started with', async function () {
  var drive = createDrive();
  var phone = createDevice(drive, emptyDb([item('mine')]));
  phone.set('2026-12-10', { mood: 4 });
  await phone.cloud.connect();
  var pc = createDevice(drive, emptyDb([item('default1'), item('default2')]));
  pc.busy = true; // still choosing the items
  await pc.cloud.connect();
  assert.deepEqual(content(pc), content(phone));
  assert.equal(pc.shown, 1);
  assert.equal(drive.writes, 1, 'nothing to add');
});

test('With nothing in Google, a device still choosing its items does not write them yet', async function () {
  var drive = createDrive();
  var pc = createDevice(drive);
  pc.busy = true;
  await pc.cloud.connect();
  assert.equal(drive.writes, 0);
  pc.busy = false;
  await pc.cloud.sync();
  assert.equal(drive.writes, 1);
});

test('Two devices that already have days put them together', async function () {
  var drive = createDrive();
  var a = createDevice(drive, emptyDb([item('a')]));
  var b = createDevice(drive, emptyDb([item('b')]));
  a.set('2026-12-10', { mood: 4 });
  b.set('2026-12-11', { mood: 2 });
  b.edit(function (d) { d.dailyLog.push({ date: '2026-12-10', item_id: 'b', value: 1, updated_at: '' }); });
  await a.cloud.connect();
  await b.cloud.connect();
  await a.cloud.sync();
  assert.deepEqual(content(a), content(b));
  assert.equal(a.db.dailyCore.length, 2);
  assert.equal(a.db.configItems.length, 2);
});

test('Different fields of the same day changed on two devices are both kept; for the same field the last one wins', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-10', { mood: 3, note: 'first' });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  drive.online = false;
  a.set('2026-12-10', { mood: 5 });
  await a.cloud.sync();
  assert.equal(a.cloud.status().problem.code, 'offline');
  await new Promise(function (r) { setTimeout(r, 5); });
  b.set('2026-12-10', { note: 'second' });
  b.set('2026-12-10', { mood: 1 });
  await b.cloud.sync();
  drive.online = true;
  await a.cloud.sync();
  await b.cloud.sync();
  await a.cloud.sync();
  assert.deepEqual(content(a), content(b));
  assert.equal(a.get('2026-12-10').mood, 1);
  assert.equal(a.get('2026-12-10').note, 'second');
  assert.equal(a.cloud.status().problem, null);
});

test('What is deleted on one device is deleted on the other, and does not come back', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-10', { mood: 3, sleep_hours: 8 });
  a.edit(function (d) { d.dailyLog.push({ date: '2026-12-10', item_id: 'a', value: 1, updated_at: '' }); });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  b.edit(function (d) { d.dailyLog = []; });
  b.set('2026-12-10', { sleep_hours: '' });
  await b.cloud.sync();
  await a.cloud.sync();
  await b.cloud.sync();
  assert.deepEqual(a.db.dailyLog, []);
  assert.equal(a.get('2026-12-10').sleep_hours, '');
  assert.equal(a.get('2026-12-10').mood, 3);
  assert.deepEqual(content(a), content(b));
});

test('The order chosen on one device is that of the others; chosen on two at once, it ends up the same', async function () {
  function order(device) {
    return device.db.configItems.slice().sort(function (x, y) { return x.order - y.order || (x.item_id < y.item_id ? -1 : 1); }).map(function (v) { return v.item_id; }).join('');
  }
  function put(device, ids) {
    device.edit(function (d) { d.configItems.forEach(function (v) { v.order = ids.indexOf(v.item_id) + 1; }); });
  }
  var drive = createDrive();
  var a = createDevice(drive, emptyDb('abcde'.split('').map(function (id, i) { return Object.assign(item(id), { order: i + 1 }); })));
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  put(a, 'eabcd');
  await a.cloud.sync();
  await b.cloud.sync();
  assert.equal(order(b).replace(/[^a-e]/g, ''), 'eabcd');
  put(a, 'aebcd');
  put(b, 'eabdc');
  for (var i = 0; i < 2; i++) {
    await a.cloud.sync();
    await b.cloud.sync();
  }
  await a.cloud.sync();
  assert.equal(order(a), order(b));
  assert.equal(order(a).split('').sort().join(''), 'abcde', 'nothing is lost');
});

test('A typed value wins over an automatic one, even if that arrives later', async function () {
  var drive = createDrive();
  var phone = createDevice(drive);
  phone.set('2026-12-09', { mood: 3 });
  await phone.cloud.connect();
  var pc = createDevice(drive);
  await pc.cloud.connect();

  function arrive(value) {
    phone.edit(function (d) {
      var row = d.dailyCore.filter(function (c) { return c.date === '2026-12-10'; })[0];
      if (!row) d.dailyCore.push(row = day('2026-12-10', {}));
      Object.assign(row, Auto.merge(row, {}, { sleep_hours: value }).corePatch, { updated_at: new Date().toISOString() });
    });
  }
  arrive(6);
  await phone.cloud.sync();
  await pc.cloud.sync();
  assert.equal(pc.get('2026-12-10').sleep_hours, 6);
  assert.ok(Auto.isAutomatic(pc.get('2026-12-10'), {}, 'sleep_hours'));
  arrive(6.5);
  await phone.cloud.sync();
  await pc.cloud.sync();
  assert.equal(pc.get('2026-12-10').sleep_hours, 6.5, 'a newer automatic value replaces the older one');

  pc.set('2026-12-10', { sleep_hours: 8 });
  await pc.cloud.sync();
  await new Promise(function (r) { setTimeout(r, 5); });
  arrive(7);
  await phone.cloud.sync();
  await pc.cloud.sync();
  assert.equal(phone.get('2026-12-10').sleep_hours, 8);
  assert.equal(pc.get('2026-12-10').sleep_hours, 8);
  arrive(7.5);
  await phone.cloud.sync();
  assert.equal(phone.get('2026-12-10').sleep_hours, 8, 'also from then on');
});

test('Automatic values stay automatic after starting again, and a typed one still wins', function () {
  var auto = day('2026-12-10', { sleep_hours: 7, sleep_source: 'health_connect', auto: '{"sleep_hours":7}', updated_at: '2026-12-10T08:00:00.000Z' });
  var before = Sync.stamp({}, Sync.flatten({ configItems: [], dailyCore: [auto], dailyLog: [] }), 5e12);
  var erased = Sync.replace(before, {}, 5e12);
  var again = Sync.stamp(erased, Sync.flatten({ configItems: [], dailyCore: [auto], dailyLog: [] }), 6e12);
  var kept = Sync.inflate(Sync.decode(Sync.encode(again))).dailyCore[0];
  assert.ok(Auto.isAutomatic(kept, {}, 'sleep_hours'));
  var typed = Sync.stamp(erased, Sync.flatten({ configItems: [], dailyCore: [day('2026-12-10', { sleep_hours: 9 })], dailyLog: [] }), 1);
  assert.equal(Sync.inflate(Sync.merge(again, typed)).dailyCore[0].sleep_hours, 9);
  assert.equal(Sync.inflate(Sync.merge(typed, again)).dailyCore[0].sleep_hours, 9);
});

test('"None today" on one device and a symptom on another: the symptom stays', async function () {
  var drive = createDrive();
  var symptom = Object.assign(item('s'), { block: 'symptoms' });
  var a = createDevice(drive, emptyDb([symptom]));
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  a.set('2026-12-10', { no_symptoms_confirmed: true });
  b.edit(function (d) { d.dailyLog.push({ date: '2026-12-10', item_id: 's', value: 2, updated_at: new Date().toISOString() }); });
  for (var i = 0; i < 2; i++) {
    await a.cloud.sync();
    await b.cloud.sync();
  }
  assert.deepEqual(content(a), content(b));
  assert.equal(a.get('2026-12-10').no_symptoms_confirmed, false);
  assert.equal(a.db.dailyLog.length, 1);
});

test('A change made while Google is answering is not lost', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  b.set('2026-12-11', { mood: 5 });
  await b.cloud.sync();
  var going = a.cloud.sync();
  a.set('2026-12-10', { mood: 1 });
  await going;
  await a.cloud.sync();
  assert.equal(a.get('2026-12-10').mood, 1);
  assert.equal(a.get('2026-12-11').mood, 5);
  assert.equal(Sync.decode(drive.text)['day|2026-12-10|mood'][1], 1);
});

test('When the device cannot save, what is in Google is not touched', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  b.full = true;
  await b.cloud.connect();
  assert.match(b.cloud.status().problem.message, /cannot save/);
  assert.equal(drive.writes, 1);
  b.full = false;
  await b.cloud.sync();
  assert.deepEqual(content(a), content(b));
});

test('Starting again everywhere empties Google and the other devices; without a network nothing happens', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  drive.online = false;
  await assert.rejects(a.cloud.replace({ configItems: [], dailyCore: [], dailyLog: [] }));
  assert.equal(a.db.dailyCore.length, 1);
  drive.online = true;
  await a.cloud.replace({ configItems: [], dailyCore: [], dailyLog: [] });
  a.db = emptyDb([item('new')]);
  a.cloud.changed();
  await b.cloud.sync();
  assert.equal(b.db.dailyCore.length, 0);
  await a.cloud.sync();
  await b.cloud.sync();
  assert.deepEqual(b.db.configItems.map(function (v) { return v.item_id; }), ['new']);
  assert.ok(!drive.text.includes('"mood"'));
});

test('An item chosen again after starting from zero is not deleted by the old deletion', async function () {
  var drive = createDrive();
  var a = createDevice(drive, emptyDb([item('a'), item('b')]));
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  await a.cloud.replace({ configItems: [], dailyCore: [], dailyLog: [] });
  await a.cloud.disconnect();
  a.db = emptyDb([item('a')]);
  a.set('2026-12-11', { mood: 2 });
  await a.cloud.connect();
  assert.deepEqual(a.db.configItems.map(function (v) { return v.item_id; }), ['a']);
  assert.equal(a.db.dailyCore.length, 1);
});

test('An item deleted on one device while another logs it stays, with its value', async function () {
  var drive = createDrive();
  var a = createDevice(drive, emptyDb([item('a'), item('b')]));
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  a.edit(function (d) { d.configItems = [item('a')]; });
  b.edit(function (d) { d.dailyLog.push({ date: '2026-12-10', item_id: 'b', value: 1, updated_at: new Date().toISOString() }); });
  await a.cloud.sync();
  await b.cloud.sync();
  await a.cloud.sync();
  assert.deepEqual(content(a), content(b));
  assert.equal(a.db.configItems.length, 2);
  a.edit(function (d) { d.configItems = [item('a')]; d.dailyLog = []; });
  await a.cloud.sync();
  await b.cloud.sync();
  assert.equal(b.db.configItems.length, 1, 'without values it can still be deleted');
});

/** Two devices with Exercise, done on 10 and 11 December, and Running, one of its options. */
async function twoWithOptions() {
  var drive = createDrive();
  var run = Object.assign(item('run', 'Running'), { parent_id: 'ex' });
  var a = createDevice(drive, emptyDb([item('ex', 'Exercise'), run, item('other')]));
  a.edit(function (d) {
    ['2026-12-10', '2026-12-11'].forEach(function (date) { d.dailyLog.push({ date: date, item_id: 'ex', value: 1, updated_at: '2026-12-11T10:00:00.000Z' }); });
  });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  return [a, b];
}

function deleteExercise(d) {
  d.configItems = d.configItems.filter(function (v) { return v.item_id === 'other'; });
  d.dailyLog = [];
}

function idsOf(device) {
  return device.db.configItems.map(function (v) { return v.item_id; }).sort();
}

test('A habit deleted on one device while another logs one of its options stays, with that day', async function () {
  for (var first = 0; first < 2; first++) {
    var both = await twoWithOptions();
    both[0].edit(deleteExercise);
    // The habit was already done on that day: only the option is new.
    both[1].edit(function (d) { d.dailyLog.push({ date: '2026-12-10', item_id: 'run', value: 1, updated_at: new Date().toISOString() }); });
    for (var turn = 0; turn < 4; turn++) await both[(first + turn) % 2].cloud.sync();
    assert.deepEqual(content(both[0]), content(both[1]));
    assert.deepEqual(idsOf(both[0]), ['ex', 'other', 'run']);
    assert.deepEqual(both[0].db.dailyLog.map(function (l) { return [l.date, l.item_id, l.value]; }).sort(), [['2026-12-10', 'ex', 1], ['2026-12-10', 'run', 1]]);

    both[1].edit(deleteExercise);
    for (var again = 0; again < 3; again++) await both[(again + 1) % 2].cloud.sync();
    assert.deepEqual(idsOf(both[0]), ['other'], 'it can still be deleted');
  }
});

test('A habit deleted on one device while another adds an option to it stays: without it the option would be nowhere', async function () {
  var both = await twoWithOptions();
  both[0].edit(deleteExercise);
  both[1].edit(function (d) { d.configItems.push(Object.assign(item('swim', 'Swimming'), { parent_id: 'ex' })); });
  for (var turn = 0; turn < 4; turn++) await both[turn % 2].cloud.sync();
  assert.deepEqual(content(both[0]), content(both[1]));
  assert.deepEqual(idsOf(both[0]), ['ex', 'other', 'swim']);
});

test('The same option added on two devices before they meet becomes one, with the days of both, in any order', async function () {
  for (var first = 0; first < 2; first++) {
    var both = await twoWithOptions();
    var add = function (device, id, name, date) {
      device.edit(function (d) {
        d.configItems.push(Object.assign(item(id, name), { parent_id: 'ex' }));
        d.dailyLog.push({ date: date, item_id: id, value: 1, updated_at: new Date().toISOString() });
      });
    };
    add(both[0], 'z1', 'Swimming', '2026-12-10');
    add(both[1], 'k2', 'swimming ', '2026-12-11');
    add(both[1], 'k3', 'Yoga', '2026-12-11');
    for (var turn = 0; turn < 4; turn++) await both[(first + turn) % 2].cloud.sync();
    assert.deepEqual(content(both[0]), content(both[1]));
    assert.deepEqual(idsOf(both[0]), ['ex', 'k2', 'k3', 'other', 'run']);
    var ticked = function () { return both[0].db.dailyLog.filter(function (l) { return l.item_id !== 'ex'; }).map(function (l) { return l.date.slice(-2) + l.item_id; }).sort(); };
    assert.deepEqual(ticked(), ['10k2', '11k2', '11k3']);

    // From here on it is like any other: what is taken away stays away.
    both[0].edit(function (d) { d.dailyLog = d.dailyLog.filter(function (l) { return l.item_id !== 'k2' || l.date !== '2026-12-10'; }); });
    for (var again = 0; again < 4; again++) await both[again % 2].cloud.sync();
    assert.deepEqual(ticked(), ['11k2', '11k3']);
    assert.deepEqual(content(both[0]), content(both[1]));
  }
});

test('Keeping only some days also deletes those this device has never seen', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  b.set('2026-12-10', { mood: 1 });
  b.set('2026-12-11', { mood: 5 });
  await b.cloud.sync();
  var backup = { configItems: [item('a')], dailyCore: [day('2026-12-10', { mood: 3 })], dailyLog: [] };
  await a.cloud.replace(backup);
  a.db = plain(backup);
  a.cloud.changed();
  await a.cloud.sync();
  await b.cloud.sync();
  assert.deepEqual(content(a), content(b));
  assert.equal(b.db.dailyCore.length, 1);
  assert.equal(b.get('2026-12-10').mood, 3);
});

test('Automatic values of the same day from two devices are added up, and stay automatic', async function () {
  var drive = createDrive();
  var phone = createDevice(drive);
  phone.set('2026-12-09', { mood: 3 });
  await phone.cloud.connect();
  var pc = createDevice(drive);
  await pc.cloud.connect();
  function arrive(device, values) {
    device.edit(function (d) {
      var row = d.dailyCore.filter(function (c) { return c.date === '2026-12-10'; })[0];
      if (!row) d.dailyCore.push(row = day('2026-12-10', {}));
      Object.assign(row, Auto.merge(row, {}, values).corePatch);
    });
  }
  arrive(phone, { sleep_hours: 7, screen_phone: 1.5 });
  arrive(pc, { screen_pc: 2 });
  for (var i = 0; i < 3; i++) {
    await phone.cloud.sync();
    await pc.cloud.sync();
  }
  assert.deepEqual(content(phone), content(pc));
  assert.equal(pc.get('2026-12-10').screen_hours, 3.5);
  arrive(phone, { sleep_hours: 7.5, screen_phone: 2 });
  assert.equal(phone.get('2026-12-10').sleep_hours, 7.5);
  assert.equal(phone.get('2026-12-10').screen_hours, 4);
});

test('A change that was not sent keeps its own time: a later one on another device wins', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-09', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  a.set('2026-12-10', { mood: 1 }); // and the page is closed before it is sent
  await new Promise(function (r) { setTimeout(r, 5); });
  b.set('2026-12-10', { mood: 5 });
  await b.cloud.sync();
  await new Promise(function (r) { setTimeout(r, 5); });
  await a.cloud.sync();
  assert.equal(a.get('2026-12-10').mood, 5);
});

test('With another account nothing that was deleted before is deleted there', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.link.where = 'one';
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  a.set('2026-12-10', { mood: '' });
  await a.cloud.sync();
  var other = createDevice({ text: '', online: true, signedIn: true });
  other.set('2026-12-10', { mood: 4 });
  drive.text = Sync.encode(Sync.stamp({}, Sync.flatten(other.db), 1));
  drive.text = drive.text.replace(/\[\d{13},4\]/, '[1000000000000,4]');
  a.link.where = 'two';
  await a.cloud.connect();
  assert.equal(a.get('2026-12-10').mood, 4);
});

test('After stopping, a device keeps its days and no longer follows; starting again puts them together', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  a.set('2026-12-10', { mood: 3 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  await b.cloud.disconnect();
  assert.deepEqual(Object.keys(b.files), []);
  a.set('2026-12-11', { mood: 5 });
  await a.cloud.sync();
  await b.cloud.sync();
  assert.equal(b.db.dailyCore.length, 1);
  b.set('2026-12-12', { mood: 1 });
  await b.cloud.connect();
  await a.cloud.sync();
  assert.equal(a.db.dailyCore.length, 3);
  assert.deepEqual(content(a), content(b));
});

test('The settings follow the user: the last choice wins, and nobody deletes the one it does not know', async function () {
  var drive = createDrive();
  var a = createDevice(drive);
  var b = createDevice(drive);
  a.settings = { diary: 'all', language: 'it' };
  await a.cloud.connect();
  await b.cloud.connect();
  assert.deepEqual(b.settings, { diary: 'all', language: 'it' });

  b.settings.language = 'en';
  await b.cloud.sync();
  delete a.settings.diary; // as in a version that has never heard of it
  await a.cloud.sync();
  assert.deepEqual(a.settings, { diary: 'all', language: 'en' });
  await b.cloud.sync();
  assert.deepEqual(b.settings, { diary: 'all', language: 'en' });
  assert.equal(drive.writes, 2);

  // Starting again deletes the days, not the settings
  await a.cloud.replace(emptyDb([]));
  await b.cloud.sync();
  assert.equal(b.db.configItems.length, 0);
  assert.deepEqual(b.settings, { diary: 'all', language: 'en' });
});

test('With only settings in Google, a new device keeps its own list', async function () {
  var drive = createDrive();
  drive.text = Sync.encode({ 'pref|language': [5e11, 'it'] });
  var a = createDevice(drive, emptyDb([item('mine')]));
  await a.cloud.connect();
  assert.equal(a.db.configItems[0].item_id, 'mine');
  assert.deepEqual(a.settings, { language: 'it' });
});

test('While the page is in front, a change made elsewhere arrives by itself, and the file is read only then', async function () {
  var drive = createDrive();
  var phone = createDevice(drive);
  var pc = createDevice(drive);
  await phone.cloud.connect();
  await pc.cloud.connect();
  pc.cloud.follow();
  await pc.tick(); // the phone may have written after the last reading
  var reads = drive.reads;
  await pc.tick();
  await pc.tick();
  assert.equal(drive.reads, reads);

  phone.set('2026-12-20', { mood: 5 });
  await phone.cloud.sync();
  await pc.tick();
  assert.equal(pc.get('2026-12-20').mood, 5);

  pc.visible = false;
  var looks = drive.looks;
  await pc.tick();
  assert.equal(drive.looks, looks, 'nobody is looking');

  // Without a network it says so, and does not insist at every look
  pc.visible = true;
  drive.online = false;
  await pc.tick();
  assert.equal(pc.cloud.status().problem.code, 'offline');
  drive.online = true;
  await pc.tick();
  assert.equal(drive.looks, looks);
  pc.cloud.wake();
  await pc.cloud.sync();
  assert.equal(pc.cloud.status().problem, null);
});

/** A browser in which Google answers `answers[n]` to the n-th hidden frame: the fields of google.html, or null for a page of its own. */
function createBrowser(answers, options) {
  var files = Object.assign({}, options && options.files);
  var listeners = [];
  var out = { files: files, frames: [], trips: [], calls: [], refuse: 0, now: Date.now() };
  var ctx = {
    URL: URL, URLSearchParams: URLSearchParams, navigator: { onLine: true },
    Date: Object.assign(function () {}, { now: function () { return out.now; } }),
    setTimeout: function (run, ms) { return ms < 5000 ? setTimeout(run, 1) : 0; }, clearTimeout: function () {},
    crypto: require('node:crypto').webcrypto,
    location: { href: 'https://example.com/tracker/?x=1', origin: 'https://example.com', assign: function (url) { out.trips.push(new URL(url)); } },
    addEventListener: function (type, cb) { listeners.push(cb); },
    removeEventListener: function (type, cb) { listeners = listeners.filter(function (l) { return l !== cb; }); },
    fetch: function (url, o) {
      if (url === 'https://accounts.google.com/') return options && options.unreachable ? Promise.reject(new Error('no network')) : Promise.resolve({});
      if (url === 'https://server.example/') {
        var said = options.server(JSON.parse(o.body));
        return Promise.resolve({ ok: said.status === 200, json: function () { return Promise.resolve(said.body); } });
      }
      out.calls.push(o.headers.Authorization);
      var status = out.refuse > 0 ? (out.refuse--, 401) : 200;
      return Promise.resolve({ status: status, ok: status === 200, text: function () { return Promise.resolve('{"files":[]}'); } });
    },
    document: {
      createElement: function () { return { remove: function () {}, contentWindow: {} }; },
      body: {
        appendChild: function (frame) {
          var url = new URL(frame.src);
          var answer = answers[out.frames.length];
          out.frames.push(url);
          setImmediate(function () {
            if (answer) {
              listeners.slice().forEach(function (l) {
                l({ origin: 'https://evil.example', source: frame.contentWindow, data: { trackerGoogle: { access_token: 'evil', state: url.searchParams.get('state') } } });
                l({ origin: 'https://example.com', source: frame.contentWindow, data: { trackerGoogle: Object.assign({ state: url.searchParams.get('state') }, answer) } });
              });
            }
            frame.onload();
          });
        }
      }
    }
  };
  vm.createContext(ctx);
  CLOUD.forEach(function (src) { vm.runInContext(src, ctx); });
  out.open = function () {
    out.link = ctx.TrackerCloud.browserLink('client', {
      store: {
        read: function (k) { return files[k] ? JSON.parse(files[k]) : null; },
        write: function (k, v) { files[k] = JSON.stringify(v); return true; },
        remove: function (k) { delete files[k]; }
      },
      mayLeave: function () { return !(options && options.busy); },
      beforeLeaving: function () {}
    }, options && options.server ? 'https://server.example/' : '');
    return out;
  };
  out.access = function () { return JSON.parse(files.tracker_google_access_v1 || '{}'); };
  return out.open();
}

test('In the browser the access is remembered when the page opens again, and renewed without a click', async function () {
  var b = createBrowser([{ access_token: 'one', expires_in: '3599' }, { access_token: 'two', expires_in: '3599' }, { access_token: 'three' }]);
  await b.link.read();
  assert.equal(b.frames[0].searchParams.get('prompt'), 'none');
  assert.equal(b.frames[0].searchParams.get('redirect_uri'), 'https://example.com/tracker/google.html');
  await b.open().link.read();
  assert.deepEqual(b.calls, ['Bearer one', 'Bearer one']);
  assert.equal(b.frames.length, 1);

  b.now += 3600000;
  await Promise.all([b.link.read(), b.link.read()]);
  assert.equal(b.frames.length, 2, 'asked once for both');
  assert.equal(b.calls[3], 'Bearer two');

  b.refuse = 1; // ended before its time
  await b.link.read();
  assert.equal(b.calls[5], 'Bearer three');
  await b.link.disconnect();
  assert.equal(b.files.tracker_google_access_v1, undefined);
});

test('Where Google cannot answer in a frame, the page goes there and back once, then it is up to a click', async function () {
  var refused = { error: 'interaction_required' };
  var b = createBrowser([refused, refused, refused]);
  b.link.read(); // the page is about to go: no answer
  for (var i = 0; i < 20; i++) await new Promise(setImmediate);
  assert.equal(b.trips.length, 1);
  var code = b.trips[0].searchParams.get('state');

  // An answer nobody asked for is not taken
  b.files.tracker_google_answer_v1 = JSON.stringify({ access_token: 'evil', state: 'x' });
  b.open();
  assert.equal(b.access().token, undefined);
  b.files.tracker_google_answer_v1 = JSON.stringify({ access_token: 'good', expires_in: '3599', state: code });
  b.open();
  await b.link.read();
  assert.deepEqual(b.calls, ['Bearer good']);

  // Signed out of Google: the second trip comes back with nothing, and there is no third one
  b.now += 3600000;
  b.link.read();
  for (i = 0; i < 20; i++) await new Promise(setImmediate);
  assert.equal(b.trips.length, 2);
  b.files.tracker_google_answer_v1 = JSON.stringify(Object.assign({ state: b.trips[1].searchParams.get('state') }, refused));
  b.open();
  await assert.rejects(b.link.read(), function (err) { return err.code === 'signin'; });
  assert.equal(b.trips.length, 2);
});

test('The page never goes to Google when its address there is not registered, or while the user is busy', async function () {
  var unknown = createBrowser([null]);
  await assert.rejects(unknown.link.read(), function (err) { return err.code === 'signin'; });
  assert.equal(unknown.trips.length, 0);
  var busy = createBrowser([{ error: 'interaction_required' }], { busy: true });
  await assert.rejects(busy.link.read(), function (err) { return err.code === 'signin'; });
  assert.equal(busy.trips.length, 0);
});

test('What a newer version added travels through a device that does not know it', function () {
  var file = JSON.stringify({ format: 'habit-tracker-sync', version: 1, data: {
    'item|a': [5000, Object.assign(plain(item('a')), { item_id: undefined, icon: 'sun' })],
    'day|2026-12-20|mood': [5000, 4],
    'day|2026-12-20|energy': [5000, 3],
    'photo|2026-12-20|x': [5000, { url: 'y' }]
  } });
  var state = Sync.decode(file);
  var db = Sync.inflate(state);
  assert.equal(db.dailyCore[0].energy, undefined);
  db.configItems[0].name = 'New name';
  db.dailyCore = [];
  var next = Sync.stamp(state, Sync.flatten(db), 9000);
  assert.deepEqual(next['day|2026-12-20|mood'], [9000, null]);
  assert.deepEqual(next['day|2026-12-20|energy'], [5000, 3]);
  assert.deepEqual(next['photo|2026-12-20|x'], [5000, { url: 'y' }]);
  assert.equal(next['item|a'][1].name, 'New name');
  assert.equal(next['item|a'][1].icon, 'sun');
  assert.deepEqual(Sync.decode(Sync.encode(next)), next);
  assert.equal(Sync.replace(next, {}, 9500)['photo|2026-12-20|x'][1], null, 'starting again deletes it too');
});

test('Days that can no longer be read come back, instead of being deleted everywhere', async function () {
  var drive = createDrive();
  var phone = createDevice(drive);
  phone.set('2026-12-20', { mood: 4, note: 'kept' });
  await phone.cloud.connect();
  var before = drive.text;
  phone.db = emptyDb();
  phone.lost = true;
  drive.online = false;
  await phone.cloud.sync();
  assert.equal(phone.get('2026-12-20').note, 'kept');
  drive.online = true;
  await phone.cloud.sync();
  assert.equal(drive.text, before);
});

test('A file changed since the reading is read again, not written over', async function () {
  var drive = createDrive();
  var phone = createDevice(drive);
  var pc = createDevice(drive);
  await phone.cloud.connect();
  await pc.cloud.connect();
  pc.set('2026-12-20', { mood: 2 });
  phone.set('2026-12-20', { note: 'mine' });
  var read = pc.link.read;
  pc.link.read = function () {
    pc.link.read = read;
    return read().then(function (text) { return phone.cloud.sync().then(function () { return text; }); });
  };
  var written = [];
  var write = pc.link.write;
  pc.link.write = function (text) { written.push(text); return write(text); };
  await pc.cloud.sync();
  assert.equal(written.length, 1);
  assert.match(written[0], /mine/);
});

test('With the server the access is renewed through it; without an answer from it, as before', async function () {
  var asked = [];
  var answer = { status: 200, body: { access_token: 'new', expires_in: 3599 } };
  var start = { tracker_google_access_v1: JSON.stringify({ key: 'locked' }) };
  var b = createBrowser([{ access_token: 'frame' }], { busy: true, files: start, server: function (ask) { asked.push(ask); return answer; } });
  await b.link.read();
  assert.deepEqual(asked, [{ key: 'locked' }]);
  assert.equal(b.calls[0], 'Bearer new');
  assert.equal(b.frames.length, 0);

  b.now += 3600000;
  answer = { status: 502, body: { error: 'google' } };
  await b.link.read();
  assert.equal(b.frames.length, 1);
  assert.equal(b.access().key, 'locked', 'the next time it may work');

  b.now += 3600000;
  answer = { status: 400, body: { error: 'signin' } };
  await assert.rejects(b.link.read(), function (err) { return err.code === 'signin'; });
  assert.equal(b.access().key, '');
});

test('The sign-in with the server goes to Google and back, and an answer nobody asked for is not taken', async function () {
  var asked = [];
  var b = createBrowser([], { server: function (ask) { asked.push(ask); return { status: 200, body: { access_token: 'one', expires_in: 3599, key: 'locked' } }; } });
  b.link.connect(); // the page is about to go: no answer
  for (var i = 0; i < 10; i++) await new Promise(setImmediate);
  var url = b.trips[0].searchParams;
  assert.deepEqual([url.get('response_type'), url.get('access_type'), url.get('prompt')], ['code', 'offline', 'consent']);

  b.files.tracker_google_answer_v1 = JSON.stringify({ code: 'evil', state: 'x' });
  assert.equal(b.open().link.isBack(), false);
  assert.equal(asked.length, 0);
  b.files.tracker_google_answer_v1 = JSON.stringify({ code: 'good', state: url.get('state') });
  assert.equal(b.open().link.isBack(), true);
  await b.link.connect();
  assert.deepEqual(asked, [{ code: 'good' }]);
  assert.equal(b.access().key, 'locked');
  assert.equal(b.link.isBack(), false);
  assert.equal(b.open().link.isBack(), false, 'only once');
});

test('Without a network the page does not leave for Google', async function () {
  var b = createBrowser([null], { files: { tracker_google_access_v1: JSON.stringify({ relay: true }) }, unreachable: true });
  await assert.rejects(b.link.read(), function (err) { return err.code === 'offline'; });
  assert.equal(b.trips.length, 0);
});

test('Many random changes on three devices, often offline or at the same moment, end up the same everywhere', async function () {
  var seed = 7;
  function rnd(n) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor(seed / 65536) % n;
  }
  var drive = createDrive();
  var all = [createDevice(drive), createDevice(drive), createDevice(drive)];
  for (var i = 0; i < all.length; i++) await all[i].cloud.connect();
  for (var step = 0; step < 400; step++) {
    var d = all[rnd(3)];
    var date = '2026-12-0' + (1 + rnd(9));
    drive.online = rnd(4) > 0;
    if (rnd(4) === 0) {
      d.edit(function (db) {
        var row = db.dailyCore.filter(function (c) { return c.date === date; })[0];
        if (!row) db.dailyCore.push(row = day(date, {}));
        Object.assign(row, Auto.merge(row, {}, rnd(2) ? { sleep_hours: 5 + rnd(4) } : { screen_phone: rnd(4), screen_pc: rnd(3) }).corePatch);
      });
    } else if (rnd(5) === 0) d.set(date, { sleep_hours: rnd(9) || '', screen_hours: rnd(5) });
    else if (rnd(2)) d.set(date, { mood: rnd(6) || '' });
    else if (rnd(2)) d.edit(function (db) { db.dailyLog = db.dailyLog.filter(function (l) { return l.date !== date; }); });
    else d.edit(function (db) {
      if (!db.dailyLog.some(function (l) { return l.date === date; })) db.dailyLog.push({ date: date, item_id: 'a', value: 1, updated_at: '' });
    });
    if (rnd(3) === 0) await Promise.all(all.map(function (x) { return x.cloud.sync(); }));
    else await d.cloud.sync();
  }
  drive.online = true;
  for (var round = 0; round < 2; round++) for (var j = 0; j < 3; j++) await all[j].cloud.sync();
  assert.deepEqual(content(all[0]), content(all[1]));
  assert.deepEqual(content(all[0]), content(all[2]));
  assert.ok(all[0].db.dailyCore.length > 0);
  var writes = drive.writes;
  for (var k = 0; k < 3; k++) await all[k].cloud.sync();
  assert.equal(drive.writes, writes, 'once they agree nobody writes any more');
});

test('Item details and per-day text details sync across devices and clear cleanly', async function () {
  var drive = createDrive();
  var a = createDevice(drive, emptyDb([Object.assign(item('h', 'Happy'), { detail_mode: 'note', detail_prompt: 'What?' })]));
  a.edit(function (d) {
    d.dailyLog.push({ date: '2026-12-20', item_id: 'h', value: 1, detail: 'Passed the exam', updated_at: '2026-12-20T18:00:00.000Z' });
  });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();
  assert.equal(b.db.configItems[0].detail_mode, 'note');
  assert.equal(b.db.configItems[0].detail_prompt, 'What?');
  assert.equal(b.db.dailyLog[0].detail, 'Passed the exam');

  b.edit(function (d) {
    delete d.dailyLog[0].detail;
    d.dailyLog[0].updated_at = '2026-12-20T19:00:00.000Z';
  });
  await b.cloud.sync();
  await a.cloud.sync();
  assert.equal(a.db.dailyLog[0].detail, undefined);
});

test('Reordering offline on one device and pausing offline on another keep both changes', async function () {
  var drive = createDrive();
  var items = [Object.assign(item('a', 'Run'), { order: 1 }), Object.assign(item('b', 'Read'), { order: 2 })];
  var a = createDevice(drive, emptyDb(items));
  a.set('2026-12-10', { mood: 4 });
  await a.cloud.connect();
  var b = createDevice(drive);
  await b.cloud.connect();

  drive.online = false;
  a.edit(function (d) {
    d.configItems[0].order = 2;
    d.configItems[1].order = 1;
  });
  await a.cloud.sync();
  await new Promise(function (r) { setTimeout(r, 5); });
  b.edit(function (d) {
    d.configItems[0].paused = '2026-12-10/2026-12-15';
  });
  await b.cloud.sync();

  drive.online = true;
  for (var i = 0; i < 3; i++) {
    await a.cloud.sync();
    await b.cloud.sync();
  }
  assert.deepEqual(content(a), content(b));
  var runA = a.db.configItems.filter(function (v) { return v.item_id === 'a'; })[0];
  var readA = a.db.configItems.filter(function (v) { return v.item_id === 'b'; })[0];
  assert.equal(runA.order, 2);
  assert.equal(readA.order, 1);
  assert.equal(runA.paused, '2026-12-10/2026-12-15');
  var writes = drive.writes;
  await a.cloud.sync();
  await b.cloud.sync();
  assert.equal(drive.writes, writes);
});

test('Renaming, reordering and pausing offline across three devices all merge cleanly', async function () {
  var drive = createDrive();
  var a = createDevice(drive, emptyDb([Object.assign(item('a', 'Walk'), { order: 1 }), Object.assign(item('b', 'Read'), { order: 2 })]));
  a.set('2026-12-10', { mood: 4 });
  await a.cloud.connect();
  var b = createDevice(drive);
  var c = createDevice(drive);
  await b.cloud.connect();
  await c.cloud.connect();

  drive.online = false;
  a.edit(function (d) { d.configItems[0].name = 'Morning walk'; });
  b.edit(function (d) { d.configItems[0].order = 2; d.configItems[1].order = 1; });
  c.edit(function (d) { d.configItems[0].paused = '2026-12-12/'; });
  await a.cloud.sync();
  await b.cloud.sync();
  await c.cloud.sync();

  drive.online = true;
  for (var r = 0; r < 3; r++) {
    await a.cloud.sync();
    await b.cloud.sync();
    await c.cloud.sync();
  }
  assert.deepEqual(content(a), content(b));
  assert.deepEqual(content(a), content(c));
  var walk = a.db.configItems.filter(function (v) { return v.item_id === 'a'; })[0];
  assert.equal(walk.name, 'Morning walk');
  assert.equal(walk.order, 2);
  assert.equal(walk.paused, '2026-12-12/');
});

test('Upgrading from v1.18.0 sync state preserves existing item order/pause timestamps without overwriting remote changes', function () {
  var oldItem = item('a', 'Run');
  oldItem.order = 1;
  oldItem.paused = '';
  var legacyState = { 'item|a': [5000, oldItem] };
  var localDb = { configItems: [Object.assign({}, oldItem)], dailyCore: [], dailyLog: [] };
  var stamped = Sync.stamp(legacyState, Sync.flatten(localDb), 9000);
  assert.equal(stamped['itemf|a|order'][0], 5000);
  assert.equal(stamped['itemf|a|paused'][0], 5000);

  var remoteState = {
    'item|a': [5000, oldItem],
    'itemf|a|order': [5000, 1],
    'itemf|a|paused': [7000, '2026-12-10/']
  };
  var merged = Sync.inflate(Sync.merge(stamped, remoteState));
  assert.equal(merged.configItems[0].paused, '2026-12-10/');

  // Orphan itemf keys alone do not count as content
  assert.equal(Sync.hasContent({ 'itemf|a|order': [5000, 1] }), false);

  // Reviving a deleted item with logged data preserves its order and pause tombstones cleanly
  var tombstoned = Sync.stamp(remoteState, {}, 9500);
  var withLog = Sync.stamp(remoteState, Sync.flatten({
    configItems: [Object.assign({}, oldItem, { order: 3, paused: '2026-12-10/' })],
    dailyCore: [],
    dailyLog: [{ date: '2026-12-11', item_id: 'a', value: 1, updated_at: '2026-12-11T10:00:00.000Z' }]
  }), 8000);
  var revived = Sync.inflate(Sync.join(tombstoned, withLog, false));
  assert.equal(revived.configItems[0].order, 3);
  assert.equal(revived.configItems[0].paused, '2026-12-10/');
});

test('Periodic pulse state syncs across devices as pref|pulse', async function () {
  var drive = createDrive();
  var phone = createDevice(drive);
  var pc = createDevice(drive);
  phone.settings.pulse = { lastMilestone: 10, lastAnsweredDate: '2026-12-20', snoozedUntil: '' };
  await phone.cloud.connect();
  await pc.cloud.connect();
  assert.deepEqual(pc.settings.pulse, { lastMilestone: 10, lastAnsweredDate: '2026-12-20', snoozedUntil: '' });

  pc.settings.pulse = { lastMilestone: 30, lastAnsweredDate: '2027-01-10', snoozedUntil: '' };
  await pc.cloud.sync();
  await phone.cloud.sync();
  assert.deepEqual(phone.settings.pulse, { lastMilestone: 30, lastAnsweredDate: '2027-01-10', snoozedUntil: '' });
});
