'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var seed = require('../src/data/seed.js');
var analytics = require('../src/core/analytics.js');

test('The initial list has unique ids and valid groups', function () {
  var list = seed.INITIAL_CONFIG_ITEMS;

  var ids = {};
  var children = [];
  var habits = [];
  var symptoms = [];

  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    assert.ok(item.item_id, 'has item_id');
    assert.equal(ids[item.item_id], undefined, 'unique item_id: ' + item.item_id);
    ids[item.item_id] = true;
    assert.equal(item.active, true, 'all active by default');
    if (item.block === 'habits') {
      habits.push(item);
      assert.ok(seed.GROUPS.habits.some(function (g) { return g.key === item.group; }), 'valid habit group: ' + item.item_id);
    }
    if (item.block === 'symptoms') symptoms.push(item);
    if (item.parent_id) children.push(item);
  }

  assert.ok(habits.length > 0 && symptoms.length > 0);
  children.forEach(function (c) {
    assert.ok(ids[c.parent_id], 'existing parent: ' + c.parent_id);
  });
});

test('Archiving hides an item from active views but keeps its history', function () {
  var cfg = seed.cloneInitialConfigItems();
  var exercise = cfg.find(function (v) { return v.item_id === 'hab_exercise'; });
  exercise.active = false;
  exercise.archived_at = '2026-12-23T12:00:00.000Z';

  var activeHabits = analytics.getFilteredItems(cfg, { block: 'habits', includeHidden: false });
  var allHabits = analytics.getFilteredItems(cfg, { block: 'habits', includeHidden: true });

  assert.equal(activeHabits.some(function (v) { return v.item_id === 'hab_exercise'; }), false);
  assert.equal(allHabits.some(function (v) { return v.item_id === 'hab_exercise'; }), true);

  var core = [
    { date: '2026-12-20', mood: 4, sleep_hours: 7.5 },
    { date: '2026-12-21', mood: 3, sleep_hours: 6.5 }
  ];
  var log = [
    { date: '2026-12-20', item_id: 'hab_exercise', value: 1 }
  ];
  var maps = analytics.buildMaps(core, log);
  var dates = ['2026-12-20', '2026-12-21'];

  var resNoHidden = analytics.computeActivitiesGoalsAndStreaks(dates, '2026-12-21', cfg, maps.coreMap, maps.logMap, false);
  var resWithHidden = analytics.computeActivitiesGoalsAndStreaks(dates, '2026-12-21', cfg, maps.coreMap, maps.logMap, true);

  assert.equal(resNoHidden.activities.some(function (a) { return a.item_id === 'hab_exercise'; }), false);
  var exerciseStat = resWithHidden.activities.find(function (a) { return a.item_id === 'hab_exercise'; });
  assert.ok(exerciseStat);
  assert.equal(exerciseStat.count, 1);
});

test('Local dates and resolveDateRange have no UTC shift', function () {
  var next = analytics.addDays('2026-03-29', 1); // spring clock change
  assert.equal(next, '2026-03-30');
  var back = analytics.addDays('2026-10-25', 1); // autumn clock change
  assert.equal(back, '2026-10-26');

  var range = analytics.resolveDateRange('7d', '2026-12-23', '2026-12', []);
  assert.equal(range.startDate, '2026-12-17');
  assert.equal(range.endDate, '2026-12-23');
  assert.equal(range.dates.length, 7);
  assert.equal(range.prevStartDate, '2026-12-10');
  assert.equal(range.prevEndDate, '2026-12-16');
});

test('Mood stats: timeline, counts, weekdays, stability and often together', function () {
  var twoWeeks = analytics.listDatesBetween('2026-12-10', '2026-12-23');
  function rated(toMood) {
    return analytics.buildMaps(twoWeeks.map(function (d, i) { return { date: d, mood: toMood(i) }; }), []);
  }

  // Constant mood = stability 100
  var stabConst = analytics.computeMoodStability(twoWeeks, [], rated(function () { return 4; }).coreMap);
  assert.equal(stabConst.hasEnoughData, true);
  assert.equal(stabConst.score, 100);
  assert.equal(stabConst.bandLabel, 'Very stable');

  // Mood swinging 1 <-> 5 = low stability
  var mSwing = rated(function (i) { return i % 2 ? 5 : 1; });
  var stabSwing = analytics.computeMoodStability(twoWeeks, [], mSwing.coreMap);
  assert.equal(stabSwing.hasEnoughData, true);
  assert.ok(stabSwing.score < 20, 'low stability on maximum swing: ' + stabSwing.score);

  // Less than two weeks: no verdict, and in a short period the way to get one is to choose a longer one
  var stabFew = analytics.computeMoodStability(twoWeeks.slice(1), [], mSwing.coreMap);
  assert.equal(stabFew.hasEnoughData, false);
  assert.equal(stabFew.missingDays, 1);
  assert.match(stabFew.explanation, /longer period/);
  assert.doesNotMatch(analytics.computeMoodStability(analytics.listDatesBetween('2026-12-11', '2027-01-09'), [], mSwing.coreMap).explanation, /longer period/);

  // 30-day demo: full check
  var demo = seed.generateDemoDataset('2026-12-23', 30);
  var demoMaps = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
  var dRange = analytics.resolveDateRange('30d', '2026-12-23', '2026-12', []);

  var timeline = analytics.computeMoodTimeline(dRange.dates, demoMaps.coreMap, demoMaps.logMap, 'hab_exercise');
  assert.equal(timeline.hasEnoughData, true);
  assert.equal(timeline.ratedCount, 30);
  assert.ok(timeline.avgHighlighted > timeline.avgNonHighlighted, 'exercise goes with a higher mood in the demo data');

  var counts = analytics.computeMoodCounts(dRange.dates, demoMaps.coreMap);
  assert.equal(counts.total, 30);

  var weekdays = analytics.computeWeekdayMoods(dRange.dates, demoMaps.coreMap);
  assert.equal(weekdays.hasEnoughData, true);
  assert.ok(weekdays.bestDow);

  var streaks = analytics.computeActivitiesGoalsAndStreaks(dRange.dates, '2026-12-23', demo.configItems, demoMaps.coreMap, demoMaps.logMap, false);
  assert.ok(streaks.bestGoodMoodStreak >= 3);
  assert.equal(streaks.goals.length, 1);
  assert.equal(streaks.goals[0].item_id, 'hab_exercise');

  var often = analytics.computeOftenTogether(dRange.dates, 4, demo.configItems, demoMaps.coreMap, demoMaps.logMap, false);
  assert.equal(often.hasEnoughData, true);
  assert.ok(often.items.length > 0);
});

test('Impacts: same day, next day, fewer symptoms count as better, never NaN/Infinity', function () {
  var cfg = seed.cloneInitialConfigItems();
  ['sym_child_a', 'sym_child_b'].forEach(function (id) {
    cfg.push({ item_id: id, name: id, block: 'symptoms', input_type: 'boolean', active: true, order: 9, polarity: 'negative', parent_id: 'sym_fatigue' });
  });
  // Six controlled days:
  // Exercise on days 1 and 3 -> better mood that day and the next, and no headache
  var core = [
    { date: '2026-12-10', mood: 5, sleep_hours: 8.0 },
    { date: '2026-12-11', mood: 4, sleep_hours: 7.5 },
    { date: '2026-12-12', mood: 5, sleep_hours: 8.0 },
    { date: '2026-12-13', mood: 4, sleep_hours: 7.5 },
    { date: '2026-12-14', mood: 2, sleep_hours: 5.5 },
    { date: '2026-12-15', mood: 2, sleep_hours: 5.5 }
  ];
  var log = [
    { date: '2026-12-10', item_id: 'hab_exercise', value: 1 },
    { date: '2026-12-12', item_id: 'hab_exercise', value: 1 },
    // Headache only without exercise (14th and 15th), so meanWith = 0 and meanWithout > 0
    { date: '2026-12-14', item_id: 'sym_headache', value: 2 },
    { date: '2026-12-15', item_id: 'sym_headache', value: 2 },
    // Fatigue (2) with two sub-themes: they must not inflate the symptom index
    { date: '2026-12-14', item_id: 'sym_fatigue', value: 2 },
    { date: '2026-12-14', item_id: 'sym_child_a', value: 1 },
    { date: '2026-12-14', item_id: 'sym_child_b', value: 1 }
  ];
  var maps = analytics.buildMaps(core, log);
  var dates = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'];

  // Same day -> mood
  var impMoodSame = analytics.computeImpacts({
    dates: dates,
    factorCategory: 'habits',
    outcomeTarget: 'mood',
    lagDays: 0,
    configItems: cfg,
    coreMap: maps.coreMap,
    logMap: maps.logMap
  });
  var exerciseSame = impMoodSame.factors.find(function (f) { return f.id === 'hab_exercise'; });
  assert.ok(exerciseSame);
  assert.equal(exerciseSame.meanWith, 5);
  assert.equal(exerciseSame.meanWithout, 3);
  assert.equal(exerciseSame.isImprovement, true);

  // Next day -> mood (after 10 and 12 come 11 and 13, both 4; after 11, 13, 14 come 12 (5), 14 (2), 15 (2) => mean 3)
  var impMoodNext = analytics.computeImpacts({
    dates: dates,
    factorCategory: 'habits',
    outcomeTarget: 'mood',
    lagDays: 1,
    configItems: cfg,
    coreMap: maps.coreMap,
    logMap: maps.logMap
  });
  var exerciseNext = impMoodNext.factors.find(function (f) { return f.id === 'hab_exercise'; });
  assert.ok(exerciseNext);
  assert.equal(exerciseNext.meanWith, 4);
  assert.equal(exerciseNext.meanWithout, 3);
  assert.equal(exerciseNext.isImprovement, true);

  // Reversed polarity: less headache => isImprovement = true
  var impHeadache = analytics.computeImpacts({
    dates: dates,
    factorCategory: 'habits',
    outcomeTarget: 'sym_headache',
    lagDays: 0,
    configItems: cfg,
    coreMap: maps.coreMap,
    logMap: maps.logMap
  });
  var exerciseHeadache = impHeadache.factors.find(function (f) { return f.id === 'hab_exercise'; });
  assert.ok(exerciseHeadache);
  assert.equal(exerciseHeadache.meanWith, 0);
  assert.equal(exerciseHeadache.meanWithout, 1);
  assert.equal(exerciseHeadache.isImprovement, true);
  assert.ok(exerciseHeadache.effect > 0 && exerciseHeadache.effect <= 1);

  // Edge case meanWithout === 0: no NaN/Infinity
  var impEdge = analytics.computeImpacts({
    dates: ['2026-12-10', '2026-12-14'],
    factorCategory: 'sleep',
    outcomeTarget: 'sym_headache',
    lagDays: 0,
    configItems: cfg,
    coreMap: maps.coreMap,
    logMap: maps.logMap
  });
  impEdge.factors.forEach(function (f) {
    assert.ok(Number.isFinite(f.effect) && Number.isFinite(f.chance), 'finite even with meanWithout === 0');
  });

  // Sub-themes are not counted twice in symptom_index on 2026-12-14: headache (2) + fatigue (2) = 4 (not 6)
  var impIdx = analytics.computeImpacts({
    dates: dates,
    factorCategory: 'sleep',
    outcomeTarget: 'symptom_index',
    lagDays: 0,
    configItems: cfg,
    coreMap: maps.coreMap,
    logMap: maps.logMap
  });
  var lt6 = impIdx.factors.find(function (f) { return f.id === 'sleep_lt_6'; });
  assert.ok(lt6);
  assert.equal(lt6.meanWith, 3); // (4 on the 14th + 2 on the 15th) / 2 = 3
  assert.equal(lt6.isImprovement, false);
});

test('Weekly, symptom, sleep and focus reports', function () {
  var demo = seed.generateDemoDataset('2026-12-23', 30);
  var maps = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
  var range = analytics.resolveDateRange('30d', '2026-12-23', '2026-12', []);

  var weekly = analytics.computeWeeklyReport('2026-12-21', demo.configItems, maps.coreMap, maps.logMap, false);
  assert.equal(weekly.weekStart, '2026-12-21');
  assert.equal(weekly.weekEnd, '2026-12-27');
  assert.equal(weekly.hasEnoughData, true);
  assert.ok(weekly.avgMood !== null);

  var symRep = analytics.computeSymptomsReport(range.dates, demo.configItems, maps.coreMap, maps.logMap, false);
  assert.equal(symRep.compiledCount, 30);
  assert.ok(symRep.symptomFreeDays > 0);
  assert.ok(symRep.confirmedNoneDays > 0);
  assert.equal(symRep.breakdown.length, demo.configItems.filter(function (v) { return v.block === 'symptoms'; }).length);

  var sleepRep = analytics.computeSleepReport(range.dates, demo.configItems, maps.coreMap, maps.logMap);
  assert.equal(sleepRep.count, 30);
  assert.equal(sleepRep.buckets.length, 4);
  assert.ok(sleepRep.avgSleep >= 5 && sleepRep.avgSleep <= 9.5);

  var focusRep = analytics.computeFocusReport('sym_headache', range.dates, demo.configItems, maps.coreMap, maps.logMap, false);
  assert.equal(focusRep.hasEnoughData, true);
  assert.ok(focusRep.episodeCount > 0, 'the demo has episodes');
  assert.ok(focusRep.calmDaysCount > 0);
  assert.equal(focusRep.timeOfDay.length, 4);
  assert.ok(focusRep.recordedTimeCount > 0);
  assert.ok(focusRep.episodesLog.length === focusRep.episodeCount);
  assert.ok(focusRep.triggerFactors.length > 0, 'associated factors found');
  assert.ok(focusRep.protectiveFactors.length > 0, 'protective factors found');
});

