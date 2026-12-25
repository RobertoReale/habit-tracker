/**
 * Values filled in automatically (sleep, screen time, logged items), shared by the page and Code.gs.
 *
 * The `auto` column of a day holds, as JSON, the last automatic value of each source. A field follows
 * the automatic value only while it is empty and never filled, or still equal to the previous automatic
 * value: a typed value, or an automatic one emptied by hand, stays as it is. The fields changed by hand
 * are listed under `typed`, so they stay even if an automatic value happens to be the same one day.
 */
(function (root) {
  'use strict';

  var CORE_SOURCES = ['sleep_hours', 'screen_phone', 'screen_pc'];

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function quarter(n) {
    return Math.round(n * 4) / 4;
  }

  function isEmpty(v) {
    return v === '' || v === null || v === undefined || (typeof v === 'number' && isNaN(v));
  }

  function isValidValue(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0;
  }

  function isItemKey(key) {
    return key.indexOf('item:') === 0 && key.length > 5;
  }

  function isField(key) {
    return key === 'sleep_hours' || key === 'screen_hours' || isItemKey(key);
  }

  function isTyped(auto, field) {
    return Boolean(auto.typed) && auto.typed.indexOf(field) !== -1;
  }

  function isSource(key) {
    return CORE_SOURCES.indexOf(key) !== -1 || isItemKey(key);
  }

  /** Broken or missing JSON counts as empty. An item at 0 is no value: 0 means "no answer" in the log. */
  function parseAuto(raw) {
    if (!raw) return {};
    var obj = raw;
    if (typeof raw === 'string') {
      try {
        obj = JSON.parse(raw);
      } catch (e) {
        return {};
      }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
    var out = {};
    Object.keys(obj).forEach(function (key) {
      if (isSource(key) && isValidValue(obj[key]) && !(isItemKey(key) && round2(obj[key]) === 0)) out[key] = obj[key];
    });
    if (Array.isArray(obj.typed)) {
      var typed = obj.typed.filter(function (f, i, all) { return typeof f === 'string' && isField(f) && all.indexOf(f) === i; });
      if (typed.length > 0) out.typed = typed;
    }
    return out;
  }

  /** The automatic value of a field, as it would be stored, or undefined. */
  function autoValue(auto, field) {
    if (field === 'sleep_hours') {
      return auto.sleep_hours === undefined ? undefined : quarter(auto.sleep_hours);
    }
    if (field === 'screen_hours') {
      if (auto.screen_phone === undefined && auto.screen_pc === undefined) return undefined;
      return Math.min(24, round2((auto.screen_phone || 0) + (auto.screen_pc || 0)));
    }
    return auto[field] === undefined ? undefined : round2(auto[field]);
  }

  /** In the log 0 means "no answer". */
  function currentValue(core, log, field) {
    if (isItemKey(field)) {
      var v = log ? log[field.slice(5)] : undefined;
      return isEmpty(v) || Number(v) === 0 ? '' : Number(v);
    }
    var c = core ? core[field] : undefined;
    return isEmpty(c) ? '' : Number(c);
  }

  function sameValue(a, b) {
    return a !== undefined && b !== '' && round2(Number(a)) === round2(Number(b));
  }

  function isAutomatic(core, log, field) {
    var cur = currentValue(core, log, field);
    var auto = parseAuto(core && core.auto);
    return cur !== '' && !isTyped(auto, field) && sameValue(autoValue(auto, field), cur);
  }

  function fieldOf(key) {
    if (key === 'screen_phone' || key === 'screen_pc') return 'screen_hours';
    return key;
  }

  /** The fields a change sets or clears by hand: sleep_hours, screen_hours, item:<id>. */
  function typedFields(corePatch, logPatch) {
    var out = [];
    ['sleep_hours', 'screen_hours'].forEach(function (field) {
      if (corePatch && Object.prototype.hasOwnProperty.call(corePatch, field)) out.push(field);
    });
    Object.keys(logPatch || {}).forEach(function (id) {
      out.push('item:' + id);
    });
    return out;
  }

  /**
   * @param {Object|undefined} core  the day's Daily_Core row
   * @param {Object} log             item_id → value for that day
   * @param {Object} incoming        any of sleep_hours, screen_phone, screen_pc, item:<id> → number >= 0
   * @param {Array<string>} [typed]  fields set or cleared by hand along with these values (typedFields):
   *                                 they win, `auto` only records the new value and that they were typed
   * @returns {{corePatch: Object, logPatch: Object}}
   */
  function merge(core, log, incoming, typed) {
    var before = parseAuto(core && core.auto);
    var after = Object.assign({}, before);
    var fields = [];
    var changedAuto = false;

    function markTyped(field) {
      if (isTyped(after, field)) return;
      after.typed = (after.typed || []).concat(field);
      changedAuto = true;
    }

    Object.keys(incoming || {}).forEach(function (key) {
      var val = incoming[key];
      if (!isValidValue(val) || !isSource(key)) return;
      val = round2(val);
      if (isItemKey(key) && val === 0) return;
      if (after[key] !== val) {
        after[key] = val;
        changedAuto = true;
      }
      var field = fieldOf(key);
      if (typed && typed.indexOf(field) !== -1) markTyped(field);
      else if (fields.indexOf(field) === -1) fields.push(field);
    });

    var corePatch = {};
    var logPatch = {};
    fields.forEach(function (field) {
      if (isTyped(before, field)) return;
      var cur = currentValue(core, log, field);
      var prev = autoValue(before, field);
      var follows = cur === '' ? prev === undefined : sameValue(prev, cur);
      var next = autoValue(after, field);
      if (!follows) markTyped(field);
      if (!follows || sameValue(next, cur)) return;
      if (isItemKey(field)) {
        logPatch[field.slice(5)] = next;
      } else {
        corePatch[field] = next;
        if (field === 'sleep_hours') corePatch.sleep_source = 'health_connect';
      }
    });

    if (changedAuto) corePatch.auto = JSON.stringify(after);
    return { corePatch: corePatch, logPatch: logPatch };
  }

  var TrackerAuto = {
    merge: merge,
    typedFields: typedFields,
    isAutomatic: isAutomatic,
    parseAuto: parseAuto,
    autoValue: autoValue
  };

  root.TrackerAuto = TrackerAuto;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrackerAuto;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
