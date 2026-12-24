/**
 * Fake Google for tests: an in-memory sheet that reproduces the behaviors behind real bugs
 * (row limit, formulas, text turned into dates). Works in Node and in the browser.
 */
(function (root) {
  'use strict';

  function FakeSheet(name) {
    this.name = name;
    this.maxRows = 1000;
    this.cells = {};
    this.formats = {};
    this.writes = 0;
  }

  FakeSheet.prototype = {
    getMaxRows: function () { return this.maxRows; },
    insertRowsAfter: function (after, count) { this.maxRows += count; },
    setFrozenRows: function () {},
    lastIndex: function (part) {
      return Object.keys(this.cells).reduce(function (max, key) {
        return Math.max(max, Number(key.split(',')[part]));
      }, 0);
    },
    getLastRow: function () { return this.lastIndex(0); },
    getLastColumn: function () { return this.lastIndex(1); },
    getRange: function (row, col, rows, cols) {
      if (row < 1 || rows < 1 || row + rows - 1 > this.maxRows) {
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

  function createServices() {
    var sheets = {};
    var props = {};
    return {
      sheets: sheets,
      SpreadsheetApp: {
        getActiveSpreadsheet: function () {
          return {
            getSheetByName: function (n) { return sheets[n] || null; },
            insertSheet: function (n) { sheets[n] = new FakeSheet(n); return sheets[n]; }
          };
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
      Session: { getScriptTimeZone: function () { return 'Etc/UTC'; } },
      Utilities: {
        formatDate: function (d) {
          return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
        }
      }
    };
  }

  /** Mimics google.script.run: `call(name, argument)` runs the backend or throws. */
  function createScriptRun(call, delayMs) {
    function runner(ok, fail) {
      return new Proxy({}, {
        get: function (_, prop) {
          if (prop === 'withSuccessHandler') return function (fn) { return runner(fn, fail); };
          if (prop === 'withFailureHandler') return function (fn) { return runner(ok, fn); };
          return function (arg) {
            setTimeout(function () {
              var res;
              try {
                res = call(prop, arg === undefined ? undefined : JSON.parse(JSON.stringify(arg)));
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
