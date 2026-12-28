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
        isDragging() || // redrawn now, the item would slip from under the finger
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
