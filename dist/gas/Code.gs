/**
 * Google Apps Script backend for Habit Tracker (habits, mood and sleep).
 * Stores data in a private Google Sheet (3 normalized tabs: Config_Items, Daily_Core, Daily_Log).
 *
 * The page and the functions it calls check that the caller is the owner, so that a deployment opened to
 * others by mistake shows nothing. Names ending with "_" cannot be called from outside.
 */

// The rule for automatic values, the same file the page uses (src/core/auto.js).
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


var SHEET_CONFIG = 'Config_Items';
var SHEET_CORE = 'Daily_Core';
var SHEET_LOG = 'Daily_Log';

var HEADERS_CONFIG = [
  'item_id',
  'name',
  'block',
  'group',
  'input_type',
  'active',
  'order',
  'weekly_goal',
  'polarity',
  'parent_id',
  'created_at',
  'archived_at',
  'daily_goal',
  'paused',
  'detail_mode',
  'detail_prompt'
];

var HEADERS_CORE = [
  'date',
  'mood',
  'sleep_hours',
  'sleep_source',
  'screen_hours',
  'note',
  'no_symptoms_confirmed',
  'symptom_time',
  'symptom_context',
  'updated_at',
  'auto'
];

var HEADERS_LOG = [
  'date',
  'item_id',
  'value',
  'updated_at',
  'detail'
];

// Bump when columns change: sheets are realigned on the next start.
var SCHEMA_VERSION = '7';

var TEXT_COLUMNS = [
  'date', 'item_id', 'name', 'group', 'parent_id', 'created_at', 'archived_at', 'paused',
  'detail_mode', 'detail_prompt', 'detail',
  'note', 'symptom_time', 'symptom_context', 'updated_at', 'auto'
];

var DEFAULT_CONFIG_ITEMS = [
  {
    "item_id": "hab_exercise",
    "name": "Exercise",
    "block": "habits",
    "group": "health",
    "input_type": "boolean",
    "active": true,
    "order": 1,
    "weekly_goal": 3,
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "hab_water",
    "name": "Drink water",
    "block": "habits",
    "group": "health",
    "input_type": "boolean",
    "active": true,
    "order": 2,
    "weekly_goal": "",
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "hab_food",
    "name": "Eat healthy",
    "block": "habits",
    "group": "health",
    "input_type": "boolean",
    "active": true,
    "order": 3,
    "weekly_goal": "",
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "hab_walk",
    "name": "Go for a walk",
    "block": "habits",
    "group": "health",
    "input_type": "boolean",
    "active": true,
    "order": 4,
    "weekly_goal": "",
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "hab_read",
    "name": "Read",
    "block": "habits",
    "group": "productivity",
    "input_type": "boolean",
    "active": true,
    "order": 5,
    "weekly_goal": "",
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "hab_work",
    "name": "Focused work",
    "block": "habits",
    "group": "productivity",
    "input_type": "boolean",
    "active": true,
    "order": 6,
    "weekly_goal": "",
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "hab_friends",
    "name": "See friends",
    "block": "habits",
    "group": "social",
    "input_type": "boolean",
    "active": true,
    "order": 7,
    "weekly_goal": "",
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "hab_clean",
    "name": "Clean",
    "block": "habits",
    "group": "home",
    "input_type": "boolean",
    "active": true,
    "order": 8,
    "weekly_goal": "",
    "polarity": "positive",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "sym_headache",
    "name": "Headache",
    "block": "symptoms",
    "group": "",
    "input_type": "scale_0_3",
    "active": true,
    "order": 1,
    "weekly_goal": "",
    "polarity": "negative",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "sym_fatigue",
    "name": "Fatigue",
    "block": "symptoms",
    "group": "",
    "input_type": "scale_0_3",
    "active": true,
    "order": 2,
    "weekly_goal": "",
    "polarity": "negative",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "sym_back",
    "name": "Back pain",
    "block": "symptoms",
    "group": "",
    "input_type": "scale_0_3",
    "active": true,
    "order": 3,
    "weekly_goal": "",
    "polarity": "negative",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  },
  {
    "item_id": "met_screen",
    "name": "Screen time",
    "block": "metrics",
    "group": "",
    "input_type": "number",
    "active": true,
    "order": 1,
    "weekly_goal": "",
    "polarity": "negative",
    "parent_id": "",
    "created_at": "",
    "archived_at": "",
    "daily_goal": "",
    "paused": "",
    "detail_mode": "",
    "detail_prompt": ""
  }
];