test('Fitbit sleep CSV: comma and semicolon formats', function () {
  var csvEn = [
    'Sleep',
    'Start Time,End Time,Minutes Asleep,Minutes Awake',
    '2026-12-21 23:30:00,2026-12-22 07:15:00,450,25',
    '2026-12-22 23:45:00,2026-12-23 07:45:00,480,15'
  ].join('\n');

  var parsedEn = analytics.parseFitbitSleepCsv(csvEn);
  assert.equal(parsedEn.errors.length, 0);
  assert.equal(parsedEn.entries.length, 2);
  assert.deepEqual(parsedEn.entries[0], { date: '2026-12-22', sleep_hours: 7.5 });
  assert.deepEqual(parsedEn.entries[1], { date: '2026-12-23', sleep_hours: 8 });

  var csvEu = [
    'Date;Hours',
    '20/12/2026;6,75',
    '21/12/2026;7,5'
  ].join('\n');

  var parsedEu = analytics.parseFitbitSleepCsv(csvEu);
  assert.equal(parsedEu.errors.length, 0);
  assert.deepEqual(parsedEu.entries[0], { date: '2026-12-20', sleep_hours: 6.75 });
  assert.deepEqual(parsedEu.entries[1], { date: '2026-12-21', sleep_hours: 7.5 });
});

test('Fitbit sleep: Google Takeout JSON, naps summed, US dates', function () {
  var json = JSON.stringify([
    { dateOfSleep: '2026-12-22', minutesAsleep: 420 },
    { dateOfSleep: '2026-12-22', minutesAsleep: 30 },
    { endTime: '2026-12-23T07:10:00.000', minutesAsleep: 480 },
    { dateOfSleep: '2026-12-24' }
  ]);
  var parsed = analytics.parseSleepFile(json);
  assert.deepEqual(parsed.entries, [
    { date: '2026-12-22', sleep_hours: 7.5 },
    { date: '2026-12-23', sleep_hours: 8 }
  ]);
  assert.equal(parsed.skippedRows, 1);
  assert.ok(analytics.parseSleepFile('{broken').errors.length > 0);

  // 12/20 can only be month/day, so 12/11 is read as 11 December too
  var us = analytics.parseSleepFile('Date,Minutes Asleep\n12/11/2026,420\n12/20/2026,480');
  assert.deepEqual(us.entries.map(function (e) { return e.date; }), ['2026-12-11', '2026-12-20']);
});

test('Hand-typed hours: comma, colon and "h"', function () {
  [['7.5', 7.5], ['7,5', 7.5], ['7:30', 7.5], ['7h30', 7.5], ['7h 30m', 7.5], ['8h', 8], ['0', 0], ['', '']].forEach(function (c) {
    assert.equal(analytics.parseHours(c[0]), c[1], c[0]);
  });
  ['seven', '7:75', '-1', '7,5,1'].forEach(function (bad) {
    assert.ok(Number.isNaN(analytics.parseHours(bad)), bad);
  });
});

function timeDiary(summaries, extra) {
  return JSON.stringify(Object.assign({
    format: 'diario-attivita-backup',
    formatVersion: 1,
    tables: { summaries: summaries, sites: [{ host: 'example.com', sec: 60 }] }
  }, extra || {}));
}

var DIARY_DAYS = [
  { day: '2026-12-02', totalSec: 9000, byCategory: { social: 1800, video: 900 }, byDevice: { pc: 8800, phone: 200 }, youtube: { watchedSec: 900 } },
  { day: '2026-12-01', totalSec: 7200, byCategory: {}, byDevice: { pc: 7200 } },
  { day: '2026-12-03', totalSec: 3600 }
];

test('Online Time Diary: the three choices, sorted by date', function () {
  var all = analytics.parseTimeDiaryBackup(timeDiary(DIARY_DAYS), 'all');
  assert.equal(all.error, '');
  assert.deepEqual(all.entries, [
    { date: '2026-12-01', hours: 2 },
    { date: '2026-12-02', hours: 2.5 },
    { date: '2026-12-03', hours: 1 }
  ]);
  var social = analytics.parseTimeDiaryBackup(timeDiary(DIARY_DAYS), 'social');
  assert.deepEqual(social.entries, [
    { date: '2026-12-01', hours: 0 },
    { date: '2026-12-02', hours: 0.5 },
    { date: '2026-12-03', hours: 0 }
  ]);
  var youtube = analytics.parseTimeDiaryBackup(timeDiary(DIARY_DAYS), 'youtube');
  assert.deepEqual(youtube.entries, [
    { date: '2026-12-01', hours: 0 },
    { date: '2026-12-02', hours: 0.25 },
    { date: '2026-12-03', hours: 0 }
  ]);
});

test('Online Time Diary: bad files are refused with a message', function () {
  ['{broken', '', 'null', '[]', JSON.stringify({ format: 'something-else', formatVersion: 1, tables: { summaries: DIARY_DAYS } })]
    .forEach(function (text) {
      var res = analytics.parseTimeDiaryBackup(text, 'all');
      assert.deepEqual(res.entries, [], text);
      assert.ok(res.error, text);
    });
  var newer = analytics.parseTimeDiaryBackup(timeDiary(DIARY_DAYS, { formatVersion: 2 }), 'all');
  assert.deepEqual(newer.entries, []);
  assert.match(newer.error, /newer version/);
  var noTables = analytics.parseTimeDiaryBackup(JSON.stringify({ format: 'diario-attivita-backup', formatVersion: 1 }), 'all');
  assert.deepEqual(noTables.entries, []);
  assert.ok(noTables.error);
  assert.ok(analytics.parseTimeDiaryBackup(timeDiary(DIARY_DAYS), 'sites').error);
  assert.ok(analytics.parseTimeDiaryBackup(timeDiary([]), 'all').error);
});

test('Online Time Diary: invalid days and values are skipped', function () {
  var res = analytics.parseTimeDiaryBackup(timeDiary([
    { day: '2026-12-01', totalSec: 3600 },
    { day: '2026-02-30', totalSec: 3600 },
    { day: '1 Dec 2026', totalSec: 3600 },
    { totalSec: 3600 },
    null,
    { day: '2026-12-04', totalSec: -1 },
    { day: '2026-12-05', totalSec: 24 * 3600 + 1 },
    { day: '2026-12-06', totalSec: '3600' },
    { day: '2026-12-07', totalSec: null },
    { day: '2026-12-08', totalSec: 24 * 3600 },
    { day: '2026-12-09', totalSec: 0 }
  ]), 'all');
  assert.equal(res.error, '');
  assert.deepEqual(res.entries, [
    { date: '2026-12-01', hours: 1 },
    { date: '2026-12-08', hours: 24 },
    { date: '2026-12-09', hours: 0 }
  ]);
  var social = analytics.parseTimeDiaryBackup(timeDiary([
    { day: '2026-12-01', totalSec: 3600, byCategory: { social: -5 } },
    { day: '2026-12-02', totalSec: 3600, byCategory: { social: 'lots' } },
    { day: '2026-12-03', totalSec: 3600, byCategory: { social: 600 } }
  ]), 'social');
  assert.deepEqual(social.entries, [{ date: '2026-12-03', hours: 0.17 }]);
  var huge = analytics.parseTimeDiaryBackup(timeDiary([{ day: '2026-12-01', totalSec: 1 }]).replace('"totalSec":1', '"totalSec":1e999'), 'all');
  assert.deepEqual(huge.entries, []);
});

test('Online Time Diary: counts shown before importing', function () {
  var entries = [
    { date: '2026-12-01', hours: 1 },
    { date: '2026-12-02', hours: 2 },
    { date: '2026-12-03', hours: 3 },
    { date: '2026-12-04', hours: 4 },
    { date: '2026-12-05', hours: 5 },
    { date: '2026-12-06', hours: 1.5 }
  ];
  var coreMap = {
    // 01: no row → changes
    '2026-12-02': { date: '2026-12-02', screen_hours: 7 },                                         // typed → kept
    '2026-12-03': { date: '2026-12-03', screen_hours: 1, auto: '{"screen_pc":1}' },                // follows → changes
    '2026-12-04': { date: '2026-12-04', screen_hours: '', auto: '{"screen_pc":2}' },               // emptied → kept
    '2026-12-05': { date: '2026-12-05', screen_hours: 5 },                                         // same value typed → neither
    '2026-12-06': { date: '2026-12-06', screen_hours: 2, auto: '{"screen_phone":0.5,"screen_pc":1.5}' } // already up to date
  };
  assert.deepEqual(analytics.countScreenImport(entries, coreMap), {
    days: 6, first: '2026-12-01', last: '2026-12-06', changed: 2, kept: 2
  });
  assert.deepEqual(analytics.countScreenImport([], {}), { days: 0, first: '', last: '', changed: 0, kept: 0 });
});

test('Days with imported sleep only do not count as symptom-free or habit-free', function () {
  var cfg = seed.cloneInitialConfigItems();
  var dates = analytics.listDatesBetween('2026-12-01', '2026-12-10');
  var core = dates.map(function (d) { return { date: d, sleep_hours: 7 }; });
  core[0].mood = 3;
  core[1].mood = 3;
  var maps = analytics.buildMaps(core, [
    { date: '2026-12-01', item_id: 'sym_headache', value: 2 },
    { date: '2026-12-02', item_id: 'hab_exercise', value: 1 }
  ]);
  var rep = analytics.computeSymptomsReport(dates, cfg, maps.coreMap, maps.logMap, false);
  assert.equal(rep.compiledCount, 2);
  assert.equal(rep.symptomFreePct, 50);
  assert.equal(analytics.isDayCompiled('2026-12-05', maps.coreMap, maps.logMap), true);
  assert.equal(analytics.isCheckinDay('2026-12-05', maps.coreMap, maps.logMap), false);
});

test('Days logged after hiding an item count as days it was tracked', function () {
  var cfg = seed.cloneInitialConfigItems();
  var exercise = cfg.find(function (v) { return v.item_id === 'hab_exercise'; });
  exercise.active = false;
  exercise.archived_at = '2026-12-02T10:00:00.000Z';
  var dates = analytics.listDatesBetween('2026-12-01', '2026-12-04');
  var maps = analytics.buildMaps(dates.map(function (d) { return { date: d, mood: 3 }; }),
    dates.map(function (d) { return { date: d, item_id: 'hab_exercise', value: 1 }; }));
  var act = analytics.computeActivitiesGoalsAndStreaks(dates, '2026-12-04', cfg, maps.coreMap, maps.logMap, true).activities;
  assert.equal(act.find(function (a) { return a.item_id === 'hab_exercise'; }).pct, 100);
});

test('The total of the symptoms: ticks count one, and on the same day the symptoms do not explain themselves', function () {
  var cfg = seed.withSuggestions(seed.INITIAL_CONFIG_ITEMS);
  cfg.forEach(function (v) { v.active = true; });
  cfg.find(function (v) { return v.item_id === 'sym_headache'; }).input_type = 'boolean';
  var dates = analytics.listDatesBetween('2026-12-01', '2026-12-10');
  var log = [];
  dates.forEach(function (d, i) {
    if (i % 2) log.push({ date: d, item_id: 'hab_exercise', value: 1 }, { date: d, item_id: 'sym_headache', value: 3 });
  });
  var maps = analytics.buildMaps(dates.map(function (d) { return { date: d, mood: 3 }; }), log);
  var res = analytics.computeImpacts({ dates: dates, factorCategory: 'all', outcomeTarget: 'symptom_index', lagDays: 0, configItems: cfg, coreMap: maps.coreMap, logMap: maps.logMap });
  assert.equal(res.factors.find(function (f) { return f.id === 'hab_exercise'; }).meanWith, 1);
  assert.equal(res.factors.some(function (f) { return f.id === 'sym_headache'; }), false);
});

test('A new or archived item is only evaluated on the days it was tracked', function () {
  var cfg = seed.cloneInitialConfigItems();
  cfg.push({ item_id: 'hab_new', name: 'New', block: 'habits', input_type: 'boolean', active: true, order: 99, polarity: 'positive', parent_id: '', created_at: '2026-12-07T10:00:00.000Z', archived_at: '' });
  var exercise = cfg.find(function (v) { return v.item_id === 'hab_exercise'; });
  exercise.active = false;
  exercise.weekly_goal = '';
  exercise.archived_at = '2026-12-04T10:00:00.000Z';

  var dates = analytics.listDatesBetween('2026-12-01', '2026-12-10');
  var maps = analytics.buildMaps(
    dates.map(function (d) { return { date: d, mood: 3 }; }),
    [
      { date: '2026-12-08', item_id: 'hab_new', value: 1 },
      { date: '2026-12-09', item_id: 'hab_new', value: 1 },
      { date: '2026-12-01', item_id: 'hab_exercise', value: 1 }
    ]
  );
  var act = analytics.computeActivitiesGoalsAndStreaks(dates, '2026-12-10', cfg, maps.coreMap, maps.logMap, true).activities;
  assert.equal(act.find(function (a) { return a.item_id === 'hab_new'; }).pct, 50, '2 days out of 4');
  assert.equal(act.find(function (a) { return a.item_id === 'hab_exercise'; }).pct, 25, '1 day out of 4');

  var imp = analytics.computeImpacts({ dates: dates, factorCategory: 'habits', outcomeTarget: 'mood', configItems: cfg, coreMap: maps.coreMap, logMap: maps.logMap });
  var f = imp.factors.find(function (x) { return x.id === 'hab_new'; });
  assert.deepEqual([f.nWith, f.nWithout], [2, 2]);
});

