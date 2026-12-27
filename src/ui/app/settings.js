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
      renderDamagedRow() +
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
