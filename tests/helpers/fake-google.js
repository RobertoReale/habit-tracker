/**
 * Fake Google for tests: an in-memory sheet that reproduces the behaviors behind real bugs
 * (row limit, formulas, text turned into dates). Works in Node and in the browser.
 */
(function (root) {
  'use strict';

  function FakeSheet(name) {
    this.name = name;
    this.maxRows = 1000;
    this.maxColumns = 26;
    this.cells = {};
    this.formats = {};
    this.writes = 0;
  }

  FakeSheet.prototype = {
    getMaxRows: function () { return this.maxRows; },
    insertRowsAfter: function (after, count) { this.maxRows += count; },
    getMaxColumns: function () { return this.maxColumns; },
    insertColumnsAfter: function (after, count) { this.maxColumns += count; },
    setFrozenRows: function () {},
    lastIndex: function (part) {
      return Object.keys(this.cells).reduce(function (max, key) {
        return Math.max(max, Number(key.split(',')[part]));
      }, 0);
    },
    getLastRow: function () { return this.lastIndex(0); },
    getLastColumn: function () { return this.lastIndex(1); },
    getRange: function (row, col, rows, cols) {
      if (row < 1 || rows < 1 || row + rows - 1 > this.maxRows || col + cols - 1 > this.maxColumns) {
        throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
      }
      var sheet = this;
      function each(fn) {
        for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) fn(row + r + ',' + (col + c), r, c);
      }
      var range = {
        getValues: function () {
          var out = [];
          each(function (key, r, c) {
            if (!out[r]) out[r] = [];
            out[r][c] = sheet.cells[key] === undefined ? '' : sheet.cells[key];
          });
          return out;
        },
        setValues: function (values) {
          if (values.length !== rows || values[0].length !== cols) throw new Error('Wrong dimensions');
          sheet.writes++;
          each(function (key, r, c) {
            var v = values[r][c];
            if (typeof v === 'string' && v[0] === '=') v = '#FORMULA';
            else if (typeof v === 'string' && sheet.formats[key.split(',')[1]] !== '@' && /^\d{4}-\d{2}-\d{2}$|^\d{1,2}\/\d{1,2}$/.test(v)) v = new Date(2026, 0, 1);
            if (v === '') delete sheet.cells[key];
            else sheet.cells[key] = v;
          });
          return range;
        },
        clearContent: function () { each(function (key) { delete sheet.cells[key]; }); return range; },
        setNumberFormat: function (f) { sheet.formats[col] = f; return range; }
      };
      ['setBackground', 'setFontColor', 'setFontWeight'].forEach(function (m) {
        range[m] = function () { return range; };
      });
      return range;
    }
  };

  /** Text answers of ContentService. */
  function TextOutput(text) {
    this.content = text;
    this.mimeType = 'TEXT';
  }
  TextOutput.prototype = {
    getContent: function () { return this.content; },
    getMimeType: function () { return this.mimeType; },
    setMimeType: function (m) { this.mimeType = m; return this; }
  };

  /**
   * The caller is the owner by default. Set `activeUser` to '' for an anonymous visitor, or to another
   * address for another account. `inSheet` = run from the Sheet's menu: otherwise getUi() throws, as it
   * does in a web app. Every alert is kept in `alerts` and answered with `uiAnswer`.
   */
  function createServices() {
    var sheets = {};
    var props = {};
    var services;
    var ui = {
      ButtonSet: { OK: 'OK', YES_NO: 'YES_NO' },
      Button: { OK: 'OK', YES: 'YES', NO: 'NO' },
      alert: function () {
        services.alerts.push(Array.prototype.join.call(arguments, '\n'));
        return services.uiAnswer;
      },
      createMenu: function () {
        var menu = {
          addItem: function (label, fn) { services.menu.push(fn); return menu; },
          addSeparator: function () { return menu; },
          addToUi: function () {}
        };
        return menu;
      }
    };
    services = {
      sheets: sheets,
      sheetZone: 'Europe/Rome',
      properties: props,
      activeUser: 'owner@example.com',
      effectiveUser: 'owner@example.com',
      inSheet: false,
      uiAnswer: 'YES',
      alerts: [],
      menu: [],
      // Times the spreadsheet was opened: 0 means no sheet was read or written.
      opened: 0,
      SpreadsheetApp: {
        getActiveSpreadsheet: function () {
          services.opened++;
          return {
            getSpreadsheetTimeZone: function () { return services.sheetZone; },
            getSheetByName: function (n) { return sheets[n] || null; },
            insertSheet: function (n) { sheets[n] = new FakeSheet(n); return sheets[n]; }
          };
        },
        getUi: function () {
          if (!services.inSheet) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.');
          return ui;
        }
      },
      PropertiesService: {
        getDocumentProperties: function () {
          return {
            getProperty: function (k) { return props[k] || null; },
            setProperty: function (k, v) { props[k] = v; }
          };
        }
      },
      LockService: { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } },
      Session: {
        getScriptTimeZone: function () { return 'Etc/UTC'; },
        getActiveUser: function () { return { getEmail: function () { return services.activeUser; } }; },
        getEffectiveUser: function () { return { getEmail: function () { return services.effectiveUser; } }; }
      },
      ScriptApp: {
        getService: function () { return { getUrl: function () { return 'https://script.google.com/macros/s/example/exec'; } }; }
      },
      HtmlService: {
        createHtmlOutputFromFile: function (file) {
          var page = { file: file };
          ['setTitle', 'addMetaTag'].forEach(function (m) { page[m] = function () { return page; }; });
          return page;
        }
      },
      ContentService: {
        MimeType: { TEXT: 'TEXT', JSON: 'JSON' },
        createTextOutput: function (text) { return new TextOutput(text); }
      },
      Utilities: {
        formatDate: function (d, zone, pattern) {
          var parts = {};
          new Intl.DateTimeFormat('en-GB', {
            timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
          }).formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
          return pattern.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day)
            .replace('HH', parts.hour).replace('mm', parts.minute);
        }
      }
    };
    return services;
  }

  /** Mimics google.script.run: `call(name, argument)` runs the backend or throws. */
  function createScriptRun(call, delayMs) {
    function runner(ok, fail) {
      return new Proxy({}, {
        get: function (_, prop) {
          if (prop === 'withSuccessHandler') return function (fn) { return runner(fn, fail); };
          if (prop === 'withFailureHandler') return function (fn) { return runner(ok, fn); };
          return function (arg, more) {
            setTimeout(function () {
              var res;
              try {
                res = call(prop, arg === undefined ? undefined : JSON.parse(JSON.stringify(arg)), more);
                res = JSON.parse(JSON.stringify(res));
              } catch (e) {
                if (fail) fail(e);
                return;
              }
              if (ok) ok(res);
            }, delayMs || 0);
          };
        }
      });
    }
    return { script: { run: runner(null, null) } };
  }

  var api = { createServices: createServices, createScriptRun: createScriptRun };
  root.FakeGoogle = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