test('Stability ignores gaps: two distant days are not a swing', function () {
  function days(from, to, mood) {
    return analytics.listDatesBetween(from, to).map(function (d) { return { date: d, mood: mood }; });
  }
  var maps = analytics.buildMaps(days('2026-12-01', '2026-12-07', 1).concat(days('2026-12-15', '2026-12-21', 5)), []);
  var res = analytics.computeMoodStability(analytics.listDatesBetween('2026-12-01', '2026-12-21'), [], maps.coreMap);
  assert.equal(res.hasEnoughData, true);
  assert.equal(res.madStep, 0);
});

test('Best and lowest day: only with 3 moods for each weekday, and never one of two that are the same', function () {
  function best(moods) { // week after week from a Monday
    var core = moods.map(function (m, i) { return { date: analytics.addDays('2026-11-02', i), mood: m }; });
    var dates = core.map(function (c) { return c.date; });
    var res = analytics.computeWeekdayMoods(dates, analytics.buildMaps(core, []).coreMap);
    return [res.bestDow && res.bestDow.label, res.worstDow && res.worstDow.label, res.isTooEarly];
  }
  var week = [3, 3, 3, 2, 2, 2, 5];
  assert.deepEqual(best(week), [null, null, true], 'one Sunday is not a habit of Sundays');
  assert.deepEqual(best(week.concat(week)), [null, null, true]);
  assert.deepEqual(best(week.concat(week, week)), ['Sun', null, false], 'Thursday, Friday and Saturday are the same');
  assert.deepEqual(best([3, 3, 3, 2, 1, 2, 5, 3, 3, 3, 2, 1, 2, 5, 3, 3, 3, 2, 1, 2, 5]), ['Sun', 'Fri', false]);
  assert.deepEqual(best(Array(21).fill(4)), [null, null, false], 'all the same');
});

test('Often together and the days of a symptom wait for at least 3 times', function () {
  var cfg = seed.cloneInitialConfigItems();
  var symptom = cfg.find(function (v) { return v.block === 'symptoms' && !v.parent_id; });
  symptom.active = true;
  var dates = analytics.listDatesBetween('2026-11-02', '2026-11-22');
  function report(count) {
    var some = dates.slice(0, count);
    var maps = analytics.buildMaps(
      some.map(function (d) { return { date: d, mood: 4, symptom_time: analytics.getWeekdayIndexMondayFirst(d) === 1 ? 'evening' : '' }; }),
      some.filter(function (d) { return analytics.getWeekdayIndexMondayFirst(d) === 1; }).map(function (d) { return { date: d, item_id: symptom.item_id, value: 1 }; })
    );
    return {
      often: analytics.computeOftenTogether(dates, 4, cfg, maps.coreMap, maps.logMap, false).hasEnoughData,
      focus: analytics.computeFocusReport(symptom.item_id, dates, cfg, maps.coreMap, maps.logMap, false)
    };
  }
  assert.equal(report(2).often, false);
  assert.equal(report(3).often, true);
  assert.equal(report(7).focus.peakWeekday, null);
  assert.equal(report(7).focus.peakTimeOfDay, null);
  assert.equal(report(21).focus.peakWeekday.label, 'Tue');
  assert.equal(report(21).focus.peakTimeOfDay.key, 'evening');
});

test('A day filled in and emptied again is not a day, one with automatic values only is', function () {
  var maps = analytics.buildMaps([
    { date: '2020-01-03', mood: '', sleep_hours: '', screen_hours: '', note: '' }, { date: '2026-12-01', sleep_hours: 7 }, { date: '2026-12-03', mood: 3 }
  ], [{ date: '2026-12-02', item_id: 'met_steps', value: 5 }]);
  maps.logMap['2021-05-05'] = {};
  assert.deepEqual(analytics.datesWithData(maps.coreMap, maps.logMap), ['2026-12-01', '2026-12-02', '2026-12-03']);
});

test('Backup: rejects unrelated files and cleans invalid values', function () {
  [null, [], {}, { configItems: [], dailyCore: [], dailyLog: [] }].forEach(function (bad) {
    assert.equal(analytics.normalizeBackup(bad).ok, false);
  });
  var demo = seed.generateDemoDataset('2026-12-23', 30);
  var good = analytics.normalizeBackup(JSON.parse(JSON.stringify(demo)));
  assert.equal(good.ok, true);
  assert.equal(good.days, 30);
  assert.equal(good.data.dailyLog.length, demo.dailyLog.length);

  var dirty = analytics.normalizeBackup({
    configItems: [{ item_id: 'a', name: 'A', block: '<script>', input_type: 'x' }, { item_id: 'a' }],
    dailyCore: [{ date: '2026-02-31', mood: 3 }, { date: '2026-02-03', mood: 99 }],
    dailyLog: [{ date: '2026-02-03', item_id: 'unknown', value: 1 }]
  });
  assert.equal(dirty.data.configItems.length, 1);
  assert.equal(dirty.data.configItems[0].block, 'habits');
  assert.equal(dirty.data.dailyCore.length, 1);
  assert.equal(dirty.data.dailyCore[0].mood, '');
  assert.equal(dirty.data.dailyLog.length, 0);
});

test('SVG charts contain no NaN or undefined', function () {
  require('../src/ui/charts.js');
  var charts = globalThis.TrackerCharts;
  assert.ok(charts);

  var demo = seed.generateDemoDataset('2026-12-23', 30);
  var maps = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
  var bounds = analytics.getMonthBounds('2026-12');
  var range = analytics.resolveDateRange('30d', '2026-12-23', '2026-12', []);

  var sleepSvg = charts.renderGridSleepChartSvg(bounds.dates, 31, maps.coreMap);
  var moodSvg = charts.renderGridMoodChartSvg(bounds.dates, 31, maps.coreMap, function (d) { return d < '2026-12-10'; });
  var tl = analytics.computeMoodTimeline(range.dates, maps.coreMap, maps.logMap, 'hab_exercise');
  var moodLineSvg = charts.renderMoodTimelineSvg(tl.points, 'line', 'Exercise');
  var counts = analytics.computeMoodCounts(range.dates, maps.coreMap);
  var arcSvg = charts.renderMoodArcSvg(counts.levels, counts.total);
  var wd = analytics.computeWeekdayMoods(range.dates, maps.coreMap);
  var wdSvg = charts.renderWeekdayBarsSvg(wd.weekdays, wd.bestDow);
  var focusSvg = charts.renderFocusTimelineSvg('sym_headache', range.dates, maps.coreMap, maps.logMap);

  var symRep = analytics.computeSymptomsReport(range.dates, demo.configItems, maps.coreMap, maps.logMap, false);
  var trendSvg = charts.renderSymptomTrendSvg(symRep.breakdown[1].series, 'Headache');

  var long = analytics.resolveDateRange('6m', '2026-12-23', '2026-12', []);
  var numbers = analytics.computeNumbersReport(long.dates, [], demo.configItems, maps.coreMap, maps.logMap, false).rows;
  assert.ok(numbers.length > 2);
  var numberSvgs = numbers.map(function (r) { return charts.renderNumberTrendSvg(r.series, r.unit); })
    .concat(charts.renderNumberTrendSvg(numbers[0].series.slice(-10), 'h', true));

  [sleepSvg, moodSvg, moodLineSvg, arcSvg, wdSvg, focusSvg, trendSvg].concat(numberSvgs).forEach(function (svg) {
    assert.ok(svg.indexOf('<svg') === 0);
    assert.equal(svg.indexOf('NaN'), -1, 'no NaN in SVG charts');
    assert.equal(svg.indexOf('undefined'), -1, 'no undefined in SVG charts');
  });
});

test('The demo makes sense on every day of the week', () => {
  for (let i = 0; i < 7; i++) {
    const today = '2026-12-' + (21 + i);
    const demo = seed.generateDemoDataset(today, 60);
    const maps = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
    const dates = Object.keys(maps.coreMap).sort().slice(-30);
    const mood = analytics.computeImpacts({ dates, factorCategory: 'all', outcomeTarget: 'mood', lagDays: 0, configItems: demo.configItems, coreMap: maps.coreMap, logMap: maps.logMap, includeHidden: false }).factors;
    const symptoms = analytics.computeSymptomsReport(dates, demo.configItems, maps.coreMap, maps.logMap, false).topFactors;
    const strange = mood.concat(symptoms).filter((f) => /^hab_(exercise|food|walk|read|friends)$/.test(f.id) && !f.isImprovement && Math.abs(f.effect) > 0.04);
    assert.deepEqual(strange.map((f) => f.id), [], today);
    // The links it shows are those it was made with: water and cleaning change nothing in DEMO_HABITS.
    const clear = mood.filter((f) => f.isClear);
    assert.deepEqual(clear.filter((f) => /^hab_/.test(f.id) && !/_(exercise|walk|friends|junk)$/.test(f.id)).map((f) => f.id), [], today);
    assert.ok(clear.some((f) => f.id === 'hab_exercise') && clear.some((f) => f.isImprovement === false), today);
    // A note is about something done that day.
    demo.dailyCore.filter((c) => /workout|gym/.test(c.note)).forEach((c) => assert.equal(maps.logMap[c.date].hab_exercise, 1));
    demo.dailyCore.filter((c) => /friend/.test(c.note)).forEach((c) => assert.equal(maps.logMap[c.date].hab_friends, 1));
  }
});

test('The demo and its suggestions never show a list of your own', () => {
  const file = require.resolve('../src/data/seed.js');
  const own = [Object.assign({}, seed.INITIAL_CONFIG_ITEMS[0], { item_id: 'own_1', name: 'Mine only' })];
  delete require.cache[file];
  global.TRACKER_CUSTOM_CONFIG = own;
  try {
    const mine = require(file);
    assert.deepEqual(mine.cloneInitialConfigItems(), own);
    const names = (list) => list.map((v) => v.name);
    const shown = mine.generateDemoDataset('2026-12-23', 60).configItems;
    assert.equal(names(shown).indexOf('Mine only'), -1);
    assert.deepEqual(names(shown), names(seed.generateDemoDataset('2026-12-23', 60).configItems));
    assert.equal(names(mine.withSuggestions(shown, true)).indexOf('Mine only'), -1);
    assert.notEqual(names(mine.withSuggestions([])).indexOf('Mine only'), -1);
  } finally {
    delete global.TRACKER_CUSTOM_CONFIG;
    delete require.cache[file];
  }
});

test('A difference that may be chance is not shown as a link', () => {
  const items = [{ item_id: 'h', name: 'H', block: 'habits', input_type: 'boolean', active: true, polarity: 'positive' }];
  const run = (days) => {
    const core = days.map((d, i) => ({ date: '2026-03-' + String(i + 1).padStart(2, '0'), mood: d[1] }));
    const log = days.map((d, i) => ({ date: core[i].date, item_id: 'h', value: d[0] ? 1 : -1 }));
    const m = analytics.buildMaps(core, log);
    return analytics.computeImpacts({ dates: core.map((x) => x.date), factorCategory: 'all', outcomeTarget: 'mood', lagDays: 0, configItems: items, coreMap: m.coreMap, logMap: m.logMap, includeHidden: false })
      .factors.filter((f) => f.id === 'h')[0];
  };
  // 3.75 against 3.5 with moods all over the place, then 4.5 against 2.5.
  const noise = run([[1, 5], [1, 2], [1, 4], [1, 4], [0, 5], [0, 2], [0, 4], [0, 3]]);

  assert.equal(noise.isClear, false);
  const link = run([[1, 5], [1, 4], [1, 5], [1, 4], [1, 5], [0, 2], [0, 3], [0, 3], [0, 2], [0, 2]]);
  assert.equal(link.isClear, true);
  assert.equal(link.lowSample, false);
  // More than two standard errors, but on six days in all.
  const few = run([[1, 2], [1, 3], [1, 4], [0, 5], [0, 5], [0, 4]]);
  assert.equal(few.isClear, false);
  assert.equal(few.lowSample, true);
});

/** Somebody whose mood has nothing to do with anything: `lasts` is how much each day looks like the one before. */
function randomPerson(random, days, lasts, lift) {
  const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  const now = {};
  const next = (k) => (now[k] = now[k] === undefined ? gauss() : lasts * now[k] + Math.sqrt(1 - lasts * lasts) * gauss());
  const configItems = [];
  for (let i = 0; i < 12; i++) configItems.push({ item_id: 'h' + i, name: 'h' + i, block: 'habits', input_type: 'boolean', active: true, order: i, polarity: 'positive' });
  const often = configItems.map(() => 1.8 * random() - 0.9);
  const dates = analytics.listDatesBetween('2026-01-01', analytics.addDays('2026-01-01', days - 1));
  const coreMap = {};
  const logMap = {};
  dates.forEach((d) => {
    logMap[d] = {};
    configItems.forEach((v, i) => { logMap[d][v.item_id] = next(v.item_id) + often[i] > 0 ? 1 : -1; });
    const mood = 3.4 + 0.9 * next('mood') + (logMap[d].h0 > 0 ? lift : 0);
    coreMap[d] = { date: d, mood: Math.max(1, Math.min(5, Math.round(mood))), sleep_hours: Math.round((7 + next('sleep')) * 4) / 4 };
  });
  return { dates, configItems, coreMap, logMap };
}

