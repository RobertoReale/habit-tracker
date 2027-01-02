  /* ================= SETTINGS THAT FOLLOW THE USER ================= */

  var SHARED_KEY = 'tracker_shared_settings_v1';
  var inUse = {}; // as this page shows them: another tab may have changed the saved ones

  /**
   * The settings that are the same on all the synced devices: language, reminder, when the day ends, what to import from
   * Online Time Diary, first tip, and the texts of a list prepared before (`extras`). The colors are not here, because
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
      if (prefs.pulse) share('pulse', Analytics.mergePulseState(prefs.pulse, {}));
    }
    if (root.TRACKER_EXTRAS) share('extras', root.TRACKER_EXTRAS);
    inUse = shared();
    if (inUse.extras && inUse.extras.infoBox) { // a box of versions up to 1.12.0, also in the copy that is synced
      var extras = Object.assign({}, inUse.extras);
      delete extras.infoBox;
      share('extras', extras);
      inUse = shared();
    }
    if (prefs.pulse && !inUse.pulse) {
      share('pulse', Analytics.mergePulseState(prefs.pulse, {}));
      inUse = shared();
    }
    if (inUse.extras) useSetting('extras', inUse.extras);
    if (inUse.diary) useSetting('diary', inUse.diary);
    if ('dayEnd' in inUse) useSetting('dayEnd', inUse.dayEnd);
    if ('feedbackPrompts' in inUse) useSetting('feedbackPrompts', inUse.feedbackPrompts);
    if ('usagePing' in inUse) useSetting('usagePing', inUse.usagePing);
    if ('pulse' in inUse) useSetting('pulse', inUse.pulse);
  }

  function useSetting(name, value) {
    if (name === 'language') {
      prefs.language = value === 'auto' ? '' : I18n.pick(value, []);
      if (phone) phone.language(prefs.language);
      applyLanguage();
      localizeItems(state.configItems.concat(state.picker ? state.picker.items : []));
    } else if (name === 'diary') {
      state.diaryWhat = ['social', 'youtube', 'all'].indexOf(value) === -1 ? 'social' : value;

    } else if (name === 'dayEnd') {
      Analytics.setDayEnd(value);
      refreshToday();
      tellLogged(); // for the widget and the reminder
    } else if (name === 'tipDone') {
      prefs.tipDone = value === true;
    } else if (name === 'feedbackPrompts') {
      prefs.feedbackPrompts = value !== false;
    } else if (name === 'usagePing') {
      prefs.usagePing = value !== false;
      if (!prefs.usagePing) {
        delete prefs.usageAnonId;
        delete prefs.lastPingDay;
      }
    } else if (name === 'pulse') {
      var mergedPulse = Analytics.mergePulseState(prefs.pulse, value);
      prefs.pulse = mergedPulse;
      if (JSON.stringify(mergedPulse) !== JSON.stringify(value)) share('pulse', mergedPulse);
    } else if (name === 'reminder') {
      var rings = readTime(value);
      if (phone && rings) phone.setReminder(rings.on, rings.time);
    } else if (name === 'yesterday') {
      var asks = readTime(value);
      if (phone && phone.setYesterday && asks) phone.setYesterday(asks.on, asks.time);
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
