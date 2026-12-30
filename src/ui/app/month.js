  /* ================= VIEW 2: MONTH GRID ================= */

  var HABIT_MARKS = { ' yes': ' grid-mark-ok', ' no': ' grid-mark-no', ' some': ' grid-mark-some', ' rest': ' grid-mark-dot' };

  function renderMonthView() {
    var bounds = Analytics.getMonthBounds(state.gridMonthYM);
    var dates = bounds.dates;
    // On a phone the names go above their row, so a whole week fits, with boxes easy to tap.
    var isNarrow = window.innerWidth <= 640;
    var dayW = isNarrow ? Math.max(40, Math.floor((document.documentElement.clientWidth - 30) / 7)) : window.innerWidth < 768 ? 36 : 30;
    var isCurrentMonth = bounds.ym === state.today.slice(0, 7);
    var wasTracked = Analytics.buildTrackedTest(state.configItems, state.logMap);

    var chosenItems = Analytics.orderWithChildrenGrouped(
      Analytics.getFilteredItems(state.configItems, {
        includeHidden: state.gridShowHidden,
        includeChildren: true
      })
    ).filter(function (v) {
      if (state.gridBlockFilter === 'all') return true;
      return v.block === state.gridBlockFilter;
    });
    // One row for each option is a lot, and a tap on their habit already shows them.
    var hasOptions = chosenItems.some(function (v) { return v.parent_id; });
    var allItems = chosenItems.filter(function (v) { return state.gridShowDetails || !v.parent_id; });

    var headCells = dates.map(function (d) {
      var dowIdx = Analytics.getWeekdayIndexMondayFirst(d);
      var isWeekend = dowIdx >= 5;
      var isTodayCol = d === state.today;
      var dayNum = parseInt(d.slice(8, 10), 10);
      var cls = 'grid-day-head' + (isWeekend ? ' weekend' : '') + (isTodayCol ? ' today-col' : '');
      return (
        '<th class="' + cls + '">' +
        '<div class="grid-weekday">' + tr(Analytics.WEEKDAY_SHORT[dowIdx]).charAt(0).toUpperCase() + '</div>' +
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
      return tr('Average') + '<br/><strong>' + (suffix === 'h' ? formatDuration(mean) : num(mean, 1) + suffix) + '</strong>';
    }

    function buildRowsForBlock(items, sectionTitle) {
      if (items.length === 0) return '';
      var rows = isNarrow
        ? '<tr class="grid-section-row"><td colspan="' + dates.length + '"><div class="grid-name"><span>' + esc(sectionTitle) + '</span><span>' + tr('Total of the month') + '</span></div></td></tr>'
        : '<tr class="grid-section-row"><td class="grid-sticky-col">' + esc(sectionTitle) + '</td><td colspan="' + (dates.length + 1) + '"></td></tr>';
      items.forEach(function (item) {
        var activeDaysCount = 0;
        var total = 0;
        var isChildHabit = item.block === 'habits' && Boolean(item.parent_id);
        var parent = item.parent_id ? getItemById(item.parent_id) : null;
        var isAvoid = !isChildHabit && Analytics.isAvoid(item); // its good days are those without it
        var answered = 0;
        var cells = dates.map(function (d) {
          var dowIdx = Analytics.getWeekdayIndexMondayFirst(d);
          var isWeekend = dowIdx >= 5;
          var isTodayCol = d === state.today;
          var isScreen = item.item_id === 'met_screen';
          var val = isScreen
            ? Number((state.coreMap[d] && state.coreMap[d].screen_hours) || 0)
            : Number((state.logMap[d] && state.logMap[d][item.item_id]) || 0);
          var isZero = item.input_type === 'number' && (isScreen
            ? val === 0 && Boolean(state.coreMap[d]) && Analytics.hasValue(state.coreMap[d].screen_hours)
            : Analytics.loggedNumber(val) === 0);
          if (isZero) val = 0;
          if (isAvoid) {
            if (val !== 0) answered++;
            if (val < 0) activeDaysCount++;
          } else if (val > 0 || isZero) {
            activeDaysCount++;
            total += val;
          }
          var compiled = Analytics.isCheckinDay(d, state.coreMap, state.logMap) && wasTracked(item.item_id, d) &&
            (!parent || Number((state.logMap[d] || {})[parent.item_id]) > 0); // an option is asked only with its habit
          var isFuture = d > state.today;
          var isOff = val === 0 && item.block === 'habits' && !isChildHabit && !isFuture && Analytics.isPaused(item, d);
          var detText = val > 0 && state.detailMap[d] && state.detailMap[d][item.item_id] ? String(state.detailMap[d][item.item_id]) : '';

          var mark = '';
          var btnCls = 'grid-cell-btn';
          if (val > 0 || isZero) {
            if (item.block === 'metrics') {
              var met = Analytics.meetsGoal(item, val);
              mark = item.input_type === 'number' ? formatNumber(val) : '✓';
              btnCls += ' grid-mark-num' + (met === true ? ' met' : met === false ? ' missed' : '');
            } else if (isChildHabit) {
              mark = ICON_YES;
              btnCls += HABIT_MARKS[habitClass(parent || item, val, d)]; // one of something to avoid is no good news
            } else if (item.block === 'habits') {
              mark = habitMark(item, val);
              btnCls += HABIT_MARKS[habitClass(item, val, d)];
            } else {
              mark = isScale(item) ? String(val) : '✓';
              btnCls += ' grid-sym-' + Analytics.scaleLevel(item, val);
            }
          } else if (val < 0 && !isChildHabit) {
            mark = ICON_NO;
            btnCls += HABIT_MARKS[habitClass(item, val, d)];
          } else if (isOff) {
            mark = '–';
            btnCls += ' grid-mark-dot';
          } else if (compiled && !isFuture) {
            mark = '·';
            btnCls += ' grid-mark-dot';
          }
          if (detText) btnCls += ' has-detail';
          if (state.restoredFlash && state.restoredFlash.date === d && state.restoredFlash.itemId === item.item_id) btnCls += ' just-restored';

          var tdCls = 'grid-cell' + (isWeekend ? ' weekend' : '') + (isTodayCol ? ' today-col' : '');
          var hasCellDetails = !item.parent_id && (
            Boolean(item.detail_mode) ||
            Boolean(detText) ||
            childItemsOf(item.item_id, false).length > 0
          );
          var cellAction = item.block === 'metrics' && item.input_type === 'number'
            ? 'edit-grid-number'
            : hasCellDetails ? 'edit-grid-cell' : 'grid-toggle';
          var cellTitle = formatDisplayDate(d) + ' — ' + item.name + (detText ? ': ' + detText : '');
          return (
            '<td class="' + tdCls + '">' +
            '<button type="button" class="' + btnCls + '" data-action="' + cellAction + '" data-date="' + d + '" data-id="' + esc(item.item_id) + '"' +
            (isFuture ? ' disabled' : '') + ' title="' + esc(cellTitle) + '" aria-label="' +
            esc(item.name + ', ' + formatDisplayDate(d) + ': ' + (isOff ? tr('on pause') : item.block === 'habits' && !isChildHabit ? habitAnswerText(item, val) : val > 0 || isZero ? (item.input_type === 'boolean' ? tr('yes') : formatHoursValue(val)) : tr('no'))) + '">' +
            mark +
            '</button>' +
            '</td>'
          );
        }).join('');

        var trackedDays = isAvoid ? answered : compiledDays.filter(function (d) { return wasTracked(item.item_id, d); }).length;
        var pct = Analytics.reachedPct(item, activeDaysCount, trackedDays);
        var sum = item.input_type === 'number'
          ? (activeDaysCount > 0 ? '<small>' + tr('avg') + '</small> ' + formatNumber(total / activeDaysCount) : '—')
          : item.parent_id
          ? activeDaysCount + '×'
          : activeDaysCount + ' <span style="color:var(--text-muted);font-weight:500;">(' + pct + '%)</span>';
        var labelPrefix = item.parent_id ? '↳ ' : '';
        var hiddenTag = item.active ? '' : ' (' + tr('hidden') + ')';
        rows += isNarrow
          ? '<tr class="grid-name-row"><th scope="rowgroup" colspan="' + dates.length + '"><div class="grid-name"><span>' + esc(labelPrefix + item.name + hiddenTag) + '</span><span class="grid-name-sum">' + sum + '</span></div></th></tr>' +
            '<tr>' + cells + '</tr>'
          : '<tr>' +
          '<td class="grid-sticky-col" title="' + esc(item.name) + '">' + esc(labelPrefix + item.name + hiddenTag) + '</td>' +
          cells +
          '<td class="grid-sum-col">' + sum + '</td>' +
          '</tr>';
      });
      return rows;
    }

    var habitRows = buildRowsForBlock(
      allItems.filter(function (v) { return v.block === 'habits'; }),
      tr('Habits')
    );
    var metricRows = buildRowsForBlock(
      allItems.filter(function (v) { return v.block === 'metrics'; }),
      tr('Numbers')
    );
    var symRows = buildRowsForBlock(
      allItems.filter(function (v) { return v.block === 'symptoms'; }),
      tr('Symptoms')
    );

    var allSymptoms = Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeChildren: false });
    var sleepSvg = Charts.renderGridSleepChartSvg(dates, dayW, state.coreMap);
    var moodSvg = Charts.renderGridMoodChartSvg(dates, dayW, state.coreMap, function (d) {
      return allSymptoms.some(function (s) {
        return Analytics.scaleLevel(s, (state.logMap[d] || {})[s.item_id]) >= 2;
      });
    });

    function chartBand(title, notes, scale, average, svg) {
      return (
        '<div class="grid-chart-band">' +
        '<div class="grid-chart-label">' +
        '<div><strong>' + title + '</strong><div style="font-size:11px;color:var(--text-muted);">' + notes + '</div></div>' +
        '<div style="font-size:11px;color:var(--text-muted);">' + (isNarrow ? average : scale) + '</div>' +
        '</div>' +
        svg +
        (isNarrow ? '' : '<div class="grid-chart-tail"><div>' + average + '</div></div>') +
        '</div>'
      );
    }

    return (
      '<section class="card grid-head">' +
      '<div class="toolbar-row">' +
      '<div class="toolbar-group grid-month">' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="grid-shift-month" data-delta="-1" aria-label="' + tr('Previous month') + '">‹</button>' +
      '<strong style="font-size:16px;min-width:140px;text-align:center;">' + esc(capitalize(monthYear(bounds.ym))) + '</strong>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="grid-shift-month" data-delta="1" aria-label="' + tr('Next month') + '"' + (bounds.ym >= state.today.slice(0, 7) ? ' disabled' : '') + '>›</button>' +
      '<button type="button" class="btn btn-sm' + (isCurrentMonth ? ' is-current' : '') + '" data-action="grid-current-month">' + tr('This month') + '</button>' +
      '</div>' +
      '<div class="toolbar-group">' +
      '<select class="select-input select-sm" id="grid-block-filter" aria-label="' + tr('Which items to show') + '">' +
      '<option value="all"' + (state.gridBlockFilter === 'all' ? ' selected' : '') + '>' + tr('All items') + '</option>' +
      '<option value="habits"' + (state.gridBlockFilter === 'habits' ? ' selected' : '') + '>' + tr('Habits only') + '</option>' +
      '<option value="symptoms"' + (state.gridBlockFilter === 'symptoms' ? ' selected' : '') + '>' + tr('Symptoms only') + '</option>' +
      '</select>' +
      (hasOptions
        ? '<label class="toggle-label"><input type="checkbox" id="grid-show-details"' + (state.gridShowDetails ? ' checked' : '') + '/> ' + tr('Show details') + '</label>'
        : '') +
      (state.configItems.some(function (v) { return !v.active; })
        ? '<label class="toggle-label"><input type="checkbox" id="grid-show-hidden"' + (state.gridShowHidden ? ' checked' : '') + '/> ' + tr('Show hidden items') + '</label>'
        : '') +
      '</div>' +
      '</div>' +
      (isNarrow ? '<div class="grid-swipe">' + tr('Swipe the table for the other days') + '</div>' : '') +
      '<div class="card-subtitle" style="margin-top:8px;">' + tr('Tap a cell: ✓ done, ✗ not done, empty. A dot is a logged day with no answer') +
      (allItems.some(Analytics.isAvoid) ? '. ' + tr('For the things to avoid ✗ is green, and the total is the days without') : '') +
      (allItems.some(Analytics.hasRestDays) ? '. ' + tr('With a goal for the week, ✗ is grey and the percentage is how much of the goal you reached') : '') + '</div>' +
      '</section>' +

      '<div class="grid-scroll-shell' + (isNarrow ? ' narrow' : '') + '" data-month="' + esc(bounds.ym) + '" style="--grid-day-w:' + dayW + 'px">' +
      '<table class="grid-table">' +
      '<thead><tr>' +
      (isNarrow ? headCells
        : '<th class="grid-sticky-col" style="background:var(--surface-2);">' + tr('Item / Day') + '</th>' +
          headCells +
          '<th class="grid-sum-col">' + tr('Total') + '</th>') +
      '</tr></thead>' +
      '<tbody>' + habitRows + symRows + metricRows + '</tbody>' +
      '</table>' +

      chartBand(tr('Sleep (hours)'), tr('Dashed = 7.5h') + '<br/>' + tr('Red: under 6h. Yellow: under 7h'), '0h – 10h', meanLabel('sleep_hours', 'h'), sleepSvg) +
      chartBand(tr('Mood (1–5)'), '<span style="color:var(--danger);">▲</span> ' + tr('strong symptoms'), tr('Awful → Great'), meanLabel('mood', ''), moodSvg) +
      '</div>'
    );
  }
