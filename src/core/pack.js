/**
 * Writes the days in much less space, without losing anything. A browser gives a page about five million characters:
 * written plainly, the days of somebody who follows many things would fill them in about three years; like this they
 * last for decades.
 *
 * Every value keeps the time it changed. Most of the space goes to repeating dates, names and times, so here each
 * day has its date once, each name is a number, and the times are counted from the first one of that day.
 */
(function (root) {
  'use strict';

  /** The columns of a day, with what they are when nothing was written. The rare ones are last: empty ends are left out. */
  var CORE = [
    ['date', ''], ['updated_at', ''], ['mood', ''], ['sleep_hours', ''], ['no_symptoms_confirmed', false], ['screen_hours', ''],
    ['sleep_source', 'manual'], ['note', ''], ['auto', ''], ['symptom_time', ''], ['symptom_context', '']
  ];
  var LOG = ['date', 'item_id', 'value', 'updated_at'];
  var RECENT = 1e9; // smaller times are not dates, see FIRST and AUTOMATIC in sync.js

  /** Text → number, when the way back gives the same text. */
  function packTime(iso) {
    var ms = typeof iso === 'string' && iso ? Date.parse(iso) : NaN;
    return ms > RECENT && new Date(ms).toISOString() === iso ? ms : iso;
  }

  function unpackTime(t) {
    return typeof t === 'number' ? new Date(t).toISOString() : t;
  }

  function hasOnly(row, fields) {
    var names = Object.keys(row);
    return names.length === fields.length && fields.every(function (f) { return row[f] !== undefined; });
  }

  /** A number for each different text, in the order they are met. */
  function numbering() {
    var list = [];
    var places = new Map();
    return {
      list: list,
      of: function (text) {
        if (!places.has(text)) {
          places.set(text, list.length);
          list.push(text);
        }
        return places.get(text);
      }
    };
  }

  /** @param {Object} db { configItems, dailyCore, dailyLog } */
  function packDays(db) {
    var names = numbering();
    var days = {};
    var others = [];
    db.dailyLog.forEach(function (l) {
      var t = packTime(l.updated_at);
      if (!hasOnly(l, LOG) || typeof l.date !== 'string' || typeof l.item_id !== 'string' || typeof t !== 'number') {
        others.push(l); // written by a newer version, or by hand in a backup
        return;
      }
      var day = days[l.date] || (days[l.date] = [t]);
      day.push(names.of(l.item_id), l.value, t - day[0]);
    });
    var core = db.dailyCore.map(function (c) {
      var row = CORE.map(function (f) {
        var v = c[f[0]] === undefined || c[f[0]] === null ? f[1] : c[f[0]];
        return f[0] === 'updated_at' ? packTime(v) : v;
      });
      while (row.length > 1 && row[row.length - 1] === CORE[row.length - 1][1]) row.pop();
      var more = Object.keys(c).filter(function (k) { return !CORE.some(function (f) { return f[0] === k; }); });
      return more.length === 0 ? row : { row: row, more: more.map(function (k) { return [k, c[k]]; }) };
    });
    return { packed: 'days', configItems: db.configItems, names: names.list, core: core, log: days, others: others };
  }

  function unpackDays(p) {
    var log = [];
    Object.keys(p.log).forEach(function (date) {
      var day = p.log[date];
      for (var i = 1; i < day.length; i += 3) {
        log.push({ date: date, item_id: p.names[day[i]], value: day[i + 1], updated_at: unpackTime(day[0] + day[i + 2]) });
      }
    });
    return {
      configItems: p.configItems,
      dailyCore: p.core.map(function (c) {
        var row = Array.isArray(c) ? c : c.row;
        var out = {};
        CORE.forEach(function (f, i) { out[f[0]] = i < row.length ? row[i] : f[1]; });
        out.updated_at = unpackTime(out.updated_at);
        (c.more || []).forEach(function (m) { out[m[0]] = m[1]; });
        return out;
      }),
      dailyLog: log.concat(p.others)
    };
  }

  /** The state of the sync, { 'kind|date|name': [time, value] or [time, value, 1] }: see sync.js. */
  function packState(state) {
    var names = numbering();
    var days = {};
    var others = {};
    Object.keys(state).forEach(function (key) {
      var parts = key.split('|');
      var e = state[key];
      if (parts.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(parts[1])) {
        others[key] = e;
        return;
      }
      var day = days[parts[1]] || (days[parts[1]] = [0]);
      if (!day[0] && e[0] > RECENT) day[0] = e[0];
      day.push(names.of(parts[0] + '|' + parts[2]) * 2 + (e[2] ? 1 : 0), e[1], e[0]);
    });
    Object.keys(days).forEach(function (date) {
      var day = days[date];
      // The small ones are not dates: written as text, so they are told apart.
      for (var i = 3; i < day.length; i += 3) day[i] = day[i] > RECENT ? day[i] - day[0] : String(day[i]);
    });
    return { packed: 'state', names: names.list, days: days, others: others };
  }

  function unpackState(p) {
    var out = Object.assign({}, p.others);
    Object.keys(p.days).forEach(function (date) {
      var day = p.days[date];
      for (var i = 1; i < day.length; i += 3) {
        var name = p.names[Math.floor(day[i] / 2)].split('|');
        var e = [typeof day[i + 2] === 'string' ? Number(day[i + 2]) : day[0] + day[i + 2], day[i + 1]];
        if (day[i] % 2) e.push(1);
        out[name[0] + '|' + date + '|' + name[1]] = e;
      }
    });
    return out;
  }

  /** Whatever was packed, as it was. */
  function unpack(x) {
    if (x && x.packed === 'days') return unpackDays(x);
    if (x && x.packed === 'state') return unpackState(x);
    return x;
  }

  /* ---------- Bytes and text ---------- */

  function toBase64(bytes) {
    var text = '';
    for (var i = 0; i < bytes.length; i += 32768) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(text);
  }

  function fromBase64(text) {
    var raw = atob(text);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  /* ---------- The file in Google ---------- */

  var LARGE = 1000000;
  var START = '{"format":"habit-tracker-sync","version":2,"data":{},"gzip":"';

  function through(bytes, stream) {
    return new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  }

  /**
   * A large file is sent compressed, in about an eighth of the space. A small one stays as it always was, so the
   * devices that have not been updated yet can read it.
   */
  function squeeze(text) {
    if (text.length < LARGE || typeof root.CompressionStream === 'undefined') return Promise.resolve(text);
    return through(new TextEncoder().encode(text), new root.CompressionStream('gzip')).then(function (buffer) {
      return START + toBase64(new Uint8Array(buffer)) + '"}';
    });
  }

  /** The text given to squeeze(). Anything else comes back as it is: decode() of sync.js says what is wrong with it. */
  function unsqueeze(text) {
    if (String(text || '').indexOf(START) !== 0 || typeof root.DecompressionStream === 'undefined') return Promise.resolve(text);
    return Promise.resolve().then(function () {
      return through(fromBase64(text.slice(START.length, -2)), new root.DecompressionStream('gzip'));
    }).then(function (buffer) {
      return new TextDecoder().decode(buffer);
    }, function () {
      throw new Error('The copy in Google cannot be read.');
    });
  }

  var TrackerPack = {
    packDays: packDays,
    packState: packState,
    unpack: unpack,
    toBase64: toBase64,
    fromBase64: fromBase64,
    squeeze: squeeze,
    unsqueeze: unsqueeze
  };

  root.TrackerPack = TrackerPack;
  if (typeof module !== 'undefined' && module.exports) module.exports = TrackerPack;
})(typeof globalThis !== 'undefined' ? globalThis : this);
