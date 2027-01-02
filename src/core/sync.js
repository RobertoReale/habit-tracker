/**
 * The same days on more devices, through one file that each of them reads, puts together with its own and
 * writes back. Used by the page only.
 *
 * Every value has a key and the time it changed: { key: [time, value] }, where a null value was deleted. One that
 * nobody typed is [time, value, 1]. The settings (`pref|…`) are never deleted: a device without one leaves it alone.
 * What a newer version may add, and this one does not know, travels along untouched: the devices are not all updated
 * on the same day.
 * Putting two of these together keeps the newest of each key, so the order in which the devices write, or a
 * write lost because two of them wrote at the same moment, does not matter: the next time they agree again.
 *
 * The rest of the page knows nothing about this: the times come from comparing the days with the last ones seen.
 */
(function (root) {
  'use strict';

  var FORMAT = 'habit-tracker-sync';
  var VERSION = 1;

  var ITEM_FIELDS = ['name', 'block', 'group', 'input_type', 'active', 'order', 'weekly_goal', 'polarity', 'parent_id', 'created_at', 'archived_at', 'daily_goal', 'paused', 'detail_mode', 'detail_prompt'];
  var SPLIT_ITEM_FIELDS = ['order', 'paused'];
  var CORE_FIELDS = ['mood', 'screen_hours', 'note', 'symptom_time', 'symptom_context'];

  /**
   * The times of the values nobody typed: 1 for a list as it came, then 2, 3… for automatic values. They are
   * lower than any date, so a typed value always wins, also over an automatic one that arrives later.
   */
  var FIRST = 1;
  var AUTOMATIC = 2;

  function Auto() {
    return root.TrackerAuto || require('./auto.js');
  }

  function isEmpty(v) {
    return v === '' || v === null || v === undefined || v === false;
  }

  /** The time of a row, in milliseconds. */
  function timeOf(iso) {
    var t = Date.parse(iso || '');
    return isFinite(t) && t > AUTOMATIC ? t : FIRST;
  }

  /**
   * @param {Object} db               { configItems, dailyCore, dailyLog, settings }; without `settings` none is known
   * @param {function} [originalName] item → its name in the language of the program, if it still has the one it came
   *                                  with: two devices in different languages must not take turns translating it
   * @returns {Object} key → { value, time }
   */
  function flatten(db, originalName) {
    var out = {};
    var cores = {};
    var logs = {};
    function timeIn(date, field, row) {
      return cores[date] && cores[date].auto && Auto().isAutomatic(cores[date], logs[date], field) ? AUTOMATIC : timeOf(row.updated_at);
    }
    db.dailyCore.forEach(function (c) { cores[c.date] = c; });
    db.dailyLog.forEach(function (l) { (logs[l.date] = logs[l.date] || {})[l.item_id] = l.value; });

    db.configItems.forEach(function (v) {
      var item = {};
      ITEM_FIELDS.forEach(function (f) { item[f] = v[f] === undefined || v[f] === null ? '' : v[f]; });
      if (originalName) item.name = originalName(v);
      out['item|' + v.item_id] = { value: item, time: FIRST };
      SPLIT_ITEM_FIELDS.forEach(function (f) {
        out['itemf|' + v.item_id + '|' + f] = { value: item[f], time: FIRST };
      });
    });
    db.dailyCore.forEach(function (c) {
      var time = timeOf(c.updated_at);
      CORE_FIELDS.forEach(function (f) {
        if (!isEmpty(c[f])) out['day|' + c.date + '|' + f] = { value: c[f], time: f === 'screen_hours' ? timeIn(c.date, f, c) : time };
      });
      if (!isEmpty(c.sleep_hours)) {
        out['day|' + c.date + '|sleep'] = { value: [c.sleep_hours, c.sleep_source || 'manual'], time: timeIn(c.date, 'sleep_hours', c) };
      }
      if (c.no_symptoms_confirmed) out['day|' + c.date + '|calm'] = { value: true, time: time };
      // One by one: the phone may know the sleep and the computer the hours online of the same day.
      var auto = Auto().parseAuto(c.auto);
      Object.keys(auto).forEach(function (source) {
        if (source !== 'typed') out['auto|' + c.date + '|' + source] = { value: auto[source], time: AUTOMATIC };
      });
      (auto.typed || []).forEach(function (field) {
        out['typed|' + c.date + '|' + field] = { value: true, time: time };
      });
    });
    Object.keys(db.settings || {}).forEach(function (name) { out['pref|' + name] = { value: db.settings[name], time: FIRST }; });
    db.dailyLog.forEach(function (l) {
      if (Number(l.value)) out['log|' + l.date + '|' + l.item_id] = { value: Number(l.value), time: timeIn(l.date, 'item:' + l.item_id, l) };
      if (Number(l.value) > 0 && !isEmpty(l.detail) && String(l.detail).trim() !== '') {
        out['detail|' + l.date + '|' + l.item_id] = { value: String(l.detail), time: timeOf(l.updated_at) };
      }
    });
    return out;
  }

  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function entry(time, value, isAuto) {
    return isAuto ? [time, value, 1] : [time, value];
  }

  /** At the same time a typed value wins; then any choice will do, if it is the same on every device. */
  function wins(a, b) {
    if (a[0] !== b[0]) return a[0] > b[0];
    if (Boolean(a[2]) !== Boolean(b[2])) return !a[2];
    return JSON.stringify(a[1]) > JSON.stringify(b[1]);
  }

  function isSetting(key) {
    return key.indexOf('pref|') === 0;
  }

  /** Something this version reads and writes. The rest comes from a newer one. */
  function isKnown(key) {
    var parts = key.split('|');
    if (parts[0] === 'day') return parts[2] === 'sleep' || parts[2] === 'calm' || CORE_FIELDS.indexOf(parts[2]) !== -1;
    if (parts[0] === 'itemf') return parts.length === 3 && SPLIT_ITEM_FIELDS.indexOf(parts[2]) !== -1;
    return ['item', 'pref', 'log', 'detail', 'auto', 'typed'].indexOf(parts[0]) !== -1;
  }

  function stripSplit(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
    var out = Object.assign({}, obj);
    SPLIT_ITEM_FIELDS.forEach(function (f) { delete out[f]; });
    return out;
  }

  /** An item with also the fields that only a newer version knows. */
  function withOldFields(old, value) {
    return old && old[1] && typeof old[1] === 'object' && !Array.isArray(old[1]) && typeof value === 'object' ? Object.assign({}, old[1], value) : value;
  }

  /** An item saved by a version without some of the fields: they were empty, which is not a change to tell the others. */
  function withNewFields(value) {
    var out = Object.assign({}, value);
    ITEM_FIELDS.forEach(function (f) { if (out[f] === undefined) out[f] = ''; });
    return out;
  }

  /** The state with what changed in the days since then. The state given is not touched. */
  function stamp(state, flat, now) {
    var isFirst = Object.keys(state).length === 0;
    var out = Object.assign({}, state);
    Object.keys(flat).forEach(function (key) {
      var old = state[key];
      var time = flat[key].time;
      var isAuto = time === AUTOMATIC;
      var isItem = key.indexOf('item|') === 0;
      var value = isItem ? withOldFields(old, flat[key].value) : flat[key].value;
      var was = old && old[1] && isItem ? withNewFields(old[1]) : old && old[1];
      if (old && same(isItem ? stripSplit(was) : was, isItem ? stripSplit(value) : value) && (isAuto || !old[2])) return;
      if (!old && key.indexOf('itemf|') === 0) {
        var parts = key.split('|');
        var parentOld = state['item|' + parts[1]];
        if (parentOld && parentOld[1] && typeof parentOld[1] === 'object') {
          var parentVal = parentOld[1][parts[2]] === undefined ? '' : parentOld[1][parts[2]];
          if (same(parentVal, value)) {
            out[key] = entry(parentOld[0], value, false);
            return;
          }
        }
      }
      if (isAuto) time = old ? old[0] + 1 : AUTOMATIC;
      // After the old one even if the clock of this device is behind.
      else if (!isFirst && !(time > (old ? old[0] : AUTOMATIC))) time = Math.max(now, old ? old[0] + 1 : 0);
      out[key] = entry(time, value, isAuto);
    });
    Object.keys(state).forEach(function (key) {
      if (!flat[key] && state[key][1] !== null && !isSetting(key) && isKnown(key)) out[key] = [Math.max(now, state[key][0] + 1), null];
    });
    return out;
  }

  /** The newest of each key. */
  function merge(a, b) {
    var out = Object.assign({}, a);
    Object.keys(b).forEach(function (key) {
      if (!a[key] || wins(b[key], a[key])) out[key] = b[key];
    });
    return out;
  }

  /**
   * merge(), without losing the items somebody still uses: a deleted one comes back when there are values logged
   * on it, or when this device joins now (`isFirst`) and has it in its list. It may have been deleted long ago. A habit
   * or symptom also comes back for the options that stay: without it they would not be shown anywhere.
   */
  function join(mine, theirs, isFirst) {
    var out = merge(mine, theirs);
    var used = {};
    var isItem = function (key) { return key.indexOf('item|') === 0; };
    /** Of what one of the two deleted, what the other still has. */
    function keptOf(key) {
      return mine[key] && mine[key][1] !== null ? mine[key] : theirs[key] && theirs[key][1] !== null ? theirs[key] : null;
    }
    function comesBack(key) {
      var kept = keptOf(key);
      return kept && (used[key] || (isFirst && kept === mine[key])) ? kept : null;
    }
    Object.keys(out).forEach(function (key) {
      if (out[key][1] === null) return;
      var parts = key.split('|');
      if (parts[0] === 'log') used['item|' + parts[2]] = true;
      else if (parts[2] === 'screen_hours') used['item|met_screen'] = true;
    });
    var missing = {}; // the deleted ones with options that stay
    Object.keys(out).filter(isItem).forEach(function (key) {
      var kept = out[key][1] !== null ? out[key] : comesBack(key);
      var parent = kept && kept[1].parent_id;
      if (parent && out['item|' + parent] && out['item|' + parent][1] === null) missing[parent] = true;
    });
    Object.keys(missing).forEach(function (parent) { used['item|' + parent] = true; });
    // An option was ticked because its habit was there. Deleting the habit took it away from that day too, and so did
    // clearing the day before the option was ticked: there it comes back.
    Object.keys(out).forEach(function (key) {
      var parts = key.split('|');
      if (parts[0] !== 'log' || !(out[key][1] > 0)) return;
      var option = 'item|' + parts[2];
      var kept = out[option] && out[option][1] !== null ? out[option] : keptOf(option);
      var parent = kept && kept[1].parent_id;
      var day = 'log|' + parts[1] + '|' + parent;
      if (!parent || !out[day] || out[day][1] !== null) return;
      var isDeleted = Boolean(missing[parent] && keptOf('item|' + parent));
      if (isDeleted || (keptOf(day) && out[key][0] > out[day][0])) out[day] = [out[day][0] + 1, (keptOf(day) || [0, 1])[1]];
    });
    Object.keys(out).forEach(function (key) {
      if (!isItem(key) || out[key][1] !== null) return;
      var kept = comesBack(key);
      if (kept) {
        out[key] = [out[key][0] + 1, kept[1]];
        var id = key.slice(5);
        var src = kept === mine[key] ? mine : theirs;
        SPLIT_ITEM_FIELDS.forEach(function (f) {
          var fk = 'itemf|' + id + '|' + f;
          if (out[fk] && out[fk][1] === null) {
            var fVal = src[fk] && src[fk][1] !== null ? src[fk][1] : (kept[1][f] === undefined ? '' : kept[1][f]);
            out[fk] = [out[fk][0] + 1, fVal];
          }
        });
      }
    });
    return joinTwins(out);
  }

  /**
   * Two devices that add "Anna" and "anna" to the same habit before they meet have the same option twice. Here it
   * becomes one, with the days of both: ticked where either was. Everything is decided by looking only at the state,
   * never at who has it, so all the devices end up with the same one, and doing it again changes nothing.
   */
  function joinTwins(state) {
    var byName = {};
    Object.keys(state).sort().forEach(function (key) {
      var v = key.indexOf('item|') === 0 && state[key][1];
      if (!v || !v.parent_id) return;
      var name = v.parent_id + '|' + String(v.name).trim().toLowerCase();
      (byName[name] = byName[name] || []).push(key.slice(5));
    });
    var into = {}; // the ones that go → the first by identity, which stays
    Object.keys(byName).forEach(function (name) {
      byName[name].slice(1).forEach(function (id) { into[id] = byName[name][0]; });
    });
    if (Object.keys(into).length === 0) return state;

    var out = Object.assign({}, state);
    Object.keys(state).forEach(function (key) {
      var parts = key.split('|');
      var isDay = parts[0] === 'log' || parts[0] === 'detail';
      var stays = into[parts[isDay ? 2 : 1]];
      if (!stays || state[key][1] === null || !(isDay || parts[0] === 'item' || parts[0] === 'itemf')) return;
      var to = isDay ? parts[0] + '|' + parts[1] + '|' + stays : 'item|' + stays;
      if (parts[0] === 'item') {
        // What was chosen last about it, and its days count from when the first of the two was there.
        var from = [out[to][1].created_at || '', state[key][1].created_at || ''].sort()[0];
        var last = wins(state[key], out[to]) ? state[key] : out[to];
        out[to] = [last[0], Object.assign({}, last[1], { created_at: from })];
      } else if (isDay) {
        if (!out[to]) out[to] = state[key];
        else if (out[to][1] === null) out[to] = [Math.max(out[to][0] + 1, state[key][0]), state[key][1]];
        else if (wins(state[key], out[to])) out[to] = state[key];
      }
      out[key] = [state[key][0] + 1, null];
    });
    return out;
  }

  /** The state with only these days, for all the devices: they win over everything known so far. The settings stay. */
  function replace(state, flat, now) {
    var out = stamp(state, {}, now);
    Object.keys(out).forEach(function (key) {
      if (!isKnown(key) && out[key][1] !== null) out[key] = [Math.max(now, out[key][0] + 1), null];
    });
    Object.keys(flat).forEach(function (key) {
      out[key] = entry(out[key] ? Math.max(now, out[key][0] + 1) : now, flat[key].value, flat[key].time === AUTOMATIC);
    });
    return out;
  }

  /** Back to { configItems, dailyCore, dailyLog, settings }. */
  function inflate(state) {
    var items = [];
    var itemFields = {};
    var core = {};
    var log = [];
    var settings = {};
    var autos = {};
    var details = {};
    var filled = []; // the values that can come from a source: known only when those of all the devices are there

    function dayOf(date) {
      return core[date] || (core[date] = {
        date: date, mood: '', sleep_hours: '', sleep_source: 'manual', screen_hours: '', note: '',
        no_symptoms_confirmed: false, symptom_time: '', symptom_context: '', updated_at: '', auto: ''
      });
    }

    Object.keys(state).sort().forEach(function (key) {
      var time = state[key][0];
      var value = state[key][1];
      if (value === null || !isKnown(key)) return;
      var parts = key.split('|');
      var isAuto = Boolean(state[key][2]);
      var iso = time > 1e6 ? new Date(time).toISOString() : '';
      if (parts[0] === 'item') {
        items.push(Object.assign({ item_id: parts[1] }, value));
      } else if (parts[0] === 'itemf') {
        (itemFields[parts[1]] = itemFields[parts[1]] || {})[parts[2]] = value;
      } else if (parts[0] === 'pref') {
        settings[parts[1]] = value;
      } else if (parts[0] === 'log') {
        log.push({ date: parts[1], item_id: parts[2], value: value, updated_at: iso });
        filled.push({ row: log[log.length - 1], key: 'value', field: 'item:' + parts[2], isAuto: isAuto });
      } else if (parts[0] === 'detail') {
        if (String(value).trim() !== '') details[parts[1] + '|' + parts[2]] = { text: String(value), iso: iso };
      } else if (parts[0] === 'auto' || parts[0] === 'typed') {
        dayOf(parts[1]);
        var auto = autos[parts[1]] || (autos[parts[1]] = {});
        if (parts[0] === 'auto') auto[parts[2]] = value;
        else (auto.typed = auto.typed || []).push(parts[2]);
      } else if (parts[0] === 'day') {
        var c = dayOf(parts[1]);
        if (iso > c.updated_at) c.updated_at = iso;
        if (parts[2] === 'screen_hours') filled.push({ row: c, key: parts[2], field: parts[2], isAuto: isAuto });
        if (parts[2] === 'sleep') filled.push({ row: c, key: 'sleep_hours', field: 'sleep_hours', isAuto: isAuto });
        if (parts[2] === 'sleep') {
          c.sleep_hours = value[0];
          c.sleep_source = value[1];
        } else if (parts[2] === 'calm') {
          c.no_symptoms_confirmed = true;
        } else {
          c[parts[2]] = value;
        }
      }
    });
    filled.forEach(function (f) {
      var auto = autos[f.row.date] || {};
      var value = Auto().autoValue(auto, f.field);
      if (value === undefined) return;
      if (f.isAuto) f.row[f.key] = value;
      // Typed on one device while another was filling in the same number: it stays typed.
      else if (f.row[f.key] === value && (auto.typed || []).indexOf(f.field) === -1) auto.typed = (auto.typed || []).concat(f.field);
    });
    // "None today" on one device and a symptom on another: the symptom is there.
    var isSymptom = {};
    items.forEach(function (v) { isSymptom[v.item_id] = v.block === 'symptoms'; });
    log.forEach(function (l) {
      var det = details[l.date + '|' + l.item_id];
      if (det && l.value > 0) {
        l.detail = det.text;
        if (det.iso > l.updated_at) l.updated_at = det.iso;
      }
      if (isSymptom[l.item_id] && l.value > 0 && core[l.date]) core[l.date].no_symptoms_confirmed = false;
    });
    Object.keys(autos).forEach(function (date) { core[date].auto = JSON.stringify(autos[date]); });
    items.forEach(function (v) { if (itemFields[v.item_id]) Object.assign(v, itemFields[v.item_id]); });
    items.sort(function (a, b) { return a.order - b.order || (a.item_id < b.item_id ? -1 : 1); });
    return { configItems: items, dailyCore: Object.keys(core).map(function (d) { return core[d]; }), dailyLog: log, settings: settings };
  }

  function encode(state) {
    var sorted = {};
    Object.keys(state).sort().forEach(function (key) { sorted[key] = state[key]; });
    return JSON.stringify({ format: FORMAT, version: VERSION, data: sorted });
  }

  function isEntry(key, entry) {
    if (!Array.isArray(entry) || (entry.length !== 2 && !(entry.length === 3 && entry[2] === 1)) || typeof entry[0] !== 'number' || !(entry[0] > 0 && entry[0] < 8e15)) return false;
    var value = entry[1];
    if (/^pref\|\w+$/.test(key)) return value !== undefined;
    if (!isKnown(key)) return /^[\w-]+(\|[^|]+)*$/.test(key);
    if (/^item\|[\w-]+$/.test(key)) return value === null || (typeof value === 'object' && typeof value.name === 'string');
    var im = /^itemf\|([\w-]+)\|(order|paused)$/.exec(key);
    if (im) return value === null || (im[2] === 'order' ? (typeof value === 'number' && isFinite(value)) || value === '' : typeof value === 'string');
    var m = /^(day|log|detail|auto|typed)\|\d{4}-\d{2}-\d{2}\|([\w-]+(?::[\w-]+)?)$/.exec(key);
    if (!m) return false;
    if (value === null) return true;
    if (m[1] === 'log' || m[1] === 'auto') return typeof value === 'number' && isFinite(value);
    if (m[1] === 'detail') return typeof value === 'string';
    if (m[1] === 'typed') return value === true;
    if (m[2] === 'sleep') return Array.isArray(value) && value.length === 2;
    if (m[2] === 'calm') return value === true;
    return CORE_FIELDS.indexOf(m[2]) !== -1 && (typeof value === 'string' || typeof value === 'number');
  }

  /** Reads a file. An empty one has nothing; one that is not understood throws, so it is never written over. */
  function decode(text) {
    if (!String(text || '').trim()) return {};
    var file;
    try {
      file = JSON.parse(text);
    } catch (e) {
      file = null;
    }
    if (!file || file.format !== FORMAT || !file.data || typeof file.data !== 'object') throw new Error('The copy in Google cannot be read.');
    if (file.version > VERSION) throw new Error('The copy in Google comes from a newer version: update this one.');
    var out = {};
    Object.keys(file.data).forEach(function (key) {
      if (isEntry(key, file.data[key])) out[key] = file.data[key];
    });
    return out;
  }

  /** Something to show: at least one item or one day. */
  function hasContent(state) {
    return Object.keys(state).some(function (key) { return state[key][1] !== null && !isSetting(key) && key.indexOf('itemf|') !== 0 && isKnown(key); });
  }

  var TrackerSync = {
    flatten: flatten,
    stamp: stamp,
    merge: merge,
    join: join,
    replace: replace,
    inflate: inflate,
    encode: encode,
    decode: decode,
    hasContent: hasContent
  };

  root.TrackerSync = TrackerSync;
  if (typeof module !== 'undefined' && module.exports) module.exports = TrackerSync;
})(typeof globalThis !== 'undefined' ? globalThis : this);
