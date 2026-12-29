'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var zlib = require('node:zlib');
var analytics = require('../src/core/analytics.js');
var exporter = require('../src/core/export.js');
var seed = require('../src/data/seed.js');

function item(id, block, type, more) {
  return Object.assign({
    item_id: id, name: id, block: block, group: '', input_type: type, active: true, order: 1, weekly_goal: '',
    polarity: 'positive', parent_id: '', created_at: '', archived_at: ''
  }, more);
}

function sample(more) {
  var items = [
    item('hab_walk', 'habits', 'boolean', { name: 'Walk, long' }),
    item('hab_old', 'habits', 'boolean', { name: 'Old one', active: false, archived_at: '2026-01-03T10:00:00Z' }),
    item('sym_head', 'symptoms', 'scale_0_3', { name: 'Headache' }),
    item('met_steps', 'metrics', 'number', { name: 'Steps' })
  ];
  var core = [
    { date: '2026-01-01', mood: 4, sleep_hours: 7.5, sleep_source: 'manual', screen_hours: '', symptom_time: 'sym_head=morning', symptom_context: 'noise', note: '=1+1 "quoted"\nsecond line & <b>' },
    { date: '2026-01-02', mood: 2, sleep_hours: '', sleep_source: '', screen_hours: 1.5, symptom_time: '', symptom_context: '', note: '' },
    { date: '2026-02-01', mood: 3, sleep_hours: 6, sleep_source: 'manual', screen_hours: '', symptom_time: '', symptom_context: '', note: '' }
  ];
  var log = [
    { date: '2026-01-01', item_id: 'hab_walk', value: 1 },
    { date: '2026-01-01', item_id: 'sym_head', value: 2 },
    { date: '2026-01-02', item_id: 'met_steps', value: 6000 },
    { date: '2026-01-02', item_id: 'hab_old', value: 1 },
    { date: '2026-02-01', item_id: 'met_steps', value: 8000 }
  ];
  var maps = analytics.buildMaps(core, log);
  return Object.assign({
    dates: analytics.listDatesBetween('2026-01-01', '2026-02-01'), configItems: items, coreMap: maps.coreMap, logMap: maps.logMap,
    includeHidden: false, symptoms: true, notes: true
  }, more);
}

/** Reads the archive the way a program does: from the directory at its end. */
function unzip(bytes) {
  var b = Buffer.from(bytes);
  var end = b.length - 22;
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  var at = b.readUInt32LE(end + 16);
  var files = {};
  for (var i = 0; i < b.readUInt16LE(end + 10); i++) {
    assert.equal(b.readUInt32LE(at), 0x02014b50);
    var size = b.readUInt32LE(at + 24);
    var nameSize = b.readUInt16LE(at + 28);
    var name = b.toString('utf8', at + 46, at + 46 + nameSize);
    var start = b.readUInt32LE(at + 42);
    assert.equal(b.readUInt32LE(start), 0x04034b50);
    var from = start + 30 + nameSize;
    var content = b.subarray(from, from + size);
    if (zlib.crc32) assert.equal(zlib.crc32(content), b.readUInt32LE(at + 16), name);
    files[name] = content.toString('utf8');
    at += 46 + nameSize;
  }
  return files;
}

function columnsOf(what) {
  return exporter.dayTable(what).columns.map(function (c) { return c.key; });
}

test('The table has the days with something, and empty is not zero', function () {
  var table = exporter.dayTable(sample());
  assert.deepEqual(table.rows.map(function (r) { return r[0]; }), ['2026-01-01', '2026-01-02', '2026-02-01']);
  var col = function (key) {
    var i = table.columns.findIndex(function (c) { return c.key === key; });
    return table.rows.map(function (r) { return r[i]; });
  };
  assert.deepEqual(col('sleep_hours'), [7.5, '', 6]);
  assert.deepEqual(col('hab_walk'), [1, 0, 0]);
  assert.deepEqual(col('met_steps'), ['', 6000, 8000]);
  assert.deepEqual(col('symptom_time'), ['Headache: morning', '', '']);
});

test('What is left out does not leave even a column', function () {
  assert.ok(columnsOf(sample()).indexOf('hab_old') === -1);
  assert.ok(columnsOf(sample({ includeHidden: true })).indexOf('hab_old') !== -1);
  var bare = columnsOf(sample({ symptoms: false, notes: false }));
  ['sym_head', 'symptom_time', 'symptom_context', 'note'].forEach(function (key) { assert.ok(bare.indexOf(key) === -1, key); });
  // The context is something written: it goes with the notes.
  assert.ok(columnsOf(sample({ notes: false })).indexOf('symptom_context') === -1);
  var text = JSON.stringify(unzip(exporter.toXlsx(sample({ symptoms: false, notes: false }), 'x', '2026-02-01')));
  assert.ok(!/Headache|noise|quoted/.test(text));
  assert.ok(!/Headache|noise|quoted/.test(exporter.toCsv(sample({ symptoms: false, notes: false }))));
});

