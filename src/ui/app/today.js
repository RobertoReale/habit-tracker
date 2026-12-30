  /* ================= VIEW 1: TODAY ================= */

  var ICON_YES = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7"/></svg>';
  var ICON_NO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';

  /** Answer for a habit: >0 done, -1 explicitly not done, 0 no answer. */
  function habitValue(itemId, ymd) {
    return Number((state.logMap[ymd] && state.logMap[ymd][itemId]) || 0);
  }

  /** Tap after tap: empty → ✓ → ✗ → empty (scales go through 1, 2, 3). The good answer comes first, so to avoid it is ✗. */
  function nextHabitValue(item, value) {
    if (Analytics.isAvoid(item)) return value === 0 ? -1 : value < 0 ? 1 : item.input_type === 'scale_0_3' && value < 3 ? value + 1 : 0;
    if (value < 0) return 0;
    if (item.input_type === 'scale_0_3') return value < 3 ? value + 1 : -1;
    return value === 0 ? 1 : -1;
  }

  /** Not on pause that day, or done all the same. */
  function isAsked(item, ymd) {
    return !Analytics.isPaused(item, ymd) || habitValue(item.item_id, ymd) > 0;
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

  /**
   * ' yes' when it went as hoped, ' no' when it did not, ' some' for something allowed a few times a week, ' rest' for a
   * day off: with a goal of some times a week, or in a pause.
   */
  function habitClass(item, value, ymd) {
    if (value === 0) return '';
    if (Analytics.isGood(item, value)) return ' yes';
    if (Analytics.isAvoid(item)) return item.weekly_goal ? ' some' : ' no';
    return Analytics.hasRestDays(item) || (ymd && Analytics.isPaused(item, ymd)) ? ' rest' : ' no';
  }

  function habitAnswerText(item, value) {
    if (value < 0 && Analytics.isAvoid(item)) return tr('avoided');
    if (value > 0 && isScale(item)) return tr('{value} out of {max}', { value: value, max: Analytics.scaleMax(item) });
    if (value > 0 && Analytics.isAvoid(item)) return tr('it happened');
    return value > 0 ? tr('done') : value < 0 ? tr('not done') : tr('not answered');
  }

  /** How many days the Today grid shows at once. */
  function homeColumns() {
    if (isPhone()) return window.innerWidth < 350 ? 4 : 5;
    if (state.tour && window.innerHeight <= 480) return 5; // the card of the tour is beside them
    if (window.innerWidth >= 1100) return Math.min(14, Math.floor(((Math.min(1280, window.innerWidth) - 54) * 0.56 - 210) / 42)); // half of the page, see .today-cols
    // On a tablet, an open foldable or a phone on its side the names need room too.
    return Math.max(5, Math.min(14, Math.floor((window.innerWidth - 250) / 42)));
  }

  /** Small line under the name: weekly goal, current streak, or times this week. */
  function habitHint(item, ymd, wasTracked) {
    if (Analytics.isPaused(item, ymd)) return tr('on pause');
    var target = Number(item.weekly_goal);
    var monday = Analytics.getWeekMonday(ymd);
    var done = Analytics.listDatesBetween(monday, Analytics.addDays(monday, 6)).filter(function (d) {
      return habitValue(item.item_id, d) > 0;
    }).length;
    if (target > 0) {
      if (Analytics.isAvoid(item)) return tr('{done} this week, at most {target}', { done: done, target: target });
      // A day of the past says how it went, not what is left to do.
      var left = ymd === state.today ? Analytics.goalDaysLeft(item, ymd, state.logMap, wasTracked) : 0;
      return tr('{done}/{target} this week', { done: done, target: target }) + (left > 0 ? ' · <span class="days-left">' + trn(left, '{n} day left', '{n} days left') + '</span>' : '');
    }
    if (Analytics.isAvoid(item)) {
      var without = Analytics.daysWithout(item.item_id, ymd, state.logMap);
      return without > 0 ? trn(without, '{n} day without', '{n} days without') : tr('to avoid');
    }
    var run = Analytics.daysInARow(item, ymd, state.logMap);
    if (run >= 3) return tr('{n} days in a row', { n: run });
    return done > 0 ? tr('{n}× this week', { n: done }) : '';
  }

  /** Inline detail bar under a ticked habit or symptom: named options/people (+ quick add) and/or short text. */
  function renderItemDetailBar(item, ymd, isHabit) {
    var dayLog = state.logMap[ymd] || {};
    var kids = childItemsOf(item.item_id, false);
    var detVal = (state.detailMap[ymd] && state.detailMap[ymd][item.item_id]) || '';
    var showTags = kids.length > 0 || item.detail_mode === 'tags' || item.detail_mode === 'both';
    var showNote = item.detail_mode === 'note' || item.detail_mode === 'both' || Boolean(detVal);
    if (!showTags && !showNote) return '';
    var promptText = item.detail_prompt || (showTags && !showNote ? (isHabit ? tr('Which ones?') : tr('About what?')) : tr('Detail'));
    var adding = showTags && (state.quickDetailFor === item.item_id || kids.length === 0);

    var chipsHtml = '';
    if (showTags) {
      chipsHtml =
        '<div class="detail-tags-wrap">' +
        kids.map(function (kid) {
          var kOn = Number(dayLog[kid.item_id] || 0) > 0;
          return (
            '<button type="button" class="subtheme-chip' + (isHabit ? ' habit-tag-chip' : '') + (kOn ? ' active' : '') + '" data-action="toggle-subtheme" data-id="' + esc(kid.item_id) + '" data-parent="' + esc(item.item_id) + '" data-date="' + esc(ymd) + '" aria-pressed="' + kOn + '">' +
            (kOn ? '✓ ' : '') + esc(kid.name) +
            '</button>'
          );
        }).join('') +
        (adding
          ? '<form class="quick-detail-form" data-quick-detail-form="' + esc(item.item_id) + '" data-date="' + esc(ymd) + '">' +
            '<input type="text" class="text-input quick-detail-input" id="quick-detail-input-' + esc(item.item_id) + '" maxlength="60" autocomplete="off" placeholder="' + tr('Add name or option') + '" aria-label="' + tr('Add a detail to {name}', { name: esc(item.name) }) + '" />' +
            '<button type="submit" class="btn btn-sm btn-primary">' + tr('Add') + '</button>' +
            (kids.length > 0 ? '<button type="button" class="btn btn-sm" data-action="quick-detail-open" data-id="' + esc(item.item_id) + '">' + tr('Done') + '</button>' : '') +
            '</form>'
          : '<button type="button" class="detail-add" data-action="quick-detail-open" data-id="' + esc(item.item_id) + '" aria-label="' + tr('Add a detail to {name}', { name: esc(item.name) }) + '">+ ' + tr('Add') + '</button>') +
        '</div>';
    }

    var noteHtml = showNote
      ? '<input type="text" class="text-input habit-detail-input" id="item-detail-' + esc(item.item_id) + '" data-item-detail="' + esc(item.item_id) + '" data-date="' + esc(ymd) + '" value="' + esc(detVal) + '" maxlength="200" placeholder="' + esc(item.detail_prompt || tr('Write a detail…')) + '" aria-label="' + esc(item.name + ': ' + promptText) + '" />'
      : '';

    return (
      '<div class="' + (isHabit ? 'habit-detail-bar' : 'subthemes-box') + '">' +
      '<span class="subthemes-label">' + esc(promptText) + '</span>' +
      chipsHtml +
      noteHtml +
      '</div>'
    );
  }

  /** Moves the day below, where someone who wants to correct yesterday is looking. */
  function renderDayNav(ymd) {
    var isPast = ymd !== state.today;
    var label = !isPast ? tr('Today') : ymd === Analytics.addDays(state.today, -1) ? tr('Yesterday') : esc(formatShortDate(ymd));
    return (
      '<div class="day-nav' + (isPast ? ' past' : '') + '">' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="step-day" data-delta="-1" aria-label="' + tr('Day before') + '">‹</button>' +
      '<span aria-live="polite">' + label + '</span>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="step-day" data-delta="1" aria-label="' + tr('Day after') + '"' + (!isPast ? ' disabled' : '') + '>›</button>' +
      '</div>'
    );
  }

  /** Gap of >= 3 days since the last logged day, when today is still empty. */
  function awayGap() {
    if (Analytics.isCheckinDay(state.today, state.coreMap, state.logMap)) return null;
    var last = '';
    Object.keys(state.coreMap).concat(Object.keys(state.logMap)).forEach(function (d) {
      if (d > last && d < state.today && Analytics.isCheckinDay(d, state.coreMap, state.logMap)) last = d;
    });
    if (!last) return null;
    var days = Analytics.listDatesBetween(last, state.today).length - 1;
    return days >= 3 ? { days: days, from: Analytics.addDays(last, 1), to: Analytics.addDays(state.today, -1) } : null;
  }

  /** How the boxes work, for these habits. */
  function tapText(habits) {
    var avoid = habits.filter(Analytics.isAvoid).length;
    return [
      avoid < habits.length ? tr('Tap a box once for ✓, twice for ✗, three times to clear it.') : '',
      avoid > 0 ? tr('For the things to avoid it starts from ✗, which is the green one.') : ''
    ].filter(Boolean).join(' ');
  }

  /** The tip stays for the first days, or until somebody has gone through all the taps. */
  function knowsTaps() {
    return prefs.tipDone || Analytics.countCheckinsAfter('', state.coreMap, state.logMap) > 3;
  }

  function renderHabitCard(ymd, isToday) {
    var habits = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false, includeChildren: false });
    var cols = homeColumns();
    state.shownColumns = cols;
    var end = state.weekAnchorDate > state.today ? state.today : state.weekAnchorDate;
    var dates = Analytics.listDatesBetween(Analytics.addDays(end, 1 - cols), end);
    var asked = habits.filter(function (h) { return isAsked(h, ymd); });
    var done = asked.filter(function (h) { return Analytics.isGood(h, habitValue(h.item_id, ymd)); }).length;
    var open = asked.filter(function (h) { return habitValue(h.item_id, ymd) === 0; }).length;
    var wanted = asked.length - asked.filter(function (h) { return habitClass(h, habitValue(h.item_id, ymd)) === ' rest'; }).length;
    var onPause = isToday ? habits.filter(function (h) { return Analytics.isPaused(h, ymd); }).length : 0;
    var hasAvoid = habits.some(Analytics.isAvoid);
    var canUndo = state.undo && state.undo.date === ymd;
    var gap = isToday && !state.demo ? awayGap() : null;
    var canPauseAway = Boolean(gap) && habits.some(function (h) { return !Analytics.isPaused(h, gap.from) || !Analytics.isPaused(h, gap.to); });
    var isMidnightWindow = isToday && Analytics.formatYMD(new Date()) !== ymd;
    var showWelcomeBack = Boolean(gap) && !isMidnightWindow;
    var tip = habits.length === 0 || state.demo ? ''
      : isMidnightWindow ? tr('It is past midnight, but until {time} you are still logging {day}. You can change the time in the settings.', { time: Analytics.getDayEnd() + ':00', day: esc(formatShortDate(ymd)) })
      : showWelcomeBack ? tr('Welcome back! No need to fill in the days you missed: start again from today.')
      : !knowsTaps() ? tapText(habits) + ' ' + tr('Tap a name to pick the answer from a list, or to edit it.') : '';
    var tipHtml = !tip ? ''
      : showWelcomeBack && canPauseAway
      ? '<div class="tap-tip tap-tip-row"><span>' + tip + '</span><button type="button" class="btn btn-sm" data-action="pause-away">' + tr('Pause those days') + '</button></div>'
      : '<div class="tap-tip">' + tip + '</div>';
    var yesterday = Analytics.addDays(state.today, -1);
    var unfinishedYest = isToday && !state.demo && !state.tour && prefs.yesterdayDismissed !== yesterday
      ? Analytics.unfinishedHabitsOn(yesterday, state.configItems, state.coreMap, state.logMap)
      : 0;
    var yesterdayNudge = unfinishedYest > 0
      ? '<div class="yesterday-nudge"><span>' + trn(unfinishedYest, '1 empty box left from yesterday', '{n} empty boxes left from yesterday') + '</span>' +
        '<div class="yesterday-nudge-actions">' +
        '<button type="button" class="btn btn-sm btn-primary" data-action="open-yesterday">' + tr('Complete yesterday') + '</button>' +
        '<button type="button" class="btn btn-sm" data-action="dismiss-yesterday" aria-label="' + tr('Hide') + '">✕</button>' +
        '</div></div>'
      : '';

    var head = dates.map(function (d) {
      var mood = Seed.MOOD_BY_VALUE[(state.coreMap[d] || {}).mood];
      return (
        '<button type="button" class="day-head' + (d === ymd ? ' selected' : '') + '" data-action="select-day" data-date="' + d + '" aria-pressed="' + (d === ymd) + '" aria-label="' + esc(formatDisplayDate(d)) + '">' +
        '<span>' + tr(Analytics.WEEKDAY_SHORT[Analytics.getWeekdayIndexMondayFirst(d)]) + '</span>' +
        '<strong>' + Number(d.slice(8, 10)) + '</strong>' +
        '<i' + (mood ? ' style="background:' + mood.color + '"' : '') + '></i>' +
        '</button>'
      );
    }).join('');

    var wasTracked = Analytics.buildTrackedTest(state.configItems, state.logMap);
    var rows = habits.map(function (h) {
      var hint = habitHint(h, ymd, wasTracked);
      var kids = childItemsOf(h.item_id, false);
      var rowHtml =
        '<div class="habit-row"><button type="button" class="habit-name" data-action="item-menu" data-id="' + esc(h.item_id) + '" aria-haspopup="dialog" aria-label="' + tr('Options for {name}', { name: esc(h.name) }) + '">' +
        '<span>' + esc(h.name) + '&nbsp;<i aria-hidden="true">›</i></span>' + (hint ? '<small>' + hint + '</small>' : '') + '</button>' +
        dates.map(function (d) {
          var value = habitValue(h.item_id, d);
          var isOff = value === 0 && Analytics.isPaused(h, d);
          var hasDet = value > 0 && (Boolean(state.detailMap[d] && state.detailMap[d][h.item_id]) ||
            kids.some(function (k) { return habitValue(k.item_id, d) > 0; }));
          var isRestored = Boolean(state.restoredFlash && state.restoredFlash.date === d && state.restoredFlash.itemId === h.item_id);
          return (
            '<button type="button" class="day-cell' + (isOff ? ' off' : habitClass(h, value, d)) + (d === ymd ? ' selected' : '') + (hasDet ? ' has-detail' : '') + (isRestored ? ' just-restored' : '') + '" data-action="cycle-habit" data-id="' + esc(h.item_id) + '" data-date="' + d + '" aria-label="' +
            esc(h.name + ', ' + formatDisplayDate(d) + ': ' + (isOff ? tr('on pause') : habitAnswerText(h, value))) + '"><span>' + (isOff ? '–' : habitMark(h, value)) + '</span></button>'
          );
        }).join('') +
        '</div>';
      var detailBar = habitValue(h.item_id, ymd) > 0 ? renderItemDetailBar(h, ymd, true) : '';
      return rowHtml + detailBar;
    }).join('');

    return (
      '<section class="card habit-card">' +
      '<div class="week-top-row">' +
      '<div class="date-heading">' + esc(formatDisplayDate(ymd)) + (isToday ? '<span class="today-sep"> · </span><span class="today-tag">' + tr('Today') + '</span>' : '') + '</div>' +
      '<div class="week-controls">' +
      (!isToday ? '<button type="button" class="btn btn-sm btn-primary" data-action="go-today">' + tr('Today') + '</button>' : '') +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="shift-week" data-delta="-' + cols + '" aria-label="' + tr('Previous days') + '">‹</button>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="shift-week" data-delta="' + cols + '" aria-label="' + tr('Next days') + '"' + (end >= state.today ? ' disabled' : '') + '>›</button>' +
      '<span class="date-pick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke-linecap="round"/></svg>' +
      '<input type="date" class="date-picker-input" id="today-date-picker" value="' + esc(ymd) + '" min="' + FIRST_DAY + '" max="' + esc(state.today) + '" aria-label="' + tr('Pick a date') + '" /></span>' +
      '</div></div>' +
      (tipHtml + yesterdayNudge) +
      (habits.length > 0
        ? (wanted > 0 ? '<div class="day-progress"><div class="progress-track"><div class="progress-fill positive" style="width:' + Math.round((done / wanted) * 100) + '%;"></div></div><span>' + tr('{n} of {total}', { n: done, total: wanted }) + '</span></div>' : '') +
          '<div class="habit-grid" style="--days:' + cols + '"><div class="habit-row habit-head"><div class="habit-name"></div>' + head + '</div>' + rows + '</div>'
        : '<div class="empty-chart-box">' + tr('Add the first thing to tick every day.') + '</div>') +
      (onPause > 0 ? '<div class="auto-none"><span>' + trn(onPause, '{n} habit on pause: it does not count.', '{n} habits on pause: they do not count.') + '</span><button type="button" class="btn btn-sm" data-action="resume-all">' + tr('Resume') + '</button></div>' : '') +
      '<div class="habit-foot">' +
      '<button type="button" class="btn btn-sm" data-action="open-add-item">' + tr('+ Add') + '</button>' +
      (canUndo ? '<button type="button" class="btn btn-sm" data-action="undo-fill">' + tr('Undo') + '</button>'
        : open > 1 && open === asked.length && asked.some(canFill)
        ? '<button type="button" class="btn btn-sm btn-primary" data-action="fill-yes">✓ ' + (hasAvoid ? tr('All as planned') : tr('All done')) + '</button>'
        : open > 0 && open < asked.length
        ? '<button type="button" class="btn btn-sm" data-action="fill-no">' + trn(open, 'Put ✗ in the empty one', 'Put ✗ in the {n} empty ones') + '</button>'
        : '') +
      '</div>' +
      '</section>'
    );
  }
  /** Whether “All done” can answer for it: not how much, on a scale. */
  function canFill(item) {
    return Analytics.isAvoid(item) || !isScale(item);
  }

  /** Discreet progress nudge during the first ~10 days so new users see the next chart unlock. */
  function renderJourneyCard() {
    if (state.demo || state.tour || state.mode !== 'local' || prefs.hideJourney) return '';
    var roadmap = Analytics.computeUnlockRoadmap(state.configItems, state.coreMap, state.logMap, state.today);
    if (!roadmap.next || roadmap.loggedDays >= 10) return '';
    var m = roadmap.next;
    var info = milestoneInfo(m.id);
    var pct = Math.min(100, Math.round((m.current / m.target) * 100));
    var moodHint = m.metric === 'mood' && roadmap.moodDays < roadmap.loggedDays ? ' · ' + tr('Log your mood to count today') : '';
    return (
      '<section class="card journey-card">' +
      '<div class="journey-head"><div><h2 class="card-title">' + trn(m.missing, '1 more day to unlock: {name}', '{n} more days to unlock: {name}', { name: esc(info.title) }) + '</h2>' +
      '<div class="card-subtitle">' + esc(info.desc) + esc(moodHint) + '</div></div>' +
      '<div class="toolbar-group no-wrap"><button type="button" class="btn btn-sm" data-action="open-stats">' +
      (roadmap.loggedDays < DAYS_FOR_STATS ? tr('See roadmap') : tr('Open Stats')) + '</button>' +
      '<button type="button" class="btn btn-sm" data-action="hide-journey" aria-label="' + tr('Hide') + '">✕</button></div></div>' +
      '<div class="roadmap-bar-row"><div class="progress-track"><div class="progress-fill" style="width:' + pct + '%;"></div></div>' +
      '<span class="pill-badge">' + m.current + ' / ' + m.target + '</span></div>' +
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
        '<span class="mood-btn-label">' + esc(tr(meta.label)) + '</span>' +
        '</button>'
      );
    }).join('');

    // Sleep & screen time
    var sleepVal = Analytics.hasValue(core.sleep_hours) ? core.sleep_hours : '';
    var sleepChips = [6, 6.5, 7, 7.5, 8, 8.5].map(function (h) {
      var act = sleepVal !== '' && Math.abs(Number(sleepVal) - h) < 0.01;
      return '<button type="button" class="qchip' + (act ? ' active' : '') + '" data-action="set-sleep" data-val="' + h + '" aria-pressed="' + act + '">' + formatDuration(h) + '</button>';
    }).join('');

    var screenCfg = getItemById('met_screen');
    var screenHtml = '';
    if (screenCfg && screenCfg.active && screenCfg.input_type !== 'boolean' && showsAutoValue(core, dayLog, 'screen_hours')) {
      screenHtml = renderAutoValue(screenCfg.name, 'screen_hours', formatDuration(core.screen_hours), goalNote(screenCfg, core.screen_hours));
    } else if (screenCfg && screenCfg.active && screenCfg.input_type !== 'boolean' && isOnItsWay(core, dayLog, 'screen_hours')) {
      screenHtml = renderMissingValue(screenCfg.name, 'screen_hours', goalNote(screenCfg, ''));
    } else if (screenCfg && screenCfg.active) {
      var screenVal = Analytics.hasValue(core.screen_hours) ? core.screen_hours : '';
      if (screenCfg.input_type === 'boolean') {
        var screenYes = screenVal !== '' && Number(screenVal) > 0;
        var screenNo = screenVal !== '' && Number(screenVal) === 0;
        screenHtml =
          '<div class="metric-box">' +
          '<div class="metric-box-head">' + numberName(screenCfg.name, 'screen_hours', autoPill(core, dayLog, 'screen_hours')) + '<span class="pill-badge">' + tr('Yes / No') + '</span></div>' +
          '<div class="quick-chips">' +
          '<button type="button" class="btn btn-sm ' + (screenNo ? 'btn-positive' : '') + '" data-action="set-screen" data-val="0">' + tr('No / A little') + '</button>' +
          '<button type="button" class="btn btn-sm ' + (screenYes ? 'btn-primary' : '') + '" data-action="set-screen" data-val="1">' + tr('Yes') + '</button>' +
          '</div>' +
          '</div>';
      } else {
        var screenChips = [0, 0.5, 1, 1.5, 2, 3].map(function (h) {
          var act = screenVal !== '' && Math.abs(Number(screenVal) - h) < 0.01;
          return '<button type="button" class="qchip' + (act ? ' active' : '') + '" data-action="set-screen" data-val="' + h + '" aria-pressed="' + act + '">' + formatDuration(h) + '</button>';
        }).join('');
        screenHtml =
          '<div class="metric-box with-chips">' +
          '<div class="metric-box-head"><div>' + numberName(screenCfg.name, 'screen_hours', autoPill(core, dayLog, 'screen_hours')) + goalNote(screenCfg, screenVal) + '</div></div>' +
          '<div class="stepper-row">' +
          '<button type="button" class="btn btn-sm" data-action="step-screen" data-delta="-0.25" aria-label="' + tr('Remove 15 minutes') + '">−15m</button>' +
          '<input type="text" inputmode="text" autocomplete="off" class="stepper-input" id="screen-input" value="' + esc(formatClock(screenVal)) + '" placeholder="' + tr('hours') + '" aria-label="' + tr('{name} in hours, for example 1.5 or 1:30', { name: esc(screenCfg.name) }) + '" />' +
          '<button type="button" class="btn btn-sm" data-action="step-screen" data-delta="0.25" aria-label="' + tr('Add 15 minutes') + '">+15m</button>' +
          '</div>' +
          '<div class="quick-chips">' + screenChips + '</div>' +
          '</div>';
      }
    }

    var noteHtml =
      '<div class="note-box"><label class="metric-label" for="daily-note-input">' + tr('Daily note') + '</label>' +
      '<textarea class="note-textarea" id="daily-note-input" placeholder="' + tr('Something worth remembering') + '">' + esc(core.note || '') + '</textarea></div>';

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
        '<span class="calm-banner-text">' + tr('✓ No symptoms') + '</span>' +
        '<button type="button" class="btn btn-sm" data-action="expand-symptoms">' + tr('Edit') + '</button>' +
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
              return '<button type="button" class="int-btn' + (val === lvl ? ' selected' : '') + '" data-action="set-item-val" data-id="' + esc(sym.item_id) + '" data-val="' + lvl + '">' + esc(tr(sLabels[lvl])) + '</button>';
            }).join('') +
            '<button type="button" class="int-btn-clear" data-action="set-item-val" data-id="' + esc(sym.item_id) + '" data-val="0" aria-label="' + tr('Clear') + '">✕</button>' +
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
            ? '<span class="pill-badge warn">' + esc(tr(Seed.SCALE_0_3_LABELS.negative[val] || String(val))) + '</span>'
            : isOn && usesPad(sym) ? '<span class="pill-badge warn">' + val + ' / 10</span>' : '') +
          '</button>' +
          intensityBar +
          '</div>';

        // Sub-theme chips & optional detail note right under any parent with details.
        // They only appear when relevant, so ordinary days stay short.
        if (isOn) {
          chipHtml += renderItemDetailBar(sym, ymd, false);
        }
        return chipHtml;
      };

      symptomsBodyHtml = renderGroups(mainSymptoms, 'symptoms', renderSymptomChip);
    }

    // Context (shown when a symptom is present)
    var contextHtml = '';
    if (anySymptomPositive) {
      contextHtml =
        '<div class="symptom-context-box">' +
        '<div class="symptom-context-title">' + tr('When was it? (optional)') + '</div>' +
        mainSymptoms.filter(function (s) { return Number(dayLog[s.item_id] || 0) > 0; }).map(function (s) {
          var at = Analytics.symptomTime(core, s.item_id);
          return (
            '<div class="symptom-when" role="group" aria-label="' + esc(s.name) + '"><span>' + esc(s.name) + '</span><div>' +
            Seed.TIMES_OF_DAY.map(function (m) {
              return (
                '<button type="button" class="qchip' + (at === m.key ? ' active' : '') + '" data-action="set-symptom-time" data-id="' + esc(s.item_id) + '" data-moment="' + m.key + '" aria-pressed="' + (at === m.key) + '">' +
                esc(tr(m.label)) +
                '</button>'
              );
            }).join('') +
            '</div></div>'
          );
        }).join('') +
        '<label class="symptom-context-title" for="symptom-context-input">' + tr('What was going on that day? (optional)') + '</label>' +
        '<input type="text" class="text-input" id="symptom-context-input" value="' + esc(core.symptom_context || '') + '" placeholder="' + tr('E.g. after a long day, skipped lunch...') + '" />' +
        '<div class="card-subtitle">' + tr('You find both in Stats → Symptoms, for each symptom.') + '</div>' +
        '</div>';
    }


    var extraMetrics = renderCustomMetrics(core, dayLog, screenHtml);
    var noted = allActiveSymptoms.filter(function (s) { return !s.parent_id && Number(dayLog[s.item_id] || 0) > 0; }).length +
      (core.note && core.note.trim() !== '' ? 1 : 0);
    var moreOpen = Boolean(prefs.moreOpen);
    var moreParts = [allActiveSymptoms.length > 0 ? tr('symptoms') : '', extraMetrics ? tr('numbers') : '', tr('note')].filter(Boolean);
    var lastPart = moreParts.pop();
    var moreTitle = moreParts.length > 0 ? tr('{list} and {last}', { list: moreParts.join(', '), last: lastPart }) : lastPart;
    var sleepName = isToday ? tr('Sleep (last night)') : tr('Sleep (the night before)');
    var sleepHtml = showsAutoValue(core, dayLog, 'sleep_hours')
      ? renderAutoValue(sleepName, 'sleep_hours', formatDuration(sleepVal))
      : isOnItsWay(core, dayLog, 'sleep_hours')
      ? renderMissingValue(sleepName, 'sleep_hours')
      : '<div class="metric-box with-chips">' +
        '<div class="metric-box-head"><span class="metric-label">' + sleepName + autoPill(core, dayLog, 'sleep_hours') + '</span></div>' +
        '<div class="stepper-row">' +
        '<button type="button" class="btn btn-sm" data-action="step-sleep" data-delta="-0.5" aria-label="' + tr('Remove half an hour') + '">−30m</button>' +
        '<input type="text" inputmode="text" autocomplete="off" class="stepper-input" id="sleep-input" value="' + esc(formatClock(sleepVal)) + '" placeholder="' + tr('hours') + '" aria-label="' + tr('Hours of sleep, for example 7.5 or 7:30') + '" />' +
        '<button type="button" class="btn btn-sm" data-action="step-sleep" data-delta="0.5" aria-label="' + tr('Add half an hour') + '">+30m</button>' +
        '</div>' +
        '<div class="quick-chips">' + sleepChips + '</div>' +
        (phone && isToday && sleepVal === '' && !state.demo && (phoneInfo().health || {}).sleep && !Analytics.arrivesByItself(state.coreMap, ymd, 'sleep_hours') &&
          Analytics.lastArrival(state.coreMap, state.today, 'sleep_hours') // without a watch there is nothing to look into
          ? '<div class="auto-none"><span>' + tr('Sleep does not arrive from the watch any more.') + '</span><button type="button" class="btn btn-sm" data-action="see-sources">' + tr('See why') + '</button></div>' : '') +
        '</div>';

    var dayCompleteHtml = isToday && !state.demo && !state.tour && isDayComplete(ymd)
      ? '<div class="day-complete-bar" role="status"><span>✓ ' + tr('Today is complete') + '</span></div>'
      : '';

    return (
      renderLocalBanner() +
      '<div class="today-cols"><div>' + renderHabitCard(ymd, isToday) + '</div><div>' +

      '<section class="card mood-card">' +
      '<div class="card-header keep-row"><h2 class="card-title">' + (isToday ? tr('How are you today?') : tr('How did it go?')) + '</h2>' + renderDayNav(ymd) + '</div>' +
      '<div class="mood-row">' + moodBtns + '</div>' +
      sleepHtml +
      dayCompleteHtml +
      '</section>' +

      '<button type="button" class="more-toggle" data-action="toggle-details" aria-expanded="' + moreOpen + '">' +
      '<span><strong>' + esc(capitalize(moreTitle)) + '</strong><small>' + tr('Optional') + (noted > 0 ? ' · ' + trn(noted, '{n} thing noted', '{n} things noted') : '') + '</small></span>' +
      '<i aria-hidden="true">' + (moreOpen ? '▴' : '▾') + '</i></button>' +
      (moreOpen
        ? (allActiveSymptoms.length > 0
            ? '<section class="card' + (isCalmCollapsed ? ' calm' : '') + '">' +
              '<div class="card-header keep-row">' +
              '<div><h2 class="card-title">' + tr('Symptoms') + (isToday ? '' : ' · ' + esc(formatShortDate(ymd))) + '</h2>' + (isCalmCollapsed ? '' : '<div class="card-subtitle">' + tr('Tap the ones you had, then pick how strong') + '</div>') + '</div>' +
              '<button type="button" class="btn btn-sm ' + (core.no_symptoms_confirmed && !anySymptomPositive ? 'btn-positive' : '') + '" data-action="all-calm-today" aria-pressed="' + Boolean(core.no_symptoms_confirmed && !anySymptomPositive) + '">' + (isToday ? tr('None today') : tr('None that day')) + '</button>' +
              '</div>' +
              symptomsBodyHtml +
              contextHtml +

              (isCalmCollapsed ? '' : '<div class="habit-foot"><button type="button" class="btn btn-sm" data-action="open-add-item" data-block="symptoms">' + tr('+ Add') + '</button>' +
                '<button type="button" class="btn btn-sm" data-action="edit-list" data-block="symptoms">' + tr('Edit or delete') + '</button></div>') +
              '</section>'
            : '') +
          '<section class="card">' + (extraMetrics ? '<div class="metrics-split">' + extraMetrics + '</div>' : '') + noteHtml + '</section>'
        : '') +
      '</div></div>' +
      renderJourneyCard()
    );
  }