test('Links: chance alone rarely shows one, and a true one is found', () => {
  let seed = 7;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const clearOf = (days, lasts, lift) => analytics.computeImpacts(Object.assign({ outcomeTarget: 'mood' }, randomPerson(random, days, lasts, lift))).factors.filter((f) => f.isClear);
  const people = 150;
  const share = (test) => Array.from({ length: people }).filter(test).length / people;
  // With a threshold for one comparison at a time these were from 25% to 66%.
  assert.ok(share(() => clearOf(30, 0, 0).length > 0) < 0.12);
  assert.ok(share(() => clearOf(90, 0.3, 0).length > 0) < 0.12);
  assert.ok(share(() => clearOf(90, 0.6, 0).length > 0) < 0.2);
  assert.ok(share(() => clearOf(90, 0.3, 1).some((f) => f.id === 'h0' && f.isImprovement)) > 0.75);
});

test('Links: the chances are those of the tables of Student, and the filter does not change what is clear', () => {
  [[2.306, 8, 0.05], [3.355, 8, 0.01], [2.045, 29, 0.05], [1.96, 100000, 0.05], [2.776, 4, 0.05], [0, 10, 1]].forEach((r) => {
    assert.ok(Math.abs(analytics.chanceOf(r[0], r[1]) - r[2]) < 0.002, r.join(' '));
  });
  const demo = seed.generateDemoDataset('2026-12-23', 60);
  const maps = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
  const run = (factorCategory) => analytics.computeImpacts({ dates: Object.keys(maps.coreMap).sort(), factorCategory, outcomeTarget: 'mood', configItems: demo.configItems, coreMap: maps.coreMap, logMap: maps.logMap }).factors;
  const all = run('all');
  ['habits', 'symptoms', 'sleep', 'metrics', 'screen_hours'].forEach((c) => assert.deepEqual(run(c), all.filter((f) => f.category === c), c));
});

test('Links: screen time is compared with what is usual for this person, once', () => {
  const dates = analytics.listDatesBetween('2026-03-01', '2026-03-20');
  const coreMap = {};
  dates.forEach((date, i) => { coreMap[date] = { date, mood: i % 2 ? 2 : 4, screen_hours: i % 2 ? 6 : 3 }; });
  const items = [{ item_id: 'met_screen', name: 'Screen', block: 'metrics', input_type: 'number', active: true, polarity: 'negative' }];
  const found = analytics.computeImpacts({ dates, factorCategory: 'screen_hours', outcomeTarget: 'mood', configItems: items, coreMap, logMap: {} }).factors;
  assert.deepEqual(found.map((f) => [f.label, f.nWith, f.isImprovement, f.isClear]), [['Screen > 4h30', 10, false, true]]);
});