var NOT_ALLOWED = 'Not allowed.';

function getScriptTz_() {
  return Session.getScriptTimeZone() || 'Etc/UTC';
}

function nowIso_() {
  return new Date().toISOString();
}

function todayYmd_() {
  return Utilities.formatDate(new Date(), getScriptTz_(), 'yyyy-MM-dd');
}

/** A date or a time typed in the Sheet is in the time zone of the Sheet, not in that of the script. */
function getSheetTz_() {
  if (!getSheetTz_.zone) getSheetTz_.zone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || getScriptTz_();
  return getSheetTz_.zone;
}

function isDate_(val) {
  return Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime());
}

/** Text that is not a date stays as it is: see isYmd_. */
function toYmd_(val) {
  if (val === null || val === undefined || val === '') return '';
  if (isDate_(val)) return Utilities.formatDate(val, getSheetTz_(), 'yyyy-MM-dd');
  var s = String(val).trim();
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(s);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  return s;
}

function isYmd_(text) {
  return /^\d{4}-\d{2}-\d{2}$/.test(text);
}

function toBool_(val, fallback) {
  if (val === true || val === 'TRUE' || val === 'true' || val === 1 || val === '1') return true;
  if (val === false || val === 'FALSE' || val === 'false' || val === 0 || val === '0') return false;
  return Boolean(fallback);
}

/** Also what a hand may type in the Sheet: "7,5", or 7:30, which Google stores as a time of 1899. */
function toNumberOrEmpty_(val) {
  if (val === '' || val === null || val === undefined) return '';
  if (isDate_(val)) {
    if (val.getUTCFullYear() > 1900) return '';
    var time = Utilities.formatDate(val, getSheetTz_(), 'HH:mm').split(':');
    return Math.round((Number(time[0]) + Number(time[1]) / 60) * 100) / 100;
  }
  var text = String(val).trim();
  var n = text === '' ? NaN : Number(text.replace(',', '.'));
  return isNaN(n) ? '' : n;
}

function toNumberIn_(val, min, max) {
  var n = toNumberOrEmpty_(val);
  return n !== '' && n >= min && n <= max ? n : '';
}

/** A leading space before "=" and "+" keeps user text from becoming a formula. */
function toCell_(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string' && /^[=+]/.test(val)) return ' ' + val;
  return val;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn(ensureSheetsInitialized_());
  } finally {
    lock.releaseLock();
  }
}

/** True only for the owner: anonymous visitors have no email, other accounts a different one. */
function isOwner_() {
  var active = Session.getActiveUser().getEmail();
  return Boolean(active) && active === Session.getEffectiveUser().getEmail();
}

function requireOwner_() {
  if (!isOwner_()) throw new Error(NOT_ALLOWED);
}

// The menu functions are public because the menu needs them. SpreadsheetApp.getUi() comes first:
// it throws outside the Sheet, so they do and reveal nothing when called from anywhere else.

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📓 Habit Tracker')
    .addItem('Initialize / check sheet structure', 'menuInitializeSheets')
    .addItem('Private web app info', 'menuShowInfo')
    .addToUi();
}

function menuInitializeSheets() {
  var ui = SpreadsheetApp.getUi();
  ensureSheetsInitialized_(true);
  ui.alert('All good! The Config_Items, Daily_Core and Daily_Log sheets are ready.');
}

function menuShowInfo() {
  var ui = SpreadsheetApp.getUi();
  var url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) {
    url = '';
  }
  var msg = url
    ? 'Web app URL:\n' + url + '\n\nMake sure the deployment is set to:\n• Execute as: Me\n• Who has access: Only myself'
    : 'Web app not deployed yet.\nGo to Extensions -> Apps Script -> Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Only myself).';
  ui.alert(msg);
}

function doGet() {
  if (!isOwner_()) return ContentService.createTextOutput('This page is private.');
  withLock_(function () {});
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Habit Tracker')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .addMetaTag('apple-mobile-web-app-capable', 'yes');
}

