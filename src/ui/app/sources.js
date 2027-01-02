  /* ================= WHAT THE WATCH AND THE PHONE FILL IN ================= */

  /** How the app last read Health Connect: see Handoff.values(). Empty before the first time, and outside the app. */
  function phoneReport() {
    try {
      return JSON.parse(phone.report()) || {};
    } catch (e) {
      return {};
    }
  }

  /** Each value the phone can fill in, with how it is doing. */
  function phoneSources(info) {
    var health = info.health || {};
    var report = phoneReport();
    return [
      { key: 'sleep', name: tr('Sleep'), field: 'sleep_hours', allowed: health.sleep, format: formatDuration },
      { key: 'steps', name: tr('Steps'), field: 'item:met_steps', item: 'met_steps', allowed: health.steps, format: function (v) { return Math.round(v * 1000).toLocaleString(I18n.language()); } },
      { key: 'heart', name: tr('Resting heart rate'), field: 'item:met_heart', item: 'met_heart', allowed: health.heart, format: function (v) { return tr('{n} bpm', { n: formatNumber(v) }); } },
      { key: 'usage', name: tr('Time in the apps you choose'), field: 'screen_phone', item: 'met_screen', allowed: info.usage, format: formatDuration }
    ].map(function (s) {
      var item = s.item && getItemById(s.item);
      s.report = report[s.key] || {};
      s.last = Analytics.lastArrival(state.coreMap, state.today, s.field);
      // An item that was never in the list is added with the first value.
      s.state = Analytics.sourceState({ allowed: s.allowed, hidden: Boolean(item) && !item.active, report: s.report, last: s.last, today: state.today });
      return s;
    });
  }

  function dayWord(ymd) {
    return ymd === state.today ? tr('today') : ymd === Analytics.addDays(state.today, -1) ? tr('yesterday') : formatShortDate(ymd);
  }

  /** "Google Health (watch)", "the phone". What another app wrote is only text. */
  function sourceNames(report) {
    var kinds = { watch: tr('watch'), band: tr('band'), ring: tr('ring'), phone: tr('the phone') };
    var names = (report.from || []).map(function (f) {
      var device = kinds[f.device] || String(f.model || '');
      return f.app && device ? f.app + ' (' + device + ')' : String(f.app || device);
    }).filter(Boolean);
    return names.filter(function (n, i) { return names.indexOf(n) === i; }).join(', ');
  }

  /** The last value, its day, and where it comes from: having the permission does not say that the watch works. */
  function sourceDetail(s) {
    if (!s.last || s.state === 'off' || s.state === 'hidden') return '';
    var when = dayWord(s.last.date);
    if (s.key === 'sleep' && s.last.date === state.today) when = tr('last night');
    var at = s.report.at ? new Date(s.report.at) : null;
    var isSameDay = Boolean(at) && Analytics.formatYMD(at) === s.last.date;
    if (s.key === 'steps' && isSameDay && s.last.date === state.today) when += ' ' + tr('until {time}', { time: clockTime(at) });
    var from = isSameDay ? sourceNames(s.report) : '';
    return esc(s.format(s.last.value) + ', ' + when + (from ? ' · ' + from : ''));
  }

  function clockTime(date) {
    return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  }

  /** What to do about it, for the worst thing found. */
  function sourceAdvice(sources) {
    function some(name) { return sources.some(function (s) { return s.state === name; }); }
    function warn(text) { return '<div class="setting-warn">' + text + '</div>'; }
    var fromWatch = sources.slice(0, 3);
    var steps = sources[1];
    var out = [];
    if (some('error')) out.push(warn(tr('Health Connect did not answer. Try again in a minute; if it goes on, restart the phone.')));
    if (some('uncounted')) out.push(warn(tr('The steps are in Health Connect but it does not count them: open Health Connect → Manage data → Data sources and priority → Activity and add the app of your watch or band.')));
    if (fromWatch.some(function (s) { return s.state === 'late'; })) {
      out.push(warn(tr('If you are wearing the watch, open its app and let it sync. Then check that it shares with Health Connect. With a Fitbit: Google Health app → Connections → Partner apps → Health Connect.')));
    } else if (sources[0].state === 'none') {
      out.push('<div class="card-subtitle source-note">' + tr('Sleep needs a watch or a band: it starts by itself after the first night. Until then you can write it in Today.') +
        (steps.state === 'ok' && steps.report.from && steps.report.from.every(function (f) { return f.device === 'phone'; })
          ? ' ' + tr('For now the steps are counted by the phone, not by a watch.') : '') + '</div>');
    }
    return out.join('');
  }

  /** The answer to “Check now”. */
  function checkResult(sources) {
    if (state.checking) return tr('Checking…');
    if (!state.checkedAt) return '';
    var allowed = sources.filter(function (s) { return s.state !== 'off' && s.state !== 'hidden'; });
    var missing = allowed.filter(function (s) { return s.state !== 'ok'; });
    return tr('Checked at {time}.', { time: clockTime(new Date(state.checkedAt)) }) + ' ' +
      (allowed.length === 0 ? tr('Nothing is turned on yet.')
        : missing.length === 0 ? tr('Everything that is turned on arrives.')
        : tr('Missing: {list}.', { list: missing.map(function (s) { return s.name.toLowerCase(); }).join(', ') }));
  }

  /** Sleep, steps, heart rate and time in apps, with the button for the permissions. */
  function renderPhoneSources(info) {
    var sources = phoneSources(info);
    var words = {
      ok: '✓ ' + tr('it arrives'), late: '⚠ ' + tr('it does not arrive any more'), none: tr('nothing yet'), error: '⚠ ' + tr('not read'),
      uncounted: '⚠ ' + tr('not counted'), hidden: tr('hidden in your items'), off: tr('off')
    };
    return (
      '<div class="card-subtitle">' + tr('Your watch or band and the phone can fill in these by themselves. A value you type is never replaced.') + '</div>' +
      '<ul class="source-list">' + sources.map(function (s) {
        var isOn = state.demo ? s.allowed : s.state === 'ok';
        var isWrong = !state.demo && ['late', 'error', 'uncounted'].indexOf(s.state) !== -1;
        var detail = state.demo ? '' : sourceDetail(s);
        return '<li class="' + (isOn ? 'on' : isWrong ? 'wrong' : '') + '" data-source="' + s.key + '"><div>' + s.name + (detail ? '<small>' + detail + '</small>' : '') + '</div>' +
          '<span>' + (state.demo && s.allowed ? '✓ ' + tr('on') : words[state.demo ? 'off' : s.state]) + '</span></li>';
      }).join('') + '</ul>' +
      (state.demo ? '' : sourceAdvice(sources)) +
      (state.demo ? '' : '<div class="card-subtitle source-result" id="source-result" role="status">' + checkResult(sources) + '</div>') +
      '<div class="toolbar-group"><button type="button" class="btn' + (sources.some(function (s) { return s.allowed; }) ? '' : ' btn-primary') + '" data-action="phone-settings">' + tr('Choose what to fill in') + '</button>' +
      (phone.refresh && !state.demo && sources.some(function (s) { return s.allowed; })
        ? '<button type="button" class="btn" data-action="check-sources"' + (state.checking ? ' disabled' : '') + '>' + tr('Check now') + '</button>' : '') + '</div>'
    );
  }

  /** The app reads when it comes to the front. Left open, the steps would stay those of that moment. */
  function readAgain() {
    if (!phone || !phone.refresh || state.demo || !state.readAt || isDragging() || Date.now() - state.readAt < 10 * 60000) return;
    state.readAt = Date.now();
    phone.refresh();
  }

  /** The app has finished reading: what it found has already arrived, with resume(). */
  function onChecked() {
    state.readAt = Date.now();
    if (state.checking) state.checkedAt = Date.now();
    state.checking = false;
    if (state.activeTab === 'settings') keepDraft(render);
  }