test('Long periods are drawn in groups of days, with the year', () => {
  const charts = globalThis.TrackerCharts;
  const demo = seed.generateDemoDataset('2026-12-23', 1100);
  const m = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
  const dates = Object.keys(m.coreMap).sort();
  const count = (svg, tag) => svg.split('<' + tag + ' ').length - 1;
  const points = dates.map((d) => ({ date: d, mood: m.coreMap[d].mood, highlighted: m.logMap[d].hab_exercise > 0 }));
  for (const svg of [charts.renderMoodTimelineSvg(points, 'line', '', true), charts.renderFocusTimelineSvg('sym_headache', dates, m.coreMap, m.logMap, true, 3)]) {
    const points = count(svg.replace(/<svg x=.*?<\/svg>/g, ''), 'circle'); // without the faces of the scale
    assert.ok(points < 60, 'points: ' + points);
    assert.match(svg, /2024<\/text>/);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
  assert.ok(count(charts.renderMoodTimelineSvg(points.slice(-30), 'line', '', true), 'circle') >= 30);
  // Nothing logged, or one day only.
  for (const list of [[], [dates[0]], dates.slice(0, 100)]) {
    assert.doesNotMatch(charts.renderFocusTimelineSvg('sym_headache', list, {}, {}, true, 3), /NaN|undefined|Infinity/);
    assert.doesNotMatch(charts.renderMoodTimelineSvg(list.map((d) => ({ date: d, mood: null, highlighted: false })), 'bar', 'x', true), /NaN|undefined|Infinity/);
  }
});

test('Suggestions create no duplicates and stay off', () => {
  const base = seed.cloneInitialConfigItems();
  base[1].name = 'Stress';
  const all = seed.withSuggestions(base);
  const names = all.map((v) => v.name.toLowerCase());
  assert.equal(new Set(all.map((v) => v.item_id)).size, all.length);
  assert.equal(new Set(names).size, names.length);
  assert.ok(all.slice(base.length).every((v) => v.active === false));
});

test('"Not done" (-1) is an answer, but changes no statistic', () => {
  const demo = seed.generateDemoDataset('2026-12-23', 60);
  const withNo = analytics.buildMaps(demo.dailyCore, demo.dailyLog);
  const without = analytics.buildMaps(demo.dailyCore, demo.dailyLog.filter((l) => l.value > 0));
  assert.ok(demo.dailyLog.some((l) => l.value === -1));
  const items = seed.INITIAL_CONFIG_ITEMS;
  const dates = Object.keys(withNo.coreMap).sort();
  const reports = (m) => JSON.stringify([
    analytics.computeActivitiesGoalsAndStreaks(dates, '2026-12-23', items, m.coreMap, m.logMap, false),
    analytics.computeWeeklyReport('2026-12-14', items, m.coreMap, m.logMap, false),
    analytics.computeSymptomsReport(dates, items, m.coreMap, m.logMap, false),
    analytics.computeFocusReport('sym_headache', dates, items, m.coreMap, m.logMap, false),
    analytics.computeOftenTogether(dates, 4, items, m.coreMap, m.logMap, false),
    analytics.computeImpacts({ dates, factorCategory: 'all', outcomeTarget: 'mood', lagDays: 0, configItems: items, coreMap: m.coreMap, logMap: m.logMap, includeHidden: false })
  ]);
  assert.equal(reports(withNo), reports(without));
  // A day with only "not done" answers is still a logged day.
  assert.equal(analytics.isCheckinDay('2026-01-01', {}, { '2026-01-01': { hab_exercise: -1 } }), true);
  assert.equal(analytics.isCheckinDay('2026-01-01', {}, { '2026-01-01': { hab_exercise: 0 } }), false);
});

test('0-10 scale: levels, conversion and weight in the symptom index', () => {
  const ten = { input_type: 'scale_0_10' };
  assert.deepEqual([0, 1, 3, 4, 6, 7, 10].map((v) => analytics.scaleLevel(ten, v)), [0, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual([-1, 1, 2, 3].map((v) => analytics.convertScaleValue(v, 'scale_0_3', 'scale_0_10')), [-1, 2, 5, 8]);
  assert.deepEqual([-1, 2, 5, 8].map((v) => analytics.convertScaleValue(v, 'scale_0_10', 'scale_0_3')), [-1, 1, 2, 3]);
  assert.equal(analytics.convertScaleValue(1, 'boolean', 'scale_0_10'), 5);
  assert.equal(analytics.convertScaleValue(2, 'scale_0_3', 'boolean'), 2);

  const run = (type, high) => {
    const items = [
      { item_id: 'h', name: 'H', block: 'habits', input_type: 'boolean', active: true, polarity: 'positive' },
      { item_id: 's', name: 'S', block: 'symptoms', input_type: type, active: true, polarity: 'negative' }
    ];
    const core = [];
    const log = [];
    for (let i = 1; i <= 8; i++) {
      const date = '2026-12-0' + i;
      core.push({ date, mood: 3 });
      log.push({ date, item_id: i % 2 ? 'h' : 's', value: i % 2 ? 1 : high });
    }
    const maps = analytics.buildMaps(core, log);
    return (outcomeTarget) => analytics.computeImpacts({
      dates: core.map((c) => c.date), factorCategory: 'habits', outcomeTarget, lagDays: 0,
      configItems: items, coreMap: maps.coreMap, logMap: maps.logMap
    }).factors[0];
  };
  assert.equal(run('scale_0_10', 10)('symptom_index').meanWithout, run('scale_0_3', 3)('symptom_index').meanWithout);
  assert.equal(run('scale_0_10', 10)('s').meanWithout, 10, 'a single symptom keeps its own scale');
});

test('Backup keeps the 0-10 scale', () => {
  const res = analytics.normalizeBackup({
    configItems: [{ item_id: 's', name: 'S', block: 'symptoms', input_type: 'scale_0_10' }],
    dailyCore: [], dailyLog: [{ date: '2026-12-01', item_id: 's', value: 10 }]
  });
  assert.equal(res.data.configItems[0].input_type, 'scale_0_10');
  assert.equal(res.data.dailyLog[0].value, 10);
});

test('Phone app: values in the address are checked, converted and filtered', function () {
  var items = [{ item_id: 'met_screen', active: true }, { item_id: 'met_steps', active: true }];
  function read(sent, list, coreMap) {
    var hash = 'auto=' + Buffer.from(typeof sent === 'string' ? sent : JSON.stringify(sent)).toString('base64url');
    return analytics.parsePhoneValues(hash, '2026-12-24', list || items, coreMap || {});
  }
  var day = { sleep: 7.254, phone: 0, steps: 6123 };
  var full = { sleep_hours: 7.25, screen_phone: 0, 'item:met_steps': 6.12 };
  assert.deepEqual(read({ v: 1, days: { '2026-12-23': day } }), { '2026-12-23': full });

  // Items that are missing or hidden are not filled in behind the user's back
  assert.deepEqual(read({ v: 1, days: { '2026-12-23': day } }, [{ item_id: 'met_screen', active: false }]), { '2026-12-23': { sleep_hours: 7.25 } });
  // Values already known are not sent again; only what changed is
  var known = { '2026-12-23': { auto: JSON.stringify(Object.assign({}, full, { screen_phone: 1 })) } };
  assert.deepEqual(read({ v: 1, days: { '2026-12-23': day } }, null, known), { '2026-12-23': { screen_phone: 0 } });
  // The future, the distant past, dates that do not exist and other names
  assert.deepEqual(read({ v: 1, days: { '2026-12-25': day, '2026-11-18': day, '2026-02-30': day, constructor: day, __proto__x: day } }), {});
  assert.deepEqual(read({ v: 1, days: { '2026-12-23': { sleep: 25, phone: -1, steps: '6000', mood: 1 }, '2026-12-22': null } }), {});
  [{ v: 2, days: { '2026-12-23': day } }, { v: 1 }, 'null', '{', ''].forEach(function (bad) {
    assert.deepEqual(read(bad), {});
  });
  ['', null, 'auto=', 'auto=%%%', 'other=abc'].forEach(function (hash) {
    assert.deepEqual(analytics.parsePhoneValues(hash, '2026-12-24', items, {}), {});
  });
});

/** Strength of one habit after `pattern`: x done, - not done, . nothing logged that day. */
function strengthAfter(pattern, goal) {
  var cfg = [{ item_id: 'h', name: 'H', block: 'habits', input_type: 'boolean', active: true, order: 1, weekly_goal: goal || '' }];
  var core = [];
  var log = [];
  pattern.split('').forEach(function (c, i) {
    var d = analytics.addDays('2026-01-01', i);
    if (c !== '.') core.push({ date: d, mood: 3 });
    if (c === 'x') log.push({ date: d, item_id: 'h', value: 1 });
  });
  var m = analytics.buildMaps(core, log);
  var last = analytics.addDays('2026-01-01', pattern.length - 1);
  return analytics.computeActivitiesGoalsAndStreaks([last], last, cfg, m.coreMap, m.logMap, false).activities[0].strength;
}

test('Strength: a month of days makes about 80, one miss costs little', function () {
  var month = 'x'.repeat(30);
  assert.equal(strengthAfter(month), 80);
  var missed = strengthAfter(month + '-x');
  assert.ok(missed < 80 && missed > 74, 'after a miss: ' + missed);
  assert.ok(strengthAfter(month + '-'.repeat(30)) < 20);
  assert.equal(strengthAfter('-----'), 0);
});

test('Strength: days not logged and today still open change nothing', function () {
  var month = 'x'.repeat(30);
  assert.equal(strengthAfter(month + '.....'), 80);
  assert.equal(strengthAfter(month + '-'), 80);
});

test('Strength: a weekly goal kept counts as done every day', function () {
  var kept = strengthAfter('x-x-x--'.repeat(8), 3);
  assert.ok(kept > 80, 'three times a week with a goal of 3: ' + kept);
  assert.ok(strengthAfter('x-x-x--'.repeat(8)) < 50);
  assert.ok(strengthAfter('x------'.repeat(8), 3) < 40);
});

test('Notes: every word, any case, accents ignored, newest first', function () {
  var core = [
    { date: '2026-01-01', mood: 4, note: 'Long walk to the Café' },
    { date: '2026-01-03', mood: '', note: 'cafe with friends' },
    { date: '2026-01-02', mood: 3, note: '  ' }
  ];
  var dates = function (q) { return analytics.findNotes(core, q).map(function (n) { return n.date; }); };
  assert.deepEqual(dates(''), ['2026-01-03', '2026-01-01']);
  assert.deepEqual(dates('CAFE'), ['2026-01-03', '2026-01-01']);
  assert.deepEqual(dates('café walk'), ['2026-01-01']);
  assert.deepEqual(dates('beach'), []);
});

test('Backup reminder: counts only days logged by hand after the last copy', function () {
  var m = analytics.buildMaps([
    { date: '2026-01-01', mood: 3 },
    { date: '2026-01-02', mood: 3 },
    { date: '2026-01-03', sleep_hours: 7, auto: '{"sleep_hours":7}' }
  ], [{ date: '2026-01-04', item_id: 'h', value: -1 }]);
  assert.equal(analytics.countCheckinsAfter('', m.coreMap, m.logMap), 3);
  assert.equal(analytics.countCheckinsAfter('2026-01-01', m.coreMap, m.logMap), 2);
});

test('Numbers: averages of the period, of the one before and of each month', function () {
  var items = seed.withSuggestions([]).filter(function (v) { return ['met_heart', 'met_coffee', 'met_screen'].indexOf(v.item_id) !== -1; })
    .map(function (v) { return Object.assign(v, { active: true }); });
  var core = {
    '2026-01-30': { mood: 2, sleep_hours: 6, screen_hours: '' },
    '2026-01-31': { mood: 4, sleep_hours: 8, screen_hours: 0 },
    '2026-02-01': { mood: '', sleep_hours: 7, screen_hours: 3 }
  };
  var log = { '2026-01-30': { met_heart: 60 }, '2026-02-01': { met_heart: 64 }, '2026-02-02': { met_heart: 66 } };
  var rep = analytics.computeNumbersReport(['2026-01-31', '2026-02-01', '2026-02-02'], ['2026-01-30'], items, core, log, false);
  var by = {};
  rep.rows.forEach(function (r) { by[r.id] = r; });
  assert.deepEqual(rep.months, ['2026-01', '2026-02']);
  assert.equal(by.met_heart.avg, 65);
  assert.equal(by.met_heart.prevAvg, 60);
  assert.deepEqual([by.met_heart.min, by.met_heart.max, by.met_heart.count], [64, 66, 2]);
  assert.deepEqual(by.met_heart.byMonth['2026-02'], { avg: 65, count: 2 });
  assert.equal(by.met_heart.byMonth['2026-01'], undefined);
  assert.equal(by.sleep.avg, 7.5);
  assert.equal(by.mood.avg, 4);
  assert.equal(by.met_screen.avg, 1.5, 'zero hours of screen is a value');
  assert.equal(by.met_coffee, undefined, 'nothing logged, no row');
});

test('Numbers: steps and screen time still growing today stay out of the averages', function () {
  var items = seed.withSuggestions([]).filter(function (v) { return ['met_steps', 'met_screen'].indexOf(v.item_id) !== -1; })
    .map(function (v) { return Object.assign(v, { active: true, daily_goal: '' }); });
  var auto = JSON.stringify({ 'item:met_steps': 2, screen_phone: 1 });
  var core = { '2026-02-01': { screen_hours: 3 }, '2026-02-02': { screen_hours: 1, auto: auto } };
  var log = { '2026-02-01': { met_steps: 8 }, '2026-02-02': { met_steps: 2 } };
  function averages(today, c) {
    var by = {};
    analytics.computeNumbersReport(Object.keys(core), [], items, c || core, log, false, today).rows.forEach(function (r) { by[r.id] = r; });
    return [by.met_steps.avg, by.met_screen.avg, by.met_steps.goalDays];
  }
  assert.deepEqual(averages('2026-02-02'), [8, 3, 0], 'today is not over');
  assert.deepEqual(averages('2026-02-03'), [5, 2, 0], 'the day after it counts');
  assert.deepEqual(averages('2026-02-02', { '2026-02-01': core['2026-02-01'], '2026-02-02': { screen_hours: 1 } }), [5, 2, 0], 'written by hand it counts');
  items.forEach(function (v) { if (v.item_id === 'met_steps') v.daily_goal = 2; });
  assert.deepEqual(averages('2026-02-02'), [5, 3, 2], 'a goal reached before the evening counts');
});

test('Values that arrive by themselves: known from the days around', function () {
  var core = { '2026-02-01': { auto: JSON.stringify({ sleep_hours: 7 }) }, '2026-02-05': { sleep_hours: 6 } };
  assert.equal(analytics.arrivesByItself(core, '2026-02-08', 'sleep_hours'), true);
  assert.equal(analytics.arrivesByItself(core, '2026-02-09', 'sleep_hours'), false, 'more than a week ago');
  assert.equal(analytics.arrivesByItself(core, '2026-02-02', 'item:met_steps'), false);
  assert.equal(analytics.arrivesByItself({}, '2026-02-02', 'sleep_hours'), false);
  assert.deepEqual(analytics.lastArrival(core, '2026-02-08', 'sleep_hours'), { date: '2026-02-01', value: 7 });
  assert.equal(analytics.lastArrival(core, '2026-01-31', 'sleep_hours'), null, 'not from the future');
  assert.equal(analytics.lastArrival(core, '2026-02-08', 'item:met_steps'), null);
  assert.equal(analytics.lastArrival({ '2026-02-05': { sleep_hours: 6 } }, '2026-02-08', 'sleep_hours'), null, 'typed by hand');
  assert.deepEqual(analytics.lastArrival({ '2026-02-05': { auto: '{"screen_phone":0,"screen_pc":2}' } }, '2026-02-08', 'screen_phone'), { date: '2026-02-05', value: 0 }, 'the phone alone');
});

test('How a value that fills in by itself is doing', function () {
  function stateOf(over) {
    return analytics.sourceState(Object.assign({ allowed: true, hidden: false, report: {}, last: null, today: '2026-02-10' }, over));
  }
  function last(date) { return { date: date, value: 1 }; }
  assert.equal(stateOf({ allowed: false, last: last('2026-02-10') }), 'off');
  assert.equal(stateOf({ hidden: true, last: last('2026-02-10') }), 'hidden');
  assert.equal(stateOf({}), 'none');
  assert.equal(stateOf({ last: last('2026-02-10') }), 'ok');
  assert.equal(stateOf({ last: last('2026-02-09') }), 'ok', 'the value of today may still be on its way');
  assert.equal(stateOf({ last: last('2026-02-08') }), 'late', 'nothing yesterday and nothing today');
  assert.equal(stateOf({ last: last('2026-02-10'), report: { error: 0 } }), 'error', 'no answer is not the same as no value');
  assert.equal(stateOf({ report: { at: 1, isCounted: false } }), 'uncounted');
  assert.equal(stateOf({ last: last('2026-02-10'), report: { at: 1, isCounted: false } }), 'ok', 'a few steps after midnight');
  assert.equal(stateOf({ last: last('2026-02-01'), report: { at: 1, isCounted: true } }), 'late');
});

test('Lengths of time read as hours and minutes', function () {
  var duration = require('../src/core/i18n.js').duration;
  assert.deepEqual([7.25, 8, 0.75, 0, 1.999].map(duration), ['7h15', '8h', '45m', '0h', '2h']);
});

test('Phone app: resting heart rate is taken, and its item is added only if it was never in the list', function () {
  var hash = '#auto=' + Buffer.from(JSON.stringify({ v: 1, days: {
    '2026-03-01': { heart: 58, steps: 0 },
    '2026-03-02': { heart: 9 }
  } })).toString('base64url');
  assert.deepEqual(analytics.phoneItemsToAdd(hash, '2026-03-02', []), ['met_heart']);
  assert.deepEqual(analytics.phoneItemsToAdd(hash, '2026-03-02', [{ item_id: 'met_heart', active: false }]), []);
  assert.deepEqual(analytics.phoneItemsToAdd('#auto=broken', '2026-03-02', []), []);
  assert.deepEqual(analytics.phoneItemsToAdd(hash, '2027-03-02', []), [], 'too old');
  assert.equal(seed.itemOf('met_heart').name, 'Resting heart rate');
  assert.equal(seed.itemOf('mine'), null);
  assert.deepEqual(analytics.parsePhoneValues(hash, '2026-03-02', [{ item_id: 'met_heart', active: true }], {}),
    { '2026-03-01': { 'item:met_heart': 58 } });
  assert.deepEqual(analytics.parsePhoneValues(hash, '2026-03-02', [{ item_id: 'met_heart', active: false }], {}), {});
});

test('The details in the list of episodes are only those of that symptom', function () {
  var items = [
    { item_id: 'a', name: 'A', block: 'symptoms', input_type: 'boolean', active: true, order: 1, parent_id: '' },
    { item_id: 'a1', name: 'A1', block: 'symptoms', input_type: 'boolean', active: true, order: 2, parent_id: 'a' },
    { item_id: 'b', name: 'B', block: 'symptoms', input_type: 'boolean', active: true, order: 3, parent_id: '' },
    { item_id: 'b1', name: 'B1', block: 'symptoms', input_type: 'boolean', active: true, order: 4, parent_id: 'b' }
  ];
  var log = { '2026-01-01': { a: 1, a1: 1, b: 1, b1: 1 } };
  var text = JSON.stringify(analytics.computeFocusReport('a', ['2026-01-01'], items, {}, log, false));
  assert.match(text, /A1/);
  assert.doesNotMatch(text, /B1/);
});

test('A streak waits for the end of the day, and an ✗ ends it', function () {
  var items = [{ item_id: 'h', name: 'H', block: 'habits', input_type: 'boolean', active: true, order: 1, weekly_goal: '' }];
  function streak(today) {
    var log = { '2026-01-01': { h: 1 }, '2026-01-02': { h: 1 }, '2026-01-03': today };
    var core = { '2026-01-03': { mood: 4 } };
    return analytics.computeActivitiesGoalsAndStreaks(['2026-01-03'], '2026-01-03', items, core, log, false).activities[0].currentStreak;
  }
  assert.equal(streak({}), 2);
  assert.equal(streak({ h: 1 }), 3);
  assert.equal(streak({ h: -1 }), 0);
});

test('Days before a symptom was added are not days without it', function () {
  var items = [{ item_id: 's', name: 'S', block: 'symptoms', input_type: 'boolean', active: true, order: 1, parent_id: '', created_at: '2026-01-09T10:00:00.000Z' }];
  var dates = analytics.listDatesBetween('2026-01-01', '2026-01-10');
  var core = {};
  dates.forEach(function (d) { core[d] = { mood: 3 }; });
  var rep = analytics.computeFocusReport('s', dates, items, core, { '2026-01-10': { s: 1 } }, false);
  assert.deepEqual([rep.compiledCount, rep.episodeCount, rep.episodePct], [2, 1, 50]);
});

test('Two sets of data put together: nothing of the first is lost, the second fills the gaps', function () {
  function item(id, more) { return Object.assign({ item_id: id, name: id, block: 'habits', input_type: 'boolean', active: true, order: 1 }, more); }
  var mine = analytics.normalizeBackup({
    configItems: [item('h', { created_at: '2026-01-02T00:00:00.000Z' }), item('s', { block: 'symptoms', order: 2 }), item('met_steps', { block: 'metrics', input_type: 'number', order: 3 })],
    dailyCore: [
      { date: '2026-01-02', mood: 4, note: 'mine', no_symptoms_confirmed: true },
      { date: '2026-01-03', auto: JSON.stringify({ sleep_hours: 7, typed: ['sleep_hours'] }) }
    ],
    dailyLog: [{ date: '2026-01-02', item_id: 'h', value: 1 }]
  }).data;
  var other = analytics.normalizeBackup({
    configItems: [item('h', { name: 'old name', active: false, created_at: '2026-01-01T00:00:00.000Z' }), item('s', { block: 'symptoms' }), item('new', { order: 2 }), item('met_steps', { block: 'metrics', input_type: 'number' })],
    dailyCore: [
      { date: '2026-01-01', mood: 2, sleep_hours: 7, sleep_source: 'health_connect', auto: JSON.stringify({ sleep_hours: 7, 'item:met_steps': 5 }) },
      { date: '2026-01-02', mood: 1, screen_hours: 2, note: 'other', auto: JSON.stringify({ screen_phone: 2 }) },
      { date: '2026-01-03', sleep_hours: 9 }
    ],
    dailyLog: [
      { date: '2026-01-01', item_id: 'new', value: 1 }, { date: '2026-01-01', item_id: 'met_steps', value: 5 },
      { date: '2026-01-02', item_id: 'h', value: -1 }, { date: '2026-01-02', item_id: 's', value: 1 }
    ]
  }).data;
  var before = JSON.stringify([mine, other]);
  var all = analytics.mergeBackups(mine, other);
  assert.equal(JSON.stringify([mine, other]), before, 'the two are not touched');
  assert.deepEqual(all.configItems.map(function (v) { return v.item_id; }), ['h', 's', 'met_steps', 'new']);
  assert.equal(all.configItems[0].name, 'h');
  assert.equal(all.configItems[0].active, true);
  assert.equal(all.configItems[0].created_at, '2026-01-01T00:00:00.000Z');
  var maps = analytics.buildMaps(all.dailyCore, all.dailyLog);
  assert.deepEqual(maps.logMap['2026-01-02'], { h: 1, s: 1 });
  assert.deepEqual(maps.logMap['2026-01-01'], { 'new': 1, met_steps: 5 });
  assert.equal(maps.coreMap['2026-01-02'].mood, 4);
  assert.equal(maps.coreMap['2026-01-02'].note, 'mine\nother');
  assert.equal(maps.coreMap['2026-01-02'].no_symptoms_confirmed, false, 'there is one');
  var auto = globalThis.TrackerAuto;
  assert.equal(auto.isAutomatic(maps.coreMap['2026-01-01'], maps.logMap['2026-01-01'], 'sleep_hours'), true);
  assert.equal(auto.isAutomatic(maps.coreMap['2026-01-01'], maps.logMap['2026-01-01'], 'item:met_steps'), true);
  assert.equal(auto.isAutomatic(maps.coreMap['2026-01-02'], maps.logMap['2026-01-02'], 'screen_hours'), true);
  assert.equal(maps.coreMap['2026-01-03'].sleep_hours, '', 'emptied by hand stays empty');
  assert.deepEqual(analytics.mergeBackups(all, other), all, 'a second time changes nothing');
  assert.deepEqual(analytics.mergeBackups(all, all), all);
});

test('Two sets of data put together: a deleted automatic value stays deleted, and scales are converted', function () {
  function set(type, core, value) {
    return analytics.normalizeBackup({
      configItems: [{ item_id: 's', name: 'S', block: 'symptoms', input_type: type, order: 1 }, { item_id: 'm', name: 'M', block: 'metrics', input_type: 'number', order: 2 }],
      dailyCore: [Object.assign({ date: '2026-01-03' }, core)],
      dailyLog: value ? [{ date: '2026-01-02', item_id: 's', value: value }, { date: '2026-01-02', item_id: 'm', value: 70 }] : []
    }).data;
  }
  var gone = { auto: JSON.stringify({ sleep_hours: 7, screen_phone: 2 }) };
  var all = analytics.mergeBackups(set('scale_0_10', gone), set('scale_0_3', { sleep_hours: 7, screen_hours: 2, mood: 4 }, 3));
  assert.deepEqual([all.dailyCore[0].sleep_hours, all.dailyCore[0].screen_hours, all.dailyCore[0].mood], ['', '', 4]);
  assert.deepEqual(all.dailyLog.map(function (l) { return l.value; }), [70, 8]);
  all = analytics.mergeBackups(set('scale_0_3', gone), set('scale_0_10', {}, 8));
  assert.deepEqual(all.dailyLog.map(function (l) { return l.value; }), [70, 3]);
});

test('Each symptom has its own time of day; the one for the whole day of older versions counts for all', function () {
  var core = { symptom_time: 'sym_a=morning sym_ab=night' };
  assert.deepEqual(['sym_a', 'sym_ab', 'sym_b'].map(function (id) { return analytics.symptomTime(core, id); }), ['morning', 'night', '']);
  assert.equal(analytics.symptomTime({ symptom_time: 'evening' }, 'sym_b'), 'evening');
  assert.equal(analytics.symptomTime({ symptom_time: 'whenever' }, 'sym_b'), '');
  assert.equal(analytics.withSymptomTime({ symptom_time: 'evening' }, 'sym_a', 'night', ['sym_a', 'sym_b']), 'sym_a=night sym_b=evening');
  assert.equal(analytics.withSymptomTime(core, 'sym_a', '', ['sym_a', 'sym_ab']), 'sym_ab=night');
});

test('Impacts and focus: today still-growing automatic steps and screen time stay out', function () {
  var items = seed.withSuggestions([]).filter(function (v) { return ['met_steps', 'met_screen', 'sym_headache'].indexOf(v.item_id) !== -1; })
    .map(function (v) { return Object.assign(v, { active: true }); });
  var dates = analytics.listDatesBetween('2026-02-01', '2026-02-12');
  var core = {};
  var log = {};
  dates.forEach(function (d, i) {
    core[d] = { date: d, mood: i % 2 ? 4 : 3, screen_hours: i < 6 ? 2 : 5 };
    log[d] = { met_steps: i < 6 ? 5 : 9, sym_headache: i % 2 ? 0 : 2 };
  });
  core['2026-02-12'].screen_hours = 0.25;
  core['2026-02-12'].auto = JSON.stringify({ screen_phone: 0.25, 'item:met_steps': 0.5 });
  log['2026-02-12'].met_steps = 0.5;

  var duringToday = analytics.computeImpacts({
    dates: dates, outcomeTarget: 'mood', configItems: items, coreMap: core, logMap: log, today: '2026-02-12'
  });
  var scr = duringToday.factors.find(function (f) { return f.id === 'screen_high'; });
  var stp = duringToday.factors.find(function (f) { return f.id === 'met_steps'; });
  assert.equal(scr.nWith + scr.nWithout, 11);
  assert.equal(stp.nWith + stp.nWithout, 11);

  var nextDay = analytics.computeImpacts({
    dates: dates, outcomeTarget: 'mood', configItems: items, coreMap: core, logMap: log, today: '2026-02-13'
  });
  var scrNext = nextDay.factors.find(function (f) { return f.id === 'screen_high'; });
  assert.equal(scrNext.nWith + scrNext.nWithout, 12);

  var focusToday = analytics.computeFocusReport('sym_headache', dates, items, core, log, false, '2026-02-12');
  var focusScreen = focusToday.triggerFactors.concat(focusToday.protectiveFactors).find(function (f) { return f.id === 'risk_high_screen' || f.id === 'screen_high'; });
  assert.equal(focusScreen.nWith !== undefined ? focusScreen.nWith + focusScreen.nWithout : focusScreen.epValid + focusScreen.calmValid, 11);
});

test('symptom_index: adding a symptom mid-period does not bias earlier days', function () {
  var items = [
    { item_id: 'hab_a', name: 'A', block: 'habits', input_type: 'boolean', active: true, order: 1, polarity: 'positive', created_at: '' },
    { item_id: 'sym_old', name: 'Old', block: 'symptoms', input_type: 'scale_0_3', active: true, order: 1, parent_id: '', created_at: '' },
    { item_id: 'sym_new', name: 'New', block: 'symptoms', input_type: 'scale_0_3', active: true, order: 2, parent_id: '', created_at: '2026-12-06T10:00:00.000Z' }
  ];
  var dates = analytics.listDatesBetween('2026-12-01', '2026-12-10');
  var core = {};
  var log = {};
  dates.forEach(function (d, i) {
    core[d] = { date: d, mood: 3 };
    log[d] = { hab_a: i >= 5 ? 1 : -1, sym_old: 2 };
    if (i >= 5) log[d].sym_new = 2;
  });
  var res = analytics.computeImpacts({
    dates: dates, factorCategory: 'habits', outcomeTarget: 'symptom_index', lagDays: 0, configItems: items, coreMap: core, logMap: log
  });
  var fac = res.factors.find(function (f) { return f.id === 'hab_a'; });
  assert.equal(fac.meanWith, 4);
  assert.equal(fac.meanWithout, 4);
});

test('computeSleepReport: includeHidden controls hidden symptoms', function () {
  var items = [{ item_id: 'sym_h', name: 'Hidden', block: 'symptoms', input_type: 'boolean', active: false, order: 1, parent_id: '' }];
  var dates = ['2026-12-01', '2026-12-02', '2026-12-03'];
  var core = {
    '2026-12-01': { mood: 3, sleep_hours: 5.5 },
    '2026-12-02': { mood: 3, sleep_hours: 5.5 },
    '2026-12-03': { mood: 3, sleep_hours: 5.5 }
  };
  var log = { '2026-12-01': { sym_h: 1 }, '2026-12-02': { sym_h: 1 }, '2026-12-03': { sym_h: 1 } };
  assert.equal(analytics.computeSleepReport(dates, items, core, log, false).buckets[0].symptomPct, 0);
  assert.equal(analytics.computeSleepReport(dates, items, core, log, true).buckets[0].symptomPct, 100);
});

test('renderNumberTrendSvg: breaks lines across gaps and expands padL for large numbers', function () {
  var charts = globalThis.TrackerCharts;
  var series = [
    { date: '2026-12-01', value: 10000 },
    { date: '2026-12-02', value: 12000 },
    { date: '2026-12-03', value: null },
    { date: '2026-12-04', value: null },
    { date: '2026-12-05', value: 15000 },
    { date: '2026-12-06', value: 18000 }
  ];
  var svg = charts.renderNumberTrendSvg(series, '', false);
  assert.equal((svg.match(/<polyline /g) || []).length, 2);
  assert.ok(!/NaN|undefined/.test(svg));
  var tickMatch = /<text x="([\d.]+)"[^>]*text-anchor="end"/.exec(svg);
  assert.ok(tickMatch && Number(tickMatch[1]) > 34, 'padL expands for 5-digit axis labels');
});

test('Item counts: week, period, total, recency and average interval work without goals across DST and leap years', function () {
  var items = [
    { item_id: 'hab_read', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1, weekly_goal: '', polarity: 'positive', parent_id: '' },
    { item_id: 'hab_junk', name: 'Junk', block: 'habits', input_type: 'boolean', active: true, order: 2, weekly_goal: '', polarity: 'negative', parent_id: '' },
    { item_id: 'sym_head', name: 'Headache', block: 'symptoms', input_type: 'scale_0_3', active: true, order: 1, polarity: 'negative', parent_id: '' },
    { item_id: 'met_coffee', name: 'Coffees', block: 'metrics', input_type: 'number', active: true, order: 1, polarity: 'negative', parent_id: '' },
    { item_id: 'met_flag', name: 'Flag', block: 'metrics', input_type: 'boolean', active: true, order: 2, polarity: 'positive', parent_id: '' }
  ];
  // Reference day: Wed 2028-03-01 (2028 is a leap year; Monday of week is 2028-02-28).
  var ref = '2028-03-01';
  var period = analytics.listDatesBetween('2028-02-20', ref);
  var core = [
    { date: '2028-02-01', mood: 4 },
    { date: '2028-02-15', mood: 3 },
    { date: '2028-02-27', mood: 4 },
    { date: '2028-02-28', mood: 5 },
    { date: '2028-03-01', mood: 4 },
    { date: '2028-03-02', mood: 5 } // future relative to ref: must not be counted
  ];
  var log = [
    { date: '2028-02-01', item_id: 'hab_read', value: 1 },
    { date: '2028-02-15', item_id: 'hab_read', value: 1 },
    { date: '2028-02-28', item_id: 'hab_read', value: 1 },
    { date: '2028-03-01', item_id: 'hab_read', value: -1 },
    { date: '2028-03-02', item_id: 'hab_read', value: 1 }, // future: ignored
    { date: '2028-02-27', item_id: 'hab_junk', value: 1 },
    { date: '2028-02-28', item_id: 'hab_junk', value: -1 },
    { date: '2028-03-01', item_id: 'hab_junk', value: -1 },
    { date: '2028-02-28', item_id: 'sym_head', value: 2 },
    { date: '2028-02-28', item_id: 'met_coffee', value: -1 }, // explicit 0
    { date: '2028-03-01', item_id: 'met_coffee', value: 2 },
    { date: '2028-03-01', item_id: 'met_flag', value: 1 }
  ];
  var maps = analytics.buildMaps(core, log);
  var counts = analytics.computeItemCounts(period, ref, items, maps.coreMap, maps.logMap, false);
  var byId = {};
  counts.forEach(function (c) { byId[c.item_id] = c; });

  // hab_read: done on Feb 1, Feb 15, Feb 28 (3 total; 1 in period Feb 20..Mar 1; 1 this week Feb 28..Mar 1).
  // Leap year Feb 28 -> Mar 1 is 2 calendar days! Average gap: (day(Feb 28) - day(Feb 1)) / 2 = 27 / 2 = 13.5.
  assert.equal(byId.hab_read.weekCount, 1);
  assert.equal(byId.hab_read.periodCount, 1);
  assert.equal(byId.hab_read.totalCount, 3);
  assert.equal(byId.hab_read.lastDate, '2028-02-28');
  assert.equal(byId.hab_read.daysSince, 2);
  assert.equal(byId.hab_read.avgGapDays, 13.5);

  // hab_junk (avoid): happened Feb 27 (3 calendar days before Mar 1), avoided Feb 28 & Mar 1 (2 this week, 2 total).
  assert.equal(byId.hab_junk.weekCount, 2);
  assert.equal(byId.hab_junk.weekSlips, 0);
  assert.equal(byId.hab_junk.totalCount, 2);
  assert.equal(byId.hab_junk.totalSlips, 1);
  assert.equal(byId.hab_junk.lastDate, '2028-02-27');
  assert.equal(byId.hab_junk.daysSince, 3);

  // met_coffee: explicit 0 (-1) on Feb 28 + 2 on Mar 1 => 2 days logged, average 1.
  assert.equal(byId.met_coffee.weekCount, 2);
  assert.equal(byId.met_coffee.totalCount, 2);
  assert.equal(byId.met_coffee.weekAvg, 1);
  assert.equal(byId.met_coffee.daysSince, 0);

  // met_flag (boolean): 1 day this week, 1 total, today (0 days ago).
  assert.equal(byId.met_flag.weekCount, 1);
  assert.equal(byId.met_flag.totalCount, 1);
  assert.equal(byId.met_flag.daysSince, 0);

  // DST spring forward check: 2026-03-29 -> 2026-03-30 is exactly 1 day.
  assert.equal(analytics.averageGapDays(['2026-03-28', '2026-03-30']), 2);
  assert.equal(analytics.averageGapDays(['2026-03-28']), null);

  // Weekly report exposes all items across the full Mon-Sun week (including 0x items without goals).
  var weekly = analytics.computeWeeklyReport('2028-02-28', items, maps.coreMap, maps.logMap, false);
  assert.equal(weekly.allHabits.length, 2);
  assert.equal(weekly.allSymptoms.length, 1);
  assert.equal(weekly.allMetrics.length, 2);
  assert.equal(weekly.allHabits[0].count, 2); // Mon 2028-02-28 + Thu 2028-03-02 in full Mon-Sun week
  assert.equal(weekly.allSymptoms[0].count, 1);
});

test('Item details: named children under habits, recency, conditional share, text details and backup merge', function () {
  var items = [
    { item_id: 'hab_friends', name: 'Talk to friends', block: 'habits', input_type: 'boolean', active: true, order: 1, weekly_goal: '', polarity: 'positive', parent_id: '', detail_mode: 'both', detail_prompt: 'Who?' },
    { item_id: 'hab_f1', name: 'Alex', block: 'habits', input_type: 'boolean', active: true, order: 2, polarity: 'positive', parent_id: 'hab_friends' },
    { item_id: 'hab_f2', name: 'Sam', block: 'habits', input_type: 'boolean', active: true, order: 3, polarity: 'positive', parent_id: 'hab_friends' },
    { item_id: 'hab_f3', name: 'Noa', block: 'habits', input_type: 'boolean', active: true, order: 4, polarity: 'positive', parent_id: 'hab_friends' }
  ];
  var ref = '2026-12-29'; // Tuesday (week starts Mon 2026-12-28)
  var period = analytics.listDatesBetween('2026-12-15', ref);
  var core = [
    { date: '2026-12-01', mood: 5 },
    { date: '2026-12-10', mood: 4 },
    { date: '2026-12-17', mood: 5 },
    { date: '2026-12-28', mood: 4 }
  ];
  var log = [
    { date: '2026-12-01', item_id: 'hab_friends', value: 1, detail: 'Long call' },
    { date: '2026-12-01', item_id: 'hab_f1', value: 1 },
    { date: '2026-12-10', item_id: 'hab_friends', value: 1 },
    { date: '2026-12-10', item_id: 'hab_f1', value: 1 },
    { date: '2026-12-17', item_id: 'hab_friends', value: 1, detail: 'Coffee catch-up' },
    { date: '2026-12-17', item_id: 'hab_f1', value: 1 },
    { date: '2026-12-17', item_id: 'hab_f2', value: 1 },
    { date: '2026-12-28', item_id: 'hab_friends', value: 1, detail: 'Quick chat' },
    { date: '2026-12-28', item_id: 'hab_f2', value: 1 }
  ];
  var maps = analytics.buildMaps(core, log);

  // Habit children must not appear as top-level habits in activities or weekly topHabits.
  var act = analytics.computeActivitiesGoalsAndStreaks(period, ref, items, maps.coreMap, maps.logMap, false);
  assert.deepEqual(act.activities.map(function (a) { return a.item_id; }), ['hab_friends']);
  assert.equal(act.activities[0].weekCount, 1);
  assert.equal(act.activities[0].totalCount, 4);

  var rep = analytics.computeItemDetailsReport('hab_friends', period, ref, items, maps.coreMap, maps.logMap, maps.detailMap, false);
  assert.equal(rep.parentPeriodCount, 2);
  assert.equal(rep.parentTotalCount, 4);
  var alex = rep.children.find(function (c) { return c.item_id === 'hab_f1'; });
  var sam = rep.children.find(function (c) { return c.item_id === 'hab_f2'; });
  var noa = rep.children.find(function (c) { return c.item_id === 'hab_f3'; });

  // Alex: Dec 1, Dec 10, Dec 17 => 3 total, 1 in period (50% of 2), 0 this week, 12 days ago, avg gap = (17-1)/2 = 8 days.
  assert.deepEqual([alex.totalCount, alex.periodCount, alex.weekCount, alex.shareOfParentPct, alex.daysSince, alex.avgGapDays], [3, 1, 0, 50, 12, 8]);
  // Sam: Dec 17, Dec 28 => 2 total, 2 in period (100% of 2), 1 this week, 1 day ago, avg gap = 11 days.
  assert.deepEqual([sam.totalCount, sam.periodCount, sam.weekCount, sam.shareOfParentPct, sam.daysSince, sam.avgGapDays], [2, 2, 1, 100, 1, 11]);
  // Noa: never logged.
  assert.deepEqual([noa.totalCount, noa.daysSince, noa.avgGapDays], [0, null, null]);

  // Entries: 2 in period, 4 all history (newest first).
  assert.deepEqual(rep.entries.map(function (e) { return e.date; }), ['2026-12-28', '2026-12-17']);
  assert.equal(rep.allEntries.length, 4);
  assert.equal(rep.entries[0].detail, 'Quick chat');
  assert.deepEqual(rep.entries[1].tags.map(function (t) { return t.name; }), ['Alex', 'Sam']);

  // Search item details (case/accent insensitive, by item name or detail text).
  assert.deepEqual(analytics.findItemDetails(log, items, maps.coreMap, 'coffee').map(function (d) { return d.date; }), ['2026-12-17']);
  assert.deepEqual(analytics.findItemDetails(log, items, maps.coreMap, 'friends').map(function (d) { return d.date; }), ['2026-12-28', '2026-12-17', '2026-12-01']);

  // Backup normalization and merge keep detail_mode, detail_prompt and dailyLog.detail, dropping detail on value <= 0.
  var norm = analytics.normalizeBackup({
    configItems: items,
    dailyCore: core,
    dailyLog: log.concat({ date: '2026-12-29', item_id: 'hab_friends', value: -1, detail: 'should drop' })
  });
  assert.equal(norm.ok, true);
  assert.equal(norm.data.configItems[0].detail_mode, 'both');
  assert.equal(norm.data.configItems[0].detail_prompt, 'Who?');
  assert.equal(norm.data.dailyLog.find(function (l) { return l.date === '2026-12-29'; }).detail, undefined);
  assert.equal(norm.data.dailyLog.find(function (l) { return l.date === '2026-12-28' && l.item_id === 'hab_friends'; }).detail, 'Quick chat');

  var merged = analytics.mergeBackups(
    analytics.normalizeBackup({ configItems: items, dailyCore: core, dailyLog: [{ date: '2026-12-28', item_id: 'hab_friends', value: 1 }] }).data,
    norm.data
  );
  assert.equal(merged.dailyLog.find(function (l) { return l.date === '2026-12-28' && l.item_id === 'hab_friends'; }).detail, 'Quick chat');

  // A child tick without its parent, as an imported backup may have, is not a time it was chosen.
  var orphanMaps = analytics.buildMaps(core, [
    { date: '2026-12-28', item_id: 'hab_friends', value: 1 },
    { date: '2026-12-28', item_id: 'hab_f1', value: 1 },
    { date: '2026-12-29', item_id: 'hab_f1', value: 1 }
  ]);
  var orphanRep = analytics.computeItemDetailsReport('hab_friends', period, ref, items, orphanMaps.coreMap, orphanMaps.logMap, orphanMaps.detailMap, false);
  var orphanAlex = orphanRep.children.find(function (c) { return c.item_id === 'hab_f1'; });
  assert.deepEqual([orphanAlex.totalCount, orphanAlex.periodCount, orphanAlex.lastDate], [1, 1, '2026-12-28']);
  assert.deepEqual(orphanRep.allEntries.map(function (e) { return e.date; }), ['2026-12-28']);
  assert.equal(orphanAlex.shareOfParentPct, 100);
  assert.equal(orphanAlex.shareOfParentTotalPct, 100);
});

test('Item summary and weekly allMetrics match Numbers on today automatic steps and screen time', function () {
  var ref = '2026-12-29'; // Tuesday
  var period = analytics.listDatesBetween('2026-12-23', ref);
  var items = [
    { item_id: 'met_screen', name: 'Screen time', block: 'metrics', input_type: 'number', active: true, order: 1, polarity: 'negative', daily_goal: 2 },
    { item_id: 'met_steps', name: 'Steps', block: 'metrics', input_type: 'number', active: true, order: 2, polarity: 'positive', daily_goal: 8 }
  ];
  var core = [
    { date: '2026-12-28', screen_hours: 3, auto: JSON.stringify({ screen_phone: 3, 'item:met_steps': 6 }) },
    { date: '2026-12-29', screen_hours: 0.5, auto: JSON.stringify({ screen_phone: 0.5, 'item:met_steps': 2 }) }
  ];
  var log = [
    { date: '2026-12-28', item_id: 'met_steps', value: 6 },
    { date: '2026-12-29', item_id: 'met_steps', value: 2 } // still growing, below goal 8 -> excluded
  ];
  var maps = analytics.buildMaps(core, log);
  var nums = analytics.computeNumbersReport(period, [], items, maps.coreMap, maps.logMap, false, ref);
  var counts = analytics.computeItemCounts(period, ref, items, maps.coreMap, maps.logMap, false);
  var weekly = analytics.computeWeeklyReport('2026-12-28', items, maps.coreMap, maps.logMap, false, ref);

  var scrNum = nums.rows.find(function (r) { return r.id === 'met_screen'; });
  var scrSum = counts.find(function (c) { return c.item_id === 'met_screen'; });
  var scrWk = weekly.allMetrics.find(function (m) { return m.item_id === 'met_screen'; });
  assert.deepEqual([scrSum.weekCount, scrSum.weekAvg, scrWk.count, scrWk.avg], [scrNum.weekCount, scrNum.weekAvg, scrNum.weekCount, scrNum.weekAvg]);
  assert.equal(scrSum.weekCount, 1);

  var stpNum = nums.rows.find(function (r) { return r.id === 'met_steps'; });
  var stpSum = counts.find(function (c) { return c.item_id === 'met_steps'; });
  var stpWk = weekly.allMetrics.find(function (m) { return m.item_id === 'met_steps'; });
  assert.deepEqual([stpSum.weekCount, stpSum.weekAvg, stpWk.count, stpWk.avg], [stpNum.weekCount, stpNum.weekAvg, stpNum.weekCount, stpNum.weekAvg]);
  assert.equal(stpSum.weekCount, 1);

  // Once today's automatic steps reach the atLeast daily_goal (8), today IS counted in all three.
  core[1].auto = JSON.stringify({ screen_phone: 0.5, 'item:met_steps': 9 });
  log[1].value = 9;
  var maps2 = analytics.buildMaps(core, log);
  var nums2 = analytics.computeNumbersReport(period, [], items, maps2.coreMap, maps2.logMap, false, ref);
  var counts2 = analytics.computeItemCounts(period, ref, items, maps2.coreMap, maps2.logMap, false);
  var weekly2 = analytics.computeWeeklyReport('2026-12-28', items, maps2.coreMap, maps2.logMap, false, ref);
  assert.equal(nums2.rows.find(function (r) { return r.id === 'met_steps'; }).weekCount, 2);
  assert.equal(counts2.find(function (c) { return c.item_id === 'met_steps'; }).weekCount, 2);
  assert.equal(weekly2.allMetrics.find(function (m) { return m.item_id === 'met_steps'; }).count, 2);
});

test('Apple Health XML: sleep stages, overlapping intervals, nap filter, Watch vs iPhone steps, resting HR, and chunk boundaries', function () {
  var xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<HealthData locale="it_IT">',
    // Night 2026-01-14 -> 2026-01-15: InBed & Awake ignored, overlapping stages merged, 30m awake gap merged into one night (23:00-03:00 = 4h, 03:30-07:00 = 3.5h => 7.5h)
    '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-14 22:30:00 +0100" endDate="2026-01-15 07:15:00 +0100" value="HKCategoryValueSleepAnalysisInBed"/>',
    '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-14 23:00:00 +0100" endDate="2026-01-15 01:30:00 +0100" value="HKCategoryValueSleepAnalysisAsleepCore"/>',
    '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-15 01:00:00 +0100" endDate="2026-01-15 03:00:00 +0100" value="HKCategoryValueSleepAnalysisAsleepDeep"/>',
    '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-15 03:00:00 +0100" endDate="2026-01-15 03:30:00 +0100" value="HKCategoryValueSleepAnalysisAwake"/>',
    '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-15 03:30:00 +0100" endDate="2026-01-15 07:00:00 +0100" value="HKCategoryValueSleepAnalysisAsleepREM"/>',
    // Second sleep app reporting the same night (shorter 6h) -> max wins, NOT summed!
    '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="AutoSleep" startDate="2026-01-15 00:00:00 +0100" endDate="2026-01-15 06:00:00 +0100" value="HKCategoryValueSleepAnalysisAsleepUnspecified"/>',
    // Afternoon nap (14:00-15:00, 1h < 3h) on 2026-01-16 -> ignored!
    '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-16 14:00:00 +0100" endDate="2026-01-16 15:00:00 +0100" value="HKCategoryValueSleepAnalysisAsleep"/>',
    // Steps on 2026-01-15: hour 09 has BOTH Watch (2500+1500=4000) and iPhone (3200) -> Watch wins (4000). Hour 14 has ONLY iPhone (2150) -> iPhone counts! Total = 6150 -> 6.15
    '<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Roberto&apos;s Apple Watch" device="&lt;&lt;HKDevice&gt;, name:Apple Watch&gt;" startDate="2026-01-15 09:05:00 +0100" endDate="2026-01-15 09:20:00 +0100" value="2500"/>',
    '<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Roberto&apos;s Apple Watch" device="&lt;&lt;HKDevice&gt;, name:Apple Watch&gt;" startDate="2026-01-15 09:30:00 +0100" endDate="2026-01-15 09:45:00 +0100" value="1500"/>',
    '<Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" device="&lt;&lt;HKDevice&gt;, name:iPhone&gt;" startDate="2026-01-15 09:10:00 +0100" endDate="2026-01-15 09:40:00 +0100" value="3200"/>',
    '<Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" device="&lt;&lt;HKDevice&gt;, name:iPhone&gt;" startDate="2026-01-15 14:10:00 +0100" endDate="2026-01-15 14:35:00 +0100" value="2150"><MetadataEntry key="k" value="v"/></Record>',
    // Resting HR on 2026-01-15: average of 57 and 60 -> 59 bpm
    '<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-15 08:00:00 +0100" endDate="2026-01-15 08:00:00 +0100" value="57"/>',
    '<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Roberto&apos;s Apple Watch" startDate="2026-01-15 18:00:00 +0100" endDate="2026-01-15 18:00:00 +0100" value="60"/>',
    // Unrelated record type ignored
    '<Record type="HKQuantityTypeIdentifierHeartRate" sourceName="Apple Watch" startDate="2026-01-15 12:00:00 +0100" endDate="2026-01-15 12:00:00 +0100" value="140"/>',
    '</HealthData>'
  ].join('\n');

  var whole = analytics.parseAppleHealthXml(xml);
  assert.equal(whole.error, '');
  assert.deepEqual(whole.dates, ['2026-01-15']);
  assert.equal(whole.byDate['2026-01-15'].sleep_hours, 7.5);
  assert.equal(whole.byDate['2026-01-15']['item:met_steps'], 6.15);
  assert.equal(whole.byDate['2026-01-15']['item:met_heart'], 59);
  assert.equal(whole.byDate['2026-01-16'], undefined, 'daytime nap excluded');

  // Chunked streaming in tiny 37-char slices splitting mid-tag produces identical output.
  var stream = analytics.createAppleHealthParser();
  for (var i = 0; i < xml.length; i += 37) stream.feed(xml.slice(i, i + 37));
  assert.deepEqual(stream.finish(), whole);

  // Error handling for non-Apple-Health and empty files.
  assert.match(analytics.parseAppleHealthXml('<html>not health</html>').error, /Apple Health/);
  assert.match(analytics.parseAppleHealthXml('<HealthData locale="en_US"></HealthData>').error, /No sleep/);

  // countAppleHealthImport respects hidden items, future dates, missing itemsToAdd, and preserves typed values.
  var cfg = [{ item_id: 'met_heart', name: 'Resting heart rate', block: 'metrics', input_type: 'number', active: false, order: 1 }];
  var coreMap = { '2026-01-15': { date: '2026-01-15', sleep_hours: 8 } };
  var withFuture = Object.assign({ '2026-01-20': { sleep_hours: 7 } }, whole.byDate);
  var preview = analytics.countAppleHealthImport(withFuture, cfg, coreMap, {}, '2026-01-16');
  assert.deepEqual(preview.itemsToAdd, ['met_steps'], 'adds missing met_steps, respects hidden met_heart');
  assert.equal(preview.days, 1);
  assert.equal(preview.heartDays, 0);
  assert.equal(preview.changed, 1, 'steps still change on 2026-01-15');
  assert.equal(preview.kept, 1, 'manually typed sleep 8h is kept');
  assert.equal(preview.toQueue['2026-01-20'], undefined, 'future date skipped');
});

test('Stability missingDays accounts for consecutive-pair requirement even with 14+ scattered mood days', function () {
  // 14 days rated every other day -> 0 consecutive pairs -> need 7 pairs.
  var dates = analytics.listDatesBetween('2026-11-01', '2026-11-28');
  var core = dates.filter(function (_, i) { return i % 2 === 0; }).map(function (d) { return { date: d, mood: 4 }; });
  var maps = analytics.buildMaps(core, []);
  // Last rated day is 2026-11-27, 2026-11-28 is unrated -> rating 2026-11-28 starts pair #1 immediately -> 7 more days needed.
  var openRun = analytics.computeMoodStability(dates, [], maps.coreMap);
  assert.equal(openRun.hasEnoughData, false);
  assert.equal(openRun.missingDays, 7);

  // If two consecutive unrated days end the range (2026-11-29 unrated too), rating today creates 0 pairs -> 8 more days needed.
  var gapRun = analytics.computeMoodStability(dates.concat(['2026-11-29']), [], maps.coreMap);
  assert.equal(gapRun.hasEnoughData, false);
  assert.equal(gapRun.missingDays, 8);
});

test('Unlock roadmap computes exact progress across early days, symptoms-only, and full unlock', function () {
  var habit = { item_id: 'hab_1', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1 };
  var sym = { item_id: 'sym_1', name: 'Headache', block: 'symptoms', input_type: 'scale_0_3', active: true, order: 1 };
  var ref = '2026-12-15';

  // Day 0: sleep-only auto import does not count as check-in day!
  var sleepOnly = analytics.buildMaps([{ date: ref, sleep_hours: 7.5 }], []);
  var r0 = analytics.computeUnlockRoadmap([habit, sym], sleepOnly.coreMap, sleepOnly.logMap, ref);
  assert.equal(r0.loggedDays, 0);
  assert.equal(r0.sleepDays, 1);
  assert.equal(r0.next.id, 'charts');
  assert.equal(r0.next.missing, 3);

  // Day 2: 2 logged days with habit only (no mood yet), with active symptom -> tracksMood becomes true only once mood is logged or no symptom;
  // wait: with active symptom and 0 moodDays, tracksMood is false so impacts tracks symptom days (3 milestones).
  var twoHabits = analytics.buildMaps([], [
    { date: '2026-12-14', item_id: 'hab_1', value: 1 },
    { date: '2026-12-15', item_id: 'hab_1', value: 1 }
  ]);
  var r2sym = analytics.computeUnlockRoadmap([habit, sym], twoHabits.coreMap, twoHabits.logMap, ref);
  assert.equal(r2sym.loggedDays, 2);
  assert.equal(r2sym.tracksMood, false);
  assert.equal(r2sym.totalMilestones, 3);
  assert.equal(r2sym.next.id, 'charts');
  assert.equal(r2sym.next.missing, 1);

  // Day 5 with 5 logged days (habit logged all 5, mood logged on 2) -> charts unlocked, week needs 2, impacts (mood) needs 8.
  var mixedCore = [
    { date: '2026-12-14', mood: 4 },
    { date: '2026-12-15', mood: 5 }
  ];
  var mixedLog = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'].map(function (d) {
    return { date: d, item_id: 'hab_1', value: 1 };
  });
  var m5 = analytics.buildMaps(mixedCore, mixedLog);
  var r5 = analytics.computeUnlockRoadmap([habit, sym], m5.coreMap, m5.logMap, ref);
  assert.equal(r5.loggedDays, 5);
  assert.equal(r5.moodDays, 2);
  assert.equal(r5.tracksMood, true);
  assert.equal(r5.unlockedCount, 1);
  assert.equal(r5.next.id, 'week');
  assert.equal(r5.next.missing, 2);
  assert.equal(r5.milestones[2].id, 'impacts');
  assert.equal(r5.milestones[2].missing, 8);

  // Day 14 consecutive mood -> all 4 milestones unlocked!
  var fullDates = analytics.listDatesBetween('2026-12-02', ref);
  var fullMaps = analytics.buildMaps(fullDates.map(function (d) { return { date: d, mood: 4 }; }), []);
  var r14 = analytics.computeUnlockRoadmap([habit, sym], fullMaps.coreMap, fullMaps.logMap, ref);
  assert.equal(r14.allUnlocked, true);
  assert.equal(r14.unlockedCount, 4);
  assert.equal(r14.next, null);
});

