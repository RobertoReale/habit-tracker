(function (root) {
  'use strict';

  var Seed = root.TrackerSeed;
  var Analytics = root.TrackerAnalytics;
  var Auto = root.TrackerAuto;
  var Charts = root.TrackerCharts;
  var StorageApi = root.TrackerStorage;
  var Exports = root.TrackerExport;
  var Exporter = root.TrackerExporter;
  var I18n = root.TrackerI18n;
  var tr = I18n.tr;
  var trn = I18n.trn;

  /** The Android app, when the page runs inside it: it keeps the data, the reminder and the values of the phone. */
  var phone = root.TrackerApp || null;
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  var deviceLanguages = navigator.languages;

  var adapter = StorageApi.createStorageAdapter();
  var prefs = adapter.loadPrefs();
  var cloud = null; // the sync with Google Drive, where it can work: see startCloud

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
    detailFor: '',
    autoEdit: {},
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

    hiddenSectionOpen: false,
    diaryWhat: 'social',
    configItems: [],
    dailyCore: [],
    dailyLog: [],
    coreMap: {},
    logMap: {},
    modalItem: null,
    scalePick: null,
    itemMenu: '',
    restoring: null,
    resetting: false,
    exporting: null,
    exportChoices: null,
    locking: null,
    undo: null,
    remindAt: '21:00',
    picker: null,
    welcome: false,
    tour: null,
    phoneStep: false,
    previousTab: 'today',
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

  /** `theme`: dark, light, or auto to follow the device. */
  function applyTheme(theme) {
    prefs.theme = ['dark', 'light'].indexOf(theme) === -1 ? 'auto' : theme;
    if (phone && phone.theme) phone.theme(prefs.theme); // its own screens follow
    var info = phone ? phoneInfo() : {};
    var isDark = typeof info.dark === 'boolean' ? info.dark : darkQuery.matches;
    var shown = prefs.theme === 'auto' ? (isDark ? 'dark' : 'light') : prefs.theme;
    document.documentElement.setAttribute('data-theme', shown);
    if (phone) phone.look(shown);
  }

  /** In the Android app the language is the one Android keeps for the app: it can also be changed from the phone's settings. */
  function readPhoneLanguage() {
    var info = phone ? phoneInfo() : {};
    if (!info.languages) return;
    deviceLanguages = info.languages;
    prefs.language = info.language ? I18n.pick('', [info.language]) : '';
    // Changed in the settings of the phone, or in those of the app: the other devices follow.
    if (prefs.language || shared().language) share('language', prefs.language || 'auto');
    if (info.reminder) share('reminder', (info.reminder.on ? 'on ' : 'off ') + info.reminder.time);
  }

  /* ================= SETTINGS THAT FOLLOW THE USER ================= */

  var SHARED_KEY = 'tracker_shared_settings_v1';
  var inUse = {}; // as this page shows them: another tab may have changed the saved ones

  /**
   * The settings that are the same on all the synced devices: language, reminder, what to import from Online Time
   * Diary, info box, first tip, and the texts of a list prepared before (`extras`). The colors are not here, because
   * a phone and a computer are often wanted different.
   */
  function shared() {
    return adapter.store.read(SHARED_KEY) || {};
  }

  function share(name, value) {
    var all = shared();
    inUse[name] = value;
    if (JSON.stringify(all[name]) === JSON.stringify(value)) return;
    all[name] = value;
    adapter.store.write(SHARED_KEY, all);
    if (cloud) cloud.changed();
  }

  function startShared() {
    if (!adapter.store.read(SHARED_KEY)) {
      // The first time: what was chosen before these settings were shared.
      if (prefs.language && !phone) share('language', prefs.language);

      if (prefs.tipDone) share('tipDone', true);
    }
    if (root.TRACKER_EXTRAS) share('extras', root.TRACKER_EXTRAS);
    inUse = shared();
    if (inUse.extras && inUse.extras.infoBox) { // a box of versions up to 1.12.0, also in the copy that is synced
      var extras = Object.assign({}, inUse.extras);
      delete extras.infoBox;
      share('extras', extras);
      inUse = shared();
    }
    if (inUse.extras) useSetting('extras', inUse.extras);
    if (inUse.diary) useSetting('diary', inUse.diary);
  }

  function useSetting(name, value) {
    if (name === 'language') {
      prefs.language = value === 'auto' ? '' : I18n.pick(value, []);
      if (phone) phone.language(prefs.language);
      applyLanguage();
      localizeItems(state.configItems.concat(state.picker ? state.picker.items : []));
    } else if (name === 'diary') {
      state.diaryWhat = ['social', 'youtube', 'all'].indexOf(value) === -1 ? 'social' : value;

    } else if (name === 'tipDone') {
      prefs.tipDone = value === true;
    } else if (name === 'reminder') {
      var parts = /^(on|off) (\d\d:\d\d)$/.exec(value);
      if (phone && parts) phone.setReminder(parts[1] === 'on', parts[2]);
    } else if (name === 'extras') {
      useExtras(value || {});
    }
  }

  /** What the other devices have now. */
  function takeSettings(settings) {
    var all = shared();
    var differs = function (a, b) { return JSON.stringify(a) !== JSON.stringify(b); };
    var saved = Object.assign({}, all, settings);
    if (differs(all, saved)) adapter.store.write(SHARED_KEY, saved);
    var changed = Object.keys(settings).filter(function (name) { return differs(inUse[name], settings[name]); });
    if (changed.length === 0) return;
    changed.forEach(function (name) {
      inUse[name] = settings[name];
      useSetting(name, settings[name]);
    });
    adapter.savePrefs(prefs);
    if (!state.loading) keepDraft(render);
  }

  /**
   * The texts of a list prepared before (personal/ in the build): initial items, headings of the symptoms and
   * language. They come from the private build or, on the other devices, from the sync, so the public version of the
   * app and of the page shows them too.
   */
  function useExtras(x) {
    var plain = function (text) { return String(text || '').replace(/[<>&"]/g, ''); };
    if (Array.isArray(x.list) && x.list.length > 0) Seed.useList(x.list);
    if (Array.isArray(x.symptomGroups)) {
      Seed.GROUPS.symptoms = x.symptomGroups.map(function (g) { return { key: String(g.key), label: plain(g.label) }; });
      x.symptomGroups.forEach(function (g) {
        var words = {};
        words[plain(g.label)] = plain(g.it || g.label);
        I18n.add('it', words);
      });
    }

    if (x.language) root.TRACKER_DEFAULT_LANG = String(x.language);
  }


  /** The words of the page outside the views: tabs and header. */
  function applyLanguage() {
    I18n.setLanguage(I18n.pick(prefs.language || root.TRACKER_DEFAULT_LANG, deviceLanguages));
    document.documentElement.lang = I18n.language();
    Array.prototype.forEach.call(document.querySelectorAll('[data-tr]'), function (el) {
      el.textContent = tr(el.getAttribute('data-tr'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tr-label]'), function (el) {
      el.setAttribute('aria-label', tr(el.getAttribute('data-tr-label')));
    });
  }

  /** `key`: empty for the language of the device. */
  function chooseLanguage(key) {
    prefs.language = key;
    adapter.savePrefs(prefs);
    share('language', key || 'auto');
    if (phone) phone.language(key);
    applyLanguage();
    localizeItems(state.configItems.concat(state.picker ? state.picker.items : []));
    render();
  }

  /** Items that still have the name they came with are shown in the language of the page. */
  function localizeItems(items) {
    items.forEach(function (v) {
      var original = Seed.nameOf(v.item_id);
      if (original && I18n.variants(original).indexOf(v.name) !== -1) v.name = tr(original);
    });
    return items;
  }

  /**
   * Safari deletes what a page has saved after seven days of use without opening it, unless the page is on the Home
   * Screen, which has its own separate days: better to know before the first one.
   */
  function isSafariTab() {
    var isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return isApple && !phone && state.mode === 'local' && /^http/.test(location.protocol) && !navigator.standalone && !window.matchMedia('(display-mode: standalone)').matches;
  }

  /** Where the days are kept, for the texts that say it. */
  function placeText(inBrowser, onPhone) {
    return phone ? onPhone : inBrowser;
  }

  function updateSyncBadge() {
    var btn = document.getElementById('sync-status-btn');
    if (!btn) return;
    var follows = state.syncStatus === 'saved' && !state.demo && cloudIsOn();
    var asks = follows && cloudAsks();
    // Saving on this device is immediate: the badge appears only when there is something to know.
    btn.hidden = state.syncStatus === 'saved' && (!state.demo || Boolean(state.tour)) && state.mode !== 'gas' && !follows;
    btn.className = 'sync-badge ' + state.syncStatus;
    btn.title = tr('Save status');
    if (state.syncStatus === 'saving') {
      btn.textContent = tr('Saving…');
    } else if (state.syncStatus === 'error') {
      btn.textContent = '⚠ ' + (state.mode === 'gas' ? tr('Not synced') : tr('Not saved'));
      btn.title = tr(state.syncError || 'Tap to retry');
    } else if (asks) {
      btn.className = 'sync-badge saving';
      btn.textContent = '⚠ ' + tr('Not synced');
      btn.title = tr('Tap to retry');
    } else if (follows) {
      var offline = Boolean(cloud.status().problem);
      if (offline) btn.className = 'sync-badge';
      btn.textContent = offline ? tr('Offline') : '✓ ' + tr('Synced');
      btn.title = offline ? tr('No connection: it tries again by itself.') : tr('Sync now');
    } else {
      btn.textContent = state.demo ? tr('Exit demo') : '✓ ' + tr('Saved');
      if (state.demo) {
        btn.className = 'sync-badge demo';
        btn.title = tr('Exit demo');
      }
    }
  }

  /* ================= SYNC WITH GOOGLE DRIVE ================= */

  var PLACE_KEY = 'tracker_place_v1';

  /** Back from the short trip to Google (see browserLink in cloud.js): the user finds the page as it was. */
  function returnToPlace() {
    var place = adapter.store.read(PLACE_KEY);
    if (!place) return;
    adapter.store.remove(PLACE_KEY);
    if (Date.now() - place.at > 600000 || state.picker) return; // the first time there is a password to type
    state.activeTab = place.tab;
    state.selectedDate = place.date;
    state.weekAnchorDate = place.anchor;
    render();
    window.scrollTo(0, place.y);
  }

  /** Not everywhere: Google accepts the Android app and the page at its own address, not a file on the disk. */
  function startCloud() {
    if (!root.TRACKER_SYNC || adapter.isGas) return;
    var link = phone
      ? phone.cloud && root.TrackerCloud.phoneLink(phone)
      : root.TRACKER_GOOGLE_CLIENT && /^http/.test(location.protocol) && root.TrackerCloud.browserLink(root.TRACKER_GOOGLE_CLIENT, {
        store: adapter.store,
        mayLeave: function () {
          var el = document.activeElement;
          return isVisible() && !isBusy() && !(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
        },
        beforeLeaving: function () {
          adapter.store.write(PLACE_KEY, { at: Date.now(), tab: state.activeTab, date: state.selectedDate, anchor: state.weekAnchorDate, y: window.scrollY });
        }
      }, root.TRACKER_ACCESS_SERVER);
    if (!link) return;

    function isVisible() { return document.visibilityState === 'visible'; }

    // What arrives redraws the page, and with it the field where someone is typing.
    function isBusy() {
      return Boolean(state.picker || state.modalItem || state.scalePick || state.itemMenu || state.restoring || state.resetting || state.locking) ||
        (isVisible() && Date.now() - lastTyped < 2500);
    }

    cloud = root.TrackerCloud.createCloud(link, {
      store: adapter.store,
      readDays: function () { return Object.assign({}, adapter.readDays(), { settings: shared() }); },
      takeSettings: takeSettings,
      writeDays: adapter.writeDays,
      hasDays: adapter.hasDays,
      isEmpty: function () {
        var days = adapter.readDays(); // not those of the demo
        return !hasAnyDay(days.dailyCore, days.dailyLog);
      },
      isBusy: isBusy,
      isVisible: isVisible,
      originalName: function (v) {
        var original = Seed.nameOf(v.item_id);
        return original && I18n.variants(original).indexOf(v.name) !== -1 ? original : v.name;
      },
      onDays: function () {
        if (state.picker) {
          state.phoneStep = Boolean(phone) && state.picker.first;
          state.picker = null;
        }
        prefs.setupDone = true;
        adapter.savePrefs(prefs);
        keepDraft(function () { reloadFrom(adapter.snapshot()); });
        tellLogged();
      },
      onStatus: function () {
        updateSyncBadge();
        if (phone && phone.syncing) phone.syncing(cloud.status().running, !cloud.status().problem);
        var card = document.getElementById('cloud-card');
        if (!card) return;
        var selector = card.contains(document.activeElement) ? focusSelector(document.activeElement) : '';
        card.innerHTML = renderCloud();
        var again = selector && card.querySelector(selector);
        if (again) again.focus({ preventScroll: true });
      }
    });
    adapter.onLocalChange(cloud.changed);
    cloud.follow();
  }

  function cloudIsOn() {
    return Boolean(cloud) && cloud.status().on;
  }

  /** A problem that does not go away by itself. */
  function cloudAsks() {
    var problem = cloudIsOn() && cloud.status().problem;
    return Boolean(problem) && problem.code !== 'offline';
  }

  function cloudProblem(err) {
    if (err.code === 'signin') return tr('Google asks you to sign in again.');
    if (err.code === 'offline') return tr('No connection: it tries again by itself.');
    if (err.code === 'setup') return tr('Google does not know this app yet: whoever publishes it has to register it first.');
    return tr(err.message);
  }

  function renderCloud() {
    var s = cloud.status();
    if (!s.on) {
      return (
        '<div class="card-subtitle">' + placeText(tr('Your days are only in this browser.'), tr('Your days are only on this phone.')) + ' ' +
        tr('With the sync they are also in your Google Drive, in a space only this app can open, and are the same on phone and computer.') + '</div>' +
        '<button type="button" class="btn btn-primary" data-action="cloud-connect">' + tr('Sync with Google') + '</button>'
      );
    }
    var at = new Date(s.last);
    var line = s.running ? tr('Syncing…')
      : s.problem ? '⚠ ' + esc(cloudProblem(s.problem))
      : s.last ? '✓ ' + tr('Synced: {date}, {time}', { date: at.getDate() + ' ' + Analytics.monthShort(at.getMonth() + 1), time: at.toTimeString().slice(0, 5) }) : '';
    return (
      '<div class="cloud-state' + (s.problem && !s.running ? ' warn' : '') + '" role="status"><strong>' + line + '</strong>' + (s.account ? '<small>' + esc(s.account) + '</small>' : '') + '</div>' +
      '<div class="card-subtitle">' + (phone
        ? tr('On the computer open {page} and press “Sync with Google”, with the same account.', { page: '<strong>' + esc(String(root.TRACKER_PAGE).replace(/^https:\/\/|\/$/g, '')) + '</strong>' })
        : tr('On the phone, press “Sync with Google” in the app, with the same account.')) + '</div>' +
      '<div class="toolbar-group"><button type="button" class="btn" data-action="cloud-sync">' + tr('Sync now') + '</button>' +
      '<button type="button" class="btn" data-action="cloud-stop">' + tr('Stop syncing') + '</button></div>'
    );
  }

  /** Follows a click: Google may open its window. */
  function connectCloud() {
    return cloud.connect().then(function () {
      var problem = cloud.status().problem;
      if (problem && state.picker) cloud.disconnect(); // the button is still there to try again
      if (problem) window.alert(state.picker && problem.code === 'offline' ? tr('No connection: try again later.') : cloudProblem(problem));
      else if (state.picker) {
        window.alert(tr('There is nothing in Google yet: choose your items here, and they are saved there too.'));
        if (state.welcome) leaveWelcome();
      }
    }, function (err) {
      if (err.code !== 'signin') window.alert(cloudProblem(err)); // otherwise the user closed the window
    });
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

  var isStarted = false; // before, it is not known yet whether the items have been chosen
  var lastLogged = null;
  var answeredDay = ''; // when it is today: only answered outside of the page
  var lastAsk = '';

  /**
   * The Android app does not remind of a day that is already filled in, and in the reminder it asks for what is
   * still missing: the mood, then the habits that are only done or not done.
   */
  function tellLogged() {
    if (!phone || !isStarted || state.demo || state.picker) return;
    // Habits ticked in the widget during the day do not take away the reminder of the evening: it asks what is left.
    var logged = answeredDay !== state.today && Analytics.isCheckinDay(state.today, state.coreMap, state.logMap) ? state.today : '';
    if (logged !== lastLogged) phone.logged(logged);
    lastLogged = logged;
    if (!phone.ask) return;
    var habits = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false }).filter(function (h) { return !isScale(h); });
    var done = habits.filter(function (h) { return habitValue(h.item_id, state.today) !== 0; }).map(function (h) { return h.item_id; });
    if (Analytics.hasValue((state.coreMap[state.today] || {}).mood)) done.push('mood');
    var values = {}; // for the widget
    done.forEach(function (id) { values[id] = id === 'mood' ? Number(state.coreMap[state.today].mood) : habitValue(id, state.today); });
    var ask = JSON.stringify({ day: state.today, done: done, values: values, habits: habits.map(function (h) {
      return Analytics.isAvoid(h) ? { id: h.item_id, name: h.name, avoid: true } : { id: h.item_id, name: h.name };
    }) });
    if (ask === lastAsk) return;
    lastAsk = ask;
    phone.ask(ask);
  }

  /** The answers given in the reminder. The app keeps them until they are among the days. */
  function takeAnswers() {
    if (!phone || !phone.answers || state.picker) return;
    var answers = JSON.parse(phone.answers());
    if (!answers.length || !adapter.takeAnswers(answers)) return;
    phone.tookAnswers(answers.length);
    if (lastLogged !== state.today) answeredDay = state.today;
    keepDraft(function () { reloadFrom(adapter.snapshot()); });
    if (cloud) cloud.changed();
  }

  function setCoreFields(ymd, patch, skipRender) {
    var rec = getOrCreateCore(ymd);
    Object.assign(rec, patch, { updated_at: new Date().toISOString() });
    adapter.queueDayPatch(ymd, patch, null);
    if (ymd === state.today) answeredDay = '';
    tellLogged();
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
    if (ymd === state.today) answeredDay = '';
    tellLogged();
    if (!skipRender) render();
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

  /** Splits items into the groups of their block; ungrouped ones go last, then the habits to avoid. */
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

  /** The numbers follow the order shown in Items, by group, so Today and Month have the same one. */
  function renumber(block) {
    var n = 0;
    splitByGroup(Analytics.getFilteredItems(state.configItems, { block: block, includeHidden: true }), block).forEach(function (g) {
      g.items.forEach(function (v) { v.order = ++n; });
    });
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

  /* ================= NEW VERSIONS ================= */

  var UPDATE_EVERY = 3600000;
  var updateLooked = 0;

  /**
   * By itself every hour that the page is in use. The app asks where it is published; the page on the web, which can
   * stay open for days, asks its own address. A copy of the page kept elsewhere has nobody to ask.
   */
  function lookForUpdate(now) {
    var isWeb = !phone && state.mode === 'local' && root.TRACKER_PAGE && location.href.indexOf(root.TRACKER_PAGE) === 0;
    if (phone ? !phone.update : !isWeb) return;
    if (!now && Date.now() - updateLooked < UPDATE_EVERY) return;
    updateLooked = Date.now();
    state.update = { what: 'looking', byHand: Boolean(now), version: (state.update || {}).version };
    if (phone) {
      phone.update(false);
      return;
    }
    fetch(root.TRACKER_PAGE + 'version.txt', { cache: 'no-store' }).then(function (res) { return res.ok ? res.text() : ''; }).then(function (text) {
      onUpdate(Analytics.isNewerVersion(text.trim(), root.TRACKER_VERSION) ? 'new' : 'none', text.trim());
    }).catch(function () { onUpdate('offline', ''); });
  }

  function onUpdate(what, text) {
    var before = state.update || {};
    if (before.what === 'working' && what === 'new') return; // already on its way
    if (what === 'new' && text === root.TRACKER_VERSION) what = 'none'; // just installed
    // Only who asked is told that there is nothing new, or no network.
    if (!before.byHand && before.what === 'looking' && what !== 'new') what = '';
    state.update = { what: what, text: text, version: what === 'new' ? text : what === 'none' ? '' : before.version, byHand: before.byHand };
    if (!state.loading && (what || before.version)) keepDraft(render);
  }

  /** The notification that tells of a new version without opening the app. */
  function renderUpdateNotice(info) {
    var u = info && info.updates;
    if (!u) return '';
    return '<label class="setting-row"><span><strong>' + tr('Tell me with a notification') + '</strong><small>' + tr('Also when the app is closed, once for each version') + '</small></span>' +
      '<input type="checkbox" class="switch" role="switch" id="pref-updates"' + (u.on && !u.blocked ? ' checked' : '') + ' /></label>';
  }

  function renderUpdateButton() {
    var what = (state.update || {}).what;
    var busy = what === 'looking' || what === 'working';
    return state.update && state.update.version
      ? '<button type="button" class="btn btn-sm btn-primary" data-action="update-install"' + (busy ? ' disabled' : '') + '>' + (phone ? tr('Update') : tr('Reload')) + '</button>'
      : '<button type="button" class="btn btn-sm" data-action="update-look"' + (busy ? ' disabled' : '') + '>' + tr('Check now') + '</button>';
  }

  function updateText() {
    var u = state.update || {};
    if (u.what === 'looking' && u.byHand) return tr('Looking for a new version…');
    if (u.what === 'working') return tr('Downloading. Then the app closes: open it again, your days are all there.');
    if (u.what === 'offline') return tr('No connection: try again later.');
    if (u.what === 'failed') return tr('Not installed.') + ' ' + esc(u.text || '');
    if (u.version) return tr('Version {version} is ready. Your days stay where they are.', { version: esc(u.version) });
    if (u.what === 'none') return tr('You have the latest version.');
    return tr('The app looks for new versions by itself.');
  }

  function renderUpdateBanner() {
    var u = state.update;
    if (!u || !u.version || (prefs.updateLater === u.version && u.what === 'new')) return '';
    return (
      '<div class="local-banner"><div><strong>' + tr('New version') + '</strong> ' + updateText() + '</div>' +
      '<div class="local-banner-actions">' + renderUpdateButton() +
      (u.what === 'working' ? '' : '<button type="button" class="btn btn-sm" data-action="update-later">' + tr('Later') + '</button>') +
      '</div></div>'
    );
  }

  var BACKUP_EVERY = 14;
  var DAYS_FOR_STATS = 3;

  /** Local version only: a browser clean-up deletes the data, so after two weeks of days it asks for a copy. */
  function renderBackupBanner() {
    var update = renderUpdateBanner();
    if (update || cloudIsOn()) return update; // one at a time
    var last = prefs.lastBackup || '';
    var since = (prefs.backupLater || '') > last ? prefs.backupLater : last;
    if (Analytics.countCheckinsAfter(since, state.coreMap, state.logMap) < BACKUP_EVERY) return '';
    return (
      '<div class="local-banner">' +
      '<div><strong>' + (last ? tr('Last backup: {date}.', { date: esc(formatShortDate(last)) }) : tr('You have no backup yet.')) + '</strong> ' +
      placeText(tr('Your days are only in this browser.'), tr('Your days are only on this phone.')) + '</div>' +
      '<div class="local-banner-actions">' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="export-json">' + tr('Download backup') + '</button>' +
      '<button type="button" class="btn btn-sm" data-action="backup-later">' + tr('Later') + '</button>' +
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
    if (!state.demo) state.tour = null;
    state.configItems = localizeItems(data.configItems);
    state.dailyCore = data.dailyCore;
    state.dailyLog = data.dailyLog;
    rebuildMaps();
    render();
  }

  /** Number with a fixed count of decimals. */
  function num(v, decimals) {
    return I18n.decimal(Number(v).toFixed(decimals));
  }

  function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /** morning → "Morning" */
  function timeLabel(key) {
    var found = Seed.TIMES_OF_DAY.filter(function (t) { return t.key === key; })[0];
    return found ? tr(found.label) : '—';
  }

  /** 2026-12 → "December 2026" */
  function monthYear(ym) {
    return Analytics.monthName(Number(ym.slice(5, 7))) + ' ' + ym.slice(0, 4);
  }

  /** Short enough for a cell or a box: 6432, 58, 7.4. */
  function formatNumber(v) {
    return I18n.decimal(Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  }

  function formatHoursValue(v) {
    return Analytics.hasValue(v) ? I18n.decimal(Math.round(Number(v) * 100) / 100) : '';
  }

  /** A length of time to edit: 7.25 → 7:15. */
  function formatClock(v) {
    if (!Analytics.hasValue(v)) return '';
    var minutes = Math.round(Number(v) * 60);
    return Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0');
  }

  /** The same, to read: 7h15, 45m, 8h. */
  function formatDuration(v) {
    return I18n.duration(v);
  }

  /** A number of the statistics with its unit. */
  function withUnit(v, unit) {
    return unit === 'h' ? formatDuration(v) : formatNumber(v) + unit;
  }

  /** `field`: sleep_hours, screen_hours or item:<id>. */
  function autoPill(core, dayLog, field) {
    return Auto.isAutomatic(core, dayLog, field)
      ? ' <span class="pill-badge auto-pill" title="' + tr('Filled in automatically. Change it and your value stays.') + '">auto</span>'
      : '';
  }

  /** A value that came by itself needs one line, not the controls to type it. */
  function renderAutoValue(name, field, value, note) {
    return (
      '<div class="metric-box auto-box"><div class="auto-line"><div><span class="metric-label">' + esc(name) +
      ' <span class="pill-badge auto-pill">auto</span></span>' + (note || '') + '</div><strong>' + value + '</strong>' +
      '<button type="button" class="btn btn-sm" data-action="edit-auto" data-field="' + esc(field) + '" aria-label="' + tr('Change {name}', { name: esc(name) }) + '">' + tr('Change') + '</button>' +
      '</div></div>'
    );
  }

  /** The same line while the value is on its way, or when nothing came that day. */
  function renderMissingValue(name, field, note) {
    return (
      '<div class="metric-box auto-box"><div class="auto-line"><div><span class="metric-label">' + esc(name) +
      ' <span class="pill-badge auto-pill">auto</span></span>' + (note || '') + '<small>' +
      (state.selectedDate === state.today ? tr('Not here yet: it fills in by itself') : tr('Nothing arrived for this day')) + '</small></div>' +
      '<button type="button" class="btn btn-sm" data-action="edit-auto" data-field="' + esc(field) + '" aria-label="' + tr('Write {name}', { name: esc(name) }) + '">' + tr('Write it') + '</button>' +
      '</div></div>'
    );
  }

  /** Empty, but it usually arrives from the watch or the phone: nobody has to type it, unless they want to. */
  function isOnItsWay(core, dayLog, field) {
    var value = field.indexOf('item:') === 0 ? Number(dayLog[field.slice(5)] || 0) || '' : core[field];
    return !state.demo && !Analytics.hasValue(value) && !state.autoEdit[state.selectedDate + ' ' + field] &&
      (Auto.parseAuto(core.auto).typed || []).indexOf(field) === -1 && Analytics.arrivesByItself(state.coreMap, state.selectedDate, field);
  }

  /** The goal of the day of a number, green once it is kept. */
  function goalNote(item, value) {
    var goal = Analytics.dailyGoal(item);
    if (!goal) return '';
    var met = Analytics.meetsGoal(item, value);
    var cls = met ? ' met' : met === false && !goal.atLeast ? ' over' : '';
    return '<small class="goal-note' + cls + '">' + (met ? '✓ ' : '') + goalText(item, goal) + '</small>';
  }

  function goalText(item, goal) {
    var n = item.item_id === 'met_screen' ? formatDuration(goal.value) : formatHoursValue(goal.value);
    return goal.atLeast ? tr('at least {n}', { n: n }) : tr('at most {n}', { n: n });
  }

  function showsAutoValue(core, dayLog, field) {
    return Auto.isAutomatic(core, dayLog, field) && !state.autoEdit[state.selectedDate + ' ' + field];
  }

  /** Metrics added by the user: values live in Daily_Log like any other item. */
  function renderCustomMetrics(core, dayLog) {
    return Analytics.getFilteredItems(state.configItems, { block: 'metrics', includeHidden: false })
      .filter(function (v) { return v.item_id !== 'met_screen'; })
      .map(function (v) {
        var val = Number(dayLog[v.item_id] || 0);
        var field = 'item:' + v.item_id;
        var note = goalNote(v, val > 0 ? val : '');
        if (v.input_type === 'number' && showsAutoValue(core, dayLog, field)) return renderAutoValue(v.name, field, formatHoursValue(val), note);
        if (v.input_type === 'number' && isOnItsWay(core, dayLog, field)) return renderMissingValue(v.name, field, note);
        var body = v.input_type === 'number'
          ? '<div class="stepper-row">' +
            '<button type="button" class="btn btn-sm" data-action="step-metric" data-id="' + esc(v.item_id) + '" data-delta="-1" aria-label="' + tr('Decrease {name}', { name: esc(v.name) }) + '">−1</button>' +
            '<input type="text" inputmode="decimal" autocomplete="off" class="stepper-input" data-metric-id="' + esc(v.item_id) + '" id="metric-' + esc(v.item_id) + '" value="' + esc(val > 0 ? formatHoursValue(val) : '') + '" placeholder="—" aria-label="' + esc(v.name) + '" />' +
            '<button type="button" class="btn btn-sm" data-action="step-metric" data-id="' + esc(v.item_id) + '" data-delta="1" aria-label="' + tr('Increase {name}', { name: esc(v.name) }) + '">+1</button>' +
            '</div>'
          : '<button type="button" class="btn btn-sm ' + (val > 0 ? 'btn-primary' : '') + '" data-action="toggle-item" data-id="' + esc(v.item_id) + '" aria-pressed="' + (val > 0) + '">' + tr('Yes') + '</button>';
        return '<div class="metric-box with-chips"><div class="metric-box-head"><div><span class="metric-label">' + esc(v.name) + autoPill(core, dayLog, field) + '</span>' + note + '</div></div>' + body + '</div>';
      }).join('');
  }

  /* ================= SHARED PIECES ================= */
  var phoneQuery = window.matchMedia('(max-width: 640px)');

  function isPhone() {
    return phoneQuery.matches;
  }

  /** Chart plus a line describing the tapped point (phones have no hover). */
  /** For a comparison that is not to be trusted yet. */
  function doubtBadge(f) {
    var text = f.lowSample ? tr('Little data') : !f.isClear ? tr('Could be chance') : '';
    return text ? ' <span class="pill-badge warn">' + text + '</span>' : '';
  }

  /** Rows of factors: those that may be chance wait behind a button. */
  function factorRows(key, factors, toRow) {
    var clear = factors.filter(function (f) { return !f.lowSample && f.isClear; }).length;
    return (clear === 0 ? '<div class="card-subtitle" style="margin-bottom:10px;">' + tr('Nothing clear yet in this period.') + '</div>' : '') +
      limitRows(key, factors.map(toRow), Math.min(4, clear));
  }

  function chartWrap(svg, id) {
    return '<div class="tip-area svg-chart-wrap">' + svg + '<div class="chart-foot"><div class="chart-tip hint" aria-live="polite">' + tr('Tap the chart to read a day') + '</div>' + exportButton(id) + '</div></div>';
  }

  /** Shows the first `max` rows; the others behind a button. */
  function limitRows(key, rows, max) {
    if (rows.length === 0 || (max > 0 && rows.length <= max + 1)) return rows.join('');
    var open = Boolean(state.expanded[key]);
    return (
      (open ? rows : rows.slice(0, max)).join('') +
      '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="' + key + '" aria-expanded="' + open + '">' +
      (open ? tr('Show less') : max === 0 ? tr('Show ({n})', { n: rows.length }) : tr('Show all ({n})', { n: rows.length })) +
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
      '<button type="button" class="btn btn-sm" data-action="open-day" data-date="' + esc(date) + '">' + tr('Open') + '</button>';
  }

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

  /** ' yes' when it went as hoped, ' no' when it did not, ' some' for something allowed a few times a week. */
  function habitClass(item, value) {
    return value === 0 ? '' : Analytics.isGood(item, value) ? ' yes' : Analytics.isAvoid(item) && item.weekly_goal ? ' some' : ' no';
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

  /** Small line under the name: weekly goal or current streak. */
  function habitHint(item, ymd) {
    var target = Number(item.weekly_goal);
    if (target > 0) {
      var monday = Analytics.getWeekMonday(ymd);
      var done = Analytics.listDatesBetween(monday, Analytics.addDays(monday, 6)).filter(function (d) {
        return habitValue(item.item_id, d) > 0;
      }).length;
      return Analytics.isAvoid(item) ? tr('{done} this week, at most {target}', { done: done, target: target }) : tr('{done}/{target} this week', { done: done, target: target });
    }
    if (Analytics.isAvoid(item)) {
      var without = Analytics.daysWithout(item.item_id, ymd, state.logMap);
      return without > 0 ? trn(without, '{n} day without', '{n} days without') : tr('to avoid');
    }
    var cursor = habitValue(item.item_id, ymd) === 0 ? Analytics.addDays(ymd, -1) : ymd;
    var run = 0;
    while (run < 999 && habitValue(item.item_id, cursor) > 0) {
      run += 1;
      cursor = Analytics.addDays(cursor, -1);
    }
    return run >= 3 ? tr('{n} days in a row', { n: run }) : '';
  }

  /** Moves the day below, where someone who wants to correct yesterday is looking. */
  function renderDayNav(ymd) {
    var label = ymd === state.today ? tr('Today') : ymd === Analytics.addDays(state.today, -1) ? tr('Yesterday') : esc(formatShortDate(ymd));
    return (
      '<div class="day-nav">' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="step-day" data-delta="-1" aria-label="' + tr('Day before') + '">‹</button>' +
      '<span aria-live="polite">' + label + '</span>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="step-day" data-delta="1" aria-label="' + tr('Day after') + '"' + (ymd >= state.today ? ' disabled' : '') + '>›</button>' +
      '</div>'
    );
  }

  /** How many days since the last one with something in it, if today is still empty. */
  function daysAway() {
    if (Analytics.isCheckinDay(state.today, state.coreMap, state.logMap)) return 0;
    var last = '';
    Object.keys(state.coreMap).concat(Object.keys(state.logMap)).forEach(function (d) {
      if (d > last && d < state.today && Analytics.isCheckinDay(d, state.coreMap, state.logMap)) last = d;
    });
    return last ? Analytics.listDatesBetween(last, state.today).length - 1 : 0;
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
    var habits = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false });
    var cols = homeColumns();
    state.shownColumns = cols;
    var end = state.weekAnchorDate > state.today ? state.today : state.weekAnchorDate;
    var dates = Analytics.listDatesBetween(Analytics.addDays(end, 1 - cols), end);
    var done = habits.filter(function (h) { return Analytics.isGood(h, habitValue(h.item_id, ymd)); }).length;
    var open = habits.filter(function (h) { return habitValue(h.item_id, ymd) === 0; }).length;
    var hasAvoid = habits.some(Analytics.isAvoid);
    var canUndo = state.undo && state.undo.date === ymd;
    var tip = habits.length === 0 || state.demo ? ''
      : isToday && daysAway() >= 3 ? tr('Welcome back! No need to fill in the days you missed: start again from today.')
      : !knowsTaps() ? tapText(habits) + ' ' + tr('Tap a name to pick the answer from a list, or to edit it.') : '';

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

    var rows = habits.map(function (h) {
      var hint = habitHint(h, ymd);
      return (
        '<div class="habit-row"><button type="button" class="habit-name" data-action="item-menu" data-id="' + esc(h.item_id) + '" aria-haspopup="dialog" aria-label="' + tr('Options for {name}', { name: esc(h.name) }) + '">' +
        '<span>' + esc(h.name) + '&nbsp;<i aria-hidden="true">›</i></span>' + (hint ? '<small>' + hint + '</small>' : '') + '</button>' +
        dates.map(function (d) {
          var value = habitValue(h.item_id, d);
          return (
            '<button type="button" class="day-cell' + habitClass(h, value) + (d === ymd ? ' selected' : '') + '" data-action="cycle-habit" data-id="' + esc(h.item_id) + '" data-date="' + d + '" aria-label="' +
            esc(h.name + ', ' + formatDisplayDate(d) + ': ' + habitAnswerText(h, value)) + '"><span>' + habitMark(h, value) + '</span></button>'
          );
        }).join('') +
        '</div>'
      );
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
      '<input type="date" class="date-picker-input" id="today-date-picker" value="' + esc(ymd) + '" max="' + esc(state.today) + '" aria-label="' + tr('Pick a date') + '" /></span>' +
      '</div></div>' +
      (tip ? '<div class="tap-tip">' + tip + '</div>' : '') +
      (habits.length > 0
        ? '<div class="day-progress"><div class="progress-track"><div class="progress-fill positive" style="width:' + Math.round((done / habits.length) * 100) + '%;"></div></div><span>' + tr('{n} of {total}', { n: done, total: habits.length }) + '</span></div>' +
          '<div class="habit-grid" style="--days:' + cols + '"><div class="habit-row habit-head"><div class="habit-name"></div>' + head + '</div>' + rows + '</div>'
        : '<div class="empty-chart-box">' + tr('Add the first thing to tick every day.') + '</div>') +
      '<div class="habit-foot">' +
      '<button type="button" class="btn btn-sm" data-action="open-add-item">' + tr('+ Add') + '</button>' +
      (canUndo ? '<button type="button" class="btn btn-sm" data-action="undo-fill">' + tr('Undo') + '</button>'
        : open > 1 && open === habits.length && habits.some(canFill)
        ? '<button type="button" class="btn btn-sm btn-primary" data-action="fill-yes">✓ ' + (hasAvoid ? tr('All as planned') : tr('All done')) + '</button>'
        : open > 0 && open < habits.length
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
          '<div class="metric-box-head"><span class="metric-label">' + esc(screenCfg.name) + autoPill(core, dayLog, 'screen_hours') + '</span><span class="pill-badge">' + tr('Yes / No') + '</span></div>' +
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
          '<div class="metric-box-head"><div><span class="metric-label">' + esc(screenCfg.name) + autoPill(core, dayLog, 'screen_hours') + '</span>' + goalNote(screenCfg, screenVal) + '</div></div>' +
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

        // Sub-theme chips right under any parent with active children.
        // They only appear when relevant, so ordinary days stay short.
        var kids = allActiveSymptoms.filter(function (k) { return k.parent_id === sym.item_id; });
        if (kids.length > 0 && isOn) {
          chipHtml +=
            '<div class="subthemes-box">' +
            '<span class="subthemes-label">' + tr('About what?') + '</span>' +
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


    var extraMetrics = screenHtml + renderCustomMetrics(core, dayLog);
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
          Analytics.hasArrived(state.coreMap, 'sleep_hours') // without a watch there is nothing to look into
          ? '<div class="auto-none"><span>' + tr('Sleep does not arrive from the watch any more.') + '</span><button type="button" class="btn btn-sm" data-action="see-sources">' + tr('See why') + '</button></div>' : '') +
        '</div>';

    return (
      renderLocalBanner() +
      '<div class="today-cols"><div>' + renderHabitCard(ymd, isToday) + '</div><div>' +

      '<section class="card mood-card">' +
      '<div class="card-header keep-row"><h2 class="card-title">' + (isToday ? tr('How are you today?') : tr('How did it go?')) + '</h2>' + renderDayNav(ymd) + '</div>' +
      '<div class="mood-row">' + moodBtns + '</div>' +
      sleepHtml +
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
      '</div></div>'
    );
  }

  /* ================= VIEW 2: MONTH GRID ================= */
  function renderMonthView() {
    var bounds = Analytics.getMonthBounds(state.gridMonthYM);
    var dates = bounds.dates;
    // On a phone the names go above their row, so a whole week fits, with boxes easy to tap.
    var isNarrow = window.innerWidth <= 640;
    var dayW = isNarrow ? Math.max(40, Math.floor((document.documentElement.clientWidth - 30) / 7)) : window.innerWidth < 768 ? 36 : 30;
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
        var isAvoid = Analytics.isAvoid(item); // its good days are those without it
        var answered = 0;
        var cells = dates.map(function (d) {
          var dowIdx = Analytics.getWeekdayIndexMondayFirst(d);
          var isWeekend = dowIdx >= 5;
          var isTodayCol = d === state.today;
          var isScreen = item.item_id === 'met_screen';
          var val = isScreen
            ? Number((state.coreMap[d] && state.coreMap[d].screen_hours) || 0)
            : Number((state.logMap[d] && state.logMap[d][item.item_id]) || 0);
          var isZero = isScreen && item.input_type === 'number' && val === 0 && state.coreMap[d] && Analytics.hasValue(state.coreMap[d].screen_hours);
          if (isAvoid) {
            if (val !== 0) answered++;
            if (val < 0) activeDaysCount++;
          } else if (val > 0 || isZero) {
            activeDaysCount++;
            total += val;
          }
          var compiled = Analytics.isCheckinDay(d, state.coreMap, state.logMap) && wasTracked(item.item_id, d);
          var isFuture = d > state.today;

          var mark = '';
          var btnCls = 'grid-cell-btn';
          if (val > 0 || isZero) {
            if (item.block === 'metrics') {
              var met = Analytics.meetsGoal(item, val);
              mark = item.input_type === 'number' ? formatNumber(val) : '✓';
              btnCls += ' grid-mark-num' + (met === true ? ' met' : met === false ? ' missed' : '');
            } else if (item.block === 'habits') {
              mark = habitMark(item, val);
              btnCls += { ' yes': ' grid-mark-ok', ' no': ' grid-mark-no', ' some': ' grid-mark-some' }[habitClass(item, val)];
            } else {
              mark = isScale(item) ? String(val) : '✓';
              btnCls += ' grid-sym-' + Analytics.scaleLevel(item, val);
            }
          } else if (val < 0) {
            mark = ICON_NO;
            btnCls += isAvoid ? ' grid-mark-ok' : ' grid-mark-no';
          } else if (compiled && !isFuture) {
            mark = '·';
            btnCls += ' grid-mark-dot';
          }

          var tdCls = 'grid-cell' + (isWeekend ? ' weekend' : '') + (isTodayCol ? ' today-col' : '');
          return (
            '<td class="' + tdCls + '">' +
            '<button type="button" class="' + btnCls + '" data-action="' + (item.block === 'metrics' ? 'open-day' : 'grid-toggle') + '" data-date="' + d + '" data-id="' + esc(item.item_id) + '"' +
            (isFuture ? ' disabled' : '') + ' title="' + esc(formatDisplayDate(d) + ' — ' + item.name) + '" aria-label="' +
            esc(item.name + ', ' + formatDisplayDate(d) + ': ' + (item.block === 'habits' ? habitAnswerText(item, val) : val > 0 ? (item.input_type === 'boolean' ? tr('yes') : formatHoursValue(val)) : tr('no'))) + '">' +
            mark +
            '</button>' +
            '</td>'
          );
        }).join('');

        var trackedDays = isAvoid ? answered : compiledDays.filter(function (d) { return wasTracked(item.item_id, d); }).length;
        var pct = trackedDays > 0 ? Math.min(100, Math.round((activeDaysCount / trackedDays) * 100)) : 0;
        var sum = item.input_type === 'number'
          ? (activeDaysCount > 0 ? '<small>' + tr('avg') + '</small> ' + formatNumber(total / activeDaysCount) : '—')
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
      '<button type="button" class="btn btn-sm btn-arrow" data-action="grid-shift-month" data-delta="1" aria-label="' + tr('Next month') + '">›</button>' +
      '<button type="button" class="btn btn-sm' + (isCurrentMonth ? ' is-current' : '') + '" data-action="grid-current-month">' + tr('This month') + '</button>' +
      '</div>' +
      '<div class="toolbar-group">' +
      '<select class="select-input select-sm" id="grid-block-filter" aria-label="' + tr('Which items to show') + '">' +
      '<option value="all"' + (state.gridBlockFilter === 'all' ? ' selected' : '') + '>' + tr('All items') + '</option>' +
      '<option value="habits"' + (state.gridBlockFilter === 'habits' ? ' selected' : '') + '>' + tr('Habits only') + '</option>' +
      '<option value="symptoms"' + (state.gridBlockFilter === 'symptoms' ? ' selected' : '') + '>' + tr('Symptoms only') + '</option>' +
      '</select>' +
      (state.configItems.some(function (v) { return !v.active; })
        ? '<label class="toggle-label"><input type="checkbox" id="grid-show-hidden"' + (state.gridShowHidden ? ' checked' : '') + '/> ' + tr('Show hidden items') + '</label>'
        : '') +
      '</div>' +
      '</div>' +
      (isNarrow ? '<div class="grid-swipe">' + tr('Swipe the table for the other days') + '</div>' : '') +
      '<div class="card-subtitle" style="margin-top:8px;">' + tr('Tap a cell: ✓ done, ✗ not done, empty. A dot is a logged day with no answer') +
      (allItems.some(Analytics.isAvoid) ? '. ' + tr('For the things to avoid ✗ is green, and the total is the days without') : '') + '</div>' +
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

  /* ================= VIEW 3: STATS & REPORTS ================= */
  function renderStatsView() {
    var allDataDates = Object.keys(Object.assign({}, state.coreMap, state.logMap));
    var range = Analytics.resolveDateRange(state.statsPeriod, state.today, state.gridMonthYM, allDataDates);
    // Current month and year: future days would squash the charts.
    var pastDates = range.dates.filter(function (d) { return d <= state.today; });
    if (pastDates.length > 0) range = Object.assign({}, range, { dates: pastDates });

    var logged = allDataDates.filter(function (d) {
      return Analytics.isCheckinDay(d, state.coreMap, state.logMap);
    }).length;
    if (logged < DAYS_FOR_STATS) return renderStatsWelcome(logged);

    var focus = getFocusSymptom();
    var tabs = [['overview', tr('Overview')], ['numbers', tr('Numbers')], ['impacts', tr('Impacts')]];
    if (focus) tabs.push(['symptoms', tr('Symptoms')]);
    if (Analytics.findNotes(state.dailyCore, '').length > 0) tabs.push(['notes', tr('Notes')]);
    if (!tabs.some(function (t) { return t[0] === state.statsSubtab; })) state.statsSubtab = 'overview';

    var hasHidden = state.configItems.some(function (v) { return !v.active; });
    var headerHtml =
      '<section class="card stats-head' + (state.statsMoreOpen ? ' more-open' : '') + '">' +
      '<div class="toolbar-row" style="margin-bottom:10px;">' +
      '<div class="toolbar-group">' +
      '<select class="select-input" id="stats-period-select" aria-label="' + tr('Period') + '"' + (state.statsSubtab === 'notes' ? ' hidden' : '') + '>' +
      options([
        ['7d', tr('Last 7 days')], ['month', tr('Month') + ': ' + monthYear(state.gridMonthYM)], ['30d', tr('Last 30 days')],
        ['90d', tr('Last 90 days')], ['year', tr('This year')], ['all', tr('All history')]
      ], state.statsPeriod) + '</select>' +
      (hasHidden ? '<button type="button" class="btn btn-sm phone-only" data-action="stats-more" aria-expanded="' + state.statsMoreOpen + '">' + tr('More') + '</button>' : '') +
      (hasHidden
        ? '<label class="toggle-label stats-extra"><input type="checkbox" id="stats-include-hidden"' + (state.statsIncludeHidden ? ' checked' : '') + '/> ' + tr('Include hidden items') + '</label>'
        : '') +
      '</div>' +
      '<button type="button" class="btn btn-sm stats-export" data-action="export-open">' + EXPORT_ICON + '<span>' + tr('Export') + '</span></button>' +
      '</div>' +
      '<div class="subtabs-row">' +
      tabs.map(function (t) {
        var on = state.statsSubtab === t[0];
        return '<button type="button" class="subtab-btn' + (on ? ' active' : '') + '" data-action="stats-subtab" data-subtab="' + t[0] + '" aria-pressed="' + on + '">' + t[1] + '</button>';
      }).join('') +
      '</div>' +
      '</section>';

    if (state.statsSubtab === 'numbers') return headerHtml + renderStatsNumbers(range, allDataDates);
    if (state.statsSubtab === 'impacts') return headerHtml + renderStatsImpacts(range);
    if (state.statsSubtab === 'symptoms') return headerHtml + renderSymptomReport(range) + renderStatsFocus(range, focus);
    if (state.statsSubtab === 'notes') return headerHtml + renderNotesCard();
    return headerHtml + renderStatsOverview(range);
  }

  /** With almost no days every chart would only say that it is empty: once is enough. */
  function renderStatsWelcome(logged) {
    return (
      '<section class="card welcome-card">' +
      '<h2 class="card-title">' + tr('Your charts appear after {n} days', { n: DAYS_FOR_STATS }) + '</h2>' +
      '<div class="card-subtitle">' + (logged === 0
        ? tr('Here you will see how mood, sleep and habits change, and what goes together with your better days.')
        : trn(logged, 'You have logged {n} day so far.', 'You have logged {n} days so far.')) + '</div>' +
      (state.mode === 'local' && !state.demo ? '<button type="button" class="btn btn-primary" data-action="load-demo">' + tr('See an example with sample data') + '</button>' : '') +
      '</section>'
    );
  }

  /** Average, trend and months of everything that is a number: sleep, resting heart rate, steps, hours... */
  function renderStatsNumbers(range, allDates) {
    var report = Analytics.computeNumbersReport(range.dates, range.prevDates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var cards = report.rows.filter(function (r) { return r.id !== 'mood'; }).map(function (r) {
      var diff = r.prevAvg !== null ? r.avg - r.prevAvg : null;
      var small = diff !== null && Math.abs(diff) < Math.max(0.05, r.avg * 0.005);
      return (
        '<section class="card"><div class="card-header keep-row"><div><h3 class="card-title">' + esc(r.name) + '</h3>' +
        '<div class="card-subtitle">' + esc(range.label) + ' · ' + trn(r.count, '{n} day', '{n} days') + '</div></div>' +
        '<div class="number-now"><strong>' + withUnit(r.avg, r.unit) + '</strong><small>' +
        (diff === null ? tr('average') : small ? tr('same as before') : (diff > 0 ? '▲ ' : '▼ ') + tr('{diff} vs before', { diff: withUnit(Math.abs(diff), r.unit) })) + '</small></div></div>' +
        (r.count > 1 ? chartWrap(Charts.renderNumberTrendSvg(r.series, r.unit, isPhone()), 'num:' + r.id) : '') +
        '<div class="card-subtitle">' + tr('From {min} to {max}', { min: withUnit(r.min, r.unit), max: withUnit(r.max, r.unit) }) + '</div>' +
        (r.goal ? '<div class="card-subtitle">' + tr('Goal') + ': ' + goalText(getItemById(r.id), r.goal) + ' · <strong>' + tr('{n} of {total} days', { n: r.goalDays, total: r.count }) + '</strong></div>' : '') +
        (r.id === 'sleep' ? renderSleepTable(range) : '') +
        '</section>'
      );
    }).join('');

    return (
      (cards || '<section class="card"><div class="empty-chart-box">' + tr('No sleep or other numbers in this period.') + '</div></section>') +
      renderMonthsTable(allDates)
    );
  }

  /** Every month with something logged, whatever the chosen period, and the average of each year. */
  function renderMonthsTable(allDates) {
    var report = Analytics.computeNumbersReport(allDates, [], state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var months = report.months.slice().reverse();
    if (months.length < 2) return ''; // one month alone says what is already above

    function row(label, yms, isYear) {
      return '<tr' + (isYear ? ' class="year-line"' : '') + '><th scope="row">' + esc(label) + '</th>' + report.rows.map(function (r) {
        var sum = 0;
        var count = 0;
        yms.forEach(function (ym) {
          var m = r.byMonth[ym];
          if (!m) return;
          sum += m.avg * m.count;
          count += m.count;
        });
        return '<td' + (count > 0 ? ' title="' + trn(count, '{n} day', '{n} days') + '"' : '') + '>' + (count > 0 ? withUnit(sum / count, r.unit) : '—') + '</td>';
      }).join('') + '</tr>';
    }

    var rows = [];
    months.forEach(function (ym, i) {
      var year = ym.slice(0, 4);
      if (i === 0 || months[i - 1].slice(0, 4) !== year) {
        rows.push(row(year, months.filter(function (m) { return m.slice(0, 4) === year; }), true));
      }
      rows.push(row(capitalize(Analytics.monthName(Number(ym.slice(5, 7)))), [ym], false));
    });
    var open = Boolean(state.expanded.months);
    return (
      '<section class="card"><h3 class="card-title">' + tr('Month by month') + '</h3>' +
      '<div class="card-subtitle">' + tr('All history') + ' · ' + tr('Average of the days that have a value') + '</div>' +
      '<div class="table-scroll"><table class="data-table compact-table months-table"><thead><tr><th></th>' +
      report.rows.map(function (r) { return '<th>' + esc(r.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (open ? rows : rows.slice(0, 13)).join('') + '</tbody></table></div>' +
      (rows.length > 13
        ? '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="months" aria-expanded="' + open + '">' + (open ? tr('Show less') : tr('Show all ({n})', { n: months.length })) + '</button>'
        : '') +
      '</section>'
    );
  }

  function renderEmptyBanner(missingDays, msg) {
    return (
      '<div class="empty-chart-box">' +
      '<strong>' + tr('More data is needed to draw this chart.') + '</strong><br/>' +
      esc(msg || trn(missingDays, 'About one more logged day is needed to see reliable trends.', 'About {n} more logged days are needed to see reliable trends.')) +
      '</div>'
    );
  }

  /** The symptom shown in the Focus tab: the chosen one, or the first in the list. */
  function getFocusSymptom() {
    var list = Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeHidden: state.statsIncludeHidden, includeChildren: false });
    var chosen = list.filter(function (v) { return v.item_id === state.focusSymptomId; })[0];
    if (chosen) return chosen;
    var times = {};
    state.dailyLog.forEach(function (l) { if (l.value > 0) times[l.item_id] = (times[l.item_id] || 0) + 1; });
    // The one with most to say.
    return list.reduce(function (best, v) { return !best || (times[v.item_id] || 0) > (times[best.item_id] || 0) ? v : best; }, null);
  }

  function renderStatsFocus(range, focus) {
    var name = esc(focus.name);
    var picker =
      '<select class="select-input select-sm" id="focus-select" aria-label="' + tr('Symptom') + '">' +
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
      return '<section class="card"><div class="card-header"><h3 class="card-title">' + tr('Focus') + '</h3>' + picker + '</div>' +
        renderEmptyBanner(rep.missingDays, tr('Log at least 3 full days ({n} to go) to spot times, triggers and protective factors.', { n: rep.missingDays })) +
        '</section>';
    }

    if (rep.episodeCount === 0) {
      return '<section class="card"><div class="card-header"><h3 class="card-title">' + name + '</h3>' + picker + '</div>' +
        '<div class="card-subtitle">' + tr('Never logged in this period.') + '</div></section>';
    }

    var kpis =
      '<div class="kpi-row">' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Days with {name}', { name: name }) + '</div><div class="kpi-val" style="color:var(--orange);">' + rep.episodeCount + ' <span style="font-size:14px;color:var(--text-muted);">' + tr('of {total}', { total: rep.compiledCount }) + ' (' + rep.episodePct + '%)</span></div></div>' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Other days') + '</div><div class="kpi-val" style="color:var(--positive);">' + rep.calmDaysCount + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Most frequent time of day') + '</div><div class="kpi-val">' + (rep.peakTimeOfDay ? esc(tr(rep.peakTimeOfDay.label)) : '—') + '</div><div class="kpi-sub">' + (rep.peakTimeOfDay ? tr('{pct}% of timed episodes', { pct: rep.peakTimeOfDay.pct }) : tr('Use Morning/Afternoon/Evening')) + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Most sensitive day') + '</div><div class="kpi-val">' + (rep.peakWeekday ? esc(tr(rep.peakWeekday.label)) : '—') + '</div><div class="kpi-sub">' + (rep.peakWeekday ? trn(rep.peakWeekday.episodeCount, '{n} episode ({pct}%)', '{n} episodes ({pct}%)', { pct: rep.peakWeekday.episodePct }) : tr('No episodes')) + '</div></div>' +
      '</div>';

    var timeBars = rep.timeOfDay.map(function (t) {
      return (
        '<div style="margin-bottom:9px;">' +
        '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:600;"><span>' + esc(tr(t.label)) + '</span><span>' + t.count + ' (' + t.pct + '%)</span></div>' +
        '<div class="progress-track"><div class="progress-fill" style="width:' + t.pct + '%;background:var(--orange);"></div></div>' +
        '</div>'
      );
    }).join('');

    var weekdayBars = rep.weekdayStats.map(function (w) {
      return (
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12.5px;">' +
        '<span style="width:32px;font-weight:700;">' + esc(tr(w.label)) + '</span>' +
        '<div class="progress-track" style="flex:1;margin-top:0;"><div class="progress-fill" style="width:' + w.episodePct + '%;background:var(--orange);"></div></div>' +
        '<span style="min-width:60px;text-align:right;color:var(--text-muted);">' + w.episodeCount + '/' + w.totalCompiled + ' (' + w.episodePct + '%)</span>' +
        '</div>'
      );
    }).join('');

    var triggersHtml = rep.triggerFactors.length === 0
      ? '<div class="card-subtitle">' + tr('No clear difference yet between days with it and the others.') + '</div>'
      : factorRows('triggers', rep.triggerFactors, function (tf) {
          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(tf.label) + doubtBadge(tf) + '</span>' +
            '<span class="impact-delta bad">+' + tf.diffPct + ' ' + tr('pct. points') + '</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill danger" style="width:' + tf.pctInEpisodes + '%;"></div></div>' +
            '<div class="impact-meta">' +
            '<span>' + tr('Present on <strong>{a}%</strong> of days with it and <strong>{b}%</strong> of the others', { a: tf.pctInEpisodes, b: tf.pctInCalm }) + '</span>' +
            '</div>' +
            '</div>'
          );
        });

    var protectiveHtml = rep.protectiveFactors.length === 0
      ? '<div class="card-subtitle">' + tr('Keep logging habits and sleep to find what goes with better days.') + '</div>'
      : factorRows('protective', rep.protectiveFactors, function (pf) {
          var pct = Math.round(pf.orientedEffectPct);
          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(pf.label) + ' <span class="pill-badge">' + esc(tr(pf.lagLabel)) + '</span>' + doubtBadge(pf) + '</span>' +
            '<span class="impact-delta good">' + (pf.pctIsMeaningful ? '−' + Math.abs(pct) + '%' : '−' + num(pf.meanWithout - pf.meanWith, 2) + ' ' + tr('pt')) + '</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill positive" style="width:' + Math.min(100, Math.abs(pct)) + '%;"></div></div>' +
            '<div class="impact-meta">' +
            '<span>' + tr('Average level <strong>{a}</strong> with, <strong>{b}</strong> without', { a: num(pf.meanWith, 1), b: num(pf.meanWithout, 1) }) + '</span>' +
            '<span>' + tr('{a} days with, {b} without', { a: pf.nWith, b: pf.nWithout }) + '</span>' +
            '</div>' +
            '</div>'
          );
        });

    var logRows = rep.episodesLog.length === 0
      ? '<div class="card-subtitle">' + tr('Never logged in this period.') + '</div>'
      : '<div style="overflow-x:auto;"><table class="data-table stack-table"><thead><tr>' +
        '<th>' + tr('Date') + '</th><th>' + tr('Intensity') + '</th><th>' + tr('When') + '</th><th>' + tr('Sleep (that night / the one before)') + '</th><th>' + tr('Context and details') + '</th>' +
        '</tr></thead><tbody>' +
        rep.episodesLog.slice(0, state.expanded.episodes ? undefined : 5).map(function (ep) {
          var sleepStr = (ep.sleepHours !== null ? formatDuration(ep.sleepHours) : '—') + ' / ' + (ep.prevSleepHours !== null ? formatDuration(ep.prevSleepHours) : '—');
          var details = [];
          if (ep.context) details.push(ep.context);
          if (ep.themes.length > 0) details.push(tr('Details') + ': ' + ep.themes.join(', '));
          if (ep.note) details.push(tr('Note') + ': ' + ep.note);
          return (
            '<tr>' +
            '<td><strong>' + esc(formatShortDate(ep.date)) + '</strong></td>' +
            '<td data-label="' + tr('Intensity') + '">' + (isScale(focus) ? ep.level + '/' + Analytics.scaleMax(focus) : tr('Yes')) + '</td>' +
            '<td data-label="' + tr('When') + '">' + esc(timeLabel(ep.time)) + '</td>' +
            '<td data-label="' + tr('Sleep (that night / the one before)') + '">' + esc(sleepStr) + '</td>' +
            '<td class="wide-cell">' + (details.length > 0 ? esc(details.join(' · ')) : '<span style="color:var(--text-dim);">' + tr('No notes') + '</span>') + '</td>' +
            '</tr>'
          );
        }).join('') +
        '</tbody></table></div>' +
        (rep.episodesLog.length > 5
          ? '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="episodes" aria-expanded="' + Boolean(state.expanded.episodes) + '">' +
            (state.expanded.episodes ? tr('Show less') : tr('Show all ({n})', { n: rep.episodesLog.length })) + '</button>'
          : '');

    return (
      '<section class="card">' +
      '<div class="card-header"><div><h3 class="card-title">' + name + '</h3><div class="card-subtitle">' + esc(range.label) + ' · ' + tr('When it shows up and what goes with it') + '</div></div>' + picker + '</div>' +
      kpis +
      chartWrap(Charts.renderFocusTimelineSvg(focus.item_id, range.dates, state.coreMap, state.logMap, isPhone(), Analytics.scaleMax(focus)), 'focus') +
      '<div class="card-subtitle" style="margin-top:6px;">' + (Charts.groupSize(range.dates.length) > 1
        ? tr('Line = hours of sleep · Orange bars = how often there was {name}', { name: name })
        : tr('Line = hours of sleep · Orange bars = days with {name}', { name: name })) + '</div>' +
      '</section>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('What comes with it') + '</h3><div class="card-subtitle">' + tr('More common on days with it than on others. This is an association, not necessarily the cause') + '</div></div></div>' + triggersHtml + '</section>' +
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('When there is less') + '</h3><div class="card-subtitle">' + tr('Habits and sleep linked to lower levels, on the same or the next day') + '</div></div></div>' + protectiveHtml + '</section>' +
      '</div>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('When it happens (time of day)') + '</h3>' + timeBars + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Frequency by weekday') + '</h3>' + weekdayBars + '</section>' +
      '</div>' +

      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Episode log') + '</h3>' + logRows + '</section>'
    );
  }

  /** One square per day of the year, colored by mood. */
  function renderYearCard() {
    var year = state.yearView;
    var thisYear = Number(state.today.slice(0, 4));
    var firstRated = Object.keys(state.coreMap).filter(function (d) { return Seed.MOOD_BY_VALUE[(state.coreMap[d] || {}).mood]; }).sort()[0] || state.today;
    var firstYear = Number(firstRated.slice(0, 4));
    var count = 0;
    var rows = Analytics.MONTH_NAMES.map(function (_, m) {
      // No rows of gray for the months before the first day or after today.
      if ((year === firstYear && m + 1 < Number(firstRated.slice(5, 7))) || (year === thisYear && m + 1 > Number(state.today.slice(5, 7)))) return '';
      var name = Analytics.monthShort(m + 1);
      var days = new Date(year, m + 1, 0).getDate();
      var cells = '';
      for (var d = 1; d <= days; d++) {
        var ymd = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        var mood = Seed.MOOD_BY_VALUE[(state.coreMap[ymd] || {}).mood];
        if (mood) count += 1;
        cells += '<i' + (mood
          ? ' style="background:' + mood.color + '" title="' + d + ' ' + name + ': ' + esc(tr(mood.label)) + '" data-tip="' + ymd + ': ' + esc(tr(mood.label)) + '"'
          : '') + '></i>';
      }
      return '<div class="year-row"><span>' + name + '</span>' + cells + '</div>';
    }).join('');
    return (
      '<section class="card">' +
      '<div class="card-header keep-row"><div><h3 class="card-title">' + tr('Your year in color') + '</h3>' +
      '<div class="card-subtitle">' + tr('Each square is a day, from 1 to 31') + '</div></div>' +
      '<div class="toolbar-group no-wrap">' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="year-shift" data-shift="-1" aria-label="' + tr('Previous year') + '"' + (year <= firstYear ? ' disabled' : '') + '>‹</button>' +
      '<strong>' + year + '</strong>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="year-shift" data-shift="1" aria-label="' + tr('Next year') + '"' + (year >= thisYear ? ' disabled' : '') + '>›</button>' +
      '</div></div>' +
      '<div class="tip-area"><div class="year-grid" role="img" aria-label="' + tr('Mood in {year}: {n} days logged', { year: year, n: count }) + '">' + rows + '</div>' +
      (count > 0 ? '<div class="chart-foot"><div class="chart-tip hint" aria-live="polite">' + tr('Tap a colored day to read it') + '</div>' + exportButton('year:' + year) + '</div>' : '<div class="chart-tip"></div>') + '</div>' +
      '<div class="year-legend">' + Seed.MOOD_LEVELS.map(function (l) {
        return '<span><i style="background:' + l.color + '"></i>' + esc(tr(l.label)) + '</span>';
      }).join('') + '</div>' +
      '</section>'
    );
  }

  /** The main numbers of the period, before the charts. */
  function renderSummaryCard(range, actRes, hasMood) {
    function avg(dates, field) {
      var vals = (dates || []).map(function (d) { return (state.coreMap[d] || {})[field]; }).filter(Analytics.hasValue).map(Number);
      return vals.length > 0 ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
    }
    function box(label, field, unit) {
      var now = avg(range.dates, field);
      if (now === null) return ''; // never logged in the period: a dash would only take room
      var before = avg(range.prevDates, field);
      var diff = before !== null ? now - before : null;
      var sub = diff === null ? '' : Math.abs(diff) < 0.05 ? tr('same as before') : (diff > 0 ? '▲ ' : '▼ ') + tr('{diff} vs before', { diff: unit === 'h' ? formatDuration(Math.abs(diff)) : num(Math.abs(diff), 1) });
      return '<div class="kpi-box"><div class="kpi-label">' + label + '</div><div class="kpi-val">' +
        (unit === 'h' ? formatDuration(now) : num(now, 1) + '<small> / 5</small>') + '</div><div class="kpi-sub">' + sub + '</div></div>';
    }
    var compiled = range.dates.filter(function (d) { return Analytics.isCheckinDay(d, state.coreMap, state.logMap); }).length;
    return (
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('At a glance') + '</h3><div class="card-subtitle">' + esc(range.label) + '</div></div></div>' +
      '<div class="kpi-row kpi-4" style="margin-bottom:0;">' +
      box(tr('Average mood'), 'mood', '') +
      box(tr('Average sleep'), 'sleep_hours', 'h') +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Days logged') + '</div><div class="kpi-val">' + compiled + '<small> ' + tr('of {total}', { total: range.dates.length }) + '</small></div></div>' +
      (hasMood ? '<div class="kpi-box"><div class="kpi-label">' + tr('Days in a good mood in a row') + '</div><div class="kpi-val">' + actRes.currentGoodMoodStreak + '</div><div class="kpi-sub">' + tr('best {n}', { n: actRes.bestGoodMoodStreak }) + '</div></div>' : '') +
      '</div></section>'
    );
  }

  function renderStatsOverview(range) {
    var allTrackable = Analytics.getFilteredItems(state.configItems, {
      includeHidden: state.statsIncludeHidden,
      includeChildren: true
    }).filter(function (v) { return v.block !== 'metrics'; });

    if (!allTrackable.some(function (v) { return v.item_id === state.highlightId; })) state.highlightId = '';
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

    // Without any mood its charts would only say that they are empty, one after the other: a line is enough.
    var hasMood = Object.keys(state.coreMap).some(function (d) { return Analytics.hasValue(state.coreMap[d].mood); });

    // 1. Mood over time
    var timelineContent = !timeline.hasEnoughData
      ? renderEmptyBanner(timeline.missingDays, tr('Log your mood on at least 2 days to draw the chart.'))
      : chartWrap(Charts.renderMoodTimelineSvg(timeline.points, state.moodChartMode, highlightItem ? highlightItem.name : '', isPhone()), 'mood') +
        (highlightItem && timeline.highlightedCount > 0
          ? '<div class="card-subtitle" style="margin-top:8px;">' + tr('With <strong>{name}</strong> ({n} days): average mood <strong>{a}</strong>, other days <strong>{b}</strong>', {
              name: esc(highlightItem.name),
              n: timeline.highlightedCount,
              a: timeline.avgHighlighted !== null ? num(timeline.avgHighlighted, 2) : '—',
              b: timeline.avgNonHighlighted !== null ? num(timeline.avgNonHighlighted, 2) : '—'
            }) + '</div>'
          : '');

    var timelineCard = !hasMood
      ? '<section class="card"><h3 class="card-title">' + tr('Mood chart') + '</h3><div class="card-subtitle">' + tr('Tap a face in Today for a couple of days: its charts appear here.') + '</div></section>'
      : '<section class="card">' +
      '<div class="card-header">' +
      '<div><h3 class="card-title">' + tr('Mood chart') + '</h3><div class="card-subtitle">' + esc(range.label) + (timeline.avgMood ? ' · ' + tr('Average') + ' ' + num(timeline.avgMood, 1) + '/5' : '') + '</div></div>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn btn-sm ' + (state.moodChartMode === 'line' ? 'btn-primary' : '') + '" data-action="chart-mode" data-mode="line">' + tr('Line') + '</button>' +
      '<button type="button" class="btn btn-sm ' + (state.moodChartMode === 'bar' ? 'btn-primary' : '') + '" data-action="chart-mode" data-mode="bar">' + tr('Bars') + '</button>' +
      '<select class="select-input select-sm" id="highlight-select" aria-label="' + tr('Highlight an item on the chart') + '">' +
      '<option value="">' + tr('Highlight a habit or symptom...') + '</option>' +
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
            '<strong style="font-size:13px;">' + lvl.count + ' <span style="font-size:11px;color:var(--text-muted);">(' + lvl.pct + '%)</span></strong>' +
            '<span class="mood-btn-label">' + esc(tr(meta.label)) + '</span>' +
            '</div>'
          );
        }).join('') +
        '</div>' +
        '</div><div class="chart-foot">' + exportButton('count') + '</div>';

    // 3. Average mood Mon-Sun
    var weekdayContent = !weekday.hasEnoughData
      ? renderEmptyBanner(weekday.missingDays)
      : '<div class="svg-chart-wrap">' + Charts.renderWeekdayBarsSvg(weekday.weekdays, weekday.bestDow) + '</div>' +
        '<div class="card-subtitle" style="margin-top:6px;">' +
        (weekday.bestDow ? tr('Best day') + ': <strong>' + esc(tr(weekday.bestDow.label)) + '</strong> (' + num(weekday.bestDow.avg, 2) + ')' : '') +
        (weekday.worstDow && weekday.bestDow && weekday.worstDow.dowIndex !== weekday.bestDow.dowIndex
          ? ' · ' + tr('Lowest') + ': <strong>' + esc(tr(weekday.worstDow.label)) + '</strong> (' + num(weekday.worstDow.avg, 2) + ')'
          : '') +
        '</div>' + '<div class="chart-foot">' + exportButton('weekday') + '</div>';

    // 4. Mood stability (0-100)
    var stabilityContent = !stability.hasEnoughData
      ? renderEmptyBanner(stability.missingDays, stability.explanation)
      : '<div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;">' +
        '<div><div style="font-size:38px;font-weight:800;line-height:1;color:var(--accent);">' + stability.score + '<span style="font-size:16px;color:var(--text-muted);"> / 100</span></div>' +
        '<div style="margin-top:6px;"><span class="pill-badge accent">' + esc(tr(stability.bandLabel)) + '</span>' +
        (stability.delta !== null
          ? ' <span class="pill-badge ' + (stability.delta >= 0 ? 'positive' : 'warn') + '">' + tr('{diff} vs previous period', { diff: (stability.delta >= 0 ? '+' : '') + stability.delta }) + '</span>'
          : '') +
        '</div></div>' +
        '<div style="flex:1;min-width:160px;">' + Charts.renderStabilityWaveSvg(stability.vals) + '</div>' +
        '</div>' +
        '<div class="card-subtitle" style="margin-top:8px;">' + esc(stability.explanation) + '</div>';

    // 5. Goals, streaks & activity count
    function goalLine(name, text, pct, isKept, isOver) {
      return (
        '<div style="margin-bottom:10px;">' +
        '<div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;font-weight:700;">' +
        '<span>' + esc(name) + '</span>' +
        '<span style="text-align:right;color:' + (isKept ? 'var(--positive)' : isOver ? 'var(--danger)' : 'var(--text)') + ';">' + text + '</span>' +
        '</div>' +
        '<div class="progress-track"><div class="progress-fill ' + (isKept ? 'positive' : isOver ? 'danger' : '') + '" style="width:' + pct + '%;"></div></div>' +
        '</div>'
      );
    }
    var goalLines = actRes.goals.map(function (g) {
      return goalLine(g.name, g.isLimit ? tr('{done} this week, at most {target}', { done: g.doneThisWeek, target: g.target }) : tr('{done}/{target} this week', { done: g.doneThisWeek, target: g.target }),
        g.pct, g.achieved, g.isLimit && !g.achieved);
    });
    var thisWeek = Analytics.listDatesBetween(Analytics.getWeekMonday(state.today), state.today);
    Analytics.computeNumbersReport(thisWeek, [], state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden).rows.forEach(function (r) {
      if (r.goal) goalLines.push(goalLine(r.name + ' (' + goalText(getItemById(r.id), r.goal) + ')', tr('{n} of {total} days', { n: r.goalDays, total: r.count }), Math.round(r.goalDays / r.count * 100), r.goalDays === r.count, false));
    });
    var goalsHtml = goalLines.join('');

    var activitiesHtml = limitRows('activities', actRes.activities.map(function (a) {
      return (
        '<div class="activity-line">' +
        '<div><strong>' + esc(a.name) + '</strong><small>' + (a.isAvoid
          ? (a.currentStreak > 0 ? trn(a.currentStreak, '{n} day without', '{n} days without') + ' · ' : '') + tr('best {n}', { n: a.maxStreak }) + ' · ' + trn(a.slips, 'happened {n} time', 'happened {n} times')
          : (a.currentStreak > 0 ? trn(a.currentStreak, '{n} day in a row', '{n} days in a row') + ' · ' : '') + tr('best {n}', { n: a.maxStreak })) + '</small></div>' +
        '<div class="strength" role="img" aria-label="' + tr('Strength {n} out of 100', { n: a.strength }) + '"><div class="strength-bar"><i style="width:' + a.strength + '%"></i></div><small>' + a.strength + '</small></div>' +
        '<span><strong>' + a.count + '×</strong> ' + a.pct + '%</span>' +
        '</div>'
      );
    }), 6);

    // 6. Often together
    var oftenButtons = [5, 4, 3, 2, 1].map(function (mv) {
      var mMeta = Seed.MOOD_BY_VALUE[mv];
      return (
        '<button type="button" class="btn btn-sm ' + (state.oftenMood === mv ? 'btn-primary' : '') + '" data-action="often-mood" data-mood="' + mv + '">' +
        esc(tr(mMeta.label)) +
        '</button>'
      );
    }).join('');

    var oftenList = !often.hasEnoughData
      ? '<div class="empty-chart-box" style="margin-top:10px;">' + tr('No days with this mood in the selected period.') + '</div>'
      : often.items.length === 0
      ? '<div class="card-subtitle" style="margin-top:10px;">' + tr('No activity or symptom logged on these days.') + '</div>'
      : '<div style="display:flex;flex-wrap:wrap;gap:7px;margin-top:10px;">' +
        often.items.slice(0, 8).map(function (it) {
          var cls = it.block === 'habits' && !Analytics.isAvoid(it.item) ? 'positive' : 'warn';
          return '<span class="pill-badge ' + cls + '">' + esc(it.name) + ' · ' + it.count + '× (' + it.pct + '%)</span>';
        }).join('') +
        '</div>';

    var moreCharts = Boolean(state.expanded.moodCharts);
    // Whoever rates few of the days came for the habits.
    var loggedDays = range.dates.filter(function (d) { return Analytics.isCheckinDay(d, state.coreMap, state.logMap); });
    var ratedDays = loggedDays.filter(function (d) { return Analytics.hasValue((state.coreMap[d] || {}).mood); });
    var habitsFirst = actRes.activities.length > 0 && ratedDays.length < loggedDays.length / 2;
    var habitsRow =
      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title">' + tr('Your habits') + '</h3><div class="card-subtitle" style="margin-bottom:8px;">' + tr('The bar is the strength of the habit, 0–100: it grows each time and drops only a little when you miss a day') +
      (actRes.activities.some(function (a) { return a.isAvoid; }) ? '. ' + tr('For the things to avoid the days without count') : '') + '</div>' + (activitiesHtml ? '<div class="activity-line activity-head"><div></div><small>' + tr('Strength') + '</small><small>' + tr('Times') + '</small></div>' + activitiesHtml : '<div class="card-subtitle">' + tr('No activity in this period.') + '</div>') + '</section>' +
      '<div>' + (goalsHtml ? '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Goals this week') + '</h3>' + goalsHtml + '</section>' : '') +
      renderWeeklyCard() + '</div>' +
      '</div>';
    var html =
      renderSummaryCard(range, actRes, hasMood) +
      (habitsFirst ? habitsRow + timelineCard : timelineCard + habitsRow) +
      (hasMood ? renderYearCard() : '');
    if (!hasMood) return html;
    html +=
      '<button type="button" class="more-toggle" data-action="toggle-more" data-key="moodCharts" aria-expanded="' + moreCharts + '"><span><strong>' + tr('More about mood') + '</strong><small>' + tr('Count, weekdays, stability, what comes with it') + '</small></span><i aria-hidden="true">' + (moreCharts ? '▴' : '▾') + '</i></button>';
    if (!moreCharts) return html;
    return (
      html +
      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Mood count') + '</h3>' + countsContent + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Average mood by weekday') + '</h3>' + weekdayContent + '</section>' +
      '</div>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Mood stability') + '</h3>' + stabilityContent + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:8px;">' + tr('Often together') + '</h3><div class="card-subtitle" style="margin-bottom:8px;">' + tr('What comes up most often when you feel') + ':</div><div class="toolbar-group">' + oftenButtons + '</div>' + oftenList + '</section>' +
      '</div>'
    );
  }

  function renderStatsImpacts(range) {
    var symptomOptions = Analytics.getFilteredItems(state.configItems, {
      block: 'symptoms',
      includeHidden: state.statsIncludeHidden,
      includeChildren: true
    });

    if (['mood', 'symptom_index'].indexOf(state.impactOutcome) === -1 && !symptomOptions.some(function (s) { return s.item_id === state.impactOutcome; })) {
      state.impactOutcome = 'mood'; // hidden or deleted in the meantime
    }
    if (state.impactOutcome === 'mood' && symptomOptions.length > 0 && !Object.keys(state.coreMap).some(function (d) { return Analytics.hasValue(state.coreMap[d].mood); })) {
      state.impactOutcome = 'symptom_index';
    }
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
      '<div class="card-header"><div><h3 class="card-title">' + tr('Impacts') + '</h3><div class="card-subtitle">' + tr('Average on days with and without each factor. It shows what goes together, not what causes what') + '</div></div></div>' +
      '<div class="toolbar-group impact-controls" style="gap:10px;">' +
      '<label style="font-size:13px;font-weight:700;">' + tr('How') + ' ' +
      '<select class="select-input" id="impact-factor-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="all"' + (state.impactFactorCat === 'all' ? ' selected' : '') + '>' + tr('All factors') + '</option>' +
      '<option value="habits"' + (state.impactFactorCat === 'habits' ? ' selected' : '') + '>' + tr('Habits') + '</option>' +
      '<option value="sleep"' + (state.impactFactorCat === 'sleep' ? ' selected' : '') + '>' + tr('Sleep ranges') + '</option>' +
      '<option value="screen_hours"' + (state.impactFactorCat === 'screen_hours' ? ' selected' : '') + '>' + tr('Screen time') + '</option>' +
      '<option value="metrics"' + (state.impactFactorCat === 'metrics' ? ' selected' : '') + '>' + tr('Other numbers') + '</option>' +
      '<option value="symptoms"' + (state.impactFactorCat === 'symptoms' ? ' selected' : '') + '>' + tr('Symptoms') + '</option>' +
      '</select></label>' +

      '<label style="font-size:13px;font-weight:700;">' + tr('relate to') + ' ' +
      '<select class="select-input" id="impact-outcome-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="mood"' + (state.impactOutcome === 'mood' ? ' selected' : '') + '>' + tr('Mood (1–5)') + '</option>' +
      (symptomOptions.length > 0 ? '<option value="symptom_index"' + (state.impactOutcome === 'symptom_index' ? ' selected' : '') + '>' + tr('All symptoms together') + '</option>' : '') +
      symptomOptions.map(function (s) {
        return '<option value="' + esc(s.item_id) + '"' + (state.impactOutcome === s.item_id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('') +
      '</select></label>' +

      '<label style="font-size:13px;font-weight:700;">' + tr('on the') + ' ' +
      '<select class="select-input" id="impact-lag-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="0"' + (state.impactLag === 0 ? ' selected' : '') + '>' + tr('Same day') + '</option>' +
      '<option value="1"' + (state.impactLag === 1 ? ' selected' : '') + '>' + tr('Next day') + '</option>' +
      '</select></label>' +
      '</div>' +
      '</section>';

    if (!res.hasEnoughData) {
      return controls + '<section class="card">' + renderEmptyBanner(res.missingDays, tr('At least 10 logged days with the selected outcome are needed to compute impacts ({n} to go).', { n: res.missingDays })) + '</section>';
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
            '<span class="impact-name">' + esc(f.label) + doubtBadge(f) + '</span>' +
            '<span class="impact-delta ' + colorCls + '">' + (f.pctIsMeaningful
              ? esc(signPct) + ' <span style="font-size:11.5px;font-weight:600;color:var(--text-muted);">(' + esc(signAbs) + ' ' + tr('pt') + ')</span>'
              : esc(signAbs) + ' ' + tr('pt')) + '</span>' +
            '</div>' +
            '<div class="diverge-track"><div class="diverge-center"></div><div class="diverge-fill ' + colorCls + '" style="' + fillStyle + '"></div></div>' +
            '<div class="impact-meta">' +
            '<span>' + tr('Average <strong>{a}</strong> with, <strong>{b}</strong> without', { a: num(f.meanWith, 1), b: num(f.meanWithout, 1) }) + '</span>' +
            '<span>' + tr('{a} days with, {b} without', { a: f.nWith, b: f.nWithout }) + '</span>' +
            '</div>' +
            '</div>'
          );
      });
    }

    if (res.factors.length === 0) {
      return controls + '<section class="card"><div class="empty-chart-box">' + tr('No factor has both days with it and days without it in this period yet.') + '</div></section>';
    }

    var better = res.factors.filter(function (f) { return !f.lowSample && f.isClear && f.isImprovement === true; });
    var worse = res.factors.filter(function (f) { return !f.lowSample && f.isClear && f.isImprovement === false; });
    var rest = res.factors.filter(function (f) { return better.indexOf(f) === -1 && worse.indexOf(f) === -1; });

    function impactCard(key, title, list, max) {
      return '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + title + '</h3>' +
        (list.length > 0 ? limitRows(key, impactRows(list), max) : '<div class="card-subtitle">' + tr('Nothing clear yet in this period.') + '</div>') +
        '</section>';
    }

    return (
      controls +
      '<div class="stats-grid-2">' +
      impactCard('better', tr('When things go better'), better, 5) +
      impactCard('worse', tr('When things go worse'), worse, 5) +
      '</div>' +
      (rest.length > 0 ? impactCard('rest', tr('Little data, or no clear difference'), rest, 0) : '')
    );
  }

  function formatIntensity(row) {
    if (row.daysCount === 0 || !isScale(row.item)) return '—';
    return num(row.avgIntensity, 1) + ' / ' + Analytics.scaleMax(row.item);
  }

  function renderWeeklyCard() {
    var weekly = Analytics.computeWeeklyReport(state.reportWeekMonday, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);

    // Only the boxes with something to say.
    var boxes =
      (weekly.avgMood === null ? '' : '<div class="kpi-box"><div class="kpi-label">' + tr('Average mood') + '</div><div class="kpi-val">' + num(weekly.avgMood, 1) + '</div><div class="kpi-sub">' + (weekly.deltaMood !== null ? tr('{diff} vs last week', { diff: (weekly.deltaMood >= 0 ? '+' : '−') + num(Math.abs(weekly.deltaMood), 1) }) : tr('First period')) + '</div></div>') +
      (weekly.avgSleep === null ? '' : '<div class="kpi-box"><div class="kpi-label">' + tr('Average sleep') + '</div><div class="kpi-val">' + formatDuration(weekly.avgSleep) + '</div><div class="kpi-sub">' + (weekly.deltaSleep !== null ? tr('{diff} vs last week', { diff: (weekly.deltaSleep >= 0 ? '+' : '−') + formatDuration(Math.abs(weekly.deltaSleep)) }) : tr('First period')) + '</div></div>') +
      (!weekly.tracksSymptoms ? '' : '<div class="kpi-box"><div class="kpi-label">' + tr('Symptom-free days') + '</div><div class="kpi-val">' + weekly.symptomFreeDays + '<small> ' + tr('of {total}', { total: weekly.compiledDays }) + '</small></div><div class="kpi-sub">' + trn(weekly.daysWithSymptoms, '{n} day with symptoms', '{n} days with symptoms') + '</div></div>');
    var weeklyBody = !weekly.hasEnoughData
      ? renderEmptyBanner(weekly.missingDays, tr('Log at least 2 days this week to get the weekly report.'))
      : (boxes ? '<div class="kpi-row">' + boxes + '</div>' : '') +
        '<div class="card-subtitle"><strong>' + tr('Top 3 habits') + ':</strong> ' +
        (weekly.topHabits.length > 0 ? weekly.topHabits.map(function (h) { return esc(h.name) + ' (' + h.count + '×)'; }).join(', ') : tr('None')) +
        '</div>' +
        (weekly.avoided.length > 0
          ? '<div class="card-subtitle"><strong>' + tr('Days without') + ':</strong> ' +
            weekly.avoided.map(function (h) { return esc(h.name) + ' (' + tr('{n} of {total}', { n: h.count, total: h.answered }) + ')'; }).join(', ') + '</div>'
          : '') +
        (weekly.topSymptoms.length > 0
          ? '<div class="card-subtitle"><strong>' + tr('Most frequent symptoms') + ':</strong> ' +
            weekly.topSymptoms.map(function (s) { return esc(s.name) + ' (' + s.count + '×)'; }).join(', ') + '</div>'
          : '');

    return (
      '<section class="card">' +
      '<div class="card-header keep-row">' +
      '<div><h3 class="card-title">' + tr('Week') + '</h3><div class="card-subtitle">' + esc(formatShortDate(weekly.weekStart) + ' – ' + formatShortDate(weekly.weekEnd)) + '</div></div>' +
      '<div class="toolbar-group no-wrap">' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="report-shift-week" data-delta="-7" aria-label="' + tr('Previous week') + '">‹</button>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="report-shift-week" data-delta="7" aria-label="' + tr('Next week') + '"' + (weekly.weekEnd >= state.today ? ' disabled' : '') + '>›</button>' +
      '</div>' +
      '</div>' +
      weeklyBody +
      '</section>'
    );
  }

  function renderSymptomReport(range) {
    var symRep = Analytics.computeSymptomsReport(range.dates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var symBody = !symRep.hasEnoughData
      ? renderEmptyBanner(symRep.missingDays)
      : '<div class="kpi-row">' +
        '<div class="kpi-box"><div class="kpi-label">' + tr('Symptom-free days') + '</div><div class="kpi-val" style="color:var(--positive);">' + symRep.symptomFreeDays + ' (' + symRep.symptomFreePct + '%)</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">' + tr('Days logged in the period') + '</div><div class="kpi-val">' + symRep.compiledCount + '</div></div>' +
        '</div>' +
        (symRep.breakdown.every(function (row) { return row.daysCount === 0; }) ? '' :
        '<div style="overflow-x:auto;"><table class="data-table sym-table"><thead><tr><th>' + tr('Symptom') + '</th><th>' + tr('Trend') + '</th><th>' + tr('Days') + '</th><th>%</th><th>' + tr('Average intensity') + '</th></tr></thead><tbody>' +
        symRep.breakdown.filter(function (row) { return row.daysCount > 0; }).map(function (row) {
          var prefix = row.parent_id ? '↳ ' : '';
          return (
            '<tr><td>' + esc(prefix + row.name) + (isScale(row.item) ? '<small class="phone-only">' + tr('intensity') + ' ' + formatIntensity(row) + '</small>' : '') + '</td><td>' + Charts.renderSymptomTrendSvg(row.series, row.name, Analytics.scaleMax(row.item)) + '</td><td>' + row.daysCount + '</td><td>' + row.pct + '%</td><td>' +
            formatIntensity(row) +
            '</td></tr>'
          );
        }).join('') +
        '</tbody></table></div>' +
        '<h4 class="sub-heading">' + tr('Linked to more or fewer symptoms') + '</h4>' +
        (symRep.topFactors.length === 0
          ? '<div class="card-subtitle">' + tr('Nothing clear yet in this period.') + '</div>'
          : symRep.topFactors.map(function (f) {
              return '<div class="factor-line"><span>' + esc(f.label) + '</span><span class="impact-delta ' +
                (f.isImprovement ? 'good">' + tr('fewer symptoms') : 'bad">' + tr('more symptoms')) + '</span><span class="card-subtitle">' +
                tr('symptom total {a} with, {b} without ({x}/{y} days)', { a: num(f.meanWith, 1), b: num(f.meanWithout, 1), x: f.nWith, y: f.nWithout }) + '</span></div>';
            }).join('')));

    return '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('Symptom report') + '</h3><div class="card-subtitle">' + esc(range.label) + '</div></div></div>' + symBody + '</section>';
  }

  /** What changes with more or less sleep. */
  function renderSleepTable(range) {
    var sleepRep = Analytics.computeSleepReport(range.dates, state.configItems, state.coreMap, state.logMap);
    if (!sleepRep.hasEnoughData) return '';
    return (
      '<h4 class="sub-heading">' + tr('With more or less sleep') + '</h4>' +
      '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>' + tr('Hours') + '</th><th>' + tr('Nights') + '</th><th>' + tr('Mood') + '</th><th>' + tr('Mood the day after') + '</th><th>' + tr('Symptoms') + '</th></tr></thead><tbody>' +
      sleepRep.buckets.filter(function (b) { return b.nights > 0; }).map(function (b) {
        return (
          '<tr><th scope="row">' + esc(b.label) + '</th><td>' + b.nights + '</td>' +
          '<td>' + (b.avgMoodSameDay !== null ? num(b.avgMoodSameDay, 1) : '—') + '</td>' +
          '<td>' + (b.avgMoodNextDay !== null ? num(b.avgMoodNextDay, 1) : '—') + '</td>' +
          '<td>' + (b.symptomPct !== null ? b.symptomPct + '%' : '—') + '</td></tr>'
        );
      }).join('') +
      '</tbody></table></div>'
    );
  }

  /** The notes of every day, not only of the chosen period: looking for one matters more than when it was. */
  function renderNotesList() {
    var found = Analytics.findNotes(state.dailyCore, state.noteQuery);
    if (found.length === 0) return '<div class="card-subtitle">' + tr('No note with these words.') + '</div>';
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
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('Notes') + '</h3>' +
      '<div class="card-subtitle">' + tr('All {n}, newest first. Tap one to open its day', { n: total }) + '</div></div></div>' +
      '<input type="search" class="text-input" id="note-search" value="' + esc(state.noteQuery) + '" placeholder="' + tr('Search your notes') + '" aria-label="' + tr('Search your notes') + '" />' +
      '<div id="note-list">' + renderNotesList() + '</div></section>'
    );
  }

  /* ================= VIEW 4: ITEMS ================= */
  /** The details of a symptom, for example what it was about: one tap adds or removes them. */
  function renderDetails(symptom) {
    var kids = Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeHidden: false })
      .filter(function (v) { return v.parent_id === symptom.item_id; });
    var adding = state.detailFor === symptom.item_id;
    if (kids.length === 0 && !adding) return '';
    return (
      '<div class="detail-row">' +
      kids.map(function (v) {
        return '<span class="detail-chip"><button type="button" data-action="open-edit-item" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Edit {name}', { name: esc(v.name) }) + '">' + esc(v.name) + '</button>' +
          '<button type="button" class="detail-remove" data-action="remove-detail" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Remove {name}', { name: esc(v.name) }) + '">✕</button></span>';
      }).join('') +
      (adding
        ? '<form class="detail-form" data-detail-form="' + esc(symptom.item_id) + '">' +
          '<input type="text" class="text-input" id="detail-name" maxlength="60" autocomplete="off" aria-label="' + tr('New detail of {name}', { name: esc(symptom.name) }) + '" placeholder="' + tr('E.g. Work') + '" />' +
          '<button type="submit" class="btn btn-sm btn-primary">' + tr('Add') + '</button>' +
          '<button type="button" class="btn btn-sm" data-action="add-detail" data-id="' + esc(symptom.item_id) + '">' + tr('Done') + '</button></form>'
        : '<button type="button" class="detail-add" data-action="add-detail" data-id="' + esc(symptom.item_id) + '" aria-label="' + tr('Add a detail to {name}', { name: esc(symptom.name) }) + '">+ ' + tr('Detail') + '</button>') +
      '</div>'
    );
  }

  function renderItemRow(v) {
    var siblings = getSiblings(v);
    var pos = siblings.findIndex(function (s) { return s.item_id === v.item_id; });
    var isOpen = state.listOpenId === v.item_id;
    // Only what tells an item from the ordinary ones: a plain tick needs no label.
    var badges = (isScale(v) ? '<span class="pill-badge">0–' + Analytics.scaleMax(v) + '</span>' : '') +
      (v.weekly_goal ? '<span class="pill-badge positive">' + (Analytics.isAvoid(v) ? tr('at most {n}× a week', { n: esc(v.weekly_goal) }) : tr('{n}× a week', { n: esc(v.weekly_goal) })) + '</span>' : '') +
      (Analytics.dailyGoal(v) ? '<span class="pill-badge positive">' + goalText(v, Analytics.dailyGoal(v)) + '</span>' : '');
    return (
      '<div class="list-item-row can-open' + (isOpen ? ' open' : '') + '">' +
      '<div class="list-item-info">' +
      '<div class="list-item-title">' + esc(v.name) + '</div>' +
      '<div class="list-item-meta">' + badges + '</div>' +
      '<button type="button" class="list-open phone-only" data-action="list-open" data-id="' + esc(v.item_id) + '" aria-expanded="' + isOpen + '" aria-label="' + tr('Options for {name}', { name: esc(v.name) }) + '">⋯</button>' +
      '</div>' +
      '<div class="list-item-actions">' +
      '<button type="button" class="btn btn-sm" data-action="move-item" data-id="' + esc(v.item_id) + '" data-dir="-1" aria-label="' + tr('Move up {name}', { name: esc(v.name) }) + '"' + (pos > 0 ? '' : ' disabled') + '>↑</button>' +
      '<button type="button" class="btn btn-sm" data-action="move-item" data-id="' + esc(v.item_id) + '" data-dir="1" aria-label="' + tr('Move down {name}', { name: esc(v.name) }) + '"' + (pos < siblings.length - 1 ? '' : ' disabled') + '>↓</button>' +
      (v.block === 'symptoms' && !v.parent_id
        ? '<button type="button" class="btn btn-sm" data-action="add-detail" data-id="' + esc(v.item_id) + '" aria-expanded="' + (state.detailFor === v.item_id) + '">+ ' + tr('Detail') + '</button>'
        : '') +
      '<button type="button" class="btn btn-sm" data-action="open-edit-item" data-id="' + esc(v.item_id) + '">' + tr('Edit') + '</button>' +
      '<button type="button" class="btn btn-sm" data-action="toggle-archive" data-id="' + esc(v.item_id) + '">' + tr('Hide') + '</button>' +
      '<button type="button" class="btn btn-sm btn-danger" data-action="delete-item" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Delete {name}', { name: esc(v.name) }) + '">' + tr('Delete') + '</button>' +
      '</div>' +
      (v.block === 'symptoms' ? renderDetails(v) : '') +
      '</div>'
    );
  }


  function renderListView() {
    var active = Analytics.getFilteredItems(state.configItems, { includeHidden: false });
    var hidden = state.configItems.filter(function (v) { return !v.active; });

    function blockCard(title, block, hint) {
      // A detail is shown inside its symptom, so on its own only if that symptom is hidden.
      var mains = active.filter(function (v) {
        return v.block === block && !active.some(function (p) { return p.item_id === v.parent_id; });
      });
      if (mains.length === 0) return '';
      var bulk = block === 'symptoms' && mains.length > 1
        ? '<div class="bulk-row"><span class="card-subtitle">' + tr('Log all of them with:') + '</span>' +
          [['boolean', tr('a tick')], ['scale_0_3', '0–3'], ['scale_0_10', '0–10']].map(function (o) {
            var same = mains.every(function (v) { return v.input_type === o[0]; });
            return '<button type="button" class="btn btn-sm' + (same ? ' btn-primary' : '') + '" data-action="bulk-symptoms-mode" data-mode="' + o[0] + '" aria-pressed="' + same + '">' + o[1] + '</button>';
          }).join('') + '</div>'
        : '';
      return (
        '<section class="card" id="list-' + block + '">' +
        '<h3 class="card-title">' + title + '</h3>' +
        (hint ? '<div class="card-subtitle">' + hint + '</div>' : '') +
        '<div class="list-rows">' +
        splitByGroup(mains, block).map(function (g, i, all) {
          return (all.length > 1 ? '<div class="habit-group-title">' + esc(g.label) + '</div>' : '') + g.items.map(renderItemRow).join('');
        }).join('') + '</div>' + bulk +
        '</section>'
      );
    }

    return (
      '<section class="card">' +
      '<div class="card-header">' +
      '<div><h2 class="card-title">' + tr('Your items') + '</h2><div class="card-subtitle">' + tr('“Hide” takes an item off Today and keeps its days. “Delete” removes its days too.') + '</div></div>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn btn-primary" data-action="open-add-item">+ ' + tr('New item') + '</button>' +
      '<button type="button" class="btn" data-action="open-picker">' + tr('Suggestions') + '</button>' +
      '</div>' +
      '</div>' +
      '</section>' +

      blockCard(tr('Habits'), 'habits') +
      blockCard(tr('Symptoms'), 'symptoms', isPhone()
        ? tr('A symptom can have details, for example what it was about: tap ⋯, then “+ Detail”. In Today they appear when you tap the symptom.')
        : tr('A symptom can have details, for example what it was about: add them with “+ Detail”. In Today they appear when you tap the symptom.')) +
      blockCard(tr('Numbers'), 'metrics') +

      (hidden.length > 0
        ? '<section class="card">' +
          '<div class="card-header">' +
          '<h3 class="card-title">' + tr('Hidden items ({n})', { n: hidden.length }) + '</h3>' +
          '<button type="button" class="btn btn-sm" data-action="toggle-hidden-section" aria-expanded="' + state.hiddenSectionOpen + '">' + (state.hiddenSectionOpen ? tr('Close') : tr('Show')) + '</button>' +
          '</div>' +
          (state.hiddenSectionOpen
            ? hidden.map(function (v) {
              var parent = v.parent_id && getItemById(v.parent_id);
              var kind = parent ? tr('Detail of {name}', { name: parent.name }) : tr({ habits: 'Habit', symptoms: 'Symptom', metrics: 'Number' }[v.block]);
              return (
                '<div class="list-item-row">' +
                '<div class="list-item-info"><div class="list-item-title">' + esc(v.name) + '</div><div class="list-item-meta"><span class="pill-badge">' + esc(kind) + '</span></div></div>' +
                '<div class="toolbar-group"><button type="button" class="btn btn-sm btn-primary" data-action="toggle-archive" data-id="' + esc(v.item_id) + '">' + tr('Restore') + '</button>' +
                '<button type="button" class="btn btn-sm btn-danger" data-action="delete-item" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Delete {name}', { name: esc(v.name) }) + '">' + tr('Delete') + '</button></div>' +
                '</div>'
              );
            }).join('')
            : '') +
          '</section>'
        : '')
    );
  }

  /* ================= SETTINGS ================= */
  function options(list, chosen) {
    return list.map(function (o) {
      return '<option value="' + o[0] + '"' + (o[0] === chosen ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('');
  }

  function settingsCard(title, body) {
    return '<section class="card settings-card"><h2 class="card-title">' + title + '</h2>' + body + '</section>';
  }

  function settingRow(label, note, control) {
    return '<div class="setting-row"><div><strong>' + label + '</strong>' + (note ? '<small>' + note + '</small>' : '') + '</div>' + control + '</div>';
  }

  /** What the Android app says about itself: reminder, permissions, version. */
  function phoneInfo() {
    try {
      return JSON.parse(phone.info());
    } catch (e) {
      return {};
    }
  }

  function renderReminder(info) {
    var r = info.reminder || {};
    return (
      '<label class="setting-row"><span><strong>' + tr('Remind me every day') + '</strong>' +
      '<small>' + tr('Only if you have not logged the day yet') + (phone && phone.ask ? '. ' + tr('You can answer in the notification, without opening the app') : '') + '</small></span>' +
      '<input type="checkbox" class="switch" role="switch" id="pref-reminder"' + (r.on ? ' checked' : '') + ' /></label>' +
      '<label class="setting-row"><strong>' + tr('Time') + '</strong>' +
      '<input type="time" class="text-input" id="pref-reminder-time" value="' + esc(r.time || '21:30') + '" /></label>' +
      (r.on && r.blocked ? '<div class="setting-warn">' + tr('Android is blocking the notifications of this app: turn them on in the phone settings.') + '</div>' : '')
    );
  }

  /** The first time: one tap for the moment, instead of a switch to find and a time to set. */
  function renderRemindChoice() {
    var moments = [['14:00', tr('After lunch')], ['21:00', tr('After dinner')], ['22:30', tr('Before bed')], ['', tr('Never')]];
    return (
      '<div class="card-subtitle">' + tr('A notification you can answer without opening the app. Nothing to write.') + '</div>' +
      '<div class="export-formats" role="group" aria-label="' + tr('Reminder') + '">' + moments.map(function (m) {
        return '<button type="button" class="export-format" data-action="remind-at" data-time="' + m[0] + '" aria-pressed="' + (state.remindAt === m[0]) + '"><strong>' + m[1] + '</strong>' + (m[0] ? '<small>' + m[0] + '</small>' : '') + '</button>';
      }).join('') + '</div>'
    );
  }

  function setReminder(on, time) {
    if (phone) phone.setReminder(on, time);
    share('reminder', (on ? 'on ' : 'off ') + time);
  }

  /** The habits on the home screen of the phone, to tick without opening the app. */
  function renderWidgetCard(info) {
    var w = info.widget;
    if (!w || (!w.can && !w.there)) return '';
    return settingsCard(tr('On the home screen'),
      '<div class="card-subtitle">' + (w.there
        ? tr('✓ The widget is there. Tap a habit to tick it, tap it again to clear it.')
        : tr('A widget with your habits: one tap to tick them, without opening the app.')) + '</div>' +
      (w.there || !w.can ? '' : '<div class="toolbar-group"><button type="button" class="btn" data-action="add-widget">' + tr('Add the widget') + '</button></div>'));
  }

  /** The same in the settings, where one line is enough. */
  function renderWidgetRow(info) {
    var w = info.widget;
    if (!w || (!w.can && !w.there)) return '';
    return settingRow(tr('Widget on the home screen'), w.there ? tr('✓ The widget is there. Tap a habit to tick it, tap it again to clear it.') : tr('A widget with your habits: one tap to tick them, without opening the app.'),
      w.there ? '' : '<button type="button" class="btn btn-sm" data-action="add-widget">' + tr('Add') + '</button>');
  }

  /** The app asks for the finger, the face or the PIN of the phone before it shows the days. */
  function renderAppLock(info) {
    var lock = info && info.lock;
    if (!lock) return '';
    return (
      '<label class="setting-row"><span><strong>' + tr('Lock the app') + '</strong><small>' + (lock.can
        ? tr('It opens with your fingerprint, your face or the PIN of the phone. The widget and the reminder stay visible')
        : tr('First set a screen lock in the settings of the phone')) + '</small></span>' +
      '<input type="checkbox" class="switch" role="switch" id="pref-lock"' + (lock.on ? ' checked' : '') + (lock.can || lock.on ? '' : ' disabled') + ' /></label>'
    );
  }

  /** Sleep, steps, heart rate and time in apps, with the button for the permissions. */
  function renderPhoneSources(info) {
    var h = info.health || {};
    var rows = [
      [tr('Sleep'), h.sleep, 'sleep_hours'], [tr('Steps'), h.steps, 'item:met_steps'], [tr('Resting heart rate'), h.heart, 'item:met_heart'],
      [tr('Time in the apps you choose'), info.usage, 'screen_hours']
    ];
    // Allowed is not the same as arriving: there may be no watch yet, or its app may have stopped sharing.
    function stateOf(r) {
      if (!r[1]) return tr('off');
      if (state.demo) return '✓ ' + tr('on');
      var item = { 'item:met_steps': 'met_steps', 'item:met_heart': 'met_heart', screen_hours: 'met_screen' }[r[2]];
      // An item that was never in the list is added with the first value.
      if (item && getItemById(item) && !getItemById(item).active) return tr('hidden in your items');
      if (Analytics.arrivesByItself(state.coreMap, state.today, r[2])) return '✓ ' + tr('it arrives');
      return Analytics.hasArrived(state.coreMap, r[2]) ? '⚠ ' + tr('it does not arrive any more') : tr('nothing yet');
    }
    var fromWatch = rows.slice(0, 3).map(stateOf);
    return (
      '<div class="card-subtitle">' + tr('Your watch or band and the phone can fill in these by themselves. A value you type is never replaced.') + '</div>' +
      '<ul class="source-list">' + rows.map(function (r) {
        var text = stateOf(r);
        return '<li class="' + (text.charAt(0) === '✓' ? 'on' : '') + '">' + r[0] + '<span>' + text + '</span></li>';
      }).join('') + '</ul>' +
      (fromWatch.some(function (text) { return text.charAt(0) === '⚠'; })
        ? '<div class="setting-warn">' + tr('Check that the app of your watch or band shares with Health Connect. With a Fitbit: Google Health app → Connections → Partner apps → Health Connect.') + '</div>'
        : fromWatch[0] === tr('nothing yet')
        ? '<div class="card-subtitle source-note">' + tr('Sleep needs a watch or a band: it starts by itself after the first night. Until then you can write it in Today.') + '</div>' : '') +
      '<div class="toolbar-group"><button type="button" class="btn' + (rows.some(function (r) { return r[1]; }) ? '' : ' btn-primary') + '" data-action="phone-settings">' + tr('Choose what to fill in') + '</button></div>'
    );
  }


  function renderSettingsView() {
    var isAndroid = /Android/i.test(navigator.userAgent);
    var info = phone ? phoneInfo() : null;

    var look = settingsCard(tr('App'),
      settingRow('<label for="pref-language">' + tr('Language') + '</label>', '',
        '<select class="select-input" id="pref-language">' + options([['', tr('Same as the device')]].concat(I18n.LANGUAGES.map(function (l) { return [l.key, l.label]; })), prefs.language || '') + '</select>') +
      settingRow('<label for="pref-theme">' + tr('Theme') + '</label>', cloudIsOn() ? tr('Only on this device') : '',
        '<select class="select-input" id="pref-theme">' + options([['auto', tr('Same as the device')], ['light', tr('Light')], ['dark', tr('Dark')]], prefs.theme) + '</select>') +
      renderAppLock(info) +

      (phone && phone.update ? settingRow(tr('Version {version}', { version: root.TRACKER_VERSION || '' }), updateText(), renderUpdateButton()) + renderUpdateNotice(info) : ''));

    var reminderThere = /^(on|off) (\d\d:\d\d)$/.exec(shared().reminder || '');
    var reminder = !phone && cloudIsOn() && !state.demo && reminderThere
      ? settingsCard(tr('Reminder'), '<div class="card-subtitle">' + tr('It rings on the phone.') + '</div>' +
        renderReminder({ reminder: { on: reminderThere[1] === 'on', time: reminderThere[2] } }))
      : phone
      ? settingsCard(tr('Reminder'), renderReminder(info) + renderWidgetRow(info))
      : state.mode === 'gas'
      ? settingsCard(tr('Reminder, watch and phone'),
        '<div class="card-subtitle">' + tr('The time of the reminder and the values that arrive by themselves (sleep, steps, resting heart rate, time in apps) are set in the Android app: hold down its icon and tap Settings.') + '</div>' +
        (isAndroid ? '<a class="btn btn-primary" target="_top" href="intent://settings#Intent;scheme=habittracker;package=io.github.habittracker;end">' + tr('Open the app settings') + '</a>' : ''))
      : '';

    var sync = state.demo ? '' : settingsCard(tr('Phone and computer'), state.mode === 'gas'
      ? '<div class="card-subtitle">' + tr('Your days are in your own Google Sheet: open the same address on the phone and on the computer to see the same data.') + '</div>'
      : cloud
      ? '<div id="cloud-card">' + renderCloud() + '</div>'
      : '<div class="card-subtitle">' + placeText(tr('Your days stay in this browser: no account and no server.'), tr('Your days stay on this phone, and in its encrypted backup if you turned it on: no account and no server.')) + ' ' +
        tr('To move them to another device, download a backup here and restore it there.') + '</div>');

    var older = Boolean(state.expanded.olderData);
    var data = settingsCard(tr('Your data'),
      '<div class="card-subtitle">' +
      (state.mode === 'gas'
        ? tr('Your Google Sheet also keeps its own version history.') + ' '
        : placeText(tr('Clearing your browsing data deletes your days too: download a copy now and then.'), tr('Uninstalling the app deletes your days: download a copy now and then.')) + ' ') +
      (prefs.lastBackup ? tr('Last backup from this device: {date}.', { date: esc(formatShortDate(prefs.lastBackup)) }) : tr('No backup from this device yet.')) + '</div>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn btn-primary" data-action="export-json">' + tr('Download backup') + '</button>' +
      '<label class="btn file-btn">' + tr('Restore backup') + '<input type="file" id="import-json-input" accept=".json,application/json" /></label>' +
      '</div>' +
      (root.TrackerLock.isPossible() && !state.demo
        ? settingRow(tr('Backup with a password'), tr('For a copy in a place that others can open too'),
          '<button type="button" class="btn btn-sm" data-action="lock-open">' + tr('Choose') + '</button>')
        : '') +
      (!hasAnyDay() ? '' : settingRow(tr('Export'), tr('A report to print, the charts as pictures, or every day in a spreadsheet.'),
        '<button type="button" class="btn btn-sm" data-action="export-all">' + tr('Choose') + '</button>')) +
      settingRow(tr('Bring in older data'), tr('Nights from Fitbit, hours from Online Time Diary'),
        '<button type="button" class="btn btn-sm" data-action="toggle-more" data-key="olderData" aria-expanded="' + older + '">' + (older ? tr('Close') : tr('Show')) + '</button>') +
      (!older ? '' : '<div class="card-subtitle">' + (phone || state.mode === 'gas'
        ? tr('Only for what happened before you started here: new nights arrive by themselves from the watch or band.')
        : tr('Nights from Fitbit and hours from the computer. To have them arrive by themselves from a watch or band you need the Android app.')) + '</div>' +
      '<div class="import-row"><div><strong>' + tr('Nights from Fitbit') + '</strong><small>' + tr('The sleep files of the export you can request from your Google account (Google Takeout)') + '</small></div>' +
      '<label class="btn btn-sm file-btn">' + tr('Choose the files') + '<input type="file" id="import-fitbit-input" accept=".csv,.json,text/csv,application/json" multiple /></label></div>' +
      '<div class="import-row"><div><strong>' + tr('Hours from Online Time Diary') + '</strong><small>' + tr('The backup of this browser extension for the computer') + '</small></div>' +
      '<div class="toolbar-group"><select class="select-input" id="import-diary-what" aria-label="' + tr('What to import as screen time') + '">' +
      options([['social', tr('Social media only')], ['youtube', tr('YouTube only')], ['all', tr('All online time')]], state.diaryWhat) + '</select>' +
      '<label class="btn btn-sm file-btn">' + tr('Choose the file') + '<input type="file" id="import-diary-input" accept=".json,application/json" /></label></div></div>') +
      (state.mode !== 'local' ? '' : settingRow(tr('Sample data'), tr('Two months of invented days, to see the charts. Yours are untouched'), state.demo
        ? '<button type="button" class="btn btn-sm btn-primary" data-action="stop-demo">' + tr('Exit demo') + '</button>'
        : '<button type="button" class="btn btn-sm" data-action="load-demo">' + tr('View demo') + '</button>') +
        settingRow(tr('Guided tour'), tr('How the app works, in {n} steps', { n: TOUR.length }),
          '<button type="button" class="btn btn-sm" data-action="tour-start">' + tr('Start') + '</button>')));

    var rows = [];
    if (!state.demo) {
      // Only for a list prepared before (personal/items.json): otherwise the user chose it here.
      if (!Seed.STARTER_SETS) {
        rows.push(settingRow(tr('List of items'), tr('Back to the initial one. Logged days are kept'),
          '<button type="button" class="btn btn-sm" data-action="restore-list">' + tr('Restore') + '</button>'));
      }
      if (state.mode === 'local') {
        rows.push(settingRow(tr('All logged days'), tr('Cannot be undone'),
          '<button type="button" class="btn btn-sm btn-danger" data-action="reset-local">' + tr('Delete') + '</button>'));
      }
      rows.push(settingRow(tr('Start again from zero'), tr('Deletes days and items, then asks what to keep track of'),
        '<button type="button" class="btn btn-sm btn-danger" data-action="reset-all">' + tr('Start again') + '</button>'));
    }

    return (
      '<div class="settings-head"><button type="button" class="btn btn-sm" data-action="close-settings">‹ ' + tr('Back') + '</button><h1 class="pick-heading">' + tr('Settings') + '</h1></div>' +
      '<div class="settings-list">' + reminder + sync + (phone ? '<div id="phone-sources">' + settingsCard(tr('Filled in by itself'), renderPhoneSources(info)) + '</div>' : '') + look + data +
      (rows.length > 0 ? settingsCard(tr('Delete and start over'), rows.join('')) : '') +
      '<p class="settings-foot">' + tr('Habit Tracker {version}. Free, no ads, no tracking.', { version: root.TRACKER_VERSION || '' }) +
      ' <a href="' + esc(root.TRACKER_PAGE) + 'privacy.html" target="_blank" rel="noopener">' + tr('Privacy') + '</a></p></div>'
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
        return (x.parent_id || '') === (item.parent_id || '') && Analytics.isAvoid(x) === Analytics.isAvoid(item) &&
          (item.parent_id || Analytics.isAvoid(item) || (x.group || '') === (item.group || ''));
      });
  }

  function itemHasData(itemId) {
    if (itemId === 'met_screen') {
      return state.dailyCore.some(function (row) { return Analytics.hasValue(row.screen_hours); });
    }
    return state.dailyLog.some(function (row) { return row.item_id === itemId; });
  }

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
        return '<button type="button" class="btn' + (v === 0 ? '' : habitClass(item, v)) + '" data-action="answer" data-id="' + esc(item.item_id) + '" data-val="' + v + '" aria-pressed="' + (v === value) + '">' +
          (v > 0 ? '✓ ' : v < 0 ? '✗ ' : '') + capitalize(habitAnswerText(item, v)) + '</button>';
      }).join('') + '</div></div>'
    );
  }

  /** From the name of an item in Today: what can be done with it, and what happens to its days. */
  function renderItemMenu(rootEl) {
    var item = getItemById(state.itemMenu);
    var days = daysLogged(item);
    var onlyHidden = whyOnlyHidden(item);
    function choice(action, cls, label, note) {
      return '<div class="restore-choice"><button type="button" class="btn' + cls + '" data-action="' + action + '" data-id="' + esc(item.item_id) + '">' + label + '</button><small>' + note + '</small></div>';
    }
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + esc(item.name) + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      (item.block === 'habits' ? (isScale(item) ? '' : renderAnswers(item)) + '<div class="card-subtitle item-taps">' + tapText([item]) + '</div>' : '') +
      choice('open-edit-item', ' btn-primary', tr('Edit'), tr('Name, times a week, how you log it.')) +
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
      window.alert(why);
      return;
    }
    var days = daysLogged(item);
    if (days > 0 && !window.confirm(tr('Delete “{name}”?', { name: item.name }) + ' ' +
      trn(days, 'Also deletes the day logged on it. It cannot be undone.', 'Also deletes the {n} days logged on it. It cannot be undone.'))) return;
    var ids = withDetails(item);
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

  /* ================= ITEM PICKER (first run and from Items) ================= */

  /** Days with automatic values only do not count: the Android app may fill them in before the first run. */
  function hasAnyDay(dailyCore, dailyLog) {
    var maps = Analytics.buildMaps(dailyCore || state.dailyCore, dailyLog || state.dailyLog);
    return Object.keys(Object.assign({}, maps.coreMap, maps.logMap)).some(function (date) {
      var core = maps.coreMap[date];
      return !core || !core.auto || Analytics.isCheckinDay(date, maps.coreMap, maps.logMap);
    });
  }

  /** The first run starts by choosing what to track. */
  function maybeStartPicker() {
    if (state.picker || state.demo || prefs.setupDone || hasAnyDay()) return;
    state.activeTab = 'today'; // where it ends
    openPicker(true);
    state.welcome = state.mode === 'local' && !prefs.toured;
  }

  function leaveWelcome() {
    state.welcome = false;
    prefs.toured = true;
    adapter.savePrefs(prefs);
    render();
    window.scrollTo(0, 0);
  }

  /** For who already has days somewhere: the first two screens offer both. */
  function renderPickLinks() {
    return '<label class="btn btn-sm file-btn">' + tr('I have a backup') + '<input type="file" id="import-json-input" accept=".json,application/json" /></label>' +
      (cloud && !cloudIsOn() ? '<button type="button" class="btn btn-sm" data-action="cloud-connect">' + tr('I already use it on another device') + '</button>' : '');
  }

  function renderHomeScreenTip() {
    return isSafariTab() ? '<div class="local-banner"><div><strong>' + tr('On iPhone and iPad, first add this page to the Home Screen.') + '</strong> ' +
      tr('Tap Share (it may be inside the ••• menu), then “Add to Home Screen”, and open it from there. In Safari your days could be deleted after a week without opening the page.') + '</div></div>' : '';
  }

  /** The very first screen: a short tour, or straight to the choice of what to track. */
  function renderWelcome() {
    return (
      '<div class="welcome-lang" role="group" aria-label="' + tr('Language') + '">' + I18n.LANGUAGES.map(function (l) {
        return '<button type="button" class="subtab-btn' + (l.key === I18n.language() ? ' active' : '') + '" lang="' + l.key + '" data-action="set-language" data-key="' + l.key + '" aria-pressed="' + (l.key === I18n.language()) + '">' + l.label + '</button>';
      }).join('') + '</div>' +
      '<section class="card pick-intro"><h1 class="pick-heading">' + tr('Welcome!') + '</h1>' +
      '<div class="card-subtitle">' + tr('A minute a day to log how it went, and in time you see what goes with your better days.') + '</div>' +
      '<ul class="welcome-ways">' +
      '<li><i aria-hidden="true">✓</i><span>' + tr('Habits to keep, and things to avoid') + '</span></li>' +
      '<li><i aria-hidden="true">' + Charts.renderMoodFaceSvg(4, 20) + '</i><span>' + tr('Mood, sleep and, if you want, symptoms') + '</span></li>' +
      '<li><i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5M4 19h16M8 15l4-5 3 3 4-6"/></svg></i><span>' + tr('Your month and your charts') + '</span></li>' +
      '</ul></section>' +
      renderHomeScreenTip() +
      '<section class="card"><h2 class="card-title">' + tr('Already have your days?') + '</h2><div class="pick-links">' + renderPickLinks() + '</div></section>' +
      '<div class="pick-bar"><button type="button" class="btn" data-action="skip-welcome">' + tr('Skip') + '</button>' +
      '<button type="button" class="btn btn-solid" data-action="tour-start">' + tr('Show me how it works') + '</button></div>'
    );
  }

  /* ================= GUIDED TOUR ================= */

  /** Over the real screens, with sample data: everything can be tried and nothing touches the real days. */
  var TOUR = [
    { tab: 'today', target: '.habit-card', title: 'Your habits',
      text: 'Tap a box once for ✓, twice for ✗, three times to clear it. Tap a name to choose from a list. Try it: these days are invented.' },
    { tab: 'today', target: '[data-id="hab_junk"]', around: '.habit-row', title: 'Things to avoid',
      text: 'Here the good answer is ✗, in green, and one tap is enough. Under the name you see how many days you have gone without.' },
    { tab: 'today', target: '.mood-card', title: 'Mood and sleep',
      text: 'One tap for how you feel, one for how long you slept. Below there is room for symptoms and a note, only when you need them.' },
    { tab: 'month', target: '.grid-scroll-shell', title: 'The whole month',
      text: 'Every day in one table, with sleep and mood at the bottom. Tap a box to fill in or correct a past day.' },
    { tab: 'stats', target: '.stats-head', title: 'What goes with your better days',
      text: 'The charts start after a few days. “Impacts” compares the days with and without each habit.' },
    { tab: 'list', target: '#list-habits', title: 'Your list',
      text: 'Add, rename or hide items whenever you like. Backup, sync and this tour are in Settings (⚙).' }
  ];

  function isFirstRun() {
    return !prefs.setupDone;
  }

  function startTour(step) {
    state.picker = null;
    state.welcome = false;
    state.tour = { step: 0 };
    state.selectedDate = state.today;
    state.weekAnchorDate = state.today;
    state.gridMonthYM = Analytics.addDays(state.today, -6).slice(0, 7); // in the first days of a month, the one before
    state.gridBlockFilter = 'all';
    state.statsSubtab = 'overview';
    state.statsPeriod = '30d';
    reloadFrom(state.demo ? adapter.getCachedBootstrap() : adapter.startDemo(state.today));
    showTourStep(step || 0);
  }

  function showTourStep(step) {
    state.tour.step = step;
    prefs.tourStep = step; // a page opened again goes on from here
    adapter.savePrefs(prefs);
    state.activeTab = TOUR[step].tab;
    render();
    var title = document.getElementById('tour-title');
    if (title) title.focus({ preventScroll: true });
    showTourTarget();
  }

  /** In the middle of what the card leaves free, or from its top when it is taller. */
  function showTourTarget() {
    var target = document.querySelector('.tour-target');
    var card = document.querySelector('.tour-card');
    window.scrollTo(0, 0);
    if (!target || !card) return;
    var top = document.querySelector('.app-header').getBoundingClientRect().bottom + 12;
    var box = target.getBoundingClientRect();
    var isBeside = card.getBoundingClientRect().left > box.right;
    var room = (isBeside ? window.innerHeight : card.getBoundingClientRect().top) - 12 - top;
    if (box.bottom <= top + room) return;
    window.scrollTo(0, box.top - top - Math.max(0, (room - box.height) / 2));
  }

  /** `isBack`: from the first step, to the welcome screen. */
  function endTour(isBack) {
    prefs.toured = !isBack;
    adapter.savePrefs(prefs);
    state.gridMonthYM = state.today.slice(0, 7);
    state.activeTab = 'today';
    leaveDemo();
    window.scrollTo(0, 0);
  }

  /** After every redraw: the card, and the frame around what it talks about. */
  function updateTour() {
    var box = document.getElementById('tour-root');
    document.body.classList.toggle('touring', Boolean(state.tour));
    if (!state.tour) {
      box.innerHTML = '';
      return;
    }
    var n = state.tour.step;
    var step = TOUR[n];
    var target = state.activeTab === step.tab ? document.querySelector('#app-root ' + step.target) : null;
    if (target && step.around) target = target.closest(step.around);
    if (target) target.classList.add('tour-target');
    var html = '<section class="tour-card" aria-label="' + tr('Guided tour') + '"><div class="tour-top"><span>' + tr('{n} of {total}', { n: n + 1, total: TOUR.length }) + '</span>' +
      (n < TOUR.length - 1 ? '<button type="button" class="btn btn-sm" data-action="tour-end">' + (isFirstRun() ? tr('Skip') : tr('Close')) + '</button>' : '') + '</div>' +
      '<h2 id="tour-title" tabindex="-1">' + tr(step.title) + '</h2><p>' + tr(step.text) +
      (phone && step.target === '.mood-card' ? ' ' + tr('With a watch or band the sleep fills in by itself: turn it on in Settings (⚙).') : '') + '</p>' +
      '<div class="tour-foot">' + (n > 0 ? '<button type="button" class="btn" data-action="tour-step" data-delta="-1">' + tr('Back') + '</button>' : '') +
      (n < TOUR.length - 1
        ? '<button type="button" class="btn btn-solid" data-action="tour-step" data-delta="1">' + tr('Next') + '</button>'
        : '<button type="button" class="btn btn-solid" data-action="tour-end">' + (isFirstRun() ? tr('Choose my items') : tr('Finish')) + '</button>') +
      '</div></section>';
    if (state.tour.html === html && box.firstChild) return; // whoever is on its buttons stays there
    state.tour.html = html;
    box.innerHTML = html;
  }

  function openPicker(isFirst) {
    // Locally, with no logged days, start again from the latest initial list.
    var base = isFirst && state.mode === 'local' ? Seed.cloneInitialConfigItems() : state.configItems;
    var items = localizeItems(Seed.withSuggestions(base, state.demo));
    if (base !== state.configItems) {
      state.configItems.forEach(function (v) {
        if (!items.some(function (x) { return x.item_id === v.item_id; })) items.push(Object.assign({}, v));
      });
    }
    state.picker = { first: isFirst, items: items, sets: null };
    if (isFirst && Seed.STARTER_SETS) {
      items.forEach(function (v) { setItemActive(v, false); });
      state.picker.sets = {};
      toggleSet(Seed.STARTER_SETS[0].key);
    }
  }

  /** Turns a starter set on or off. An item that is also in another chosen set stays. */
  function toggleSet(key) {
    var sets = state.picker.sets;
    sets[key] = !sets[key];
    var kept = {};
    Seed.STARTER_SETS.forEach(function (s) {
      if (sets[s.key]) s.ids.forEach(function (id) { kept[id] = true; });
    });
    var changed = Seed.STARTER_SETS.filter(function (s) { return s.key === key; })[0];
    state.picker.items.forEach(function (v) {
      if (changed.ids.indexOf(v.item_id) !== -1) setItemActive(v, Boolean(kept[v.item_id]));
    });
  }

  function pickerCount() {
    return state.picker.items.filter(function (v) { return v.active && !v.parent_id; }).length;
  }

  function pickerCountText() {
    var n = pickerCount();
    if (!state.picker.first) return trn(n, 'Save with {n} item', 'Save with {n} items');
    return n === 0 ? tr('Start with mood and sleep only') : trn(n, 'Start with {n} item', 'Start with {n} items');
  }

  function renderPickerChip(v) {
    return '<button type="button" class="pick-chip" data-action="pick-item" data-id="' + esc(v.item_id) + '" aria-pressed="' + v.active + '">' + esc(v.name) + '</button>';
  }

  function renderPickerBlocks(p) {
    return [
      ['habits', tr('Habits'), tr('Things you would like to do more often, or to avoid'), tr('E.g. Play the guitar')],
      ['symptoms', tr('Symptoms'), tr('Things you want to keep an eye on'), tr('E.g. Insomnia')],
      ['metrics', tr('Numbers'), tr('Hours or amounts to log'), tr('E.g. Glasses of water')]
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
        '<input type="text" class="text-input" maxlength="60" aria-label="' + tr('Add your own') + ': ' + b[1] + '" placeholder="' + esc(b[3]) + '" />' +
        '<button type="submit" class="btn">' + tr('Add') + '</button></form>' +
        '</section>'
      );
    }).join('');
  }

  function renderPicker() {
    var p = state.picker;
    var byId = {};
    p.items.forEach(function (v) { byId[v.item_id] = v; });
    var one = Boolean(state.expanded.pickOne);
    var sets = p.sets
      ? '<div class="set-grid">' + Seed.STARTER_SETS.map(function (s) {
          return '<button type="button" class="set-card" data-action="pick-set" data-key="' + s.key + '" aria-pressed="' + Boolean(p.sets[s.key]) + '"><strong>' + esc(tr(s.label)) + '</strong>' +
            '<small>' + esc(s.ids.map(function (id) { return byId[id] ? byId[id].name : tr(Seed.nameOf(id)); }).join(' · ')) + '</small></button>';
        }).join('') + '</div>' +
        '<button type="button" class="more-toggle" data-action="toggle-more" data-key="pickOne" aria-expanded="' + one + '"><span><strong>' + tr('Choose one by one') + '</strong><small>' + tr('Or add something of your own') + '</small></span>' +
        '<i aria-hidden="true">' + (one ? '▴' : '▾') + '</i></button>'
      : '';

    return (
      '<section class="card pick-intro">' +
      '<h1 class="pick-heading">' + (p.first ? tr('What do you want to keep track of?') : tr('Choose your items')) + '</h1>' +
      '<div class="card-subtitle">' +
      (p.first
        ? tr('Mood and sleep are always there. A short list is easier to keep up, and you can change it any time.')
        : tr('Removing an item does not delete the days already logged.')) +
      '</div>' +
      (p.first && state.mode === 'local'
        ? '<div class="pick-links"><button type="button" class="btn btn-sm" data-action="tour-start">' + tr('Show me how it works') + '</button>' + renderPickLinks() + '</div>'
        : '') +
      '</section>' +
      (p.first ? renderHomeScreenTip() : '') +
      sets +
      (!p.sets || one ? renderPickerBlocks(p) : '') +
      '<div class="pick-bar">' +
      (p.first ? '' : '<button type="button" class="btn" data-action="cancel-picker">' + tr('Cancel') + '</button>') +
      '<button type="button" class="btn btn-solid" data-action="save-picker" id="pick-save">' + pickerCountText() + '</button>' +
      '</div>'
    );
  }

  /** Android app only, after the first choice: what the phone can do. Everything here can wait. */
  function renderPhoneStep() {
    var info = phoneInfo();
    return (
      '<section class="card pick-intro"><h1 class="pick-heading">' + tr('Make it easier to remember') + '</h1>' +
      '<div class="card-subtitle">' + tr('You can change it later in Settings (⚙), where sleep, steps and heart rate can also fill in by themselves.') + '</div></section>' +
      settingsCard(tr('When should it remind you?'), (info.reminder || {}).on ? renderReminder(info) : renderRemindChoice()) +
      renderWidgetCard(info) +
      '<div class="pick-bar"><button type="button" class="btn btn-solid" data-action="finish-setup">' + tr('Start') + '</button></div>'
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
    var same = state.picker.items.filter(function (v) {
      return v.block === block && !v.parent_id && v.name.toLowerCase() === name.toLowerCase();
    })[0];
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
    state.phoneStep = Boolean(phone) && state.picker.first;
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
    if (!state.demo) prefs.setupDone = true;
    adapter.savePrefs(prefs);
    adapter.saveConfigItems(state.configItems);
    takePhoneValues();
    render();
    window.scrollTo(0, 0);
  }

  /** Adds a detail to a symptom, or brings back the one with the same name. */
  function addDetail(form) {
    var input = form.querySelector('input');
    var name = input.value.trim();
    var parent = getItemById(form.getAttribute('data-detail-form'));
    if (!name || !parent) return;
    var same = state.configItems.filter(function (v) {
      return v.parent_id === parent.item_id && v.name.toLowerCase() === name.toLowerCase();
    })[0];
    if (same) setItemActive(same, true);
    else state.configItems.push(Object.assign(newItem('symptoms', name), { parent_id: parent.item_id, group: parent.group, input_type: 'boolean' }));
    adapter.saveConfigItems(state.configItems);
    render();
    var again = document.getElementById('detail-name');
    again.value = '';
    again.focus();
  }

  /** One never logged is deleted; the others are hidden, so their days stay in the statistics. */
  function removeDetail(item) {
    if (!itemHasData(item.item_id)) {
      state.configItems = state.configItems.filter(function (v) { return v !== item; });
    } else {
      if (!window.confirm(tr('Remove “{name}”? The days already logged are kept, and you can bring it back from the hidden items.', { name: item.name }))) return;
      setItemActive(item, false);
    }
    adapter.saveConfigItems(state.configItems);
    render();
  }

  /** The block chosen in the dialog: habits, symptoms or metrics. */
  function modalBlock() {
    return document.querySelector('input[name="m-block"]:checked').value;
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
      archived_at: '',
      daily_goal: ''
    };
  }

  /* ================= ADD / EDIT ITEM DIALOG ================= */

  /** Whether the habit in the dialog is one to avoid. */
  function modalAvoid() {
    return modalBlock() === 'habits' && document.querySelector('input[name="m-aim"]:checked').value === 'avoid';
  }

  /** The times a week: how many to reach or, for something to avoid, how many are still fine. */
  function goalOptions(isAvoid, chosen) {
    var list = isAvoid
      ? [['', tr('Never: I want to avoid it')]].concat([1, 2, 3, 4, 5, 6].map(function (n) { return [String(n), String(n)]; }))
      : [['', tr('No goal')]].concat([1, 2, 3, 4, 5, 6, 7].map(function (n) { return [String(n), n === 7 ? tr('Every day') : String(n)]; }));
    return options(list, String(chosen || ''));
  }

  /** Shows only the fields the chosen block needs. */
  function updateModalFields() {
    var block = modalBlock();
    var isAvoid = modalAvoid();
    var type = document.getElementById('m-type');
    function show(id, visible) {
      document.getElementById(id).closest('.form-field').hidden = !visible;
    }
    var goal = document.getElementById('m-goal');
    goal.innerHTML = goalOptions(isAvoid, goal.value);
    document.querySelector('label[for="m-goal"]').textContent = isAvoid ? tr('At most, times a week') : tr('Times a week (optional)');
    show('m-aim-do', block === 'habits');
    document.getElementById('m-aim-hint').textContent = isAvoid ? tr('The good answer is ✗, in green, and you see how many days you have gone without.') : tr('The good answer is ✓.');
    var limit = document.getElementById('m-limit');
    show('m-limit', block === 'metrics' && type.value !== 'boolean');
    document.getElementById('m-limit-value').hidden = !limit.value;
    var group = document.getElementById('m-group');
    var groups = groupsOf(block);
    var wanted = group.value || (state.modalItem && state.modalItem.group) || '';
    group.innerHTML = options(groups.concat([{ key: '', label: 'Other' }]).map(function (g) { return [esc(g.key), tr(g.label)]; }), wanted);
    var parent = document.getElementById('m-parent');
    show('m-group', groups.length > 0 && !isAvoid && !(block === 'symptoms' && parent.value));
    show('m-goal', block === 'habits');
    show('m-parent', block === 'symptoms' && parent.options.length > 1);
    Array.prototype.forEach.call(type.options, function (o) {
      o.hidden = o.disabled = block === 'metrics' ? o.value.indexOf('scale_') === 0 : o.value === 'number';
    });
    if (type.selectedOptions[0] && type.selectedOptions[0].disabled) {
      type.value = block === 'metrics' ? 'number' : 'boolean';
    }
    document.getElementById('m-block-hint').textContent = {
      habits: tr('Something you do, or want to stop doing'),
      symptoms: tr('Something you feel'),
      metrics: tr('Hours or an amount')
    }[block];
  }

  function closeModal() {
    var from = state.modalFrom;
    state.modalFrom = '';
    state.modalItem = null;
    state.scalePick = null;
    state.itemMenu = '';
    state.restoring = null;
    state.resetting = false;
    if (state.exporting && state.exporting.url) URL.revokeObjectURL(state.exporting.url);
    state.exporting = null;
    state.locking = null;
    renderModal();
    // Back to the button that opened it.
    var opener = from && document.querySelector(from);
    if (opener && document.activeElement === document.body) opener.focus({ preventScroll: true });
  }

  /** What is about to be deleted, a way to keep a copy, and where: here only, or on every synced device. */
  function renderResetChoice(rootEl) {
    var days = Object.keys(Object.assign({}, state.coreMap, state.logMap)).length;
    var synced = cloudIsOn();
    function choice(where, danger, label, note) {
      return '<div class="restore-choice"><button type="button" class="btn' + (danger ? ' btn-danger' : '') + '" data-action="' + where + '">' + label + '</button>' +
        (note ? '<small>' + note + '</small>' : '') + '</div>';
    }
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + tr('Start again from zero') + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<p>' + tr('This deletes {days} days and {items} items. It cannot be undone.', { days: days, items: state.configItems.length }) +
      (phone ? ' ' + tr('The values of the watch and the phone come back for the last 14 days, if they are still allowed.') : '') + '</p>' +
      (days > 0 ? choice('export-json', false, tr('Download backup'), tr('To change your mind later: restoring it brings everything back.')) : '') +
      (synced
        ? choice('reset-here', true, tr('Delete only on this device'), tr('The sync stops here. Google and the other devices keep their days.')) +
          choice('reset-everywhere', true, tr('Delete everywhere'), tr('Also in Google and on the other synced devices.'))
        : choice('reset-here', true, tr('Delete everything'), state.mode === 'gas' ? tr('Also in your Google Sheet.') : '')) +
      '</div></div>';
    rootEl.querySelector('[data-action="close-modal"]').focus();
  }

  /** Google first: without it, days that this device has never seen would come back. */
  function replaceCloud(db) {
    return cloudIsOn() ? cloud.replace(db) : Promise.resolve();
  }

  function resetAll(everywhere) {
    if (!window.confirm(tr('Really delete everything and start again?'))) return;
    Array.prototype.forEach.call(document.querySelectorAll('.modal-card button'), function (b) { b.disabled = true; });
    var first = everywhere ? replaceCloud({ configItems: [], dailyCore: [], dailyLog: [] }) : cloudIsOn() ? cloud.disconnect() : Promise.resolve();
    first.then(adapter.resetAll).then(function (data) {
      ['setupDone', 'lastBackup', 'backupLater'].forEach(function (key) { delete prefs[key]; });
      adapter.savePrefs(prefs);
      if (phone) phone.setReminder(false, (phoneInfo().reminder || {}).time || '21:30');
      closeModal();
      state.phoneStep = false;
      state.remindAt = '21:00';
      state.undo = null;
      state.autoEdit = {};
      state.expanded = {};
      state.focusSymptomId = '';
      state.noteQuery = '';
      state.activeTab = 'today';
      state.selectedDate = state.today;
      state.weekAnchorDate = state.today;
      reloadFrom(data);
      tellLogged();
      openPicker(true);
      render();
      window.scrollTo(0, 0);
    }).catch(function (err) {
      renderModal();
      notDeleted(err);
    });
  }

  function notDeleted(err) {
    window.alert(tr('Nothing was deleted:') + ' ' + (err.code === 'offline' ? tr('No connection: try again later.') : 'code' in err ? cloudProblem(err) : tr(err.message)));
  }

  /** The file has days and so does this place: the user says what happens to them. */
  function renderRestoreChoice(rootEl) {
    var r = state.restoring;
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + tr('Restore backup') + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<p>' + tr('Days in the backup: {days}. Days you have here: {current}.', { days: r.days, current: r.current }) + '</p>' +
      '<div class="restore-choice"><button type="button" class="btn btn-primary" data-action="restore-merge">' + tr('Put them together') + '</button>' +
      '<small>' + tr('Nothing is lost. Where both have a value for the same day, the one here stays.') + '</small></div>' +
      '<div class="restore-choice"><button type="button" class="btn btn-danger" data-action="restore-replace">' + tr('Keep only the backup') + '</button>' +
      '<small>' + (cloudIsOn() ? tr('What you have now is deleted, here and on the other synced devices.') : tr('What you have here now is deleted.')) + '</small></div>' +
      '</div></div>';
    rootEl.querySelector('[data-action="restore-merge"]').focus();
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
      numbers.push('<button type="button" class="pad-btn' + (n > 0 ? ' pad-lvl-' + Analytics.scaleLevel(item, n) : '') + (isHabit && !Analytics.isAvoid(item) ? ' positive' : '') +
        (selected ? ' selected' : '') + '" data-action="pick-scale" data-val="' + n + '" aria-pressed="' + selected + '">' + n + '</button>');
    }
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><div><h3 class="card-title" id="modal-title">' + esc(item.name) + '</h3>' +
      '<div class="card-subtitle">' + esc(formatDisplayDate(state.scalePick.date)) + '</div></div>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<div class="scale-pad">' + numbers.join('') + '</div>' +
      '<div class="scale-pad-ends"><span>0 = ' + (Analytics.isAvoid(item) ? tr('avoided') : isHabit ? tr('not done') : tr('none')) + '</span><span>10 = ' + tr('maximum') + '</span></div>' +
      (isHabit && value !== 0 ? '<button type="button" class="btn btn-sm" data-action="pick-scale" data-val="">' + tr('Clear answer') + '</button>' : '') +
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
        ? tr('The values already logged ({n} days) will be converted to 3 levels: 1–3 → 1, 4–6 → 2, 7–10 → 3. The exact numbers cannot be recovered. Continue?', { n: days })
        : tr('The values already logged ({n} days) will be converted to the 0–10 scale: 1 → 2, 2 → 5, 3 → 8, a plain tick → 5. Continue?', { n: days });
      if (!window.confirm(rule)) return false;
      state.dailyLog = adapter.queueLogChanges(byDate).dailyLog;
      rebuildMaps();
    }
    items.forEach(function (item) { item.input_type = newType; });
    return true;
  }

  function renderModal() {
    var rootEl = document.getElementById('modal-root');
    if (!rootEl) return;
    if (!rootEl.firstChild) state.modalFrom = focusSelector(document.activeElement);
    if (state.restoring) {
      renderRestoreChoice(rootEl);
      return;
    }
    if (state.resetting) {
      renderResetChoice(rootEl);
      return;
    }
    if (state.exporting) {
      renderExport(rootEl);
      return;
    }
    if (state.locking) {
      renderLock(rootEl);
      return;
    }
    if (state.scalePick) {
      renderScalePad(rootEl);
      return;
    }
    if (state.itemMenu) {
      renderItemMenu(rootEl);
      return;
    }
    if (!state.modalItem) {
      rootEl.innerHTML = '';
      return;
    }
    var m = state.modalItem;
    var hasChildren = state.configItems.some(function (v) { return v.parent_id && v.parent_id === m.item_id; });
    var parentCandidates = hasChildren ? [] : state.configItems.filter(function (v) {
      return v.block === 'symptoms' && !v.parent_id && v.item_id !== m.item_id && (v.active || v.item_id === m.parent_id);
    });
    // Screen time, items with details and those already logged cannot change block: their values would not fit.
    var lockBlock = m.item_id === 'met_screen' || hasChildren || (!m.isNew && itemHasData(m.item_id));

    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + (m.isNew ? tr('New item') : tr('Edit item')) + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<form id="item-modal-form">' +
      '<div class="form-field"><label for="m-name">' + tr('Name') + '</label><input type="text" class="text-input" id="m-name" required maxlength="80" value="' + esc(m.name) + '" /></div>' +
      '<fieldset class="form-field segmented"' + (lockBlock ? ' disabled' : '') + '><legend>' + tr('What is it?') + '</legend><div>' +
      [['habits', tr('Habit')], ['symptoms', tr('Symptom')], ['metrics', tr('Number')]].map(function (b) {
        return '<label><input type="radio" name="m-block" value="' + b[0] + '"' + (m.block === b[0] ? ' checked' : '') + ' /><span>' + b[1] + '</span></label>';
      }).join('') + '</div><small id="m-block-hint"></small></fieldset>' +
      '<fieldset class="form-field segmented two"><legend>' + tr('What is the aim?') + '</legend><div>' +
      [['do', tr('To do')], ['avoid', tr('To avoid')]].map(function (a) {
        return '<label><input type="radio" name="m-aim" id="m-aim-' + a[0] + '" value="' + a[0] + '"' + ((a[0] === 'avoid') === Analytics.isAvoid(m) ? ' checked' : '') + ' /><span>' + a[1] + '</span></label>';
      }).join('') + '</div><small id="m-aim-hint"></small></fieldset>' +
      '<div class="form-field"><label for="m-goal"></label><select class="select-input" id="m-goal">' + goalOptions(Analytics.isAvoid(m), m.weekly_goal) + '</select></div>' +
      '<div class="form-field"><label for="m-limit">' + tr('Goal for each day (optional)') + '</label><div class="limit-row"><select class="select-input" id="m-limit">' +
      options([['', tr('No goal')], ['least', tr('At least')], ['most', tr('At most')]], !Analytics.dailyGoal(m) ? '' : Analytics.dailyGoal(m).atLeast ? 'least' : 'most') + '</select>' +
      '<input type="text" inputmode="decimal" autocomplete="off" class="text-input" id="m-limit-value" aria-label="' + tr('Goal for each day (optional)') + '" placeholder="' + (m.item_id === 'met_screen' ? tr('hours') : '0') + '" value="' + esc(!Analytics.dailyGoal(m) ? '' : m.item_id === 'met_screen' ? formatClock(m.daily_goal) : formatHoursValue(m.daily_goal)) + '" /></div></div>' +
      '<div class="form-field"><label for="m-parent">' + tr('Detail of') + '</label><select class="select-input" id="m-parent">' +
      options([['', tr('None: a symptom of its own')]].concat(parentCandidates.map(function (p) { return [esc(p.item_id), p.name]; })), m.parent_id) +
      '</select></div>' +
      '<details class="more-options"><summary>' + tr('More options') + '</summary>' +
      '<div class="form-field"><label for="m-type">' + tr('How you log it') + '</label><select class="select-input" id="m-type">' +
      options([
        ['boolean', tr('Tick (yes / no)')], ['scale_0_3', tr('Intensity scale (0–3)')],
        ['scale_0_10', tr('Intensity scale (0–10)')], ['number', tr('Number (hours, amount)')]
      ], m.input_type) + '</select></div>' +
      '<div class="form-field"><label for="m-group">' + tr('Shown under') + '</label><select class="select-input" id="m-group"></select></div>' +
      '</details>' +
      '<div class="toolbar-group modal-actions">' +
      (!m.isNew ? '<button type="button" class="btn btn-danger" data-action="delete-item" data-id="' + esc(m.item_id) + '">' + tr('Delete') + '</button>' : '') +
      '<button type="button" class="btn" data-action="close-modal">' + tr('Cancel') + '</button>' +
      '<button type="submit" class="btn btn-primary">' + tr('Save') + '</button>' +
      '</div>' +
      '</form>' +
      '</div></div>';
    updateModalFields();
    if (m.isNew || !isPhone()) document.getElementById('m-name').focus();
  }

  /* ================= EXPORT ================= */

  /** `content`: a text, or the bytes of a file. */
  function downloadFile(filename, content, mimeType) {
    if (phone) {
      // The app asks where to save and answers with TrackerPage.saved().
      var isText = typeof content === 'string';
      phone.saveFile(filename, mimeType, isText ? content : Exports.base64(content), !isText);
      return;
    }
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

  var EXPORT_TYPES = {
    picture: ['png', 'image/png'],
    sheet: ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    csv: ['csv', 'text/csv']
  };

  /** `format`: report, picture, sheet or csv. `chart`: the id of one chart, or nothing for all of them. */
  function openExport(format, period, chart) {
    state.exporting = Object.assign({ symptoms: true, notes: true }, state.exportChoices, {
      format: format, period: period, chart: chart || 'all', hidden: state.statsIncludeHidden, from: '', to: '', file: null, url: '', done: ''
    });
    renderModal();
  }

  /** What the choices of the dialog mean: the days, and how the charts look. */
  function exportWhat() {
    var x = state.exporting;
    var range = x.period === 'custom' && x.from && x.to
      ? Analytics.customDateRange(x.from, x.to)
      : Analytics.resolveDateRange(x.period, state.today, state.gridMonthYM, Object.keys(Object.assign({}, state.coreMap, state.logMap)));
    var dates = range.dates.filter(function (d) { return d <= state.today; });
    var isOne = x.format === 'picture' && x.chart !== 'all';
    return {
      dates: dates,
      period: dates.length > 0 ? Analytics.customDateRange(dates[0], dates[dates.length - 1]).label : range.label,
      today: state.today,
      configItems: state.configItems, coreMap: state.coreMap, logMap: state.logMap,
      includeHidden: x.hidden,
      symptoms: isOne || x.symptoms,
      notes: x.notes,
      compact: isPhone(),
      mode: state.moodChartMode,
      highlight: isOne && state.highlightId ? getItemById(state.highlightId) : null,
      focus: getFocusSymptom(),
      wholeYears: isOne
    };
  }

  /** "Umore più alto" → umore-piu-alto */
  function fileWords(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';
  }

  function exportName(what, extension) {
    var x = state.exporting;
    var first = what.dates[0];
    var last = what.dates[what.dates.length - 1];
    var one = x.format === 'picture' && x.chart !== 'all' ? '-' + fileWords(x.title) : '';
    return 'habit-tracker' + (state.demo ? '-demo' : '') + one +
      (/^year:/.test(x.chart) && one ? '' : '_' + first + (last === first ? '' : '_' + last)) + (extension ? '.' + extension : '');
  }

  /** Whether this browser can hand a file of this kind to other apps. The Android app always can. */
  function canShare(format) {
    if (!EXPORT_TYPES[format]) return false;
    if (phone) return Boolean(phone.shareFile);
    if (state.mode === 'gas' || !navigator.canShare) return false; // not from inside a page of Google
    try {
      return navigator.canShare({ files: [new File(['x'], 'x.' + EXPORT_TYPES[format][0], { type: EXPORT_TYPES[format][1] })] });
    } catch (e) {
      return false;
    }
  }

  function renderExport(rootEl) {
    var x = state.exporting;
    var active = document.activeElement;
    var wasIn = active && rootEl.contains(active) ? (active.id ? '#' + CSS.escape(active.id) : active.getAttribute('data-format') ? '[data-format="' + active.getAttribute('data-format') + '"]' : '') : '';
    var scrolled = rootEl.querySelector('.export-body') ? rootEl.querySelector('.export-body').scrollTop : 0;

    var formats = [
      ['report', tr('Report'), 'PDF', tr('Charts and tables, to print or show to someone')],
      ['picture', tr('Picture'), 'PNG', tr('One chart or all of them, to send')],
      ['sheet', tr('Spreadsheet'), 'Excel', tr('Every day in a table, also for Google Sheets')],
      ['csv', tr('Raw data'), 'CSV', tr('For other programs')]
    ];
    var what = exportWhat();
    var hasDays = what.dates.some(function (d) { return state.coreMap[d] || state.logMap[d]; });
    var list = x.format === 'picture' ? Exporter.charts(Object.assign({}, what, { symptoms: true, wholeYears: true })) : [];
    if (x.chart !== 'all' && x.format === 'picture' && !list.some(function (c) { return c.id === x.chart; })) {
      if (list.length === 0) hasDays = false;
      else {
        x.chart = 'all';
        what = exportWhat();
      }
    }
    var isOne = x.format === 'picture' && x.chart !== 'all';
    var isYear = isOne && /^year:/.test(x.chart);

    function tick(name, label, note) {
      return '<label class="export-tick"><input type="checkbox" data-export="' + name + '" id="export-' + name + '"' + (x[name] ? ' checked' : '') + ' /><span>' + label + (note ? '<small>' + note + '</small>' : '') + '</span></label>';
    }
    var ticks = isOne ? '' :
      (state.configItems.some(function (v) { return v.block === 'symptoms' && (v.active || itemHasData(v.item_id)); }) ? tick('symptoms', tr('Symptoms')) : '') +
      (x.format !== 'picture' && Analytics.findNotes(state.dailyCore, '').length > 0 ? tick('notes', tr('Notes'), tr('What you wrote, word for word')) : '') +
      (state.configItems.some(function (v) { return !v.active; }) ? tick('hidden', tr('Hidden items')) : '');

    var count = !hasDays ? 0 : what.dates.filter(function (d) { return state.coreMap[d] || state.logMap[d]; }).length;
    var about = !hasDays ? tr('Nothing logged in this period.')
      : x.format === 'report' ? tr('A window for printing opens: to get a file, choose “Save as PDF” there.')
      : x.format === 'sheet' ? trn(count, '{n} day. Four sheets: days, items, months and a guide to the numbers.', '{n} days. Four sheets: days, items, months and a guide to the numbers.')
      : x.format === 'csv' ? trn(count, '{n} day, one line each. To open it in Excel, choose the spreadsheet.', '{n} days, one line each. To open them in Excel, choose the spreadsheet.')
      : '';

    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card export-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header keep-row"><h3 class="card-title" id="modal-title">' + tr('Export') + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<div class="export-body">' +
      '<div class="export-formats" role="group" aria-label="' + tr('Format') + '">' + formats.map(function (f) {
        return '<button type="button" class="export-format" data-action="export-format" data-format="' + f[0] + '" aria-pressed="' + (x.format === f[0]) + '"><strong>' + f[1] + ' <span>' + f[2] + '</span></strong><small>' + f[3] + '</small></button>';
      }).join('') + '</div>' +
      (list.length > 0
        ? '<div class="form-field"><label for="export-chart">' + tr('Chart') + '</label><select class="select-input" id="export-chart" data-export="chart">' +
          options([['all', tr('All together')]].concat(list.map(function (c) { return [esc(c.id), c.title]; })), x.chart) + '</select></div>'
        : '') +
      (isYear ? '' :
        '<div class="form-field"><label for="export-period">' + tr('Period') + '</label><select class="select-input" id="export-period" data-export="period">' +
        options([
          ['7d', tr('Last 7 days')], ['month', capitalize(monthYear(state.gridMonthYM))], ['30d', tr('Last 30 days')], ['90d', tr('Last 90 days')],
          ['year', tr('This year')], ['all', tr('All history')], ['custom', tr('From one day to another…')]
        ], x.period) + '</select></div>' +
        (x.period === 'custom'
          ? '<div class="export-dates">' + [['from', tr('From')], ['to', tr('To')]].map(function (d) {
              return '<div class="form-field"><label for="export-' + d[0] + '">' + d[1] + '</label><input type="date" class="text-input" id="export-' + d[0] + '" data-export="' + d[0] + '" max="' + state.today + '" value="' + esc(x[d[0]]) + '" /></div>';
            }).join('') + '</div>'
          : '')) +
      (ticks ? '<div class="export-ticks" role="group" aria-label="' + tr('Include') + '"><strong>' + tr('Include') + '</strong>' + ticks + '</div>' : '') +
      (x.format === 'picture' && hasDays ? '<div class="export-preview" id="export-preview"><span>' + tr('Drawing…') + '</span></div>' : '') +
      (about ? '<p class="card-subtitle">' + about + '</p>' : '') +
      '</div>' +
      '<div class="export-foot"><div class="card-subtitle" id="export-done" role="status">' + esc(x.done) + '</div><div class="toolbar-group modal-actions">' +
      (canShare(x.format) ? '<button type="button" class="btn" data-action="export-share"' + (hasDays && x.format !== 'picture' ? '' : ' disabled') + '>' + tr('Send') + '</button>' : '') +
      '<button type="button" class="btn btn-solid" data-action="export-save"' + (hasDays && x.format !== 'picture' ? '' : ' disabled') + '>' +
      (x.format === 'report' ? tr('Print or save as PDF') : tr('Save')) + '</button>' +
      '</div></div></div></div>';

    rootEl.querySelector('.export-body').scrollTop = scrolled;
    (wasIn && rootEl.querySelector(wasIn) || rootEl.querySelector('[data-format="' + x.format + '"]')).focus({ preventScroll: true });
    if (x.format === 'picture' && hasDays) drawPicture(what);
  }

  /** Made before it is asked for: a browser lets a page send a file only right after a tap. */
  function drawPicture(what) {
    var x = state.exporting;
    var turn = x.turn = (x.turn || 0) + 1;
    var isStill = function () { return state.exporting === x && x.turn === turn; };
    x.file = null;
    setTimeout(function () {
      if (!isStill()) return;
      var list = Exporter.charts(what).filter(function (c) { return x.chart === 'all' || c.id === x.chart; });
      x.title = list.length > 0 ? list[0].title : '';
      var picture = list.length > 0 ? Exporter.poster(list, what.period, what.compact) : null;
      (picture ? Exporter.toPng(picture) : Promise.reject(new Error('Nothing to draw'))).then(function (blob) {
        return blob.arrayBuffer().then(function (buffer) {
          if (!isStill()) return;
          x.file = new Uint8Array(buffer);
          if (x.url) URL.revokeObjectURL(x.url);
          x.url = URL.createObjectURL(blob);
          document.getElementById('export-preview').innerHTML = '<img src="' + x.url + '" alt="' + esc(list.map(function (c) { return c.title; }).join(', ')) + '" />';
          Array.prototype.forEach.call(document.querySelectorAll('.export-foot button'), function (b) { b.disabled = false; });
        });
      }).catch(function () {
        if (isStill()) document.getElementById('export-preview').innerHTML = '<span>' + (picture ? tr('The picture could not be made.') : tr('More data is needed to draw a chart.')) + '</span>';
      });
    }, 30);
  }

  function setExport(name, value) {
    var x = state.exporting;
    if (name === 'period' && value === 'custom') {
      var before = exportWhat().dates;
      x.from = before[0] || state.today;
      x.to = before[before.length - 1] || state.today;
    }
    x[name] = value;
    x.done = '';
    state.exportChoices = { symptoms: x.symptoms, notes: x.notes };
    renderModal();
  }

  function saveExport(share) {
    var x = state.exporting;
    var what = exportWhat();
    if (x.format === 'report') {
      printReport(what, exportName(what));
      return;
    }
    var type = EXPORT_TYPES[x.format];
    var name = exportName(what, type[0]);
    var content = x.format === 'picture' ? x.file
      : x.format === 'sheet' ? Exports.toXlsx(what, what.period, state.today)
      : new TextEncoder().encode(Exports.toCsv(what));
    if (!share) {
      downloadFile(name, content, type[1]);
      if (!phone) document.getElementById('export-done').textContent = '✓ ' + tr('Downloaded: {name}', { name: name });
    } else if (phone) {
      phone.shareFile(name, type[1], Exports.base64(content));
    } else {
      navigator.share({ files: [new File([content], name, { type: type[1] })] }).catch(function (err) {
        // Closed without choosing: nothing to say. Anything else: at least the file is there.
        if (err.name !== 'AbortError') downloadFile(name, content, type[1]);
      });
    }
  }

  /** The name of the page is the one suggested for the file. */
  function printReport(what, name) {
    document.getElementById('print-report-area').innerHTML = Exporter.reportHtml(what);
    if (phone) {
      phone.print(name);
      return;
    }
    var title = document.title;
    document.title = name;
    window.addEventListener('afterprint', function () { document.title = title; }, { once: true });
    window.print();
  }

  /** Under a chart: opens the export with that chart ready. */
  function exportButton(chart) {
    return '<button type="button" class="chart-export" data-action="export-chart" data-chart="' + esc(chart) + '" title="' + tr('Save or send this chart') + '" aria-label="' + tr('Save or send this chart') + '">' + EXPORT_ICON + '</button>';
  }

  var EXPORT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M8 7.5L12 3.5l4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';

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
    updateTour();
    tellLogged();

    var grid = document.querySelector('.grid-scroll-shell');
    if (grid) {
      if (grid.getAttribute('data-month') === oldMonth) {
        grid.scrollLeft = oldLeft;
        grid.scrollTop = oldTop;
      } else {
        var todayHead = grid.querySelector('th.today-col');
        var sticky = grid.querySelector('th.grid-sticky-col');
        grid.scrollLeft = todayHead
          ? todayHead.offsetLeft + todayHead.offsetWidth * (sticky ? 2 : 1) - grid.clientWidth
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
      rootEl.innerHTML = '<div class="card">' + tr('Loading…') + '</div>';
      return;
    }
    if (state.loadError) {
      rootEl.innerHTML =
        '<div class="card"><h2 class="card-title">' + tr('Could not read your data') + '</h2>' +
        '<p class="card-subtitle">' + esc(tr(state.loadError)) + '</p>' +
        '<button type="button" class="btn btn-primary" data-action="reload-data">' + tr('Retry') + '</button></div>';
      return;
    }
    document.body.classList.toggle('picking', Boolean(state.picker) || state.phoneStep);
    rootEl.classList.toggle('wide', ['today', 'month'].indexOf(state.activeTab) !== -1 && !state.picker);
    if (state.picker) {
      rootEl.innerHTML = state.welcome ? renderWelcome() : renderPicker();
      return;
    }
    if (state.phoneStep) {
      rootEl.innerHTML = renderPhoneStep();
      return;
    }

    if (state.activeTab === 'today') rootEl.innerHTML = renderTodayView();
    else if (state.activeTab === 'month') rootEl.innerHTML = renderMonthView();
    else if (state.activeTab === 'stats') rootEl.innerHTML = renderStatsView();
    else if (state.activeTab === 'settings') rootEl.innerHTML = renderSettingsView();
    else rootEl.innerHTML = renderListView();
  }

  function showTab(tab) {
    if (tab === 'settings' && state.activeTab !== 'settings') state.previousTab = state.activeTab;
    state.activeTab = tab;
    render();
    window.scrollTo(0, 0);
  }

  /** The back button of the phone. Returns false when there is nowhere to go back to: the app closes. */
  function goBack() {
    if (state.modalItem || state.scalePick || state.itemMenu || state.restoring || state.resetting || state.exporting || state.locking) closeModal();
    else if (state.picker && !state.picker.first) {
      state.picker = null;
      render();
    } else if (state.picker || state.phoneStep) return false;
    else if (state.tour) {
      if (state.tour.step > 0) showTourStep(state.tour.step - 1);
      else endTour(true);
    }
    else if (state.activeTab === 'settings') showTab(state.previousTab);
    else if (state.activeTab !== 'today') showTab('today');
    else return false;
    return true;
  }

  function setSleep(ymd, value) {
    setCoreFields(ymd, { sleep_hours: value, sleep_source: 'manual' });
  }

  function handleAction(action, el) {
    var ymd = state.selectedDate;
    if (action !== 'undo-fill') state.undo = null;
    var core = state.coreMap[ymd] || {};
    var dayLog = state.logMap[ymd] || {};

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
        openScalePad(cycleItem.item_id, cycleDate);
        return;
      }
      var cyclePatch = {};
      cyclePatch[cycleItem.item_id] = nextHabitValue(cycleItem, habitValue(cycleItem.item_id, cycleDate));
      // The day shown below stays the same: fixing yesterday's tick must not move the mood of today to yesterday.
      if (!prefs.tipDone && !state.demo && cyclePatch[cycleItem.item_id] === 0) { // seen them all, back to empty
        prefs.tipDone = true;
        share('tipDone', true);
        adapter.savePrefs(prefs);
      }
      setLogValues(cycleDate, cyclePatch, null);
    } else if (action === 'fill-no' || action === 'fill-yes') {
      var fill = {};
      Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false }).forEach(function (h) {
        if (habitValue(h.item_id, ymd) === 0 && (action === 'fill-no' || canFill(h))) fill[h.item_id] = action === 'fill-no' || Analytics.isAvoid(h) ? -1 : 1;
      });
      state.undo = { date: ymd, ids: Object.keys(fill) };
      if (!prefs.tipDone && !state.demo) { // whoever logs this way may never tap a box
        prefs.tipDone = true;
        share('tipDone', true);
        adapter.savePrefs(prefs);
      }
      setLogValues(ymd, fill, null);
    } else if (action === 'undo-fill') {
      var cleared = {};
      state.undo.ids.forEach(function (id) { cleared[id] = 0; });
      state.undo = null;
      setLogValues(ymd, cleared, null);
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
      var timedId = el.getAttribute('data-id');
      setCoreFields(ymd, {
        symptom_time: Analytics.withSymptomTime(core, timedId, Analytics.symptomTime(core, timedId) === mom ? '' : mom,
          symptomsOf(ymd))
      });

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
      state.reportWeekMonday = Analytics.addDays(state.reportWeekMonday, parseInt(el.getAttribute('data-delta'), 10));
      render();
    } else if (action === 'open-add-item') {
      var newSymptom = el.getAttribute('data-block') === 'symptoms';
      state.modalItem = {
        isNew: true,
        item_id: '',
        name: '',
        block: newSymptom ? 'symptoms' : 'habits',
        group: newSymptom ? '' : 'health',
        input_type: newSymptom ? 'scale_0_3' : 'boolean',
        polarity: newSymptom ? 'negative' : 'positive',
        weekly_goal: '',
        parent_id: ''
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
      var answer = {};
      answer[el.getAttribute('data-id')] = Number(el.getAttribute('data-val'));
      closeModal();
      setLogValues(ymd, answer, null);
    } else if (action === 'item-menu') {
      state.itemMenu = el.getAttribute('data-id');
      renderModal();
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
      var mId = el.getAttribute('data-id');
      var dir = parseInt(el.getAttribute('data-dir'), 10);
      var mItem = getItemById(mId);
      if (mItem) {
        // Make every order number unique, hidden items included, then swap the two.
        renumber(mItem.block);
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
      if (window.confirm(tr('Restore the names, order and items of the initial list? Logged days are kept. Items you added are hidden if they have data, deleted if never used.'))) {
        restoreInitialList();
      }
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
      if (window.confirm(tr('Stop syncing on this device? The days stay here and in Google, but no longer follow each other.'))) cloud.disconnect();
    } else if (action === 'reset-all') {
      state.resetting = true;
      renderModal();
    } else if (action === 'reset-here' || action === 'reset-everywhere') {
      resetAll(action === 'reset-everywhere');
    } else if (action === 'reset-local') {
      if (window.confirm(tr('Delete all logged days? Your item list is kept. This cannot be undone: if in doubt, download a backup first.') +
          (cloudIsOn() ? '\n\n' + tr('They are also deleted in Google and on the other synced devices.') : ''))) {
        replaceCloud({ configItems: state.configItems, dailyCore: [], dailyLog: [] }).then(function () {
          reloadFrom(adapter.resetLocalData());
          tellLogged();
        }).catch(notDeleted);
      }
    }
  }

  var commitTyping = null; // see setupListeners
  var lastTyped = 0;

  /** In the Android app, pulling the page down from the top asks at once for what is new. In a browser it reloads the page. */
  function setupPull() {
    var ENOUGH = 70;
    var mark = document.createElement('div');
    var from = null;
    var pulled = 0;
    var working = false;
    mark.className = 'pull-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v4.5h-4.5"/></svg>';
    document.body.appendChild(mark);

    function place(y) {
      mark.style.transform = 'translate(-50%, ' + y + 'px) rotate(' + y * 3 + 'deg)';
      mark.style.opacity = Math.min(1, y / ENOUGH);
    }

    function canPull(e) {
      if (working || e.touches.length !== 1 || window.scrollY > 0 || state.picker || document.querySelector('.modal-card')) return false;
      for (var el = e.target; el && el !== document.body; el = el.parentElement) {
        if (el.scrollTop > 0) return false; // a list that scrolls by itself
      }
      return true;
    }

    document.addEventListener('touchstart', function (e) {
      from = canPull(e) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      pulled = 0;
    }, { passive: true });

    document.addEventListener('touchmove', function (e) {
      if (!from) return;
      var dx = Math.abs(e.touches[0].clientX - from.x);
      var dy = e.touches[0].clientY - from.y;
      if (!pulled && (dy < -4 || dx > Math.max(dy, 8))) from = null; // scrolling down, or sideways
      if (!from || dy < 8) return;
      if (e.cancelable) e.preventDefault();
      pulled = Math.min(110, dy / 2);
      mark.classList.add('moving');
      place(pulled);
    }, { passive: false });

    function release() {
      if (!from) return;
      from = null;
      mark.classList.remove('moving');
      if (pulled < ENOUGH) return place(0);
      working = true;
      place(ENOUGH);
      mark.classList.add('working');
      if (phone.refresh) phone.refresh(); // sleep, steps and the rest: they arrive with TrackerPage.resume()
      Promise.all([cloudIsOn() ? cloud.sync() : null, new Promise(function (r) { setTimeout(r, 700); })]).then(function () {
        working = false;
        mark.classList.remove('working');
        place(0);
      });
    }

    document.addEventListener('touchend', release);
    document.addEventListener('touchcancel', function () {
      pulled = 0;
      release();
    });
  }

  function setupListeners() {
    // Phone rotated or window resized: charts must be redrawn at the other size.
    phoneQuery.addEventListener('change', render);
    darkQuery.addEventListener('change', function () { applyTheme(prefs.theme); });

    document.addEventListener('click', function (e) {
      var navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        showTab(navBtn.getAttribute('data-nav'));
        return;
      }

      if (e.target.id === 'sync-status-btn' && state.syncStatus === 'error') {
        if (state.syncError) window.alert(tr(state.syncError));
        adapter.flush();
        return;
      }
      if (e.target.id === 'sync-status-btn' && state.demo) {
        leaveDemo();
        return;
      }
      if (e.target.id === 'sync-status-btn' && cloudIsOn()) {
        if (!cloudAsks()) cloud.sync();
        else if (cloud.status().problem.code === 'signin') connectCloud();
        else showTab('settings');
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
      if (!state.modalItem && !state.scalePick && !state.itemMenu && !state.restoring && !state.resetting && !state.exporting) return;
      if (e.key === 'Escape') {
        closeModal();
      } else if (e.key === 'Tab') {
        // Focus stays inside the dialog while it is open.
        var items = Array.prototype.filter.call(
          document.querySelectorAll('.modal-card button, .modal-card input, .modal-card select, .modal-card summary'),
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
      lastTyped = Date.now();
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
      el.removeAttribute('data-draft');
      var error = el.closest('.metric-box').querySelector('.field-error');
      if (error) error.remove();
      var ymd = state.selectedDate;
      var isMetric = el.hasAttribute('data-metric-id');
      var max = el.id === 'sleep-input' ? 14 : el.id === 'screen-input' ? 16 : 100000;
      var val = Analytics.parseHours(el.value);
      if (Number.isNaN(val) || val > max) {
        el.setAttribute('aria-invalid', 'true');
        el.closest('.stepper-row').insertAdjacentHTML('afterend', '<small class="field-error" role="alert">' +
          (isMetric ? tr('Enter a number, for example 3 or 2.5') : tr('Enter hours, for example 7.5 or 7:30 (maximum {max})', { max: max })) + '</small>');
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
      el.value = isMetric ? formatHoursValue(val) : formatClock(val);
      var box = el.closest('.metric-box');
      Array.prototype.forEach.call(box.querySelectorAll('.qchip'), function (chip) {
        var on = val !== '' && Number(chip.getAttribute('data-val')) === val;
        chip.classList.toggle('active', on);
        chip.setAttribute('aria-pressed', on);
      });
      var label = box.querySelector('.metric-label');
      var pill = label.querySelector('.auto-pill');
      if (pill) pill.remove();
      var field = fieldOfInput(el);
      label.insertAdjacentHTML('beforeend', autoPill(state.coreMap[ymd], state.logMap[ymd] || {}, field));
      var item = getItemById(isMetric ? el.getAttribute('data-metric-id') : 'met_screen');
      var note = box.querySelector('.goal-note');
      if (note) note.outerHTML = goalNote(item, isMetric && !(val > 0) ? '' : val);
    }

    /** Leaving the app does not leave the field, and the page may never come back. */
    commitTyping = function () {
      var el = document.activeElement;
      if (el && el.classList.contains('stepper-input') && (el.value !== el.defaultValue || el.hasAttribute('data-draft'))) commitNumber(el);
    };

    document.addEventListener('focusout', function (e) {
      if (e.target.isConnected && e.target.hasAttribute('data-draft')) commitNumber(e.target);
    });

    // Coming back from the choice of a file redraws the page, and the event of a removed field stops there.
    document.addEventListener('click', function (e) {
      if (e.target.type !== 'file') return;
      e.target.onchange = function (chosen) {
        if (!chosen.target.isConnected) onChange(chosen);
      };
    });

    document.addEventListener('change', onChange);

    function onChange(e) {
      var id = e.target.id;
      if (e.target.hasAttribute('data-export')) {
        // Empty while a date is being written.
        if (e.target.type !== 'date' || e.target.value) setExport(e.target.getAttribute('data-export'), e.target.type === 'checkbox' ? e.target.checked : e.target.value);
      } else if (id === 'sleep-input' || id === 'screen-input' || e.target.hasAttribute('data-metric-id')) {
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

        adapter.savePrefs(prefs);
      } else if (id === 'pref-theme') {
        applyTheme(e.target.value);
        adapter.savePrefs(prefs);
      } else if (id === 'pref-language') {
        chooseLanguage(e.target.value);
      } else if (id === 'pref-reminder' || id === 'pref-reminder-time') {
        // Choosing a time also turns it on: nobody picks one for a reminder they do not want.
        if (id === 'pref-reminder-time') document.getElementById('pref-reminder').checked = true;
        var rings = document.getElementById('pref-reminder').checked;
        var ringsAt = document.getElementById('pref-reminder-time').value || '21:30';
        setReminder(rings, ringsAt);
        render();
      } else if (id === 'lock-show') {
        ['lock-password', 'lock-again'].forEach(function (name) {
          var field = document.getElementById(name);
          if (field) field.type = e.target.checked ? 'text' : 'password';
        });
      } else if (id === 'pref-lock') {
        phone.setLock(e.target.checked); // it asks to unlock first, then tells how it went with resume()
      } else if (id === 'pref-updates') {
        phone.tellUpdates(e.target.checked);
        render();
      } else if (e.target.name === 'm-aim') {
        document.getElementById('m-goal').value = ''; // three times to reach are not three times to allow
        updateModalFields();
      } else if (id === 'm-type' || id === 'm-limit') {
        updateModalFields();
        if (id === 'm-limit' && e.target.value) document.getElementById('m-limit-value').focus();
      } else if (id === 'm-parent') {
        if (e.target.value) document.getElementById('m-type').value = 'boolean';
        updateModalFields();
      } else if (e.target.name === 'm-block') {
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
        share('diary', e.target.value);
      } else if (id === 'import-diary-input' && e.target.files && e.target.files[0]) {
        importTimeDiary(e.target.files[0], state.diaryWhat);
        e.target.value = '';
      }
    }

    document.addEventListener('submit', function (e) {
      if (e.target.hasAttribute('data-pick-form')) {
        e.preventDefault();
        addPick(e.target);
        return;
      }
      if (e.target.hasAttribute('data-detail-form')) {
        e.preventDefault();
        addDetail(e.target);
        return;
      }
      if (e.target.id === 'lock-form') {
        e.preventDefault();
        submitLock();
        return;
      }
      if (e.target.id !== 'item-modal-form') return;
      e.preventDefault();
      var name = document.getElementById('m-name').value.trim();
      if (!name) return;
      var block = modalBlock();
      var group = document.getElementById('m-group').value;
      var type = document.getElementById('m-type').value;
      var limit = block === 'metrics' && type === 'number' ? document.getElementById('m-limit').value : '';
      var limitValue = limit ? Analytics.parseHours(document.getElementById('m-limit-value').value) : '';
      if (limit && !(limitValue > 0)) {
        document.getElementById('m-limit-value').setAttribute('aria-invalid', 'true');
        document.getElementById('m-limit-value').focus();
        return;
      }
      // For a habit: something to do or to avoid. For a number with a goal: at least or at most.
      var polarity = block === 'habits' ? (modalAvoid() ? 'negative' : 'positive') : limit === 'least' ? 'positive' : 'negative';
      var obRaw = block === 'habits' ? document.getElementById('m-goal').value : '';
      var goal = obRaw ? Number(obRaw) : '';
      var parentId = block === 'symptoms' ? document.getElementById('m-parent').value : '';

      if (state.modalItem.isNew) {
        state.configItems.push(Object.assign(newItem(block, name), {
          group: group,
          input_type: type,
          weekly_goal: goal,
          daily_goal: limitValue,
          polarity: polarity,
          parent_id: parentId
        }));
      } else {
        var existing = getItemById(state.modalItem.item_id);
        if (existing) {
          if (!changeInputType([existing], type)) return;
          existing.name = name;
          if (existing.block === block && existing.polarity && block !== 'habits' && !limit) polarity = existing.polarity;
          existing.block = block;
          existing.group = group;
          existing.input_type = type;
          existing.polarity = polarity;
          existing.weekly_goal = goal;
          existing.daily_goal = limitValue;
          existing.parent_id = parentId;
        }
      }
      renumber(block);

      closeModal();
      adapter.saveConfigItems(state.configItems);
      render();
    });
  }

  function leaveDemo() {
    if (!state.demo) return;
    delete prefs.tourStep;
    adapter.savePrefs(prefs);
    reloadFrom(adapter.stopDemo());
    maybeStartPicker();
    render();
    updateSyncBadge();
  }

  function restoreBackup(file) {
    file.text().then(function (text) {
      var parsed;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        throw new Error('This file is not a tracker backup.');
      }
      if (!root.TrackerLock.isLocked(parsed)) return restoreParsed(parsed);
      state.locking = { file: parsed };
      renderModal();
      return null;
    }).catch(restoreFailed);
  }

  function restoreParsed(parsed) {
    return Promise.resolve().then(function () {
      var backup = Analytics.normalizeBackup(parsed);
      if (!backup.ok) throw new Error(backup.error);
      leaveDemo();
      var current = Object.keys(Object.assign({}, state.coreMap, state.logMap)).length;
      if (current > 0) {
        state.restoring = { data: backup.data, days: backup.days, current: current };
        renderModal();
        return null;
      }
      if (!window.confirm(tr('The backup contains {days} days and {items} items. Restore it?', {
        days: backup.days, items: backup.data.configItems.length
      }))) return null;
      return putBackup(backup.data, true);
    });
  }

  function backupText() {
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      configItems: state.configItems,
      dailyCore: state.dailyCore,
      dailyLog: state.dailyLog
    }, null, 2);
  }

  /** The password of a backup: a new one or, with `state.locking.file`, the one of the file to restore. */
  function renderLock(rootEl) {
    var isNew = !state.locking.file;
    function field(id, label, name) {
      return '<div class="form-field"><label for="' + id + '">' + label + '</label><input type="password" class="text-input" id="' + id + '" required' + (isNew ? ' minlength="8"' : '') + ' maxlength="200" autocomplete="' + name + '" autocapitalize="off" spellcheck="false" /></div>';
    }
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + (isNew ? tr('Backup with a password') : tr('This backup has a password')) + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<form id="lock-form" novalidate>' +
      field('lock-password', isNew ? tr('Password, at least 8 characters') : tr('Password'), isNew ? 'new-password' : 'current-password') +
      (isNew ? field('lock-again', tr('Once more'), 'new-password') : '') +
      '<label class="export-tick"><input type="checkbox" id="lock-show" /><span>' + tr('Show it') + '</span></label>' +
      (isNew ? '<div class="setting-warn">' + tr('If you forget it, nobody can open the file any more, and there is no way to get it back. Write it down somewhere safe.') + '</div>' : '') +
      '<div class="lock-problem" id="lock-problem" role="alert"></div>' +
      '<div class="toolbar-group modal-actions"><button type="submit" class="btn btn-solid" id="lock-go">' + (isNew ? tr('Download backup') : tr('Open')) + '</button></div>' +
      '</form></div></div>';
    document.getElementById('lock-password').focus();
  }

  function submitLock() {
    var asked = state.locking;
    var password = document.getElementById('lock-password').value;
    var problem = document.getElementById('lock-problem');
    var go = document.getElementById('lock-go');
    if (go.disabled) return;
    problem.textContent = '';
    if (!asked.file && password.length < 8) problem.textContent = tr('At least 8 characters.');
    else if (!asked.file && password !== document.getElementById('lock-again').value) problem.textContent = tr('The two passwords are different.');
    else if (!password) problem.textContent = tr('Write the password.');
    if (problem.textContent) return;
    var isDone = false;
    go.disabled = true; // it takes a moment on purpose
    (asked.file ? root.TrackerLock.unlock(asked.file, password) : root.TrackerLock.lock(backupText(), password)).then(function (text) {
      if (state.locking !== asked) return null; // closed in the meantime
      isDone = true;
      closeModal();
      if (asked.file) return restoreParsed(JSON.parse(text));
      if (!phone) markBackup();
      downloadFile('tracker_backup_' + state.today + '_' + tr('password') + '.json', text, 'application/json');
      render();
      return null;
    }).catch(function (err) {
      if (state.locking !== asked) return isDone ? restoreFailed(err) : null;
      problem.textContent = tr(err.message);
      go.disabled = false;
      document.getElementById('lock-password').select();
    });
  }

  /** `isCopy`: what is here is now the same as the file. */
  function putBackup(backup, isCopy) {
    return adapter.importBackup(backup).then(function (data) {
      state.picker = null;
      prefs.setupDone = true;
      if (isCopy) markBackup();
      else adapter.savePrefs(prefs);
      reloadFrom(data);
      tellLogged();
      updateSyncBadge();
      window.alert(tr('Backup restored.'));
    });
  }

  function restoreFailed(err) {
    window.alert(tr('Restore failed:') + ' ' + tr(err.message));
  }

  function finishRestore(together) {
    var backup = state.restoring.data;
    closeModal();
    var here = Analytics.normalizeBackup({ configItems: state.configItems, dailyCore: state.dailyCore, dailyLog: state.dailyLog });
    (together ? Promise.resolve() : replaceCloud(backup)).then(function () {
      return putBackup(together && here.ok ? Analytics.mergeBackups(here.data, backup) : backup, !together);
    }).catch(function (err) {
      if (err.code === undefined) restoreFailed(err);
      else notDeleted(err);
    });
  }

  function importSleep(files) {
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
        window.alert(tr(firstError || 'No nights of sleep found.'));
        return;
      }
      leaveDemo();
      var overwritten = entries.filter(function (en) {
        var c = state.coreMap[en.date];
        return c && Analytics.hasValue(c.sleep_hours) && Number(c.sleep_hours) !== en.sleep_hours;
      }).length;
      if (!window.confirm(tr('Found {n} nights ({from} → {to}).', { n: entries.length, from: entries[0].date, to: entries[entries.length - 1].date }) +
          (overwritten > 0 ? ' ' + tr('For {n} of them the existing value will be replaced.', { n: overwritten }) : '') + ' ' + tr('Import?'))) return;
      reloadFrom(adapter.importSleepEntries(entries));
    });
  }

  /** Daily totals of the Online Time Diary extension, as PC screen time. Typed values stay. */
  function importTimeDiary(file, what) {
    leaveDemo();
    var screenCfg = getItemById('met_screen');
    if (!screenCfg || !screenCfg.active) {
      window.alert(screenCfg
        ? tr('The item {name} is hidden. Show it again in Items, then import.', { name: screenCfg.name })
        : tr('There is no Screen time item: add it from the suggestions in Items, then import.'));
      return;
    }
    file.text().then(function (text) {
      var parsed = Analytics.parseTimeDiaryBackup(text, what);
      if (parsed.error) {
        window.alert(tr(parsed.error));
        return;
      }
      var c = Analytics.countScreenImport(parsed.entries, state.coreMap);
      if (!window.confirm(tr('Found {n} days ({from} → {to}).', { n: c.days, from: c.first, to: c.last }) + ' ' +
          tr('{n} will change.', { n: c.changed }) +
          (c.kept > 0 ? ' ' + tr('{n} keep the value you typed.', { n: c.kept }) : '') + ' ' + tr('Import?'))) return;
      var byDate = {};
      parsed.entries.forEach(function (en) { byDate[en.date] = { screen_pc: en.hours }; });
      reloadFrom(adapter.queueAutoValues(byDate));
    }).catch(function (err) {
      window.alert(tr('Import failed:') + ' ' + tr(err.message));
    });
  }

  /** Updates "today": the app can stay open past midnight. */
  function refreshToday(isBack) {
    var now = Analytics.todayYMD();
    if (now === state.today) return;
    var typing = document.activeElement;
    if (typing && typing.closest('#app-root') && /^(INPUT|TEXTAREA)$/.test(typing.tagName)) {
      if (!isBack) return; // still writing at midnight: the day changes once done
      typing.blur(); // saves it, on the day it was written for
    }
    if (state.selectedDate === state.today) {
      state.selectedDate = now;
      state.weekAnchorDate = now;
    }
    if (state.gridMonthYM === state.today.slice(0, 7)) state.gridMonthYM = now.slice(0, 7);
    if (state.reportWeekMonday === Analytics.getWeekMonday(state.today)) {
      state.reportWeekMonday = Analytics.getWeekMonday(now);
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
    var missing = Analytics.phoneItemsToAdd(phoneValues, state.today, state.configItems);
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
    var byDate = Analytics.parsePhoneValues(phoneValues, state.today, state.configItems, state.coreMap);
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

  function init() {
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
    adapter.onExternalChange(reloadFrom);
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
    });
    window.addEventListener('resize', function () {
      // The keyboard of a phone also resizes the page: whoever is typing there must not lose the field.
      if (state.loading || state.picker || state.phoneStep) return;
      if (state.activeTab === 'month') render();
      else if (state.activeTab === 'today' && state.shownColumns !== homeColumns()) keepDraft(render);
    });
    setInterval(function () {
      refreshToday();
      if (!state.loading && document.visibilityState === 'visible') lookForUpdate();
    }, 60000);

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
        tellLogged();
      } else {
        returnToPlace();
      }
      if (state.demo && prefs.tourStep !== undefined) startTour(Math.min(prefs.tourStep, TOUR.length - 1));
      lookForUpdate();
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
        takeFromPhone();
        lookForUpdate();
        if (I18n.language() !== before || state.activeTab === 'settings' || state.phoneStep) keepDraft(render);
      },
      cloud: function (id, code, text) {
        if (cloud) cloud.answer(id, code, text);
      },
      answers: function () {
        takeAnswers();
        if (cloud) cloud.wake();
      },
      update: onUpdate,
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
})(typeof globalThis !== 'undefined' ? globalThis : this);
