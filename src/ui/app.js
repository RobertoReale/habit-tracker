(function (root) {
  'use strict';

  var Seed = root.TrackerSeed;
  var Analytics = root.TrackerAnalytics;
  var Auto = root.TrackerAuto;
  var Charts = root.TrackerCharts;
  var StorageApi = root.TrackerStorage;

  var adapter = StorageApi.createStorageAdapter();
  var prefs = adapter.loadPrefs();

  var state = {
    mode: adapter.isGas ? 'gas' : 'local',
    demo: false,
    noteQuery: '',
    loading: true,
    loadError: '',
    today: Analytics.todayYMD(),
    activeTab: 'today',
    selectedDate: Analytics.todayYMD(),
    weekAnchorDate: Analytics.todayYMD(),
    gridMonthYM: Analytics.todayYMD().slice(0, 7),
    yearView: Number(Analytics.todayYMD().slice(0, 4)),
    gridBlockFilter: 'habits',
    gridShowHidden: false,
    expanded: {},
    statsMoreOpen: false,
    focusSymptomId: '',
    listOpenId: '',
    statsSubtab: 'overview',
    statsPeriod: '30d',
    statsIncludeHidden: false,
    moodChartMode: 'line',
    highlightId: '',
    oftenMood: 4,
    impactFactorCat: 'all',
    impactOutcome: 'mood',
    impactLag: 0,
    reportWeekMonday: Analytics.getWeekMonday(Analytics.todayYMD()),
    symptomsExpandedOverride: {},
    noteExpanded: {},
    hiddenSectionOpen: false,
    diaryWhat: 'social',
    configItems: [],
    dailyCore: [],
    dailyLog: [],
    coreMap: {},
    logMap: {},
    modalItem: null,
    scalePick: null,
    picker: null,
    syncStatus: 'saved',
    syncError: ''
  };

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function rebuildMaps() {
    var built = Analytics.buildMaps(state.dailyCore, state.dailyLog);
    state.coreMap = built.coreMap;
    state.logMap = built.logMap;
  }

  function applyTheme(theme) {
    var t = theme === 'light' ? 'light' : 'dark';
    prefs.theme = t;
    adapter.savePrefs(prefs);
    document.documentElement.setAttribute('data-theme', t);
    var btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.textContent = t === 'dark' ? '☀' : '☾';
      btn.title = t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
      btn.setAttribute('aria-label', btn.title);
    }
  }

  function updateSyncBadge() {
    var btn = document.getElementById('sync-status-btn');
    if (!btn) return;
    btn.className = 'sync-badge ' + state.syncStatus;
    btn.title = 'Save status';
    if (state.syncStatus === 'saving') {
      btn.textContent = 'Saving…';
    } else if (state.syncStatus === 'error') {
      btn.textContent = state.mode === 'gas' ? '⚠ Not synced' : '⚠ Not saved';
      btn.title = state.syncError || 'Tap to retry';
    } else {
      btn.textContent = state.demo ? 'Demo' : state.mode === 'gas' ? '✓ Saved to Sheets' : '✓ Saved';
    }
  }

  function getOrCreateCore(ymd) {
    if (!state.coreMap[ymd]) {
      var rec = {
        date: ymd,
        mood: '',
        sleep_hours: '',
        sleep_source: 'manual',
        screen_hours: '',
        note: '',
        no_symptoms_confirmed: false,
        symptom_time: '',
        symptom_context: '',
        updated_at: new Date().toISOString(),
        auto: ''
      };
      state.dailyCore.push(rec);
      state.coreMap[ymd] = rec;
    }
    return state.coreMap[ymd];
  }

  function setCoreFields(ymd, patch, skipRender) {
    var rec = getOrCreateCore(ymd);
    Object.assign(rec, patch, { updated_at: new Date().toISOString() });
    adapter.queueDayPatch(ymd, patch, null);
    if (!skipRender) render();
  }

  function setLogValues(ymd, logPatch, extraCorePatch, skipRender) {
    if (!state.logMap[ymd]) state.logMap[ymd] = {};
    var keys = Object.keys(logPatch);
    var nowIso = new Date().toISOString();

    for (var i = 0; i < keys.length; i++) {
      var itemId = keys[i];
      var val = Number(logPatch[itemId]);
      if (Number.isNaN(val)) val = 0;

      if (val !== 0) {
        state.logMap[ymd][itemId] = val;
        var found = false;
        for (var j = 0; j < state.dailyLog.length; j++) {
          if (state.dailyLog[j].date === ymd && state.dailyLog[j].item_id === itemId) {
            state.dailyLog[j].value = val;
            state.dailyLog[j].updated_at = nowIso;
            found = true;
            break;
          }
        }
        if (!found) {
          state.dailyLog.push({ date: ymd, item_id: itemId, value: val, updated_at: nowIso });
        }
      } else {
        delete state.logMap[ymd][itemId];
        state.dailyLog = state.dailyLog.filter(function (row) {
          return !(row.date === ymd && row.item_id === itemId);
        });
      }
    }

    if (extraCorePatch) {
      var rec = getOrCreateCore(ymd);
      Object.assign(rec, extraCorePatch, { updated_at: nowIso });
    }

    adapter.queueDayPatch(ymd, extraCorePatch || null, logPatch);
    if (!skipRender) render();
  }

  function formatDisplayDate(ymd) {
    var p = Analytics.parseYMD(ymd);
    if (!p) return ymd;
    var dow = Analytics.WEEKDAY_SHORT[Analytics.getWeekdayIndexMondayFirst(ymd)];
    var mName = Analytics.MONTH_NAMES[p.m - 1];
    return dow + ' ' + p.d + ' ' + mName + ' ' + p.y;
  }

  function formatShortDate(ymd) {
    return ymd ? Number(ymd.slice(8, 10)) + ' ' + Analytics.MONTH_SHORT[Number(ymd.slice(5, 7)) - 1] : '';
  }

  /** Splits items into the groups of their block; ungrouped ones go last. */
  function splitByGroup(items, block) {
    var defs = Seed.GROUPS[block] || [];
    var out = defs.map(function (g) { return { label: g.label, items: [] }; });
    var other = { label: defs.length > 0 ? 'Other' : '', items: [] };
    items.forEach(function (v) {
      var idx = defs.findIndex(function (g) { return g.key === v.group; });
      (idx === -1 ? other : out[idx]).items.push(v);
    });
    return out.concat([other]).filter(function (g) { return g.items.length > 0; });
  }

  function setItemActive(item, active) {
    if (item.active === active) return;
    item.active = active;
    item.archived_at = active ? '' : new Date().toISOString();
  }

  function getItemById(id) {
    for (var i = 0; i < state.configItems.length; i++) {
      if (state.configItems[i].item_id === id) return state.configItems[i];
    }
    return null;
  }

  function renderNavState() {
    var btns = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < btns.length; i++) {
      var target = btns[i].getAttribute('data-nav');
      btns[i].classList.toggle('active', target === state.activeTab);
      if (target === state.activeTab) btns[i].setAttribute('aria-current', 'page');
      else btns[i].removeAttribute('aria-current');
    }
  }

  function renderLocalBanner() {
    if (state.mode !== 'local') return '';
    if (state.demo) {
      return (
        '<div class="local-banner">' +
        '<div><strong>You are viewing sample data.</strong> Your real data is untouched.</div>' +
        '<button type="button" class="btn btn-sm btn-primary" data-action="stop-demo">Exit demo</button>' +
        '</div>'
      );
    }
    if (state.dailyCore.length > 0 || state.dailyLog.length > 0) return renderBackupBanner();
    return (
      '<div class="local-banner">' +
      '<div>Everything stays in this browser. Want to see the grid and charts first?</div>' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="load-demo">View demo</button>' +
      '</div>'
    );
  }

  var BACKUP_EVERY = 14;

  /** Local version only: a browser clean-up deletes the data, so after two weeks of days it asks for a copy. */
  function renderBackupBanner() {
    var last = prefs.lastBackup || '';
    var since = (prefs.backupLater || '') > last ? prefs.backupLater : last;
    if (Analytics.countCheckinsAfter(since, state.coreMap, state.logMap) < BACKUP_EVERY) return '';
    return (
      '<div class="local-banner">' +
      '<div><strong>' + (last ? 'Last backup: ' + esc(formatShortDate(last)) + '.' : 'You have no backup yet.') + '</strong> Your days are only in this browser.</div>' +
      '<div class="local-banner-actions">' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="export-json">Download backup</button>' +
      '<button type="button" class="btn btn-sm" data-action="backup-later">Later</button>' +
      '</div></div>'
    );
  }

  /** The days saved so far are now in a file. */
  function markBackup() {
    if (state.demo) return;
    prefs.lastBackup = state.today;
    adapter.savePrefs(prefs);
  }

  function reloadFrom(data) {
    state.mode = data.mode;
    state.demo = Boolean(data.demo);
    state.configItems = data.configItems;
    state.dailyCore = data.dailyCore;
    state.dailyLog = data.dailyLog;
    rebuildMaps();
    render();
  }

  /** Number with a fixed count of decimals. */
  function num(v, decimals) {
    return Number(v).toFixed(decimals);
  }

  function formatHoursValue(v) {
    return Analytics.hasValue(v) ? String(Math.round(Number(v) * 100) / 100) : '';
  }

  /** `field`: sleep_hours, screen_hours or item:<id>. */
  function autoPill(core, dayLog, field) {
    return Auto.isAutomatic(core, dayLog, field)
      ? ' <span class="pill-badge auto-pill" title="Filled in automatically. Change it and your value stays.">auto</span>'
      : '';
  }

  /** Metrics added by the user: values live in Daily_Log like any other item. */
  function renderCustomMetrics(core, dayLog) {
    return Analytics.getFilteredItems(state.configItems, { block: 'metrics', includeHidden: false })
      .filter(function (v) { return v.item_id !== 'met_screen'; })
      .map(function (v) {
        var val = Number(dayLog[v.item_id] || 0);
        var body = v.input_type === 'number'
          ? '<div class="stepper-row">' +
            '<button type="button" class="btn btn-sm" data-action="step-metric" data-id="' + esc(v.item_id) + '" data-delta="-1" aria-label="Decrease ' + esc(v.name) + '">−1</button>' +
            '<input type="text" inputmode="decimal" autocomplete="off" class="stepper-input" data-metric-id="' + esc(v.item_id) + '" id="metric-' + esc(v.item_id) + '" value="' + esc(val > 0 ? formatHoursValue(val) : '') + '" placeholder="—" aria-label="' + esc(v.name) + '" />' +
            '<button type="button" class="btn btn-sm" data-action="step-metric" data-id="' + esc(v.item_id) + '" data-delta="1" aria-label="Increase ' + esc(v.name) + '">+1</button>' +
            '</div>'
          : '<button type="button" class="btn btn-sm ' + (val > 0 ? 'btn-primary' : '') + '" data-action="toggle-item" data-id="' + esc(v.item_id) + '" aria-pressed="' + (val > 0) + '">Yes</button>';
        return '<div class="metric-box with-chips"><div class="metric-box-head"><span class="metric-label">' + esc(v.name) + autoPill(core, dayLog, 'item:' + v.item_id) + '</span></div>' + body + '</div>';
      }).join('');
  }

  /* ================= SHARED PIECES ================= */
  var phoneQuery = window.matchMedia('(max-width: 640px)');

  function isPhone() {
    return phoneQuery.matches;
  }

  /** Chart plus a line describing the tapped point (phones have no hover). */
  function chartWrap(svg) {
    return '<div class="tip-area svg-chart-wrap">' + svg + '<div class="chart-tip hint" aria-live="polite">Tap the chart to read a day</div></div>';
  }

  /** Shows the first `max` rows; the others behind a button. */
  function limitRows(key, rows, max) {
    if (rows.length <= max + 1) return rows.join('');
    var open = Boolean(state.expanded[key]);
    return (
      (open ? rows : rows.slice(0, max)).join('') +
      '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="' + key + '" aria-expanded="' + open + '">' +
      (open ? 'Show less' : max === 0 ? 'Show (' + rows.length + ')' : 'Show all (' + rows.length + ')') +
      '</button>'
    );
  }

  /** Writes the data of the point closest to the tap under the chart. */
  function showChartTip(area, x, y) {
    var best = null;
    var bestDist = Infinity;
    Array.prototype.forEach.call(area.querySelectorAll('svg title, i[data-tip]'), function (t) {
      var shape = t.tagName.toLowerCase() === 'title' ? t.parentNode : t;
      var r = shape.getBoundingClientRect();
      var dx = r.left + r.width / 2 - x;
      var dy = r.top + r.height / 2 - y;
      // On time charts the day matters most, so horizontal distance weighs more.
      var dist = shape === t ? dx * dx + dy * dy : dx * dx + dy * dy / 400;
      if (dist < bestDist) {
        bestDist = dist;
        best = shape;
      }
    });
    if (!best) return;
    var titleEl = best.querySelector('title');
    var text = titleEl ? titleEl.textContent : best.getAttribute('data-tip');
    var date = text.slice(0, 10);
    var old = area.querySelector('.picked');
    if (old) old.classList.remove('picked');
    best.classList.add('picked');
    var tip = area.querySelector('.chart-tip');
    tip.classList.remove('hint');
    tip.innerHTML = '<span><strong>' + esc(formatDisplayDate(date)) + '</strong>' + esc(text.slice(10)) + '</span>' +
      '<button type="button" class="btn btn-sm" data-action="open-day" data-date="' + esc(date) + '">Open</button>';
  }

  /* ================= VIEW 1: TODAY ================= */

  var ICON_YES = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7"/></svg>';
  var ICON_NO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';

  /** Answer for a habit: >0 done, -1 explicitly not done, 0 no answer. */
  function habitValue(itemId, ymd) {
    return Number((state.logMap[ymd] && state.logMap[ymd][itemId]) || 0);
  }

  /** Tap after tap: empty → ✓ → ✗ → empty (scales go through 1, 2, 3). */
  function nextHabitValue(item, value) {
    if (value < 0) return 0;
    if (item.input_type === 'scale_0_3') return value < 3 ? value + 1 : -1;
    return value === 0 ? 1 : -1;
  }

  function isScale(item) {
    return Boolean(item) && Analytics.scaleMax(item) > 1;
  }

  /** Eleven values are too many to reach tap after tap: the 0-10 scale opens a number pad. */
  function usesPad(item) {
    return Boolean(item) && item.input_type === 'scale_0_10';
  }

  function habitMark(item, value) {
    if (value < 0) return ICON_NO;
    if (value === 0) return '';
    return isScale(item) ? String(value) : ICON_YES;
  }

  function habitAnswerText(item, value) {
    if (value > 0 && isScale(item)) return value + ' out of ' + Analytics.scaleMax(item);
    return value > 0 ? 'done' : value < 0 ? 'not done' : 'not answered';
  }

  /** How many days the Today grid shows at once. */
  function homeColumns() {
    return isPhone() ? (window.innerWidth < 350 ? 4 : 5) : 14;
  }

  /** Small line under the name: weekly goal or current streak. */
  function habitHint(item, ymd) {
    var target = Number(item.weekly_goal);
    if (target > 0) {
      var monday = Analytics.getWeekMonday(ymd);
      var done = Analytics.listDatesBetween(monday, Analytics.addDays(monday, 6)).filter(function (d) {
        return habitValue(item.item_id, d) > 0;
      }).length;
      return done + '/' + target + ' this week';
    }
    var cursor = habitValue(item.item_id, ymd) === 0 ? Analytics.addDays(ymd, -1) : ymd;
    var run = 0;
    while (run < 999 && habitValue(item.item_id, cursor) > 0) {
      run += 1;
      cursor = Analytics.addDays(cursor, -1);
    }
    return run >= 3 ? run + ' days in a row' : '';
  }

  function renderHabitCard(ymd, isToday) {
    var habits = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false });
    var cols = homeColumns();
    var end = state.weekAnchorDate > state.today ? state.today : state.weekAnchorDate;
    var dates = Analytics.listDatesBetween(Analytics.addDays(end, 1 - cols), end);
    var done = habits.filter(function (h) { return habitValue(h.item_id, ymd) > 0; }).length;
    var open = habits.filter(function (h) { return habitValue(h.item_id, ymd) === 0; }).length;
    var wasTracked = Analytics.buildTrackedTest(state.configItems, state.logMap);

    var head = dates.map(function (d) {
      var mood = Seed.MOOD_BY_VALUE[(state.coreMap[d] || {}).mood];
      return (
        '<button type="button" class="day-head' + (d === ymd ? ' selected' : '') + '" data-action="select-day" data-date="' + d + '" aria-pressed="' + (d === ymd) + '" aria-label="' + esc(formatDisplayDate(d)) + '">' +
        '<span>' + Analytics.WEEKDAY_SHORT[Analytics.getWeekdayIndexMondayFirst(d)] + '</span>' +
        '<strong>' + Number(d.slice(8, 10)) + '</strong>' +
        '<i' + (mood ? ' style="background:' + mood.color + '"' : '') + '></i>' +
        '</button>'
      );
    }).join('');

    var rows = habits.map(function (h) {
      var hint = habitHint(h, ymd);
      return (
        '<div class="habit-row"><div class="habit-name">' + esc(h.name) + (hint ? '<small>' + hint + '</small>' : '') + '</div>' +
        dates.map(function (d) {
          var value = habitValue(h.item_id, d);
          var skipped = value === 0 && d < state.today && Analytics.isCheckinDay(d, state.coreMap, state.logMap) && wasTracked(h.item_id, d);
          return (
            '<button type="button" class="day-cell' + (value > 0 ? ' yes' : value < 0 ? ' no' : '') + (d === ymd ? ' selected' : '') + '" data-action="cycle-habit" data-id="' + esc(h.item_id) + '" data-date="' + d + '" aria-label="' +
            esc(h.name + ', ' + formatDisplayDate(d) + ': ' + habitAnswerText(h, value)) + '"><span>' + (skipped ? '·' : habitMark(h, value)) + '</span></button>'
          );
        }).join('') +
        '</div>'
      );
    }).join('');

    return (
      '<section class="card habit-card">' +
      '<div class="week-top-row">' +
      '<div class="date-heading">' + esc(formatDisplayDate(ymd)) + (isToday ? '<span class="today-sep"> · </span><span class="today-tag">Today</span>' : '') + '</div>' +
      '<div class="week-controls">' +
      (!isToday ? '<button type="button" class="btn btn-sm btn-primary" data-action="go-today">Today</button>' : '') +
      '<button type="button" class="btn btn-sm" data-action="shift-week" data-delta="-' + cols + '" aria-label="Previous days">‹</button>' +
      '<button type="button" class="btn btn-sm" data-action="shift-week" data-delta="' + cols + '" aria-label="Next days"' + (end >= state.today ? ' disabled' : '') + '>›</button>' +
      '<span class="date-pick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke-linecap="round"/></svg>' +
      '<input type="date" class="date-picker-input" id="today-date-picker" value="' + esc(ymd) + '" max="' + esc(state.today) + '" aria-label="Pick a date" /></span>' +
      '</div></div>' +
      (habits.length > 0
        ? '<div class="day-progress"><div class="progress-track"><div class="progress-fill positive" style="width:' + Math.round((done / habits.length) * 100) + '%;"></div></div><span>' + done + ' of ' + habits.length + '</span></div>' +
          '<div class="habit-grid" style="--days:' + cols + '"><div class="habit-row habit-head"><div class="habit-name"></div>' + head + '</div>' + rows + '</div>'
        : '<div class="empty-chart-box">Add the first thing to tick every day.</div>') +
      '<div class="habit-foot">' +
      '<button type="button" class="btn btn-sm" data-action="open-add-item">+ Add</button>' +
      (open > 0 && open < habits.length
        ? '<button type="button" class="btn btn-sm" data-action="fill-no">Mark ✗ ' + (open === 1 ? 'the last one' : 'the other ' + open) + '</button>'
        : '') +
      '</div>' +
      '</section>'
    );
  }
  function renderTodayView() {
    var ymd = state.selectedDate;
    var core = state.coreMap[ymd] || {};
    var dayLog = state.logMap[ymd] || {};
    var isToday = ymd === state.today;

    // Mood buttons (1-5)
    var selectedMood = Analytics.hasValue(core.mood) ? Number(core.mood) : 0;
    var moodOrder = [1, 2, 3, 4, 5];
    var moodBtns = moodOrder.map(function (val) {
      var meta = Seed.MOOD_BY_VALUE[val];
      var isSel = selectedMood === val;
      var style = isSel
        ? ' style="background:' + meta.bg + ';border-color:' + meta.border + '"'
        : '';
      return (
        '<button type="button" class="mood-btn' + (isSel ? ' selected' : '') + '" data-action="set-mood" data-mood="' + val + '" aria-pressed="' + isSel + '"' + style + '>' +
        Charts.renderMoodFaceSvg(val, 28) +
        '<span class="mood-btn-label">' + esc(meta.label) + '</span>' +
        '</button>'
      );
    }).join('');

    // Sleep & screen time
    var sleepVal = Analytics.hasValue(core.sleep_hours) ? core.sleep_hours : '';
    var sleepChips = [6, 6.5, 7, 7.5, 8, 8.5].map(function (h) {
      var act = sleepVal !== '' && Math.abs(Number(sleepVal) - h) < 0.01;
      return '<button type="button" class="qchip' + (act ? ' active' : '') + '" data-action="set-sleep" data-val="' + h + '" aria-pressed="' + act + '">' + formatHoursValue(h) + 'h</button>';
    }).join('');

    var screenCfg = getItemById('met_screen');
    var screenHtml = '';
    if (screenCfg && screenCfg.active) {
      var screenVal = Analytics.hasValue(core.screen_hours) ? core.screen_hours : '';
      if (screenCfg.input_type === 'boolean') {
        var screenYes = screenVal !== '' && Number(screenVal) > 0;
        var screenNo = screenVal !== '' && Number(screenVal) === 0;
        screenHtml =
          '<div class="metric-box">' +
          '<div class="metric-box-head"><span class="metric-label">' + esc(screenCfg.name) + autoPill(core, dayLog, 'screen_hours') + '</span><span class="pill-badge">Yes / No</span></div>' +
          '<div class="quick-chips">' +
          '<button type="button" class="btn btn-sm ' + (screenNo ? 'btn-positive' : '') + '" data-action="set-screen" data-val="0">No / A little</button>' +
          '<button type="button" class="btn btn-sm ' + (screenYes ? 'btn-primary' : '') + '" data-action="set-screen" data-val="1">Yes</button>' +
          '</div>' +
          '</div>';
      } else {
        var screenChips = [0, 0.5, 1, 1.5, 2, 3].map(function (h) {
          var act = screenVal !== '' && Math.abs(Number(screenVal) - h) < 0.01;
          return '<button type="button" class="qchip' + (act ? ' active' : '') + '" data-action="set-screen" data-val="' + h + '" aria-pressed="' + act + '">' + formatHoursValue(h) + 'h</button>';
        }).join('');
        screenHtml =
          '<div class="metric-box with-chips">' +
          '<div class="metric-box-head"><span class="metric-label">' + esc(screenCfg.name) + autoPill(core, dayLog, 'screen_hours') + '</span><span class="pill-badge">Hours</span></div>' +
          '<div class="stepper-row">' +
          '<button type="button" class="btn btn-sm" data-action="step-screen" data-delta="-0.25" aria-label="Remove 15 minutes">−15m</button>' +
          '<input type="text" inputmode="text" autocomplete="off" class="stepper-input" id="screen-input" value="' + esc(formatHoursValue(screenVal)) + '" placeholder="hours" aria-label="' + esc(screenCfg.name + ' in hours, for example 1.5 or 1:30') + '" />' +
          '<button type="button" class="btn btn-sm" data-action="step-screen" data-delta="0.25" aria-label="Add 15 minutes">+15m</button>' +
          '</div>' +
          '<div class="quick-chips">' + screenChips + '</div>' +
          '</div>';
      }
    }

    var noteOpen = Boolean(state.noteExpanded[ymd] || (core.note && core.note.trim() !== ''));
    var noteHtml =
      '<div class="note-box">' +
      '<button type="button" class="btn btn-sm" data-action="toggle-note" aria-expanded="' + noteOpen + '">' +
      (noteOpen ? '▾ Daily note' : '+ Add a daily note') +
      '</button>' +
      (noteOpen
        ? '<textarea class="note-textarea" id="daily-note-input" aria-label="Daily note" placeholder="A key event of the day (optional)...">' +
          esc(core.note || '') +
          '</textarea>'
        : '') +
      '</div>';

    function renderGroups(items, block, renderChip) {
      return splitByGroup(items, block).map(function (g, idx, all) {
        return (
          '<div class="habit-group">' +
          (all.length > 1 ? '<div class="habit-group-title">' + esc(g.label) + '</div>' : '') +
          '<div class="chips-grid">' + g.items.map(renderChip).join('') + '</div>' +
          '</div>'
        );
      }).join('');
    }

    // Symptoms (one tap + intensity, collapses on a calm day)
    var allActiveSymptoms = Analytics.getFilteredItems(state.configItems, {
      block: 'symptoms',
      includeHidden: false
    });
    var mainSymptoms = allActiveSymptoms.filter(function (s) { return !s.parent_id; });
    var anySymptomPositive = allActiveSymptoms.some(function (s) {
      return Number(dayLog[s.item_id] || 0) > 0;
    });
    var isCalmCollapsed =
      Boolean(core.no_symptoms_confirmed) &&
      !anySymptomPositive &&
      !state.symptomsExpandedOverride[ymd];

    var symptomsBodyHtml = '';
    if (isCalmCollapsed) {
      symptomsBodyHtml =
        '<div class="calm-banner">' +
        '<span class="calm-banner-text">✓ No symptoms</span>' +
        '<button type="button" class="btn btn-sm" data-action="expand-symptoms">Edit</button>' +
        '</div>';
    } else {
      var renderSymptomChip = function (sym) {
        var val = Number(dayLog[sym.item_id] || 0);
        var isOn = val > 0;
        var activeClass = '';
        if (isOn) {
          activeClass = ' active-lvl-' + Analytics.scaleLevel(sym, val);
        }
        var intensityBar = '';
        if (sym.input_type === 'scale_0_3' && isOn) {
          var sLabels = Seed.SCALE_0_3_LABELS.negative;
          intensityBar =
            '<div class="intensity-bar">' +
            [1, 2, 3].map(function (lvl) {
              return '<button type="button" class="int-btn' + (val === lvl ? ' selected' : '') + '" data-action="set-item-val" data-id="' + esc(sym.item_id) + '" data-val="' + lvl + '">' + esc(sLabels[lvl]) + '</button>';
            }).join('') +
            '<button type="button" class="int-btn-clear" data-action="set-item-val" data-id="' + esc(sym.item_id) + '" data-val="0" aria-label="Clear">✕</button>' +
            '</div>';
        }

        var chipHtml =
          '<div class="tap-chip sym-chip' + activeClass + '">' +
          '<button type="button" class="tap-chip-main" data-action="toggle-item" data-id="' + esc(sym.item_id) + '" aria-pressed="' + isOn + '">' +
          '<span class="tap-chip-left">' +
          '<span class="check-circle">' + (isOn ? (isScale(sym) ? val : '✓') : '') + '</span>' +
          '<span class="tap-chip-name">' + esc(sym.name) + '</span>' +
          '</span>' +
          (isOn && sym.input_type === 'scale_0_3'
            ? '<span class="pill-badge warn">' + esc(Seed.SCALE_0_3_LABELS.negative[val] || val) + '</span>'
            : isOn && usesPad(sym) ? '<span class="pill-badge warn">' + val + ' / 10</span>' : '') +
          '</button>' +
          intensityBar +
          '</div>';

        // Sub-theme chips right under any parent with active children.
        // They only appear when relevant, so ordinary days stay short.
        var kids = allActiveSymptoms.filter(function (k) { return k.parent_id === sym.item_id; });
        if (kids.length > 0 && isOn) {
          chipHtml +=
            '<div class="subthemes-box">' +
            '<span class="subthemes-label">About what?</span>' +
            kids.map(function (kid) {
              var kOn = Number(dayLog[kid.item_id] || 0) > 0;
              return (
                '<button type="button" class="subtheme-chip' + (kOn ? ' active' : '') + '" data-action="toggle-subtheme" data-id="' + esc(kid.item_id) + '" data-parent="' + esc(sym.item_id) + '" aria-pressed="' + kOn + '">' +
                (kOn ? '✓ ' : '') + esc(kid.name) +
                '</button>'
              );
            }).join('') +
            '</div>';
        }
        return chipHtml;
      };

      symptomsBodyHtml = renderGroups(mainSymptoms, 'symptoms', renderSymptomChip);
    }

    // Context (shown when a symptom is present)
    var contextHtml = '';
    if (anySymptomPositive) {
      var curMom = core.symptom_time || '';
      contextHtml =
        '<div class="symptom-context-box">' +
        '<div class="symptom-context-title">When was it, and what was going on? (optional)</div>' +
        '<div class="quick-chips" style="margin-bottom:8px;">' +
        Seed.TIMES_OF_DAY.map(function (m) {
          return (
            '<button type="button" class="qchip' + (curMom === m.key ? ' active' : '') + '" data-action="set-symptom-time" data-moment="' + m.key + '">' +
            esc(m.label) +
            '</button>'
          );
        }).join('') +
        '</div>' +
        '<input type="text" class="text-input" id="symptom-context-input" value="' + esc(core.symptom_context || '') + '" placeholder="E.g. after a long day, skipped lunch..." />' +
        '</div>';
    }

    // Optional box, present only if the personal build defines it
    var infoBoxHtml = '';
    var infoBox = globalThis.TRACKER_INFO_BOX;
    if (infoBox && !prefs.hideSupportBox && infoBox.itemIds.some(function (id) { return Number(dayLog[id] || 0) > 0; })) {
      infoBoxHtml =
        '<div class="support-box"><div>' + infoBox.html + '</div>' +
        '<button type="button" class="btn btn-sm" data-action="hide-support-box">Don\'t show again</button>' +
        '</div>';
    }

    var extraMetrics = screenHtml + renderCustomMetrics(core, dayLog);
    var noted = allActiveSymptoms.filter(function (s) { return !s.parent_id && Number(dayLog[s.item_id] || 0) > 0; }).length +
      (core.note && core.note.trim() !== '' ? 1 : 0);
    var moreOpen = Boolean(prefs.moreOpen);
    var moreParts = [allActiveSymptoms.length > 0 ? 'symptoms' : '', extraMetrics ? 'numbers' : '', 'note'].filter(Boolean);
    var moreTitle = moreParts.join(', ').replace(/, ([^,]*)$/, ' and $1');

    return (
      renderLocalBanner() +
      renderHabitCard(ymd, isToday) +

      '<section class="card">' +
      '<div class="card-header"><h2 class="card-title">' + (isToday ? 'How are you today?' : 'How did it go? · ' + esc(formatShortDate(ymd))) + '</h2></div>' +
      '<div class="mood-row">' + moodBtns + '</div>' +
      '<div class="metric-box with-chips">' +
      '<div class="metric-box-head"><span class="metric-label">Sleep (last night)' + autoPill(core, dayLog, 'sleep_hours') + '</span>' +
      (core.sleep_source === 'fitbit_import' ? '<span class="pill-badge accent">⌚ Fitbit</span>' : '<span class="pill-badge">Hours</span>') +
      '</div>' +
      '<div class="stepper-row">' +
      '<button type="button" class="btn btn-sm" data-action="step-sleep" data-delta="-0.5" aria-label="Remove half an hour">−30m</button>' +
      '<input type="text" inputmode="text" autocomplete="off" class="stepper-input" id="sleep-input" value="' + esc(formatHoursValue(sleepVal)) + '" placeholder="hours" aria-label="Hours of sleep, for example 7.5 or 7:30" />' +
      '<button type="button" class="btn btn-sm" data-action="step-sleep" data-delta="0.5" aria-label="Add half an hour">+30m</button>' +
      '</div>' +
      '<div class="quick-chips">' + sleepChips + '</div>' +
      '</div>' +
      '</section>' +

      '<button type="button" class="more-toggle" data-action="toggle-details" aria-expanded="' + moreOpen + '">' +
      '<span><strong>' + esc(moreTitle.charAt(0).toUpperCase() + moreTitle.slice(1)) + '</strong><small>Optional' + (noted > 0 ? ' · ' + noted + (noted === 1 ? ' thing noted' : ' things noted') : '') + '</small></span>' +
      '<i aria-hidden="true">' + (moreOpen ? '▴' : '▾') + '</i></button>' +
      (moreOpen
        ? '<section class="card">' + (extraMetrics ? '<div class="metrics-split">' + extraMetrics + '</div>' : '') + noteHtml + '</section>' +
          (allActiveSymptoms.length > 0
            ? '<section class="card' + (isCalmCollapsed ? ' calm' : '') + '">' +
              '<div class="card-header keep-row">' +
              '<div><h2 class="card-title">Symptoms</h2><div class="card-subtitle">Tap the ones you had, then pick how strong</div></div>' +
              '<button type="button" class="btn btn-sm ' + (core.no_symptoms_confirmed && !anySymptomPositive ? 'btn-positive' : '') + '" data-action="all-calm-today" aria-pressed="' + Boolean(core.no_symptoms_confirmed && !anySymptomPositive) + '">None today</button>' +
              '</div>' +
              symptomsBodyHtml +
              contextHtml +
              infoBoxHtml +
              '</section>'
            : '')
        : '')
    );
  }

  /* ================= VIEW 2: MONTH GRID ================= */
  function renderMonthView() {
    var bounds = Analytics.getMonthBounds(state.gridMonthYM);
    var dates = bounds.dates;
    var dayW = window.innerWidth < 768 ? 36 : 30;
    var isCurrentMonth = bounds.ym === state.today.slice(0, 7);
    var wasTracked = Analytics.buildTrackedTest(state.configItems, state.logMap);

    var allItems = Analytics.orderWithChildrenGrouped(
      Analytics.getFilteredItems(state.configItems, {
        includeHidden: state.gridShowHidden,
        includeChildren: true
      })
    ).filter(function (v) {
      if (state.gridBlockFilter === 'all') return true;
      return v.block === state.gridBlockFilter;
    });

    var headCells = dates.map(function (d) {
      var dowIdx = Analytics.getWeekdayIndexMondayFirst(d);
      var isWeekend = dowIdx >= 5;
      var isTodayCol = d === state.today;
      var dayNum = parseInt(d.slice(8, 10), 10);
      var cls = 'grid-day-head' + (isWeekend ? ' weekend' : '') + (isTodayCol ? ' today-col' : '');
      return (
        '<th class="' + cls + '">' +
        '<div style="font-size:9px;color:var(--text-dim);">' + Analytics.WEEKDAY_INITIAL[dowIdx] + '</div>' +
        '<div>' + dayNum + '</div>' +
        '</th>'
      );
    }).join('');

    var compiledDays = dates.filter(function (d) {
      return Analytics.isCheckinDay(d, state.coreMap, state.logMap);
    });

    function meanLabel(field, suffix) {
      var vals = dates
        .map(function (d) { return state.coreMap[d] && state.coreMap[d][field]; })
        .filter(Analytics.hasValue)
        .map(Number);
      if (vals.length === 0) return '—';
      var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
      return 'Average<br/><strong>' + mean.toFixed(1) + suffix + '</strong>';
    }

    function buildRowsForBlock(items, sectionTitle) {
      if (items.length === 0) return '';
      var rows = '<tr class="grid-section-row"><td class="grid-sticky-col">' + esc(sectionTitle) + '</td><td colspan="' + (dates.length + 1) + '"></td></tr>';
      items.forEach(function (item) {
        var activeDaysCount = 0;
        var cells = dates.map(function (d) {
          var dowIdx = Analytics.getWeekdayIndexMondayFirst(d);
          var isWeekend = dowIdx >= 5;
          var isTodayCol = d === state.today;
          var isScreen = item.item_id === 'met_screen';
          var val = isScreen
            ? Number((state.coreMap[d] && state.coreMap[d].screen_hours) || 0)
            : Number((state.logMap[d] && state.logMap[d][item.item_id]) || 0);
          if (val > 0) activeDaysCount++;
          var compiled = Analytics.isCheckinDay(d, state.coreMap, state.logMap) && wasTracked(item.item_id, d);
          var isFuture = d > state.today;

          var mark = '';
          var btnCls = 'grid-cell-btn';
          if (val > 0) {
            if (item.block === 'metrics') {
              mark = item.input_type === 'number' ? formatHoursValue(val) : '✓';
              btnCls += ' grid-mark-num';
            } else if (item.block === 'habits') {
              mark = habitMark(item, val);
              btnCls += ' grid-mark-ok';
            } else {
              mark = isScale(item) ? String(val) : '✓';
              btnCls += ' grid-sym-' + Analytics.scaleLevel(item, val);
            }
          } else if (val < 0) {
            mark = ICON_NO;
            btnCls += ' grid-mark-no';
          } else if (compiled && !isFuture) {
            mark = '·';
            btnCls += ' grid-mark-dot';
          }

          var tdCls = 'grid-cell' + (isWeekend ? ' weekend' : '') + (isTodayCol ? ' today-col' : '');
          return (
            '<td class="' + tdCls + '">' +
            '<button type="button" class="' + btnCls + '" data-action="' + (item.block === 'metrics' ? 'open-day' : 'grid-toggle') + '" data-date="' + d + '" data-id="' + esc(item.item_id) + '"' +
            (isFuture ? ' disabled' : '') + ' title="' + esc(formatDisplayDate(d) + ' — ' + item.name) + '" aria-label="' +
            esc(item.name + ', ' + formatDisplayDate(d) + ': ' + (item.block === 'habits' ? habitAnswerText(item, val) : val > 0 ? (item.input_type === 'boolean' ? 'yes' : formatHoursValue(val)) : 'no')) + '">' +
            mark +
            '</button>' +
            '</td>'
          );
        }).join('');

        var trackedDays = compiledDays.filter(function (d) { return wasTracked(item.item_id, d); }).length;
        var pct = trackedDays > 0 ? Math.min(100, Math.round((activeDaysCount / trackedDays) * 100)) : 0;
        var labelPrefix = item.parent_id ? '↳ ' : '';
        var hiddenTag = item.active ? '' : ' (hidden)';
        rows +=
          '<tr>' +
          '<td class="grid-sticky-col" title="' + esc(item.name) + '">' + esc(labelPrefix + item.name + hiddenTag) + '</td>' +
          cells +
          '<td class="grid-sum-col">' + activeDaysCount + ' <span style="color:var(--text-muted);font-weight:500;">(' + pct + '%)</span></td>' +
          '</tr>';
      });
      return rows;
    }

    var habitRows = buildRowsForBlock(
      allItems.filter(function (v) { return v.block === 'habits'; }),
      'Habits'
    );
    var metricRows = buildRowsForBlock(
      allItems.filter(function (v) { return v.block === 'metrics'; }),
      'Numbers'
    );
    var symRows = buildRowsForBlock(
      allItems.filter(function (v) { return v.block === 'symptoms'; }),
      'Symptoms'
    );

    var allSymptoms = Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeChildren: false });
    var sleepSvg = Charts.renderGridSleepChartSvg(dates, dayW, state.coreMap);
    var moodSvg = Charts.renderGridMoodChartSvg(dates, dayW, state.coreMap, function (d) {
      return allSymptoms.some(function (s) {
        return Analytics.scaleLevel(s, (state.logMap[d] || {})[s.item_id]) >= 2;
      });
    });

    return (
      '<section class="card grid-head">' +
      '<div class="toolbar-row">' +
      '<div class="toolbar-group grid-month">' +
      '<button type="button" class="btn btn-sm" data-action="grid-shift-month" data-delta="-1" aria-label="Previous month">‹</button>' +
      '<strong style="font-size:16px;min-width:140px;text-align:center;">' + esc(bounds.monthName + ' ' + bounds.year) + '</strong>' +
      '<button type="button" class="btn btn-sm" data-action="grid-shift-month" data-delta="1" aria-label="Next month">›</button>' +
      '<button type="button" class="btn btn-sm' + (isCurrentMonth ? ' is-current' : '') + '" data-action="grid-current-month">This month</button>' +
      '</div>' +
      '<div class="toolbar-group">' +
      '<select class="select-input" id="grid-block-filter" aria-label="Which items to show" style="width:auto;min-height:34px;padding:4px 10px;">' +
      '<option value="all"' + (state.gridBlockFilter === 'all' ? ' selected' : '') + '>All items</option>' +
      '<option value="habits"' + (state.gridBlockFilter === 'habits' ? ' selected' : '') + '>Habits only</option>' +
      '<option value="symptoms"' + (state.gridBlockFilter === 'symptoms' ? ' selected' : '') + '>Symptoms only</option>' +
      '</select>' +
      '<label class="toggle-label"><input type="checkbox" id="grid-show-hidden"' + (state.gridShowHidden ? ' checked' : '') + '/> Show hidden items</label>' +
      '</div>' +
      '</div>' +
      '<div class="card-subtitle" style="margin-top:8px;">Tap a cell: ✓ done, ✗ not done, empty. A dot is a logged day with no answer</div>' +
      '</section>' +

      '<div class="grid-scroll-shell" data-month="' + esc(bounds.ym) + '" style="--grid-day-w:' + dayW + 'px">' +
      '<table class="grid-table">' +
      '<thead><tr>' +
      '<th class="grid-sticky-col" style="background:var(--surface-2);">Item / Day</th>' +
      headCells +
      '<th class="grid-sum-col">Total</th>' +
      '</tr></thead>' +
      '<tbody>' + habitRows + symRows + metricRows + '</tbody>' +
      '</table>' +

      '<div class="grid-chart-band">' +
      '<div class="grid-chart-label">' +
      '<div><strong>Sleep (hours)</strong><div style="font-size:10.5px;color:var(--text-muted);">Dashed = 7.5h</div></div>' +
      '<div style="font-size:10.5px;color:var(--text-dim);">0h – 10h</div>' +
      '</div>' +
      sleepSvg +
      '<div class="grid-chart-tail"><div>' + meanLabel('sleep_hours', 'h') + '</div></div>' +
      '</div>' +

      '<div class="grid-chart-band">' +
      '<div class="grid-chart-label">' +
      '<div><strong>Mood (1–5)</strong><div style="font-size:10.5px;color:var(--text-muted);">● orange = strong symptoms</div></div>' +
      '<div style="font-size:10.5px;color:var(--text-dim);">Awful → Great</div>' +
      '</div>' +
      moodSvg +
      '<div class="grid-chart-tail"><div>' + meanLabel('mood', '') + '</div></div>' +
      '</div>' +
      '</div>'
    );
  }

  /* ================= VIEW 3: STATS & REPORTS ================= */
  function renderStatsView() {
    var allDataDates = Object.keys(state.coreMap).concat(Object.keys(state.logMap));
    var range = Analytics.resolveDateRange(state.statsPeriod, state.today, state.gridMonthYM, allDataDates);
    // Current month and year: future days would squash the charts.
    var pastDates = range.dates.filter(function (d) { return d <= state.today; });
    if (pastDates.length > 0) range = Object.assign({}, range, { dates: pastDates });
    // The focus tab needs at least one symptom.
    var focus = getFocusSymptom();
    if (!focus && state.statsSubtab === 'focus') state.statsSubtab = 'overview';

    var headerHtml =
      '<section class="card stats-head' + (state.statsMoreOpen ? ' more-open' : '') + '">' +
      '<div class="toolbar-row" style="margin-bottom:10px;">' +
      '<div class="toolbar-group">' +
      '<select class="select-input" id="stats-period-select" aria-label="Period" style="width:auto;min-height:36px;">' +
      '<option value="7d"' + (state.statsPeriod === '7d' ? ' selected' : '') + '>Last 7 days</option>' +
      '<option value="month"' + (state.statsPeriod === 'month' ? ' selected' : '') + '>Selected month (' + esc(state.gridMonthYM) + ')</option>' +
      '<option value="30d"' + (state.statsPeriod === '30d' ? ' selected' : '') + '>Last 30 days</option>' +
      '<option value="90d"' + (state.statsPeriod === '90d' ? ' selected' : '') + '>Last 90 days</option>' +
      '<option value="year"' + (state.statsPeriod === 'year' ? ' selected' : '') + '>This year</option>' +
      '<option value="all"' + (state.statsPeriod === 'all' ? ' selected' : '') + '>All history</option>' +
      '</select>' +
      '<button type="button" class="btn btn-sm phone-only" data-action="stats-more" aria-expanded="' + state.statsMoreOpen + '">More</button>' +
      '<label class="toggle-label stats-extra"><input type="checkbox" id="stats-include-hidden"' + (state.statsIncludeHidden ? ' checked' : '') + '/> Include hidden items</label>' +
      '</div>' +
      '<div class="toolbar-group stats-extra">' +
      '<button type="button" class="btn btn-sm" data-action="export-csv">⬇ CSV</button>' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="print-report">Print / PDF</button>' +
      '</div>' +
      '</div>' +
      '<div class="subtabs-row">' +
      [['overview', 'Overview'], ['impacts', 'Impacts'], ['report', 'Reports'], ['focus', 'Focus']].filter(function (t) { return t[0] !== 'focus' || focus; }).map(function (t) {
        var on = state.statsSubtab === t[0];
        return '<button type="button" class="subtab-btn' + (on ? ' active' : '') + '" data-action="stats-subtab" data-subtab="' + t[0] + '" aria-pressed="' + on + '">' + t[1] + '</button>';
      }).join('') +
      '</div>' +
      '</section>';

    var bodyHtml = '';
    if (state.statsSubtab === 'focus') bodyHtml = renderStatsFocus(range, focus);
    else if (state.statsSubtab === 'overview') bodyHtml = renderStatsOverview(range);
    else if (state.statsSubtab === 'impacts') bodyHtml = renderStatsImpacts(range);
    else bodyHtml = renderStatsReports(range);

    return headerHtml + bodyHtml;
  }

  function renderEmptyBanner(missingDays, msg) {
    return (
      '<div class="empty-chart-box">' +
      '<strong>More data is needed to draw this chart.</strong><br/>' +
      esc(msg || ('About ' + missingDays + ' more logged days are needed to see reliable trends.')) +
      '</div>'
    );
  }

  /** The symptom shown in the Focus tab: the chosen one, or the first in the list. */
  function getFocusSymptom() {
    var list = Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeHidden: state.statsIncludeHidden, includeChildren: false });
    return list.filter(function (v) { return v.item_id === state.focusSymptomId; })[0] || list[0] || null;
  }

  function renderStatsFocus(range, focus) {
    var name = esc(focus.name);
    var picker =
      '<select class="select-input" id="focus-select" aria-label="Symptom" style="width:auto;min-height:34px;padding:4px 10px;">' +
      Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeHidden: state.statsIncludeHidden, includeChildren: false }).map(function (v) {
        return '<option value="' + esc(v.item_id) + '"' + (v === focus ? ' selected' : '') + '>' + esc(v.name) + '</option>';
      }).join('') + '</select>';
    var rep = Analytics.computeFocusReport(
      focus.item_id,
      range.dates,
      state.configItems,
      state.coreMap,
      state.logMap,
      state.statsIncludeHidden
    );

    if (!rep.hasEnoughData) {
      return '<section class="card"><div class="card-header"><h3 class="card-title">Focus</h3>' + picker + '</div>' +
        renderEmptyBanner(rep.missingDays, 'Log at least 3 full days (' + rep.missingDays + ' to go) to spot times, triggers and protective factors.') +
        '</section>';
    }

    var kpis =
      '<div class="kpi-row">' +
      '<div class="kpi-box"><div class="kpi-label">Days with ' + name + '</div><div class="kpi-val" style="color:var(--orange);">' + rep.episodeCount + ' <span style="font-size:14px;color:var(--text-muted);">of ' + rep.compiledCount + ' (' + rep.episodePct + '%)</span></div></div>' +
      '<div class="kpi-box"><div class="kpi-label">Other days</div><div class="kpi-val" style="color:var(--positive);">' + rep.calmDaysCount + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">Most frequent time of day</div><div class="kpi-val">' + (rep.peakTimeOfDay ? esc(rep.peakTimeOfDay.label) : '—') + '</div><div class="kpi-sub">' + (rep.peakTimeOfDay ? rep.peakTimeOfDay.pct + '% of timed episodes' : 'Use Morning/Afternoon/Evening') + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">Most sensitive day</div><div class="kpi-val">' + (rep.peakWeekday ? esc(rep.peakWeekday.label) : '—') + '</div><div class="kpi-sub">' + (rep.peakWeekday ? rep.peakWeekday.episodeCount + ' episodes (' + rep.peakWeekday.episodePct + '%)' : 'No episodes') + '</div></div>' +
      '</div>';

    var timeBars = rep.timeOfDay.map(function (t) {
      return (
        '<div style="margin-bottom:9px;">' +
        '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:600;"><span>' + esc(t.label) + '</span><span>' + t.count + ' (' + t.pct + '%)</span></div>' +
        '<div class="progress-track"><div class="progress-fill" style="width:' + t.pct + '%;background:var(--orange);"></div></div>' +
        '</div>'
      );
    }).join('');

    var weekdayBars = rep.weekdayStats.map(function (w) {
      return (
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12.5px;">' +
        '<span style="width:32px;font-weight:700;">' + esc(w.label) + '</span>' +
        '<div class="progress-track" style="flex:1;margin-top:0;"><div class="progress-fill" style="width:' + w.episodePct + '%;background:var(--orange);"></div></div>' +
        '<span style="min-width:60px;text-align:right;color:var(--text-muted);">' + w.episodeCount + '/' + w.totalCompiled + ' (' + w.episodePct + '%)</span>' +
        '</div>'
      );
    }).join('');

    var triggersHtml = rep.triggerFactors.length === 0
      ? '<div class="card-subtitle">No clear difference yet between days with it and the others.</div>'
      : limitRows('triggers', rep.triggerFactors.map(function (tf) {
          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(tf.label) + (tf.lowSample ? ' <span class="pill-badge warn">Little data</span>' : '') + '</span>' +
            '<span class="impact-delta bad">+' + tf.diffPct + ' pct. points</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill danger" style="width:' + tf.pctInEpisodes + '%;"></div></div>' +
            '<div class="impact-meta">' +
            '<span>Present on <strong>' + tf.pctInEpisodes + '%</strong> of days with it and <strong>' + tf.pctInCalm + '%</strong> of the others</span>' +
            '</div>' +
            '</div>'
          );
        }), 4);

    var protectiveHtml = rep.protectiveFactors.length === 0
      ? '<div class="card-subtitle">Keep logging habits and sleep to find what goes with better days.</div>'
      : limitRows('protective', rep.protectiveFactors.map(function (pf) {
          var pct = Math.round(pf.orientedEffectPct);
          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(pf.label) + ' <span class="pill-badge">' + esc(pf.lagLabel) + '</span>' + (pf.lowSample ? ' <span class="pill-badge warn">Little data</span>' : '') + '</span>' +
            '<span class="impact-delta good">' + (pf.pctIsMeaningful ? '−' + Math.abs(pct) + '%' : '−' + num(pf.meanWithout - pf.meanWith, 2) + ' pt') + '</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill positive" style="width:' + Math.min(100, Math.abs(pct)) + '%;"></div></div>' +
            '<div class="impact-meta">' +
            '<span>Average level <strong>' + num(pf.meanWith, 1) + '</strong> with, <strong>' + num(pf.meanWithout, 1) + '</strong> without</span>' +
            '<span>' + pf.nWith + ' days with, ' + pf.nWithout + ' without</span>' +
            '</div>' +
            '</div>'
          );
        }), 4);

    var logRows = rep.episodesLog.length === 0
      ? '<div class="card-subtitle">Never logged in this period.</div>'
      : '<div style="overflow-x:auto;"><table class="data-table stack-table"><thead><tr>' +
        '<th>Date</th><th>Intensity</th><th>When</th><th>Sleep (last night / before)</th><th>Context &amp; themes</th>' +
        '</tr></thead><tbody>' +
        rep.episodesLog.slice(0, state.expanded.episodes ? undefined : 5).map(function (ep) {
          var sleepStr = (ep.sleepHours !== null ? formatHoursValue(ep.sleepHours) + 'h' : '—') + ' / ' + (ep.prevSleepHours !== null ? formatHoursValue(ep.prevSleepHours) + 'h' : '—');
          var details = [];
          if (ep.context) details.push(ep.context);
          if (ep.themes.length > 0) details.push('Themes: ' + ep.themes.join(', '));
          if (ep.note) details.push('Note: ' + ep.note);
          return (
            '<tr>' +
            '<td><strong>' + esc(formatShortDate(ep.date)) + '</strong></td>' +
            '<td data-label="Intensity">' + (isScale(focus) ? ep.level + '/' + Analytics.scaleMax(focus) : 'Yes') + '</td>' +
            '<td data-label="When">' + (ep.time ? esc(ep.time) : '—') + '</td>' +
            '<td data-label="Sleep (last night / before)">' + esc(sleepStr) + '</td>' +
            '<td class="wide-cell">' + (details.length > 0 ? esc(details.join(' · ')) : '<span style="color:var(--text-dim);">No notes</span>') + '</td>' +
            '</tr>'
          );
        }).join('') +
        '</tbody></table></div>' +
        (rep.episodesLog.length > 5
          ? '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="episodes" aria-expanded="' + Boolean(state.expanded.episodes) + '">' +
            (state.expanded.episodes ? 'Show less' : 'Show all (' + rep.episodesLog.length + ')') + '</button>'
          : '');

    return (
      '<section class="card">' +
      '<div class="card-header"><div><h3 class="card-title">Focus: ' + name + '</h3><div class="card-subtitle">' + esc(range.label) + ' · When it shows up and what goes with it</div></div>' + picker + '</div>' +
      kpis +
      chartWrap(Charts.renderFocusTimelineSvg(focus.item_id, range.dates, state.coreMap, state.logMap, isPhone(), Analytics.scaleMax(focus))) +
      '<div class="card-subtitle" style="margin-top:6px;">Line = hours of sleep · Orange bars = days with ' + name + '</div>' +
      '</section>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">When it happens (time of day)</h3>' + timeBars + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">Frequency by weekday</h3>' + weekdayBars + '</section>' +
      '</div>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><div class="card-header"><div><h3 class="card-title">What comes with it</h3><div class="card-subtitle">More common on days with it than on others. This is an association, not necessarily the cause</div></div></div>' + triggersHtml + '</section>' +
      '<section class="card"><div class="card-header"><div><h3 class="card-title">When there is less</h3><div class="card-subtitle">Habits and sleep linked to lower levels, on the same or the next day</div></div></div>' + protectiveHtml + '</section>' +
      '</div>' +

      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">Episode log</h3>' + logRows + '</section>'
    );
  }

  /** One square per day of the year, colored by mood. */
  function renderYearCard() {
    var year = state.yearView;
    var count = 0;
    var rows = Analytics.MONTH_SHORT.map(function (name, m) {
      var days = new Date(year, m + 1, 0).getDate();
      var cells = '';
      for (var d = 1; d <= days; d++) {
        var ymd = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        var mood = Seed.MOOD_BY_VALUE[(state.coreMap[ymd] || {}).mood];
        if (mood) count += 1;
        cells += '<i' + (mood
          ? ' style="background:' + mood.color + '" title="' + d + ' ' + name + ': ' + esc(mood.label) + '" data-tip="' + ymd + ': ' + esc(mood.label) + '"'
          : '') + '></i>';
      }
      return '<div class="year-row"><span>' + name + '</span>' + cells + '</div>';
    }).join('');
    var thisYear = Number(state.today.slice(0, 4));
    return (
      '<section class="card">' +
      '<div class="card-header keep-row"><div><h3 class="card-title">Your year in color</h3>' +
      '<div class="card-subtitle">Each square is a day, from 1 to 31</div></div>' +
      '<div class="toolbar-group no-wrap">' +
      '<button type="button" class="btn btn-sm" data-action="year-shift" data-shift="-1" aria-label="Previous year">‹</button>' +
      '<strong>' + year + '</strong>' +
      '<button type="button" class="btn btn-sm" data-action="year-shift" data-shift="1" aria-label="Next year"' + (year >= thisYear ? ' disabled' : '') + '>›</button>' +
      '</div></div>' +
      '<div class="tip-area"><div class="year-grid" role="img" aria-label="Mood in ' + year + ': ' + count + ' days logged">' + rows + '</div>' +
      (count > 0 ? '<div class="chart-tip hint" aria-live="polite">Tap a colored day to read it</div>' : '<div class="chart-tip"></div>') + '</div>' +
      '<div class="year-legend">' + Seed.MOOD_LEVELS.map(function (l) {
        return '<span><i style="background:' + l.color + '"></i>' + esc(l.label) + '</span>';
      }).join('') + '</div>' +
      '</section>'
    );
  }

  /** The main numbers of the period, before the charts. */
  function renderSummaryCard(range, actRes) {
    function avg(dates, field) {
      var vals = (dates || []).map(function (d) { return (state.coreMap[d] || {})[field]; }).filter(Analytics.hasValue).map(Number);
      return vals.length > 0 ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
    }
    function box(label, field, unit) {
      var now = avg(range.dates, field);
      var before = avg(range.prevDates, field);
      var diff = now !== null && before !== null ? now - before : null;
      var sub = diff === null ? '' : Math.abs(diff) < 0.05 ? 'same as before' : (diff > 0 ? '▲ ' : '▼ ') + num(Math.abs(diff), 1) + unit + ' vs before';
      return '<div class="kpi-box"><div class="kpi-label">' + label + '</div><div class="kpi-val">' +
        (now === null ? '—' : num(now, 1) + (unit || '<small> / 5</small>')) + '</div><div class="kpi-sub">' + sub + '</div></div>';
    }
    var compiled = range.dates.filter(function (d) { return Analytics.isCheckinDay(d, state.coreMap, state.logMap); }).length;
    return (
      '<section class="card"><div class="card-header"><div><h3 class="card-title">At a glance</h3><div class="card-subtitle">' + esc(range.label) + '</div></div></div>' +
      '<div class="kpi-row kpi-4" style="margin-bottom:0;">' +
      box('Average mood', 'mood', '') +
      box('Average sleep', 'sleep_hours', 'h') +
      '<div class="kpi-box"><div class="kpi-label">Days logged</div><div class="kpi-val">' + compiled + '<small> of ' + range.dates.length + '</small></div></div>' +
      '<div class="kpi-box"><div class="kpi-label">Good days in a row</div><div class="kpi-val">' + actRes.currentGoodMoodStreak + '</div><div class="kpi-sub">best ' + actRes.bestGoodMoodStreak + '</div></div>' +
      '</div></section>'
    );
  }

  function renderStatsOverview(range) {
    var allTrackable = Analytics.getFilteredItems(state.configItems, {
      includeHidden: state.statsIncludeHidden,
      includeChildren: true
    }).filter(function (v) { return v.block !== 'metrics'; });

    var timeline = Analytics.computeMoodTimeline(range.dates, state.coreMap, state.logMap, state.highlightId);
    var highlightItem = state.highlightId ? getItemById(state.highlightId) : null;
    var counts = Analytics.computeMoodCounts(range.dates, state.coreMap);
    var weekday = Analytics.computeWeekdayMoods(range.dates, state.coreMap);
    var stability = Analytics.computeMoodStability(range.dates, range.prevDates, state.coreMap);
    var actRes = Analytics.computeActivitiesGoalsAndStreaks(
      range.dates,
      state.today,
      state.configItems,
      state.coreMap,
      state.logMap,
      state.statsIncludeHidden
    );
    var often = Analytics.computeOftenTogether(
      range.dates,
      state.oftenMood,
      state.configItems,
      state.coreMap,
      state.logMap,
      state.statsIncludeHidden
    );

    // 1. Mood over time
    var timelineContent = !timeline.hasEnoughData
      ? renderEmptyBanner(timeline.missingDays, 'Log your mood on at least 2 days to draw the chart.')
      : chartWrap(Charts.renderMoodTimelineSvg(timeline.points, state.moodChartMode, highlightItem ? highlightItem.name : '', isPhone())) +
        (highlightItem && timeline.highlightedCount > 0
          ? '<div class="card-subtitle" style="margin-top:8px;">With <strong>' + esc(highlightItem.name) + '</strong> (' + timeline.highlightedCount + ' days): average mood <strong>' +
            (timeline.avgHighlighted !== null ? num(timeline.avgHighlighted, 2) : '—') +
            '</strong> vs other days <strong>' +
            (timeline.avgNonHighlighted !== null ? num(timeline.avgNonHighlighted, 2) : '—') +
            '</strong></div>'
          : '');

    var timelineCard =
      '<section class="card">' +
      '<div class="card-header">' +
      '<div><h3 class="card-title">Mood chart</h3><div class="card-subtitle">' + esc(range.label) + (timeline.avgMood ? ' · Average ' + num(timeline.avgMood, 2) + '/5' : '') + '</div></div>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn btn-sm ' + (state.moodChartMode === 'line' ? 'btn-primary' : '') + '" data-action="chart-mode" data-mode="line">Line</button>' +
      '<button type="button" class="btn btn-sm ' + (state.moodChartMode === 'bar' ? 'btn-primary' : '') + '" data-action="chart-mode" data-mode="bar">Bars</button>' +
      '<select class="select-input" id="highlight-select" aria-label="Highlight an item on the chart" style="width:auto;min-height:34px;padding:4px 10px;">' +
      '<option value="">Highlight activity or symptom...</option>' +
      allTrackable.map(function (v) {
        return '<option value="' + esc(v.item_id) + '"' + (state.highlightId === v.item_id ? ' selected' : '') + '>' + esc(v.name) + '</option>';
      }).join('') +
      '</select>' +
      '</div>' +
      '</div>' +
      timelineContent +
      '</section>';

    // 2. Mood count
    var countsContent = !counts.hasEnoughData
      ? renderEmptyBanner(counts.missingDays)
      : '<div style="display:flex;flex-direction:column;align-items:center;gap:10px;">' +
        '<div class="mood-arc">' + Charts.renderMoodArcSvg(counts.levels, counts.total) + '</div>' +
        '<div class="mood-row" style="width:100%;margin-bottom:0;">' +
        counts.levels.slice().reverse().map(function (lvl) {
          var meta = Seed.MOOD_BY_VALUE[lvl.value];
          return (
            '<div class="mood-btn" style="min-height:66px;cursor:default;">' +
            Charts.renderMoodFaceSvg(lvl.value, 24) +
            '<strong style="font-size:13px;">' + lvl.count + ' <span style="font-size:10.5px;color:var(--text-muted);">(' + lvl.pct + '%)</span></strong>' +
            '<span class="mood-btn-label">' + esc(meta.label) + '</span>' +
            '</div>'
          );
        }).join('') +
        '</div>' +
        '</div>';

    // 3. Average mood Mon-Sun
    var weekdayContent = !weekday.hasEnoughData
      ? renderEmptyBanner(weekday.missingDays)
      : '<div class="svg-chart-wrap">' + Charts.renderWeekdayBarsSvg(weekday.weekdays, weekday.bestDow) + '</div>' +
        '<div class="card-subtitle" style="margin-top:6px;">' +
        (weekday.bestDow ? 'Best day: <strong>' + esc(weekday.bestDow.label) + '</strong> (' + num(weekday.bestDow.avg, 2) + ')' : '') +
        (weekday.worstDow && weekday.bestDow && weekday.worstDow.dowIndex !== weekday.bestDow.dowIndex
          ? ' · Lowest: <strong>' + esc(weekday.worstDow.label) + '</strong> (' + num(weekday.worstDow.avg, 2) + ')'
          : '') +
        '</div>';

    // 4. Mood stability (0-100)
    var stabilityContent = !stability.hasEnoughData
      ? renderEmptyBanner(stability.missingDays, stability.explanation)
      : '<div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;">' +
        '<div><div style="font-size:38px;font-weight:800;line-height:1;color:var(--accent);">' + stability.score + '<span style="font-size:16px;color:var(--text-muted);"> / 100</span></div>' +
        '<div style="margin-top:6px;"><span class="pill-badge accent">' + esc(stability.bandLabel) + '</span>' +
        (stability.delta !== null
          ? ' <span class="pill-badge ' + (stability.delta >= 0 ? 'positive' : 'warn') + '">' + (stability.delta >= 0 ? '+' : '') + stability.delta + ' vs previous period</span>'
          : '') +
        '</div></div>' +
        '<div style="flex:1;min-width:160px;">' + Charts.renderStabilityWaveSvg(stability.vals) + '</div>' +
        '</div>' +
        '<div class="card-subtitle" style="margin-top:8px;">' + esc(stability.explanation) + '</div>';

    // 5. Goals, streaks & activity count
    var goalsHtml = actRes.goals.length === 0
      ? '<div class="card-subtitle" style="margin-bottom:10px;">No weekly goals set (you can add them from Items).</div>'
      : actRes.goals.map(function (g) {
          return (
            '<div style="margin-bottom:10px;">' +
            '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;">' +
            '<span>' + esc(g.name) + '</span>' +
            '<span style="color:' + (g.achieved ? 'var(--positive)' : 'var(--text)') + ';">' + g.doneThisWeek + ' / ' + g.target + ' this week</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill ' + (g.achieved ? 'positive' : '') + '" style="width:' + g.pct + '%;"></div></div>' +
            '</div>'
          );
        }).join('');

    var activitiesHtml = limitRows('activities', actRes.activities.map(function (a) {
      return (
        '<div class="activity-line">' +
        '<div><strong>' + esc(a.name) + '</strong><small>' + (a.currentStreak > 0 ? a.currentStreak + (a.currentStreak === 1 ? ' day' : ' days') + ' in a row · ' : '') + 'best ' + a.maxStreak + '</small></div>' +
        '<div class="strength" role="img" aria-label="Strength ' + a.strength + ' out of 100"><div class="strength-bar"><i style="width:' + a.strength + '%"></i></div><small>' + a.strength + '</small></div>' +
        '<span><strong>' + a.count + '×</strong> ' + a.pct + '%</span>' +
        '</div>'
      );
    }), 6);

    // 6. Often together
    var oftenButtons = [5, 4, 3, 2, 1].map(function (mv) {
      var mMeta = Seed.MOOD_BY_VALUE[mv];
      return (
        '<button type="button" class="btn btn-sm ' + (state.oftenMood === mv ? 'btn-primary' : '') + '" data-action="often-mood" data-mood="' + mv + '">' +
        esc(mMeta.label) +
        '</button>'
      );
    }).join('');

    var oftenList = !often.hasEnoughData
      ? '<div class="empty-chart-box" style="margin-top:10px;">No days with this mood in the selected period.</div>'
      : often.items.length === 0
      ? '<div class="card-subtitle" style="margin-top:10px;">No activity or symptom logged on these days.</div>'
      : '<div style="display:flex;flex-wrap:wrap;gap:7px;margin-top:10px;">' +
        often.items.slice(0, 8).map(function (it) {
          var cls = it.block === 'habits' ? 'positive' : 'warn';
          return '<span class="pill-badge ' + cls + '">' + esc(it.name) + ' · ' + it.count + '× (' + it.pct + '%)</span>';
        }).join('') +
        '</div>';

    return (
      renderSummaryCard(range, actRes) +
      timelineCard +
      renderYearCard() +
      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">Mood count</h3>' + countsContent + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">Average mood by weekday</h3>' + weekdayContent + '</section>' +
      '</div>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">Mood stability</h3>' + stabilityContent + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">Goals this week</h3>' +
      goalsHtml +
      '</section>' +
      '</div>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title">How often</h3><div class="card-subtitle" style="margin-bottom:8px;">The bar is the strength of the habit, 0–100: it grows each time and drops only a little when you miss a day</div>' + (activitiesHtml || '<div class="card-subtitle">No activity in this period.</div>') + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:8px;">Often together</h3><div class="card-subtitle" style="margin-bottom:8px;">What comes up most often when you feel:</div><div class="toolbar-group">' + oftenButtons + '</div>' + oftenList + '</section>' +
      '</div>'
    );
  }

  function renderStatsImpacts(range) {
    var symptomOptions = Analytics.getFilteredItems(state.configItems, {
      block: 'symptoms',
      includeHidden: state.statsIncludeHidden,
      includeChildren: true
    });

    var res = Analytics.computeImpacts({
      dates: range.dates,
      factorCategory: state.impactFactorCat,
      outcomeTarget: state.impactOutcome,
      lagDays: state.impactLag,
      configItems: state.configItems,
      coreMap: state.coreMap,
      logMap: state.logMap,
      includeHidden: state.statsIncludeHidden
    });

    var controls =
      '<section class="card">' +
      '<div class="card-header"><div><h3 class="card-title">Impacts</h3><div class="card-subtitle">Average on days with and without each factor. It shows what goes together, not what causes what</div></div></div>' +
      '<div class="toolbar-group impact-controls" style="gap:10px;">' +
      '<label style="font-size:13px;font-weight:700;">How ' +
      '<select class="select-input" id="impact-factor-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="all"' + (state.impactFactorCat === 'all' ? ' selected' : '') + '>All factors</option>' +
      '<option value="habits"' + (state.impactFactorCat === 'habits' ? ' selected' : '') + '>Habits</option>' +
      '<option value="sleep"' + (state.impactFactorCat === 'sleep' ? ' selected' : '') + '>Sleep ranges</option>' +
      '<option value="screen_hours"' + (state.impactFactorCat === 'screen_hours' ? ' selected' : '') + '>Screen time</option>' +
      '<option value="metrics"' + (state.impactFactorCat === 'metrics' ? ' selected' : '') + '>Other metrics</option>' +
      '<option value="symptoms"' + (state.impactFactorCat === 'symptoms' ? ' selected' : '') + '>Symptoms</option>' +
      '</select></label>' +

      '<label style="font-size:13px;font-weight:700;">relate to ' +
      '<select class="select-input" id="impact-outcome-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="mood"' + (state.impactOutcome === 'mood' ? ' selected' : '') + '>Mood (1–5)</option>' +
      '<option value="symptom_index"' + (state.impactOutcome === 'symptom_index' ? ' selected' : '') + '>Overall symptom index</option>' +
      symptomOptions.map(function (s) {
        return '<option value="' + esc(s.item_id) + '"' + (state.impactOutcome === s.item_id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('') +
      '</select></label>' +

      '<label style="font-size:13px;font-weight:700;">on the ' +
      '<select class="select-input" id="impact-lag-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="0"' + (state.impactLag === 0 ? ' selected' : '') + '>Same day</option>' +
      '<option value="1"' + (state.impactLag === 1 ? ' selected' : '') + '>Next day</option>' +
      '</select></label>' +
      '</div>' +
      '</section>';

    if (!res.hasEnoughData) {
      return controls + '<section class="card">' + renderEmptyBanner(res.missingDays, 'At least 5 logged days with the selected outcome are needed to compute impacts (' + res.missingDays + ' to go).') + '</section>';
    }

    function impactRows(list) {
      return list.map(function (f) {
          var isGood = f.isImprovement === true;
          var isBad = f.isImprovement === false;
          var colorCls = isGood ? 'good' : isBad ? 'bad' : '';
          var pctRounded = Math.round(f.deltaPct);
          var signAbs = (f.deltaAbs > 0 ? '+' : '') + num(f.deltaAbs, 2);
          var signPct = (pctRounded > 0 ? '+' : '') + pctRounded + '%';
          var barHalfWidth = Math.min(48, Math.max(4, Math.abs(f.orientedEffectPct) * 0.48));
          var fillStyle = isGood
            ? 'left:50%;width:' + barHalfWidth.toFixed(1) + '%;'
            : 'right:50%;width:' + barHalfWidth.toFixed(1) + '%;';

          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(f.label) + (f.lowSample ? ' <span class="pill-badge warn">Little data</span>' : '') + '</span>' +
            '<span class="impact-delta ' + colorCls + '">' + (f.pctIsMeaningful
              ? esc(signPct) + ' <span style="font-size:11.5px;font-weight:600;color:var(--text-muted);">(' + esc(signAbs) + ' pt)</span>'
              : esc(signAbs) + ' pt') + '</span>' +
            '</div>' +
            '<div class="diverge-track"><div class="diverge-center"></div><div class="diverge-fill ' + colorCls + '" style="' + fillStyle + '"></div></div>' +
            '<div class="impact-meta">' +
            '<span>Average <strong>' + num(f.meanWith, 1) + '</strong> with, <strong>' + num(f.meanWithout, 1) + '</strong> without</span>' +
            '<span>' + f.nWith + ' days with, ' + f.nWithout + ' without</span>' +
            '</div>' +
            '</div>'
          );
      });
    }

    if (res.factors.length === 0) {
      return controls + '<section class="card"><div class="empty-chart-box">No factor has both days with it and days without it in this period yet.</div></section>';
    }

    var better = res.factors.filter(function (f) { return !f.lowSample && f.isImprovement === true; });
    var worse = res.factors.filter(function (f) { return !f.lowSample && f.isImprovement === false; });
    var rest = res.factors.filter(function (f) { return better.indexOf(f) === -1 && worse.indexOf(f) === -1; });

    function impactCard(key, title, list, max) {
      return '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + title + '</h3>' +
        (list.length > 0 ? limitRows(key, impactRows(list), max) : '<div class="card-subtitle">Nothing clear yet in this period.</div>') +
        '</section>';
    }

    return (
      controls +
      '<div class="stats-grid-2">' +
      impactCard('better', 'When things go better', better, 5) +
      impactCard('worse', 'When things go worse', worse, 5) +
      '</div>' +
      (rest.length > 0 ? impactCard('rest', 'Little data or no difference', rest, 0) : '')
    );
  }

  function formatIntensity(row) {
    if (row.daysCount === 0 || !isScale(row.item)) return '—';
    return num(row.avgIntensity, 1) + ' / ' + Analytics.scaleMax(row.item);
  }

  function renderStatsReports(range) {
    var weekly = Analytics.computeWeeklyReport(state.reportWeekMonday, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var symRep = Analytics.computeSymptomsReport(range.dates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var sleepRep = Analytics.computeSleepReport(range.dates, state.configItems, state.coreMap, state.logMap);

    var weeklyBody = !weekly.hasEnoughData
      ? renderEmptyBanner(weekly.missingDays, 'Log at least 2 days this week to get the weekly report.')
      : '<div class="kpi-row">' +
        '<div class="kpi-box"><div class="kpi-label">Average mood</div><div class="kpi-val">' + (weekly.avgMood !== null ? num(weekly.avgMood, 2) : '—') + '</div><div class="kpi-sub">' + (weekly.deltaMood !== null ? (weekly.deltaMood >= 0 ? '+' : '') + num(weekly.deltaMood, 2) + ' vs last week' : 'First period') + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">Average sleep</div><div class="kpi-val">' + (weekly.avgSleep !== null ? num(weekly.avgSleep, 1) + 'h' : '—') + '</div><div class="kpi-sub">' + (weekly.deltaSleep !== null ? (weekly.deltaSleep >= 0 ? '+' : '') + num(weekly.deltaSleep, 1) + 'h vs last week' : 'First period') + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">Symptom-free days</div><div class="kpi-val">' + weekly.symptomFreeDays + '<small> of ' + weekly.compiledDays + '</small></div><div class="kpi-sub">' + weekly.daysWithSymptoms + (weekly.daysWithSymptoms === 1 ? ' day' : ' days') + ' with symptoms</div></div>' +
        '</div>' +
        '<div class="card-subtitle"><strong>Top 3 habits:</strong> ' +
        (weekly.topHabits.length > 0 ? weekly.topHabits.map(function (h) { return esc(h.name) + ' (' + h.count + '×)'; }).join(', ') : 'None') +
        '</div>' +
        (weekly.topSymptoms.length > 0
          ? '<div class="card-subtitle"><strong>Most frequent symptoms:</strong> ' +
            weekly.topSymptoms.map(function (s) { return esc(s.name) + ' (' + s.count + '×)'; }).join(', ') + '</div>'
          : '');

    var symBody = !symRep.hasEnoughData
      ? renderEmptyBanner(symRep.missingDays)
      : '<div class="kpi-row">' +
        '<div class="kpi-box"><div class="kpi-label">Symptom-free days</div><div class="kpi-val" style="color:var(--positive);">' + symRep.symptomFreeDays + ' (' + symRep.symptomFreePct + '%)</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">Confirmed with “None today”</div><div class="kpi-val">' + symRep.confirmedNoneDays + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">Days logged in the period</div><div class="kpi-val">' + symRep.compiledCount + '</div></div>' +
        '</div>' +
        '<div style="overflow-x:auto;"><table class="data-table sym-table"><thead><tr><th>Symptom / Theme</th><th>Trend</th><th>Days</th><th>%</th><th>Average intensity</th></tr></thead><tbody>' +
        symRep.breakdown.filter(function (row) { return row.daysCount > 0; }).map(function (row) {
          var prefix = row.parent_id ? '↳ ' : '';
          return (
            '<tr><td>' + esc(prefix + row.name) + (isScale(row.item) ? '<small class="phone-only">intensity ' + formatIntensity(row) + '</small>' : '') + '</td><td>' + Charts.renderSymptomTrendSvg(row.series, row.name, Analytics.scaleMax(row.item)) + '</td><td>' + row.daysCount + '</td><td>' + row.pct + '%</td><td>' +
            formatIntensity(row) +
            '</td></tr>'
          );
        }).join('') +
        '</tbody></table></div>' +
        (symRep.breakdown.some(function (row) { return row.daysCount === 0; })
          ? '<div class="card-subtitle" style="margin-top:8px;"><strong>Never present:</strong> ' +
            esc(symRep.breakdown.filter(function (row) { return row.daysCount === 0; }).map(function (row) { return row.name; }).join(', ')) + '</div>'
          : '') +
        '<h4 class="sub-heading">Linked to more or fewer symptoms</h4>' +
        (symRep.topFactors.length === 0
          ? '<div class="card-subtitle">At least 3 days with and 3 without the same factor are needed.</div>'
          : symRep.topFactors.map(function (f) {
              return '<div class="factor-line"><span>' + esc(f.label) + '</span><span class="impact-delta ' +
                (f.isImprovement ? 'good">fewer' : 'bad">more') + ' symptoms</span><span class="card-subtitle">index ' +
                num(f.meanWith, 1) + ' with, ' + num(f.meanWithout, 1) + ' without (' + f.nWith + '/' + f.nWithout + ' days)</span></div>';
            }).join(''));

    var sleepBody = !sleepRep.hasEnoughData
      ? renderEmptyBanner(sleepRep.missingDays, 'At least 3 logged nights are needed for the sleep report.')
      : '<div class="kpi-row">' +
        '<div class="kpi-box"><div class="kpi-label">Average sleep</div><div class="kpi-val">' + num(sleepRep.avgSleep, 1) + 'h</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">Min / Max</div><div class="kpi-val">' + formatHoursValue(sleepRep.minSleep) + ' – ' + formatHoursValue(sleepRep.maxSleep) + 'h</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">Nights logged</div><div class="kpi-val">' + sleepRep.count + '</div></div>' +
        '</div>' +
        chartWrap(Charts.renderSleepTrendSvg(sleepRep.series, isPhone())) +
        '<div style="overflow-x:auto;margin-top:12px;"><table class="data-table stack-table"><thead><tr><th>Sleep range</th><th>Nights</th><th>Same-day mood</th><th>Next-day mood</th><th>% Days with symptoms</th></tr></thead><tbody>' +
        sleepRep.buckets.filter(function (b) { return b.nights > 0; }).map(function (b) {
          return (
            '<tr><td><strong>' + esc(b.label) + ' of sleep</strong></td><td data-label="Nights">' + b.nights + '</td>' +
            '<td data-label="Mood that day">' + (b.avgMoodSameDay !== null ? num(b.avgMoodSameDay, 2) : '—') + '</td>' +
            '<td data-label="Mood the next day">' + (b.avgMoodNextDay !== null ? num(b.avgMoodNextDay, 2) : '—') + '</td>' +
            '<td data-label="Days with symptoms">' + (b.symptomPct !== null ? b.symptomPct + '%' : '—') + '</td></tr>'
          );
        }).join('') +
        '</tbody></table></div>';

    return (
      '<section class="card">' +
      '<div class="card-header keep-row">' +
      '<div><h3 class="card-title">Weekly report</h3><div class="card-subtitle">' + esc(formatShortDate(weekly.weekStart) + ' – ' + formatShortDate(weekly.weekEnd)) + '</div></div>' +
      '<div class="toolbar-group no-wrap">' +
      '<button type="button" class="btn btn-sm" data-action="report-shift-week" data-delta="-7" aria-label="Previous week">‹</button>' +
      '<button type="button" class="btn btn-sm" data-action="report-shift-week" data-delta="7" aria-label="Next week">›</button>' +
      '</div>' +
      '</div>' +
      weeklyBody +
      '</section>' +

      '<section class="card"><div class="card-header"><div><h3 class="card-title">Symptom report</h3><div class="card-subtitle">' + esc(range.label) + '</div></div></div>' + symBody + '</section>' +
      '<section class="card"><div class="card-header"><div><h3 class="card-title">Sleep report</h3><div class="card-subtitle">' + esc(range.label) + '</div></div></div>' + sleepBody + '</section>' +
      renderNotesCard()
    );
  }

  /** The notes of every day, not only of the chosen period: looking for one matters more than when it was. */
  function renderNotesList() {
    var found = Analytics.findNotes(state.dailyCore, state.noteQuery);
    if (found.length === 0) return '<div class="card-subtitle">No note with these words.</div>';
    return limitRows('notes', found.map(function (n) {
      var mood = Seed.MOOD_BY_VALUE[n.mood];
      return (
        '<button type="button" class="note-line" data-action="open-day" data-date="' + esc(n.date) + '">' +
        '<small><i' + (mood ? ' style="background:' + mood.color + '"' : '') + '></i>' + esc(formatDisplayDate(n.date)) + '</small>' +
        '<span>' + esc(n.note) + '</span></button>'
      );
    }), 8);
  }

  function renderNotesCard() {
    var total = Analytics.findNotes(state.dailyCore, '').length;
    if (total === 0) return '';
    return (
      '<section class="card"><div class="card-header"><div><h3 class="card-title">Notes</h3>' +
      '<div class="card-subtitle">All ' + total + ', newest first. Tap one to open its day</div></div></div>' +
      '<input type="search" class="text-input" id="note-search" value="' + esc(state.noteQuery) + '" placeholder="Search your notes" aria-label="Search your notes" />' +
      '<div id="note-list">' + renderNotesList() + '</div></section>'
    );
  }

  /* ================= VIEW 4: ITEMS & SETTINGS ================= */
  function renderListView() {
    var activeItems = Analytics.orderWithChildrenGrouped(
      Analytics.getFilteredItems(state.configItems, { includeHidden: false })
    );
    var hiddenItems = state.configItems.filter(function (v) { return !v.active; });

    function renderGroupCard(title, block) {
      var list = activeItems.filter(function (v) { return v.block === block; });
      var titleBefore = {};
      var mains = list.filter(function (v) { return !v.parent_id || !getItemById(v.parent_id); });
      var ordered = [];
      splitByGroup(mains, block).forEach(function (g, idx, all) {
        if (all.length > 1) titleBefore[g.items[0].item_id] = g.label;
        g.items.forEach(function (v) {
          ordered.push(v);
          list.forEach(function (kid) { if (kid.parent_id === v.item_id) ordered.push(kid); });
        });
      });
      var rows = ordered.map(function (v) {
        var groupTitle = titleBefore[v.item_id]
          ? '<div class="habit-group-title">' + esc(titleBefore[v.item_id]) + '</div>'
          : '';
        var typeBadge = isScale(v) ? '0–' + Analytics.scaleMax(v) + ' scale' : v.input_type === 'number' ? 'Hours / Number' : 'Yes/No tick';
        var siblings = getSiblings(v);
        var sibIdx = siblings.findIndex(function (s) { return s.item_id === v.item_id; });
        return (
          groupTitle +
          '<div class="list-item-row can-open' + (state.listOpenId === v.item_id ? ' open' : '') + '">' +
          '<div class="list-item-info">' +
          '<div class="list-item-title">' + (v.parent_id ? '↳ ' : '') + esc(v.name) + '</div>' +
          '<div class="list-item-meta">' +
          '<span class="pill-badge">' + esc(typeBadge) + '</span>' +
          (v.weekly_goal ? '<span class="pill-badge positive">Goal: ' + esc(v.weekly_goal) + '/week</span>' : '') +
          '</div>' +
          '<button type="button" class="list-open phone-only" data-action="list-open" data-id="' + esc(v.item_id) + '" aria-expanded="' + (state.listOpenId === v.item_id) + '" aria-label="Options for ' + esc(v.name) + '">⋯</button>' +
          '</div>' +
          '<div class="list-item-actions">' +
          '<button type="button" class="btn btn-sm" data-action="move-item" data-id="' + esc(v.item_id) + '" data-dir="-1" aria-label="Move up ' + esc(v.name) + '"' + (sibIdx > 0 ? '' : ' disabled') + '>↑</button>' +
          '<button type="button" class="btn btn-sm" data-action="move-item" data-id="' + esc(v.item_id) + '" data-dir="1" aria-label="Move down ' + esc(v.name) + '"' + (sibIdx < siblings.length - 1 ? '' : ' disabled') + '>↓</button>' +
          '<button type="button" class="btn btn-sm" data-action="open-edit-item" data-id="' + esc(v.item_id) + '">Edit</button>' +
          '<button type="button" class="btn btn-sm" data-action="toggle-archive" data-id="' + esc(v.item_id) + '">Hide</button>' +
          '</div>' +
          '</div>'
        );
      }).join('');

      var extraControls = '';
      if (block === 'symptoms') {
        extraControls =
          '<div class="toolbar-group">' +
          '<button type="button" class="btn btn-sm" data-action="bulk-symptoms-mode" data-mode="boolean">All: yes/no tick</button>' +
          '<button type="button" class="btn btn-sm" data-action="bulk-symptoms-mode" data-mode="scale_0_3">All: 0–3 scale</button>' +
          '<button type="button" class="btn btn-sm" data-action="bulk-symptoms-mode" data-mode="scale_0_10">All: 0–10 scale</button>' +
          '</div>';
      }

      return (
        '<section class="card">' +
        '<div class="card-header"><h3 class="card-title">' + esc(title) + '</h3>' + extraControls + '</div>' +
        (rows || '<div class="card-subtitle">No active items in this group.</div>') +
        '</section>'
      );
    }

    var hiddenRows = hiddenItems.map(function (v) {
      return (
        '<div class="list-item-row">' +
        '<div class="list-item-info"><div class="list-item-title">' + esc(v.name) + '</div><div class="list-item-meta"><span class="pill-badge">' + esc({ habits: 'Habit', symptoms: 'Symptom', metrics: 'Number' }[v.block]) + '</span></div></div>' +
        '<button type="button" class="btn btn-sm btn-primary" data-action="toggle-archive" data-id="' + esc(v.item_id) + '">Restore</button>' +
        '</div>'
      );
    }).join('');

    return (
      '<section class="card">' +
      '<div class="card-header">' +
      '<div><h2 class="card-title">Your items</h2><div class="card-subtitle">Hiding an item never deletes its saved history</div></div>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn btn-primary" data-action="open-picker">Choose from suggestions</button>' +
      '<button type="button" class="btn" data-action="open-add-item">+ New item</button>' +
      '</div>' +
      '</div>' +
      '</section>' +

      renderGroupCard('Habits', 'habits') +
      renderGroupCard('Symptoms', 'symptoms') +
      renderGroupCard('Numbers', 'metrics') +

      '<section class="card">' +
      '<div class="card-header">' +
      '<h3 class="card-title">Hidden items (' + hiddenItems.length + ')</h3>' +
      '<button type="button" class="btn btn-sm" data-action="toggle-hidden-section">' + (state.hiddenSectionOpen ? 'Close' : 'Show') + '</button>' +
      '</div>' +
      (state.hiddenSectionOpen ? (hiddenRows || '<div class="card-subtitle">No hidden items.</div>') : '') +
      '</section>' +

      '<section class="card">' +
      '<h3 class="card-title">Backup and export</h3>' +
      '<div class="card-subtitle" style="margin-bottom:10px;">' +
      (state.mode === 'gas' ? 'Your Google Sheet also keeps its own version history. ' : '') +
      (prefs.lastBackup ? 'Last backup from this device: ' + esc(formatShortDate(prefs.lastBackup)) : 'No backup from this device yet') + '</div>' +
      '<div class="toolbar-group" style="margin-bottom:12px;">' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="export-json">Download backup</button>' +
      '<label class="btn btn-sm file-btn">Restore backup<input type="file" id="import-json-input" accept=".json,application/json" /></label>' +
      '<button type="button" class="btn btn-sm" data-action="export-csv">Export CSV</button>' +
      '</div>' +
      '<h4 class="sub-heading">Import</h4>' +
      '<div class="toolbar-group" style="margin-bottom:12px;">' +
      '<label class="btn btn-sm file-btn">Import Fitbit sleep<input type="file" id="import-fitbit-input" accept=".csv,.json,text/csv,application/json" multiple /></label>' +
      '</div>' +
      '<div class="toolbar-group" style="margin-bottom:12px;">' +
      '<select class="select-input" id="import-diary-what" aria-label="What to import as screen time" style="width:auto;min-height:34px;padding:4px 10px;">' +
      [['social', 'Social media only'], ['youtube', 'YouTube only'], ['all', 'All online time']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.diaryWhat === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') +
      '</select>' +
      '<label class="btn btn-sm file-btn">Import Online Time Diary<input type="file" id="import-diary-input" accept=".json,application/json" /></label>' +
      '</div>' +
      '<h4 class="sub-heading">Your list</h4>' +
      '<div class="toolbar-group">' +
      (globalThis.TRACKER_INFO_BOX ? '<label class="toggle-label"><input type="checkbox" id="pref-hide-support"' + (prefs.hideSupportBox ? ' checked' : '') + '/> Hide the info box</label>' : '') +
      '<button type="button" class="btn btn-sm" data-action="restore-list">Restore initial list</button>' +
      '</div>' +
      '</section>' +

      (state.mode === 'local'
        ? '<section class="card"><h3 class="card-title" style="margin-bottom:8px;">Data in this browser</h3>' +
          '<div class="card-subtitle" style="margin-bottom:10px;">Clearing your browsing data deletes this too: download a backup now and then.</div>' +
          '<div class="toolbar-group">' +
          (state.demo
            ? '<button type="button" class="btn btn-sm btn-primary" data-action="stop-demo">Exit demo</button>'
            : '<button type="button" class="btn btn-sm" data-action="load-demo">View demo</button>' +
              '<button type="button" class="btn btn-sm btn-danger" data-action="reset-local">Delete all days</button>') +
          '</div></section>'
        : '')
    );
  }

  /** Initial list, plus added items that already have date: kept, but hidden. */
  function restoreInitialList() {
    var initial = Seed.cloneInitialConfigItems();
    var ids = {};
    initial.forEach(function (v) { ids[v.item_id] = true; });
    state.configItems.forEach(function (v) {
      if (ids[v.item_id] || !itemHasData(v.item_id)) return;
      if (v.active) v.archived_at = new Date().toISOString();
      v.active = false;
      initial.push(v);
    });
    state.configItems = initial;
    adapter.saveConfigItems(state.configItems);
    render();
  }

  /** Items it makes sense to swap with: those shown in the same group. */
  function getSiblings(item) {
    return Analytics.getFilteredItems(state.configItems, { block: item.block, includeHidden: false })
      .filter(function (x) {
        return (x.parent_id || '') === (item.parent_id || '') &&
          (item.parent_id || (x.group || '') === (item.group || ''));
      });
  }

  function itemHasData(itemId) {
    if (itemId === 'met_screen') return true;
    return state.dailyLog.some(function (row) { return row.item_id === itemId; });
  }

  /* ================= ITEM PICKER (first run and from Items) ================= */

  /** Days with automatic values only do not count: the Android app may fill them in before the first run. */
  function hasAnyDay() {
    return state.dailyCore.concat(state.dailyLog).some(function (row) {
      var core = state.coreMap[row.date];
      return !core || !core.auto || Analytics.isCheckinDay(row.date, state.coreMap, state.logMap);
    });
  }

  /** The first run starts by choosing what to track. */
  function maybeStartPicker() {
    if (state.picker || state.demo || prefs.setupDone || hasAnyDay()) return;
    openPicker(true);
  }

  function openPicker(isFirst) {
    // Locally, with no logged days, start again from the latest initial list.
    var base = isFirst && state.mode === 'local' ? Seed.cloneInitialConfigItems() : state.configItems;
    var items = Seed.withSuggestions(base);
    if (base !== state.configItems) {
      state.configItems.forEach(function (v) {
        if (!items.some(function (x) { return x.item_id === v.item_id; })) items.push(Object.assign({}, v));
      });
    }
    if (isFirst && Seed.STARTER_IDS) {
      items.forEach(function (v) {
        setItemActive(v, Seed.STARTER_IDS.indexOf(v.parent_id || v.item_id) !== -1);
      });
    }
    state.picker = { first: isFirst, items: items };
  }

  function pickerCount() {
    return state.picker.items.filter(function (v) { return v.active && !v.parent_id; }).length;
  }

  function pickerCountText() {
    var n = pickerCount();
    return (state.picker.first ? 'Start' : 'Save') + ' with ' + n + (n === 1 ? ' item' : ' items');
  }

  function renderPickerChip(v) {
    return '<button type="button" class="pick-chip" data-action="pick-item" data-id="' + esc(v.item_id) + '" aria-pressed="' + v.active + '">' + esc(v.name) + '</button>';
  }

  function renderPicker() {
    var p = state.picker;
    var blocks = [
      ['habits', 'Habits', 'Things you do, or would like to do more often', 'E.g. Played the guitar'],
      ['symptoms', 'Symptoms', 'Things you want to keep an eye on', 'E.g. Insomnia'],
      ['metrics', 'Numbers', 'Hours or amounts to log', 'E.g. Glasses of water']
    ].map(function (b) {
      var items = p.items.filter(function (v) { return v.block === b[0] && !v.parent_id; });
      return (
        '<section class="card" data-pick-block="' + b[0] + '">' +
        '<h2 class="card-title">' + b[1] + '</h2><div class="card-subtitle">' + b[2] + '</div>' +
        splitByGroup(items, b[0]).map(function (g) {
          return (g.label ? '<div class="habit-group-title pick-title">' + esc(g.label) + '</div>' : '<div class="pick-title"></div>') +
            '<div class="pick-row">' + g.items.map(renderPickerChip).join('') + '</div>';
        }).join('') +
        '<form class="pick-add" data-pick-form="' + b[0] + '">' +
        '<input type="text" class="text-input" maxlength="60" aria-label="Add to ' + b[1] + '" placeholder="' + esc(b[3]) + '" />' +
        '<button type="submit" class="btn">Add</button></form>' +
        '</section>'
      );
    }).join('');

    return (
      '<section class="card">' +
      '<h1 class="pick-heading">' + (p.first ? 'What do you want to keep track of?' : 'Choose your items') + '</h1>' +
      '<div class="card-subtitle">' +
      (p.first
        ? 'Mood and sleep are always there. Tap anything else to add or remove it: a short list is easier to keep up, and you can change it any time.'
        : 'Removing an item does not delete the days already logged.') +
      '</div>' +
      (p.first && state.mode === 'local'
        ? '<div class="pick-links"><button type="button" class="btn btn-sm" data-action="load-demo">View the demo first</button>' +
          '<label class="btn btn-sm file-btn">I have a backup<input type="file" id="import-json-input" accept=".json,application/json" /></label></div>'
        : '') +
      '</section>' +
      blocks +
      '<div class="pick-bar">' +
      (p.first ? '' : '<button type="button" class="btn" data-action="cancel-picker">Cancel</button>') +
      '<button type="button" class="btn btn-solid" data-action="save-picker" id="pick-save">' + pickerCountText() + '</button>' +
      '</div>'
    );
  }

  function togglePick(id, btn) {
    var item = state.picker.items.filter(function (v) { return v.item_id === id; })[0];
    if (!item) return;
    setItemActive(item, !item.active);
    state.picker.items.forEach(function (kid) {
      if (kid.parent_id === id) setItemActive(kid, item.active);
    });
    // No render(): keeps whatever is being typed in the "Add" fields.
    btn.setAttribute('aria-pressed', item.active);
    document.getElementById('pick-save').textContent = pickerCountText();
  }

  function addPick(form) {
    var input = form.querySelector('input');
    var name = input.value.trim();
    if (!name) return;
    var block = form.getAttribute('data-pick-form');
    var same = state.picker.items.filter(function (v) { return v.name.toLowerCase() === name.toLowerCase(); })[0];
    if (!same) {
      same = newItem(block, name);
      state.picker.items.push(same);
    } else {
      setItemActive(same, true);
    }
    render();
    var again = document.querySelector('[data-pick-form="' + block + '"] input');
    if (again) again.focus();
  }

  function savePicker() {
    var before = {};
    state.configItems.forEach(function (v) { before[v.item_id] = v; });
    var hasDays = hasAnyDay();
    var now = new Date().toISOString();
    var order = {};
    state.configItems = state.picker.items.filter(function (v) {
      // A suggestion that was never used is not a hidden item: it stays a suggestion.
      return v.active || (before[v.item_id] && itemHasData(v.item_id));
    });
    state.configItems.forEach(function (v) {
      order[v.block] = (order[v.block] || 0) + 1;
      v.order = order[v.block];
      if (!v.active && !v.archived_at) v.archived_at = now;
      if (!before[v.item_id]) v.created_at = hasDays ? now : '';
    });
    state.picker = null;
    prefs.setupDone = true;
    adapter.savePrefs(prefs);
    adapter.saveConfigItems(state.configItems);
    render();
    window.scrollTo(0, 0);
  }

  function newItem(block, name) {
    var prefix = { symptoms: 'sym_', metrics: 'met_', habits: 'hab_' }[block];
    var maxOrd = state.configItems.reduce(function (max, v) {
      return v.block === block ? Math.max(max, Number(v.order) || 0) : max;
    }, 0);
    return {
      item_id: prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name: name,
      block: block,
      group: '',
      input_type: { symptoms: 'scale_0_3', metrics: 'number', habits: 'boolean' }[block],
      active: true,
      order: maxOrd + 1,
      weekly_goal: '',
      polarity: block === 'habits' ? 'positive' : 'negative',
      parent_id: '',
      created_at: new Date().toISOString(),
      archived_at: ''
    };
  }

  /* ================= ADD / EDIT ITEM DIALOG ================= */

  /** Shows only the fields the chosen block needs. */
  function updateModalFields() {
    var block = document.getElementById('m-block').value;
    var type = document.getElementById('m-type');
    function show(id, visible) {
      document.getElementById(id).closest('.form-field').hidden = !visible;
    }
    var group = document.getElementById('m-group');
    var groups = Seed.GROUPS[block] || [];
    var wanted = group.value || (state.modalItem && state.modalItem.group) || '';
    group.innerHTML = groups.concat([{ key: '', label: 'Other' }]).map(function (g) {
      return '<option value="' + esc(g.key) + '"' + (g.key === wanted ? ' selected' : '') + '>' + esc(g.label) + '</option>';
    }).join('');
    show('m-group', groups.length > 0 && !(block === 'symptoms' && document.getElementById('m-parent').value));
    show('m-goal', block === 'habits');
    show('m-parent', block === 'symptoms' && document.getElementById('m-parent').options.length > 1);
    Array.prototype.forEach.call(type.options, function (o) {
      o.hidden = o.disabled = block === 'metrics' ? o.value.indexOf('scale_') === 0 : o.value === 'number';
    });
    if (type.selectedOptions[0] && type.selectedOptions[0].disabled) {
      type.value = block === 'metrics' ? 'number' : 'boolean';
    }
  }

  function closeModal() {
    state.modalItem = null;
    state.scalePick = null;
    renderModal();
  }

  function openScalePad(itemId, ymd) {
    state.scalePick = { id: itemId, date: ymd };
    renderModal();
  }

  function renderScalePad(rootEl) {
    var item = getItemById(state.scalePick.id);
    var value = habitValue(item.item_id, state.scalePick.date);
    var isHabit = item.block === 'habits';
    var numbers = [];
    for (var n = 0; n <= 10; n++) {
      var selected = n === 0 ? value < 0 : value === n;
      numbers.push('<button type="button" class="pad-btn' + (n > 0 ? ' pad-lvl-' + Analytics.scaleLevel(item, n) : '') + (isHabit ? ' positive' : '') +
        (selected ? ' selected' : '') + '" data-action="pick-scale" data-val="' + n + '" aria-pressed="' + selected + '">' + n + '</button>');
    }
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><div><h3 class="card-title" id="modal-title">' + esc(item.name) + '</h3>' +
      '<div class="card-subtitle">' + esc(formatDisplayDate(state.scalePick.date)) + '</div></div>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="Close">✕</button></div>' +
      '<div class="scale-pad">' + numbers.join('') + '</div>' +
      '<div class="scale-pad-ends"><span>0 = ' + (isHabit ? 'not done' : 'none') + '</span><span>10 = maximum</span></div>' +
      (isHabit && value !== 0 ? '<button type="button" class="btn btn-sm" data-action="pick-scale" data-val="">Clear answer</button>' : '') +
      '</div></div>';
    (rootEl.querySelector('.pad-btn.selected') || rootEl.querySelector('.pad-btn')).focus();
  }

  /**
   * Changes how items are logged. Moving to or from the 0-10 scale also rewrites the days already
   * logged, so old and new values stay comparable. Returns false if the user cancels.
   */
  function changeInputType(items, newType) {
    var byDate = {};
    var losesDetail = false;
    items.forEach(function (item) {
      var oldType = item.input_type;
      if (oldType === newType || oldType === 'number' || newType === 'number') return;
      state.dailyLog.forEach(function (row) {
        if (row.item_id !== item.item_id) return;
        var next = Analytics.convertScaleValue(row.value, oldType, newType);
        if (next === Number(row.value)) return;
        if (oldType === 'scale_0_10') losesDetail = true;
        if (!byDate[row.date]) byDate[row.date] = {};
        byDate[row.date][item.item_id] = next;
      });
    });
    var days = Object.keys(byDate).length;
    if (days > 0) {
      var rule = losesDetail
        ? 'to 3 levels (1–3 → 1, 4–6 → 2, 7–10 → 3). The exact numbers cannot be recovered.'
        : 'to the 0–10 scale (1 → 2, 2 → 5, 3 → 8, a plain tick → 5).';
      if (!window.confirm(days + ' logged days will be converted ' + rule + ' Continue?')) return false;
      state.dailyLog = adapter.queueLogChanges(byDate).dailyLog;
      rebuildMaps();
    }
    items.forEach(function (item) { item.input_type = newType; });
    return true;
  }

  function renderModal() {
    var rootEl = document.getElementById('modal-root');
    if (!rootEl) return;
    if (state.scalePick) {
      renderScalePad(rootEl);
      return;
    }
    if (!state.modalItem) {
      rootEl.innerHTML = '';
      return;
    }
    var m = state.modalItem;
    var hasChildren = state.configItems.some(function (v) { return v.parent_id && v.parent_id === m.item_id; });
    var parentCandidates = hasChildren ? [] : state.configItems.filter(function (v) {
      return v.block === 'symptoms' && !v.parent_id && v.item_id !== m.item_id;
    });
    // Screen time and items with sub-themes cannot change block.
    var lockBlock = m.item_id === 'met_screen' || hasChildren;

    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + (m.isNew ? 'New item' : 'Edit item') + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="Close">✕</button></div>' +
      '<form id="item-modal-form">' +
      '<div class="form-field"><label for="m-name">Name</label><input type="text" class="text-input" id="m-name" required value="' + esc(m.name) + '" /></div>' +
      '<div class="form-field"><label for="m-block">What is it?</label><select class="select-input" id="m-block"' + (lockBlock ? ' disabled' : '') + '>' +
      '<option value="habits"' + (m.block === 'habits' ? ' selected' : '') + '>Habit: something I do</option>' +
      '<option value="symptoms"' + (m.block === 'symptoms' ? ' selected' : '') + '>Symptom: something I feel</option>' +
      '<option value="metrics"' + (m.block === 'metrics' ? ' selected' : '') + '>Number: hours or amount</option>' +
      '</select></div>' +
      '<details class="more-options"' + (m.isNew ? '' : ' open') + '><summary>More options</summary>' +
      '<div class="form-field"><label for="m-group">Which heading it goes under</label><select class="select-input" id="m-group"></select></div>' +
      '<div class="form-field"><label for="m-type">How you log it</label><select class="select-input" id="m-type">' +
      '<option value="boolean"' + (m.input_type === 'boolean' ? ' selected' : '') + '>Tick (yes / no)</option>' +
      '<option value="scale_0_3"' + (m.input_type === 'scale_0_3' ? ' selected' : '') + '>Intensity scale (0–3)</option>' +
      '<option value="scale_0_10"' + (m.input_type === 'scale_0_10' ? ' selected' : '') + '>Intensity scale (0–10)</option>' +
      '<option value="number"' + (m.input_type === 'number' ? ' selected' : '') + '>Number (hours, amount)</option>' +
      '</select></div>' +
      '<div class="form-field"><label for="m-goal">Times per week (optional)</label><input type="number" min="1" max="7" class="text-input" id="m-goal" value="' + esc(m.weekly_goal) + '" /></div>' +
      '<div class="form-field"><label for="m-parent">Sub-theme of (optional)</label><select class="select-input" id="m-parent">' +
      '<option value="">None</option>' +
      parentCandidates.map(function (p) {
        return '<option value="' + esc(p.item_id) + '"' + (m.parent_id === p.item_id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
      }).join('') +
      '</select></div>' +
      '</details>' +
      '<div class="toolbar-group" style="justify-content:flex-end;">' +
      (!m.isNew && !hasChildren && !itemHasData(m.item_id)
        ? '<button type="button" class="btn btn-danger" data-action="delete-item" style="margin-right:auto;">Delete</button>'
        : '') +
      '<button type="button" class="btn" data-action="close-modal">Cancel</button>' +
      '<button type="submit" class="btn btn-primary">Save item</button>' +
      '</div>' +
      '</form>' +
      '</div></div>';
    updateModalFields();
    document.getElementById('m-name').focus();
  }

  /* ================= EXPORT & PRINT ================= */
  function downloadFile(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function buildFullCsv() {
    var activeItems = Analytics.orderWithChildrenGrouped(
      Analytics.getFilteredItems(state.configItems, { includeHidden: true })
    ).filter(function (v) { return v.item_id !== 'met_screen'; });

    var wasTracked = Analytics.buildTrackedTest(state.configItems, state.logMap);
    var allDatesSet = {};
    Object.keys(state.coreMap).forEach(function (d) { allDatesSet[d] = true; });
    Object.keys(state.logMap).forEach(function (d) { allDatesSet[d] = true; });
    var dates = Object.keys(allDatesSet).sort();

    var header = ['date', 'mood', 'sleep_hours', 'sleep_source', 'screen_hours', 'symptom_time', 'symptom_context', 'note']
      .concat(activeItems.map(function (v) { return v.name; }));

    function csvEsc(val) {
      var s = String(val === null || val === undefined ? '' : val);
      // Excel would run text starting with these characters as a formula.
      if (typeof val === 'string' && /^[=+\-@\t]/.test(s)) s = "'" + s;
      if (s.indexOf('"') !== -1 || s.indexOf(',') !== -1 || s.indexOf('\n') !== -1) {
        return '"' + s.replace(/"/g, '""') + '"';
      }
      return s;
    }

    var lines = [header.map(csvEsc).join(',')];
    dates.forEach(function (d) {
      var c = state.coreMap[d] || {};
      var l = state.logMap[d] || {};
      var row = [d, c.mood, c.sleep_hours, c.sleep_source, c.screen_hours, c.symptom_time, c.symptom_context, c.note]
        .concat(activeItems.map(function (v) {
          if (l[v.item_id]) return Math.max(0, l[v.item_id]);
          // Empty = day not logged or item not tracked yet; 0 = no.
          return Analytics.isCheckinDay(d, state.coreMap, state.logMap) && wasTracked(v.item_id, d) ? 0 : '';
        }));
      lines.push(row.map(csvEsc).join(','));
    });

    return '\uFEFF' + lines.join('\n');
  }

  function preparePrintReport() {
    var allDataDates = Object.keys(state.coreMap).concat(Object.keys(state.logMap));
    var range = Analytics.resolveDateRange(state.statsPeriod, state.today, state.gridMonthYM, allDataDates);
    var mood = Analytics.computeMoodCounts(range.dates, state.coreMap);
    var sleep = Analytics.computeSleepReport(range.dates, state.configItems, state.coreMap, state.logMap);
    var focus = getFocusSymptom();
    var foc = focus && Analytics.computeFocusReport(focus.item_id, range.dates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var sym = Analytics.computeSymptomsReport(range.dates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);

    var act = Analytics.computeActivitiesGoalsAndStreaks(range.dates, state.today, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var timeline = Analytics.computeMoodTimeline(range.dates, state.coreMap, state.logMap, '');

    var area = document.getElementById('print-report-area');
    if (!area) return;
    area.innerHTML =
      '<h1>Habit tracker report</h1>' +
      '<p>Period: <strong>' + esc(range.label) + '</strong> (' + esc(range.startDate) + ' → ' + esc(range.endDate) + ') · Generated on ' + esc(state.today) + '</p>' +

      '<div class="print-section">' +
      '<h2>Summary</h2>' +
      '<p>Days logged: <strong>' + sym.compiledCount + '</strong> · Average mood: <strong>' + (mood.avgMood ? num(mood.avgMood, 2) + '/5' : '—') +
      '</strong> · Average sleep: <strong>' + (sleep.avgSleep ? num(sleep.avgSleep, 2) + 'h' : '—') +
      '</strong> · Symptom-free days: <strong>' + sym.symptomFreeDays + ' (' + sym.symptomFreePct + '%)</strong></p>' +
      '</div>' +

      '<div class="print-section"><h2>Mood over time</h2>' +
      Charts.renderMoodTimelineSvg(timeline.points, 'line', '') + '</div>' +
      '<div class="print-section"><h2>Sleep</h2>' + Charts.renderSleepTrendSvg(sleep.series) + '</div>' +

      '<div class="print-section"><h2>Habits</h2>' +
      '<table class="print-table"><thead><tr><th>Item</th><th>Days</th><th>%</th></tr></thead><tbody>' +
      act.activities.map(function (a) {
        return '<tr><td>' + esc(a.name) + '</td><td>' + a.count + '</td><td>' + a.pct + '%</td></tr>';
      }).join('') +
      '</tbody></table></div>' +

      (foc && foc.episodesLog.length > 0
        ? '<div class="print-section">' +
          '<h2>' + esc(focus.name) + ' (' + foc.episodeCount + ' days of ' + foc.compiledCount + ')</h2>' +
          '<p>Most frequent time of day: <strong>' + (foc.peakTimeOfDay ? esc(foc.peakTimeOfDay.label) : '—') + '</strong></p>' +
          '<table class="print-table"><thead><tr><th>Date</th><th>Intensity</th><th>When</th><th>Sleep</th><th>Notes/Themes</th></tr></thead><tbody>' +
          foc.episodesLog.map(function (ep) {
            return '<tr><td>' + esc(ep.date) + '</td><td>' + (isScale(focus) ? ep.level + '/' + Analytics.scaleMax(focus) : 'Yes') + '</td><td>' + esc(ep.time || '—') + '</td><td>' + (ep.sleepHours !== null ? ep.sleepHours + 'h' : '—') + '</td><td>' + esc([ep.context].concat(ep.themes, ep.note ? [ep.note] : []).filter(Boolean).join(' · ')) + '</td></tr>';
          }).join('') +
          '</tbody></table></div>'
        : '') +

      '<div class="print-section">' +
      '<h2>Symptom details</h2>' +
      '<table class="print-table"><thead><tr><th>Item</th><th>Days</th><th>%</th><th>Average intensity</th></tr></thead><tbody>' +
      sym.breakdown.filter(function (b) { return b.daysCount > 0; }).map(function (b) {
        return '<tr><td>' + esc((b.parent_id ? '↳ ' : '') + b.name) + '</td><td>' + b.daysCount + '</td><td>' + b.pct + '%</td><td>' + formatIntensity(b) + '</td></tr>';
      }).join('') +
      '</tbody></table>' +
      '</div>';

    window.print();
  }

  /* ================= RENDER & EVENT DELEGATION ================= */

  /** Selector that finds the same control again after the HTML is regenerated. */
  function focusSelector(el) {
    if (!el || !document.getElementById('app-root').contains(el)) return '';
    if (el.id) return '#' + CSS.escape(el.id);
    if (!el.hasAttribute('data-action')) return '';
    return Array.prototype.map.call(el.attributes, function (a) {
      return a.name.indexOf('data-') === 0 ? '[' + a.name + '="' + CSS.escape(a.value) + '"]' : '';
    }).join('');
  }

  /** Redraws while keeping focus, caret and grid scroll position. */
  function render() {
    var active = document.activeElement;
    var selector = focusSelector(active);
    var caret = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    var oldGrid = document.querySelector('.grid-scroll-shell');
    var oldMonth = oldGrid ? oldGrid.getAttribute('data-month') : '';
    var oldLeft = oldGrid ? oldGrid.scrollLeft : 0;
    var oldTop = oldGrid ? oldGrid.scrollTop : 0;

    renderContent();

    var grid = document.querySelector('.grid-scroll-shell');
    if (grid) {
      if (grid.getAttribute('data-month') === oldMonth) {
        grid.scrollLeft = oldLeft;
        grid.scrollTop = oldTop;
      } else {
        var todayHead = grid.querySelector('th.today-col');
        var sticky = grid.querySelector('th.grid-sticky-col');
        grid.scrollLeft = todayHead
          ? todayHead.offsetLeft + todayHead.offsetWidth * 2 - grid.clientWidth
          : 0;
        if (sticky && grid.scrollLeft < 0) grid.scrollLeft = 0;
      }
    }

    var next = selector ? document.querySelector(selector) : null;
    if (next && next !== document.activeElement) {
      next.focus({ preventScroll: true });
      if (caret !== null && typeof next.setSelectionRange === 'function') {
        try {
          next.setSelectionRange(caret, caret);
        } catch (e) {
          // date fields have no caret
        }
      }
    }
  }

  function renderContent() {
    renderNavState();
    updateSyncBadge();
    var rootEl = document.getElementById('app-root');
    if (!rootEl) return;

    if (state.loading) {
      rootEl.innerHTML = '<div class="card">Loading…</div>';
      return;
    }
    if (state.loadError) {
      rootEl.innerHTML =
        '<div class="card"><h2 class="card-title">Could not read your data</h2>' +
        '<p class="card-subtitle">' + esc(state.loadError) + '</p>' +
        '<button type="button" class="btn btn-primary" data-action="reload-data">Retry</button></div>';
      return;
    }
    document.body.classList.toggle('picking', Boolean(state.picker));
    rootEl.classList.toggle('wide', state.activeTab === 'month' && !state.picker);
    if (state.picker) {
      rootEl.innerHTML = renderPicker();
      return;
    }

    if (state.activeTab === 'today') rootEl.innerHTML = renderTodayView();
    else if (state.activeTab === 'month') rootEl.innerHTML = renderMonthView();
    else if (state.activeTab === 'stats') rootEl.innerHTML = renderStatsView();
    else rootEl.innerHTML = renderListView();
  }

  function setSleep(ymd, value) {
    setCoreFields(ymd, { sleep_hours: value, sleep_source: 'manual' });
  }

  function handleAction(action, el) {
    var ymd = state.selectedDate;
    var core = state.coreMap[ymd] || {};
    var dayLog = state.logMap[ymd] || {};

    if (action === 'select-day') {
      state.selectedDate = el.getAttribute('data-date');
      render();
    } else if (action === 'shift-week') {
      var delta = parseInt(el.getAttribute('data-delta'), 10);
      state.weekAnchorDate = Analytics.addDays(state.weekAnchorDate || ymd, delta);
      if (state.weekAnchorDate > state.today) state.weekAnchorDate = state.today;
      state.selectedDate = state.weekAnchorDate;
      render();
    } else if (action === 'open-day') {
      state.selectedDate = el.getAttribute('data-date');
      state.weekAnchorDate = state.selectedDate;
      state.activeTab = 'today';
      render();
      window.scrollTo(0, 0);
    } else if (action === 'step-metric') {
      var metricPatch = {};
      var metricId = el.getAttribute('data-id');
      metricPatch[metricId] = Math.max(0, Number(dayLog[metricId] || 0) + Number(el.getAttribute('data-delta')));
      setLogValues(ymd, metricPatch, null);
    } else if (action === 'reload-data') {
      state.loading = true;
      state.loadError = '';
      render();
      sync();
    } else if (action === 'go-today') {
      state.selectedDate = state.today;
      state.weekAnchorDate = state.today;
      render();
    } else if (action === 'set-mood') {
      var mv = Number(el.getAttribute('data-mood'));
      var nextMood = Number(core.mood) === mv ? '' : mv;
      setCoreFields(ymd, { mood: nextMood });
    } else if (action === 'set-sleep') {
      var sleepChip = Number(el.getAttribute('data-val'));
      setSleep(ymd, Analytics.hasValue(core.sleep_hours) && Number(core.sleep_hours) === sleepChip ? '' : sleepChip);
    } else if (action === 'step-sleep') {
      var curS = Analytics.hasValue(core.sleep_hours) ? Number(core.sleep_hours) : 7;
      var nextS = Math.max(0, Math.min(14, Math.round((curS + Number(el.getAttribute('data-delta'))) * 4) / 4));
      setSleep(ymd, nextS);
    } else if (action === 'set-screen') {
      var screenChip = Number(el.getAttribute('data-val'));
      setCoreFields(ymd, { screen_hours: Analytics.hasValue(core.screen_hours) && Number(core.screen_hours) === screenChip ? '' : screenChip });
    } else if (action === 'step-screen') {
      var curY = Analytics.hasValue(core.screen_hours) ? Number(core.screen_hours) : 0;
      var nextY = Math.max(0, Math.min(16, Math.round((curY + Number(el.getAttribute('data-delta'))) * 4) / 4));
      setCoreFields(ymd, { screen_hours: nextY });
    } else if (action === 'toggle-note') {
      state.noteExpanded[ymd] = !state.noteExpanded[ymd];
      render();
    } else if (action === 'toggle-item') {
      var itemId = el.getAttribute('data-id');
      var cfg = getItemById(itemId);
      if (usesPad(cfg)) {
        openScalePad(itemId, ymd);
        return;
      }
      var curVal = Number(dayLog[itemId] || 0);
      var nextVal;
      if (curVal > 0) {
        nextVal = 0;
      } else {
        nextVal = cfg && cfg.input_type === 'scale_0_3' && cfg.polarity === 'positive' ? 2 : 1;
      }
      var patch = {};
      patch[itemId] = nextVal;
      if (nextVal === 0 && cfg && cfg.block === 'symptoms') {
        state.configItems.forEach(function (kid) {
          if (kid.parent_id === itemId && Number(dayLog[kid.item_id] || 0) > 0) {
            patch[kid.item_id] = 0;
          }
        });
      }
      var extraCore = cfg && cfg.block === 'symptoms' && nextVal > 0 ? { no_symptoms_confirmed: false } : null;
      if (extraCore) state.symptomsExpandedOverride[ymd] = true;
      setLogValues(ymd, patch, extraCore);
    } else if (action === 'cycle-habit') {
      var cycleDate = el.getAttribute('data-date');
      var cycleItem = getItemById(el.getAttribute('data-id'));
      if (usesPad(cycleItem)) {
        state.selectedDate = cycleDate;
        render();
        openScalePad(cycleItem.item_id, cycleDate);
        return;
      }
      var cyclePatch = {};
      cyclePatch[cycleItem.item_id] = nextHabitValue(cycleItem, habitValue(cycleItem.item_id, cycleDate));
      state.selectedDate = cycleDate;
      setLogValues(cycleDate, cyclePatch, null);
    } else if (action === 'fill-no') {
      var noPatch = {};
      Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false }).forEach(function (h) {
        if (habitValue(h.item_id, ymd) === 0) noPatch[h.item_id] = -1;
      });
      setLogValues(ymd, noPatch, null);
    } else if (action === 'toggle-details') {
      prefs.moreOpen = !prefs.moreOpen;
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'set-item-val') {
      var sId = el.getAttribute('data-id');
      var sVal = Number(el.getAttribute('data-val'));
      var sCfg = getItemById(sId);
      var sPatch = {};
      sPatch[sId] = sVal;
      if (sVal === 0 && sCfg && sCfg.block === 'symptoms') {
        state.configItems.forEach(function (kid) {
          if (kid.parent_id === sId && Number(dayLog[kid.item_id] || 0) > 0) {
            sPatch[kid.item_id] = 0;
          }
        });
      }
      setLogValues(ymd, sPatch, sCfg && sCfg.block === 'symptoms' && sVal > 0 ? { no_symptoms_confirmed: false } : null);
    } else if (action === 'toggle-subtheme') {
      var kId = el.getAttribute('data-id');
      var pId = el.getAttribute('data-parent');
      if (usesPad(getItemById(kId))) {
        openScalePad(kId, ymd);
        return;
      }
      var kCur = Number(dayLog[kId] || 0);
      var subPatch = {};
      subPatch[kId] = kCur > 0 ? 0 : 1;
      if (kCur === 0 && Number(dayLog[pId] || 0) === 0) {
        subPatch[pId] = 1;
      }
      setLogValues(ymd, subPatch, kCur === 0 ? { no_symptoms_confirmed: false } : null);
    } else if (action === 'all-calm-today') {
      var calmPatch = {};
      state.configItems.forEach(function (v) {
        if (v.block === 'symptoms' && Number(dayLog[v.item_id] || 0) > 0) {
          calmPatch[v.item_id] = 0;
        }
      });
      delete state.symptomsExpandedOverride[ymd];
      setLogValues(ymd, calmPatch, {
        no_symptoms_confirmed: true,
        symptom_time: '',
        symptom_context: ''
      });
    } else if (action === 'expand-symptoms') {
      state.symptomsExpandedOverride[ymd] = true;
      render();
    } else if (action === 'set-symptom-time') {
      var mom = el.getAttribute('data-moment');
      setCoreFields(ymd, { symptom_time: core.symptom_time === mom ? '' : mom });
    } else if (action === 'hide-support-box') {
      prefs.hideSupportBox = true;
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'grid-shift-month') {
      state.gridMonthYM = Analytics.shiftMonthYM(state.gridMonthYM, parseInt(el.getAttribute('data-delta'), 10));
      render();
    } else if (action === 'grid-current-month') {
      state.gridMonthYM = state.today.slice(0, 7);
      render();
    } else if (action === 'grid-toggle' && usesPad(getItemById(el.getAttribute('data-id')))) {
      openScalePad(el.getAttribute('data-id'), el.getAttribute('data-date'));
    } else if (action === 'grid-toggle' || action === 'pick-scale') {
      var pad = action === 'pick-scale' ? state.scalePick : null;
      var gd = pad ? pad.date : el.getAttribute('data-date');
      var gid = pad ? pad.id : el.getAttribute('data-id');
      var gCfg = getItemById(gid);
      var gCur = Number((state.logMap[gd] && state.logMap[gd][gid]) || 0);
      var gNext = gCfg && gCfg.block === 'habits' ? nextHabitValue(gCfg, gCur) : gCfg && gCfg.input_type === 'scale_0_3' ? (gCur + 1) % 4 : (gCur > 0 ? 0 : 1);
      if (pad) {
        // For a habit 0 means "not done"; an empty value clears the answer.
        var picked = el.getAttribute('data-val');
        gNext = picked === '0' && gCfg.block === 'habits' ? -1 : Number(picked);
        closeModal();
        if (gNext > 0 && gCfg.block === 'symptoms') state.symptomsExpandedOverride[gd] = true;
      }
      var gPatch = {};
      gPatch[gid] = gNext;
      if (gNext > 0 && gCfg && gCfg.parent_id && Number((state.logMap[gd] && state.logMap[gd][gCfg.parent_id]) || 0) === 0) {
        gPatch[gCfg.parent_id] = 1;
      }
      if (gNext === 0 && gCfg && gCfg.block === 'symptoms') {
        state.configItems.forEach(function (kid) {
          if (kid.parent_id === gid && Number((state.logMap[gd] && state.logMap[gd][kid.item_id]) || 0) > 0) {
            gPatch[kid.item_id] = 0;
          }
        });
      }
      setLogValues(gd, gPatch, gCfg && gCfg.block === 'symptoms' && gNext > 0 ? { no_symptoms_confirmed: false } : null);
    } else if (action === 'stats-subtab') {
      state.statsSubtab = el.getAttribute('data-subtab');
      render();
    } else if (action === 'toggle-more') {
      var moreKey = el.getAttribute('data-key');
      state.expanded[moreKey] = !state.expanded[moreKey];
      render();
    } else if (action === 'stats-more') {
      state.statsMoreOpen = !state.statsMoreOpen;
      render();
    } else if (action === 'list-open') {
      var openId = el.getAttribute('data-id');
      state.listOpenId = state.listOpenId === openId ? '' : openId;
      render();
    } else if (action === 'year-shift') {
      state.yearView += Number(el.getAttribute('data-shift'));
      render();
    } else if (action === 'chart-mode') {
      state.moodChartMode = el.getAttribute('data-mode');
      render();
    } else if (action === 'often-mood') {
      state.oftenMood = Number(el.getAttribute('data-mood'));
      render();
    } else if (action === 'report-shift-week') {
      state.reportWeekMonday = Analytics.addDays(state.reportWeekMonday, parseInt(el.getAttribute('data-delta'), 10));
      render();
    } else if (action === 'open-add-item') {
      state.modalItem = {
        isNew: true,
        item_id: '',
        name: '',
        block: 'habits',
        group: 'health',
        input_type: 'boolean',
        polarity: 'positive',
        weekly_goal: '',
        parent_id: ''
      };
      renderModal();
    } else if (action === 'open-edit-item') {
      var target = getItemById(el.getAttribute('data-id'));
      if (target) {
        state.modalItem = Object.assign({ isNew: false }, target);
        renderModal();
      }
    } else if (action === 'close-modal') {
      closeModal();
    } else if (action === 'delete-item') {
      var delId = state.modalItem.item_id;
      if (!itemHasData(delId)) {
        state.configItems = state.configItems.filter(function (v) { return v.item_id !== delId; });
        adapter.saveConfigItems(state.configItems);
      }
      closeModal();
      render();
    } else if (action === 'toggle-archive') {
      var tItem = getItemById(el.getAttribute('data-id'));
      if (tItem) {
        setItemActive(tItem, !tItem.active);
        // Sub-themes follow their parent: alone they would not show up in Today.
        state.configItems.forEach(function (kid) {
          if (kid.parent_id === tItem.item_id) setItemActive(kid, tItem.active);
        });
        adapter.saveConfigItems(state.configItems);
        render();
      }
    } else if (action === 'move-item') {
      var mId = el.getAttribute('data-id');
      var dir = parseInt(el.getAttribute('data-dir'), 10);
      var mItem = getItemById(mId);
      if (mItem) {
        // Make every order number unique, hidden items included, then swap the two.
        Analytics.getFilteredItems(state.configItems, { block: mItem.block, includeHidden: true })
          .forEach(function (it, idx) { it.order = idx + 1; });
        var siblings = getSiblings(mItem);
        var pos = siblings.findIndex(function (x) { return x.item_id === mId; });
        var swapPos = pos + dir;
        if (pos !== -1 && swapPos >= 0 && swapPos < siblings.length) {
          var tmpOrd = siblings[pos].order;
          siblings[pos].order = siblings[swapPos].order;
          siblings[swapPos].order = tmpOrd;
          adapter.saveConfigItems(state.configItems);
          render();
        }
      }
    } else if (action === 'bulk-symptoms-mode') {
      var newMode = el.getAttribute('data-mode');
      var bulkItems = state.configItems.filter(function (v) { return v.block === 'symptoms' && !v.parent_id; });
      if (!changeInputType(bulkItems, newMode)) return;
      adapter.saveConfigItems(state.configItems);
      render();
    } else if (action === 'toggle-hidden-section') {
      state.hiddenSectionOpen = !state.hiddenSectionOpen;
      render();
    } else if (action === 'export-json') {
      var payload = {
        exportedAt: new Date().toISOString(),
        configItems: state.configItems,
        dailyCore: state.dailyCore,
        dailyLog: state.dailyLog
      };
      downloadFile((state.demo ? 'tracker_demo_' : 'tracker_backup_') + state.today + '.json', JSON.stringify(payload, null, 2), 'application/json');
      markBackup();
      render();
    } else if (action === 'backup-later') {
      prefs.backupLater = state.today;
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'export-csv') {
      downloadFile('tracker_export_' + state.today + '.csv', buildFullCsv(), 'text/csv;charset=utf-8');
    } else if (action === 'print-report') {
      preparePrintReport();
    } else if (action === 'load-demo') {
      state.picker = null;
      reloadFrom(adapter.startDemo(state.today));
      updateSyncBadge();
    } else if (action === 'open-picker') {
      openPicker(false);
      render();
      window.scrollTo(0, 0);
    } else if (action === 'cancel-picker') {
      state.picker = null;
      render();
    } else if (action === 'pick-item') {
      togglePick(el.getAttribute('data-id'), el);
    } else if (action === 'save-picker') {
      savePicker();
    } else if (action === 'restore-list') {
      if (window.confirm('Restore the names, order and items of the initial list? Logged days are kept. Items you added are hidden if they have data, deleted if never used.')) {
        restoreInitialList();
      }
    } else if (action === 'stop-demo') {
      leaveDemo();
    } else if (action === 'reset-local') {
      if (window.confirm('Delete all logged days? Your item list is kept. This cannot be undone: if in doubt, download a backup first.')) {
        reloadFrom(adapter.resetLocalData());
      }
    }
  }

  function setupListeners() {
    // Phone rotated or window resized: charts must be redrawn at the other size.
    if (phoneQuery.addEventListener) phoneQuery.addEventListener('change', render);

    document.addEventListener('click', function (e) {
      var navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        state.activeTab = navBtn.getAttribute('data-nav');
        render();
        window.scrollTo(0, 0);
        return;
      }

      if (e.target.id === 'theme-toggle-btn') {
        applyTheme(prefs.theme === 'dark' ? 'light' : 'dark');
        return;
      }

      if (e.target.id === 'sync-status-btn' && state.syncStatus === 'error') {
        if (state.syncError) window.alert(state.syncError);
        adapter.flush();
        return;
      }

      if (e.target.id === 'modal-backdrop') {
        closeModal();
        return;
      }

      var actBtn = e.target.closest('[data-action]');
      var tipArea = actBtn ? null : e.target.closest('.tip-area');
      if (tipArea && !e.target.closest('.chart-tip')) {
        showChartTip(tipArea, e.clientX, e.clientY);
      } else if (actBtn) {
        handleAction(actBtn.getAttribute('data-action'), actBtn);
      }
    });

    document.addEventListener('keydown', function (e) {
      if (!state.modalItem && !state.scalePick) return;
      if (e.key === 'Escape') {
        closeModal();
      } else if (e.key === 'Tab') {
        // Focus stays inside the dialog while it is open.
        var items = Array.prototype.filter.call(
          document.querySelectorAll('.modal-card button, .modal-card input, .modal-card select'),
          function (el) { return !el.disabled && el.offsetParent !== null; }
        );
        var edge = e.shiftKey ? items[0] : items[items.length - 1];
        if (document.activeElement === edge) {
          e.preventDefault();
          (e.shiftKey ? items[items.length - 1] : items[0]).focus();
        }
      }
    });

    // While typing, save without redrawing
    document.addEventListener('input', function (e) {
      var ymd = state.selectedDate;
      if (e.target.id === 'note-search') {
        state.noteQuery = e.target.value;
        document.getElementById('note-list').innerHTML = renderNotesList();
      } else if (e.target.id === 'daily-note-input') {
        setCoreFields(ymd, { note: e.target.value }, true);
      } else if (e.target.id === 'symptom-context-input') {
        setCoreFields(ymd, { symptom_context: e.target.value }, true);
      }
    });

    /** Number fields are saved on leaving the field, so a half-typed "7:" is not parsed. */
    function commitNumber(el) {
      var ymd = state.selectedDate;
      var isMetric = el.hasAttribute('data-metric-id');
      var max = el.id === 'sleep-input' ? 14 : el.id === 'screen-input' ? 16 : 100000;
      var val = Analytics.parseHours(el.value);
      if (Number.isNaN(val) || val > max) {
        el.setAttribute('aria-invalid', 'true');
        el.title = isMetric ? 'Enter a number, for example 3 or 2.5' : 'Enter hours, for example 7.5 or 7:30 (maximum ' + max + ')';
        return;
      }
      if (isMetric) {
        var patch = {};
        patch[el.getAttribute('data-metric-id')] = val === '' ? 0 : val;
        setLogValues(ymd, patch, null, true);
      } else if (el.id === 'sleep-input') {
        setCoreFields(ymd, { sleep_hours: val, sleep_source: 'manual' }, true);
      } else {
        setCoreFields(ymd, { screen_hours: val }, true);
      }
      // No render(): this event fires while another button is already being tapped, and
      // replacing the HTML at that moment would lose the tap.
      el.removeAttribute('aria-invalid');
      el.value = formatHoursValue(val);
      var box = el.closest('.metric-box');
      Array.prototype.forEach.call(box.querySelectorAll('.qchip'), function (chip) {
        var on = val !== '' && Number(chip.getAttribute('data-val')) === val;
        chip.classList.toggle('active', on);
        chip.setAttribute('aria-pressed', on);
      });
      var label = box.querySelector('.metric-label');
      var pill = label.querySelector('.auto-pill');
      if (pill) pill.remove();
      var field = isMetric ? 'item:' + el.getAttribute('data-metric-id') : el.id === 'sleep-input' ? 'sleep_hours' : 'screen_hours';
      label.insertAdjacentHTML('beforeend', autoPill(state.coreMap[ymd], state.logMap[ymd] || {}, field));
    }

    document.addEventListener('change', function (e) {
      var id = e.target.id;
      if (id === 'sleep-input' || id === 'screen-input' || e.target.hasAttribute('data-metric-id')) {
        commitNumber(e.target);
      } else if (id === 'today-date-picker' && e.target.value) {
        var picked = e.target.value > state.today ? state.today : e.target.value;
        state.selectedDate = picked;
        state.weekAnchorDate = picked;
        render();
      } else if (id === 'grid-block-filter') {
        state.gridBlockFilter = e.target.value;
        render();
      } else if (id === 'grid-show-hidden') {
        state.gridShowHidden = e.target.checked;
        render();
      } else if (id === 'stats-period-select') {
        state.statsPeriod = e.target.value;
        render();
      } else if (id === 'stats-include-hidden') {
        state.statsIncludeHidden = e.target.checked;
        render();
      } else if (id === 'highlight-select') {
        state.highlightId = e.target.value;
        render();
      } else if (id === 'focus-select') {
        state.focusSymptomId = e.target.value;
        render();
      } else if (id === 'impact-factor-select') {
        state.impactFactorCat = e.target.value;
        render();
      } else if (id === 'impact-outcome-select') {
        state.impactOutcome = e.target.value;
        render();
      } else if (id === 'impact-lag-select') {
        state.impactLag = Number(e.target.value);
        render();
      } else if (id === 'pref-hide-support') {
        prefs.hideSupportBox = e.target.checked;
        adapter.savePrefs(prefs);
        render();
      } else if (id === 'm-parent') {
        updateModalFields();
      } else if (id === 'm-block') {
        document.getElementById('m-type').value = { symptoms: 'scale_0_3', metrics: 'number', habits: 'boolean' }[e.target.value];
        updateModalFields();
      } else if (id === 'import-json-input' && e.target.files && e.target.files[0]) {
        restoreBackup(e.target.files[0]);
        e.target.value = '';
      } else if (id === 'import-fitbit-input' && e.target.files && e.target.files[0]) {
        importSleep(Array.prototype.slice.call(e.target.files));
        e.target.value = '';
      } else if (id === 'import-diary-what') {
        state.diaryWhat = e.target.value;
      } else if (id === 'import-diary-input' && e.target.files && e.target.files[0]) {
        importTimeDiary(e.target.files[0], state.diaryWhat);
        e.target.value = '';
      }
    });

    document.addEventListener('submit', function (e) {
      if (e.target.hasAttribute('data-pick-form')) {
        e.preventDefault();
        addPick(e.target);
        return;
      }
      if (e.target.id !== 'item-modal-form') return;
      e.preventDefault();
      var name = document.getElementById('m-name').value.trim();
      if (!name) return;
      var block = document.getElementById('m-block').value;
      var group = document.getElementById('m-group').value;
      var type = document.getElementById('m-type').value;
      var polarity = block === 'habits' ? 'positive' : 'negative';
      var obRaw = block === 'habits' ? document.getElementById('m-goal').value : '';
      var goal = obRaw ? Number(obRaw) : '';
      var parentId = block === 'symptoms' ? document.getElementById('m-parent').value : '';

      if (state.modalItem.isNew) {
        state.configItems.push(Object.assign(newItem(block, name), {
          group: group,
          input_type: type,
          weekly_goal: goal,
          polarity: polarity,
          parent_id: parentId
        }));
      } else {
        var existing = getItemById(state.modalItem.item_id);
        if (existing) {
          if (!changeInputType([existing], type)) return;
          existing.name = name;
          if (existing.block === block && existing.polarity) polarity = existing.polarity;
          existing.block = block;
          existing.group = group;
          existing.input_type = type;
          existing.polarity = polarity;
          existing.weekly_goal = goal;
          existing.parent_id = parentId;
        }
      }

      closeModal();
      adapter.saveConfigItems(state.configItems);
      render();
    });
  }

  function leaveDemo() {
    if (!state.demo) return;
    reloadFrom(adapter.stopDemo());
    maybeStartPicker();
    render();
    updateSyncBadge();
  }

  function restoreBackup(file) {
    leaveDemo();
    file.text().then(function (text) {
      var parsed;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        throw new Error('The file is not readable JSON.');
      }
      var backup = Analytics.normalizeBackup(parsed);
      if (!backup.ok) throw new Error(backup.error);
      var current = Object.keys(Object.assign({}, state.coreMap, state.logMap)).length;
      if (!window.confirm('The backup contains ' + backup.days + ' days and ' + backup.data.configItems.length +
          ' items. It will replace the ' + current + ' days you have now. Continue?')) return null;
      return adapter.importBackup(backup.data).then(function (data) {
        state.picker = null;
        markBackup();
        reloadFrom(data);
        updateSyncBadge();
        window.alert('Backup restored.');
      });
    }).catch(function (err) {
      window.alert('Restore failed: ' + err.message);
    });
  }

  function importSleep(files) {
    leaveDemo();
    Promise.all(files.map(function (f) { return f.text(); })).then(function (texts) {
      var byDate = {};
      var firstError = '';
      texts.forEach(function (t) {
        var parsed = Analytics.parseSleepFile(t);
        firstError = firstError || parsed.errors[0] || '';
        parsed.entries.forEach(function (en) { byDate[en.date] = en; });
      });
      var entries = Object.keys(byDate).sort().map(function (d) { return byDate[d]; });
      if (entries.length === 0) {
        window.alert(firstError || 'No nights of sleep found.');
        return;
      }
      var overwritten = entries.filter(function (en) {
        var c = state.coreMap[en.date];
        return c && Analytics.hasValue(c.sleep_hours) && Number(c.sleep_hours) !== en.sleep_hours;
      }).length;
      if (!window.confirm('Found ' + entries.length + ' nights (' + entries[0].date + ' → ' + entries[entries.length - 1].date + ').' +
          (overwritten > 0 ? ' For ' + overwritten + ' of them the existing value will be replaced.' : '') + ' Import?')) return;
      reloadFrom(adapter.importSleepEntries(entries));
    });
  }

  /** Daily totals of the Online Time Diary extension, as PC screen time. Typed values stay. */
  function importTimeDiary(file, what) {
    leaveDemo();
    var screenCfg = getItemById('met_screen');
    if (!screenCfg || !screenCfg.active) {
      window.alert(screenCfg
        ? 'The ' + screenCfg.name + ' item is hidden. Show it again in Items, then import.'
        : 'There is no Screen time item: use "Restore initial list" to add it back, then import.');
      return;
    }
    file.text().then(function (text) {
      var parsed = Analytics.parseTimeDiaryBackup(text, what);
      if (parsed.error) {
        window.alert(parsed.error);
        return;
      }
      var c = Analytics.countScreenImport(parsed.entries, state.coreMap);
      if (!window.confirm('Found ' + c.days + ' days (' + c.first + ' → ' + c.last + '). ' +
          c.changed + ' will change' +
          (c.kept > 0 ? ', ' + c.kept + ' keep the value you typed' : '') + '. Import?')) return;
      var byDate = {};
      parsed.entries.forEach(function (en) { byDate[en.date] = { screen_pc: en.hours }; });
      reloadFrom(adapter.queueAutoValues(byDate));
    }).catch(function (err) {
      window.alert('Import failed: ' + err.message);
    });
  }

  /** Updates "today": the app can stay open past midnight. */
  function refreshToday() {
    var now = Analytics.todayYMD();
    if (now === state.today) return;
    if (state.selectedDate === state.today) {
      state.selectedDate = now;
      state.weekAnchorDate = now;
    }
    if (state.gridMonthYM === state.today.slice(0, 7)) state.gridMonthYM = now.slice(0, 7);
    if (state.reportWeekMonday === Analytics.getWeekMonday(state.today)) {
      state.reportWeekMonday = Analytics.getWeekMonday(now);
    }
    state.today = now;
    if (!state.loading) render();
  }

  var lastSync = 0;
  var synced = false;
  var phoneValues = '';

  /** What the Android app left in the address. It waits for the first good load, so it is never lost. */
  function takePhoneValues() {
    if (!phoneValues) return;
    var byDate = Analytics.parsePhoneValues(phoneValues, state.today, state.configItems, state.coreMap);
    phoneValues = '';
    adapter.clearHandoff();
    if (Object.keys(byDate).length > 0) reloadFrom(adapter.queueAutoValues(byDate));
  }

  /** A half-typed number is not saved yet: put it back in the field after redrawing. */
  function keepDraft(redraw) {
    var typing = document.activeElement;
    var draft = typing && typing.classList.contains('stepper-input') ? { id: typing.id, value: typing.value } : null;
    redraw();
    if (draft && document.getElementById(draft.id)) document.getElementById(draft.id).value = draft.value;
  }

  /** Reloads the date: on start and when coming back after using another device. */
  function sync() {
    lastSync = Date.now();
    return adapter.loadBootstrap().then(function (data) {
      state.loading = false;
      state.loadError = '';
      keepDraft(function () {
        reloadFrom(data);
        synced = true;
        maybeStartPicker();
        takePhoneValues();
        if (state.picker) render();
      });
      updateSyncBadge();
    }).catch(function (err) {
      state.syncStatus = 'error';
      state.syncError = err.message || 'Could not load the data';
      if (state.loading) {
        state.loading = false;
        state.loadError = state.syncError;
      }
      render();
    });
  }

  function init() {
    applyTheme(prefs.theme);
    adapter.onSyncStatus(function (status, detail) {
      state.syncStatus = status;
      state.syncError = detail || '';
      updateSyncBadge();
    });

    adapter.onExternalChange(reloadFrom);
    setupListeners();

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        adapter.flush();
        return;
      }
      refreshToday();
      if (adapter.isGas && Date.now() - lastSync > 60000) sync();
    });
    window.addEventListener('pagehide', function () { adapter.flush(); });
    window.addEventListener('online', function () { adapter.flush(); });
    window.addEventListener('resize', function () {
      if (state.activeTab === 'month' && !state.loading) render();
    });
    setInterval(refreshToday, 60000);

    // First the copy saved on this device, then fresh data.
    var cached = adapter.getCachedBootstrap();
    if (cached) {
      state.loading = false;
      reloadFrom(cached);
    } else {
      render();
    }
    if (adapter.isGas) {
      sync();
      adapter.readHandoff().then(function (hash) {
        phoneValues = hash;
        if (synced) keepDraft(takePhoneValues);
      });
    } else {
      updateSyncBadge();
      maybeStartPicker();
      if (state.picker) render();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