test('Periodic feedback prompt respects milestones, opt-out, snooze, and cooldown', function () {
  assert.deepEqual(
    [0, 9, 10, 29, 30, 59, 60, 119, 120, 209, 210].map(analytics.highestPulseMilestone),
    [0, 0, 10, 10, 30, 30, 60, 60, 120, 120, 210]
  );

  // Eligible at day 10
  assert.deepEqual(
    analytics.computeFeedbackPrompt({ today: '2026-12-20', loggedDays: 10, enabled: true, state: {} }),
    { show: true, milestone: 10 }
  );

  // Opted out -> never shows
  assert.deepEqual(
    analytics.computeFeedbackPrompt({ today: '2026-12-20', loggedDays: 30, enabled: false, state: {} }),
    { show: false, milestone: 0 }
  );

  // Snoozed until 2026-12-27
  assert.deepEqual(
    analytics.computeFeedbackPrompt({ today: '2026-12-26', loggedDays: 12, enabled: true, state: { snoozedUntil: '2026-12-27' } }),
    { show: false, milestone: 0 }
  );
  assert.deepEqual(
    analytics.computeFeedbackPrompt({ today: '2026-12-27', loggedDays: 12, enabled: true, state: { snoozedUntil: '2026-12-27' } }),
    { show: true, milestone: 10 }
  );

  // Answered day 10 on 2026-12-20 -> milestone 10 won't repeat, and milestone 30 waits at least 14 days cooldown
  assert.deepEqual(
    analytics.computeFeedbackPrompt({ today: '2026-12-28', loggedDays: 30, enabled: true, state: { lastMilestone: 10, lastAnsweredDate: '2026-12-20' } }),
    { show: false, milestone: 0 }
  );
  assert.deepEqual(
    analytics.computeFeedbackPrompt({ today: '2027-01-03', loggedDays: 30, enabled: true, state: { lastMilestone: 10, lastAnsweredDate: '2026-12-20' } }),
    { show: true, milestone: 30 }
  );
});