function ensureSingleSheet_(ss, name, expectedHeaders) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();

  if (lastRow === 0 || lastCol === 0) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  } else {
    var currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h || '').trim();
    });
    var missing = [];
    for (var i = 0; i < expectedHeaders.length; i++) {
      if (currentHeaders.indexOf(expectedHeaders[i]) === -1) {
        missing.push(expectedHeaders[i]);
      }
    }
    if (missing.length > 0) {
      var maxCols = sheet.getMaxColumns();
      if (lastCol + missing.length > maxCols) {
        sheet.insertColumnsAfter(maxCols, lastCol + missing.length - maxCols);
      }
      sheet
        .getRange(1, lastCol + 1, 1, missing.length)
        .setValues([missing]);
    }
  }

  var headerCols = Math.max(sheet.getLastColumn(), expectedHeaders.length);
  var headerRange = sheet.getRange(1, 1, 1, headerCols);
  headerRange
    .setBackground('#181b24')
    .setFontColor('#f1f5f9')
    .setFontWeight('bold');
  sheet.setFrozenRows(1);

  // Plain text: stops Google from turning "7/12" into a date or "=..." into a formula.
  var headers = getHeaderMap_(sheet).headers;
  for (var t = 0; t < headers.length; t++) {
    if (TEXT_COLUMNS.indexOf(headers[t]) !== -1) {
      sheet.getRange(1, t + 1, sheet.getMaxRows(), 1).setNumberFormat('@');
    }
  }

  return sheet;
}

function getHeaderMap_(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return { headers: [], map: {} };
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  var map = {};
  for (var i = 0; i < headers.length; i++) {
    if (headers[i]) map[headers[i]] = i;
  }
  return { headers: headers, map: map };
}

function ensureSheetsInitialized_(force) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var props = PropertiesService.getDocumentProperties();
  var allPresent = [SHEET_CONFIG, SHEET_CORE, SHEET_LOG].every(function (name) {
    return Boolean(ss.getSheetByName(name));
  });
  // Formatting sheets is slow: only done the first time or when the schema changes.
  if (!force && allPresent && props.getProperty('schema_version') === SCHEMA_VERSION) return ss;

  var cfgSheet = ensureSingleSheet_(ss, SHEET_CONFIG, HEADERS_CONFIG);
  ensureSingleSheet_(ss, SHEET_CORE, HEADERS_CORE);
  ensureSingleSheet_(ss, SHEET_LOG, HEADERS_LOG);

  if (cfgSheet.getLastRow() <= 1 && DEFAULT_CONFIG_ITEMS.length > 0) {
    replaceRows_(cfgSheet, DEFAULT_CONFIG_ITEMS.map(configToRowObject_));
  }
  props.setProperty('schema_version', SCHEMA_VERSION);
  return ss;
}

/** A new sheet has 1000 rows: writing past them throws, so extend it first. */
function ensureRowCapacity_(sheet, lastNeededRow) {
  var max = sheet.getMaxRows();
  if (lastNeededRow > max) {
    sheet.insertRowsAfter(max, lastNeededRow - max + 500);
  }
}

function rowsFromObjects_(headers, objects) {
  return objects.map(function (obj) {
    return headers.map(function (col) { return toCell_(obj[col]); });
  });
}

/** Replaces the sheet content. Writes first, then clears the leftover rows. */
function replaceRows_(sheet, objects) {
  var headers = getHeaderMap_(sheet).headers;
  var previousLast = sheet.getLastRow();
  var rows = rowsFromObjects_(headers, objects);
  if (rows.length > 0) {
    ensureRowCapacity_(sheet, rows.length + 1);
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
  var surplus = previousLast - (rows.length + 1);
  if (surplus > 0) {
    sheet.getRange(rows.length + 2, 1, surplus, headers.length).clearContent();
  }
}

function configToRowObject_(item) {
  return Object.assign({}, item, {
    active: toBool_(item.active, true),
    order: Number(item.order) || 0,
    weekly_goal: toNumberOrEmpty_(item.weekly_goal),
    daily_goal: toNumberOrEmpty_(item.daily_goal)
  });
}

function readConfigItems_(cfgSheet) {
  var lastRow = cfgSheet.getLastRow();
  if (lastRow <= 1) return [];
  var hInfo = getHeaderMap_(cfgSheet);
  var values = cfgSheet.getRange(2, 1, lastRow - 1, hInfo.headers.length).getValues();
  var m = hInfo.map;
  var out = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var itemId = m.item_id !== undefined ? String(row[m.item_id] || '').trim() : '';
    if (!itemId) continue;
    var obRaw = m.weekly_goal !== undefined ? row[m.weekly_goal] : '';
    out.push({
      item_id: itemId,
      name: m.name !== undefined ? String(row[m.name] || '').trim() : '',
      block: m.block !== undefined ? String(row[m.block] || 'habits') : 'habits',
      group: m.group !== undefined ? String(row[m.group] || '') : '',
      input_type: m.input_type !== undefined ? String(row[m.input_type] || 'boolean') : 'boolean',
      active: m.active !== undefined ? toBool_(row[m.active], true) : true,
      order: m.order !== undefined ? (Number(row[m.order]) || 0) : i + 1,
      weekly_goal: toNumberOrEmpty_(obRaw),
      polarity: m.polarity !== undefined ? String(row[m.polarity] || 'positive') : 'positive',
      parent_id: m.parent_id !== undefined ? String(row[m.parent_id] || '') : '',
      created_at: m.created_at !== undefined ? String(row[m.created_at] || '') : '',
      archived_at: m.archived_at !== undefined ? String(row[m.archived_at] || '') : '',
      daily_goal: m.daily_goal !== undefined ? toNumberOrEmpty_(row[m.daily_goal]) : '',
      paused: m.paused !== undefined ? String(row[m.paused] || '') : '',
      detail_mode: m.detail_mode !== undefined ? String(row[m.detail_mode] || '') : '',
      detail_prompt: m.detail_prompt !== undefined ? String(row[m.detail_prompt] || '').trim() : ''
    });
  }
  return out;
}

