  function handleAction(action, el) {
    var ymd = state.selectedDate;
    // Looking into a menu changes nothing: “Undo” is still on the screen, and still works.
    if (['undo-fill', 'undo-change', 'redo-change', 'dismiss-undo', 'item-menu', 'open-add-item', 'open-edit-item', 'pause-item', 'close-modal'].indexOf(action) === -1) state.undo = null;
    var core = state.coreMap[ymd] || {};
    var dayLog = state.logMap[ymd] || {};

    if (action === 'undo-change') {
      undoLast();
      return;
    }
    if (action === 'redo-change') {
      redoLast();
      return;
    }
    if (action === 'dismiss-undo') {
      hideUndoToast();
      return;
    }

    if (action === 'edit-auto') {
      state.autoEdit[ymd + ' ' + el.getAttribute('data-field')] = true;
      render();
    } else if (action === 'select-day') {
      state.selectedDate = el.getAttribute('data-date');
      render();
    } else if (action === 'step-day') {
      var other = Analytics.addDays(ymd, Number(el.getAttribute('data-delta')));
      if (other > state.today) return;
      state.selectedDate = other;
      // The days above follow only when this one is no longer among them.
      if (other > state.weekAnchorDate || other <= Analytics.addDays(state.weekAnchorDate, -homeColumns())) state.weekAnchorDate = other;
      render();
    } else if (action === 'shift-week') {
      var delta = parseInt(el.getAttribute('data-delta'), 10);
      state.weekAnchorDate = Analytics.addDays(state.weekAnchorDate || ymd, delta);
      if (state.weekAnchorDate > state.today) state.weekAnchorDate = state.today;
      state.selectedDate = state.weekAnchorDate;
      render();
    } else if (action === 'open-day') {
      if (isModalOpen()) closeModal();
      state.selectedDate = el.getAttribute('data-date');
      state.weekAnchorDate = state.selectedDate;
      state.activeTab = 'today';
      render();
      window.scrollTo(0, 0);
    } else if (action === 'step-metric') {
      var metricPatch = {};
      var metricId = el.getAttribute('data-id');
      var metricNow = Analytics.loggedNumber(dayLog[metricId]);
      // 2.2 - 1 is 1.2000000000000002 for a computer, which would be over a limit of 1.2.
      var metricNext = Math.round(((metricNow || 0) + Number(el.getAttribute('data-delta'))) * 1000) / 1000;
      // Below zero there is only "no answer", unless there was none: then the first tap on − is the quick way to say zero.
      metricPatch[metricId] = Analytics.numberToLog(metricNext >= 0 ? metricNext : metricNow === 0 ? '' : 0);
      withUndo(ymd, { kind: 'item', itemId: metricId }, function () {
        setLogValues(ymd, metricPatch, null);
      });
    } else if (action === 'reload-data') {
      state.loading = true;
      state.loadError = '';
      render();
      sync();
    } else if (action === 'go-today') {
      state.selectedDate = state.today;
      state.weekAnchorDate = state.today;
      render();
    } else if (action === 'open-yesterday') {
      var yest = Analytics.addDays(state.today, -1);
      state.selectedDate = yest;
      if (yest > state.weekAnchorDate || yest <= Analytics.addDays(state.weekAnchorDate, -homeColumns())) {
        state.weekAnchorDate = state.today;
      }
      render();
    } else if (action === 'dismiss-yesterday') {
      prefs.yesterdayDismissed = Analytics.addDays(state.today, -1);
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'pause-away') {
      var gap = awayGap();
      var firstHabit = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false, includeChildren: false })[0];
      if (gap && firstHabit) {
        state.pausing = firstHabit.item_id;
        state.pausePreset = { from: gap.from, to: gap.to, all: true };
        renderModal();
      }
    } else if (action === 'set-mood') {
      var mv = Number(el.getAttribute('data-mood'));
      var nextMood = Number(core.mood) === mv ? '' : mv;
      withUndo(ymd, { kind: 'mood' }, function () {
        setCoreFields(ymd, { mood: nextMood });
      });
    } else if (action === 'set-sleep') {
      var sleepChip = Number(el.getAttribute('data-val'));
      withUndo(ymd, { kind: 'sleep' }, function () {
        setSleep(ymd, Analytics.hasValue(core.sleep_hours) && Number(core.sleep_hours) === sleepChip ? '' : sleepChip);
      });
    } else if (action === 'step-sleep') {
      var curS = Analytics.hasValue(core.sleep_hours) ? Number(core.sleep_hours) : 7;
      var nextS = Math.max(0, Math.min(24, Math.round((curS + Number(el.getAttribute('data-delta'))) * 4) / 4));
      withUndo(ymd, { kind: 'sleep' }, function () {
        setSleep(ymd, nextS);
      });
    } else if (action === 'set-screen') {
      var screenChip = Number(el.getAttribute('data-val'));
      withUndo(ymd, { kind: 'screen', itemId: 'met_screen' }, function () {
        setCoreFields(ymd, { screen_hours: Analytics.hasValue(core.screen_hours) && Number(core.screen_hours) === screenChip ? '' : screenChip });
      });
    } else if (action === 'step-screen') {
      var curY = Analytics.hasValue(core.screen_hours) ? Number(core.screen_hours) : 0;
      var nextY = Math.max(0, Math.min(24, Math.round((curY + Number(el.getAttribute('data-delta'))) * 4) / 4));
      withUndo(ymd, { kind: 'screen', itemId: 'met_screen' }, function () {
        setCoreFields(ymd, { screen_hours: nextY });
      });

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
      if (nextVal <= 0 && cfg && !cfg.parent_id) {
        Object.assign(patch, clearChildrenPatch(ymd, itemId));
      }
      var extraCore = cfg && cfg.block === 'symptoms' && nextVal > 0 ? { no_symptoms_confirmed: false } : null;
      if (extraCore) state.symptomsExpandedOverride[ymd] = true;
      withUndo(ymd, { kind: 'item', itemId: itemId }, function () {
        setLogValues(ymd, patch, extraCore);
      });
    } else if (action === 'cycle-habit') {
      var cycleDate = el.getAttribute('data-date');
      var cycleItem = getItemById(el.getAttribute('data-id'));
      if (usesPad(cycleItem)) {
        openScalePad(cycleItem.item_id, cycleDate);
        return;
      }
      var cyclePatch = {};
      var cycleNext = nextHabitValue(cycleItem, habitValue(cycleItem.item_id, cycleDate));
      cyclePatch[cycleItem.item_id] = cycleNext;
      if (cycleNext <= 0) {
        Object.assign(cyclePatch, clearChildrenPatch(cycleDate, cycleItem.item_id));
        if (cycleDate === ymd && state.quickDetailFor === cycleItem.item_id) state.quickDetailFor = '';
      }
      // The day shown below stays the same: fixing yesterday's tick must not move the mood of today to yesterday.
      if (!prefs.tipDone && !state.demo && cyclePatch[cycleItem.item_id] === 0) { // seen them all, back to empty
        prefs.tipDone = true;
        share('tipDone', true);
        adapter.savePrefs(prefs);
      }
      withUndo(cycleDate, { kind: 'item', itemId: cycleItem.item_id }, function () {
        setLogValues(cycleDate, cyclePatch, null);
      });
    } else if (action === 'fill-no' || action === 'fill-yes') {
      var fill = {};
      Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false, includeChildren: false }).forEach(function (h) {
        if (habitValue(h.item_id, ymd) === 0 && !Analytics.isPaused(h, ymd) && (action === 'fill-no' || canFill(h))) fill[h.item_id] = action === 'fill-no' || Analytics.isAvoid(h) ? -1 : 1;
      });
      var fillIds = Object.keys(fill);
      if (fillIds.length > 0) {
        state.undo = { date: ymd, ids: fillIds };
        if (!prefs.tipDone && !state.demo) { // whoever logs this way may never tap a box
          prefs.tipDone = true;
          share('tipDone', true);
          adapter.savePrefs(prefs);
        }
        withUndo(ymd, { kind: 'fill', isFill: true, suppressToast: true }, function () {
          setLogValues(ymd, fill, null);
        });
      }
    } else if (action === 'undo-fill') {
      undoFill();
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
      if (sVal <= 0 && sCfg && !sCfg.parent_id) {
        Object.assign(sPatch, clearChildrenPatch(ymd, sId));
      }
      withUndo(ymd, { kind: 'item', itemId: sId }, function () {
        setLogValues(ymd, sPatch, sCfg && sCfg.block === 'symptoms' && sVal > 0 ? { no_symptoms_confirmed: false } : null);
      });
    } else if (action === 'toggle-subtheme') {
      var kId = el.getAttribute('data-id');
      var pId = el.getAttribute('data-parent');
      var subDate = el.getAttribute('data-date') || ymd;
      var subLog = state.logMap[subDate] || {};
      var pCfg = getItemById(pId);
      if (usesPad(getItemById(kId))) {
        openScalePad(kId, subDate);
        return;
      }
      var kCur = Number(subLog[kId] || 0);
      var subPatch = {};
      subPatch[kId] = kCur > 0 ? 0 : 1;
      if (kCur === 0 && Number(subLog[pId] || 0) <= 0) {
        subPatch[pId] = 1;
      }
      withUndo(subDate, { kind: 'item', itemId: kId }, function () {
        setLogValues(subDate, subPatch, kCur === 0 && pCfg && pCfg.block === 'symptoms' ? { no_symptoms_confirmed: false } : null);
      });
      if (state.cellEdit) renderModal();
    } else if (action === 'quick-detail-open') {
      var qId = el.getAttribute('data-id');
      state.quickDetailFor = state.quickDetailFor === qId ? '' : qId;
      if (state.cellEdit) renderModal();
      else render();
      if (state.quickDetailFor) {
        var qInput = document.getElementById('quick-detail-input-' + state.quickDetailFor);
        if (qInput) qInput.focus();
      }
    } else if (action === 'all-calm-today' && core.no_symptoms_confirmed && symptomsOf(ymd).length === 0) {
      withUndo(ymd, { kind: 'calm' }, function () {
        setCoreFields(ymd, { no_symptoms_confirmed: false }); // tapped by mistake: tapped again it is taken back
      });
    } else if (action === 'all-calm-today') {
      var calmPatch = {};
      state.configItems.forEach(function (v) {
        if (v.block === 'symptoms' && Number(dayLog[v.item_id] || 0) > 0) {
          calmPatch[v.item_id] = 0;
        }
      });
      var clearedSyms = Object.keys(calmPatch).length > 0 || Boolean(core.symptom_time || core.symptom_context);
      delete state.symptomsExpandedOverride[ymd];
      withUndo(ymd, { kind: 'calm', forceToast: clearedSyms }, function () {
        setLogValues(ymd, calmPatch, {
          no_symptoms_confirmed: true,
          symptom_time: '',
          symptom_context: ''
        });
      });
    } else if (action === 'expand-symptoms') {
      state.symptomsExpandedOverride[ymd] = true;
      render();
    } else if (action === 'set-symptom-time') {
      var mom = el.getAttribute('data-moment');
      var timedId = el.getAttribute('data-id');
      var beforeMom = Analytics.symptomTime(core, timedId);
      var afterMom = beforeMom === mom ? '' : mom;
      withUndo(ymd, { kind: 'symptom-time', itemId: timedId, beforeTime: beforeMom, afterTime: afterMom }, function () {
        setCoreFields(ymd, {
          symptom_time: Analytics.withSymptomTime(core, timedId, afterMom, symptomsOf(ymd))
        });
      });

    } else if (action === 'grid-shift-month') {
      state.gridMonthYM = Analytics.shiftMonthYM(state.gridMonthYM, parseInt(el.getAttribute('data-delta'), 10));
      render();
    } else if (action === 'grid-current-month') {
      state.gridMonthYM = state.today.slice(0, 7);
      render();
    } else if (action === 'edit-grid-number') {
      openNumberPick(el.getAttribute('data-id'), el.getAttribute('data-date'));
    } else if (action === 'edit-grid-cell') {
      openCellEdit(el.getAttribute('data-id'), el.getAttribute('data-date'));
    } else if (action === 'cell-set-val') {
      var cEdit = state.cellEdit;
      if (!cEdit) return;
      var cItem = getItemById(cEdit.id);
      if (!cItem) return;
      var cNext = Number(el.getAttribute('data-val'));
      var cPatch = {};
      cPatch[cEdit.id] = cNext;
      if (cNext <= 0) {
        Object.assign(cPatch, clearChildrenPatch(cEdit.date, cEdit.id));
        if (state.quickDetailFor === cEdit.id) state.quickDetailFor = '';
      }
      if (cNext > 0 && cItem.block === 'symptoms') state.symptomsExpandedOverride[cEdit.date] = true;
      withUndo(cEdit.date, { kind: 'item', itemId: cEdit.id }, function () {
        setLogValues(cEdit.date, cPatch, cItem.block === 'symptoms' && cNext > 0 ? { no_symptoms_confirmed: false } : null);
      });
      renderModal();
    } else if (action === 'step-grid-number') {
      var numPick = state.numberPick;
      if (!numPick) return;
      var numInput = document.getElementById('grid-number-input');
      var numErr = document.getElementById('grid-number-error');
      if (numErr) numErr.textContent = '';
      numInput.removeAttribute('aria-invalid');
      var isScreenPick = numPick.id === 'met_screen';
      var parsedNum = Analytics.parseHours(numInput.value);
      var numDelta = Number(el.getAttribute('data-delta'));
      var stepped;
      if (isScreenPick) {
        var curScr = parsedNum === '' || Number.isNaN(parsedNum) ? 0 : Number(parsedNum);
        stepped = Math.max(0, Math.min(24, Math.round((curScr + numDelta) * 4) / 4));
        numInput.value = formatClock(stepped);
      } else {
        var curNum = parsedNum === '' || Number.isNaN(parsedNum) ? null : Number(parsedNum);
        var rawNext = Math.round(((curNum || 0) + numDelta) * 1000) / 1000;
        stepped = rawNext >= 0 ? Math.min(100000, rawNext) : curNum === 0 ? '' : 0;
        numInput.value = formatHoursValue(stepped);
      }
      updateNumberPickChips(stepped);
    } else if (action === 'chip-grid-number') {
      var chipInput = document.getElementById('grid-number-input');
      var chipErr = document.getElementById('grid-number-error');
      if (chipErr) chipErr.textContent = '';
      chipInput.removeAttribute('aria-invalid');
      var chipVal = Number(el.getAttribute('data-val'));
      var curChip = Analytics.parseHours(chipInput.value);
      var nextChip = curChip !== '' && !Number.isNaN(curChip) && Math.abs(Number(curChip) - chipVal) < 0.01 ? '' : chipVal;
      chipInput.value = formatClock(nextChip);
      updateNumberPickChips(nextChip);
    } else if (action === 'clear-grid-number') {
      var clrPick = state.numberPick;
      if (!clrPick) return;
      closeModal();
      if (clrPick.id === 'met_screen') {
        withUndo(clrPick.date, { kind: 'screen', itemId: 'met_screen' }, function () {
          setCoreFields(clrPick.date, { screen_hours: '' });
        });
      } else {
        var clrPatch = {};
        clrPatch[clrPick.id] = 0;
        withUndo(clrPick.date, { kind: 'item', itemId: clrPick.id }, function () {
          setLogValues(clrPick.date, clrPatch, null);
        });
      }
    } else if (action === 'grid-toggle' && usesPad(getItemById(el.getAttribute('data-id')))) {
      openScalePad(el.getAttribute('data-id'), el.getAttribute('data-date'));
    } else if (action === 'grid-toggle' || action === 'pick-scale') {
      var pad = action === 'pick-scale' ? state.scalePick : null;
      var gd = pad ? pad.date : el.getAttribute('data-date');
      var gid = pad ? pad.id : el.getAttribute('data-id');
      var gCfg = getItemById(gid);
      if (!pad && gid === 'met_screen') {
        var curScreen = Number((state.coreMap[gd] && state.coreMap[gd].screen_hours) || 0);
        withUndo(gd, { kind: 'screen', itemId: 'met_screen' }, function () {
          setCoreFields(gd, { screen_hours: curScreen > 0 ? '' : 1 });
        });
        return;
      }
      var gCur = Number((state.logMap[gd] && state.logMap[gd][gid]) || 0);
      var gIsChildHabit = Boolean(gCfg && gCfg.block === 'habits' && gCfg.parent_id);
      var gNext = gIsChildHabit ? (gCur > 0 ? 0 : 1)
        : gCfg && gCfg.block === 'habits' ? nextHabitValue(gCfg, gCur)
        : gCfg && gCfg.input_type === 'scale_0_3' ? (gCur + 1) % 4
        : (gCur > 0 ? 0 : 1);
      if (pad) {
        // For a habit 0 means "not done"; an empty value clears the answer.
        var picked = el.getAttribute('data-val');
        gNext = picked === '0' && gCfg.block === 'habits' ? -1 : Number(picked);
        closeModal();
        if (gNext > 0 && gCfg.block === 'symptoms') state.symptomsExpandedOverride[gd] = true;
      }
      var gPatch = {};
      gPatch[gid] = gNext;
      if (gNext > 0 && gCfg && gCfg.parent_id && Number((state.logMap[gd] && state.logMap[gd][gCfg.parent_id]) || 0) <= 0) {
        gPatch[gCfg.parent_id] = 1;
      }
      if (gNext <= 0 && gCfg && !gCfg.parent_id) {
        Object.assign(gPatch, clearChildrenPatch(gd, gid));
      }
      withUndo(gd, { kind: 'item', itemId: gid }, function () {
        setLogValues(gd, gPatch, gCfg && gCfg.block === 'symptoms' && gNext > 0 ? { no_symptoms_confirmed: false } : null);
      });
    } else if (action === 'stats-subtab') {
      state.statsSubtab = el.getAttribute('data-subtab');
      render();
    } else if (action === 'toggle-more') {
      var moreKey = el.getAttribute('data-key');
      if (moreKey === 'moodCharts') { // like the optional part of Today, it stays as it was left
        prefs.moodMore = !prefs.moodMore;
        adapter.savePrefs(prefs);
      } else {
        state.expanded[moreKey] = !state.expanded[moreKey];
      }
      render();
    } else if (action === 'stats-more') {
      state.statsMoreOpen = !state.statsMoreOpen;
      render();
    } else if (action === 'list-open') {
      var openId = el.getAttribute('data-id');
      state.listOpenId = state.listOpenId === openId ? '' : openId;
      state.detailFor = '';
      render();
    } else if (action === 'add-detail') {
      state.detailFor = state.detailFor === el.getAttribute('data-id') ? '' : el.getAttribute('data-id');
      render();
      if (state.detailFor) document.getElementById('detail-name').focus();
    } else if (action === 'remove-detail') {
      removeDetail(getItemById(el.getAttribute('data-id')));
    } else if (action === 'close-settings') {
      showTab(state.previousTab);
    } else if (action === 'see-sources') {
      showTab('settings');
      document.getElementById('phone-sources').scrollIntoView();
    } else if (action === 'check-sources') {
      state.checking = true;
      render();
      phone.refresh();
    } else if (action === 'phone-settings') {
      phone.openSettings();
    } else if (action === 'remind-at') {
      state.remindAt = el.getAttribute('data-time');
      render();
    } else if (action === 'add-widget') {
      phone.addWidget();
    } else if (action === 'finish-setup') {
      if (state.remindAt && !(phoneInfo().reminder || {}).on) setReminder(true, state.remindAt);
      state.phoneStep = false;
      render();
      window.scrollTo(0, 0);
    } else if (action === 'pick-set') {
      toggleSet(el.getAttribute('data-key'));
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
      state.reportWeekMonday = el.getAttribute('data-monday');
      state.weekPicked = true;
      render();
    } else if (action === 'open-item-details') {
      var detId = el.getAttribute('data-id');
      closeModal();
      state.detailsItemId = detId;
      state.detailsQuery = '';
      state.activeTab = 'stats';
      state.statsSubtab = 'overview';
      render();
      var detCard = document.getElementById('item-details-card');
      if (detCard) detCard.scrollIntoView({ block: 'start' });
    } else if (action === 'details-sort') {
      state.detailsSort = el.getAttribute('data-sort') === 'frequency' ? 'frequency' : 'recency';
      render();
    } else if (action === 'details-scope') {
      state.detailsScope = el.getAttribute('data-scope') === 'period' ? 'period' : 'all';
      render();
    } else if (action === 'open-add-item') {
      var newSymptom = el.getAttribute('data-block') === 'symptoms';
      state.modalItem = {
        isNew: true,
        item_id: '',
        name: '',
        block: newSymptom ? 'symptoms' : 'habits',
        group: '',
        input_type: newSymptom ? 'scale_0_3' : 'boolean',
        polarity: newSymptom ? 'negative' : 'positive',
        weekly_goal: '',
        parent_id: '',
        detail_mode: '',
        detail_prompt: ''
      };
      renderModal();
    } else if (action === 'open-edit-item') {
      var target = getItemById(el.getAttribute('data-id'));
      if (target) {
        state.itemMenu = '';
        state.modalItem = Object.assign({ isNew: false }, target);
        renderModal();
      }
    } else if (action === 'close-modal') {
      closeModal();
    } else if (action === 'edit-list') {
      showTab('list');
      var listCard = document.getElementById('list-' + el.getAttribute('data-block'));
      if (listCard) listCard.scrollIntoView();
    } else if (action === 'answer') {
      var ansId = el.getAttribute('data-id');
      var ansVal = Number(el.getAttribute('data-val'));
      var answer = {};
      answer[ansId] = ansVal;
      if (ansVal <= 0) Object.assign(answer, clearChildrenPatch(ymd, ansId));
      closeModal();
      withUndo(ymd, { kind: 'item', itemId: ansId }, function () {
        setLogValues(ymd, answer, null);
      });
    } else if (action === 'item-menu') {
      state.itemMenu = el.getAttribute('data-id');
      renderModal();
    } else if (action === 'pause-item') {
      state.pausing = el.getAttribute('data-id');
      state.pausePreset = null;
      state.itemMenu = '';
      renderModal();
    } else if (action === 'remove-pause') {
      removePause(getItemById(state.pausing), Number(el.getAttribute('data-index')));
    } else if (action === 'resume-item') {
      closeModal();
      resumeItems([getItemById(el.getAttribute('data-id'))]);
    } else if (action === 'resume-all') {
      resumeItems(state.configItems.filter(function (v) { return v.block === 'habits' && !v.parent_id && v.active; }));
    } else if (action === 'calendar-file' || action === 'calendar-google') {
      addToCalendar(action === 'calendar-google');
    } else if (action === 'delete-item') {
      deleteItem(getItemById(el.getAttribute('data-id')));
    } else if (action === 'toggle-archive') {
      if (state.itemMenu) closeModal();
      var tItem = getItemById(el.getAttribute('data-id'));
      if (tItem) {
        var hiddenAt = tItem.archived_at;
        setItemActive(tItem, !tItem.active);
        // Details follow their symptom: alone they would not show up in Today.
        state.configItems.forEach(function (kid) {
          // Those removed before their symptom was hidden stay removed.
          if (kid.parent_id === tItem.item_id && !(tItem.active && kid.archived_at < hiddenAt)) setItemActive(kid, tItem.active);
          if (tItem.active && kid.item_id === tItem.parent_id) setItemActive(kid, true);
        });
        adapter.saveConfigItems(state.configItems);
        render();
      }
    } else if (action === 'move-item') {
      moveItem(getItemById(el.getAttribute('data-id')), parseInt(el.getAttribute('data-dir'), 10));
    } else if (action === 'show-in-list') {
      closeModal();
      showInList(el.getAttribute('data-id'));
    } else if (action === 'dialog-ok') {
      resolveDialog(true);
    } else if (action === 'dialog-cancel') {
      resolveDialog(false);
    } else if (action === 'feedback-open') {
      openFeedbackModal('idea');
    } else if (action === 'pulse-rate') {
      var rating = Number(el.getAttribute('data-rating'));
      state.pulseRating = state.pulseRating === rating ? 0 : rating;
      state.pulseError = '';
      render();
    } else if (action === 'pulse-send') {
      submitPulse();
    } else if (action === 'pulse-later') {
      prefs.pulse = Analytics.mergePulseState(prefs.pulse, { snoozedUntil: Analytics.addDays(state.today, Analytics.PULSE_SNOOZE_DAYS) });
      state.pulseRating = 0;
      state.pulseMessage = '';
      state.pulseError = '';
      share('pulse', prefs.pulse);
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'pulse-disable') {
      prefs.feedbackPrompts = false;
      state.pulseRating = 0;
      state.pulseMessage = '';
      state.pulseError = '';
      share('feedbackPrompts', false);
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'pulse-close') {
      state.pulseSent = false;
      render();
    } else if (action === 'open-stats') {
      showTab('stats');
    } else if (action === 'hide-journey') {
      prefs.hideJourney = true;
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'bulk-symptoms-mode') {
      var newMode = el.getAttribute('data-mode');
      var bulkItems = state.configItems.filter(function (v) { return v.block === 'symptoms' && !v.parent_id; });
      changeInputType(bulkItems, newMode).then(function (ok) {
        if (!ok) return;
        adapter.saveConfigItems(state.configItems);
        render();
      });
    } else if (action === 'toggle-hidden-section') {
      state.hiddenSectionOpen = !state.hiddenSectionOpen;
      render();
    } else if (action === 'export-json') {
      if (!phone) markBackup();
      downloadFile((state.demo ? 'tracker_demo_' : 'tracker_backup_') + state.today + '.json', backupText(), 'application/json');
      render();
    } else if (action === 'lock-open') {
      state.locking = {};
      renderModal();
    } else if (action === 'update-look') {
      lookForUpdate(true);
      render();
    } else if (action === 'update-install') {
      commitTyping();
      if (phone) phone.update(true);
      else {
        adapter.flush();
        location.reload();
      }
    } else if (action === 'update-later') {
      prefs.updateLater = state.update.version;
      adapter.savePrefs(prefs);
      state.update = null;
      render();
    } else if (action === 'damaged-save') {
      downloadFile('tracker_unreadable_' + state.today + '.txt', adapter.damagedText(), 'text/plain');
    } else if (action === 'damaged-hide') {
      adapter.hideDamaged();
      render();
    } else if (action === 'damaged-delete') {
      showConfirm(tr('Delete the unreadable file? It cannot be undone.'), { danger: true, okLabel: tr('Delete') }).then(function (yes) {
        if (!yes) return;
        adapter.forgetDamaged();
        render();
      });
    } else if (action === 'backup-later') {
      prefs.backupLater = state.today;
      adapter.savePrefs(prefs);
      render();
    } else if (action === 'export-open') {
      openExport('report', state.statsPeriod);
    } else if (action === 'export-all') {
      openExport('sheet', 'all');
    } else if (action === 'export-chart') {
      openExport('picture', state.statsPeriod, el.getAttribute('data-chart'));
    } else if (action === 'export-format') {
      setExport('format', el.getAttribute('data-format'));
    } else if (action === 'export-save' || action === 'export-share') {
      saveExport(action === 'export-share');
    } else if (action === 'set-language') {
      chooseLanguage(el.getAttribute('data-key'));
    } else if (action === 'skip-welcome') {
      leaveWelcome();
    } else if (action === 'tour-start') {
      startTour();
    } else if (action === 'tour-step') {
      showTourStep(state.tour.step + Number(el.getAttribute('data-delta')));
    } else if (action === 'tour-end') {
      endTour();
    } else if (action === 'load-demo') {
      clearUndoHistory();
      state.picker = null;
      state.tour = null;
      delete prefs.tourStep;
      adapter.savePrefs(prefs);
      state.activeTab = 'today';
      reloadFrom(adapter.startDemo(state.today));
      window.scrollTo(0, 0);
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
    } else if (action === 'restore-merge' || action === 'restore-replace') {
      finishRestore(action === 'restore-merge');
    } else if (action === 'restore-list') {
      showConfirm(tr('Restore the names, order and items of the initial list? Logged days are kept. Items you added are hidden if they have data, deleted if never used.')).then(function (yes) {
        if (yes) {
          clearUndoHistory();
          restoreInitialList();
        }
      });
    } else if (action === 'stop-demo') {
      if (state.tour) endTour();
      else leaveDemo();
    } else if (action === 'cloud-connect') {
      connectCloud();
    } else if (action === 'cloud-sync') {
      // Only a click can open the window of Google.
      if ((cloud.status().problem || {}).code === 'signin') connectCloud();
      else cloud.sync();
    } else if (action === 'cloud-stop') {
      showConfirm(tr('Stop syncing on this device? The days stay here and in Google, but no longer follow each other.')).then(function (yes) {
        if (yes) cloud.disconnect();
      });
    } else if (action === 'reset-all') {
      state.resetting = true;
      renderModal();
    } else if (action === 'reset-here' || action === 'reset-everywhere') {
      resetAll(action === 'reset-everywhere');
    } else if (action === 'reset-local') {
      showConfirm(tr('Delete all logged days? Your item list is kept. This cannot be undone: if in doubt, download a backup first.') +
          (cloudIsOn() ? '\n\n' + tr('They are also deleted in Google and on the other synced devices.') : ''), { danger: true, okLabel: tr('Delete') })
        .then(function (yes) {
          if (!yes) return;
          replaceCloud({ configItems: state.configItems, dailyCore: [], dailyLog: [] }).then(function () {
            clearUndoHistory();
            reloadFrom(adapter.resetLocalData());
            tellLogged();
          }).catch(notDeleted);
        });
    }
  }

  var commitTyping = null; // see setupListeners
  var lastTyped = 0;