test('unfinishedHabitsOn counts only blank tracked unpaused main habits on check-in days', function () {
  var yest = '2026-12-14';
  var today = '2026-12-15';
  var items = [
    { item_id: 'hab_1', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1 },
    { item_id: 'hab_2', name: 'Walk', block: 'habits', input_type: 'boolean', active: true, order: 2 },
    { item_id: 'hab_3', name: 'Junk', block: 'habits', input_type: 'boolean', active: true, order: 3, polarity: 'negative' },
    { item_id: 'hab_child', name: 'Novel', block: 'habits', input_type: 'boolean', active: true, order: 4, parent_id: 'hab_1' },
    { item_id: 'hab_paused', name: 'Run', block: 'habits', input_type: 'boolean', active: true, order: 5, paused: '2026-12-14/2026-12-14' },
    { item_id: 'hab_future', name: 'New', block: 'habits', input_type: 'boolean', active: true, order: 6, created_at: '2026-12-15T10:00:00.000Z' }
  ];

  // Completely empty yesterday -> 0
  assert.equal(analytics.unfinishedHabitsOn(yest, items, {}, {}), 0);

  // Automatic sleep/steps only -> not a check-in day -> 0
  var autoOnly = analytics.buildMaps([{ date: yest, sleep_hours: 7.5, auto: '{"sleep_hours":7.5}' }], []);
  assert.equal(analytics.unfinishedHabitsOn(yest, items, autoOnly.coreMap, autoOnly.logMap), 0);

  // Partially compiled yesterday (mood + hab_1 = 1): hab_2 and hab_3 are blank (child, paused, and future excluded) -> 2
  var partial = analytics.buildMaps([{ date: yest, mood: 4 }], [{ date: yest, item_id: 'hab_1', value: 1 }]);
  assert.equal(analytics.unfinishedHabitsOn(yest, items, partial.coreMap, partial.logMap), 2);

  // All tracked unpaused habits answered (including -1 on avoid habit) -> 0
  var complete = analytics.buildMaps([{ date: yest, mood: 4 }], [
    { date: yest, item_id: 'hab_1', value: 1 },
    { date: yest, item_id: 'hab_2', value: -1 },
    { date: yest, item_id: 'hab_3', value: -1 }
  ]);
  assert.equal(analytics.unfinishedHabitsOn(yest, items, complete.coreMap, complete.logMap), 0);
  assert.equal(analytics.unfinishedHabitsOn(today, items, complete.coreMap, complete.logMap), 0);
});

