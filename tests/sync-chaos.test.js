'use strict';

/**
 * Devices that run the real code of the sync on a small Google Drive, in a time that runs fast: connections that
 * fail, answers that get lost or arrive late, the page closed halfway, days that can no longer be read, wrong
 * clocks. At the end, without anybody touching anything, all of them must have the same days, and each value must
 * be the last one the user chose. SEEDS=5000 npm test tries many more.
 */
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var crypto = require('node:crypto');

var SOURCES = ['core/auto.js', 'core/pack.js', 'core/sync.js', 'ui/cloud.js'].map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(process.env.OTHER_SRC || path.join(__dirname, '../src'), f), 'utf8'), { filename: f });
});
var SOURCES_NOW = process.env.OTHER_SRC ? ['core/auto.js', 'core/pack.js', 'core/sync.js', 'ui/cloud.js'].map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(__dirname, '../src', f), 'utf8'), { filename: f });
}) : SOURCES;
var START = Date.UTC(2026, 11, 20, 8);
var DATES = ['2026-12-18', '2026-12-19', '2026-12-20'];

function random(seed) {
  var s = seed;
  function next() {
    s = (s + 0x6D2B79F5) | 0;
    var t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return { below: function (n) { return Math.floor(next() * n); }, chance: function (p) { return next() < p; } };
}

function createWorld(seed) {
  var world = { now: START, events: [], count: 0, rnd: random(seed), trouble: 0, files: [], writes: 0 };
  world.after = function (ms, run) {
    var event = { at: world.now + ms, order: world.count++, run: run };
    world.events.push(event);
    return event;
  };
  world.pass = async function (ms) {
    var end = world.now + ms;
    for (;;) {
      var first = null;
      world.events.forEach(function (e) {
        if (e.run && e.at <= end && (!first || e.at < first.at || (e.at === first.at && e.order < first.order))) first = e;
      });
      if (!first) break;
      world.events = world.events.filter(function (e) { return e.run && e !== first; });
      world.now = Math.max(world.now, first.at);
      first.run();
      await new Promise(setImmediate);
    }
    world.now = end;
  };

  function meta(f) {
    return { id: f.id, md5Checksum: crypto.createHash('md5').update(f.text).digest('hex') };
  }

  /** What Google does when a request reaches it. */
  function drive(url, o) {
    var u = new URL(url);
    var id = u.pathname.split('/files/')[1];
    var file = world.files.filter(function (f) { return f.id === id; })[0];
    if (o.method === 'POST') {
      world.files.push({ id: 'file' + world.files.length, text: '' });
      return [200, '{}'];
    }
    if (!id) return [200, JSON.stringify({ files: world.files.slice(0, 1).map(meta) })];
    if (!file) return [404, ''];
    if (o.method === 'PATCH') {
      file.text = o.body;
      world.writes++;
      return [200, JSON.stringify(meta(file))];
    }
    return [200, u.searchParams.get('alt') === 'media' ? file.text : JSON.stringify(meta(file))];
  }

  world.fetch = function (url, options) {
    var rnd = world.rnd;
    return new Promise(function (resolve, reject) {
      var fate = rnd.chance(world.trouble) ? 1 + rnd.below(5) : 0;
      var fail = function () { reject(new Error('no network')); };
      if (fate === 1) return world.after(rnd.below(3000), fail); // never arrived
      if (fate === 2) return; // no answer, ever
      var travel = fate === 3 ? 20000 + rnd.below(80000) : 20 + rnd.below(400); // very late
      world.after(travel, function () {
        var got = fate === 4 ? [500, ''] : drive(url, options);
        if (fate === 5) return world.after(rnd.below(3000), fail); // done, but the answer was lost
        world.after(20 + rnd.below(400), function () {
          resolve({ status: got[0], ok: got[0] === 200, text: function () { return Promise.resolve(got[1]); } });
        });
      });
    });
  };
  return world;
}

function item(id) {
  return {
    item_id: id, name: id, block: 'habits', group: '', input_type: 'boolean', active: true, order: 1,
    weekly_goal: '', polarity: 'positive', parent_id: '', created_at: '', archived_at: '', daily_goal: '', paused: '',
    detail_mode: '', detail_prompt: ''
  };
}

function createDevice(world, skew, sources) {
  var files = { tracker_google_access_v1: JSON.stringify({ token: 'x', until: 9e15 }) };
  var device = { db: { configItems: [item('a'), item('b')], dailyCore: [], dailyLog: [] }, settings: {}, busy: false, full: false, life: 0 };

  function clock() { return world.now + skew; }

  /** As when the page is opened: what was on its way is forgotten, the files stay. */
  device.open = function () {
    var life = ++device.life;
    function alive(run) { return function (x) { if (life === device.life) run(x); }; }
    var FakeDate = class extends Date {
      constructor() { super(...(arguments.length ? arguments : [clock()])); }
      static now() { return clock(); }
    };
    var ctx = {
      URL: URL, URLSearchParams: URLSearchParams, navigator: { onLine: true }, Date: FakeDate,
      setTimeout: function (run, ms) { return world.after(ms, alive(run)); },
      clearTimeout: function (event) { if (event) event.run = null; },
      fetch: function (url, o) {
        return new Promise(function (resolve, reject) { world.fetch(url, o).then(alive(resolve), alive(reject)); });
      }
    };
    vm.createContext(ctx);
    sources.forEach(function (s) { s.runInContext(ctx); });
    var store = {
      read: function (k) { return files[k] ? JSON.parse(files[k]) : null; },
      write: function (k, v) { files[k] = JSON.stringify(v); return true; },
      remove: function (k) { delete files[k]; }
    };
    var link = ctx.TrackerCloud.browserLink('client', { store: store, mayLeave: function () { return false; }, beforeLeaving: function () {} });
    link.connect = function () { return Promise.resolve('me'); };
    device.cloud = ctx.TrackerCloud.createCloud(link, {
      store: store,
      readDays: function () { return Object.assign(copy(device.db || { configItems: [item('a'), item('b')], dailyCore: [], dailyLog: [] }), { settings: copy(device.settings) }); },
      hasDays: function () { return Boolean(device.db); },
      takeSettings: function (s) { Object.assign(device.settings, copy(s)); },
      writeDays: function (db) {
        if (device.full) return false;
        device.db = copy(db);
        return true;
      },
      isEmpty: function () { return !device.db || device.db.dailyCore.length + device.db.dailyLog.length === 0; },
      isBusy: function () { return device.busy; },
      isVisible: function () { return true; },
      onDays: function () {},
      onStatus: function () {}
    });
    device.cloud.follow();
    device.cloud.wake();
  };

  device.stamp = function () { return new Date(clock()).toISOString(); };
  device.core = function (date) {
    var row = device.db.dailyCore.filter(function (c) { return c.date === date; })[0];
    if (!row) {
      row = {
        date: date, mood: '', sleep_hours: '', sleep_source: 'manual', screen_hours: '', note: '', no_symptoms_confirmed: false,
        symptom_time: '', symptom_context: '', updated_at: '', auto: ''
      };
      device.db.dailyCore.push(row);
    }
    return row;
  };
  device.read = function (what) {
    var p = what.split('|');
    if (p[0] === 'log') return device.db.dailyLog.filter(function (l) { return l.date === p[1] && l.item_id === p[2]; }).map(function (l) { return l.value; })[0] || 0;
    return (device.db.dailyCore.filter(function (c) { return c.date === p[1]; })[0] || {})[p[2]] || '';
  };
  return device;
}

function copy(x) { return JSON.parse(JSON.stringify(x)); }

/** The days as the user sees them: without times, and without the days in which nothing is left. */
function content(device) {
  var byText = function (a, b) { return JSON.stringify(a) < JSON.stringify(b) ? -1 : 1; };
  var db = copy(device.db);
  db.dailyCore.forEach(function (c) {
    delete c.updated_at;
    if (c.sleep_hours === '') delete c.sleep_source;
    c.auto = c.auto ? Object.entries(JSON.parse(c.auto)).map(function (e) { return JSON.stringify(e); }).sort() : [];
  });
  db.dailyLog.forEach(function (l) { delete l.updated_at; });
  return {
    items: db.configItems.sort(byText),
    core: db.dailyCore.filter(function (c) { return c.mood || c.note || c.sleep_hours !== '' || c.auto.length > 0; }).sort(byText),
    log: db.dailyLog.sort(byText),
    settings: Object.entries(device.settings).sort(byText)
  };
}

async function live(seed) {
  var world = createWorld(seed);
  var rnd = world.rnd;
  var isWrongClock = seed % 4 === 3;
  var devices = [0, 1, 2].slice(0, 2 + seed % 2).map(function (n) {
    return createDevice(world, isWrongClock ? (rnd.below(3) - 1) * rnd.below(86400000) : 0, n === 0 ? SOURCES_NOW : SOURCES);
  });
  var last = {}; // the last choice of the user for each value
  devices.forEach(function (d) { d.open(); });
  for (var i = 0; i < devices.length; i++) {
    devices[i].cloud.connect();
    await world.pass(rnd.below(2) * 5000 + 10);
  }
  await world.pass(5000);
  world.trouble = [0.05, 0.3, 0.6][rnd.below(3)];

  for (var step = 0; step < 40; step++) {
    var d = devices[rnd.below(devices.length)];
    var date = DATES[rnd.below(DATES.length)];
    var choice = rnd.below(14);
    var what = '';
    var value;
    if (choice < 5) {
      what = 'day|' + date + '|' + (rnd.chance(0.6) ? 'mood' : 'note');
      value = rnd.chance(0.2) ? '' : what.slice(-4) === 'mood' ? 1 + rnd.below(5) : 'note ' + step;
      if (d.read(what) === value) continue; // nothing changes for the user
      d.core(date)[what.split('|')[2]] = value;
      d.core(date).updated_at = d.stamp();
    } else if (choice < 8) {
      var id = rnd.chance(0.5) ? 'a' : 'b';
      what = 'log|' + date + '|' + id;
      value = [1, -1, 0][rnd.below(3)];
      if (d.read(what) === value) continue;
      d.db.dailyLog = d.db.dailyLog.filter(function (l) { return l.date !== date || l.item_id !== id; });
      if (value) d.db.dailyLog.push({ date: date, item_id: id, value: value, updated_at: d.stamp() });
    } else if (choice === 8) {
      d.db.configItems.forEach(function (v) { if (v.item_id === 'a') v.name = 'name ' + step; });
    } else if (choice === 9) {
      d.db.configItems.reverse();
      d.db.configItems.forEach(function (v, idx) { v.order = idx + 1; });
    } else if (choice === 10) {
      var target = d.db.configItems[0];
      if (target) target.paused = rnd.chance(0.5) ? '' : '2026-12-18/2026-12-19';
    } else if (choice === 11) {
      d.settings.reminder = 'on 2' + rnd.below(4) + ':00';
    } else if (choice === 12) {
      d.open(); // closed and opened again, or killed by the phone
    } else {
      if (rnd.chance(0.5) && !d.full) d.db = null; // the file of the days can no longer be read
      d.open();
    }
    if (process.env.TRACE) console.log(new Date(world.now).toISOString().slice(11, 23), devices.indexOf(d), choice, what, value, d.full ? 'full' : '', JSON.stringify(d.cloud.status().problem));
    if (what) last[what] = value;
    if (choice < 12) d.cloud.changed();
    if (rnd.chance(0.05)) d.full = !d.full;
    await world.pass(1100 + rnd.below(rnd.chance(0.2) ? 120000 : 6000));
  }

  await settle(world, devices, seed);
  if (isWrongClock) return;
  Object.keys(last).forEach(function (what) { assert.equal(devices[0].read(what), last[what], 'seed ' + seed + ': ' + what); });
}

/** The network is back, and nobody touches anything: they end up the same, and then stop writing. */
async function settle(world, devices, seed) {
  world.trouble = 0;
  devices.forEach(function (x) { x.full = false; });
  await world.pass(300000);
  var writes = world.writes;
  await world.pass(60000);
  assert.equal(world.writes, writes, 'seed ' + seed + ': they go on writing');
  devices.slice(1).forEach(function (x) { assert.deepEqual(content(x), content(devices[0]), 'seed ' + seed + ': not the same days'); });
  devices.forEach(function (x) { assert.equal(x.cloud.status().problem, null, 'seed ' + seed); });
}

var NAMES = ['Anna', 'anna', 'ANNA ', 'Bob', 'bob', 'Carl'];
function sameName(name) { return name.trim().toLowerCase(); }

/**
 * The same for the options of a habit: added on more devices with the same name, ticked, renamed, and their habit deleted
 * meanwhile. On each device the changes are those the page makes.
 */
async function liveWithOptions(seed) {
  var world = createWorld(seed);
  var rnd = world.rnd;
  var isWrongClock = seed % 4 === 3;
  var devices = [0, 1, 2].map(function (n) {
    return createDevice(world, isWrongClock ? (rnd.below(3) - 1) * rnd.below(86400000) : 0, n === 0 ? SOURCES_NOW : SOURCES);
  });
  var ticked = {}; // "habit|name|date" → ticked, and nothing after that took it away
  var called = {}; // "id|name" → the option had that name, on some device: one may have it still, and another not
  devices.forEach(function (d) { d.open(); });
  for (var i = 0; i < devices.length; i++) {
    devices[i].cloud.connect();
    await world.pass(rnd.below(2) * 5000 + 10);
  }
  await world.pass(5000);
  world.trouble = [0.05, 0.3, 0.6][rnd.below(3)];

  for (var step = 0; step < 40; step++) {
    var d = devices[rnd.below(devices.length)];
    var date = DATES[rnd.below(DATES.length)];
    var habit = rnd.chance(0.7) ? 'a' : 'b';
    var choice = rnd.below(20);
    if (!d.db) { // its file was lost with no days in it, so there was nothing to take back: they come from the others
      await world.pass(5000);
      continue;
    }
    var set = function (id, value) {
      d.db.dailyLog = d.db.dailyLog.filter(function (l) { return l.date !== date || l.item_id !== id; });
      if (value) d.db.dailyLog.push({ date: date, item_id: id, value: value, updated_at: d.stamp() });
    };
    var options = d.db.configItems.filter(function (v) { return v.parent_id === habit; });
    var one = options[rnd.below(Math.max(1, options.length))];
    var isThere = d.db.configItems.some(function (v) { return v.item_id === habit; });
    if (choice < 11 && isThere) {
      var name = NAMES[rnd.below(NAMES.length)];
      var known = options.filter(function (v) { return sameName(v.name) === sameName(name); })[0];
      if (!known) {
        known = Object.assign(item(String.fromCharCode(99 + rnd.below(20)) + step), { name: name, parent_id: habit, order: 9 });
        d.db.configItems.push(known);
      }
      if (d.read('log|' + date + '|' + known.item_id) === 1) continue; // nothing changes for the user
      set(known.item_id, 1);
      if (d.read('log|' + date + '|' + habit) !== 1) set(habit, 1);
      ticked[habit + '|' + sameName(name) + '|' + date] = true;
      called[known.item_id + '|' + sameName(name)] = true;
    } else if (choice < 14 && one) {
      set(one.item_id, 0);
      Object.keys(ticked).forEach(function (what) {
        if (what.slice(-10) === date && called[one.item_id + '|' + what.split('|')[1]]) delete ticked[what];
      });
    } else if (choice === 14 && one) {
      // To a name that is not there: with another the page puts the two together. Its days follow it, or the one it was.
      one.name = 'Name ' + step;
      ticked = {};
    } else if (choice === 15 && isThere) {
      d.db.dailyLog = d.db.dailyLog.filter(function (l) { return l.item_id !== habit && !options.some(function (v) { return v.item_id === l.item_id; }); });
      d.db.configItems = d.db.configItems.filter(function (v) { return v.item_id !== habit && v.parent_id !== habit; });
      ticked = {};
    } else if (choice === 16) {
      d.db.configItems.reverse();
      d.db.configItems.forEach(function (v, idx) { v.order = idx + 1; });
    } else if (choice > 16) {
      if (choice === 19 && !d.full && d.cloud.status().last) d.db = null; // the file of the days can no longer be read
      d.open();
    }
    if (process.env.TRACE) {
      console.log(new Date(world.now).toISOString().slice(11, 23), devices.indexOf(d), choice, habit, date, d.full ? 'full' : '', JSON.stringify(d.cloud.status().problem),
        ((d.db || {}).dailyLog || []).map(function (l) { return l.item_id + l.date.slice(-2); }).sort().join(' '), ((d.db || {}).configItems || []).map(function (v) { return v.item_id + ':' + v.name; }).join(','));
    }
    if (choice <= 16) d.cloud.changed();
    if (rnd.chance(0.05)) d.full = !d.full;
    await world.pass(1100 + rnd.below(rnd.chance(0.3) ? 120000 : 6000));
  }

  await settle(world, devices, seed);
  var db = devices[0].db;
  var ids = db.configItems.map(function (v) { return v.item_id; });
  var kept = db.configItems.filter(function (v) { return v.parent_id; });
  kept.forEach(function (v) { assert.ok(ids.indexOf(v.parent_id) !== -1, 'seed ' + seed + ': ' + v.name + ' without its habit'); });
  var names = kept.map(function (v) { return v.parent_id + '|' + sameName(v.name); });
  assert.deepEqual(names.filter(function (n, idx) { return names.indexOf(n) !== idx; }), [], 'seed ' + seed + ': the same one twice');
  if (isWrongClock) return;
  Object.keys(ticked).forEach(function (what) {
    var p = what.split('|');
    // On the one with that name or, if meanwhile another device had given it a new one, on that.
    var isTicked = kept.some(function (v) {
      return v.parent_id === p[0] && called[v.item_id + '|' + p[1]] && devices[0].read('log|' + p[2] + '|' + v.item_id) === 1;
    });
    assert.ok(isTicked, 'seed ' + seed + ': lost ' + what);
    assert.equal(devices[0].read('log|' + p[2] + '|' + p[0]), 1, 'seed ' + seed + ': ' + what + ' without its habit');
  });
}

test('Whatever happens to the network, the devices and the files, the options end up the same, once each, with their habit', function () {
  return many(liveWithOptions);
});

test('Whatever happens to the network, the devices and the files, the days end up the same and nothing is lost', function () {
  return many(live);
});

async function many(life) {
  var from = Number(process.env.FROM || 0);
  var wrong = [];
  for (var seed = from; seed < from + Number(process.env.SEEDS || 40); seed++) {
    try {
      await life(seed);
    } catch (e) {
      if (!process.env.SEEDS) throw e;
      wrong.push(seed + ' ' + String(e.message).split('\n')[0]);
    }
  }
  assert.deepEqual(wrong, []);
}
