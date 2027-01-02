  /** Updates "today": the app can stay open past the end of the day. */
  function refreshToday(isBack) {
    var now = Analytics.todayYMD();
    if (now === state.today) return;
    var typing = document.activeElement;
    if (typing && typing.closest('#app-root') && /^(INPUT|TEXTAREA)$/.test(typing.tagName)) {
      if (!isBack) return; // still writing: the day changes once done
      typing.blur(); // saves it, on the day it was written for
    }
    if (state.selectedDate === state.today) {
      state.selectedDate = now;
      state.weekAnchorDate = now;
    }
    if (state.gridMonthYM === state.today.slice(0, 7)) state.gridMonthYM = now.slice(0, 7);
    if (state.yearView === Number(state.today.slice(0, 4))) state.yearView = Number(now.slice(0, 4));
    if (state.reportWeekMonday === Analytics.getWeekMonday(state.today)) {
      state.reportWeekMonday = Analytics.getWeekMonday(now);
      state.weekPicked = false;
    }
    state.today = now;
    if ((isBack || document.visibilityState === 'hidden') && !state.modalItem) state.activeTab = 'today'; // the next look is for the new day
    if (!state.loading) render();
  }

  var lastSync = 0;
  var synced = false;
  var phoneValues = '';

  /** What the Android app left in the address. It waits for the first good load, so it is never lost. */
  function takePhoneValues() {
    if (!phoneValues || state.demo || state.picker) return;
    var calToday = Analytics.formatYMD(new Date());
    var phoneToday = calToday > state.today ? calToday : state.today;
    var missing = Analytics.phoneItemsToAdd(phoneValues, phoneToday, state.configItems);
    if (missing.length > 0) {
      missing.forEach(function (id) {
        var v = Seed.itemOf(id);
        setItemActive(v, true);
        state.configItems.push(Object.assign(v, { created_at: new Date().toISOString() }));
      });
      localizeItems(state.configItems);
      adapter.saveConfigItems(state.configItems);
      render();
    }
    var byDate = Analytics.parsePhoneValues(phoneValues, phoneToday, state.configItems, state.coreMap);
    phoneValues = '';
    adapter.clearHandoff();
    if (Object.keys(byDate).length > 0) reloadFrom(adapter.queueAutoValues(byDate));
  }

  function fieldOfInput(el) {
    return { 'sleep-input': 'sleep_hours', 'screen-input': 'screen_hours' }[el.id] || el.id.replace('metric-', 'item:');
  }

  function keepDraft(redraw) {
    var typing = document.activeElement;
    var draft = typing && typing.classList.contains('stepper-input') ? { id: typing.id, value: typing.value } : null;
    if (draft && typing.value !== typing.defaultValue) {
      // An automatic value arriving now must not take the field away.
      state.autoEdit[state.selectedDate + ' ' + fieldOfInput(typing)] = true;
      draft.changed = true;
    }
    redraw();
    var input = draft && document.getElementById(draft.id);
    if (!input) return;
    input.value = draft.value;
    // For the browser this text was already there, so it would not report the change when leaving the field.
    if (draft.changed) input.setAttribute('data-draft', '');
    if (document.activeElement !== input) input.focus();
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

  /** The page opens without a network too, see site/sw.js. Only where that file is: at its own address, and in the tests. */
  function keepForOffline() {
    var isThere = location.href.indexOf(root.TRACKER_PAGE) === 0 || location.hostname === '127.0.0.1';
    if (phone || adapter.isGas || !isThere || !navigator.serviceWorker) return;
    navigator.serviceWorker.register('sw.js').catch(function () { /* the page works as before */ });
  }

  function init() {
    keepForOffline();
    startShared();
    readPhoneLanguage();
    applyLanguage();
    applyTheme(prefs.theme);
    adapter.onSyncStatus(function (status, detail) {
      state.syncStatus = status;
      state.syncError = detail || '';
      updateSyncBadge();
    });

    startCloud();
    adapter.onExternalChange(function (data) {
      keepDraft(function () { reloadFrom(data); });
    });
    setupListeners();
    if (phone) setupPull();

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        commitTyping();
        adapter.flush();
        if (cloud) cloud.leave();
        return;
      }
      refreshToday(true);
      if (!phone && !state.loading) lookForUpdate(); // the app calls resume()
      if (cloud) cloud.wake();
      maybeSendUsagePing();
      if (adapter.isGas && Date.now() - lastSync > 60000) sync();
    });
    window.addEventListener('pagehide', function () {
      commitTyping();
      adapter.flush();
      if (cloud) cloud.leave();
    });
    window.addEventListener('online', function () {
      adapter.flush();
      if (cloud) cloud.wake();
      maybeSendUsagePing();
    });
    window.addEventListener('resize', function () {
      // The keyboard of a phone also resizes the page: whoever is typing there must not lose the field.
      if (state.loading || state.picker || state.phoneStep) return;
      if (state.activeTab === 'month') render();
      else if (state.activeTab === 'today' && state.shownColumns !== homeColumns()) keepDraft(render);
    });
    setInterval(function () {
      refreshToday();
      if (state.loading || document.visibilityState !== 'visible') return;
      lookForUpdate();
      readAgain();
    }, 60000);

    // A reload goes back to where one was, which would leave this warning above the screen.
    var damaged = adapter.damaged();
    history.scrollRestoration = damaged && !damaged.isSeen ? 'manual' : 'auto';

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
      maybeStartPicker();
      if (state.picker) render();
      isStarted = true;
      if (phone) {
        takeAnswers();
        takeFromPhone();
        openAskedDay();
        tellLogged();
      } else {
        returnToPlace();
      }
      if (state.demo && prefs.tourStep !== undefined) startTour(Math.min(prefs.tourStep, TOUR.length - 1));
      lookForUpdate();
      maybeSendUsagePing();
      if (cloud && cloud.isBack()) connectCloud();
      else if (cloud) cloud.wake();
      // The app may have opened the page only to put away the answers: without the sync it is done.
      if (phone && phone.syncing && !cloudIsOn()) phone.syncing(false, true);
    }
  }

  /** Android app: it calls this again each time it comes back to the front. */
  function takeFromPhone() {
    phoneValues = phone.values() || phoneValues;
    keepDraft(takePhoneValues);
  }

  if (phone) {
    root.TrackerPage = {
      back: goBack,
      resume: function () {
        refreshToday(true);
        var before = I18n.language();
        readPhoneLanguage();
        applyLanguage();
        applyTheme(prefs.theme);
        if (I18n.language() !== before) localizeItems(state.configItems.concat(state.picker ? state.picker.items : []));
        takeAnswers();
        openAskedDay();
        takeFromPhone();
        lookForUpdate();
        maybeSendUsagePing();
        if (I18n.language() !== before || state.activeTab === 'settings' || state.phoneStep) keepDraft(render);
      },
      checked: onChecked,
      cloud: function (id, code, text) {
        if (cloud) cloud.answer(id, code, text);
      },
      answers: function () {
        takeAnswers();
        if (cloud) cloud.wake();
      },
      update: onUpdate,
      feedback: onPhoneFeedback,
      ping: onPhonePing,
      saved: function (name) {
        if (/^tracker_backup_/.test(name)) markBackup();
        render();
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