function readDailyCore_(coreSheet) {
  var lastRow = coreSheet.getLastRow();
  if (lastRow <= 1) return [];
  var hInfo = getHeaderMap_(coreSheet);
  var values = coreSheet.getRange(2, 1, lastRow - 1, hInfo.headers.length).getValues();
  var m = hInfo.map;
  var out = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var date = m.date !== undefined ? toYmd_(row[m.date]) : '';
    if (!isYmd_(date)) continue;
    out.push({
      date: date,
      mood: m.mood !== undefined ? toNumberIn_(row[m.mood], 1, 5) : '',
      sleep_hours: m.sleep_hours !== undefined ? toNumberIn_(row[m.sleep_hours], 0, 24) : '',
      sleep_source: m.sleep_source !== undefined ? String(row[m.sleep_source] || 'manual') : 'manual',
      screen_hours: m.screen_hours !== undefined ? toNumberIn_(row[m.screen_hours], 0, 24) : '',
      note: m.note !== undefined ? String(row[m.note] || '').trim() : '',
      no_symptoms_confirmed: m.no_symptoms_confirmed !== undefined
        ? toBool_(row[m.no_symptoms_confirmed], false)
        : false,
      symptom_time: m.symptom_time !== undefined ? String(row[m.symptom_time] || '') : '',
      symptom_context: m.symptom_context !== undefined ? String(row[m.symptom_context] || '').trim() : '',
      updated_at: m.updated_at !== undefined ? String(row[m.updated_at] || '') : '',
      auto: m.auto !== undefined ? String(row[m.auto] || '') : ''
    });
  }
  return out;
}

function readDailyLog_(logSheet) {
  var lastRow = logSheet.getLastRow();
  if (lastRow <= 1) return [];
  var hInfo = getHeaderMap_(logSheet);
  var values = logSheet.getRange(2, 1, lastRow - 1, hInfo.headers.length).getValues();
  var m = hInfo.map;
  var out = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var date = m.date !== undefined ? toYmd_(row[m.date]) : '';
    var itemId = m.item_id !== undefined ? String(row[m.item_id] || '').trim() : '';
    if (!isYmd_(date) || !itemId) continue;
    var val = m.value !== undefined ? toNumberOrEmpty_(row[m.value]) : '';
    // 0 = answer removed, -1 = "not done".
    if (!val) continue;
    var entry = {
      date: date,
      item_id: itemId,
      value: val,
      updated_at: m.updated_at !== undefined ? String(row[m.updated_at] || '') : ''
    };
    var det = m.detail !== undefined ? String(row[m.detail] || '').trim() : '';
    if (val > 0 && det) entry.detail = det;
    out.push(entry);
  }
  return out;
}

// Called by the page with google.script.run: the owner only.

function apiGetBootstrap() {
  requireOwner_();
  // Not while another device is writing: it would read half of the old data and half of the new.
  return withLock_(getBootstrap_);
}

function apiSaveDays(days) {
  requireOwner_();
  return saveDays_(days);
}

function apiSaveConfigItems(list, known) {
  requireOwner_();
  return saveConfigItems_(list, known);
}

function apiImportBackup(backup) {
  requireOwner_();
  return importBackup_(backup);
}

