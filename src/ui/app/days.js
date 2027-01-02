  var isStarted = false; // before, it is not known yet whether the items have been chosen
  var lastLogged = null;
  var lastAsk = '';

  /** True when `ymd` has both a mood and an answer for every active, non-paused habit. */
  function isDayComplete(ymd) {
    var core = state.coreMap[ymd] || {};
    if (!Analytics.hasValue(core.mood)) return false;
    var habits = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false, includeChildren: false });
    return habits.every(function (h) {
      return !isAsked(h, ymd) || habitValue(h.item_id, ymd) !== 0;
    });
  }

  /** What the phone can ask about a day: the habits only done or not done, those with a scale, and the answers so far. */
  function askAbout(ymd) {
    var asked = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false, includeChildren: false }).filter(function (h) {
      var wasThere = ymd === state.today || !h.created_at || Analytics.dayOf(new Date(h.created_at)) <= ymd || habitValue(h.item_id, ymd) !== 0;
      return wasThere && isAsked(h, ymd);
    });
    var habits = asked.filter(function (h) { return !isScale(h); });
    var idOf = function (h) { return h.item_id; };
    var isAnswered = function (h) { return habitValue(h.item_id, ymd) !== 0; };
    var mood = (state.coreMap[ymd] || {}).mood;
    var done = habits.filter(isAnswered).map(idOf);
    var values = {}; // for the widget
    asked.filter(isAnswered).forEach(function (h) { values[h.item_id] = habitValue(h.item_id, ymd); });
    if (Analytics.hasValue(mood)) {
      done.push('mood');
      values.mood = Number(mood);
    }
    return {
      day: ymd, done: done, values: values, scales: asked.filter(isScale).map(idOf),
      habits: habits.map(function (h) {
        return Object.assign({ id: h.item_id, name: h.name }, Analytics.isAvoid(h) ? { avoid: true } : {}, Analytics.hasRestDays(h) ? { rests: true } : {});
      })
    };
  }

  /** Whether the mood was logged lately: if not, a day without it is not unfinished. */
  function usesMood() {
    for (var back = 0; back < 14; back++) {
      if (Analytics.hasValue((state.coreMap[Analytics.addDays(state.today, -back)] || {}).mood)) return true;
    }
    return false;
  }

  /**
   * The Android app skips the reminder only when mood and every active habit are already filled in; otherwise in the
   * reminder it asks for what is still missing: the mood, then the habits that are only done or not done. The day after it
   * asks about the day before, if that was left unfinished (see isUnfinished in Today.java).
   */
  function tellLogged() {
    if (!phone || !isStarted || state.demo || state.picker) return;
    var logged = isDayComplete(state.today) ? state.today : '';
    if (logged !== lastLogged) phone.logged(logged);
    lastLogged = logged;
    if (!phone.ask) return;
    var yesterday = Analytics.addDays(state.today, -1);
    var ask = JSON.stringify(Object.assign(askAbout(state.today), {
      dayEnd: Analytics.getDayEnd(), before: askAbout(yesterday), usesMood: usesMood(), leave: prefs.yesterdayDismissed || '',
      logged: [state.today, yesterday, Analytics.addDays(yesterday, -1)].filter(function (d) { return Analytics.isCheckinDay(d, state.coreMap, state.logMap); })
    }));
    if (ask === lastAsk) return;
    lastAsk = ask;
    phone.ask(ask);
  }

  /** Opened from the question about yesterday: that is the day to show. */
  function openAskedDay() {
    var day = phone && phone.openDay ? phone.openDay() : '';
    if (!Analytics.parseYMD(day) || day >= state.today || state.picker || state.demo || state.modalItem) return;
    state.activeTab = 'today';
    state.selectedDate = day;
    state.weekAnchorDate = state.today;
    keepDraft(render);
  }

  /** The answers given in the reminder. The app keeps them until they are among the days. */
  function takeAnswers() {
    if (!phone || !phone.answers || state.picker) return;
    var answers = JSON.parse(phone.answers());
    if (!answers.length || !adapter.takeAnswers(answers)) return;
    phone.tookAnswers(answers.length);
    keepDraft(function () { reloadFrom(adapter.snapshot()); });
    if (cloud) cloud.changed();
  }

  function setCoreFields(ymd, patch, skipRender) {
    var rec = getOrCreateCore(ymd);
    Object.assign(rec, patch, { updated_at: new Date().toISOString() });
    adapter.queueDayPatch(ymd, patch, null);
    tellLogged();
    if (!skipRender) render();
  }

  /**
   * The same changes, which also delete the options left behind on that day (see dropLeftovers of analytics.js): they are
   * not shown, so they must not come back by themselves with the habit they belong to.
   */
  function withoutLeftovers(ymd, logPatch) {
    var out = Object.assign({}, logPatch);
    state.dailyLog.forEach(function (l) {
      if (l.date !== ymd || out[l.item_id] !== undefined || Number((state.logMap[ymd] || {})[l.item_id])) return;
      var item = getItemById(l.item_id);
      if (item && item.parent_id && logPatch[item.parent_id] !== undefined) out[l.item_id] = 0;
    });
    return out;
  }

  function setLogValues(ymd, changes, extraCorePatch, skipRender) {
    var logPatch = withoutLeftovers(ymd, changes);
    if (!state.logMap[ymd]) state.logMap[ymd] = {};
    var keys = Object.keys(logPatch);
    var nowIso = new Date().toISOString();

    for (var i = 0; i < keys.length; i++) {
      var itemId = keys[i];
      var val = Number(logPatch[itemId]);
      if (Number.isNaN(val)) val = 0;

      if (val !== 0) {
        state.logMap[ymd][itemId] = val;
        if (val <= 0 && state.detailMap[ymd]) delete state.detailMap[ymd][itemId];
        var found = false;
        for (var j = 0; j < state.dailyLog.length; j++) {
          if (state.dailyLog[j].date === ymd && state.dailyLog[j].item_id === itemId) {
            state.dailyLog[j].value = val;
            if (val <= 0) delete state.dailyLog[j].detail;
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
        if (state.detailMap[ymd]) delete state.detailMap[ymd][itemId];
        state.dailyLog = state.dailyLog.filter(function (row) {
          return !(row.date === ymd && row.item_id === itemId);
        });
      }
    }

    // Without the symptom, when it was goes too; with none left, also what was going on has nothing to be about.
    var core = state.coreMap[ymd];
    if (core && (core.symptom_time || core.symptom_context) && keys.some(function (id) { return isSymptom(id) && !(state.logMap[ymd][id] > 0); })) {
      var left = symptomsOf(ymd);
      extraCorePatch = Object.assign(left.length === 0 ? { symptom_time: '', symptom_context: '' }
        : { symptom_time: Analytics.withSymptomTime(core, '', '', left) }, extraCorePatch);
    }
    if (extraCorePatch) {
      var rec = getOrCreateCore(ymd);
      Object.assign(rec, extraCorePatch, { updated_at: nowIso });
    }

    adapter.queueDayPatch(ymd, extraCorePatch || null, logPatch);
    tellLogged();
    if (!skipRender) render();
  }

  /** Saves or clears the short text detail for one logged item on a day. */
  function setLogDetail(ymd, itemId, text, skipRender) {
    var clean = String(text || '');
    var hasText = clean.trim() !== '';
    var nowIso = new Date().toISOString();
    var row = null;
    for (var i = 0; i < state.dailyLog.length; i++) {
      if (state.dailyLog[i].date === ymd && state.dailyLog[i].item_id === itemId) {
        row = state.dailyLog[i];
        break;
      }
    }
    if (!row || !(Number(row.value) > 0)) return;
    if (hasText) {
      row.detail = clean;
      if (!state.detailMap[ymd]) state.detailMap[ymd] = {};
      state.detailMap[ymd][itemId] = clean;
    } else {
      delete row.detail;
      if (state.detailMap[ymd]) delete state.detailMap[ymd][itemId];
    }
    row.updated_at = nowIso;
    var detPatch = {};
    detPatch[itemId] = hasText ? clean : '';
    adapter.queueDayPatch(ymd, null, null, detPatch);
    if (!skipRender) render();
  }

  /** Active (or all) child details of a parent item, in their order. */
  function childItemsOf(parentId, includeHidden) {
    return Analytics.getFilteredItems(state.configItems, { includeHidden: Boolean(includeHidden), includeChildren: true })
      .filter(function (v) { return v.parent_id === parentId; });
  }

  /** Log patch clearing any children logged on `ymd` when their parent is turned off. */
  function clearChildrenPatch(ymd, parentId) {
    var dayLog = state.logMap[ymd] || {};
    var patch = {};
    state.configItems.forEach(function (kid) {
      if (kid.parent_id === parentId && Number(dayLog[kid.item_id] || 0) !== 0) {
        patch[kid.item_id] = 0;
      }
    });
    return patch;
  }

  /** Whether a main item has details configured (named options, detail mode, or logged text details). */
  function itemHasAnyDetails(item, includeHidden) {
    if (!item || item.parent_id) return false;
    if (item.detail_mode) return true;
    if (state.configItems.some(function (v) { return v.parent_id === item.item_id && (includeHidden || v.active); })) return true;
    return state.dailyLog.some(function (l) { return l.item_id === item.item_id && Number(l.value) > 0 && Boolean(l.detail); });
  }

  function formatDisplayDate(ymd) {
    var p = Analytics.parseYMD(ymd);
    if (!p) return ymd;
    var dow = tr(Analytics.WEEKDAY_SHORT[Analytics.getWeekdayIndexMondayFirst(ymd)]);
    var mName = Analytics.monthName(p.m);
    return dow + ' ' + p.d + ' ' + mName + ' ' + p.y;
  }

  function formatShortDate(ymd) {
    return ymd ? Number(ymd.slice(8, 10)) + ' ' + Analytics.monthShort(Number(ymd.slice(5, 7))) : '';
  }

  /** The headings of a block. Those of a list of your own do not appear in the demo. */
  function groupsOf(block) {
    return state.demo && block === 'symptoms' ? [] : Seed.GROUPS[block] || [];
  }

  /** Splits items into the headings of their block; those without one go last, then the habits to avoid. */
  function splitByGroup(items, block) {
    var defs = groupsOf(block);
    var out = defs.map(function (g) { return { label: tr(g.label), items: [] }; });
    var other = { label: defs.length > 0 ? tr('Other') : '', items: [] };
    var avoid = { label: tr('To avoid'), items: [] };
    items.forEach(function (v) {
      var idx = defs.findIndex(function (g) { return g.key === v.group; });
      (Analytics.isAvoid(v) ? avoid : idx === -1 ? other : out[idx]).items.push(v);
    });
    return out.concat([other, avoid]).filter(function (g) { return g.items.length > 0; });
  }

  function setItemActive(item, active) {
    if (item.active === active) return;
    if (active && item.archived_at) {
      // Nobody was asking about it: those days are a pause, not days without it.
      var from = Analytics.addDays(Analytics.dayOf(new Date(item.archived_at)), 1);
      var to = Analytics.addDays(state.today, -1);
      if (from <= to) item.paused = Analytics.addPause(item, from, to);
    }
    item.active = active;
    item.archived_at = active ? '' : new Date().toISOString();
  }

  /** The symptoms logged on a day. */
  function symptomsOf(ymd) {
    var log = state.logMap[ymd] || {};
    return Object.keys(log).filter(function (id) { return isSymptom(id) && log[id] > 0; });
  }

  function isSymptom(id) {
    var item = getItemById(id);
    return Boolean(item) && item.block === 'symptoms';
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
    if (!state.demo) return renderBackupBanner();
    if (state.tour) return ''; // the card of the tour says it
    return (
      '<div class="local-banner">' +
      '<div>' + tr('<strong>You are viewing sample data.</strong> Your real data is untouched.') + '</div>' +
      '</div>'
    );
  }
