(function (root) {
  'use strict';

  var MONTH_NAMES = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ];

  var WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  var TIMES_OF_DAY = [
    { key: 'morning', label: 'Morning' },
    { key: 'afternoon', label: 'Afternoon' },
    { key: 'evening', label: 'Evening' },
    { key: 'night', label: 'Night' }
  ];

  /**
   * When each symptom of a day was: "sym_a=morning sym_b=night". The older versions kept one moment for the
   * whole day ("morning"), which counts for all its symptoms.
   */
  function symptomTime(core, itemId) {
    var text = String((core && core.symptom_time) || '').trim().toLowerCase();
    var pairs = text.indexOf('=') === -1 ? null : text.split(/\s+/);
    var moment = pairs
      ? pairs.reduce(function (found, p) { return p.indexOf(String(itemId).toLowerCase() + '=') === 0 ? p.split('=')[1] : found; }, '')
      : text;
    return TIMES_OF_DAY.some(function (t) { return t.key === moment; }) ? moment : '';
  }

  /** The text with this moment for this symptom ('' for none), of all those of the day: the others stay as they are. */
  function withSymptomTime(core, itemId, moment, allIds) {
    return allIds.map(function (id) {
      var m = id === itemId ? moment : symptomTime(core, id);
      return m ? id + '=' + m : '';
    }).filter(Boolean).join(' ');
  }

  // Fewer days than this with something, or without it, say little about it.
  var MIN_GROUP = 5;
  // Two groups of that size: below it no link can be clear.
  var MIN_DAYS_FOR_LINKS = 10;

  // Of the links shown as clear, about how many may still be chance.
  var FALSE_LINKS = 0.05;

  /** How likely chance alone is to give a difference of `t` standard errors or more, with few days too (Student's t). */
  function chanceOf(t, free) {
    // The same place on the normal curve (Wallace), then its two tails.
    var z = (8 * free + 1) / (8 * free + 3) * Math.sqrt(free * Math.log(1 + t * t / free));
    var x = z / Math.SQRT2;
    var k = 1 / (1 + x / 2);
    var tail = [1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587, -0.82215223, 0.17087277]
      .reduceRight(function (sum, c) { return (sum + c) * k; }, 0);
    return Math.min(1, k * Math.exp(-x * x - 1.26551223 + tail));
  }

  /** How much each day looks like the one before, 0-1. `values` are distances from their average. */
  function persistence(days, values) {
    var squares = 0;
    var products = 0;
    var pairs = 0;
    for (var i = 0; i < days.length; i++) {
      squares += values[i] * values[i];
      if (i === 0 || days[i].at !== days[i - 1].at + 1) continue;
      products += values[i] * values[i - 1];
      pairs++;
    }
    if (pairs < 5 || squares === 0) return 0;
    var r = products / pairs / (squares / days.length);
    return Math.max(0, Math.min(0.9, r + (1 + 3 * r) / pairs)); // on few days it always comes out too small
  }

  /**
   * The average of a value on the days with something and on those without it, and how likely chance alone is to put
   * them that far apart. A bad week often comes with a habit that is on hold for a week: when both last for days,
   * those days say less than as many days apart, so they count for fewer.
   * @param {Array<{at: number, isWith: boolean, value: number}>} days in order; `at` is dayNumber()
   */
  function compareDays(days) {
    var n = { true: 0, false: 0 };
    var sum = { true: 0, false: 0 };
    days.forEach(function (d) {
      n[d.isWith]++;
      sum[d.isWith] += d.value;
    });
    var out = {
      nWith: n.true, nWithout: n.false, meanWith: sum.true / n.true, meanWithout: sum.false / n.false,
      lowSample: n.true < MIN_GROUP || n.false < MIN_GROUP, chance: 1, isClear: false
    };
    if (n.true === 0 || n.false === 0) return out;
    var share = n.true / days.length;
    var left = days.map(function (d) { return d.value - (d.isWith ? out.meanWith : out.meanWithout); });
    var both = persistence(days, left) * persistence(days, days.map(function (d) { return (d.isWith ? 1 : 0) - share; }));
    var worth = days.length * (1 - both) / (1 + both);
    var squares = left.reduce(function (total, v) { return total + v * v; }, 0);
    // Answers are whole numbers: ten days all the same do not mean that nothing ever varies.
    var spread = Math.max(1 / 12, squares / Math.max(1, days.length - 2));
    var error = Math.sqrt(spread * (1 / n.true + 1 / n.false) * days.length / worth);
    out.chance = chanceOf(Math.abs(out.meanWith - out.meanWithout) / error, Math.max(1, worth - 2));
    return out;
  }

  /**
   * Decides which of these comparisons are clear. Twenty at a time would always show something: the more there are, the
   * further from chance each one has to be (Benjamini and Hochberg), so somebody whose habits change nothing sees a
   * link about once in twenty times, or in ten when good and bad spells last for long.
   */
  function markClear(comparisons) {
    var ranked = comparisons.filter(function (c) { return !c.lowSample; }).sort(function (a, b) { return a.chance - b.chance; });
    var count = 0;
    ranked.forEach(function (c, i) { if (c.chance <= FALSE_LINKS * (i + 1) / ranked.length) count = i + 1; });
    comparisons.forEach(function (c) { c.isClear = ranked.indexOf(c) !== -1 && ranked.indexOf(c) < count; });
  }

  function isDoubtful(factor) {
    return factor.lowSample || !factor.isClear;
  }

  // How far back the values sent by the phone app may go.
  var PHONE_DAYS = 14;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /** Loaded before this file in the page and in Code.gs; required in Node. */
  function Auto() {
    return root.TrackerAuto || require('./auto.js');
  }

  /** Loaded before this file in the page; Code.gs does not need it. */
  function tr(text, params) {
    return (root.TrackerI18n || require('./i18n.js')).tr(text, params);
  }

  function decimal(value) {
    return (root.TrackerI18n || require('./i18n.js')).decimal(value);
  }

  function duration(hours) {
    return (root.TrackerI18n || require('./i18n.js')).duration(hours);
  }

  /** @param {number} m 1-12 */
  function monthName(m) {
    return tr(MONTH_NAMES[m - 1]);
  }

  function monthShort(m) {
    return monthName(m).slice(0, 3);
  }

  /** A number of the log. 0 there is "no answer", so a zero somebody wrote is -1, like a habit not done. null without an answer. */
  function loggedNumber(v) {
    var n = Number(v) || 0;
    return n === 0 ? null : Math.max(0, n);
  }

  /** The way back, for a number typed or '' to clear it. */
  function numberToLog(v) {
    return !hasValue(v) ? 0 : Number(v) === 0 ? -1 : Number(v);
  }

  function hasValue(v) {
    return v !== '' && v !== null && v !== undefined && !(typeof v === 'number' && Number.isNaN(v));
  }

  /**
   * Parses YYYY-MM-DD into a local Date at noon (avoids UTC/DST shifts).
   */
  function parseYMD(str) {
    if (!str || typeof str !== 'string') return null;
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
    if (!match) return null;
    var y = parseInt(match[1], 10);
    var m = parseInt(match[2], 10);
    var d = parseInt(match[3], 10);
    var dt = new Date(y, m - 1, d, 12, 0, 0, 0);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return { y: y, m: m, d: d, date: dt };
  }

  function formatYMD(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  var DAY_END = 3;
  var dayEnd = DAY_END;

  /** The hour of the night, 0 to 6, when a day ends: who goes to bed at one is still logging the day before. */
  function setDayEnd(hour) {
    dayEnd = Number.isInteger(hour) && hour >= 0 && hour <= 6 ? hour : DAY_END;
  }

  function getDayEnd() {
    return dayEnd;
  }

  /** The day a moment belongs to. */
  function dayOf(date) {
    var ymd = formatYMD(date);
    return ymd && date.getHours() < dayEnd ? addDays(ymd, -1) : ymd;
  }

  function todayYMD() {
    return dayOf(new Date());
  }

  function addDays(ymd, delta) {
    var parsed = parseYMD(ymd);
    if (!parsed) return ymd;
    var dt = new Date(parsed.date.getTime());
    dt.setDate(dt.getDate() + delta);
    return formatYMD(dt);
  }

  /** Days one after the other have numbers one after the other. */
  function dayNumber(ymd) {
    return Math.round(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86400000);
  }

  function median(values) {
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length === 0 ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /** Whether that day is above the usual, the median of these days: { limit, test(day) }, or null without values. */
  function aboveUsual(dates, read) {
    var limit = median(dates.map(read).filter(function (v) { return v !== null; }));
    return limit === null ? null : {
      limit: Math.round(limit * 100) / 100,
      test: function (d) {
        var v = read(d);
        return v === null ? null : v > limit;
      }
    };
  }

  function listDatesBetween(startYMD, endYMD) {
    var s = parseYMD(startYMD);
    var e = parseYMD(endYMD);
    if (!s || !e || startYMD > endYMD) return [];
    var out = [];
    var cur = new Date(s.date.getTime());
    var guard = 0;
    while (guard < 5000) {
      var str = formatYMD(cur);
      out.push(str);
      if (str === endYMD) break;
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
    return out;
  }

  function getWeekdayIndexMondayFirst(ymd) {
    var parsed = parseYMD(ymd);
    if (!parsed) return 0;
    var jsDay = parsed.date.getDay();
    return jsDay === 0 ? 6 : jsDay - 1;
  }

  function getWeekMonday(ymd) {
    var idx = getWeekdayIndexMondayFirst(ymd);
    return addDays(ymd, -idx);
  }

  function getMonthBounds(ym) {
    var match = /^(\d{4})-(\d{2})$/.exec(String(ym || '').trim());
    if (!match) {
      var nowYmd = todayYMD();
      return getMonthBounds(nowYmd.slice(0, 7));
    }
    var y = parseInt(match[1], 10);
    var m = parseInt(match[2], 10);
    var lastDay = new Date(y, m, 0, 12, 0, 0, 0).getDate();
    var startDate = y + '-' + pad2(m) + '-01';
    var endDate = y + '-' + pad2(m) + '-' + pad2(lastDay);
    return {
      ym: y + '-' + pad2(m),
      year: y,
      month: m,
      monthName: monthName(m),
      daysInMonth: lastDay,
      startDate: startDate,
      endDate: endDate,
      dates: listDatesBetween(startDate, endDate)
    };
  }

  function shiftMonthYM(ym, deltaMonths) {
    var bounds = getMonthBounds(ym);
    var dt = new Date(bounds.year, bounds.month - 1 + deltaMonths, 1, 12, 0, 0, 0);
    return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1);
  }

  /** For each option that belongs to something in the list: option → its habit or symptom. */
  function parentsOf(configItems) {
    var isThere = {};
    var parents = {};
    (configItems || []).forEach(function (v) { isThere[v.item_id] = true; });
    (configItems || []).forEach(function (v) { if (v.parent_id && isThere[v.parent_id]) parents[v.item_id] = v.parent_id; });
    return parents;
  }

  /**
   * An option means something only on a day with its habit or symptom. One left behind, when that changed on another
   * device or in the widget, must not count, nor make the day look logged. What is saved stays as it is.
   */
  function dropLeftovers(configItems, logMap, detailMap) {
    var parents = parentsOf(configItems);
    Object.keys(logMap).forEach(function (d) {
      Object.keys(logMap[d]).forEach(function (id) {
        if (!parents[id] || Number(logMap[d][parents[id]]) > 0) return;
        delete logMap[d][id];
        if (detailMap[d]) delete detailMap[d][id];
      });
    });
  }

  /** The days by date. With `configItems`, without the options left behind: see dropLeftovers. */
  function buildMaps(dailyCore, dailyLog, configItems) {
    var coreMap = {};
    var logMap = {};
    var detailMap = {};
    var i;

    if (Array.isArray(dailyCore)) {
      for (i = 0; i < dailyCore.length; i++) {
        var c = dailyCore[i];
        if (c && c.date) coreMap[c.date] = c;
      }
    } else if (dailyCore && typeof dailyCore === 'object') {
      coreMap = dailyCore;
    }

    if (Array.isArray(dailyLog)) {
      for (i = 0; i < dailyLog.length; i++) {
        var l = dailyLog[i];
        if (!l || !l.date || !l.item_id) continue;
        if (!logMap[l.date]) logMap[l.date] = {};
        var num = Number(l.value);
        var clean = Number.isNaN(num) ? 0 : num;
        logMap[l.date][l.item_id] = clean;
        if (clean > 0 && l.detail && String(l.detail).trim() !== '') {
          if (!detailMap[l.date]) detailMap[l.date] = {};
          detailMap[l.date][l.item_id] = String(l.detail);
        }
      }
      dropLeftovers(configItems, logMap, detailMap);
    } else if (dailyLog && typeof dailyLog === 'object') {
      logMap = dailyLog;
    }

    return { coreMap: coreMap, logMap: logMap, detailMap: detailMap };
  }

  /** There is at least one value for that day, even just sleep. */
  function isDayCompiled(ymd, coreMap, logMap) {
    var core = coreMap && coreMap[ymd];
    return Boolean(core && hasValue(core.sleep_hours)) || isCheckinDay(ymd, coreMap, logMap);
  }

  /**
   * The user really logged the day. A day with sleep only (for example imported from Fitbit)
   * or with automatic values only does not count: otherwise it would look "symptom-free" and
   * "without habits".
   */
  function isCheckinDay(ymd, coreMap, logMap) {
    var core = coreMap && coreMap[ymd];
    var dayLogs = logMap && logMap[ymd];
    if (core) {
      if (hasValue(core.mood) && Number(core.mood) >= 1) return true;
      if (hasValue(core.screen_hours) && !Auto().isAutomatic(core, dayLogs, 'screen_hours')) return true;
      if (core.note && String(core.note).trim() !== '') return true;
      if (core.symptom_time && String(core.symptom_time).trim() !== '') return true;
      if (core.symptom_context && String(core.symptom_context).trim() !== '') return true;
      if (core.no_symptoms_confirmed === true || core.no_symptoms_confirmed === 'TRUE') return true;
    }
    if (dayLogs) {
      var keys = Object.keys(dayLogs);
      for (var i = 0; i < keys.length; i++) {
        // "Not done" (-1) is an answer too.
        if (Number(dayLogs[keys[i]]) && !Auto().isAutomatic(core, dayLogs, 'item:' + keys[i])) return true;
      }
    }
    return false;
  }

  function isoToLocalYMD(iso) {
    if (!iso) return '';
    if (parseYMD(iso)) return iso;
    return dayOf(new Date(iso));
  }

  /** The pauses of an item, saved as "2026-12-01/2026-12-10 2026-12-20/": the last one is still going on. */
  function parsePauses(text) {
    return String(text || '').split(/\s+/).map(function (part) {
      var ends = part.split('/');
      return { from: ends[0], to: ends[1] || '', isWhole: ends.length === 2 };
    }).filter(function (p) {
      return p.isWhole && Boolean(parseYMD(p.from)) && (p.to === '' || (Boolean(parseYMD(p.to)) && p.to >= p.from));
    }).map(function (p) { return { from: p.from, to: p.to }; });
  }

  /** In order, and those that touch each other as one. */
  function pausesText(pauses) {
    var out = [];
    pauses.slice().sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; }).forEach(function (p) {
      var last = out[out.length - 1];
      if (!last || (last.to && p.from > addDays(last.to, 1))) out.push({ from: p.from, to: p.to });
      else if (last.to && (!p.to || p.to > last.to)) last.to = p.to;
    });
    return out.map(function (p) { return p.from + '/' + p.to; }).join(' ');
  }

  function isInPause(pauses, ymd) {
    return pauses.some(function (p) { return p.from <= ymd && (!p.to || ymd <= p.to); });
  }

  function isPaused(item, ymd) {
    return isInPause(parsePauses(item && item.paused), ymd);
  }

  /** `to` empty: until it is resumed. */
  function addPause(item, from, to) {
    return pausesText(parsePauses(item.paused).concat({ from: from, to: to }));
  }

  /** From that day the item counts again. The pauses before and after it stay. */
  function endPause(item, ymd) {
    return pausesText(parsePauses(item.paused).map(function (p) {
      return p.from <= ymd && (!p.to || ymd <= p.to) ? { from: p.from, to: addDays(ymd, -1) } : p;
    }).filter(function (p) { return !p.to || p.to >= p.from; }));
  }

  /** Days in a row up to that one, which is not over until it has an answer. A pause neither adds to them nor breaks them. */
  function daysInARow(item, ymd, logMap) {
    var pauses = parsePauses(item.paused);
    function valueOn(d) { return Number((logMap[d] && logMap[d][item.item_id]) || 0); }
    var cursor = valueOn(ymd) === 0 ? addDays(ymd, -1) : ymd;
    var run = 0;
    for (var guard = 0; guard < 4000; guard++) {
      if (valueOn(cursor) > 0) run++;
      else if (!isInPause(pauses, cursor)) break;
      cursor = addDays(cursor, -1);
    }
    return run;
  }

  /** The longest series among these days, in order. */
  function longestRow(item, dates, logMap) {
    var pauses = parsePauses(item.paused);
    var best = 0;
    var run = 0;
    var before = '';
    dates.forEach(function (d) {
      if (!(Number((logMap[d] && logMap[d][item.item_id]) || 0) > 0)) return;
      var next = before ? addDays(before, 1) : '';
      while (next && next < d && isInPause(pauses, next)) next = addDays(next, 1);
      run = next === d ? run + 1 : 1;
      if (run > best) best = run;
      before = d;
    });
    return best;
  }

  /** A goal of some days a week, which leaves days of rest. Every day is not one of these. */
  function hasRestDays(item) {
    var goal = Number(item.weekly_goal) || 0;
    return item.block === 'habits' && !isAvoid(item) && goal > 0 && goal < 7;
  }

  /**
   * The week of a goal that begins on that Monday. `done`: the days it was done. `excused`: those not done in a pause, or
   * when the item was not there. `open`: those that still have no answer, from today on.
   */
  function goalWeek(item, monday, today, logMap, wasTracked) {
    var week = { done: 0, excused: 0, open: 0 };
    listDatesBetween(monday, addDays(monday, 6)).forEach(function (d) {
      var value = Number((logMap[d] && logMap[d][item.item_id]) || 0);
      if (value > 0) week.done++;
      else if (!wasTracked(item.item_id, d)) week.excused++;
      else if (value === 0 && d >= today) week.open++;
    });
    return week;
  }

  /**
   * Weeks in a row, from Monday to Sunday, in which a goal of some days a week was kept. The week of today counts once it
   * is reached, and until then breaks nothing; neither does a week whose excused days could have made the difference.
   * The older goals are not stored, so every week is held to the present one. `dates`: those of the log, in order.
   */
  function weeksInARow(item, dates, today, logMap, wasTracked) {
    var goal = Number(item.weekly_goal);
    var row = { current: 0, best: 0 };
    var first = dates.filter(function (d) { return Number((logMap[d] && logMap[d][item.item_id]) || 0) > 0; })[0];
    if (!first) return row;
    var thisMonday = getWeekMonday(today);
    for (var monday = getWeekMonday(first); monday <= thisMonday; monday = addDays(monday, 7)) {
      var week = goalWeek(item, monday, today, logMap, wasTracked);
      if (week.done >= goal) row.current++;
      else if (monday < thisMonday && week.done + week.excused < goal) row.current = 0;
      row.best = Math.max(row.best, row.current);
    }
    return row;
  }

  /**
   * The days a goal of some days a week still needs, 1 to 3, when they are all those left in the week of today and missing
   * one would break the row. Otherwise 0: there is still room, it is reached, it is too late, or it is on pause.
   */
  function goalDaysLeft(item, today, logMap, wasTracked) {
    if (!hasRestDays(item) || isPaused(item, today)) return 0;
    var goal = Number(item.weekly_goal);
    var week = goalWeek(item, getWeekMonday(today), today, logMap, wasTracked);
    var need = goal - week.done;
    return need > 0 && need <= 3 && need === week.open && week.done + week.excused < goal ? need : 0;
  }

  /** The row of a habit to do. `unit` says what it counts: weeks with a goal that leaves days of rest, otherwise days. */
  function habitRow(item, dates, today, logMap, wasTracked) {
    if (hasRestDays(item)) return Object.assign({ unit: 'weeks' }, weeksInARow(item, dates, today, logMap, wasTracked));
    return { unit: 'days', current: daysInARow(item, today, logMap), best: longestRow(item, dates, logMap) };
  }

  /**
   * How much of what the user aims at was reached, 0-100: every day or, with a goal, that many days a week.
   * `good`: the days done or, for a habit to avoid, those without it. `days`: those that say something.
   */
  function reachedPct(item, good, days) {
    if (days <= 0) return 0;
    var goal = Number(item.weekly_goal) || 0;
    if (isAvoid(item)) {
      var allowed = goal * Math.max(1, days / 7);
      return Math.round((days - Math.max(0, days - good - allowed)) / days * 100);
    }
    // Rounded down: a period that cuts a week in two must not take away from a goal that was always reached.
    var wanted = goal ? Math.max(1, Math.floor(days * goal / 7)) : days;
    return Math.min(100, Math.round(good / wanted * 100));
  }

  /** A habit the user wants to leave out: the good answer is ✗. The values mean the same as for the others. */
  function isAvoid(item) {
    return Boolean(item) && item.block === 'habits' && item.polarity === 'negative';
  }

  /** Whether the answer is the one the user hopes for: done, or not done for a habit to avoid. */
  function isGood(item, value) {
    return isAvoid(item) ? Number(value) < 0 : Number(value) > 0;
  }

  /**
   * Days without a habit to avoid: those marked ✗ since the last time it happened. A day without an answer says
   * nothing, so it neither counts nor starts over.
   */
  function daysWithout(itemId, ymd, logMap) {
    var last = '';
    var kept = [];
    Object.keys(logMap || {}).forEach(function (d) {
      var v = Number(logMap[d][itemId]) || 0;
      if (d > ymd || v === 0) return;
      if (v < 0) kept.push(d);
      else if (d > last) last = d;
    });
    return kept.filter(function (d) { return d > last; }).length;
  }

  /** The goal of each day for a number, or null. `atLeast`: false when it is a limit not to go over. */
  function dailyGoal(item) {
    var value = item && item.block === 'metrics' && item.input_type === 'number' ? Number(item.daily_goal) : 0;
    return value > 0 ? { value: value, atLeast: item.polarity === 'positive' } : null;
  }

  /** null without a goal or a value. */
  function meetsGoal(item, value) {
    var goal = dailyGoal(item);
    if (!goal || !hasValue(value) || Number.isNaN(Number(value))) return null;
    return goal.atLeast ? Number(value) >= goal.value : Number(value) <= goal.value;
  }

  /**
   * How settled a habit is, 0-100. Every day moves the score a little: doing it every day takes about a
   * month to reach 80, and a single miss costs a few points instead of starting over like a streak.
   * With a weekly goal, being on track over the last 7 days counts as done. Days with nothing logged
   * leave it as it is.
   */
  function habitStrength(item, dates, refDateYMD, coreMap, logMap, wasTracked) {
    if (isAvoid(item)) return avoidStrength(item, dates, refDateYMD, logMap);
    function done(d) {
      return Number((logMap[d] && logMap[d][item.item_id]) || 0) > 0;
    }
    var goal = Math.min(7, Math.max(0, Number(item.weekly_goal) || 0));
    var keep = Math.pow(0.5, Math.sqrt((goal || 7) / 7) / 13);
    var pauses = parsePauses(item.paused);
    var score = 0;
    var started = false;
    /** Times it was done in the last seven days, without those of a pause. */
    function timesInWeek(d) {
      var times = 0;
      for (var left = 7, guard = 0; left > 0 && guard < 4000; guard++, d = addDays(d, -1)) {
        if (done(d)) times++;
        else if (isInPause(pauses, d)) continue;
        left--;
      }
      return times;
    }
    dates.forEach(function (d) {
      if (d > refDateYMD) return;
      if (done(d)) started = true;
      if (!started || !isCheckinDay(d, coreMap, logMap) || !wasTracked(item.item_id, d)) return;
      if (d === refDateYMD && !done(d)) return; // the day is not over
      var hit = done(d) ? 1 : 0;
      if (goal) hit = Math.min(1, timesInWeek(d) / goal);
      score = score * keep + hit * (1 - keep);
    });
    return Math.round(score * 100);
  }

  /** The same for a habit to avoid: only the days with an answer count. Within the weekly limit, a day it happened is fine. */
  function avoidStrength(item, dates, refDateYMD, logMap) {
    var limit = Math.max(0, Number(item.weekly_goal) || 0);
    var keep = Math.pow(0.5, 1 / 13);
    var score = 0;
    function happened(d) {
      return Number((logMap[d] && logMap[d][item.item_id]) || 0) > 0;
    }
    dates.forEach(function (d) {
      if (d > refDateYMD || !Number((logMap[d] && logMap[d][item.item_id]) || 0)) return;
      var hit = happened(d) ? 0 : 1;
      if (limit) {
        var times = listDatesBetween(addDays(d, -6), d).filter(happened).length;
        hit = times <= limit ? 1 : limit / times;
      }
      score = score * keep + hit * (1 - keep);
    });
    return Math.round(score * 100);
  }

  /** Lower case without accents, so "cafe" finds "Café". */
  function plainText(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  /** Whether a text contains every word of the query, in any order. */
  function hasWords(text, query) {
    var plain = plainText(text);
    return plainText(query).split(/\s+/).every(function (w) { return plain.indexOf(w) !== -1; });
  }

  /** Days whose note contains every word of the query, newest first. */
  function findNotes(dailyCore, query) {
    return dailyCore.filter(function (c) {
      return Boolean(c.note) && String(c.note).trim() !== '' && hasWords(c.note, query);
    }).map(function (c) {
      return { date: c.date, mood: c.mood, note: String(c.note).trim() };
    }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  }

  /** Item text details whose text or item name contains every word of the query, newest first. */
  function findItemDetails(dailyLog, configItems, coreMap, query) {
    var byId = {};
    (configItems || []).forEach(function (v) { byId[v.item_id] = v; });
    return (dailyLog || []).filter(function (l) {
      if (!l || !l.date || !(Number(l.value) > 0) || !l.detail || String(l.detail).trim() === '') return false;
      var item = byId[l.item_id];
      var hay = (item ? item.name + ' ' : '') + String(l.detail);
      return !query || hasWords(hay, query);
    }).map(function (l) {
      var core = (coreMap && coreMap[l.date]) || {};
      var item = byId[l.item_id];
      return {
        date: l.date,
        item_id: l.item_id,
        name: item ? item.name : l.item_id,
        mood: hasValue(core.mood) ? Number(core.mood) : '',
        value: Number(l.value),
        detail: String(l.detail).trim()
      };
    }).sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
  }

  /** Exact average calendar days between consecutive sorted dates, or null with fewer than 2 dates. */
  function averageGapDays(sortedDates) {
    if (!sortedDates || sortedDates.length < 2) return null;
    return (dayNumber(sortedDates[sortedDates.length - 1]) - dayNumber(sortedDates[0])) / (sortedDates.length - 1);
  }

  /** All sorted dates <= ref present in coreMap or logMap. */
  function historyDatesUpTo(ref, coreMap, logMap) {
    var set = {};
    var keys = Object.keys(coreMap || {}).concat(Object.keys(logMap || {}));
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] <= ref && parseYMD(keys[i])) set[keys[i]] = true;
    }
    return Object.keys(set).sort();
  }

  /** Shared date lists for one or many computeItemSummary calls on the same dataset. */
  function summaryContext(dates, refDateYMD, coreMap, logMap) {
    var ref = parseYMD(refDateYMD) ? refDateYMD : todayYMD();
    var periodDates = (dates || []).filter(function (d) { return d <= ref; });
    var weekMon = getWeekMonday(ref);
    var weekSun = addDays(weekMon, 6);
    var weekDates = listDatesBetween(weekMon, weekSun <= ref ? weekSun : ref);
    var allHistDates = historyDatesUpTo(ref, coreMap, logMap);
    var compiledSet = {};
    var compiledAll = [];
    for (var i = 0; i < allHistDates.length; i++) {
      var d = allHistDates[i];
      if (isCheckinDay(d, coreMap, logMap)) {
        compiledSet[d] = true;
        compiledAll.push(d);
      }
    }
    var compiledPeriod = periodDates.filter(function (pd) { return Boolean(compiledSet[pd]); });
    return {
      ref: ref,
      periodDates: periodDates,
      weekDates: weekDates,
      allHistDates: allHistDates,
      compiledPeriod: compiledPeriod,
      compiledAll: compiledAll
    };
  }

  /** Exact Period, This-week, Total, Last-time and Interval statistics for any single item (habit, symptom or metric). */
  function computeItemSummary(item, dates, refDateYMD, coreMap, logMap, wasTracked, sharedCtx) {
    var ctx = sharedCtx || summaryContext(dates, refDateYMD, coreMap, logMap);
    var ref = ctx.ref;
    var periodDates = ctx.periodDates;
    var weekDates = ctx.weekDates;
    var allHistDates = ctx.allHistDates;
    var compiledPeriod = ctx.compiledPeriod;
    var compiledAll = ctx.compiledAll;
    var trackedFn = wasTracked || function () { return true; };

    var avoid = isAvoid(item);
    var isScreen = item.item_id === 'met_screen';
    var isNumber = item.block === 'metrics' && item.input_type === 'number';

    function readMetricNum(d) {
      var val;
      var autoField = '';
      if (isScreen) {
        var core = coreMap && coreMap[d];
        val = core && hasValue(core.screen_hours) && !Number.isNaN(Number(core.screen_hours)) ? Number(core.screen_hours) : null;
        autoField = 'screen_hours';
      } else {
        val = loggedNumber(logMap && logMap[d] ? logMap[d][item.item_id] : undefined);
        if (item.item_id === 'met_steps') autoField = 'item:met_steps';
      }
      if (autoField && d === ref && val !== null && Auto().isAutomatic(coreMap && coreMap[d] || {}, logMap && logMap[d] || {}, autoField)) {
        var goal = dailyGoal(item);
        return goal && goal.atLeast && val >= goal.value ? val : null;
      }
      return val;
    }

    function readRaw(d) {
      if (isScreen) {
        var core = coreMap && coreMap[d];
        return core && hasValue(core.screen_hours) ? Number(core.screen_hours) : 0;
      }
      return Number((logMap && logMap[d] && logMap[d][item.item_id]) || 0);
    }

    function collect(dayList) {
      var count = 0;
      var slips = 0;
      var sum = 0;
      var eventDates = [];
      for (var i = 0; i < dayList.length; i++) {
        var d = dayList[i];
        if (isNumber) {
          var n = readMetricNum(d);
          if (n !== null) {
            count++;
            sum += n;
            eventDates.push(d);
          }
        } else {
          var v = readRaw(d);
          if (avoid) {
            if (v < 0) count++;
            else if (v > 0) {
              slips++;
              sum += v;
              eventDates.push(d);
            }
          } else if (v > 0) {
            count++;
            sum += v;
            eventDates.push(d);
          }
        }
      }
      return {
        count: count,
        slips: slips,
        answered: avoid ? count + slips : count,
        sum: sum,
        avg: (avoid ? slips : count) > 0 ? sum / (avoid ? slips : count) : null,
        eventDates: eventDates
      };
    }

    var per = collect(periodDates);
    var wk = collect(weekDates);
    var tot = collect(allHistDates);

    var periodTracked = avoid ? per.answered
      : isNumber ? per.count
      : compiledPeriod.filter(function (d) { return trackedFn(item.item_id, d); }).length;
    var totalTracked = avoid ? tot.answered
      : isNumber ? tot.count
      : compiledAll.filter(function (d) { return trackedFn(item.item_id, d); }).length;

    var periodPct = isNumber ? (periodDates.length > 0 ? Math.round((per.count / periodDates.length) * 100) : 0)
      : item.block === 'habits' ? reachedPct(item, per.count, periodTracked)
      : periodTracked > 0 ? Math.round((per.count / periodTracked) * 100) : 0;
    var totalPct = isNumber ? (allHistDates.length > 0 ? Math.round((tot.count / allHistDates.length) * 100) : 0)
      : item.block === 'habits' ? reachedPct(item, tot.count, totalTracked)
      : totalTracked > 0 ? Math.round((tot.count / totalTracked) * 100) : 0;

    var lastDate = tot.eventDates.length > 0 ? tot.eventDates[tot.eventDates.length - 1] : '';
    var firstDate = tot.eventDates.length > 0 ? tot.eventDates[0] : '';

    var currentStreak = 0;
    var maxStreak = 0;
    var streakUnit = 'days';
    if (item.block === 'habits') {
      if (avoid) {
        currentStreak = daysWithout(item.item_id, ref, logMap);
        var run = 0;
        allHistDates.forEach(function (d) {
          var v = readRaw(d);
          if (v === 0) return;
          run = v < 0 ? run + 1 : 0;
          if (run > maxStreak) maxStreak = run;
        });
      } else {
        var row = habitRow(item, allHistDates, ref, logMap, trackedFn);
        currentStreak = row.current;
        maxStreak = row.best;
        streakUnit = row.unit;
      }
    }

    return {
      item: item,
      item_id: item.item_id,
      name: item.name,
      block: item.block,
      input_type: item.input_type,
      isAvoid: avoid,
      periodCount: per.count,
      periodSlips: per.slips,
      periodAnswered: per.answered,
      periodTracked: periodTracked,
      periodPct: periodPct,
      periodAvg: per.avg,
      periodSum: per.sum,
      weekCount: wk.count,
      weekSlips: wk.slips,
      weekAnswered: wk.answered,
      weekAvg: wk.avg,
      weekSum: wk.sum,
      totalCount: tot.count,
      totalSlips: tot.slips,
      totalAnswered: tot.answered,
      totalTracked: totalTracked,
      totalPct: totalPct,
      totalAvg: tot.avg,
      totalSum: tot.sum,
      lastDate: lastDate,
      firstDate: firstDate,
      daysSince: lastDate ? dayNumber(ref) - dayNumber(lastDate) : null,
      avgGapDays: averageGapDays(tot.eventDates),
      currentStreak: currentStreak,
      maxStreak: maxStreak,
      streakUnit: streakUnit
    };
  }

  /** Period, week and all-time counts for every main item (habits, symptoms, metrics), with or without goals. */
  function computeItemCounts(dates, refDateYMD, configItems, coreMap, logMap, includeHidden) {
    var wasTracked = buildTrackedTest(configItems, logMap);
    var ctx = summaryContext(dates, refDateYMD, coreMap, logMap);
    var items = getFilteredItems(configItems, { includeHidden: includeHidden, includeChildren: false });
    return items.map(function (item) {
      return computeItemSummary(item, dates, refDateYMD, coreMap, logMap, wasTracked, ctx);
    });
  }

  /**
   * Analytics for an item's details: named child options (count in period / week / total, days since last time, usual
   * interval) and chronological log of entries with tags or text notes. The share of each one, and its mood against that
   * of the others in the period, are on the days with the habit on which it was in the list and some option was chosen.
   */
  function computeItemDetailsReport(itemId, dates, refDateYMD, configItems, coreMap, logMap, detailMap, includeHidden) {
    var byId = {};
    (configItems || []).forEach(function (v) { byId[v.item_id] = v; });
    var parent = byId[itemId];
    if (!parent) return null;

    var ctx = summaryContext(dates, refDateYMD, coreMap, logMap);
    var ref = ctx.ref;
    var wasTracked = buildTrackedTest(configItems, logMap);
    var summary = computeItemSummary(parent, dates, ref, coreMap, logMap, wasTracked, ctx);
    var periodDates = ctx.periodDates;
    var periodSet = {};
    periodDates.forEach(function (d) { periodSet[d] = true; });
    var weekSet = {};
    ctx.weekDates.forEach(function (d) { weekSet[d] = true; });
    var allHistDates = ctx.allHistDates;

    var parentDone = function (d) { return Number((logMap && logMap[d] && logMap[d][itemId]) || 0) > 0; };
    var parentPeriodCount = periodDates.filter(parentDone).length;
    var parentTotalCount = allHistDates.filter(parentDone).length;

    var allKids = getFilteredItems(configItems, { includeHidden: true, includeChildren: true })
      .filter(function (v) { return v.parent_id === itemId; });
    var kids = allKids.filter(function (v) { return includeHidden || v.active; });

    // A day with the habit and none of its options, hidden ones too, says nothing about them: maybe nobody noted it.
    var chosenDates = allHistDates.filter(function (d) {
      return parentDone(d) && allKids.some(function (k) { return Number(logMap[d][k.item_id]) > 0; });
    });

    var children = kids.map(function (kid) {
      var kidDates = [];
      var periodCount = 0;
      var weekCount = 0;
      var shareDays = 0;
      var shareTotalDays = 0;
      var moodDays = [];

      chosenDates.forEach(function (d) {
        // Before it was in the list it could not be chosen: those days were not without it.
        if (!wasTracked(kid.item_id, d)) return;
        var isWith = Number(logMap[d][kid.item_id]) > 0;
        shareTotalDays++;
        if (periodSet[d]) shareDays++;
        var mood = Number((coreMap && coreMap[d] && coreMap[d].mood) || 0);
        if (periodSet[d] && mood >= 1 && mood <= 5) moodDays.push({ at: dayNumber(d), isWith: isWith, value: mood });
        if (!isWith) return;
        kidDates.push(d);
        if (periodSet[d]) periodCount++;
        if (weekSet[d]) weekCount++;
      });

      var lastDate = kidDates.length > 0 ? kidDates[kidDates.length - 1] : '';
      var firstDate = kidDates.length > 0 ? kidDates[0] : '';
      return {
        item: kid,
        item_id: kid.item_id,
        name: kid.name,
        active: kid.active,
        periodCount: periodCount,
        weekCount: weekCount,
        totalCount: kidDates.length,
        shareDays: shareDays,
        shareTotalDays: shareTotalDays,
        shareOfParentPct: shareDays > 0 ? Math.round((periodCount / shareDays) * 100) : null,
        shareOfParentTotalPct: shareTotalDays > 0 ? Math.round((kidDates.length / shareTotalDays) * 100) : null,
        lastDate: lastDate,
        firstDate: firstDate,
        daysSince: lastDate ? dayNumber(ref) - dayNumber(lastDate) : null,
        avgGapDays: averageGapDays(kidDates),
        mood: compareDays(moodDays)
      };
    });
    // Only among themselves: the days are all days with the habit, so what the habit does is on both sides.
    markClear(children.map(function (c) { return c.mood; }));

    var allEntries = [];
    for (var hi = allHistDates.length - 1; hi >= 0; hi--) {
      var hd = allHistDates[hi];
      if (!parentDone(hd)) continue;
      var dayTags = kids.filter(function (k) { return Number(logMap[hd][k.item_id]) > 0; })
        .map(function (k) { return { item_id: k.item_id, name: k.name }; });
      var det = detailMap && detailMap[hd] && detailMap[hd][itemId]
        ? String(detailMap[hd][itemId]).trim()
        : '';
      if (dayTags.length === 0 && !det) continue;
      var hCore = (coreMap && coreMap[hd]) || {};
      allEntries.push({
        date: hd,
        value: Number(logMap[hd][itemId]),
        mood: hasValue(hCore.mood) ? Number(hCore.mood) : null,
        tags: dayTags,
        detail: det,
        inPeriod: Boolean(periodSet[hd])
      });
    }

    return {
      item: parent,
      summary: summary,
      parentPeriodCount: parentPeriodCount,
      parentTotalCount: parentTotalCount,
      children: children,
      entries: allEntries.filter(function (e) { return e.inPeriod; }),
      allEntries: allEntries
    };
  }

  /** The days with something in them, automatic values too. One filled in and emptied again leaves a trace, not a day. */
  function datesWithData(coreMap, logMap) {
    return Object.keys(Object.assign({}, coreMap, logMap)).filter(function (d) {
      var core = coreMap[d] || {};
      var log = logMap[d] || {};
      return isDayCompiled(d, coreMap, logMap) || hasValue(core.screen_hours) || Object.keys(log).some(function (id) { return Number(log[id]); });
    }).sort();
  }

  /** Days logged by hand after `since` (all of them when it is empty). */
  function countCheckinsAfter(since, coreMap, logMap) {
    return Object.keys(Object.assign({}, coreMap, logMap)).filter(function (d) {
      return d > since && isCheckinDay(d, coreMap, logMap);
    }).length;
  }

  /**
   * Returns a function (itemId, ymd) → was the item tracked that day?
   * Before creation, after archiving and in a pause, "missing" means "unknown", not "not done". In a pause a ✗ is too:
   * it may have been put there before knowing that it was one.
   */
  function buildTrackedTest(configItems, logMap) {
    var windows = {};
    (configItems || []).forEach(function (v) {
      windows[v.item_id] = {
        from: isoToLocalYMD(v.created_at),
        to: v.active ? '' : isoToLocalYMD(v.archived_at),
        pauses: parsePauses(v.paused),
        takesNo: v.block !== 'habits' || isAvoid(v)
      };
    });
    Object.keys(logMap || {}).forEach(function (d) {
      Object.keys(logMap[d]).forEach(function (id) {
        var w = windows[id];
        if (!w || !Number(logMap[d][id])) return;
        if (w.from && d < w.from) w.from = d;
        if (w.to && d > w.to) w.to = d;
      });
    });
    function isTracked(itemId, ymd) {
      var w = windows[itemId];
      if (!w) return false;
      if (w.pauses.length > 0 && isInPause(w.pauses, ymd)) {
        var value = Number((logMap && logMap[ymd] && logMap[ymd][itemId]) || 0);
        if (!(w.takesNo ? value : value > 0)) return false;
      }
      return !(w.from && ymd < w.from) && !(w.to && ymd > w.to);
    }
    var parents = parentsOf(configItems);
    return function (itemId, ymd) {
      // An option is asked about only together with its habit or symptom, so it has the same pauses.
      return isTracked(itemId, ymd) && (!parents[itemId] || isTracked(parents[itemId], ymd));
    };
  }

  /** Highest value an item can have: 10 or 3 for intensity scales, 1 for a tick. */
  function scaleMax(item) {
    var type = item ? item.input_type : '';
    return type === 'scale_0_10' ? 10 : type === 'scale_0_3' ? 3 : 1;
  }

  /** Strength of a value in three steps, the same for both scales (a plain tick counts as 2). */
  function scaleLevel(item, value) {
    var v = Number(value) || 0;
    if (v <= 0) return 0;
    var max = scaleMax(item);
    if (max === 1) return 2;
    if (max === 10) return v <= 3 ? 1 : v <= 6 ? 2 : 3;
    return Math.min(3, Math.max(1, Math.round(v)));
  }

  /** Rewrites a logged value when its item moves to or from the 0-10 scale. */
  function convertScaleValue(value, fromType, toType) {
    var v = Number(value) || 0;
    if (v <= 0 || fromType === toType) return v;
    if (toType === 'scale_0_10') {
      if (fromType === 'boolean' && v === 1) return 5;
      return v <= 1 ? 2 : v <= 2 ? 5 : 8;
    }
    return fromType === 'scale_0_10' ? scaleLevel({ input_type: fromType }, v) : v;
  }

  function getFilteredItems(configItems, opts) {
    var options = opts || {};
    var includeHidden = Boolean(options.includeHidden);
    var block = options.block || '';
    var includeChildren = options.includeChildren !== false;
    var list = (configItems || []).filter(function (v) {
      if (!v || !v.item_id) return false;
      if (!includeHidden && !v.active) return false;
      if (block && v.block !== block) return false;
      if (!includeChildren && v.parent_id) return false;
      return true;
    });
    list.sort(function (a, b) {
      var oa = Number(a.order) || 0;
      var ob = Number(b.order) || 0;
      if (oa !== ob) return oa - ob;
      return String(a.item_id).localeCompare(String(b.item_id));
    });
    return list;
  }

  function orderWithChildrenGrouped(items) {
    var byId = {};
    var childrenMap = {};
    var roots = [];
    var i;
    for (i = 0; i < items.length; i++) {
      byId[items[i].item_id] = items[i];
    }
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.parent_id && byId[it.parent_id]) {
        if (!childrenMap[it.parent_id]) childrenMap[it.parent_id] = [];
        childrenMap[it.parent_id].push(it);
      } else {
        roots.push(it);
      }
    }
    var out = [];
    for (i = 0; i < roots.length; i++) {
      var r = roots[i];
      out.push(r);
      var kids = childrenMap[r.item_id];
      if (kids) {
        for (var k = 0; k < kids.length; k++) {
          out.push(kids[k]);
        }
      }
    }
    return out;
  }

  /** 2026-12-23 → "23 Dec 2026", for what leaves the app: there "last 30 days" says nothing. */
  function dayText(ymd) {
    var p = parseYMD(ymd);
    return p ? p.d + ' ' + monthShort(p.m) + ' ' + p.y : ymd;
  }

  /** 1.10.0 is newer than 1.9.2. Anything that is not a version is not newer. */
  function isNewerVersion(one, other) {
    var isVersion = /^\d+(\.\d+){1,3}$/;
    if (!isVersion.test(one) || !isVersion.test(other)) return false;
    var a = one.split('.').map(Number);
    var b = other.split('.').map(Number);
    for (var i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return false;
  }

  /** The period between two days chosen by hand, in any order. */
  function customDateRange(from, to) {
    var startDate = from < to ? from : to;
    var endDate = from < to ? to : from;
    return {
      preset: 'custom',
      startDate: startDate,
      endDate: endDate,
      dates: listDatesBetween(startDate, endDate),
      prevStartDate: '',
      prevEndDate: '',
      prevDates: [],
      label: dayText(startDate) + ' – ' + dayText(endDate)
    };
  }

  function resolveDateRange(preset, refDateYMD, selectedMonthYM, allDataDates) {
    var ref = parseYMD(refDateYMD) ? refDateYMD : todayYMD();
    var startDate;
    var endDate;
    var prevStartDate;
    var prevEndDate;
    var label;

    if (preset === '7d') {
      endDate = ref;
      startDate = addDays(ref, -6);
      prevEndDate = addDays(startDate, -1);
      prevStartDate = addDays(prevEndDate, -6);
      label = tr('Last 7 days');
    } else if (preset === 'month') {
      var mb = getMonthBounds(selectedMonthYM || ref.slice(0, 7));
      var pmb = getMonthBounds(shiftMonthYM(mb.ym, -1));
      startDate = mb.startDate;
      endDate = mb.endDate;
      prevStartDate = pmb.startDate;
      prevEndDate = pmb.endDate;
      label = mb.monthName + ' ' + mb.year;
    } else if (preset === '90d') {
      endDate = ref;
      startDate = addDays(ref, -89);
      prevEndDate = addDays(startDate, -1);
      prevStartDate = addDays(prevEndDate, -89);
      label = tr('Last 90 days');
    } else if (preset === 'year') {
      var y = ref.slice(0, 4);
      var py = String(parseInt(y, 10) - 1);
      startDate = y + '-01-01';
      endDate = y + '-12-31';
      prevStartDate = py + '-01-01';
      prevEndDate = py + '-12-31';
      label = tr('Year {year}', { year: y });
    } else if (preset === 'all') {
      var validDates = (allDataDates || []).filter(function (d) {
        return Boolean(parseYMD(d));
      }).sort();
      startDate = validDates.length > 0 ? validDates[0] : ref;
      endDate = validDates.length > 0 && validDates[validDates.length - 1] > ref
        ? validDates[validDates.length - 1]
        : ref;
      prevStartDate = '';
      prevEndDate = '';
      label = tr('All history');
    } else {
      endDate = ref;
      startDate = addDays(ref, -29);
      prevEndDate = addDays(startDate, -1);
      prevStartDate = addDays(prevEndDate, -29);
      label = tr('Last 30 days');
    }

    return {
      preset: preset || '30d',
      startDate: startDate,
      endDate: endDate,
      dates: listDatesBetween(startDate, endDate),
      prevStartDate: prevStartDate,
      prevEndDate: prevEndDate,
      prevDates: prevStartDate && prevEndDate ? listDatesBetween(prevStartDate, prevEndDate) : [],
      label: label
    };
  }

  function computeMoodTimeline(dates, coreMap, logMap, highlightItemId) {
    var points = [];
    var ratedSum = 0;
    var ratedCount = 0;
    var hiSum = 0;
    var hiCount = 0;
    var nonHiSum = 0;
    var nonHiCount = 0;

    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      var core = coreMap[d];
      var mood = core && hasValue(core.mood) ? Number(core.mood) : null;
      if (mood !== null && (mood < 1 || mood > 5)) mood = null;
      var itemVal = highlightItemId ? Number((logMap[d] && logMap[d][highlightItemId]) || 0) : 0;
      var highlighted = Boolean(highlightItemId && itemVal > 0);
      if (mood !== null) {
        ratedSum += mood;
        ratedCount++;
        if (highlightItemId) {
          if (highlighted) {
            hiSum += mood;
            hiCount++;
          } else {
            nonHiSum += mood;
            nonHiCount++;
          }
        }
      }
      points.push({
        date: d,
        mood: mood,
        itemVal: itemVal,
        highlighted: highlighted
      });
    }

    return {
      points: points,
      ratedCount: ratedCount,
      avgMood: ratedCount > 0 ? ratedSum / ratedCount : null,
      highlightedCount: hiCount,
      avgHighlighted: hiCount > 0 ? hiSum / hiCount : null,
      avgNonHighlighted: nonHiCount > 0 ? nonHiSum / nonHiCount : null,
      hasEnoughData: ratedCount >= 2,
      missingDays: Math.max(0, 2 - ratedCount)
    };
  }

  function computeMoodCounts(dates, coreMap) {
    var counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    var sum = 0;
    var total = 0;
    for (var i = 0; i < dates.length; i++) {
      var core = coreMap[dates[i]];
      if (core && hasValue(core.mood)) {
        var m = Math.round(Number(core.mood));
        if (m >= 1 && m <= 5) {
          counts[m]++;
          sum += m;
          total++;
        }
      }
    }

    var levels = [5, 4, 3, 2, 1].map(function (lvl) {
      var c = counts[lvl];
      return {
        value: lvl,
        count: c,
        pct: total > 0 ? Math.round((c / total) * 100) : 0,
        exactPct: total > 0 ? (c / total) * 100 : 0
      };
    });

    return {
      total: total,
      avgMood: total > 0 ? sum / total : null,
      levels: levels,
      countsByValue: counts,
      hasEnoughData: total >= 1,
      missingDays: Math.max(0, 1 - total)
    };
  }

  /** A weekday or a time of day says something about the others only after a few times. */
  var ENOUGH_TIMES = 3;
  /** A mood is called steady, or up and down, only after two weeks of it. */
  var STABILITY_DAYS = 14;

  /** The one with the highest `valueOf`, or null when two are the same: then none of them stands out. */
  function onlyHighest(list, valueOf) {
    var best = null;
    var isTie = false;
    list.forEach(function (x) {
      var diff = best ? valueOf(x) - valueOf(best) : 1;
      if (Math.abs(diff) < 1e-9) isTie = true;
      else if (diff > 0) {
        best = x;
        isTie = false;
      }
    });
    return isTie ? null : best;
  }

  function computeWeekdayMoods(dates, coreMap) {
    var buckets = WEEKDAY_SHORT.map(function (lbl, idx) {
      return { dowIndex: idx, label: lbl, sum: 0, count: 0, avg: null };
    });
    var ratedCount = 0;

    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      var core = coreMap[d];
      if (core && hasValue(core.mood)) {
        var m = Number(core.mood);
        if (m >= 1 && m <= 5) {
          var dow = getWeekdayIndexMondayFirst(d);
          buckets[dow].sum += m;
          buckets[dow].count++;
          ratedCount++;
        }
      }
    }

    for (var j = 0; j < buckets.length; j++) {
      if (buckets[j].count > 0) buckets[j].avg = buckets[j].sum / buckets[j].count;
    }
    // One good Sunday does not make Sunday the best day.
    var known = buckets.filter(function (b) { return b.count >= ENOUGH_TIMES; });
    var bestDow = known.length < 2 ? null : onlyHighest(known, function (b) { return b.avg; });
    var worstDow = known.length < 2 ? null : onlyHighest(known, function (b) { return -b.avg; });

    return {
      weekdays: buckets,
      bestDow: bestDow,
      worstDow: worstDow,
      isTooEarly: known.length < 2,
      ratedCount: ratedCount,
      hasEnoughData: ratedCount >= 3,
      missingDays: Math.max(0, 3 - ratedCount)
    };
  }

  function calcStabilityOnDates(dates, coreMap) {
    var vals = [];
    var stepDiffSum = 0;
    var stepCount = 0;
    var prevMood = null;
    var canContinueRun = false;
    for (var i = 0; i < dates.length; i++) {
      var core = coreMap[dates[i]];
      var m = core && hasValue(core.mood) ? Number(core.mood) : 0;
      if (m >= 1 && m <= 5) {
        vals.push(m);
        // Only truly consecutive days are compared: a gap is not a swing.
        if (prevMood !== null) {
          stepDiffSum += Math.abs(m - prevMood);
          stepCount++;
        }
        canContinueRun = true;
        prevMood = m;
      } else {
        // An unrated final day (e.g. today still open) can still continue yesterday's run.
        canContinueRun = prevMood !== null && i === dates.length - 1;
        prevMood = null;
      }
    }
    var minPairs = STABILITY_DAYS / 2;
    if (vals.length < STABILITY_DAYS || stepCount < minPairs) {
      var pairsNeeded = stepCount >= minPairs ? 0 : (minPairs - stepCount) + (canContinueRun ? 0 : 1);
      return {
        hasEnoughData: false,
        ratedCount: vals.length,
        missingDays: Math.max(1, STABILITY_DAYS - vals.length, pairsNeeded),
        score: null,
        madStep: null,
        stdDev: null
      };
    }

    var sum = 0;
    for (var k = 0; k < vals.length; k++) sum += vals[k];
    var mean = sum / vals.length;
    var madStep = stepDiffSum / stepCount;
    var sqSum = 0;
    for (k = 0; k < vals.length; k++) {
      sqSum += Math.pow(vals[k] - mean, 2);
    }
    var stdDev = Math.sqrt(sqSum / vals.length);

    var instability = Math.min(1, Math.max(0, 0.65 * (madStep / 2.5) + 0.35 * (stdDev / 1.5)));
    var score = Math.round(100 * (1 - instability));

    return {
      hasEnoughData: true,
      ratedCount: vals.length,
      missingDays: 0,
      score: score,
      madStep: madStep,
      stdDev: stdDev,
      vals: vals
    };
  }

  function computeMoodStability(dates, prevDates, coreMap) {
    var curr = calcStabilityOnDates(dates, coreMap);
    if (!curr.hasEnoughData) {
      return {
        hasEnoughData: false,
        missingDays: curr.missingDays,
        ratedCount: curr.ratedCount,
        score: null,
        bandLabel: '',
        prevScore: null,
        delta: null,
        explanation: dates.length < STABILITY_DAYS
          ? tr('Choose a longer period: it takes at least {n} days with a mood.', { n: STABILITY_DAYS })
          : tr('It takes at least {n} days with a mood, most of them in a row.', { n: STABILITY_DAYS })
      };
    }

    var bandLabel =
      curr.score >= 80
        ? 'Very stable'
        : curr.score >= 60
        ? 'Balanced'
        : curr.score >= 40
        ? 'Variable'
        : 'Up and down';

    var prev = prevDates && prevDates.length > 0 ? calcStabilityOnDates(prevDates, coreMap) : { hasEnoughData: false, score: null };
    var prevScore = prev.hasEnoughData ? prev.score : null;
    var delta = prevScore !== null ? curr.score - prevScore : null;

    var explanation = tr('From one day to the next your mood changes by {step} points out of 5 on average ({n} days). The closer the number is to 100, the steadier it is.', {
      step: decimal(curr.madStep.toFixed(1)),
      n: curr.ratedCount
    });

    return {
      hasEnoughData: true,
      missingDays: 0,
      ratedCount: curr.ratedCount,
      score: curr.score,
      madStep: curr.madStep,
      stdDev: curr.stdDev,
      bandLabel: bandLabel,
      prevScore: prevScore,
      delta: delta,
      vals: curr.vals,
      explanation: explanation
    };
  }

  function computeActivitiesGoalsAndStreaks(dates, refDateYMD, configItems, coreMap, logMap, includeHidden) {
    var ref = parseYMD(refDateYMD) ? refDateYMD : todayYMD();
    var compiledDates = dates.filter(function (d) {
      return isCheckinDay(d, coreMap, logMap);
    });
    var compiledCount = compiledDates.length;
    var wasTracked = buildTrackedTest(configItems, logMap);

    var habits = getFilteredItems(configItems, {
      block: 'habits',
      includeHidden: includeHidden,
      includeChildren: false
    });

    var allHistDates = historyDatesUpTo(ref, coreMap, logMap);

    var weekMon = getWeekMonday(ref);
    var weekSun = addDays(weekMon, 6);
    var weekDates = listDatesBetween(weekMon, weekSun <= ref ? weekSun : ref);

    /** For a habit to avoid `count` and `pct` are the days without it, among those with an answer. */
    function avoided(item) {
      var valueOn = function (d) { return Number((logMap[d] && logMap[d][item.item_id]) || 0); };
      var kept = dates.filter(function (d) { return valueOn(d) < 0; }).length;
      var slips = dates.filter(function (d) { return valueOn(d) > 0; });
      var weekKept = weekDates.filter(function (d) { return valueOn(d) < 0; }).length;
      var weekSlips = weekDates.filter(function (d) { return valueOn(d) > 0; }).length;
      var totalKept = 0;
      var slipDates = [];
      var best = 0;
      var run = 0;
      allHistDates.forEach(function (d) {
        var v = valueOn(d);
        if (v === 0) return;
        if (v < 0) {
          totalKept++;
          run++;
        } else {
          slipDates.push(d);
          run = 0;
        }
        if (run > best) best = run;
      });
      var lastSlip = slipDates.length > 0 ? slipDates[slipDates.length - 1] : '';
      return {
        item: item,
        item_id: item.item_id,
        name: item.name,
        isAvoid: true,
        count: kept,
        slips: slips.length,
        weekCount: weekKept,
        weekSlips: weekSlips,
        weekAnswered: weekKept + weekSlips,
        totalCount: totalKept,
        totalSlips: slipDates.length,
        totalAnswered: totalKept + slipDates.length,
        lastDate: lastSlip,
        daysSince: lastSlip ? dayNumber(ref) - dayNumber(lastSlip) : null,
        avgGapDays: averageGapDays(slipDates),
        pct: reachedPct(item, kept, kept + slips.length),
        avgIntensity: slips.length > 0 ? slips.reduce(function (sum, d) { return sum + valueOn(d); }, 0) / slips.length : 0,
        currentStreak: daysWithout(item.item_id, ref, logMap),
        maxStreak: best,
        streakUnit: 'days',
        strength: habitStrength(item, allHistDates, ref, coreMap, logMap, wasTracked)
      };
    }

    var activities = habits.map(function (item) {
      if (isAvoid(item)) return avoided(item);
      var count = 0;
      var valSum = 0;
      for (var i = 0; i < dates.length; i++) {
        var v = Number((logMap[dates[i]] && logMap[dates[i]][item.item_id]) || 0);
        if (v > 0) {
          count++;
          valSum += v;
        }
      }

      var weekCount = 0;
      for (var wi = 0; wi < weekDates.length; wi++) {
        if (Number((logMap[weekDates[wi]] && logMap[weekDates[wi]][item.item_id]) || 0) > 0) weekCount++;
      }

      var doneDates = [];
      for (var hi = 0; hi < allHistDates.length; hi++) {
        if (Number((logMap[allHistDates[hi]] && logMap[allHistDates[hi]][item.item_id]) || 0) > 0) doneDates.push(allHistDates[hi]);
      }
      var lastDate = doneDates.length > 0 ? doneDates[doneDates.length - 1] : '';

      var trackedCount = compiledDates.filter(function (d) {
        return wasTracked(item.item_id, d);
      }).length;
      var row = habitRow(item, allHistDates, ref, logMap, wasTracked);

      return {
        item: item,
        item_id: item.item_id,
        name: item.name,
        count: count,
        weekCount: weekCount,
        totalCount: doneDates.length,
        lastDate: lastDate,
        daysSince: lastDate ? dayNumber(ref) - dayNumber(lastDate) : null,
        avgGapDays: averageGapDays(doneDates),
        pct: reachedPct(item, count, trackedCount),
        avgIntensity: count > 0 ? valSum / count : 0,
        currentStreak: row.current,
        maxStreak: row.best,
        streakUnit: row.unit,
        strength: habitStrength(item, allHistDates, ref, coreMap, logMap, wasTracked)
      };
    });

    activities.sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return (Number(a.item.order) || 0) - (Number(b.item.order) || 0);
    });

    var goals = [];
    for (var g = 0; g < habits.length; g++) {
      var hb = habits[g];
      var target = Number(hb.weekly_goal);
      if (target > 0 && !isPaused(hb, ref)) {
        var doneWeek = 0;
        for (var w = 0; w < weekDates.length; w++) {
          if (Number((logMap[weekDates[w]] && logMap[weekDates[w]][hb.item_id]) || 0) > 0) {
            doneWeek++;
          }
        }
        goals.push({
          item: hb,
          item_id: hb.item_id,
          name: hb.name,
          isLimit: isAvoid(hb),
          doneThisWeek: doneWeek,
          target: target,
          pct: Math.min(100, Math.round((doneWeek / target) * 100)),
          achieved: isAvoid(hb) ? doneWeek <= target : doneWeek >= target
        });
      }
    }

    var bestGoodMoodStreak = 0;
    var goodRun = 0;
    var prevGoodDate = '';
    for (var m = 0; m < allHistDates.length; m++) {
      var md = allHistDates[m];
      var mCore = coreMap[md];
      var mv = mCore && hasValue(mCore.mood) ? Number(mCore.mood) : 0;
      if (mv >= 4) {
        if (prevGoodDate && addDays(prevGoodDate, 1) === md) {
          goodRun++;
        } else {
          goodRun = 1;
        }
        if (goodRun > bestGoodMoodStreak) bestGoodMoodStreak = goodRun;
        prevGoodDate = md;
      } else {
        goodRun = 0;
      }
    }

    var moodAnchor = ref;
    var refCore = coreMap[ref];
    var refMood = refCore && hasValue(refCore.mood) ? Number(refCore.mood) : 0;
    if (refMood <= 0) {
      moodAnchor = addDays(ref, -1);
    }
    var currentGoodMoodStreak = 0;
    var mCursor = moodAnchor;
    var mGuard = 0;
    while (mGuard < 2000) {
      var cCore = coreMap[mCursor];
      var cmv = cCore && hasValue(cCore.mood) ? Number(cCore.mood) : 0;
      if (cmv >= 4) {
        currentGoodMoodStreak++;
        mCursor = addDays(mCursor, -1);
        mGuard++;
      } else {
        break;
      }
    }

    return {
      compiledCount: compiledCount,
      activities: activities,
      goals: goals,
      weekStart: weekMon,
      weekEnd: addDays(weekMon, 6),
      bestGoodMoodStreak: bestGoodMoodStreak,
      currentGoodMoodStreak: currentGoodMoodStreak
    };
  }

  function computeOftenTogether(dates, selectedMood, configItems, coreMap, logMap, includeHidden) {
    var targetMood = Number(selectedMood);
    var moodDates = dates.filter(function (d) {
      var core = coreMap[d];
      return core && hasValue(core.mood) && Math.round(Number(core.mood)) === targetMood;
    });

    var candidateItems = getFilteredItems(configItems, {
      includeHidden: includeHidden,
      includeChildren: true
    }).filter(function (v) {
      return v.block === 'habits' || v.block === 'symptoms';
    });

    var byId = {};
    (configItems || []).forEach(function (v) { byId[v.item_id] = v; });

    var items = [];
    for (var i = 0; i < candidateItems.length; i++) {
      var item = candidateItems[i];
      var count = 0;
      for (var d = 0; d < moodDates.length; d++) {
        if (Number((logMap[moodDates[d]] && logMap[moodDates[d]][item.item_id]) || 0) > 0) {
          count++;
        }
      }
      if (count > 0) {
        items.push({
          item: item,
          item_id: item.item_id,
          name: item.name,
          parentName: item.parent_id && byId[item.parent_id] ? byId[item.parent_id].name : '',
          block: item.block,
          count: count,
          pct: moodDates.length > 0 ? Math.round((count / moodDates.length) * 100) : 0
        });
      }
    }

    items.sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return (Number(a.item.order) || 0) - (Number(b.item.order) || 0);
    });

    return {
      selectedMood: targetMood,
      totalMoodDays: moodDates.length,
      items: items,
      hasEnoughData: moodDates.length >= ENOUGH_TIMES,
      missingDays: Math.max(0, ENOUGH_TIMES - moodDates.length)
    };
  }

  /**
   * What goes with better and worse days. All the factors are always compared, also when only one kind is asked for:
   * otherwise the same link would be clear or not depending on the filter.
   */
  function computeImpacts(params) {
    var p = params || {};
    var dates = p.dates || [];
    var factorCategory = p.factorCategory || 'all';
    var outcomeTarget = p.outcomeTarget || 'mood';
    var lagDays = p.lagDays === 1 ? 1 : 0;
    var configItems = p.configItems || [];
    var coreMap = p.coreMap || {};
    var logMap = p.logMap || {};
    var includeHidden = Boolean(p.includeHidden);
    var today = p.today || todayYMD();
    var wasTracked = buildTrackedTest(configItems, logMap);

    function itemPredicate(itemId) {
      return function (d) {
        if (!isCheckinDay(d, coreMap, logMap) || !wasTracked(itemId, d)) return null;
        var v = Number((logMap[d] && logMap[d][itemId]) || 0);
        // No answer is not "avoided": it may have happened.
        return v === 0 && isAvoid(byId[itemId]) ? null : v > 0;
      };
    }

    var byId = {};
    for (var idx = 0; idx < configItems.length; idx++) {
      byId[configItems[idx].item_id] = configItems[idx];
    }

    var symptomItemsForIndex = getFilteredItems(configItems, {
      block: 'symptoms',
      includeHidden: includeHidden,
      includeChildren: false
    });

    var higherIsBetter = outcomeTarget === 'mood';
    var maxScale = 5;
    var targetItem = null;
    var outcomeLabel = tr('Mood (1–5)');

    if (outcomeTarget === 'symptom_index') {
      higherIsBetter = false;
      maxScale = Math.max(3, symptomItemsForIndex.length * 1.5);
      outcomeLabel = tr('All symptoms together');
    } else if (outcomeTarget !== 'mood') {
      targetItem = byId[outcomeTarget] || null;
      higherIsBetter = targetItem ? targetItem.polarity === 'positive' : false;
      maxScale = scaleMax(targetItem);
      outcomeLabel = targetItem ? targetItem.name : outcomeTarget;
    }

    function readOutcome(dOut) {
      if (outcomeTarget === 'mood') {
        var core = coreMap[dOut];
        if (!core || !hasValue(core.mood)) return null;
        var mv = Number(core.mood);
        return mv >= 1 && mv <= 5 ? mv : null;
      }
      if (!isCheckinDay(dOut, coreMap, logMap)) return null;
      if (outcomeTarget === 'symptom_index') {
        var sum = 0;
        var trackedCount = 0;
        for (var si = 0; si < symptomItemsForIndex.length; si++) {
          var symItem = symptomItemsForIndex[si];
          if (!wasTracked(symItem.item_id, dOut)) continue;
          trackedCount++;
          var symVal = Number((logMap[dOut] && logMap[dOut][symItem.item_id]) || 0);
          // Both scales weigh the same in the index.
          sum += symItem.input_type === 'scale_0_10' ? symVal * 0.3 : Math.min(scaleMax(symItem), symVal);
        }
        return trackedCount === 0 ? null : sum * (symptomItemsForIndex.length / trackedCount);
      }
      if (!wasTracked(outcomeTarget, dOut)) return null;
      var raw = Number((logMap[dOut] && logMap[dOut][outcomeTarget]) || 0);
      return Math.min(maxScale, raw);
    }

    var predictors = [];

    // Not the options, of habits or of symptoms: they are there only with what they belong to, so against all the other
    // days they would take the credit, or the blame, of that. Among themselves they are in computeItemDetailsReport.
    getFilteredItems(configItems, { block: 'habits', includeHidden: includeHidden, includeChildren: false }).forEach(function (item) {
      predictors.push({
        id: item.item_id,
        label: item.name,
        category: 'habits',
        evalDay: itemPredicate(item.item_id)
      });
    });

    // On the same day the symptoms are what the total is made of.
    if (!(lagDays === 0 && outcomeTarget === 'symptom_index')) {
      var symItems = getFilteredItems(configItems, {
        block: 'symptoms',
        includeHidden: includeHidden,
        includeChildren: false
      });
      symItems.forEach(function (item) {
        // A detail is there only with its symptom: that is not a discovery.
        if (lagDays === 0 && (item.item_id === outcomeTarget || (targetItem && targetItem.parent_id === item.item_id))) return;
        predictors.push({
          id: item.item_id,
          label: item.name,
          category: 'symptoms',
          evalDay: itemPredicate(item.item_id)
        });
      });
    }

    [
      { id: 'sleep_lt_6', label: tr('Sleep') + ' < 6h', test: function (h) { return h < 6; } },
      { id: 'sleep_6_7', label: tr('Sleep') + ' 6–7h', test: function (h) { return h >= 6 && h < 7; } },
      { id: 'sleep_7_8', label: tr('Sleep') + ' 7–8h', test: function (h) { return h >= 7 && h <= 8; } },
      { id: 'sleep_gt_8', label: tr('Sleep') + ' > 8h', test: function (h) { return h > 8; } }
    ].forEach(function (sb) {
      predictors.push({
        id: sb.id,
        label: sb.label,
        category: 'sleep',
        evalDay: function (d) {
          var hours = coreNumber(d, 'sleep_hours');
          return hours === null ? null : sb.test(hours);
        }
      });
    });

    function coreNumber(d, field) {
      var core = coreMap[d];
      return core && hasValue(core[field]) && !Number.isNaN(Number(core[field])) ? Number(core[field]) : null;
    }

    /** A number: the days above the usual for this person against the others. */
    function addNumber(id, category, name, read, show) {
      var above = aboveUsual(dates, read);
      if (above) predictors.push({ id: id, label: name + ' > ' + show(above.limit), category: category, evalDay: above.test });
    }

    getFilteredItems(configItems, { block: 'metrics', includeHidden: includeHidden })
      .filter(function (item) { return item.item_id !== 'met_screen'; })
      .forEach(function (item) {
        if (item.input_type === 'number') {
          addNumber(item.item_id, 'metrics', item.name, function (d) {
            if (item.item_id === 'met_steps' && d === today && Auto().isAutomatic(coreMap[d], logMap[d], 'item:met_steps')) return null;
            return loggedNumber((logMap[d] || {})[item.item_id]);
          }, decimal);
          return;
        }
        predictors.push({ id: item.item_id, label: item.name, category: 'metrics', evalDay: itemPredicate(item.item_id) });
      });

    var screenCfg = byId['met_screen'];
    if (screenCfg && (screenCfg.active || includeHidden)) {
      var readScreen = function (d) {
        if (d === today && Auto().isAutomatic(coreMap[d], logMap[d], 'screen_hours')) return null;
        return coreNumber(d, 'screen_hours');
      };
      if (screenCfg.input_type === 'boolean') {
        predictors.push({
          id: 'screen_bool_yes',
          label: screenCfg.name + ': ' + tr('Yes'),
          category: 'screen_hours',
          evalDay: function (d) { return readScreen(d) === null ? null : readScreen(d) > 0; }
        });
      } else {
        addNumber('screen_high', 'screen_hours', screenCfg.name, readScreen, duration);
      }
    }

    var outcomes = dates.map(function (d) { return readOutcome(lagDays === 1 ? addDays(d, 1) : d); });
    var evaluatedOutcomeDays = outcomes.filter(function (v) { return v !== null; }).length;
    var numbers = dates.map(dayNumber);
    // From the worst to the best the outcome can be: the length of the bars.
    var range = outcomeTarget === 'mood' ? 4 : maxScale;

    var results = [];
    predictors.forEach(function (pred) {
      var days = [];
      dates.forEach(function (d, i) {
        var isWith = outcomes[i] === null ? null : pred.evalDay(d);
        if (isWith !== null) days.push({ at: numbers[i], isWith: isWith, value: outcomes[i] });
      });
      var found = compareDays(days);
      if (found.nWith === 0 || found.nWithout === 0) return;
      var deltaAbs = found.meanWith - found.meanWithout;
      results.push(Object.assign({ id: pred.id, label: pred.label, category: pred.category }, found, {
        deltaAbs: deltaAbs,
        effect: (higherIsBetter ? 1 : -1) * deltaAbs / range, // -1 to 1, above zero when it goes better
        isImprovement: Math.abs(deltaAbs) < 0.005 ? null : higherIsBetter ? deltaAbs > 0 : deltaAbs < 0
      }));
    });
    markClear(results);

    // Comparisons with little data go last: the most extreme, but also the least reliable.
    results = results.filter(function (f) { return factorCategory === 'all' || f.category === factorCategory; }).sort(function (a, b) {
      if (isDoubtful(a) !== isDoubtful(b)) return isDoubtful(a) ? 1 : -1;
      return Math.abs(b.effect) - Math.abs(a.effect);
    });

    return {
      outcomeTarget: outcomeTarget,
      outcomeLabel: outcomeLabel,
      higherIsBetter: higherIsBetter,
      lagDays: lagDays,
      totalEvaluatedDays: evaluatedOutcomeDays,
      hasEnoughData: evaluatedOutcomeDays >= MIN_DAYS_FOR_LINKS,
      missingDays: Math.max(0, MIN_DAYS_FOR_LINKS - evaluatedOutcomeDays),
      factors: results
    };
  }

  function avgMetricOnDates(dates, coreMap, field) {
    var sum = 0;
    var count = 0;
    for (var i = 0; i < dates.length; i++) {
      var core = coreMap[dates[i]];
      if (core && hasValue(core[field])) {
        var n = Number(core[field]);
        if (!Number.isNaN(n)) {
          if (field === 'mood' && (n < 1 || n > 5)) continue;
          sum += n;
          count++;
        }
      }
    }
    return { avg: count > 0 ? sum / count : null, count: count };
  }

  function computeWeeklyReport(weekMondayYMD, configItems, coreMap, logMap, includeHidden, today) {
    var monday = getWeekMonday(weekMondayYMD || todayYMD());
    var sunday = addDays(monday, 6);
    var weekDates = listDatesBetween(monday, sunday);
    var prevDates = listDatesBetween(addDays(monday, -7), addDays(monday, -1));

    var moodCurr = avgMetricOnDates(weekDates, coreMap, 'mood');
    var moodPrev = avgMetricOnDates(prevDates, coreMap, 'mood');
    var sleepCurr = avgMetricOnDates(weekDates, coreMap, 'sleep_hours');
    var sleepPrev = avgMetricOnDates(prevDates, coreMap, 'sleep_hours');

    var habits = getFilteredItems(configItems, {
      block: 'habits',
      includeHidden: includeHidden,
      includeChildren: false
    });
    var symptoms = getFilteredItems(configItems, {
      block: 'symptoms',
      includeHidden: includeHidden,
      includeChildren: false
    });
    var metrics = getFilteredItems(configItems, {
      block: 'metrics',
      includeHidden: includeHidden,
      includeChildren: false
    });

    var compiledDays = 0;
    var symptomFreeDays = 0;
    var daysWithSymptoms = 0;

    for (var d = 0; d < weekDates.length; d++) {
      var dt = weekDates[d];
      if (!isCheckinDay(dt, coreMap, logMap)) continue;
      compiledDays++;
      var hasSym = false;
      for (var s = 0; s < symptoms.length; s++) {
        if (Number((logMap[dt] && logMap[dt][symptoms[s].item_id]) || 0) > 0) {
          hasSym = true;
          break;
        }
      }
      if (hasSym) daysWithSymptoms++;
      else symptomFreeDays++;
    }

    var avoided = habits.filter(isAvoid).map(function (h) {
      var values = weekDates.map(function (d) { return Number((logMap[d] && logMap[d][h.item_id]) || 0); });
      var kept = values.filter(function (v) { return v < 0; }).length;
      return { item_id: h.item_id, name: h.name, count: kept, answered: kept + values.filter(function (v) { return v > 0; }).length };
    }).filter(function (x) { return x.answered > 0; });

    var habitCounts = habits.filter(function (h) { return !isAvoid(h); }).map(function (h) {
      var c = 0;
      for (var i = 0; i < weekDates.length; i++) {
        if (Number((logMap[weekDates[i]] && logMap[weekDates[i]][h.item_id]) || 0) > 0) c++;
      }
      return { item_id: h.item_id, name: h.name, count: c };
    }).filter(function (x) { return x.count > 0; })
      .sort(function (a, b) { return b.count - a.count; });

    var symCounts = symptoms.map(function (s) {
      var c = 0;
      var sum = 0;
      for (var i = 0; i < weekDates.length; i++) {
        var v = Number((logMap[weekDates[i]] && logMap[weekDates[i]][s.item_id]) || 0);
        if (v > 0) {
          c++;
          sum += v;
        }
      }
      return { item_id: s.item_id, name: s.name, count: c, avgIntensity: c > 0 ? sum / c : 0, scaleMax: scaleMax(s) };
    }).filter(function (x) { return x.count > 0; })
      .sort(function (a, b) { return b.count - a.count || b.avgIntensity / b.scaleMax - a.avgIntensity / a.scaleMax; });

    var allHabits = habits.map(function (h) {
      var avoid = isAvoid(h);
      var done = 0;
      var kept = 0;
      for (var i = 0; i < weekDates.length; i++) {
        var v = Number((logMap[weekDates[i]] && logMap[weekDates[i]][h.item_id]) || 0);
        if (v > 0) done++;
        else if (v < 0) kept++;
      }
      return {
        item_id: h.item_id,
        name: h.name,
        isAvoid: avoid,
        count: avoid ? kept : done,
        slips: avoid ? done : 0,
        answered: avoid ? kept + done : done,
        goal: Number(h.weekly_goal) || 0
      };
    });

    var allSymptoms = symptoms.map(function (s) {
      var c = 0;
      var sum = 0;
      for (var i = 0; i < weekDates.length; i++) {
        var v = Number((logMap[weekDates[i]] && logMap[weekDates[i]][s.item_id]) || 0);
        if (v > 0) {
          c++;
          sum += v;
        }
      }
      return { item_id: s.item_id, name: s.name, count: c, avgIntensity: c > 0 ? sum / c : 0, scaleMax: scaleMax(s) };
    });

    var allMetrics = metrics.map(function (m) {
      var isScreen = m.item_id === 'met_screen';
      var isNum = m.input_type === 'number';
      var c = 0;
      var sum = 0;
      for (var i = 0; i < weekDates.length; i++) {
        var wd = weekDates[i];
        if (isScreen) {
          var core = coreMap[wd];
          var sv = core && hasValue(core.screen_hours) && !Number.isNaN(Number(core.screen_hours)) ? Number(core.screen_hours) : null;
          if (isNum && today && wd === today && sv !== null && Auto().isAutomatic(core || {}, logMap[wd] || {}, 'screen_hours')) {
            var sGoal = dailyGoal(m);
            if (!(sGoal && sGoal.atLeast && sv >= sGoal.value)) sv = null;
          }
          if (isNum ? sv !== null : (sv !== null && sv > 0)) {
            c++;
            sum += sv;
          }
        } else if (isNum) {
          var nv = loggedNumber((logMap[wd] || {})[m.item_id]);
          if (m.item_id === 'met_steps' && today && wd === today && nv !== null && Auto().isAutomatic(coreMap[wd] || {}, logMap[wd] || {}, 'item:met_steps')) {
            var stGoal = dailyGoal(m);
            if (!(stGoal && stGoal.atLeast && nv >= stGoal.value)) nv = null;
          }
          if (nv !== null) {
            c++;
            sum += nv;
          }
        } else if (Number((logMap[wd] || {})[m.item_id] || 0) > 0) {
          c++;
        }
      }
      return {
        item_id: m.item_id,
        name: m.name,
        input_type: m.input_type,
        unit: isScreen && isNum ? 'h' : '',
        count: c,
        avg: isNum && c > 0 ? sum / c : null
      };
    });

    return {
      weekStart: monday,
      weekEnd: sunday,
      compiledDays: compiledDays,
      avgMood: moodCurr.avg,
      prevAvgMood: moodPrev.avg,
      deltaMood: moodCurr.avg !== null && moodPrev.avg !== null ? moodCurr.avg - moodPrev.avg : null,
      avgSleep: sleepCurr.avg,
      prevAvgSleep: sleepPrev.avg,
      deltaSleep: sleepCurr.avg !== null && sleepPrev.avg !== null ? sleepCurr.avg - sleepPrev.avg : null,
      topHabits: habitCounts.slice(0, 3),
      avoided: avoided,
      tracksSymptoms: symptoms.length > 0,
      symptomFreeDays: symptomFreeDays,
      daysWithSymptoms: daysWithSymptoms,
      topSymptoms: symCounts.slice(0, 3),
      allHabits: allHabits,
      allSymptoms: allSymptoms,
      allMetrics: allMetrics,
      hasEnoughData: compiledDays >= 2,
      missingDays: Math.max(0, 2 - compiledDays)
    };
  }

  function computeSymptomsReport(dates, configItems, coreMap, logMap, includeHidden, today) {
    var allSymptoms = orderWithChildrenGrouped(
      getFilteredItems(configItems, {
        block: 'symptoms',
        includeHidden: includeHidden,
        includeChildren: true
      })
    );
    var mainSymptoms = allSymptoms.filter(function (s) { return !s.parent_id; });

    var compiledDates = dates.filter(function (d) {
      return isCheckinDay(d, coreMap, logMap);
    });

    var wasTracked = buildTrackedTest(configItems, logMap);
    var symptomFreeDays = 0;
    var confirmedNoneDays = 0;

    for (var i = 0; i < compiledDates.length; i++) {
      var dt = compiledDates[i];
      var core = coreMap[dt];
      if (core && (core.no_symptoms_confirmed === true || core.no_symptoms_confirmed === 'TRUE')) {
        confirmedNoneDays++;
      }
      var any = false;
      for (var m = 0; m < mainSymptoms.length; m++) {
        if (Number((logMap[dt] && logMap[dt][mainSymptoms[m].item_id]) || 0) > 0) {
          any = true;
          break;
        }
      }
      if (!any) symptomFreeDays++;
    }

    var ref = parseYMD(today) ? today : (dates.length > 0 && parseYMD(dates[dates.length - 1]) ? dates[dates.length - 1] : todayYMD());
    var weekMon = getWeekMonday(ref);
    var weekSun = addDays(weekMon, 6);
    var weekDates = listDatesBetween(weekMon, weekSun <= ref ? weekSun : ref);
    var allHistDates = historyDatesUpTo(ref, coreMap, logMap);

    var breakdown = allSymptoms.map(function (sym) {
      var count = 0;
      var sum = 0;
      var maxVal = 0;
      var series = [];
      for (var di = 0; di < dates.length; di++) {
        var d = dates[di];
        var v = Number((logMap[d] && logMap[d][sym.item_id]) || 0);
        if (v > 0) {
          count++;
          sum += v;
          if (v > maxVal) maxVal = v;
        }
        series.push({
          date: d,
          value: isCheckinDay(d, coreMap, logMap) && wasTracked(sym.item_id, d) ? v : null
        });
      }
      var weekCount = 0;
      for (var wi = 0; wi < weekDates.length; wi++) {
        if (Number((logMap[weekDates[wi]] && logMap[weekDates[wi]][sym.item_id]) || 0) > 0) weekCount++;
      }
      var totalDates = [];
      for (var hi = 0; hi < allHistDates.length; hi++) {
        if (Number((logMap[allHistDates[hi]] && logMap[allHistDates[hi]][sym.item_id]) || 0) > 0) totalDates.push(allHistDates[hi]);
      }
      var lastDate = totalDates.length > 0 ? totalDates[totalDates.length - 1] : '';
      var trackedCount = series.filter(function (s) { return s.value !== null; }).length;
      return {
        item: sym,
        item_id: sym.item_id,
        name: sym.name,
        parent_id: sym.parent_id || '',
        daysCount: count,
        weekCount: weekCount,
        totalCount: totalDates.length,
        lastDate: lastDate,
        daysSince: lastDate ? dayNumber(ref) - dayNumber(lastDate) : null,
        pct: trackedCount > 0 ? Math.round((count / trackedCount) * 100) : 0,
        avgIntensity: count > 0 ? sum / count : 0,
        maxIntensity: maxVal,
        series: series
      };
    });

    var topFactors = computeImpacts({
      dates: dates, factorCategory: 'all', outcomeTarget: 'symptom_index', lagDays: 0,
      configItems: configItems, coreMap: coreMap, logMap: logMap, includeHidden: includeHidden, today: today
    }).factors.filter(function (f) { return f.isClear && f.isImprovement !== null && f.category !== 'metrics'; });

    return {
      compiledCount: compiledDates.length,
      symptomFreeDays: symptomFreeDays,
      symptomFreePct: compiledDates.length > 0 ? Math.round((symptomFreeDays / compiledDates.length) * 100) : 0,
      confirmedNoneDays: confirmedNoneDays,
      breakdown: breakdown,
      topFactors: topFactors.slice(0, 6),
      hasEnoughData: compiledDates.length >= 2,
      missingDays: Math.max(0, 2 - compiledDates.length)
    };
  }

  function computeSleepReport(dates, configItems, coreMap, logMap, includeHidden) {
    var mainSymptoms = getFilteredItems(configItems, { block: 'symptoms', includeHidden: Boolean(includeHidden), includeChildren: false });
    var sleepValues = [];
    var series = [];
    var minSleep = null;
    var maxSleep = null;
    var sumSleep = 0;

    var bucketDefs = [
      { key: 'lt6', label: '< 6h', test: function (h) { return h < 6; } },
      { key: '6_7', label: '6–7h', test: function (h) { return h >= 6 && h < 7; } },
      { key: '7_8', label: '7–8h', test: function (h) { return h >= 7 && h <= 8; } },
      { key: 'gt8', label: '> 8h', test: function (h) { return h > 8; } }
    ];

    var buckets = bucketDefs.map(function (b) {
      return {
        key: b.key,
        label: b.label,
        test: b.test,
        nights: 0,
        moodSameSum: 0,
        moodSameCount: 0,
        moodNextSum: 0,
        moodNextCount: 0,
        compiledForSym: 0,
        symptomDays: 0
      };
    });

    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      var core = coreMap[d];
      var hrs = core && hasValue(core.sleep_hours) ? Number(core.sleep_hours) : null;
      if (hrs !== null && Number.isNaN(hrs)) hrs = null;

      series.push({
        date: d,
        hours: hrs,
        source: core ? core.sleep_source || 'manual' : 'manual'
      });

      if (hrs === null) continue;
      sleepValues.push(hrs);
      sumSleep += hrs;
      if (minSleep === null || hrs < minSleep) minSleep = hrs;
      if (maxSleep === null || hrs > maxSleep) maxSleep = hrs;

      for (var bi = 0; bi < buckets.length; bi++) {
        if (buckets[bi].test(hrs)) {
          var b = buckets[bi];
          b.nights++;
          if (core && hasValue(core.mood)) {
            var mv = Number(core.mood);
            if (mv >= 1 && mv <= 5) {
              b.moodSameSum += mv;
              b.moodSameCount++;
            }
          }
          var nextD = addDays(d, 1);
          var nextCore = coreMap[nextD];
          if (nextCore && hasValue(nextCore.mood)) {
            var nmv = Number(nextCore.mood);
            if (nmv >= 1 && nmv <= 5) {
              b.moodNextSum += nmv;
              b.moodNextCount++;
            }
          }
          if (isCheckinDay(d, coreMap, logMap)) {
            b.compiledForSym++;
            var dayLog = logMap[d] || {};
            if (mainSymptoms.some(function (s) { return Number(dayLog[s.item_id] || 0) > 0; })) b.symptomDays++;
          }
          break;
        }
      }
    }

    var formattedBuckets = buckets.map(function (b) {
      return {
        key: b.key,
        label: b.label,
        nights: b.nights,
        avgMoodSameDay: b.moodSameCount > 0 ? b.moodSameSum / b.moodSameCount : null,
        avgMoodNextDay: b.moodNextCount > 0 ? b.moodNextSum / b.moodNextCount : null,
        symptomPct: b.compiledForSym > 0 ? Math.round((b.symptomDays / b.compiledForSym) * 100) : null
      };
    });

    return {
      count: sleepValues.length,
      avgSleep: sleepValues.length > 0 ? sumSleep / sleepValues.length : null,
      minSleep: minSleep,
      maxSleep: maxSleep,
      series: series,
      buckets: formattedBuckets,
      hasEnoughData: sleepValues.length >= 3,
      missingDays: Math.max(0, 3 - sleepValues.length)
    };
  }

  /** Month by month and overall averages of the days that have a value. */
  function averageByMonth(values) {
    var months = {};
    values.forEach(function (v) {
      var ym = v.date.slice(0, 7);
      if (!months[ym]) months[ym] = { sum: 0, count: 0 };
      months[ym].sum += v.value;
      months[ym].count++;
    });
    var out = {};
    Object.keys(months).forEach(function (ym) { out[ym] = { avg: months[ym].sum / months[ym].count, count: months[ym].count }; });
    return out;
  }

  /**
   * Trend and averages of everything measured with a number: sleep, screen time and the items of the
   * Numbers block, whether typed or filled in by the phone. `prevAvg` is the period before.
   * @returns {{rows: Array, months: Array<string>}} months from the oldest, only those with some value
   */
  function computeNumbersReport(dates, prevDates, configItems, coreMap, logMap, includeHidden, today) {
    today = today || todayYMD();

    /**
     * Steps and screen time that arrive by themselves are still growing today: they would pull the averages
     * down. They count when they already reach a goal of at least so much.
     */
    function untilNow(field, item, read) {
      return function (d) {
        var v = read(d);
        if (d !== today || v === null || !Auto().isAutomatic(coreMap[d] || {}, logMap[d] || {}, field)) return v;
        var goal = dailyGoal(item);
        return goal && goal.atLeast && v >= goal.value ? v : null;
      };
    }
    function fromCore(field) {
      return function (d) {
        var core = coreMap[d];
        return core && hasValue(core[field]) && !Number.isNaN(Number(core[field])) ? Number(core[field]) : null;
      };
    }
    function fromLog(id) {
      return function (d) {
        return loggedNumber((logMap[d] || {})[id]);
      };
    }
    function valuesOn(days, read) {
      return days.map(function (d) { return { date: d, value: read(d) }; }).filter(function (v) { return v.value !== null; });
    }
    function mean(values) {
      return values.length > 0 ? values.reduce(function (sum, v) { return sum + v.value; }, 0) / values.length : null;
    }

    var sources = [
      { id: 'mood', name: tr('Mood'), unit: '', read: fromCore('mood') },
      { id: 'sleep', name: tr('Sleep'), unit: 'h', read: fromCore('sleep_hours') }
    ];
    getFilteredItems(configItems, { block: 'metrics', includeHidden: includeHidden }).forEach(function (item) {
      if (item.input_type !== 'number') return;
      sources.push(item.item_id === 'met_screen'
        ? { id: item.item_id, name: item.name, unit: 'h', read: untilNow('screen_hours', item, fromCore('screen_hours')), item: item }
        : { id: item.item_id, name: item.name, unit: '', read: item.item_id === 'met_steps' ? untilNow('item:met_steps', item, fromLog(item.item_id)) : fromLog(item.item_id), item: item });
    });

    var ref = parseYMD(today) ? today : (dates.length > 0 && parseYMD(dates[dates.length - 1]) ? dates[dates.length - 1] : todayYMD());
    var weekMon = getWeekMonday(ref);
    var weekSun = addDays(weekMon, 6);
    var weekDates = listDatesBetween(weekMon, weekSun <= ref ? weekSun : ref);
    var allHistDates = historyDatesUpTo(ref, coreMap, logMap);

    var known = {};
    var rows = sources.map(function (s) {
      var values = valuesOn(dates, s.read);
      var weekVals = valuesOn(weekDates, s.read);
      var allVals = valuesOn(allHistDates, s.read);
      var byMonth = averageByMonth(values);
      Object.keys(byMonth).forEach(function (ym) { known[ym] = true; });
      var numbers = values.map(function (v) { return v.value; });
      return {
        id: s.id,
        name: s.name,
        unit: s.unit,
        count: values.length,
        weekCount: weekVals.length,
        weekAvg: mean(weekVals),
        totalCount: allVals.length,
        totalAvg: mean(allVals),
        avg: mean(values),
        prevAvg: mean(valuesOn(prevDates || [], s.read)),
        min: numbers.length > 0 ? Math.min.apply(null, numbers) : null,
        max: numbers.length > 0 ? Math.max.apply(null, numbers) : null,
        series: dates.map(function (d) { return { date: d, value: s.read(d) }; }),
        byMonth: byMonth,
        goal: dailyGoal(s.item),
        goalDays: values.filter(function (v) { return meetsGoal(s.item, v.value); }).length
      };
    }).filter(function (r) { return r.count > 0; });
    return { rows: rows, months: Object.keys(known).sort() };
  }

  /**
   * Dedicated analysis of one symptom: when it shows up and what goes with it (time of day, weekdays,
   * triggers/co-occurrences, protective factors and episode log).
   */
  function computeFocusReport(symptomId, dates, configItems, coreMap, logMap, includeHidden, today) {
    today = today || todayYMD();
    var byId = {};
    for (var idx = 0; idx < (configItems || []).length; idx++) {
      byId[configItems[idx].item_id] = configItems[idx];
    }
    var wasTracked = buildTrackedTest(configItems, logMap);

    var compiledDates = dates.filter(function (d) {
      return isCheckinDay(d, coreMap, logMap) && wasTracked(symptomId, d);
    });

    var episodeDates = [];
    var calmDates = [];
    var intensitySum = 0;
    var intensityCount = 0;

    var momentCounts = {};
    TIMES_OF_DAY.forEach(function (m) { momentCounts[m.key] = 0; });
    var recordedTimeCount = 0;

    var weekdayBuckets = WEEKDAY_SHORT.map(function (lbl, i) {
      return { dowIndex: i, label: lbl, totalCompiled: 0, episodeCount: 0, episodePct: 0 };
    });

    for (var i = 0; i < compiledDates.length; i++) {
      var d = compiledDates[i];
      var dayLog = logMap[d] || {};
      var core = coreMap[d] || {};
      var level = Number(dayLog[symptomId] || 0);
      var dow = getWeekdayIndexMondayFirst(d);
      weekdayBuckets[dow].totalCompiled++;

      if (level > 0) {
        episodeDates.push(d);
        weekdayBuckets[dow].episodeCount++;
        intensitySum += level;
        intensityCount++;

        var mom = symptomTime(core, symptomId);
        if (mom) {
          momentCounts[mom]++;
          recordedTimeCount++;
        }
      } else {
        calmDates.push(d);
      }
    }

    weekdayBuckets.forEach(function (wb) {
      wb.episodePct = wb.totalCompiled > 0 ? Math.round((wb.episodeCount / wb.totalCompiled) * 100) : 0;
    });
    var knownWeekdays = weekdayBuckets.filter(function (wb) { return wb.totalCompiled >= ENOUGH_TIMES; });
    var peakWeekday = knownWeekdays.length < 2 ? null : onlyHighest(knownWeekdays, function (wb) { return wb.episodeCount / wb.totalCompiled; });

    var timeOfDay = TIMES_OF_DAY.map(function (m) {
      var c = momentCounts[m.key];
      return {
        key: m.key,
        label: m.label,
        count: c,
        pct: recordedTimeCount > 0 ? Math.round((c / recordedTimeCount) * 100) : 0
      };
    });

    var peakTimeOfDay = recordedTimeCount < ENOUGH_TIMES ? null : onlyHighest(timeOfDay, function (m) { return m.count; });

    // Triggers & co-occurrences (days with the symptom vs the others)
    var candidateRisks = [
      {
        id: 'risk_sleep_lt6_same',
        label: tr('Sleep') + ' < 6h (' + tr('last night') + ')',
        type: 'trigger',
        evalFn: function (d) {
          var c = coreMap[d];
          return c && hasValue(c.sleep_hours) ? Number(c.sleep_hours) < 6 : null;
        }
      },
      {
        id: 'risk_sleep_lt6_prev',
        label: tr('Sleep') + ' < 6h (' + tr('the night before last') + ')',
        type: 'trigger',
        evalFn: function (d) {
          var prevD = addDays(d, -1);
          var c = coreMap[prevD];
          return c && hasValue(c.sleep_hours) ? Number(c.sleep_hours) < 6 : null;
        }
      }
    ];

    var screenCfg = byId['met_screen'];
    var screenOf = function (d) {
      if (d === today && Auto().isAutomatic(coreMap[d], logMap[d], 'screen_hours')) return null;
      var c = coreMap[d];
      return c && hasValue(c.screen_hours) ? Number(c.screen_hours) : null;
    };
    var usualScreen = aboveUsual(compiledDates, screenOf);
    if (usualScreen) {
      var isTick = screenCfg && screenCfg.input_type === 'boolean';
      candidateRisks.push({
        id: 'risk_high_screen',
        label: (screenCfg ? screenCfg.name : tr('Screen time')) + (isTick ? ': ' + tr('Yes') : ' > ' + duration(usualScreen.limit)),
        type: 'trigger',
        evalFn: isTick ? function (d) { return screenOf(d) === null ? null : screenOf(d) > 0; } : usualScreen.test
      });
    }

    getFilteredItems(configItems, { block: 'habits', includeHidden: includeHidden, includeChildren: false }).forEach(function (habit) {
      if (isAvoid(habit)) {
        candidateRisks.push({
          id: habit.item_id,
          label: habit.name,
          type: 'trigger',
          evalFn: function (d) {
            var v = Number((logMap[d] && logMap[d][habit.item_id]) || 0);
            return v === 0 ? null : v > 0;
          }
        });
        return;
      }
      candidateRisks.push({
        id: 'not_' + habit.item_id,
        label: tr('Without') + ': ' + habit.name,
        type: 'trigger',
        evalFn: function (d) {
          if (!wasTracked(habit.item_id, d)) return null;
          return Number((logMap[d] && logMap[d][habit.item_id]) || 0) <= 0;
        }
      });
    });

    // Adds the other symptoms, and the details of this one. Those of the others are there only with them, as in computeImpacts.
    var otherSymptoms = getFilteredItems(configItems, {
      block: 'symptoms',
      includeHidden: includeHidden,
      includeChildren: true
    }).filter(function (s) {
      return s.item_id !== symptomId && (!s.parent_id || s.parent_id === symptomId);
    });

    otherSymptoms.forEach(function (sym) {
      candidateRisks.push({
        id: sym.item_id,
        label: sym.parent_id ? sym.name + ' (' + byId[symptomId].name + ')' : sym.name,
        type: 'cooccurrence',
        evalFn: function (d) {
          if (!wasTracked(sym.item_id, d)) return null;
          return Number((logMap[d] && logMap[d][sym.item_id]) || 0) > 0;
        }
      });
    });

    var triggerFactors = [];
    candidateRisks.forEach(function (rf) {
      var days = [];
      compiledDates.forEach(function (d) {
        var isThere = rf.evalFn(d);
        if (isThere !== null) days.push({ at: dayNumber(d), isWith: Number((logMap[d] || {})[symptomId] || 0) > 0, value: isThere ? 1 : 0 });
      });
      var found = compareDays(days);
      if (found.nWith === 0 || found.nWithout === 0) return;
      var present = days.filter(function (d) { return d.value; }).length;
      var pctInEpisodes = Math.round(found.meanWith * 100);
      var pctInCalm = Math.round(found.meanWithout * 100);
      triggerFactors.push({
        id: rf.id,
        label: rf.label,
        type: rf.type,
        isDetail: Boolean(byId[rf.id]) && byId[rf.id].parent_id === symptomId,
        epTrue: Math.round(found.meanWith * found.nWith),
        epValid: found.nWith,
        calmTrue: Math.round(found.meanWithout * found.nWithout),
        calmValid: found.nWithout,
        pctInEpisodes: pctInEpisodes,
        pctInCalm: pctInCalm,
        diffPct: pctInEpisodes - pctInCalm,
        chance: found.chance,
        lowSample: found.lowSample || present < MIN_GROUP
      });
    });
    // Its own details are there only with it: apart, or they would make the others look clearer than they are.
    [true, false].forEach(function (isDetail) {
      markClear(triggerFactors.filter(function (f) { return f.isDetail === isDetail; }));
    });
    triggerFactors = triggerFactors.filter(function (f) { return f.diffPct > 0; }).sort(function (a, b) {
      if (isDoubtful(a) !== isDoubtful(b)) return isDoubtful(a) ? 1 : -1;
      return b.diffPct - a.diffPct || b.pctInEpisodes - a.pctInEpisodes;
    });

    // Protective factors (same day and next day)
    var protectiveFactors = [];
    [0, 1].forEach(function (lagDays) {
      computeImpacts({
        dates: dates, factorCategory: 'all', outcomeTarget: symptomId, lagDays: lagDays,
        configItems: configItems, coreMap: coreMap, logMap: logMap, includeHidden: includeHidden, today: today
      }).factors.forEach(function (f) {
        // Short sleep is never listed as protective
        if (!f.isImprovement || f.id === 'sleep_lt_6') return;
        if (f.category !== 'habits' && f.category !== 'sleep' && !(f.category === 'screen_hours' && lagDays === 0)) return;
        protectiveFactors.push(Object.assign({}, f, {
          lagDays: lagDays,
          lagLabel: lagDays === 1 ? 'Next day' : f.category === 'sleep' ? 'Last night' : 'Same day'
        }));
      });
    });

    protectiveFactors.sort(function (a, b) {
      if (isDoubtful(a) !== isDoubtful(b)) return isDoubtful(a) ? 1 : -1;
      return b.effect - a.effect;
    });

    // Episode log (most recent first)
    var habitsList = getFilteredItems(configItems, {
      block: 'habits',
      includeHidden: includeHidden,
      includeChildren: false
    });
    var subThemes = getFilteredItems(configItems, {
      block: 'symptoms',
      includeHidden: includeHidden,
      includeChildren: true
    }).filter(function (s) { return s.parent_id === symptomId; });

    var episodesLog = episodeDates.slice().sort().reverse().map(function (d) {
      var core = coreMap[d] || {};
      var prevCore = coreMap[addDays(d, -1)] || {};
      var dayLog = logMap[d] || {};
      var themes = [];
      for (var ti = 0; ti < subThemes.length; ti++) {
        if (Number(dayLog[subThemes[ti].item_id] || 0) > 0) themes.push(subThemes[ti].name);
      }
      var habitsDone = [];
      for (var hi = 0; hi < habitsList.length; hi++) {
        if (Number(dayLog[habitsList[hi].item_id] || 0) > 0) habitsDone.push(habitsList[hi].name);
      }
      return {
        date: d,
        level: Number(dayLog[symptomId] || 0),
        time: symptomTime(core, symptomId),
        context: core.symptom_context ? String(core.symptom_context) : '',
        mood: hasValue(core.mood) ? Number(core.mood) : null,
        sleepHours: hasValue(core.sleep_hours) ? Number(core.sleep_hours) : null,
        prevSleepHours: hasValue(prevCore.sleep_hours) ? Number(prevCore.sleep_hours) : null,
        screenHours: hasValue(core.screen_hours) ? Number(core.screen_hours) : null,
        themes: themes,
        habitsDone: habitsDone,
        note: core.note ? String(core.note) : ''
      };
    });

    var ref = parseYMD(today) ? today : (dates.length > 0 && parseYMD(dates[dates.length - 1]) ? dates[dates.length - 1] : todayYMD());
    var focusSummary = byId[symptomId] ? computeItemSummary(byId[symptomId], dates, ref, coreMap, logMap, wasTracked) : null;

    return {
      compiledCount: compiledDates.length,
      episodeCount: episodeDates.length,
      calmDaysCount: calmDates.length,
      episodePct: compiledDates.length > 0 ? Math.round((episodeDates.length / compiledDates.length) * 100) : 0,
      weekCount: focusSummary ? focusSummary.weekCount : 0,
      totalCount: focusSummary ? focusSummary.totalCount : episodeDates.length,
      lastDate: focusSummary ? focusSummary.lastDate : '',
      daysSince: focusSummary ? focusSummary.daysSince : null,
      avgIntensity: intensityCount > 0 ? intensitySum / intensityCount : 0,
      recordedTimeCount: recordedTimeCount,
      timeOfDay: timeOfDay,
      peakTimeOfDay: peakTimeOfDay,
      weekdayStats: weekdayBuckets,
      peakWeekday: peakWeekday,
      triggerFactors: triggerFactors.slice(0, 8),
      protectiveFactors: protectiveFactors.slice(0, 8),
      episodesLog: episodesLog,
      hasEnoughData: compiledDates.length >= 3,
      missingDays: Math.max(0, 3 - compiledDates.length)
    };
  }

  function splitCsvLine(line, delimiter) {
    var result = [];
    var cur = '';
    var inQuotes = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur.trim());
    return result;
  }

  /** Accepts 7.5, "7,5", "7:30", "7h30", "7h 30m", "7h". Empty → '', invalid → NaN. */
  function parseHours(raw) {
    var s = String(raw === null || raw === undefined ? '' : raw).trim().toLowerCase();
    if (s === '') return '';
    var hm = /^(\d{1,2})\s*(?::|h)\s*([0-5]?\d)?\s*m?(?:in)?$/.exec(s);
    if (hm) return Number(hm[1]) + Number(hm[2] || 0) / 60;
    return /^\d+(?:[.,]\d+)?$|^[.,]\d+$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  }

  function normalizeAnyDateToYMD(raw, monthFirst) {
    if (!raw) return '';
    var s = String(raw).trim();
    var isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (isoMatch) {
      var iso = isoMatch[1] + '-' + pad2(parseInt(isoMatch[2], 10)) + '-' + pad2(parseInt(isoMatch[3], 10));
      return parseYMD(iso) ? iso : '';
    }
    var slashMatch = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/.exec(s);
    if (slashMatch) {
      var p1 = parseInt(slashMatch[1], 10);
      var p2 = parseInt(slashMatch[2], 10);
      var yr = slashMatch[3];
      var swap = monthFirst || p2 > 12;
      var ymd = yr + '-' + pad2(swap ? p1 : p2) + '-' + pad2(swap ? p2 : p1);
      return parseYMD(ymd) ? ymd : '';
    }
    return '';
  }

  function sumSleepByDate(records) {
    var byDate = {};
    records.forEach(function (r) {
      byDate[r.date] = (byDate[r.date] || 0) + r.hours;
    });
    return Object.keys(byDate).sort().map(function (d) {
      return { date: d, sleep_hours: Math.round(byDate[d] * 4) / 4 };
    });
  }

  /** Google Takeout sleep-YYYY-MM-DD.json file: a list of sleeps, naps included. */
  function parseFitbitSleepJson(jsonText) {
    var list;
    try {
      list = JSON.parse(jsonText);
    } catch (e) {
      return { entries: [], skippedRows: 0, errors: ['The JSON file is not readable.'] };
    }
    if (list && Array.isArray(list.sleep)) list = list.sleep;
    if (!Array.isArray(list)) {
      return { entries: [], skippedRows: 0, errors: ['The JSON file does not look like a Fitbit sleep export.'] };
    }
    var records = [];
    var skipped = 0;
    list.forEach(function (row) {
      var ymd = row ? normalizeAnyDateToYMD(row.dateOfSleep || row.endTime) : '';
      var hours = row && hasValue(row.minutesAsleep) ? Number(row.minutesAsleep) / 60 : NaN;
      if (ymd && hours > 0 && hours <= 24) records.push({ date: ymd, hours: hours });
      else skipped++;
    });
    return {
      entries: sumSleepByDate(records),
      skippedRows: skipped,
      errors: records.length === 0 ? ['No nights of sleep found in the JSON file.'] : []
    };
  }

  /** Detects whether the content is JSON (Takeout) or CSV. */
  function parseSleepFile(text) {
    var t = String(text || '').replace(/^\uFEFF/, '').trim();
    return t[0] === '[' || t[0] === '{' ? parseFitbitSleepJson(t) : parseFitbitSleepCsv(t);
  }

  /* ================= APPLE HEALTH (export.xml) ================= */

  var APPLE_ASLEEP = {
    HKCategoryValueSleepAnalysisAsleep: true,
    HKCategoryValueSleepAnalysisAsleepUnspecified: true,
    HKCategoryValueSleepAnalysisAsleepCore: true,
    HKCategoryValueSleepAnalysisAsleepDeep: true,
    HKCategoryValueSleepAnalysisAsleepREM: true
  };
  var APPLE_MAX_GAP_MS = 90 * 60000;
  var APPLE_NIGHT_MS = 3 * 3600000;
  var RE_XML_RECORD = /<Record\b[^>]*>/g;
  var RE_XML_TYPE = /\btype=["']([^"']*)["']/;
  var RE_XML_START = /\bstartDate=["']([^"']*)["']/;
  var RE_XML_END = /\bendDate=["']([^"']*)["']/;
  var RE_XML_VAL = /\bvalue=["']([^"']*)["']/;
  var RE_XML_SOURCE = /\bsourceName=["']([^"']*)["']/;
  var RE_XML_DEVICE = /\bdevice=["']([^"']*)["']/;
  var RE_APPLE_DATE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:\s*([+-])(\d{2}):?(\d{2})|Z)?/;

  function decodeXmlText(raw) {
    if (!raw || raw.indexOf('&') === -1) return raw || '';
    return raw.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, function (ent) {
      if (ent === '&amp;') return '&';
      if (ent === '&lt;') return '<';
      if (ent === '&gt;') return '>';
      if (ent === '&quot;') return '"';
      if (ent === '&apos;') return "'";
      if (ent.indexOf('&#x') === 0 || ent.indexOf('&#X') === 0) return String.fromCharCode(parseInt(ent.slice(3, -1), 16));
      return String.fromCharCode(parseInt(ent.slice(2, -1), 10));
    });
  }

  /** Parses "2026-01-15 07:30:00 +0100" keeping both UTC ms and original local date/hour. */
  function parseAppleDate(raw) {
    var m = RE_APPLE_DATE.exec(String(raw || '').trim());
    if (!m) return null;
    var y = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10);
    var d = parseInt(m[3], 10);
    var hh = parseInt(m[4], 10);
    var mm = parseInt(m[5], 10);
    var ss = parseInt(m[6], 10);
    var ymd = m[1] + '-' + m[2] + '-' + m[3];
    if (!parseYMD(ymd) || hh > 23 || mm > 59 || ss > 59) return null;
    var offMin = m[7] ? (m[7] === '+' ? 1 : -1) * (parseInt(m[8], 10) * 60 + parseInt(m[9], 10)) : 0;
    return { ymd: ymd, hour: hh, ms: Date.UTC(y, mo - 1, d, hh, mm, ss) - offMin * 60000 };
  }

  function xmlAttr(tag, re) {
    var m = re.exec(tag);
    return m ? m[1] : '';
  }

  /**
   * Streaming parser for Apple Health export.xml (handles huge files chunk by chunk in constant memory).
   * Extracts sleep (merging overlapping stages, excluding InBed/Awake and daytime naps, matching NightMath),
   * steps (deduplicating Watch vs iPhone per hour by source tier), and daily average resting heart rate.
   */
  function createAppleHealthParser() {
    var carry = '';
    var sawHealthData = false;
    var sawRecord = false;
    var sleepBySource = {};
    var stepBuckets = {};
    var heartBuckets = {};

    function handleTag(tag) {
      sawRecord = true;
      var hasSleep = tag.indexOf('HKCategoryTypeIdentifierSleepAnalysis') !== -1;
      var hasSteps = !hasSleep && tag.indexOf('HKQuantityTypeIdentifierStepCount') !== -1;
      var hasHeart = !hasSleep && !hasSteps && tag.indexOf('HKQuantityTypeIdentifierRestingHeartRate') !== -1;
      if (!hasSleep && !hasSteps && !hasHeart) return;

      var type = xmlAttr(tag, RE_XML_TYPE);
      if (type === 'HKCategoryTypeIdentifierSleepAnalysis') {
        var val = xmlAttr(tag, RE_XML_VAL);
        if (!APPLE_ASLEEP[val]) return;
        var st = parseAppleDate(xmlAttr(tag, RE_XML_START));
        var en = parseAppleDate(xmlAttr(tag, RE_XML_END));
        if (!st || !en || !(en.ms > st.ms) || en.ms - st.ms > 24 * 3600000) return;
        var src = decodeXmlText(xmlAttr(tag, RE_XML_SOURCE));
        if (!sleepBySource[src]) sleepBySource[src] = [];
        sleepBySource[src].push({ startMs: st.ms, endMs: en.ms, startHour: st.hour, endYmd: en.ymd });
      } else if (type === 'HKQuantityTypeIdentifierStepCount') {
        var count = Number(xmlAttr(tag, RE_XML_VAL));
        if (!isFinite(count) || count <= 0 || count > 200000) return;
        var sAt = parseAppleDate(xmlAttr(tag, RE_XML_START));
        if (!sAt) return;
        var sSrc = decodeXmlText(xmlAttr(tag, RE_XML_SOURCE));
        var sDev = decodeXmlText(xmlAttr(tag, RE_XML_DEVICE));
        var hint = (sDev + ' ' + sSrc).toLowerCase();
        var tier = /watch|garmin|fitbit|whoop|oura|polar|suunto|coros|band/.test(hint) ? 2 : /iphone|phone/.test(hint) ? 1 : 0;
        var dayB = stepBuckets[sAt.ymd] || (stepBuckets[sAt.ymd] = {});
        var hrB = dayB[sAt.hour] || (dayB[sAt.hour] = {});
        var key = tier + '|' + sSrc;
        hrB[key] = (hrB[key] || 0) + count;
      } else if (type === 'HKQuantityTypeIdentifierRestingHeartRate') {
        var bpm = Number(xmlAttr(tag, RE_XML_VAL));
        if (!isFinite(bpm) || bpm < 25 || bpm > 200) return;
        var hAt = parseAppleDate(xmlAttr(tag, RE_XML_END)) || parseAppleDate(xmlAttr(tag, RE_XML_START));
        if (!hAt) return;
        var hb = heartBuckets[hAt.ymd] || (heartBuckets[hAt.ymd] = { sum: 0, count: 0 });
        hb.sum += bpm;
        hb.count += 1;
      }
    }

    function scan(text) {
      RE_XML_RECORD.lastIndex = 0;
      var m;
      while ((m = RE_XML_RECORD.exec(text)) !== null) {
        handleTag(m[0]);
      }
    }

    function feed(chunk) {
      var buf = carry + String(chunk || '');
      if (!sawHealthData && /<HealthData\b/i.test(buf)) sawHealthData = true;
      var lastLt = buf.lastIndexOf('<');
      if (lastLt !== -1 && buf.indexOf('>', lastLt) === -1 && buf.length - lastLt < 16384) {
        carry = buf.slice(lastLt);
        buf = buf.slice(0, lastLt);
      } else {
        carry = '';
      }
      scan(buf);
    }

    function finish() {
      if (carry) {
        scan(carry);
        carry = '';
      }
      if (!sawHealthData && !sawRecord) {
        return { byDate: {}, dates: [], sleepDays: 0, stepDays: 0, heartDays: 0, error: 'This does not look like an Apple Health export (export.xml).' };
      }

      var byDate = {};
      var ensure = function (d) { return byDate[d] || (byDate[d] = {}); };

      // 1. Sleep: exact interval union per source, merge gaps <= 90m, filter daytime naps, max across sources.
      var sleepHours = {};
      Object.keys(sleepBySource).forEach(function (src) {
        var list = sleepBySource[src];
        list.sort(function (a, b) { return a.startMs - b.startMs || b.endMs - a.endMs; });
        var merged = [];
        for (var i = 0; i < list.length; i++) {
          var cur = list[i];
          var prev = merged[merged.length - 1];
          if (prev && cur.startMs <= prev.endMs) {
            if (cur.endMs > prev.endMs) {
              prev.endMs = cur.endMs;
              prev.endYmd = cur.endYmd;
            }
          } else {
            merged.push({ startMs: cur.startMs, endMs: cur.endMs, startHour: cur.startHour, endYmd: cur.endYmd });
          }
        }
        var block = null;
        var flushBlock = function () {
          if (!block) return;
          if (!(block.asleepMs < APPLE_NIGHT_MS && block.startHour >= 6 && block.startHour < 20)) {
            var hrs = Math.min(24, block.asleepMs / 3600000);
            sleepHours[block.endYmd] = Math.max(sleepHours[block.endYmd] || 0, hrs);
          }
          block = null;
        };
        for (var j = 0; j < merged.length; j++) {
          var seg = merged[j];
          if (block && seg.startMs - block.endMs <= APPLE_MAX_GAP_MS) {
            block.asleepMs += seg.endMs - seg.startMs;
            block.endMs = seg.endMs;
            block.endYmd = seg.endYmd;
          } else {
            flushBlock();
            block = { startHour: seg.startHour, endMs: seg.endMs, endYmd: seg.endYmd, asleepMs: seg.endMs - seg.startMs };
          }
        }
        flushBlock();
      });
      var sleepDays = 0;
      Object.keys(sleepHours).forEach(function (d) {
        var rounded = Math.round(sleepHours[d] * 4) / 4;
        if (rounded >= 0.25 && rounded <= 24) {
          ensure(d).sleep_hours = rounded;
          sleepDays++;
        }
      });

      // 2. Steps: per-hour source-tier deduplication (Watch > iPhone > other) to prevent Watch+iPhone double counting.
      var stepDays = 0;
      Object.keys(stepBuckets).forEach(function (d) {
        var hours = stepBuckets[d];
        var dayTotal = 0;
        Object.keys(hours).forEach(function (hr) {
          var sources = hours[hr];
          var maxTier = -1;
          var best = 0;
          Object.keys(sources).forEach(function (k) {
            var tier = parseInt(k.charAt(0), 10);
            var val = sources[k];
            if (tier > maxTier) {
              maxTier = tier;
              best = val;
            } else if (tier === maxTier && val > best) {
              best = val;
            }
          });
          dayTotal += best;
        });
        if (dayTotal >= 10 && dayTotal <= 200000) {
          ensure(d)['item:met_steps'] = Math.round((dayTotal / 1000) * 100) / 100;
          stepDays++;
        }
      });

      // 3. Resting heart rate: daily average rounded to whole bpm.
      var heartDays = 0;
      Object.keys(heartBuckets).forEach(function (d) {
        var avg = Math.round(heartBuckets[d].sum / heartBuckets[d].count);
        if (avg >= 25 && avg <= 200) {
          ensure(d)['item:met_heart'] = avg;
          heartDays++;
        }
      });

      var dates = Object.keys(byDate).sort();
      return {
        byDate: byDate,
        dates: dates,
        sleepDays: sleepDays,
        stepDays: stepDays,
        heartDays: heartDays,
        error: dates.length === 0 ? 'No sleep, steps or resting heart rate found in the file.' : ''
      };
    }

    return { feed: feed, finish: finish };
  }

  /** Convenience wrapper parsing a whole Apple Health XML string at once. */
  function parseAppleHealthXml(xmlText) {
    var parser = createAppleHealthParser();
    parser.feed(xmlText);
    return parser.finish();
  }

  /**
   * Filters an Apple Health import against hidden items and future dates, and previews what will change vs stay typed.
   */
  function countAppleHealthImport(byDate, configItems, coreMap, logMap, today) {
    var Tracker = Auto();
    var byId = {};
    (configItems || []).forEach(function (v) { byId[v.item_id] = v; });
    var allowSteps = !byId.met_steps || Boolean(byId.met_steps.active);
    var allowHeart = !byId.met_heart || Boolean(byId.met_heart.active);
    var toQueue = {};
    var needSteps = false;
    var needHeart = false;
    var sleepDays = 0;
    var stepDays = 0;
    var heartDays = 0;

    Object.keys(byDate || {}).sort().forEach(function (d) {
      if (!parseYMD(d) || (today && d > today)) return;
      var src = byDate[d];
      var day = {};
      if (hasValue(src.sleep_hours)) {
        day.sleep_hours = src.sleep_hours;
        sleepDays++;
      }
      if (allowSteps && hasValue(src['item:met_steps'])) {
        day['item:met_steps'] = src['item:met_steps'];
        stepDays++;
        if (!byId.met_steps) needSteps = true;
      }
      if (allowHeart && hasValue(src['item:met_heart'])) {
        day['item:met_heart'] = src['item:met_heart'];
        heartDays++;
        if (!byId.met_heart) needHeart = true;
      }
      if (Object.keys(day).length > 0) toQueue[d] = day;
    });

    var dates = Object.keys(toQueue).sort();
    var itemsToAdd = [];
    if (needSteps) itemsToAdd.push('met_steps');
    if (needHeart) itemsToAdd.push('met_heart');
    var changed = 0;
    var kept = 0;
    dates.forEach(function (d) {
      var core = coreMap && coreMap[d];
      var log = (logMap && logMap[d]) || {};
      var incoming = toQueue[d];
      var res = Tracker.merge(core, log, incoming);
      var didChange = Object.prototype.hasOwnProperty.call(res.corePatch, 'sleep_hours') || Object.keys(res.logPatch).length > 0;
      if (didChange) changed++;
      var hadKept = Object.keys(incoming).some(function (key) {
        var applied = key === 'sleep_hours'
          ? Object.prototype.hasOwnProperty.call(res.corePatch, 'sleep_hours')
          : Object.prototype.hasOwnProperty.call(res.logPatch, key.slice(5));
        if (applied) return false;
        var next = key === 'sleep_hours' ? Math.round(incoming[key] * 4) / 4 : Math.round(incoming[key] * 100) / 100;
        var curRaw = key === 'sleep_hours' ? (core && core.sleep_hours) : log[key.slice(5)];
        var cur = hasValue(curRaw) && !(key !== 'sleep_hours' && Number(curRaw) === 0) ? Math.round(Number(curRaw) * 100) / 100 : '';
        return cur !== next;
      });
      if (hadKept) kept++;
    });

    return {
      days: dates.length,
      first: dates[0] || '',
      last: dates[dates.length - 1] || '',
      sleepDays: sleepDays,
      stepDays: stepDays,
      heartDays: heartDays,
      changed: changed,
      kept: kept,
      itemsToAdd: itemsToAdd,
      toQueue: toQueue
    };
  }

  var TIME_DIARY_FORMAT = 'diario-attivita-backup';
  var TIME_DIARY_VERSION = 1;

  /** Seconds for one day of an Online Time Diary summary; undefined when the choice is unknown. */
  function timeDiarySeconds(day, what) {
    if (what === 'all') return day.totalSec;
    if (what === 'social') return day.byCategory && hasValue(day.byCategory.social) ? day.byCategory.social : 0;
    if (what === 'youtube') return day.youtube && hasValue(day.youtube.watchedSec) ? day.youtube.watchedSec : 0;
    return undefined;
  }

  /**
   * Daily totals from an Online Time Diary backup. `what`: 'all', 'social' or 'youtube'.
   * Only tables.summaries is read.
   */
  function parseTimeDiaryBackup(text, what) {
    var obj;
    try {
      obj = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
    } catch (e) {
      return { entries: [], error: 'The file is not readable.' };
    }
    if (!obj || obj.format !== TIME_DIARY_FORMAT) {
      return { entries: [], error: 'This is not an Online Time Diary backup.' };
    }
    if (Number(obj.formatVersion) > TIME_DIARY_VERSION) {
      return {
        entries: [],
        error: 'This backup comes from a newer version of Online Time Diary.'
      };
    }
    if (['all', 'social', 'youtube'].indexOf(what) === -1) {
      return { entries: [], error: 'Choose what to import.' };
    }
    var list = obj.tables && obj.tables.summaries;
    if (!Array.isArray(list)) {
      return { entries: [], error: 'The backup has no daily totals.' };
    }
    var byDate = {};
    list.forEach(function (day) {
      if (!day || typeof day !== 'object' || typeof day.day !== 'string' || !parseYMD(day.day)) return;
      var sec = timeDiarySeconds(day, what);
      if (typeof sec !== 'number' || !isFinite(sec) || sec < 0 || sec > 24 * 3600) return;
      byDate[day.day] = Math.round(sec / 36) / 100;
    });
    var entries = Object.keys(byDate).sort().map(function (d) {
      return { date: d, hours: byDate[d] };
    });
    return { entries: entries, error: entries.length === 0 ? 'No days found in the backup.' : '' };
  }

  /**
   * What importing these hours as PC screen time would do, for the confirmation.
   * changed: days whose screen time changes; kept: days that keep a different value typed (or emptied) by the user.
   */
  function countScreenImport(entries, coreMap) {
    var Tracker = Auto();
    var out = { days: entries.length, first: '', last: '', changed: 0, kept: 0 };
    if (entries.length === 0) return out;
    out.first = entries[0].date;
    out.last = entries[entries.length - 1].date;
    entries.forEach(function (en) {
      var core = coreMap[en.date];
      var res = Tracker.merge(core, {}, { screen_pc: en.hours });
      if (Object.prototype.hasOwnProperty.call(res.corePatch, 'screen_hours')) {
        out.changed++;
        return;
      }
      var auto = Tracker.parseAuto(core && core.auto);
      var next = Math.min(24, Math.round(((auto.screen_phone || 0) + en.hours) * 100) / 100);
      var cur = core && hasValue(core.screen_hours) ? Math.round(Number(core.screen_hours) * 100) / 100 : '';
      if (cur !== next) out.kept++;
    });
    return out;
  }

  function parseFitbitSleepCsv(csvText) {
    if (!csvText || typeof csvText !== 'string') {
      return { entries: [], skippedRows: 0, errors: ['The CSV file is empty.'] };
    }
    var clean = csvText.replace(/^\uFEFF/, '');
    var rawLines = clean.split(/\r?\n/).filter(function (l) {
      return l.trim() !== '';
    });
    if (rawLines.length < 2) {
      return { entries: [], skippedRows: 0, errors: ['The CSV file does not contain enough rows.'] };
    }

    var headerIdx = 0;
    if (rawLines[0].toLowerCase().trim() === 'sleep' && rawLines.length > 2) {
      headerIdx = 1;
    }

    var headerLine = rawLines[headerIdx];
    var delimiter = (headerLine.split(';').length > headerLine.split(',').length) ? ';' : ',';
    var headers = splitCsvLine(headerLine, delimiter).map(function (h) {
      return h.toLowerCase().replace(/\s+/g, ' ').trim();
    });

    function findCol(candidates) {
      for (var c = 0; c < candidates.length; c++) {
        for (var h = 0; h < headers.length; h++) {
          if (headers[h] === candidates[c] || headers[h].indexOf(candidates[c]) !== -1) {
            return h;
          }
        }
      }
      return -1;
    }

    var endCol = findCol(['end time', 'date']);
    var startCol = findCol(['start time']);
    var dateCol = endCol !== -1 ? endCol : startCol;
    var minCol = findCol(['minutes asleep']);
    var hrsCol = findCol(['hours']);

    if (dateCol === -1 || (minCol === -1 && hrsCol === -1)) {
      return {
        entries: [],
        skippedRows: 0,
        errors: ['Columns not recognized. Expected Date/End Time and Minutes Asleep (or Hours).']
      };
    }

    var rows = rawLines.slice(headerIdx + 1).map(function (l) { return splitCsvLine(l, delimiter); });
    // 12/20/2026 can only be month/day: if it appears once, it applies to the whole file.
    var monthFirst = rows.some(function (c) {
      var m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-]\d{4}/.exec(c[dateCol] || '');
      return m && Number(m[2]) > 12;
    });
    var records = [];
    var skippedRows = 0;
    for (var r = 0; r < rows.length; r++) {
      var cols = rows[r];
      var ymd = normalizeAnyDateToYMD(cols[dateCol], monthFirst);
      if (!ymd) {
        skippedRows++;
        continue;
      }
      var hours = NaN;
      if (minCol !== -1 && hasValue(cols[minCol])) {
        var mins = parseFloat(String(cols[minCol]).replace(',', '.'));
        if (!Number.isNaN(mins)) hours = mins / 60;
      } else if (hrsCol !== -1 && hasValue(cols[hrsCol])) {
        hours = Number(parseHours(cols[hrsCol]));
      }
      if (Number.isNaN(hours) || hours <= 0 || hours > 24) {
        skippedRows++;
        continue;
      }
      records.push({ date: ymd, hours: hours });
    }

    return { entries: sumSleepByDate(records), skippedRows: skippedRows, errors: [] };
  }

  /**
   * The values the Android app puts in the address of the page: "auto=" + base64url of
   * { v: 1, days: { "YYYY-MM-DD": { sleep: hours, phone: hours, steps: count, heart: bpm } } }.
   */
  function readPhoneDays(hash) {
    var m = /^#?auto=([\w-]+)$/.exec(String(hash || ''));
    if (!m) return {};
    try {
      var sent = JSON.parse(root.atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
      return (sent.v === 1 && sent.days && typeof sent.days === 'object' && sent.days) || {};
    } catch (e) {
      return {};
    }
  }

  /** The items the phone has values for but the list has never had. One that was hidden stays hidden. */
  function phoneItemsToAdd(hash, today, configItems) {
    return [['met_screen', 'screen_phone'], ['met_steps', 'item:met_steps'], ['met_heart', 'item:met_heart']].filter(function (pair) {
      if (configItems.some(function (v) { return v.item_id === pair[0]; })) return false;
      var values = parsePhoneValues(hash, today, [{ item_id: pair[0], active: true }], {});
      return Object.keys(values).some(function (d) { return values[d][pair[1]] > 0; });
    }).map(function (pair) { return pair[0]; });
  }

  /**
   * Anyone could write such a link, so everything is checked and only recent days are taken.
   * @returns {Object} date → automatic values for queueAutoValues, without those already known
   */
  function parsePhoneValues(hash, today, configItems, coreMap) {
    var out = {};
    var days = readPhoneDays(hash);

    function isActive(id) {
      return configItems.some(function (v) { return v.item_id === id && v.active; });
    }
    var fields = [{ from: 'sleep', to: 'sleep_hours', min: 0.25, max: 24 }];
    if (isActive('met_screen')) fields.push({ from: 'phone', to: 'screen_phone', min: 0, max: 24 });
    if (isActive('met_steps')) fields.push({ from: 'steps', to: 'item:met_steps', min: 10, max: 200000, divide: 1000 });

    if (isActive('met_heart')) fields.push({ from: 'heart', to: 'item:met_heart', min: 25, max: 200 });

    var oldest = addDays(today, -PHONE_DAYS);
    Object.keys(days).forEach(function (ymd) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !parseYMD(ymd) || ymd > today || ymd < oldest) return;
      var known = Auto().parseAuto(coreMap[ymd] && coreMap[ymd].auto);
      fields.forEach(function (f) {
        var val = days[ymd] && days[ymd][f.from];
        if (typeof val !== 'number' || !(val >= f.min && val <= f.max)) return;
        val = Math.round(val / (f.divide || 1) * 100) / 100;
        if (known[f.to] === val) return;
        if (!out[ymd]) out[ymd] = {};
        out[ymd][f.to] = val;
      });
    });
    return out;
  }

  function oneOf(val, allowed, fallback) {
    return allowed.indexOf(val) !== -1 ? val : fallback;
  }

  function numberInRange(val, min, max) {
    if (!hasValue(val)) return '';
    var n = Number(val);
    return Number.isFinite(n) && n >= min && n <= max ? n : '';
  }

  function autoText(raw) {
    var auto = Auto().parseAuto(raw);
    return Object.keys(auto).length > 0 ? JSON.stringify(auto) : '';
  }

  /** Whether a value usually fills in by itself around this day: some of the days near it have one. */
  function arrivesByItself(coreMap, ymd, field) {
    return listDatesBetween(addDays(ymd, -7), addDays(ymd, 7)).some(function (d) {
      return coreMap[d] && Auto().autoValue(Auto().parseAuto(coreMap[d].auto), field) !== undefined;
    });
  }

  /** The last automatic value of a field: {date, value}, or null if none has ever arrived. */
  function lastArrival(coreMap, today, field) {
    var date = Object.keys(coreMap).filter(function (d) {
      return d <= today && Boolean(coreMap[d] && coreMap[d].auto) && Auto().autoValue(Auto().parseAuto(coreMap[d].auto), field) !== undefined;
    }).sort().pop();
    return date ? { date: date, value: Auto().autoValue(Auto().parseAuto(coreMap[date].auto), field) } : null;
  }

  /** Nothing yesterday and nothing today. The value of today alone may still be on its way. */
  function isLate(date, today) {
    return date <= addDays(today, -2);
  }

  /**
   * How a value that fills in by itself is doing. Allowed is not the same as arriving: there may be no watch yet, its
   * app may have stopped sharing, or the phone may not have been able to read it.
   * @param {{allowed: boolean, hidden: boolean, report: {error?: number, at?: number, isCounted?: boolean}, last: ?{date: string}, today: string}} s
   *        report: how the last reading went, see Handoff.values() in the Android app
   * @returns {string} off, hidden, error, ok, uncounted (it is there, but in no total), late or none
   */
  function sourceState(s) {
    if (!s.allowed) return 'off';
    if (s.hidden) return 'hidden';
    if (s.report.error !== undefined) return 'error';
    if (s.last && !isLate(s.last.date, s.today)) return 'ok';
    if (s.report.at && s.report.isCounted === false) return 'uncounted';
    return s.last ? 'late' : 'none';
  }

  /**
   * Checks and cleans a backup before it replaces the existing data.
   * @returns {{ok: boolean, error: string, data: object|null, days: number}}
   */
  function normalizeBackup(obj) {
    function fail(msg) {
      return { ok: false, error: msg, data: null, days: 0 };
    }
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.configItems) ||
        !Array.isArray(obj.dailyCore) || !Array.isArray(obj.dailyLog)) {
      return fail('This file is not a tracker backup.');
    }

    var ids = {};
    var config = [];
    obj.configItems.forEach(function (v, i) {
      var id = v && v.item_id ? String(v.item_id) : '';
      if (!id || ids[id]) return;
      ids[id] = true;
      config.push({
        item_id: id,
        name: String(v.name || id),
        block: oneOf(v.block, ['metrics', 'habits', 'symptoms'], 'habits'),
        group: String(v.group || ''),
        input_type: oneOf(v.input_type, ['boolean', 'scale_0_3', 'scale_0_10', 'number'], 'boolean'),
        active: v.active !== false && v.active !== 'FALSE',
        order: Number(v.order) || i + 1,
        weekly_goal: numberInRange(v.weekly_goal, 1, 7),
        polarity: oneOf(v.polarity, ['positive', 'negative'], 'positive'),
        parent_id: String(v.parent_id || ''),
        created_at: String(v.created_at || ''),
        archived_at: String(v.archived_at || ''),
        daily_goal: numberInRange(v.daily_goal, 0, 100000),
        paused: pausesText(parsePauses(v.paused)),
        detail_mode: oneOf(v.detail_mode, ['', 'note', 'tags', 'both'], ''),
        detail_prompt: String(v.detail_prompt || '').trim().slice(0, 80)
      });
    });

    // -1 is "not done" for a habit and zero for a number, see loggedNumber.
    var takesNo = {};
    config.forEach(function (v) { takesNo[v.item_id] = v.block === 'habits' || v.input_type === 'number'; });

    var days = {};
    var coreByDate = {};
    obj.dailyCore.forEach(function (c) {
      if (!c || !parseYMD(c.date)) return;
      days[c.date] = true;
      coreByDate[c.date] = {
        date: c.date,
        mood: numberInRange(c.mood, 1, 5),
        sleep_hours: numberInRange(c.sleep_hours, 0, 24),
        sleep_source: oneOf(c.sleep_source, ['manual', 'fitbit_import', 'health_connect'], 'manual'),
        screen_hours: numberInRange(c.screen_hours, 0, 24),
        note: String(c.note || ''),
        no_symptoms_confirmed: c.no_symptoms_confirmed === true || c.no_symptoms_confirmed === 'TRUE',
        symptom_time: String(c.symptom_time || ''),
        symptom_context: String(c.symptom_context || ''),
        updated_at: String(c.updated_at || ''),
        auto: autoText(c.auto)
      };
    });

    var logByKey = {};
    obj.dailyLog.forEach(function (l) {
      if (!l || !parseYMD(l.date) || !ids[l.item_id]) return;
      var val = Number(l.value);
      if (!Number.isFinite(val) || val === 0 || (val < 0 && !takesNo[l.item_id])) return;
      if (val < 0) val = -1;
      days[l.date] = true;
      var logEntry = {
        date: l.date,
        item_id: String(l.item_id),
        value: val,
        updated_at: String(l.updated_at || '')
      };
      if (val > 0 && l.detail && String(l.detail).trim() !== '') {
        logEntry.detail = String(l.detail);
      }
      logByKey[l.date + '|' + l.item_id] = logEntry;
    });

    // A list can be empty, with mood and sleep only: a file with no days either has nothing to restore.
    if (config.length === 0 && Object.keys(days).length === 0) return fail('The backup contains no items.');

    return {
      ok: true,
      error: '',
      days: Object.keys(days).length,
      data: {
        configItems: config,
        dailyCore: Object.keys(coreByDate).sort().map(function (d) { return coreByDate[d]; }),
        dailyLog: Object.keys(logByKey).sort().map(function (k) { return logByKey[k]; })
      }
    };
  }

  /** Two options of the same habit or symptom with the same name, whatever the capitals, are the same: see mergeBackups. */
  function optionName(item) {
    return item.parent_id + '|' + String(item.name).trim().toLowerCase();
  }

  /** The other set, with each option that is already in the first under another identity turned into that one, days too. */
  function useSameOptions(mine, other) {
    var here = {};
    var byName = {};
    mine.configItems.forEach(function (v) { here[v.item_id] = true; });
    // The one of the first stays, and a visible one before a hidden one: the days go where they can be seen.
    [mine, other].forEach(function (data) {
      [true, false].forEach(function (active) {
        data.configItems.forEach(function (v) {
          if (v.parent_id && v.active === active) byName[optionName(v)] = byName[optionName(v)] || v;
        });
      });
    });
    var into = {}; // the ones that go → the one that stays
    other.configItems.forEach(function (v) {
      if (v.parent_id && !here[v.item_id] && byName[optionName(v)].item_id !== v.item_id) into[v.item_id] = { from: v.input_type, item: byName[optionName(v)] };
    });
    return {
      configItems: other.configItems.map(function (v) {
        var same = into[v.item_id];
        return same ? Object.assign({}, same.item, { created_at: v.created_at }) : v;
      }),
      dailyCore: other.dailyCore,
      dailyLog: other.dailyLog.map(function (l) {
        var same = into[l.item_id];
        return same ? Object.assign({}, l, { item_id: same.item.item_id, value: convertScaleValue(l.value, same.from, same.item.input_type) }) : l;
      })
    };
  }

  /**
   * Puts two sets of data together, both already gone through normalizeBackup. Where both have a value for the
   * same day, the first wins; two different notes are both kept. Nothing is ever taken away from the first. The same
   * option written in two ways ("Anna" and "anna") is one, with the days of both.
   * @returns {{configItems: Array, dailyCore: Array, dailyLog: Array}}
   */
  function mergeBackups(mine, theirs) {
    var other = useSameOptions(mine, theirs);
    var known = {};
    var config = mine.configItems.map(function (v) {
      known[v.item_id] = Object.assign({}, v);
      return known[v.item_id];
    });
    var last = config.reduce(function (max, v) { return Math.max(max, v.order); }, 0);
    other.configItems.forEach(function (v) {
      var same = known[v.item_id];
      if (!same) config.push(known[v.item_id] = Object.assign({}, v, { order: last + v.order }));
      // The days of the other count from when the item was there.
      else if (v.created_at && same.created_at && v.created_at < same.created_at) same.created_at = v.created_at;
    });

    var typeThere = {};
    other.configItems.forEach(function (v) { typeThere[v.item_id] = v.input_type; });
    var maps = buildMaps(mine.dailyCore, mine.dailyLog);
    var autoIn = {};
    var core = {};
    mine.dailyCore.forEach(function (c) {
      core[c.date] = Object.assign({}, c);
      autoIn[c.date] = Auto().parseAuto(c.auto);
    });
    var taken = {}; // date → fields that come from the other
    function take(date, field) {
      (taken[date] = taken[date] || []).push(field);
    }
    /** Empty, and not because it was emptied by hand: an automatic value that is known but not there was deleted. */
    function isFree(date, field, value) {
      var auto = autoIn[date] || {};
      return !hasValue(value) && (auto.typed || []).indexOf(field) === -1 &&
        sourcesOf(field).every(function (key) { return auto[key] === undefined; });
    }

    var log = mine.dailyLog.map(function (l) { return Object.assign({}, l); });
    var logByKey = {};
    log.forEach(function (l) { logByKey[l.date + '|' + l.item_id] = l; });
    // The options last: they come only to the days on which, in the end, their habit or symptom is there.
    var parents = parentsOf(config);
    var isOption = function (l) { return Boolean(parents[l.item_id]); };
    other.dailyLog.filter(function (l) { return !isOption(l); }).concat(other.dailyLog.filter(isOption)).forEach(function (l) {
      var existing = logByKey[l.date + '|' + l.item_id];
      if (isOption(l) && !((logByKey[l.date + '|' + parents[l.item_id]] || {}).value > 0)) return;
      if (existing) {
        if (existing.value > 0 && !existing.detail && l.value > 0 && l.detail) existing.detail = l.detail;
        return;
      }
      if (!isFree(l.date, 'item:' + l.item_id, (maps.logMap[l.date] || {})[l.item_id])) return;
      var from = typeThere[l.item_id];
      var to = known[l.item_id] ? known[l.item_id].input_type : from;
      var isScale = from !== 'number' && to !== 'number' && l.value > 0;
      var copy = Object.assign({}, l, { value: isScale ? convertScaleValue(l.value, from, to) : l.value });
      log.push(copy);
      logByKey[l.date + '|' + l.item_id] = copy;
      take(l.date, 'item:' + l.item_id);
    });

    other.dailyCore.forEach(function (c) {
      var into = core[c.date];
      if (!into) {
        // Only items were logged here on that day: what they were filled with stays theirs.
        core[c.date] = Object.assign({}, c, { auto: '' });
        ['sleep_hours', 'screen_hours'].forEach(function (field) { take(c.date, field); });
      } else {
        ['mood', 'sleep_hours', 'screen_hours', 'symptom_time', 'symptom_context'].forEach(function (field) {
          if (!hasValue(c[field]) || !isFree(c.date, field, into[field])) return;
          into[field] = c[field];
          if (field === 'sleep_hours') into.sleep_source = c.sleep_source;
          take(c.date, field);
        });
        if (c.note && into.note.indexOf(c.note) === -1) {
          into.note = into.note && c.note.indexOf(into.note) === -1 ? into.note + '\n' + c.note : c.note;
        }
        into.no_symptoms_confirmed = into.no_symptoms_confirmed || c.no_symptoms_confirmed;
        if (c.updated_at > into.updated_at) into.updated_at = c.updated_at;
      }
      core[c.date].auto = mergeAutoText(core[c.date].auto, c.auto, taken[c.date] || []);
    });

    var symptoms = {};
    config.forEach(function (v) { if (v.block === 'symptoms') symptoms[v.item_id] = true; });
    log.forEach(function (l) {
      if (symptoms[l.item_id] && core[l.date]) core[l.date].no_symptoms_confirmed = false;
    });
    return normalizeBackup({
      configItems: config,
      dailyCore: Object.keys(core).map(function (d) { return core[d]; }),
      dailyLog: log
    }).data;
  }

  /** The automatic values a field is made of. */
  function sourcesOf(field) {
    return field === 'screen_hours' ? ['screen_phone', 'screen_pc'] : [field];
  }

  /** What is known about the automatic values follows the values taken. */
  function mergeAutoText(mine, other, fields) {
    var out = Auto().parseAuto(mine);
    var from = Auto().parseAuto(other);
    var typed = out.typed || [];
    fields.forEach(function (field) {
      sourcesOf(field).forEach(function (key) {
        delete out[key];
        if (from[key] !== undefined) out[key] = from[key];
      });
      if ((from.typed || []).indexOf(field) !== -1 && typed.indexOf(field) === -1) typed = typed.concat(field);
    });
    if (typed.length > 0) out.typed = typed;
    return autoText(out);
  }

  var STATS_CHARTS_DAYS = 3;
  var STATS_WEEK_DAYS = 7;
  var PULSE_MILESTONES = [10, 30, 60, 120];
  var PULSE_COOLDOWN_DAYS = 14;
  var PULSE_SNOOZE_DAYS = 7;

  /**
   * Computes exact remaining days and unlock progress for each analytical feature up to `today`.
   * Matches the exact eligibility rules used by Stats, Impacts, and Mood Stability.
   */
  function computeUnlockRoadmap(configItems, coreMap, logMap, today) {
    var ref = parseYMD(today) ? today : todayYMD();
    var allDates = historyDatesUpTo(ref, coreMap, logMap);
    var symptomItems = getFilteredItems(configItems || [], {
      block: 'symptoms',
      includeHidden: false,
      includeChildren: false
    });
    var wasTracked = buildTrackedTest(configItems || [], logMap || {});
    var loggedDays = 0;
    var moodDays = 0;
    var sleepDays = 0;
    var symptomImpactDays = 0;

    for (var i = 0; i < allDates.length; i++) {
      var d = allDates[i];
      var core = coreMap && coreMap[d];
      if (core && hasValue(core.sleep_hours) && !Number.isNaN(Number(core.sleep_hours))) sleepDays++;
      if (core && hasValue(core.mood)) {
        var mv = Number(core.mood);
        if (mv >= 1 && mv <= 5) moodDays++;
      }
      if (isCheckinDay(d, coreMap, logMap)) {
        loggedDays++;
        for (var si = 0; si < symptomItems.length; si++) {
          if (wasTracked(symptomItems[si].item_id, d)) {
            symptomImpactDays++;
            break;
          }
        }
      }
    }

    var tracksMood = moodDays > 0 || symptomItems.length === 0;
    var impactDays = tracksMood ? moodDays : symptomImpactDays;
    var span = allDates.length > 0 ? listDatesBetween(allDates[0] <= ref ? allDates[0] : ref, ref) : [];
    var stab = calcStabilityOnDates(span, coreMap || {});
    var stabilityUnlocked = stab.hasEnoughData;
    var stabilityMissing = stabilityUnlocked ? 0 : stab.missingDays;
    var stabilityCurrent = stabilityUnlocked ? STABILITY_DAYS : Math.max(0, STABILITY_DAYS - stabilityMissing);

    var milestones = [
      {
        id: 'charts',
        target: STATS_CHARTS_DAYS,
        current: Math.min(loggedDays, STATS_CHARTS_DAYS),
        missing: Math.max(0, STATS_CHARTS_DAYS - loggedDays),
        unlocked: loggedDays >= STATS_CHARTS_DAYS,
        metric: 'logged'
      },
      {
        id: 'week',
        target: STATS_WEEK_DAYS,
        current: Math.min(loggedDays, STATS_WEEK_DAYS),
        missing: Math.max(0, STATS_WEEK_DAYS - loggedDays),
        unlocked: loggedDays >= STATS_WEEK_DAYS,
        metric: 'logged'
      },
      {
        id: 'impacts',
        target: MIN_DAYS_FOR_LINKS,
        current: Math.min(impactDays, MIN_DAYS_FOR_LINKS),
        missing: Math.max(0, MIN_DAYS_FOR_LINKS - impactDays),
        unlocked: impactDays >= MIN_DAYS_FOR_LINKS,
        metric: tracksMood ? 'mood' : 'logged'
      }
    ];
    if (tracksMood) {
      milestones.push({
        id: 'stability',
        target: STABILITY_DAYS,
        current: stabilityCurrent,
        missing: stabilityMissing,
        unlocked: stabilityUnlocked,
        metric: 'mood'
      });
    }

    var next = null;
    var unlockedCount = 0;
    for (var j = 0; j < milestones.length; j++) {
      if (milestones[j].unlocked) unlockedCount++;
      else if (!next) next = milestones[j];
    }

    return {
      loggedDays: loggedDays,
      moodDays: moodDays,
      sleepDays: sleepDays,
      tracksMood: tracksMood,
      milestones: milestones,
      next: next,
      unlockedCount: unlockedCount,
      totalMilestones: milestones.length,
      allUnlocked: !next
    };
  }

  /** Counts unanswered tracked, unpaused main habits on a check-in day (0 for empty or auto-only days). */
  function unfinishedHabitsOn(ymd, configItems, coreMap, logMap) {
    if (!parseYMD(ymd) || !isCheckinDay(ymd, coreMap, logMap)) return 0;
    var wasTracked = buildTrackedTest(configItems || [], logMap || {});
    var dayLog = (logMap && logMap[ymd]) || {};
    var habits = getFilteredItems(configItems || [], { block: 'habits', includeHidden: false, includeChildren: false });
    var count = 0;
    for (var i = 0; i < habits.length; i++) {
      var h = habits[i];
      if (!wasTracked(h.item_id, ymd) || isPaused(h, ymd)) continue;
      if (Number(dayLog[h.item_id] || 0) === 0) count++;
    }
    return count;
  }

  /** Monotonically merges two periodic check-in states across devices. */
  function mergePulseState(a, b) {
    var x = a && typeof a === 'object' ? a : {};
    var y = b && typeof b === 'object' ? b : {};
    var xm = Number(x.lastMilestone) || 0;
    var ym = Number(y.lastMilestone) || 0;
    var lastMilestone = Math.max(xm, ym);
    var xd = parseYMD(x.lastAnsweredDate) ? x.lastAnsweredDate : '';
    var yd = parseYMD(y.lastAnsweredDate) ? y.lastAnsweredDate : '';
    var lastAnsweredDate = xd >= yd ? xd : yd;
    var xs = parseYMD(x.snoozedUntil) ? x.snoozedUntil : '';
    var ys = parseYMD(y.snoozedUntil) ? y.snoozedUntil : '';
    var snoozedUntil = xm > ym ? xs : ym > xm ? ys : (xs >= ys ? xs : ys);
    return {
      lastMilestone: lastMilestone,
      lastAnsweredDate: lastAnsweredDate,
      snoozedUntil: snoozedUntil
    };
  }

  /** Highest periodic check-in milestone reached for `loggedDays` (10, 30, 60, 120, 210, ...). */
  function highestPulseMilestone(loggedDays) {
    var days = Math.max(0, Math.floor(Number(loggedDays) || 0));
    var best = 0;
    for (var i = 0; i < PULSE_MILESTONES.length; i++) {
      if (days >= PULSE_MILESTONES[i]) best = PULSE_MILESTONES[i];
    }
    if (days >= 120) {
      best = 120 + Math.floor((days - 120) / 90) * 90;
    }
    return best;
  }

  /** Bracket of active check-in days for privacy-preserving usage counts. */
  function daysActiveBucket(loggedDays) {
    var d = Math.max(0, Math.floor(Number(loggedDays) || 0));
    if (d <= 0) return '0';
    if (d <= 2) return '1-2';
    if (d <= 6) return '3-6';
    if (d <= 29) return '7-29';
    return '30+';
  }

  /** Decides whether an occasional helpfulness check-in should be offered at this milestone. */
  function computeFeedbackPrompt(params) {
    var p = params || {};
    if (p.enabled === false) return { show: false, milestone: 0 };
    var today = parseYMD(p.today) ? p.today : todayYMD();
    var m = highestPulseMilestone(p.loggedDays);
    var st = p.state || {};
    var lastMilestone = Number(st.lastMilestone) || 0;
    if (m === 0 || m <= lastMilestone) return { show: false, milestone: 0 };
    if (st.snoozedUntil && parseYMD(st.snoozedUntil) && today < st.snoozedUntil) {
      return { show: false, milestone: 0 };
    }
    if (st.lastAnsweredDate && parseYMD(st.lastAnsweredDate)) {
      if (dayNumber(today) - dayNumber(st.lastAnsweredDate) < PULSE_COOLDOWN_DAYS) {
        return { show: false, milestone: 0 };
      }
    }
    return { show: true, milestone: m };
  }

  var TrackerAnalytics = {
    MONTH_NAMES: MONTH_NAMES,
    monthName: monthName,
    monthShort: monthShort,
    WEEKDAY_SHORT: WEEKDAY_SHORT,
    TIMES_OF_DAY: TIMES_OF_DAY,
    symptomTime: symptomTime,
    withSymptomTime: withSymptomTime,
    hasValue: hasValue,
    loggedNumber: loggedNumber,
    numberToLog: numberToLog,
    chanceOf: chanceOf,
    parseYMD: parseYMD,
    formatYMD: formatYMD,
    todayYMD: todayYMD,
    dayOf: dayOf,
    setDayEnd: setDayEnd,
    getDayEnd: getDayEnd,
    parsePauses: parsePauses,
    pausesText: pausesText,
    isPaused: isPaused,
    addPause: addPause,
    endPause: endPause,
    daysInARow: daysInARow,
    hasRestDays: hasRestDays,
    weeksInARow: weeksInARow,
    goalDaysLeft: goalDaysLeft,
    reachedPct: reachedPct,
    addDays: addDays,
    listDatesBetween: listDatesBetween,
    getWeekdayIndexMondayFirst: getWeekdayIndexMondayFirst,
    getWeekMonday: getWeekMonday,
    getMonthBounds: getMonthBounds,
    shiftMonthYM: shiftMonthYM,
    buildMaps: buildMaps,
    isDayCompiled: isDayCompiled,
    isCheckinDay: isCheckinDay,
    buildTrackedTest: buildTrackedTest,
    findNotes: findNotes,
    findItemDetails: findItemDetails,
    averageGapDays: averageGapDays,
    computeItemSummary: computeItemSummary,
    computeItemCounts: computeItemCounts,
    computeItemDetailsReport: computeItemDetailsReport,
    hasWords: hasWords,
    countCheckinsAfter: countCheckinsAfter,
    datesWithData: datesWithData,
    parseHours: parseHours,
    parsePhoneValues: parsePhoneValues,
    arrivesByItself: arrivesByItself,
    lastArrival: lastArrival,
    isLate: isLate,
    sourceState: sourceState,
    phoneItemsToAdd: phoneItemsToAdd,
    normalizeBackup: normalizeBackup,
    mergeBackups: mergeBackups,
    parseSleepFile: parseSleepFile,
    createAppleHealthParser: createAppleHealthParser,
    parseAppleHealthXml: parseAppleHealthXml,
    countAppleHealthImport: countAppleHealthImport,
    parseTimeDiaryBackup: parseTimeDiaryBackup,
    countScreenImport: countScreenImport,
    scaleMax: scaleMax,
    scaleLevel: scaleLevel,
    convertScaleValue: convertScaleValue,
    getFilteredItems: getFilteredItems,
    orderWithChildrenGrouped: orderWithChildrenGrouped,
    dayText: dayText,
    isNewerVersion: isNewerVersion,
    customDateRange: customDateRange,
    resolveDateRange: resolveDateRange,
    computeMoodTimeline: computeMoodTimeline,
    computeMoodCounts: computeMoodCounts,
    computeWeekdayMoods: computeWeekdayMoods,
    computeMoodStability: computeMoodStability,
    computeActivitiesGoalsAndStreaks: computeActivitiesGoalsAndStreaks,
    isAvoid: isAvoid,
    isGood: isGood,
    daysWithout: daysWithout,
    dailyGoal: dailyGoal,
    meetsGoal: meetsGoal,
    computeOftenTogether: computeOftenTogether,
    computeImpacts: computeImpacts,
    computeWeeklyReport: computeWeeklyReport,
    computeSymptomsReport: computeSymptomsReport,
    computeSleepReport: computeSleepReport,
    computeNumbersReport: computeNumbersReport,
    computeFocusReport: computeFocusReport,
    computeUnlockRoadmap: computeUnlockRoadmap,
    unfinishedHabitsOn: unfinishedHabitsOn,
    mergePulseState: mergePulseState,
    highestPulseMilestone: highestPulseMilestone,
    computeFeedbackPrompt: computeFeedbackPrompt,
    daysActiveBucket: daysActiveBucket,
    MIN_GROUP: MIN_GROUP,
    PULSE_SNOOZE_DAYS: PULSE_SNOOZE_DAYS,
    parseFitbitSleepCsv: parseFitbitSleepCsv
  };

  root.TrackerAnalytics = TrackerAnalytics;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrackerAnalytics;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