function getBootstrap_() {
  var ss = ensureSheetsInitialized_();
  var cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  var coreSheet = ss.getSheetByName(SHEET_CORE);
  var logSheet = ss.getSheetByName(SHEET_LOG);

  return {
    mode: 'gas',
    serverToday: todayYmd_(),
    configItems: readConfigItems_(cfgSheet),
    dailyCore: readDailyCore_(coreSheet),
    dailyLog: readDailyLog_(logSheet)
  };
}

/**
 * Applies changes to rows identified by a key, reading and writing the sheet only once.
 * @param {function} keyOf   (row, map) → key of the existing row
 * @param {Object} patches   key → { create: full row object, update: fields to change }
 */
function upsertRows_(sheet, keyOf, patches) {
  var info = getHeaderMap_(sheet);
  var headers = info.headers;
  var lastRow = sheet.getLastRow();
  var values = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, headers.length).getValues() : [];
  var seen = {};
  var first = -1;
  var last = -1;

  for (var i = 0; i < values.length; i++) {
    var key = keyOf(values[i], info.map);
    if (!Object.prototype.hasOwnProperty.call(patches, key)) continue;
    seen[key] = true;
    var update = patches[key].update;
    Object.keys(update).forEach(function (col) {
      if (info.map[col] !== undefined) values[i][info.map[col]] = update[col];
    });
    if (first === -1) first = i;
    last = i;
  }

  if (first !== -1) {
    var block = values.slice(first, last + 1).map(function (row) {
      row[info.map.date] = toYmd_(row[info.map.date]);
      return row.map(toCell_);
    });
    sheet.getRange(first + 2, 1, block.length, headers.length).setValues(block);
  }

  var created = Object.keys(patches)
    .filter(function (key) { return !seen[key] && patches[key].create; })
    .map(function (key) { return patches[key].create; });
  if (created.length > 0) {
    var start = Math.max(lastRow, 1) + 1;
    ensureRowCapacity_(sheet, start + created.length - 1);
    sheet.getRange(start, 1, created.length, headers.length).setValues(rowsFromObjects_(headers, created));
  }
}

/** Adds fields to the change of a Daily_Core row; a new row starts from the defaults. */
function addCorePatch_(corePatches, ymd, fields, updatedAt) {
  var patch = corePatches[ymd] || { update: {} };
  Object.assign(patch.update, fields, { updated_at: updatedAt });
  patch.create = Object.assign({ date: ymd, sleep_source: 'manual', no_symptoms_confirmed: false }, patch.update);
  corePatches[ymd] = patch;
}

function addLogPatch_(logPatches, ymd, itemId, val, updatedAt) {
  var key = ymd + '|' + itemId;
  var prev = logPatches[key];
  var update = Object.assign(prev ? prev.update : {}, { value: val, updated_at: updatedAt });
  if (val <= 0) update.detail = '';
  logPatches[key] = {
    update: update,
    // Clearing a tick that was never saved must not create a row.
    create: val !== 0 ? Object.assign({ date: ymd, item_id: itemId, value: val, updated_at: updatedAt, detail: '' }, update) : null
  };
}

function addDetailPatch_(logPatches, ymd, itemId, text, updatedAt) {
  var key = ymd + '|' + itemId;
  var det = String(text || '').trim();
  var prev = logPatches[key];
  if (prev) {
    if (prev.update.value !== undefined && prev.update.value <= 0) return;
    prev.update.detail = det;
    prev.update.updated_at = updatedAt;
    if (prev.create) prev.create.detail = det;
    return;
  }
  logPatches[key] = {
    update: { detail: det, updated_at: updatedAt },
    create: null
  };
}

function hasAutoValues_(day) {
  return Boolean(day && day.autoValues && typeof day.autoValues === 'object' && Object.keys(day.autoValues).length > 0);
}

/**
 * Saves the changes of one or more days.
 * Automatic values are merged with each row as it is after the changes of the same call, so a value
 * typed anywhere wins over an automatic one (TrackerAuto.merge). A field set or cleared in the same
 * call is never filled by them.
 * Repeating the same call gives the same result, so the client can retry safely.
 * @param {Array<{date: string, corePatch: Object, logPatches: Object, autoValues: Object}>} days
 */