test('mergePulseState merges multi-device check-in milestones monotonically', function () {
  // Higher milestone wins; stale snooze from an earlier milestone is discarded
  assert.deepEqual(
    analytics.mergePulseState(
      { lastMilestone: 10, lastAnsweredDate: '2026-12-10', snoozedUntil: '2026-12-25' },
      { lastMilestone: 30, lastAnsweredDate: '2026-12-24', snoozedUntil: '' }
    ),
    { lastMilestone: 30, lastAnsweredDate: '2026-12-24', snoozedUntil: '' }
  );

  // Equal milestone keeps the later snooze
  assert.deepEqual(
    analytics.mergePulseState(
      { lastMilestone: 10, lastAnsweredDate: '2026-12-10', snoozedUntil: '2026-12-20' },
      { lastMilestone: 10, lastAnsweredDate: '2026-12-10', snoozedUntil: '2026-12-27' }
    ),
    { lastMilestone: 10, lastAnsweredDate: '2026-12-10', snoozedUntil: '2026-12-27' }
  );

  // Invalid inputs normalize safely
  assert.deepEqual(
    analytics.mergePulseState(null, { lastMilestone: 'bad', lastAnsweredDate: 'nope' }),
    { lastMilestone: 0, lastAnsweredDate: '', snoozedUntil: '' }
  );
});

test('daysActiveBucket maps logged days counts to privacy brackets', function () {
  assert.equal(analytics.daysActiveBucket(0), '0');
  assert.equal(analytics.daysActiveBucket(-3), '0');
  assert.equal(analytics.daysActiveBucket(1), '1-2');
  assert.equal(analytics.daysActiveBucket(2), '1-2');
  assert.equal(analytics.daysActiveBucket(3), '3-6');
  assert.equal(analytics.daysActiveBucket(6), '3-6');
  assert.equal(analytics.daysActiveBucket(7), '7-29');
  assert.equal(analytics.daysActiveBucket(29), '7-29');
  assert.equal(analytics.daysActiveBucket(30), '30+');
  assert.equal(analytics.daysActiveBucket(180), '30+');
});
