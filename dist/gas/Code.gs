/**
 * Google Apps Script backend for Habit Tracker (habits, mood and sleep).
 * Stores data in a private Google Sheet (3 normalized tabs: Config_Items, Daily_Core, Daily_Log).
 */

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
  'archived_at'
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
  'updated_at'
];

var HEADERS_LOG = [
  'date',
  'item_id',
  'value',
  'updated_at'
];

// Bump when columns change: sheets are realigned on the next start.
var SCHEMA_VERSION = '3';

var TEXT_COLUMNS = [
  'date', 'item_id', 'name', 'group', 'parent_id', 'created_at', 'archived_at',
  'note', 'symptom_time', 'symptom_context', 'updated_at'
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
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
    "archived_at": ""
  }
];

function getScriptTz_() {
  return Session.getScriptTimeZone() || 'Etc/UTC';
}

function nowIso_() {
  return new Date().toISOString();
}

function todayYmd_() {
  return Utilities.formatDate(new Date(), getScriptTz_(), 'yyyy-MM-dd');
}

function toYmd_(val) {
  if (val === null || val === undefined || val === '') return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, getScriptTz_(), 'yyyy-MM-dd');
  }
  var s = String(val).trim();
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  return s;
}

function toBool_(val, fallback) {
  if (val === true || val === 'TRUE' || val === 'true' || val === 1 || val === '1') return true;
  if (val === false || val === 'FALSE' || val === 'false' || val === 0 || val === '0') return false;
  return Boolean(fallback);
}

function toNumberOrEmpty_(val) {
  if (val === '' || val === null || val === undefined) return '';
  var n = Number(val);
  return isNaN(n) ? '' : n;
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
    return fn(ensureSheetsInitialized());
  } finally {
    lock.releaseLock();
  }
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📓 Habit Tracker')
    .addItem('Initialize / check sheet structure', 'menuInitializeSheets')
    .addItem('Private web app info', 'menuShowInfo')
    .addToUi();
}

function menuInitializeSheets() {
  ensureSheetsInitialized(true);
  SpreadsheetApp.getUi().alert(
    'All good! The Config_Items, Daily_Core and Daily_Log sheets are ready.'
  );
}

function menuShowInfo() {
  var url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) {
    url = '';
  }
  var msg = url
    ? 'Active web app URL:\n' + url + '\n\nMake sure the deployment is set to:\n• Execute as: Me\n• Who has access: Only myself'
    : 'Web app not deployed yet.\nGo to Extensions -> Apps Script -> Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Only myself).';
  SpreadsheetApp.getUi().alert(msg);
}

function doGet() {
  ensureSheetsInitialized();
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

function ensureSheetsInitialized(force) {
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
    weekly_goal: toNumberOrEmpty_(item.weekly_goal)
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
      archived_at: m.archived_at !== undefined ? String(row[m.archived_at] || '') : ''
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
    if (!date) continue;
    out.push({
      date: date,
      mood: m.mood !== undefined ? toNumberOrEmpty_(row[m.mood]) : '',
      sleep_hours: m.sleep_hours !== undefined ? toNumberOrEmpty_(row[m.sleep_hours]) : '',
      sleep_source: m.sleep_source !== undefined ? String(row[m.sleep_source] || 'manual') : 'manual',
      screen_hours: m.screen_hours !== undefined ? toNumberOrEmpty_(row[m.screen_hours]) : '',
      note: m.note !== undefined ? String(row[m.note] || '').trim() : '',
      no_symptoms_confirmed: m.no_symptoms_confirmed !== undefined
        ? toBool_(row[m.no_symptoms_confirmed], false)
        : false,
      symptom_time: m.symptom_time !== undefined ? String(row[m.symptom_time] || '') : '',
      symptom_context: m.symptom_context !== undefined ? String(row[m.symptom_context] || '').trim() : '',
      updated_at: m.updated_at !== undefined ? String(row[m.updated_at] || '') : ''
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
    if (!date || !itemId) continue;
    var val = m.value !== undefined ? Number(row[m.value]) : 0;
    // 0 = answer removed, -1 = "not done".
    if (isNaN(val) || val === 0) continue;
    out.push({
      date: date,
      item_id: itemId,
      value: val,
      updated_at: m.updated_at !== undefined ? String(row[m.updated_at] || '') : ''
    });
  }
  return out;
}

function apiGetBootstrap() {
  var ss = ensureSheetsInitialized();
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

/**
 * Saves the changes of one or more days.
 * Repeating the same call gives the same result, so the client can retry safely.
 * @param {Array<{date: string, corePatch: Object, logPatches: Object}>} days
 */
function apiSaveDays(days) {
  if (!Array.isArray(days)) throw new Error('Invalid data to save.');

  return withLock_(function (ss) {
    var updatedAt = nowIso_();
    var corePatches = {};
    var logPatches = {};

    days.forEach(function (day) {
      var ymd = toYmd_(day && day.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new Error('Invalid date in the data to save.');

      var update = {};
      Object.keys(day.corePatch || {}).forEach(function (col) {
        if (col !== 'date' && HEADERS_CORE.indexOf(col) !== -1) update[col] = day.corePatch[col];
      });
      if (Object.keys(update).length > 0) {
        update.updated_at = updatedAt;
        corePatches[ymd] = {
          update: update,
          create: Object.assign(
            { date: ymd, sleep_source: 'manual', no_symptoms_confirmed: false },
            update
          )
        };
      }

      Object.keys(day.logPatches || {}).forEach(function (itemId) {
        var val = Number(day.logPatches[itemId]) || 0;
        logPatches[ymd + '|' + itemId] = {
          update: { value: val, updated_at: updatedAt },
          // Clearing a tick that was never saved must not create a row.
          create: val !== 0 ? { date: ymd, item_id: itemId, value: val, updated_at: updatedAt } : null
        };
      });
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

function apiSaveConfigItems(list) {
  if (!Array.isArray(list) || list.length === 0) throw new Error('Invalid item list.');
  return withLock_(function (ss) {
    replaceRows_(ss.getSheetByName(SHEET_CONFIG), list.map(configToRowObject_));
    return { ok: true, count: list.length };
  });
}

/** The client has already checked the backup (TrackerAnalytics.normalizeBackup). */
function apiImportBackup(backup) {
  if (!backup || !Array.isArray(backup.configItems) || backup.configItems.length === 0 ||
      !Array.isArray(backup.dailyCore) || !Array.isArray(backup.dailyLog)) {
    throw new Error('Invalid backup: existing data was not touched.');
  }
  return withLock_(function (ss) {
    replaceRows_(ss.getSheetByName(SHEET_CONFIG), backup.configItems.map(configToRowObject_));
    replaceRows_(ss.getSheetByName(SHEET_CORE), backup.dailyCore);
    replaceRows_(ss.getSheetByName(SHEET_LOG), backup.dailyLog);
    return apiGetBootstrap();
  });
}
