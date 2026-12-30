/**
 * The days as files for other programs: a spreadsheet (.xlsx) and a CSV. No page here, so it is tested on its own.
 *
 * What to export is always `what`: { dates, configItems, coreMap, logMap, includeHidden, symptoms, notes }.
 * Without `symptoms` or `notes` nothing that comes from them is in the file, not even an empty column.
 */
(function (root) {
  'use strict';

  var Analytics = root.TrackerAnalytics || (typeof require === 'function' ? require('./analytics.js') : null);
  var Seed = root.TrackerSeed || (typeof require === 'function' ? require('../data/seed.js') : null);

  function tr(text, params) {
    return (root.TrackerI18n || { tr: function (t) { return t; } }).tr(text, params);
  }

  /* ================= THE TABLE ================= */

  /** Habits, then symptoms, then numbers, each in the order of the user. */
  function itemsOf(what) {
    var blocks = ['habits', 'symptoms', 'metrics'];
    return Analytics.orderWithChildrenGrouped(
      Analytics.getFilteredItems(what.configItems, { includeHidden: what.includeHidden })
    ).filter(function (v) {
      return v.item_id !== 'met_screen' && (what.symptoms || v.block !== 'symptoms'); // screen time has its own field
    }).sort(function (a, b) { return blocks.indexOf(a.block) - blocks.indexOf(b.block); });
  }

  function numberOf(value) {
    return Analytics.hasValue(value) && !Number.isNaN(Number(value)) ? Number(value) : '';
  }

  /**
   * One row for each day with something in it.
   * @returns {{columns: Array<{key: string, label: string, kind: string, item: Object}>, rows: Array<Array>}} `kind` is
   *   date, number or text; an empty value is ''
   */
  function dayTable(what) {
    var items = itemsOf(what);
    var wasTracked = Analytics.buildTrackedTest(what.configItems, what.logMap);
    var byId = {};
    what.configItems.forEach(function (v) { byId[v.item_id] = v; });

    function moments(core, log) {
      return items.filter(function (v) { return v.block === 'symptoms' && log[v.item_id] > 0 && Analytics.symptomTime(core, v.item_id); })
        .map(function (v) { return { name: v.name, key: Analytics.symptomTime(core, v.item_id) }; });
    }

    var columns = [
      { key: 'date', label: tr('Date'), kind: 'date', read: function (d) { return d; } },
      { key: 'mood', label: tr('Mood (1–5)'), kind: 'number', read: function (d, core) { return numberOf(core.mood); } },
      { key: 'sleep_hours', label: tr('Sleep (hours)'), kind: 'number', read: function (d, core) { return numberOf(core.sleep_hours); } },
      { key: 'sleep_source', label: '', kind: 'text', read: function (d, core) { return core.sleep_source || ''; } }
    ];
    var screen = byId.met_screen;
    columns.push({
      key: 'screen_hours', label: (screen ? screen.name : tr('Screen time')) + ' (' + tr('hours') + ')', kind: 'number',
      read: function (d, core) { return numberOf(core.screen_hours); }
    });
    if (what.symptoms) {
      columns.push({
        key: 'symptom_time', label: tr('When the symptoms were'), kind: 'text',
        read: function (d, core, log) { return moments(core, log).map(function (m) { return m.name + ': ' + m.key; }).join('; '); },
        show: function (d, core, log) {
          return moments(core, log).map(function (m) {
            var known = Seed.TIMES_OF_DAY.filter(function (t) { return t.key === m.key; })[0];
            return m.name + ': ' + (known ? tr(known.label) : m.key);
          }).join('; ');
        }
      });
    }
    if (what.symptoms && what.notes) {
      columns.push({ key: 'symptom_context', label: tr('About the symptoms'), kind: 'text', read: function (d, core) { return core.symptom_context || ''; } });
    }
    if (what.notes) columns.push({ key: 'note', label: tr('Note'), kind: 'text', read: function (d, core) { return core.note || ''; } });

    var optionsOf = {};
    what.configItems.forEach(function (v) { if (v.parent_id) (optionsOf[v.parent_id] = optionsOf[v.parent_id] || []).push(v.item_id); });

    /** 1 = chosen, 0 = something else was noted about its habit or symptom, empty = that was not there, or nothing was noted. */
    function readOption(v, d, log) {
      if (!(log[v.parent_id] > 0)) return '';
      if (log[v.item_id] > 0) return Number(log[v.item_id]);
      // A text counts only in a file with the notes: without them not even that there was one.
      var isNoted = optionsOf[v.parent_id].some(function (id) { return log[id] > 0; }) ||
        Boolean(what.notes && what.detailMap && what.detailMap[d] && what.detailMap[d][v.parent_id]);
      return isNoted && wasTracked(v.item_id, d) ? 0 : '';
    }

    items.forEach(function (v) {
      var parent = v.parent_id && byId[v.parent_id];
      columns.push({
        key: v.item_id, label: parent ? v.name + ' (' + parent.name + ')' : v.name, kind: 'number', item: v, isOption: Boolean(parent),
        read: function (d, core, log) {
          if (parent) return readOption(v, d, log);
          if (log[v.item_id]) return Math.max(0, Number(log[v.item_id]));
          if (v.input_type === 'number' || Analytics.isAvoid(v)) return ''; // no reading is not a zero
          // Empty = day not logged or item not tracked yet; 0 = no.
          return Analytics.isCheckinDay(d, what.coreMap, what.logMap) && wasTracked(v.item_id, d) ? 0 : '';
        }
      });
    });

    var filled = {};
    Analytics.datesWithData(what.coreMap, what.logMap).forEach(function (d) { filled[d] = true; });
    var dates = what.dates.filter(function (d) { return filled[d]; });

    if (what.notes && what.detailMap) {
      items.forEach(function (v) {
        var hasAny = dates.some(function (d) {
          return Number((what.logMap[d] && what.logMap[d][v.item_id]) || 0) > 0 &&
            Boolean(what.detailMap[d] && what.detailMap[d][v.item_id]);
        });
        if (!hasAny) return;
        columns.push({
          key: 'detail_' + v.item_id,
          csvLabel: v.name + ' (' + tr('Details') + ')',
          label: v.name + ' (' + (v.detail_prompt || tr('Details')) + ')',
          kind: 'text',
          read: function (d, core, log) {
            return Number(log[v.item_id] || 0) > 0 && what.detailMap[d] && what.detailMap[d][v.item_id]
              ? String(what.detailMap[d][v.item_id])
              : '';
          }
        });
      });
    }

    function rowsWith(way) {
      return dates.map(function (d) {
        var core = what.coreMap[d] || {};
        var log = what.logMap[d] || {};
        return columns.map(function (c) { return (c[way] || c.read)(d, core, log); });
      });
    }
    return { columns: columns, rows: rowsWith('read'), shown: rowsWith('show') };
  }

  /* ================= CALENDAR ================= */

  /** "2026-12-28" and "21:00" → 20261228T210000: no time zone, so it rings at that hour wherever one is. */
  function calendarMoment(date, time) {
    return date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00';
  }

  /** An event that comes back every day and rings, for any calendar. `event`: { date, time, title, text, link, stamp }. */
  function toCalendar(event) {
    function escaped(text) { return String(text).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n'); }
    /** No line may be longer than 75 bytes: the rest goes on the next one, after a space. */
    function folded(line) {
      var out = '';
      var size = 0;
      Array.from(line).forEach(function (letter) {
        var bytes = unescape(encodeURIComponent(letter)).length;
        if (size + bytes > 74) {
          out += '\r\n ';
          size = 1;
        }
        out += letter;
        size += bytes;
      });
      return out;
    }
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Habit Tracker//Reminder//EN', 'BEGIN:VEVENT',
      'UID:daily-reminder@habit-tracker', // the same each time: adding it again changes it, where the calendar can
      'DTSTAMP:' + event.stamp.replace(/[-:]|\.\d+/g, ''),
      'DTSTART:' + calendarMoment(event.date, event.time), 'DURATION:PT5M', 'RRULE:FREQ=DAILY', 'TRANSP:TRANSPARENT',
      'SUMMARY:' + escaped(event.title), 'DESCRIPTION:' + escaped(event.text)
    ].concat(event.link ? ['URL:' + event.link] : [], [
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', 'DESCRIPTION:' + escaped(event.title), 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''
    ]).map(folded).join('\r\n');
  }

  /** The same event, ready to be saved in Google Calendar. */
  function googleCalendarUrl(event) {
    var from = calendarMoment(event.date, event.time);
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(event.title) +
      '&details=' + encodeURIComponent(event.text) + '&dates=' + from + '/' + from + '&recur=' + encodeURIComponent('RRULE:FREQ=DAILY');
  }

  /* ================= CSV ================= */

  /** For other programs: the names of the fields and the way numbers are written do not depend on the language. */
  function toCsv(what) {
    var table = dayTable(what);
    function cell(value) {
      var s = String(value);
      // A spreadsheet would run text starting with these characters as a formula.
      if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var lines = [table.columns.map(function (c) { return c.csvLabel || (c.item ? c.label : c.key); })].concat(table.rows);
    return '\uFEFF' + lines.map(function (row) { return row.map(cell).join(','); }).join('\r\n') + '\r\n';
  }

  /* ================= SPREADSHEET ================= */

  // The order of <cellXfs> in STYLES.
  var STYLE = { plain: 0, head: 1, date: 2, percent: 3, average: 4, wrap: 5, title: 6, month: 7, muted: 8 };
  var STYLES =
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="mmm\\ yyyy"/><numFmt numFmtId="165" formatCode="0.0#"/></numFmts>' +
    '<fonts count="4"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="15"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><sz val="11"/><color rgb="FF56657B"/><name val="Calibri"/><family val="2"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0C5F59"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="9">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf>' +
    '<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  function xml(text) {
    return String(text)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '') // not allowed in XML
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** 0 → A, 26 → AA */
  function columnName(index) {
    return (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));
  }

  /** The days since the end of 1899, as spreadsheets count them. */
  function serialOf(ymd) {
    return Math.round((Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) - Date.UTC(1899, 11, 30)) / 86400000);
  }

  /** `cell`: a text, a number, '' or { v, s } with a style. */
  function cellXml(cell, ref) {
    var value = cell && typeof cell === 'object' ? cell.v : cell;
    var style = cell && typeof cell === 'object' ? cell.s : STYLE.plain;
    if (value === '' || value === null || value === undefined) return '';
    var start = '<c r="' + ref + '"' + (style ? ' s="' + style + '"' : '');
    if (typeof value === 'number') return start + '><v>' + value + '</v></c>';
    // At most 32767 characters fit in a cell.
    return start + ' t="inlineStr"><is><t xml:space="preserve">' + xml(String(value).slice(0, 32000)) + '</t></is></c>';
  }

  /** `sheet`: { name, widths, rows, headRows, headCols, filter, fit, plainPage }; the first `headRows` and `headCols` stay in view. */
  function sheetXml(sheet) {
    var rows = sheet.headRows || 0;
    var cols = sheet.headCols || 0;
    var corner = columnName(cols) + (rows + 1);
    var pane = rows || cols
      ? '<pane' + (cols ? ' xSplit="' + cols + '"' : '') + (rows ? ' ySplit="' + rows + '"' : '') + ' topLeftCell="' + corner + '" activePane="' +
        (rows && cols ? 'bottomRight' : rows ? 'bottomLeft' : 'topRight') + '" state="frozen"/>'
      : '';
    // As high as the longest title needs, at least two lines.
    var tall = rows === 0 ? 0 : 6 + 15 * Math.max.apply(null, sheet.rows[0].map(function (cell, i) {
      return Math.max(2, Math.min(5, Math.ceil(String(cell.v).length * 1.15 / sheet.widths[i])));
    }));
    return '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (sheet.fit ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '') +
      '<sheetViews><sheetView workbookViewId="0"' + (sheet.plainPage ? ' showGridLines="0"' : '') + '>' + pane + '</sheetView></sheetViews>' +
      '<cols>' + sheet.widths.map(function (w, i) {
        return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
      }).join('') + '</cols>' +
      '<sheetData>' + sheet.rows.map(function (row, r) {
        return '<row r="' + (r + 1) + '"' + (r < rows ? ' ht="' + tall + '" customHeight="1"' : '') + '>' +
          row.map(function (cell, c) { return cellXml(cell, columnName(c) + (r + 1)); }).join('') + '</row>';
      }).join('') + '</sheetData>' +
      (sheet.filter && sheet.rows.length > 1 ? '<autoFilter ref="A1:' + columnName(sheet.widths.length - 1) + sheet.rows.length + '"/>' : '') +
      // With `fit` it is printed as wide as the paper. Not with long notes: everything would become tiny.
      '<pageSetup paperSize="9" orientation="' + (sheet.plainPage ? 'portrait' : 'landscape') + '"' + (sheet.fit ? ' fitToHeight="0"' : '') + '/>' +
      '</worksheet>';
  }

  function heads(texts) {
    return texts.map(function (t) { return { v: t, s: STYLE.head }; });
  }

  function average(values) {
    return values.length > 0 ? { v: Math.round(values.reduce(function (a, b) { return a + b; }, 0) / values.length * 100) / 100, s: STYLE.average } : '';
  }

  function widthFor(label, least) {
    return Math.max(least, Math.min(24, Math.ceil(label.length * 0.7) + 5));
  }

  function daysSheet(table) {
    // Where a night comes from matters to a program, not to a reader; empty fields would only be in the way.
    var shown = table.columns.map(function (c, i) { return i; }).filter(function (i) {
      var c = table.columns[i];
      return c.key !== 'sleep_source' && (c.item || c.key === 'date' || c.key === 'mood' || table.rows.some(function (row) { return row[i] !== ''; }));
    });
    // The long texts at the end, so the numbers stay next to each other.
    var isText = function (i) { return table.columns[i].kind === 'text'; };
    shown = shown.filter(function (i) { return !isText(i); }).concat(shown.filter(isText));
    return {
      name: tr('Days'), headRows: 1, headCols: 1, filter: true,
      widths: shown.map(function (i) {
        var c = table.columns[i];
        return c.kind === 'date' ? 13 : c.kind === 'text' ? 46 : widthFor(c.label, 11);
      }),
      rows: [heads(shown.map(function (i) { return table.columns[i].label; }))].concat(table.shown.map(function (row) {
        return shown.map(function (i) {
          var kind = table.columns[i].kind;
          return kind === 'date' ? { v: serialOf(row[i]), s: STYLE.date } : row[i];
        });
      }))
    };
  }

  /** Every number and item of the table: how many days, and the average. */
  function itemsSheet(table) {
    var kinds = { habits: tr('Habit'), symptoms: tr('Symptom'), metrics: tr('Number') };
    var rows = [heads([tr('Item'), tr('Type'), tr('Days'), tr('Days logged'), '%', tr('Average'), tr('Lowest'), tr('Highest')])];
    table.columns.forEach(function (c, i) {
      if (c.kind !== 'number') return;
      var values = table.rows.map(function (row) { return row[i]; }).filter(function (v) { return v !== ''; });
      if (values.length === 0) return;
      var isTick = c.item && c.item.input_type === 'boolean';
      var isCounted = c.item && c.item.input_type !== 'number';
      var some = isCounted ? values.filter(function (v) { return v > 0; }) : values;
      rows.push([
        c.label, c.isOption ? tr('Detail') : Analytics.isAvoid(c.item) ? tr('Habit to avoid') : c.item ? kinds[c.item.block] : tr('Number'), some.length, values.length,
        isCounted ? { v: Math.round(some.length / values.length * 1000) / 1000, s: STYLE.percent } : '',
        isTick ? '' : average(some),
        isTick || some.length === 0 ? '' : Math.min.apply(null, some),
        isTick || some.length === 0 ? '' : Math.max.apply(null, some)
      ]);
    });
    return { name: tr('Items'), headRows: 1, headCols: 1, filter: true, fit: true, widths: [40, 12, 10, 12, 9, 11, 11, 11], rows: rows };
  }

  /** Month by month: the average of the numbers, the days of the rest. */
  function monthsSheet(table) {
    var used = table.columns.map(function (c, i) { return i; }).filter(function (i) {
      return table.columns[i].kind === 'number' && table.rows.some(function (row) { return row[i] !== ''; });
    });
    var isCounted = function (i) { return table.columns[i].item && table.columns[i].item.input_type !== 'number'; };
    var months = [];
    var byMonth = {};
    table.rows.forEach(function (row) {
      var ym = row[0].slice(0, 7);
      if (!byMonth[ym]) {
        byMonth[ym] = [];
        months.push(ym);
      }
      byMonth[ym].push(row);
    });
    return {
      name: tr('Months'), headRows: 1, headCols: 1, fit: true,
      widths: [13, 10].concat(used.map(function (i) { return widthFor(table.columns[i].label, 11) + 2; })),
      rows: [heads([tr('Month'), tr('Days')].concat(used.map(function (i) {
        return table.columns[i].label + ' – ' + (isCounted(i) ? tr('days') : tr('average'));
      })))].concat(months.map(function (ym) {
        return [{ v: serialOf(ym + '-01'), s: STYLE.month }, byMonth[ym].length].concat(used.map(function (i) {
          var values = byMonth[ym].map(function (row) { return row[i]; }).filter(function (v) { return v !== ''; });
          return !isCounted(i) ? average(values) : values.length > 0 ? values.filter(function (v) { return v > 0; }).length : '';
        }));
      }))
    };
  }

  /** What the numbers mean, for whoever opens the file without knowing the app. */
  function guideSheet(what, table, period, today) {
    var line = function (a, b) { return [a, { v: b, s: STYLE.wrap }]; };
    var kinds = {};
    table.columns.forEach(function (c) { if (c.item) kinds[c.item.input_type] = true; });
    var moods = Seed.MOOD_LEVELS.slice().reverse().map(function (m) { return m.value + ' = ' + tr(m.label); }).join(', ');
    var levels = Seed.SCALE_0_3_LABELS.negative.map(function (l, i) { return i + ' = ' + tr(l); }).join(', ');
    return {
      name: tr('Guide'), widths: [26, 90], plainPage: true, fit: true,
      rows: [
        [{ v: 'Habit Tracker', s: STYLE.title }],
        line(tr('Period'), period),
        line(tr('Exported on'), Analytics.dayText(today)),
        [],
        line(tr('Mood'), moods),
        line(tr('Habits'), tr('1 = done, 0 = not done, empty = day not logged')),
        table.columns.some(function (c) { return !c.isOption && Analytics.isAvoid(c.item); })
          ? line(tr('Habit to avoid'), tr('Written in the same way: 1 = it happened, 0 = avoided. The days counted are those it happened.')) : null,
        table.columns.some(function (c) { return c.isOption; })
          ? line(tr('Details'), tr('1 = chosen, 0 = not chosen on a day when something else was noted, empty = nothing noted, or a day without what they belong to')) : null,
        kinds.scale_0_3 ? line(tr('Scale 0–3'), levels) : null,
        kinds.scale_0_10 ? line(tr('Scale 0–10'), tr('0 = none, 10 = the strongest')) : null,
        line(tr('Days logged'), tr('In “Items”, the days that say something about that item. The percentage is worked out on these.')),
        [],
        [{ v: tr('This file is for reading and calculations. To keep or move your days, use the backup in the settings of the app.'), s: STYLE.muted }]
      ].filter(Boolean)
    };
  }

  function sheetsOf(what, period, today) {
    var table = dayTable(what);
    return [daysSheet(table), itemsSheet(table), monthsSheet(table), guideSheet(what, table, period, today)];
  }

  function toXlsx(what, period, today) {
    var sheets = sheetsOf(what, period, today);
    var head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    var main = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    var types = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    var files = [
      ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="' + main + 'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="' + main + 'styles+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="' + main + 'worksheet+xml"/>'; }).join('') + '</Types>'],
      ['_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + types + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + types + '"><sheets>' +
        sheets.map(function (s, i) { return '<sheet name="' + xml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets>' +
        // Without these names a filter is reported as damage by some versions of Excel.
        '<definedNames>' + sheets.map(function (s, i) {
          return s.headRows ? '<definedName name="_xlnm.Print_Titles" localSheetId="' + i + '">\'' + xml(s.name) + '\'!$1:$' + s.headRows + '</definedName>' : '';
        }).join('') + sheets.map(function (s, i) {
          return s.filter && s.rows.length > 1
            ? '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + xml(s.name) + '\'!$A$1:$' + columnName(s.widths.length - 1) + '$' + s.rows.length + '</definedName>'
            : '';
        }).join('') + '</definedNames></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + types + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + types + '/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', STYLES]
    ].concat(sheets.map(function (s, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(s)]; }));
    return zip(files.map(function (f) { return { name: f[0], bytes: new TextEncoder().encode(head + f[1]) }; }), today);
  }

  /* ================= ZIP ================= */

  var crcTable = null;

  function crc32(bytes) {
    if (!crcTable) {
      crcTable = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  /** Files put together without compressing them: these are small. */
  function zip(files, today) {
    var date = ((Number(today.slice(0, 4)) - 1980) << 9) | (Number(today.slice(5, 7)) << 5) | Number(today.slice(8, 10));
    var names = files.map(function (f) { return new TextEncoder().encode(f.name); });
    var size = files.reduce(function (sum, f, i) { return sum + 30 + 46 + 2 * names[i].length + f.bytes.length; }, 22);
    var out = new Uint8Array(size);
    var view = new DataView(out.buffer);
    var at = 0;
    function put(pairs) { // [bytes, value]
      pairs.forEach(function (p) {
        if (p[0] === 2) view.setUint16(at, p[1], true);
        else view.setUint32(at, p[1], true);
        at += p[0];
      });
    }
    function copy(bytes) {
      out.set(bytes, at);
      at += bytes.length;
    }
    var starts = [];
    var sums = files.map(function (f) { return crc32(f.bytes); });
    function common(i) {
      return [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, date], [4, sums[i]], [4, files[i].bytes.length], [4, files[i].bytes.length], [2, names[i].length], [2, 0]];
    }
    files.forEach(function (f, i) {
      starts.push(at);
      put([[4, 0x04034B50]].concat(common(i)));
      copy(names[i]);
      copy(f.bytes);
    });
    var directory = at;
    files.forEach(function (f, i) {
      put([[4, 0x02014B50], [2, 20]].concat(common(i), [[2, 0], [2, 0], [2, 0], [4, 0], [4, starts[i]]]));
      copy(names[i]);
    });
    put([[4, 0x06054B50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, at - directory], [4, directory], [2, 0]]);
    return out;
  }

  /** For the app, which only takes text. */
  function base64(bytes) {
    var parts = [];
    for (var i = 0; i < bytes.length; i += 24576) parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 24576))));
    return parts.join('');
  }

  var TrackerExport = {
    dayTable: dayTable,
    toCalendar: toCalendar,
    googleCalendarUrl: googleCalendarUrl,
    toCsv: toCsv,
    sheetsOf: sheetsOf,
    toXlsx: toXlsx,
    base64: base64
  };

  root.TrackerExport = TrackerExport;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrackerExport;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
