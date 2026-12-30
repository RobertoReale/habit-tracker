  /* ================= HIDE OR DELETE AN ITEM ================= */

  /** The item with its details, which go wherever it goes. */
  function withDetails(item) {
    return [item.item_id].concat(state.configItems.filter(function (v) { return v.parent_id === item.item_id; }).map(function (v) { return v.item_id; }));
  }

  function daysLogged(item) {
    var ids = withDetails(item);
    var days = {};
    state.dailyLog.forEach(function (row) { if (ids.indexOf(row.item_id) !== -1) days[row.date] = true; });
    return Object.keys(days).length;
  }

  /** Why an item can only be hidden, or ''. What the phone fills in would come back at the next value. */
  function whyOnlyHidden(item) {
    var isFilledIn = item.item_id === 'met_screen' ? itemHasData(item.item_id) : state.dailyCore.some(function (c) {
      return c.auto && root.TrackerAuto.parseAuto(c.auto)['item:' + item.item_id] !== undefined;
    });
    return isFilledIn ? tr('It cannot be deleted because the phone or a file fills it in: hide it instead.') : '';
  }

  /** The answers of the chosen day by name, for who does not want to count the taps. The good one comes first. */
  function renderAnswers(item) {
    var ymd = state.selectedDate;
    var value = habitValue(item.item_id, ymd);
    var answers = (Analytics.isAvoid(item) ? [-1, 1, 0] : [1, -1, 0]);
    return (
      '<div class="answers" role="group" aria-label="' + tr('Answer') + '"><small>' + esc(formatDisplayDate(ymd)) + '</small><div>' + answers.map(function (v) {
        return '<button type="button" class="btn' + (v === 0 ? '' : habitClass(item, v, ymd)) + '" data-action="answer" data-id="' + esc(item.item_id) + '" data-val="' + v + '" aria-pressed="' + (v === value) + '">' +
          (v > 0 ? '✓ ' : v < 0 ? '✗ ' : '') + capitalize(habitAnswerText(item, v)) + '</button>';
      }).join('') + '</div></div>'
    );
  }

  /** Compact week, total and recency summary shown in the item menu, even without a goal. */
  function renderQuickStats(item) {
    var summary = Analytics.computeItemSummary(
      item,
      [],
      state.today,
      state.coreMap,
      state.logMap,
      Analytics.buildTrackedTest(state.configItems, state.logMap)
    );
    var isNum = item.block === 'metrics' && item.input_type === 'number';
    var weekVal = summary.isAvoid
      ? (summary.weekSlips + '×')
      : isNum ? trn(summary.weekCount, '{n} day', '{n} days')
      : item.weekly_goal ? summary.weekCount + '/' + item.weekly_goal
      : summary.weekCount + '×';
    var weekSub = summary.isAvoid && summary.weekCount > 0 ? trn(summary.weekCount, '{n} without', '{n} without')
      : isNum && summary.weekAvg !== null ? tr('avg') + ' ' + withUnit(summary.weekAvg, item.item_id === 'met_screen' ? 'h' : '')
      : '';
    var totalVal = summary.isAvoid
      ? (summary.totalSlips + '×')
      : trn(summary.totalCount, '{n} day', '{n} days');
    var totalSub = summary.isAvoid && summary.totalCount > 0 ? trn(summary.totalCount, '{n} without', '{n} without')
      : isNum && summary.totalAvg !== null ? tr('avg') + ' ' + withUnit(summary.totalAvg, item.item_id === 'met_screen' ? 'h' : '')
      : '';
    var lastVal = formatDaysAgo(summary.daysSince);
    var lastSub = summary.lastDate && summary.daysSince >= 2 ? formatShortDate(summary.lastDate) : '';
    return (
      '<div class="item-quick-stats">' +
      '<div><small>' + tr('This week') + '</small><strong>' + esc(weekVal) + '</strong>' + (weekSub ? '<span>' + esc(weekSub) + '</span>' : '') + '</div>' +
      '<div><small>' + tr('Total') + '</small><strong>' + esc(totalVal) + '</strong>' + (totalSub ? '<span>' + esc(totalSub) + '</span>' : '') + '</div>' +
      '<div><small>' + tr('Last time') + '</small><strong>' + esc(lastVal) + '</strong>' + (lastSub ? '<span>' + esc(lastSub) + '</span>' : '') + '</div>' +
      '</div>'
    );
  }

  /** From the name of an item in Today: what can be done with it, and what happens to its days. */
  function renderItemMenu(rootEl) {
    var item = getItemById(state.itemMenu);
    var days = daysLogged(item);
    var onlyHidden = whyOnlyHidden(item);
    var hasDetails = itemHasAnyDetails(item, false);
    var loggedDays = Analytics.datesWithData(state.coreMap, state.logMap).filter(function (d) {
      return Analytics.isCheckinDay(d, state.coreMap, state.logMap);
    }).length;
    function choice(action, cls, label, note) {
      return '<div class="restore-choice"><button type="button" class="btn' + cls + '" data-action="' + action + '" data-id="' + esc(item.item_id) + '">' + label + '</button><small>' + note + '</small></div>';
    }
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + esc(item.name) + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      renderQuickStats(item) +
      (item.block === 'habits' ? (isScale(item) ? '' : renderAnswers(item)) + '<div class="card-subtitle item-taps">' + tapText([item]) + '</div>' : '') +
      choice('open-edit-item', ' btn-primary', tr('Edit'), item.block === 'metrics' ? tr('Name, goal, details, how you log it.') : tr('Name, times a week, details, how you log it.')) +
      (hasDetails && loggedDays >= DAYS_FOR_STATS ? choice('open-item-details', '', tr('Details & history'), tr('Counts, last time and notes for its details.')) : '') +
      (getSiblings(item).length > 1 ? choice('show-in-list', '', tr('Move'), tr('Opens Items, where you can drag it where you like.')) : '') +
      (item.block !== 'habits' ? '' : Analytics.isPaused(item, state.today)
        ? choice('resume-item', '', tr('Resume'), tr('From today it counts again.')) + choice('pause-item', '', tr('Change the pause'), tr('Its days, or those of another one.'))
        : choice('pause-item', '', tr('Pause'), tr('An illness, a holiday: those days do not count, for or against.'))) +
      choice('toggle-archive', '', tr('Hide'), tr('It leaves this list, its days stay in the statistics. You can bring it back from Items.')) +
      (onlyHidden ? '<div class="restore-choice"><small>' + onlyHidden + '</small></div>'
        : choice('delete-item', ' btn-danger', tr('Delete'), days > 0
          ? trn(days, 'Also deletes the day logged on it. It cannot be undone.', 'Also deletes the {n} days logged on it. It cannot be undone.')
          : tr('It has no logged days: nothing is lost.'))) +
      '</div></div>';
    rootEl.querySelector('[data-action="open-edit-item"]').focus();
  }

  /** For good, with its details and everything logged on them. */
  function deleteItem(item) {
    var why = whyOnlyHidden(item);
    if (why) {
      showAlert(why);
      return;
    }
    var days = daysLogged(item);
    function finishDelete() {
      var ids = withDetails(item);
      clearUndoForItems(ids);
      var byDate = {};
      state.dailyLog.forEach(function (row) {
        if (ids.indexOf(row.item_id) !== -1) (byDate[row.date] = byDate[row.date] || {})[row.item_id] = 0;
      });
      state.configItems = state.configItems.filter(function (v) { return ids.indexOf(v.item_id) === -1; });
      if (days > 0) {
        state.dailyLog = adapter.queueLogChanges(byDate).dailyLog;
        rebuildMaps();
      }
      adapter.saveConfigItems(state.configItems);
      closeModal();
      render();
    }
    if (days > 0) {
      showConfirm(tr('Delete “{name}”?', { name: item.name }) + ' ' +
        trn(days, 'Also deletes the day logged on it. It cannot be undone.', 'Also deletes the {n} days logged on it. It cannot be undone.'), { danger: true, okLabel: tr('Delete') })
        .then(function (yes) { if (yes) finishDelete(); });
      return;
    }
    finishDelete();
  }
