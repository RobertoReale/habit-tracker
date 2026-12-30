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

  /** After days that could not be read: what is there now, and the text as it was found. */
  function damagedText(d) {
    return tr('The days saved here could not be read.') + ' ' + (d.from === 'sync' ? tr('They are back from the last sync.')
      : d.from === 'copy' ? tr('They are back as they were when you opened the app on {date}: check the last ones.', { date: esc(formatShortDate(d.day)) })
      : tr('If you have a backup, restore it from the settings. The unreadable file is kept aside: download it before deleting it.'));
  }

  function renderDamagedBanner() {
    var d = state.demo ? null : adapter.damaged();
    if (!d || d.isSeen) return '';
    return (
      '<div class="local-banner" role="alert"><div><strong>' + tr('Check your days') + '</strong> ' + damagedText(d) + '</div>' +
      '<div class="local-banner-actions">' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="damaged-save">' + tr('Download the unreadable file') + '</button>' +
      '<button type="button" class="btn btn-sm" data-action="damaged-hide">' + tr('Close') + '</button>' +
      '</div></div>'
    );
  }

  /** It stays there until it is deleted on purpose. */
  function renderDamagedRow() {
    var d = state.demo ? null : adapter.damaged();
    return !d ? '' : settingRow(tr('Unreadable file'), damagedText(d),
      '<div class="toolbar-group"><button type="button" class="btn btn-sm" data-action="damaged-save">' + tr('Download') + '</button>' +
      '<button type="button" class="btn btn-sm btn-danger" data-action="damaged-delete">' + tr('Delete') + '</button></div>');
  }

  var BACKUP_EVERY = 14;
  var DAYS_FOR_STATS = 3;

  /** Local version only: a browser clean-up deletes the data, so after two weeks of days it asks for a copy. */
  function renderBackupBanner() {
    var damaged = renderDamagedBanner();
    if (damaged) return damaged;
    var update = renderUpdateBanner();
    if (update) return update; // one at a time
    if (!cloudIsOn()) {
      var last = prefs.lastBackup || '';
      var since = (prefs.backupLater || '') > last ? prefs.backupLater : last;
      if (Analytics.countCheckinsAfter(since, state.coreMap, state.logMap) >= BACKUP_EVERY) {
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
    }
    return renderPulseBanner();
  }

  /** The days saved so far are now in a file. */
  function markBackup() {
    if (state.demo) return;
    prefs.lastBackup = state.today;
    adapter.savePrefs(prefs);
  }