function saveDays_(days) {
  if (!Array.isArray(days)) throw new Error('Invalid data to save.');

  return withLock_(function (ss) {
    var updatedAt = nowIso_();
    var corePatches = {};
    var logPatches = {};
    // Current rows, read only when automatic values need them: date → row, date → { item_id: value }.
    var cores = {};
    var logs = {};
    // date → fields set or cleared by hand in this call
    var typed = {};
    if (days.some(hasAutoValues_)) {
      days.forEach(function (day) {
        var ymd = toYmd_(day && day.date);
        typed[ymd] = (typed[ymd] || []).concat(TrackerAuto.typedFields(day.corePatch, day.logPatches));
      });
      readDailyCore_(ss.getSheetByName(SHEET_CORE)).forEach(function (c) { cores[c.date] = c; });
      readDailyLog_(ss.getSheetByName(SHEET_LOG)).forEach(function (l) {
        if (!logs[l.date]) logs[l.date] = {};
        logs[l.date][l.item_id] = l.value;
      });
    }

    function patchCore(ymd, fields) {
      if (Object.keys(fields).length === 0) return;
      addCorePatch_(corePatches, ymd, fields, updatedAt);
      cores[ymd] = Object.assign({ date: ymd }, cores[ymd], fields);
    }

    function patchLog(ymd, itemId, value) {
      var val = Number(value) || 0;
      addLogPatch_(logPatches, ymd, itemId, val, updatedAt);
      if (!logs[ymd]) logs[ymd] = {};
      logs[ymd][itemId] = val;
    }

    days.forEach(function (day) {
      var ymd = toYmd_(day && day.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new Error('Invalid date in the data to save.');

      var update = {};
      Object.keys(day.corePatch || {}).forEach(function (col) {
        if (col !== 'date' && HEADERS_CORE.indexOf(col) !== -1) update[col] = day.corePatch[col];
      });
      patchCore(ymd, update);
      Object.keys(day.logPatches || {}).forEach(function (itemId) {
        patchLog(ymd, itemId, day.logPatches[itemId]);
      });
      Object.keys(day.detailPatches || {}).forEach(function (itemId) {
        addDetailPatch_(logPatches, ymd, itemId, day.detailPatches[itemId], updatedAt);
      });

      if (hasAutoValues_(day)) {
        var merged = TrackerAuto.merge(cores[ymd], logs[ymd] || {}, day.autoValues, typed[ymd]);
        patchCore(ymd, merged.corePatch);
        Object.keys(merged.logPatch).forEach(function (itemId) {
          patchLog(ymd, itemId, merged.logPatch[itemId]);
        });
      }
    });

    if (Object.keys(corePatches).length > 0) {
      upsertRows_(ss.getSheetByName(SHEET_CORE), function (row, m) {
        return toYmd_(row[m.date]);
      }, corePatches);
    }
    if (Object.keys(logPatches).length > 0) {
      upsertRows_(ss.getSheetByName(SHEET_LOG), function (row, m) {
        return toYmd_(row[m.date]) + '|' + String(row[m.item_id]).trim();
      }, logPatches);
    }
    return { ok: true, updated_at: updatedAt };
  });
}

/**
 * @param {Array<string>} [known]  the items the page had seen: one that is neither there nor in the list was added
 *                                 by another device in the meantime, not deleted here, so it stays
 */
function saveConfigItems_(list, known) {
  if (!Array.isArray(list)) throw new Error('Invalid item list.');
  return withLock_(function (ss) {
    var sheet = ss.getSheetByName(SHEET_CONFIG);
    var sent = list.map(function (v) { return v.item_id; });
    var added = Array.isArray(known) ? readConfigItems_(sheet).filter(function (v) {
      return sent.indexOf(v.item_id) === -1 && known.indexOf(v.item_id) === -1;
    }) : [];
    replaceRows_(sheet, list.concat(added).map(configToRowObject_));
    return { ok: true, count: list.length + added.length };
  });
}

/** The client has already checked the backup (TrackerAnalytics.normalizeBackup). */
function importBackup_(backup) {
  if (!backup || !Array.isArray(backup.configItems) || !Array.isArray(backup.dailyCore) || !Array.isArray(backup.dailyLog)) {
    throw new Error('Invalid backup: existing data was not touched.');
  }
  return withLock_(function (ss) {
    replaceRows_(ss.getSheetByName(SHEET_CONFIG), backup.configItems.map(configToRowObject_));
    replaceRows_(ss.getSheetByName(SHEET_CORE), backup.dailyCore);
    replaceRows_(ss.getSheetByName(SHEET_LOG), backup.dailyLog);
    return getBootstrap_();
  });
}