test('The CSV quotes what it must, and no text can run as a formula', function () {
  var csv = exporter.toCsv(sample());
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.match(csv, /^\uFEFFdate,mood,sleep_hours,/);
  assert.ok(csv.indexOf('"Walk, long"') !== -1);
  assert.ok(csv.indexOf('"\'=1+1 ""quoted""\nsecond line & <b>"') !== -1);
  assert.ok(csv.indexOf('2026-01-02,2,,,1.5,') !== -1);
});

test('The spreadsheet is a sound archive with dates and numbers, not texts', function () {
  var files = unzip(exporter.toXlsx(sample(), '1 Jan 2026 – 1 Feb 2026', '2026-02-01'));
  assert.deepEqual(Object.keys(files).filter(function (n) { return /sheet\d/.test(n); }).length, 4);
  Object.keys(files).forEach(function (name) {
    assert.match(files[name], /^<\?xml/);
    assert.ok(files['[Content_Types].xml'].indexOf('/' + name) !== -1 || /rels$|Types/.test(name), name);
  });
  var days = files['xl/worksheets/sheet1.xml'];
  assert.ok(days.indexOf('<c r="A2" s="2"><v>46023</v></c>') !== -1, '1 January 2026 is day 46023');
  assert.ok(days.indexOf('<v>7.5</v>') !== -1);
  assert.ok(days.indexOf('=1+1 &quot;quoted&quot;\nsecond line &amp; &lt;b&gt;') !== -1);
  assert.ok(files['xl/worksheets/sheet3.xml'].indexOf('<v>7000</v>') === -1, 'the months are apart');
});

test('The sheet of the items counts on the days that say something about each', function () {
  var sheets = exporter.sheetsOf(sample(), 'x', '2026-02-01');
  var row = function (name) { return sheets[1].rows.filter(function (r) { return r[0] === name; })[0]; };
  assert.deepEqual(row('Walk, long').slice(1, 4), ['Habit', 1, 3]);
  assert.equal(row('Walk, long')[4].v, 0.333);
  assert.equal(row('Steps')[5].v, 7000);
  assert.deepEqual(row('Headache').slice(1, 4), ['Symptom', 1, 3]);
  assert.equal(row('Headache')[5].v, 2, 'how strong it was when it was there');
});

test('A long list of columns and characters that XML refuses', function () {
  var many = [];
  for (var i = 0; i < 40; i++) many.push(item('hab_' + i, 'habits', 'boolean', { name: 'Habit ' + i + '\u0001😀' }));
  var files = unzip(exporter.toXlsx(sample({ configItems: many }), 'x', '2026-02-01'));
  assert.ok(files['xl/worksheets/sheet1.xml'].indexOf('r="AA1"') !== -1);
  assert.ok(files['xl/worksheets/sheet1.xml'].indexOf('Habit 3😀') !== -1);
});

test('base64 gives back the same bytes, also when they are many', function () {
  var bytes = new Uint8Array(100001).map(function (_, i) { return (i * 7) & 255; });
  assert.ok(Buffer.from(exporter.base64(bytes), 'base64').equals(Buffer.from(bytes)));
});

test('The sample data makes a spreadsheet too', function () {
  var demo = seed.generateDemoDataset('2026-12-23', 60);
  var maps = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
  var table = exporter.dayTable(sample({ dates: analytics.listDatesBetween('2026-10-25', '2026-12-23'), configItems: demo.configItems, coreMap: maps.coreMap, logMap: maps.logMap }));
  assert.ok(table.rows.length > 40);
});

test('A period chosen by hand, and the numbers of the versions', function () {
  var range = analytics.customDateRange('2026-02-01', '2026-01-30');
  assert.deepEqual(range.dates, ['2026-01-30', '2026-01-31', '2026-02-01']);
  assert.equal(range.label, '30 Jan 2026 – 1 Feb 2026');
  assert.ok(analytics.isNewerVersion('1.10.0', '1.9.2'));
  assert.ok(!analytics.isNewerVersion('1.9.2', '1.9.2'));
  assert.ok(!analytics.isNewerVersion('1.9', '1.9.2'));
  assert.ok(!analytics.isNewerVersion('<html>', '1.9.2'));
});

test('The reminder for the calendar is an event every day, at that hour anywhere, that rings', function () {
  var event = { date: '2026-12-28', time: '21:05', title: 'Com’è andata; oggi, ' + 'è'.repeat(60), text: 'https://example.com/', link: 'https://example.com/', stamp: '2026-12-28T19:00:01.234Z' };
  var text = exporter.toCalendar(event);
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  assert.equal(text.replace(/\r\n/g, '').indexOf('\n'), -1);
  text.split('\r\n').forEach(function (line) { assert.ok(Buffer.byteLength(line) <= 75, line); });
  var lines = text.replace(/\r\n /g, '').split('\r\n');
  ['DTSTART:20261228T210500', 'DTSTAMP:20261228T190001Z', 'RRULE:FREQ=DAILY', 'BEGIN:VALARM', 'URL:https://example.com/', 'SUMMARY:Com’è andata\\; oggi\\, ' + 'è'.repeat(60)].forEach(function (line) {
    assert.ok(lines.indexOf(line) !== -1, line);
  });
  assert.equal(exporter.toCalendar(Object.assign({}, event, { link: '' })).indexOf('URL:'), -1);
  var url = new URL(exporter.googleCalendarUrl(event));
  assert.deepEqual([url.host, url.searchParams.get('text'), url.searchParams.get('dates'), url.searchParams.get('recur')],
    ['calendar.google.com', event.title, '20261228T210500/20261228T210500', 'RRULE:FREQ=DAILY']);
});

