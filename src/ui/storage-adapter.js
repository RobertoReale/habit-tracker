/**
 * Data persistence, with the same interface for both modes:
 *  - local: everything in localStorage, or in the files of the Android app;
 *  - Google Apps Script: Google Sheets is the source, localStorage is a cache.
 *
 * In Google mode every change first goes into an outbox saved on disk, and leaves it only when the
 * server confirms. So closing the app or losing the network does not lose data.
 */
(function (root) {
  'use strict';

  var LOCAL_DB_KEY = 'tracker_local_db_v3';
  var DEMO_DB_KEY = 'tracker_demo_db_v2';
  var GAS_CACHE_KEY = 'tracker_gas_cache_v2';
  var OUTBOX_KEY = 'tracker_gas_outbox_v2';
  var PREFS_KEY = 'tracker_prefs_v1';
  var SEEN_KEY = 'tracker_cloud_seen_v2'; // of cloud.js
  // Up to version 1.8 the days were written plainly, under other names: see moveOldDays.
  var OLD_DB_KEY = 'tracker_local_db_v2';
  var OLD_SEEN_KEY = 'tracker_cloud_seen_v1';
  var MOVED_KEY = 'tracker_moved_v1';
  var CLOUD_KEY = 'tracker_cloud_state_v1'; // of cloud.js
  // In case the days can no longer be read: see rescueDays.
  var COPY_KEY = 'tracker_local_copy_v1'; // as they were the first time the page was opened today
  var COPY_DAY_KEY = 'tracker_local_copy_day_v1';
  var DAMAGED_KEY = 'tracker_damaged_v1'; // the text that could not be read, as it was found
  var BROUGHT_KEY = 'tracker_brought_v1'; // the days of the old address, when there were already some here: site/move.html
  var DAMAGED_NOTE_KEY = 'tracker_damaged_note_v1'; // { from: 'copy', 'sync' or '', day, isSeen }

  var PARTS = ['core', 'log', 'auto', 'detail'];

  var DEBOUNCE_MS = 400;
  var RETRY_MS = 20000;

  var memoryStore = {};

  function isGasEnvironment() {
    return typeof google !== 'undefined' && Boolean(google.script && google.script.run);
  }

  function runGas(fnName) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (resolve, reject) {
      var runner = google.script.run
        .withSuccessHandler(resolve)
        .withFailureHandler(function (err) {
          reject(new Error((err && err.message) || String(err || 'Apps Script error')));
        });
      runner[fnName].apply(runner, args);
    });
  }

  /** Inside the Android app the data are files of the app; elsewhere they are in the browser's storage. */
  function phoneStore() {
    return root.TrackerApp || null;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function readJson(key, fallback) {
    if (Object.prototype.hasOwnProperty.call(memoryStore, key)) {
      return root.TrackerPack.unpack(JSON.parse(memoryStore[key]));
    }
    try {
      var raw = phoneStore() ? phoneStore().read(key) : localStorage.getItem(key);
      return raw ? root.TrackerPack.unpack(JSON.parse(raw)) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  /** The days take most of the space: see pack.js. */
  function toText(key, val) {
    var Pack = root.TrackerPack;
    if (key === SEEN_KEY) return JSON.stringify(Pack.packState(val));
    return JSON.stringify([LOCAL_DB_KEY, DEMO_DB_KEY, GAS_CACHE_KEY].indexOf(key) === -1 ? val : Pack.packDays(val));
  }

  /** Returns false if the value is only kept in memory (storage full or blocked). */
  function writeJson(key, val) {
    var raw = toText(key, val);
    try {
      if (!phoneStore()) localStorage.setItem(key, raw);
      else if (!phoneStore().write(key, raw)) throw new Error('not saved');
      delete memoryStore[key];
      return true;
    } catch (e) {
      // The days come before their copy.
      if (key === LOCAL_DB_KEY && readText(COPY_KEY)) {
        forgetCopy();
        if (!readText(COPY_KEY)) return writeJson(key, val);
      }
      memoryStore[key] = raw;
      return false;
    }
  }

  /** What is written there, readable or not. '' when there is nothing, or no way to know. */
  function readText(key) {
    try {
      return (phoneStore() ? phoneStore().read(key) : localStorage.getItem(key)) || '';
    } catch (e) {
      return '';
    }
  }

  /** False when it does not fit: here it does not matter enough to bother anybody. */
  function writeText(key, text) {
    try {
      if (phoneStore()) return phoneStore().write(key, text);
      localStorage.setItem(key, text);
      return true;
    } catch (e) {
      return false;
    }
  }

  function readDaysFrom(text) {
    try {
      var db = root.TrackerPack.unpack(JSON.parse(text));
      return isValidDb(db) ? db : null;
    } catch (e) {
      return null;
    }
  }

  function hasContent(db) {
    return db.dailyCore.length > 0 || db.dailyLog.length > 0;
  }

  function forgetCopy() {
    [COPY_KEY, COPY_DAY_KEY].forEach(removeKey);
  }

  function forgetDamaged() {
    [DAMAGED_KEY, DAMAGED_NOTE_KEY].forEach(removeKey);
  }

  function localDay() {
    var now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }

  /**
   * Before anything else. Days that can no longer be read used to look like an empty list, and the first tap wrote over
   * them. Now their text goes aside, and the copy of the last day they were opened takes their place. With the sync on
   * there is something better, the last days seen: see recover() of cloud.js.
   */
  function rescueDays() {
    var text = readText(LOCAL_DB_KEY);
    if (!text) return;
    var db = readDaysFrom(text);
    if (db) {
      keepCopy(text, db);
      return;
    }
    var before = readText(DAMAGED_KEY);
    var aside = before ? before + '\n' + text : text;
    if (!writeText(DAMAGED_KEY, aside)) {
      // No room for both: it moves, instead of being copied.
      removeKey(LOCAL_DB_KEY);
      if (!writeText(DAMAGED_KEY, aside)) {
        writeText(LOCAL_DB_KEY, text);
        return;
      }
    }
    removeKey(LOCAL_DB_KEY);
    var cloud = readJson(CLOUD_KEY, null) || {};
    var isSynced = Boolean(cloud.on && !cloud.first && readJson(SEEN_KEY, null));
    var copy = !isSynced && readText(COPY_KEY);
    var isBack = Boolean(copy && readDaysFrom(copy)) && writeText(LOCAL_DB_KEY, copy);
    writeJson(DAMAGED_NOTE_KEY, { from: isSynced ? 'sync' : isBack ? 'copy' : '', day: isBack ? readText(COPY_DAY_KEY) : '' });
  }

  /** Puts the days brought from the old address together with those of here, which win where both have a value. */
  function addBrought() {
    var text = readText(BROUGHT_KEY);
    if (!text) return;
    var theirs = readDaysFrom(text);
    if (!theirs) {
      // Not readable there either: it goes with the others like it, to be downloaded.
      var aside = readText(DAMAGED_KEY);
      if (!writeText(DAMAGED_KEY, aside ? aside + '\n' + text : text)) return;
      writeJson(DAMAGED_NOTE_KEY, { from: '', day: '' });
      removeKey(BROUGHT_KEY);
      return;
    }
    var Analytics = root.TrackerAnalytics;
    var mine = Analytics.normalizeBackup(readJson(LOCAL_DB_KEY, null));
    var other = Analytics.normalizeBackup(theirs);
    if (other.ok && !writeJson(LOCAL_DB_KEY, mine.ok ? Analytics.mergeBackups(mine.data, other.data) : other.data)) {
      delete memoryStore[LOCAL_DB_KEY]; // no room: what is on disk is still good, and it tries again the next time
      return;
    }
    removeKey(BROUGHT_KEY);
  }

  /** Once a day, the days as they are before today's changes. */
  function keepCopy(text, db) {
    if (readText(COPY_DAY_KEY) === localDay()) return;
    if (hasContent(db) && writeText(COPY_KEY, text)) writeText(COPY_DAY_KEY, localDay());
    else forgetCopy();
  }

  function removeKey(key) {
    delete memoryStore[key];
    try {
      if (phoneStore()) phoneStore().write(key, '');
      else localStorage.removeItem(key);
    } catch (e) {
      // storage unavailable: the in-memory copy is already gone
    }
  }

  function emptyCore(ymd) {
    return {
      date: ymd,
      mood: '',
      sleep_hours: '',
      sleep_source: 'manual',
      screen_hours: '',
      note: '',
      no_symptoms_confirmed: false,
      symptom_time: '',
      symptom_context: '',
      updated_at: '',
      auto: ''
    };
  }

  /**
   * Merges automatic values (TrackerAuto.merge) into the day as it is in `db`.
   * `typed`: the day's changes still in the outbox, which win as they do on the server.
   */
  function applyAutoValues(db, ymd, incoming, typed) {
    var core;
    var log = {};
    db.dailyCore.forEach(function (c) { if (c.date === ymd) core = c; });
    db.dailyLog.forEach(function (l) { if (l.date === ymd) log[l.item_id] = l.value; });
    var res = root.TrackerAuto.merge(core, log, incoming, typed && root.TrackerAuto.typedFields(typed.core, typed.log));
    return applyPatch(db, ymd, res.corePatch, res.logPatch);
  }

  /** Applies a daily change to a { configItems, dailyCore, dailyLog } database. */
  function applyPatch(db, ymd, corePatch, logPatches, detailPatches) {
    var updatedAt = new Date().toISOString();

    if (corePatch && Object.keys(corePatch).length > 0) {
      var rec = null;
      for (var i = 0; i < db.dailyCore.length; i++) {
        if (db.dailyCore[i].date === ymd) rec = db.dailyCore[i];
      }
      if (!rec) {
        rec = emptyCore(ymd);
        db.dailyCore.push(rec);
      }
      Object.assign(rec, corePatch, { date: ymd, updated_at: updatedAt });
    }

    Object.keys(logPatches || {}).forEach(function (itemId) {
      var val = Number(logPatches[itemId]) || 0;
      var prevDetail = '';
      db.dailyLog = db.dailyLog.filter(function (row) {
        if (row.date === ymd && row.item_id === itemId) {
          if (val > 0 && row.detail) prevDetail = row.detail;
          return false;
        }
        return true;
      });
      if (val !== 0) {
        var nextRow = { date: ymd, item_id: itemId, value: val, updated_at: updatedAt };
        if (prevDetail) nextRow.detail = prevDetail;
        db.dailyLog.push(nextRow);
      }
    });

    Object.keys(detailPatches || {}).forEach(function (itemId) {
      var text = String(detailPatches[itemId] || '');
      for (var j = 0; j < db.dailyLog.length; j++) {
        var row = db.dailyLog[j];
        if (row.date === ymd && row.item_id === itemId) {
          if (Number(row.value) > 0 && text.trim() !== '') row.detail = text;
          else delete row.detail;
          row.updated_at = updatedAt;
          break;
        }
      }
    });
    return db;
  }

  /**
   * The answers given in the notification of the Android app, [{ day, what: 'mood' or an item, value, time }], each
   * at the time it was given: what was changed later, here or on another device, stays.
   */
  function applyAnswers(db, answers, seen) {
    answers.forEach(function (a) {
      var iso = new Date(a.time).toISOString();
      if (a.what === 'mood') {
        var rec = db.dailyCore.filter(function (c) { return c.date === a.day; })[0];
        if (!rec) {
          rec = emptyCore(a.day);
          db.dailyCore.push(rec);
        }
        var moodEntry = seen && seen['day|' + a.day + '|mood'];
        var moodUpdated = moodEntry && moodEntry[0] > 1e6 && rec.mood === moodEntry[1] ? new Date(moodEntry[0]).toISOString() : rec.updated_at;
        if (rec.mood && moodUpdated > iso) return;
        rec.mood = a.value;
        if (rec.updated_at < iso) rec.updated_at = iso;
        return;
      }
      if (!db.configItems.some(function (v) { return v.item_id === a.what; })) return; // deleted in the meantime
      // Without the habit its options go too, as with a tap in the page. One ticked later says that it was done after all.
      var goes = {};
      if (!(a.value > 0)) db.configItems.forEach(function (v) { if (v.parent_id === a.what) goes[v.item_id] = true; });
      var isLater = function (l) { return l.date === a.day && (l.item_id === a.what || (goes[l.item_id] && l.value > 0)) && l.updated_at > iso; };
      if (db.dailyLog.some(isLater)) return;
      var prevDetail = '';
      db.dailyLog = db.dailyLog.filter(function (l) {
        if (l.date === a.day && goes[l.item_id]) return false;
        if (l.date === a.day && l.item_id === a.what) {
          if (a.value > 0 && l.detail) prevDetail = l.detail;
          return false;
        }
        return true;
      });
      if (a.value) {
        var row = { date: a.day, item_id: a.what, value: a.value, updated_at: iso };
        if (prevDetail) row.detail = prevDetail;
        db.dailyLog.push(row); // 0: cleared in the widget
      }
    });
    return db;
  }

  function isValidDb(db) {
    return Boolean(
      // An empty list is fine: mood and sleep are always there.
      db && Array.isArray(db.configItems) && Array.isArray(db.dailyCore) && Array.isArray(db.dailyLog)
    );
  }

  /**
   * Up to version 1.8 the days were written plainly. The old copy is not deleted at once: a tab opened before the
   * update still uses it, and what is logged there in the meantime is taken the next time, when the old copy goes.
   */
  function moveOldDays() {
    var old = readJson(OLD_DB_KEY, null);
    if (!isValidDb(old)) return;
    var days = readJson(LOCAL_DB_KEY, null);
    if (isValidDb(days)) {
      if (!addLater(days, old, readJson(MOVED_KEY, null)) || writeJson(LOCAL_DB_KEY, days)) forgetOldDays();
      return;
    }
    var seen = readJson(OLD_SEEN_KEY, null);
    var isMoved = writeJson(LOCAL_DB_KEY, old);
    if (!isMoved && phoneStore()) return; // not for the space, which is that of the phone: next time
    if (!isMoved) {
      // No room for both. The new one is much smaller, so it fits in the place of the old one.
      removeKey(OLD_DB_KEY);
      isMoved = writeJson(LOCAL_DB_KEY, old);
      if (!isMoved) {
        writeJson(OLD_DB_KEY, old);
        return;
      }
    }
    if (seen) writeJson(SEEN_KEY, seen);
    writeJson(MOVED_KEY, new Date().toISOString());
  }

  function forgetOldDays() {
    [OLD_DB_KEY, OLD_SEEN_KEY, MOVED_KEY].forEach(removeKey);
  }

  /** Puts in `days` what was logged in `old` after that moment, unless it is older than what is there. False when nothing was. */
  function addLater(days, old, since) {
    var isAny = false;
    function add(list, row, isSame) {
      if (!since || !(row.updated_at > since)) return;
      var place = list.findIndex(isSame);
      if (place !== -1 && list[place].updated_at >= row.updated_at) return;
      if (place === -1) list.push(row);
      else list[place] = row;
      isAny = true;
    }
    old.dailyCore.forEach(function (c) { add(days.dailyCore, c, function (x) { return x.date === c.date; }); });
    old.dailyLog.forEach(function (l) { add(days.dailyLog, l, function (x) { return x.date === l.date && x.item_id === l.item_id; }); });
    old.configItems.forEach(function (v) {
      if (!since || !(v.created_at > since) || days.configItems.some(function (x) { return x.item_id === v.item_id; })) return;
      days.configItems.push(v);
      isAny = true;
    });
    return isAny;
  }

  function createStorageAdapter() {
    var Seed = root.TrackerSeed;
    var gasMode = isGasEnvironment();
    var debounceTimer = null;
    var retryTimer = null;
    var statusListener = null;
    var changeListener = null;
    var inFlight = null;
    var bootstrapping = false;
    var restoring = false;
    var restores = 0;

    function notify(status, detail) {
      if (typeof statusListener === 'function') statusListener(status, detail || '');
    }

    if (!gasMode) {
      rescueDays();
      moveOldDays();
      addBrought();
    }

    function newDb() {
      return { configItems: Seed.cloneInitialConfigItems(), dailyCore: [], dailyLog: [] };
    }

    function isDemo() {
      return !gasMode && isValidDb(readJson(DEMO_DB_KEY, null));
    }

    function dbKey() {
      if (gasMode) return GAS_CACHE_KEY;
      return isDemo() ? DEMO_DB_KEY : LOCAL_DB_KEY;
    }

    function readDb() {
      var db = readJson(dbKey(), null);
      return isValidDb(db) ? db : newDb();
    }

    function cannotSave() {
      return phoneStore()
        ? 'The phone cannot save: free some space, then try again.'
        : 'The browser cannot save (storage full or private browsing). Download a JSON backup now.';
    }

    function writeDays(db) {
      if (!hasContent(db)) forgetCopy(); // deleted on another device: here too
      var unsaved = memoryStore[LOCAL_DB_KEY];
      if (writeJson(LOCAL_DB_KEY, db)) return true;
      if (unsaved === undefined) delete memoryStore[LOCAL_DB_KEY]; // what is on disk is still good
      else memoryStore[LOCAL_DB_KEY] = unsaved;
      return false;
    }

    function writeDb(db) {
      var ok = writeJson(dbKey(), {
        configItems: db.configItems,
        dailyCore: db.dailyCore,
        dailyLog: db.dailyLog
      });
      if (!gasMode) {
        if (ok) notify('saved');
        else notify('error', cannotSave());
        if (changeListener && !isDemo()) changeListener();
      }
      return ok;
    }

    function snapshot(db) {
      return {
        mode: gasMode ? 'gas' : 'local',
        demo: isDemo(),
        configItems: clone(db.configItems),
        dailyCore: clone(db.dailyCore),
        dailyLog: clone(db.dailyLog)
      };
    }

    /* ---------- Queue of changes not confirmed yet (Google only) ---------- */

    /** Each day has a `core`, `log` and `auto` part; an outbox from an older version has no `auto`. */
    function readOutbox() {
      var box = readJson(OUTBOX_KEY, null);
      if (!box || !box.days) return { days: {}, config: null, known: null };
      Object.keys(box.days).forEach(function (ymd) {
        outboxDay(box, ymd);
      });
      return box;
    }

    function outboxDay(box, ymd) {
      var day = box.days[ymd] || (box.days[ymd] = {});
      PARTS.forEach(function (part) {
        if (!day[part]) day[part] = {};
      });
      return day;
    }

    function outboxIsEmpty(box) {
      return Object.keys(box.days).length === 0 && !box.config;
    }

    function overlayOutbox(db) {
      var box = readOutbox();
      if (box.config) db.configItems = clone(box.config);
      Object.keys(box.days).forEach(function (ymd) {
        applyPatch(db, ymd, box.days[ymd].core, box.days[ymd].log, box.days[ymd].detail);
        applyAutoValues(db, ymd, box.days[ymd].auto, box.days[ymd]);
      });
      return db;
    }

    /** Removes from the queue what the server confirmed, unless it changed again meanwhile. */
    function confirmSent(sent) {
      var box = readOutbox();
      Object.keys(sent.days).forEach(function (ymd) {
        var cur = box.days[ymd];
        if (!cur) return;
        PARTS.forEach(function (part) {
          Object.keys(sent.days[ymd][part]).forEach(function (k) {
            if (cur[part][k] === sent.days[ymd][part][k]) delete cur[part][k];
          });
        });
        var left = PARTS.some(function (part) { return Object.keys(cur[part]).length > 0; });
        if (!left) delete box.days[ymd];
      });
      if (sent.config && JSON.stringify(sent.config) === JSON.stringify(box.config)) {
        box.config = null;
        box.known = null;
      }
      writeJson(OUTBOX_KEY, box);
      return box;
    }

    function scheduleFlush() {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(flush, DEBOUNCE_MS);
    }

    /** What could not be saved is only in memory: try again, now that there may be space. */
    function retrySaving() {
      var keys = Object.keys(memoryStore);
      if (keys.length === 0) return;
      var ok = keys.map(function (key) { return writeJson(key, readJson(key, null)); }).every(Boolean);
      notify(ok ? 'saved' : 'error', ok ? '' : cannotSave());
    }

    function flush() {
      clearTimeout(debounceTimer);
      clearTimeout(retryTimer);
      debounceTimer = null;
      if (!gasMode) {
        retrySaving();
        return Promise.resolve();
      }
      if (inFlight) return inFlight;
      // Wait during the initial load: otherwise the response might miss a change already
      // removed from the queue, and it would look lost on screen.
      if (bootstrapping || restoring) return Promise.resolve();

      var sent = readOutbox();
      if (outboxIsEmpty(sent)) {
        notify('saved');
        return Promise.resolve();
      }
      notify('saving');

      var dates = Object.keys(sent.days);
      inFlight = (sent.config ? runGas('apiSaveConfigItems', sent.config, sent.known || null) : Promise.resolve())
        .then(function () {
          if (dates.length === 0) return null;
          return runGas('apiSaveDays', dates.map(function (d) {
            var entry = { date: d, corePatch: sent.days[d].core, logPatches: sent.days[d].log, autoValues: sent.days[d].auto };
            if (Object.keys(sent.days[d].detail || {}).length > 0) entry.detailPatches = sent.days[d].detail;
            return entry;
          }));
        })
        .then(function () {
          inFlight = null;
          if (outboxIsEmpty(confirmSent(sent))) notify('saved');
          else return flush();
        })
        .catch(function (err) {
          inFlight = null;
          notify('error', err.message || 'Network error');
          retryTimer = setTimeout(flush, RETRY_MS);
        });
      return inFlight;
    }

    function queueDayPatch(ymd, corePatch, logPatches, detailPatches) {
      writeDb(applyPatch(readDb(), ymd, corePatch, logPatches, detailPatches));
      if (!gasMode) return;
      var box = readOutbox();
      var day = outboxDay(box, ymd);
      Object.assign(day.core, corePatch || {});
      Object.assign(day.log, logPatches || {});
      Object.assign(day.detail, detailPatches || {});
      Object.keys(logPatches || {}).forEach(function (itemId) {
        if ((Number(logPatches[itemId]) || 0) <= 0) delete day.detail[itemId];
      });
      writeJson(OUTBOX_KEY, box);
      notify('saving');
      scheduleFlush();
    }

    /** Rewrites logged values on many days at once: { date: { item_id: value } }. */
    function queueLogChanges(byDate) {
      var db = readDb();
      var box = readOutbox();
      Object.keys(byDate).forEach(function (ymd) {
        applyPatch(db, ymd, null, byDate[ymd]);
        Object.assign(outboxDay(box, ymd).log, byDate[ymd]);
      });
      writeDb(db);
      if (gasMode) {
        writeJson(OUTBOX_KEY, box);
        notify('saving');
        scheduleFlush();
      }
      return snapshot(db);
    }

    /**
     * Automatic values of many days: { date: { sleep_hours, screen_phone, screen_pc, 'item:<id>' } }.
     * The local copy follows TrackerAuto.merge; in Google mode the server merges them again against
     * its own rows, so a value typed elsewhere in the meantime wins.
     */
    function queueAutoValues(byDate) {
      var db = readDb();
      var box = readOutbox();
      Object.keys(byDate).forEach(function (ymd) {
        var day = outboxDay(box, ymd);
        applyAutoValues(db, ymd, byDate[ymd], gasMode ? day : null);
        Object.assign(day.auto, byDate[ymd]);
      });
      writeDb(db);
      if (gasMode) {
        writeJson(OUTBOX_KEY, box);
        notify('saving');
        scheduleFlush();
      }
      return snapshot(db);
    }

    function saveConfigItems(list) {
      var db = readDb();
      var before = db.configItems.map(function (v) { return v.item_id; });
      db.configItems = clone(list);
      writeDb(db);
      if (!gasMode) return;
      var box = readOutbox();
      // What this device knew: the server keeps the items another one added in the meantime.
      box.known = before.concat(box.known || []).filter(function (id, i, all) { return all.indexOf(id) === i; });
      box.config = clone(list);
      writeJson(OUTBOX_KEY, box);
      notify('saving');
      scheduleFlush();
    }

    /* ---------- Loading ---------- */

    function getCachedBootstrap() {
      if (!gasMode) return snapshot(readDb());
      var cached = readJson(GAS_CACHE_KEY, null);
      return isValidDb(cached) ? snapshot(cached) : null;
    }

    function loadBootstrap() {
      if (!gasMode) return Promise.resolve(snapshot(readDb()));
      bootstrapping = true;
      var before = restores;
      return (inFlight || Promise.resolve())
        .then(function () {
          return runGas('apiGetBootstrap');
        })
        .then(function (res) {
          if (!res || !Array.isArray(res.configItems)) throw new Error('Unexpected response from Google Sheets. Check that Code.gs and index.html are the same version.');
          if (restores !== before) {
            // A backup was restored in the meantime: this answer may be the data of before.
            bootstrapping = false;
            return snapshot(readDb());
          }
          var db = overlayOutbox({
            configItems: res.configItems,
            dailyCore: res.dailyCore || [],
            dailyLog: res.dailyLog || []
          });
          writeDb(db);
          bootstrapping = false;
          flush();
          return snapshot(db);
        })
        .catch(function (err) {
          bootstrapping = false;
          retryTimer = setTimeout(flush, RETRY_MS);
          throw err;
        });
    }

    /* ---------- Imports ---------- */

    /** `data` must already have gone through TrackerAnalytics.normalizeBackup. */
    function importBackup(data) {
      if (!gasMode) {
        removeKey(DEMO_DB_KEY);
        forgetOldDays();
        if (writeJson(LOCAL_DB_KEY, data)) {
          forgetCopy();
          notify('saved');
          if (changeListener) changeListener();
          return Promise.resolve(snapshot(readDb()));
        }
        // What is on disk is still the data of before: go back to it.
        delete memoryStore[LOCAL_DB_KEY];
        return Promise.reject(new Error(cannotSave()));
      }
      // Changes still in the queue must not reach the sheet after the restored data.
      restoring = true;
      restores++;
      notify('saving');
      return (inFlight || Promise.resolve())
        .then(function () {
          return runGas('apiImportBackup', data);
        })
        .then(function (res) {
          // A restore replaces everything, including changes still in the queue.
          removeKey(OUTBOX_KEY);
          restoring = false;
          restores++;
          writeDb(res);
          notify('saved');
          return snapshot(res);
        })
        .catch(function (err) {
          restoring = false;
          notify('error', err.message);
          retryTimer = setTimeout(flush, RETRY_MS);
          throw err;
        });
    }

    function importSleepEntries(entries) {
      var db = readDb();
      var box = readOutbox();
      entries.forEach(function (e) {
        var patch = { sleep_hours: e.sleep_hours, sleep_source: 'fitbit_import' };
        applyPatch(db, e.date, patch, null);
        Object.assign(outboxDay(box, e.date).core, patch);
      });
      writeDb(db);
      if (gasMode) {
        writeJson(OUTBOX_KEY, box);
        flush();
      }
      return snapshot(db);
    }

    /* ---------- Demo and reset (local only) ---------- */

    /** The demo lives in a separate space: real data is untouched. */
    function startDemo(anchorYmd) {
      writeJson(DEMO_DB_KEY, Seed.generateDemoDataset(anchorYmd, 60));
      return snapshot(readDb());
    }

    function stopDemo() {
      removeKey(DEMO_DB_KEY);
      return snapshot(readDb());
    }

    function resetLocalData() {
      var db = readDb();
      forgetOldDays();
      forgetCopy();
      forgetDamaged();
      writeDb({ configItems: db.configItems, dailyCore: [], dailyLog: [] });
      return snapshot(readDb());
    }

    /** Back to the first time the page was opened: no days, and the list to choose again. */
    function resetAll() {
      if (gasMode) return importBackup({ configItems: Seed.cloneInitialConfigItems(), dailyCore: [], dailyLog: [] });
      removeKey(DEMO_DB_KEY);
      removeKey(LOCAL_DB_KEY);
      forgetOldDays();
      forgetCopy();
      forgetDamaged();
      return Promise.resolve(snapshot(readDb()));
    }

    return {
      isGas: gasMode,
      onSyncStatus: function (cb) {
        statusListener = cb;
      },
      /** Notifies when another tab of the same browser changes the local data. */
      onExternalChange: function (cb) {
        root.addEventListener('storage', function (e) {
          if (!gasMode && (e.key === LOCAL_DB_KEY || e.key === DEMO_DB_KEY)) cb(snapshot(readDb()));
        });
      },
      getCachedBootstrap: getCachedBootstrap,
      loadBootstrap: loadBootstrap,
      queueDayPatch: queueDayPatch,
      flush: flush,
      queueLogChanges: queueLogChanges,
      queueAutoValues: queueAutoValues,
      saveConfigItems: saveConfigItems,
      importBackup: importBackup,
      importSleepEntries: importSleepEntries,
      /** The part of the web app's address after "#", where the Android app puts its values. */
      readHandoff: function () {
        return new Promise(function (resolve) {
          if (!gasMode || !google.script.url) return resolve('');
          google.script.url.getLocation(function (loc) { resolve((loc && loc.hash) || ''); });
        });
      },
      /** Removes it, so that reloading the page or saving its address does not repeat old values. */
      clearHandoff: function () {
        if (gasMode && google.script.history) google.script.history.replace(null, {}, '');
      },
      startDemo: startDemo,
      stopDemo: stopDemo,
      resetLocalData: resetLocalData,
      resetAll: resetAll,
      /** For the sync with Google: the days of this device, also while the demo is shown. */
      readDays: function () {
        var db = readJson(LOCAL_DB_KEY, null);
        return isValidDb(db) ? db : newDb();
      },
      /** False when there is nothing here, or a file that can no longer be read. */
      hasDays: function () { return isValidDb(readJson(LOCAL_DB_KEY, null)); },
      writeDays: writeDays,
      /** Days that could not be read when the page was opened: { from: 'copy', 'sync' or '', day, isSeen }, or null. */
      damaged: function () { return gasMode || !readText(DAMAGED_KEY) ? null : readJson(DAMAGED_NOTE_KEY, null) || { from: '', day: '' }; },
      damagedText: function () { return readText(DAMAGED_KEY); },
      hideDamaged: function () { writeJson(DAMAGED_NOTE_KEY, Object.assign({}, readJson(DAMAGED_NOTE_KEY, null), { isSeen: true })); },
      forgetDamaged: forgetDamaged,
      /** See applyAnswers. False when they are not saved: they have to be kept. */
      takeAnswers: function (answers) {
        var db = readJson(LOCAL_DB_KEY, null);
        return isValidDb(db) && writeDays(applyAnswers(db, answers, readJson(SEEN_KEY, null)));
      },
      onLocalChange: function (cb) {
        changeListener = cb;
      },
      snapshot: function () { return snapshot(readDb()); },
      store: { read: function (key) { return readJson(key, null); }, write: writeJson, remove: removeKey },
      loadPrefs: function () {
        return Object.assign({ theme: 'auto' }, readJson(PREFS_KEY, {}));
      },
      savePrefs: function (prefs) {
        writeJson(PREFS_KEY, prefs);
      }
    };
  }

  root.TrackerStorage = {
    createStorageAdapter: createStorageAdapter,
    applyPatch: applyPatch,
    applyAnswers: applyAnswers
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
