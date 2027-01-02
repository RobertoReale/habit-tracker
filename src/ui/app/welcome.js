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

  var IOS_SHARE_ICON = '<svg class="ios-share-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M8 7.5L12 3.5l4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';

  function renderHomeScreenTip(inSettings) {
    if (!isSafariTab()) return '';
    var lead = inSettings
      ? tr('Add this page to the Home Screen.')
      : tr('On iPhone and iPad, first add this page to the Home Screen.');
    var copyNote = inSettings && hasAnyDay() && !cloudIsOn()
      ? ' ' + tr('The Home Screen keeps its own copy: download a backup here first, then restore it there (or turn on sync with Google).')
      : '';
    return '<div class="' + (inSettings ? 'safari-tip' : 'local-banner') + '"><div><strong>' + lead + '</strong> ' +
      tr('Tap Share {icon} (it may be inside the ••• menu), then “Add to Home Screen”, and open it from there. In Safari your days could be deleted after a week without opening the page.', { icon: IOS_SHARE_ICON }) +
      copyNote + '</div></div>';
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