test('Per-item text details export only when notes are included', function () {
  var items = [item('hab_happy', 'habits', 'boolean', { name: 'Happy', detail_mode: 'note', detail_prompt: 'What?' })];
  var core = [{ date: '2026-01-01', mood: 5, sleep_hours: 8 }];
  var log = [{ date: '2026-01-01', item_id: 'hab_happy', value: 1, detail: 'Great news' }];
  var maps = analytics.buildMaps(core, log);
  var base = {
    dates: ['2026-01-01'], configItems: items, coreMap: maps.coreMap, logMap: maps.logMap, detailMap: maps.detailMap,
    includeHidden: false, symptoms: true, notes: true
  };
  assert.ok(exporter.toCsv(base).indexOf('Great news') !== -1);
  assert.ok(exporter.toCsv(Object.assign({}, base, { notes: false })).indexOf('Great news') === -1);
});

test('PDF report HTML includes named details summary and per-item text details, respecting notes/symptoms flags and escaping HTML', function () {
  require('../src/core/i18n.js');
  require('../src/ui/charts.js');
  var reportExporter = require('../src/ui/exporter.js');
  var items = [
    item('hab_friends', 'habits', 'boolean', { name: 'Call friends', detail_mode: 'tags' }),
    item('hab_f1', 'habits', 'boolean', { name: 'Alex', parent_id: 'hab_friends', order: 2 }),
    item('hab_happy', 'habits', 'boolean', { name: 'Happy', detail_mode: 'note', detail_prompt: 'What?', order: 3 }),
    item('sym_head', 'symptoms', 'scale_0_3', { name: 'Headache', detail_mode: 'note', order: 1 }),
    item('sym_t1', 'symptoms', 'boolean', { name: 'Screen glare', parent_id: 'sym_head', order: 2 })
  ];
  var core = [
    { date: '2026-01-01', mood: 5, sleep_hours: 8, note: '' },
    { date: '2026-01-02', mood: 3, sleep_hours: 6.5, note: 'Long day' }
  ];
  var log = [
    { date: '2026-01-01', item_id: 'hab_friends', value: 1 },
    { date: '2026-01-01', item_id: 'hab_f1', value: 1 },
    { date: '2026-01-01', item_id: 'hab_happy', value: 1, detail: 'Won <b>prize</b>' },
    { date: '2026-01-02', item_id: 'sym_head', value: 2, detail: 'Bright sun' },
    { date: '2026-01-02', item_id: 'sym_t1', value: 1 }
  ];
  var maps = analytics.buildMaps(core, log);
  var what = {
    dates: ['2026-01-01', '2026-01-02'], period: '1 Jan 2026 – 2 Jan 2026', today: '2026-01-02',
    configItems: items, coreMap: maps.coreMap, logMap: maps.logMap, detailMap: maps.detailMap,
    includeHidden: false, symptoms: true, notes: true, compact: false, mode: 'line', highlight: null, focus: items[3], wholeYears: false
  };
  var fullHtml = reportExporter.reportHtml(what);
  assert.ok(fullHtml.indexOf('Call friends') !== -1 && fullHtml.indexOf('Alex') !== -1, 'named habit details appear in PDF');
  assert.ok(fullHtml.indexOf('Won &lt;b&gt;prize&lt;/b&gt;') !== -1, 'text detail escaped and shown in Notes');
  assert.ok(fullHtml.indexOf('<b>prize</b>') === -1, 'no raw HTML injection');
  assert.ok(fullHtml.indexOf('Bright sun') !== -1, 'symptom text detail included when notes & symptoms are on');

  var noNotes = reportExporter.reportHtml(Object.assign({}, what, { notes: false }));
  assert.ok(noNotes.indexOf('Alex') !== -1, 'structured named details remain when notes are excluded');
  assert.ok(noNotes.indexOf('Won &lt;b&gt;prize&lt;/b&gt;') === -1, 'item text detail excluded when notes=false');
  assert.ok(noNotes.indexOf('Bright sun') === -1, 'symptom text detail excluded when notes=false');
  assert.ok(noNotes.indexOf('Long day') === -1, 'daily note excluded when notes=false');

  var noSymptoms = reportExporter.reportHtml(Object.assign({}, what, { symptoms: false }));
  assert.ok(noSymptoms.indexOf('Screen glare') === -1, 'symptom named details excluded when symptoms=false');
  assert.ok(noSymptoms.indexOf('Bright sun') === -1, 'symptom text details excluded when symptoms=false');
});
