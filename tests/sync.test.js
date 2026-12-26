'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var Sync = require('../src/core/sync.js');
var Auto = require('../src/core/auto.js');

var CLOUD = ['../src/core/auto.js', '../src/core/sync.js', '../src/ui/cloud.js'].map(function (f) {
  return fs.readFileSync(path.join(__dirname, f), 'utf8');
});

function plain(x) {
  return JSON.parse(JSON.stringify(x));
}

function item(id, name) {
  return {
    item_id: id, name: name || id, block: 'habits', group: '', input_type: 'boolean', active: true, order: 1,
    weekly_goal: '', polarity: 'positive', parent_id: '', created_at: '', archived_at: ''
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
  return { text: '', online: true, signedIn: true, writes: 0, reads: 0 };
}

/** A device with its own days. `edit` changes them as the page does. */
function createDevice(drive, db) {
  var ctx = { setTimeout: function () { return 0; }, clearTimeout: function () {} };
  vm.createContext(ctx);
  CLOUD.forEach(function (src) { vm.runInContext(src, ctx); });
  var files = {};
  var device = { db: db || emptyDb(), busy: false, shown: 0, files: files };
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
  device.link = {
    silent: true,
    connect: reach(function () { return 'me@example.com'; }),
    disconnect: function () { return Promise.resolve(''); },
    read: reach(function () { drive.reads++; return drive.text; }),
    write: reach(function (text) { drive.writes++; drive.text = text; return ''; })
  };
  device.cloud = ctx.TrackerCloud.createCloud(device.link, {
    store: {
      read: function (k) { return files[k] ? JSON.parse(files[k]) : null; },
      write: function (k, v) { files[k] = JSON.stringify(v); return true; },
      remove: function (k) { delete files[k]; }
    },
    readDays: function () { return plain(device.db); },
    writeDays: function (next) {
      if (device.full) return false;
      device.db = plain(next);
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
    dailyLog: [{ date: '2026-12-01', item_id: 'a', value: 1, updated_at: '2026-12-01T10:00:00.000Z' }]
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
  assert.deepEqual(Object.keys(odd), ['day|2026-12-01|mood']);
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
