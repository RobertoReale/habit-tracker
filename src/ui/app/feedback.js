  /* ================= IN-APP FEEDBACK & PERIODIC CHECK-IN ================= */

  var feedbackSeq = 0;
  var feedbackWaiters = {};

  function canSendFeedback() {
    if (state.mode === 'gas') return false;
    return Boolean(phone ? phone.sendFeedback : root.TRACKER_FEEDBACK_SERVER);
  }

  function feedbackUrl() {
    if (root.TRACKER_PAGE && location.href.indexOf(root.TRACKER_PAGE) === 0) return root.TRACKER_FEEDBACK_SERVER;
    if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') return new URL('feedback', location.href).href;
    return root.TRACKER_FEEDBACK_SERVER;
  }

  function detectPlatform() {
    if (phone) return 'android';
    var isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return isApple ? 'ios' : 'web';
  }

  function sendFeedbackPayload(payload) {
    var body = Object.assign({}, payload, {
      platform: detectPlatform(),
      version: root.TRACKER_VERSION || '',
      lang: I18n.language()
    });
    if (phone && phone.sendFeedback) {
      return new Promise(function (resolve, reject) {
        var id = String(++feedbackSeq);
        var timer = setTimeout(function () {
          delete feedbackWaiters[id];
          reject(new Error('offline'));
        }, 20000);
        feedbackWaiters[id] = function (code) {
          clearTimeout(timer);
          if (!code) resolve({ ok: true });
          else reject(new Error(code));
        };
        phone.sendFeedback(id, JSON.stringify(body));
      });
    }
    var url = feedbackUrl();
    if (!url) return Promise.reject(new Error('setup'));
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body)
    }).catch(function () {
      throw new Error('offline');
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (got) {
        if (res.ok && got.ok) return got;
        if (res.status === 429) throw new Error('rate');
        if (res.status === 503 || got.error === 'setup') throw new Error('setup');
        throw new Error(got.error || 'error');
      });
    });
  }

  function onPhoneFeedback(id, code) {
    var waiter = feedbackWaiters[id];
    delete feedbackWaiters[id];
    if (waiter) waiter(code);
  }

  function feedbackErrorText(code) {
    if (code === 'offline') return tr('No connection: try again later.');
    if (code === 'rate') return tr('Too many messages sent: try again in a few minutes.');
    if (code === 'setup') return tr('Feedback is not set up on the server yet.');
    if (code === 'empty') return tr('Write at least a few words before sending.');
    return tr('Could not send right now. Please try again later.');
  }

  function openFeedbackModal(category) {
    state.feedback = {
      category: category || 'idea',
      message: '',
      contact: '',
      busy: false,
      error: '',
      sent: false
    };
    renderModal();
  }

  function renderFeedbackModal(rootEl) {
    var fb = state.feedback;
    if (!fb) return;
    if (fb.sent) {
      rootEl.innerHTML =
        '<div class="modal-backdrop" id="modal-backdrop">' +
        '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
        '<div class="card-header"><h3 class="card-title" id="modal-title">' + tr('Help improve it') + '</h3>' +
        '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
        '<p class="feedback-done">' + tr('Thank you! Your message has been sent.') + '</p>' +
        '<div class="toolbar-group modal-actions"><button type="button" class="btn btn-primary" data-action="close-modal">' + tr('Close') + '</button></div>' +
        '</div></div>';
      rootEl.querySelector('[data-action="close-modal"]').focus();
      return;
    }

    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + tr('Send an idea or report a problem') + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<p class="card-subtitle feedback-privacy">' + tr('Only what you write here is sent. Your days stay on your device.') + '</p>' +
      '<form id="feedback-form" novalidate>' +
      '<fieldset class="form-field segmented"><legend>' + tr('What is it about?') + '</legend><div>' +
      [['idea', tr('Idea')], ['bug', tr('Problem')], ['other', tr('Other')]].map(function (c) {
        return '<label><input type="radio" name="fb-category" value="' + c[0] + '"' + (fb.category === c[0] ? ' checked' : '') + ' /><span>' + c[1] + '</span></label>';
      }).join('') +
      '</div></fieldset>' +
      '<div class="form-field"><label for="fb-message">' + tr('Your message') + '</label>' +
      '<textarea class="note-textarea" id="fb-message" required maxlength="2000" placeholder="' + tr('What would make the app clearer or more useful? Or what went wrong?') + '">' + esc(fb.message) + '</textarea>' +
      '<small class="feedback-counter" id="fb-counter">' + fb.message.length + ' / 2000</small></div>' +
      '<div class="form-field"><label for="fb-contact">' + tr('How to reply to you (optional)') + '</label>' +
      '<input type="text" class="text-input" id="fb-contact" maxlength="200" autocomplete="off" value="' + esc(fb.contact) + '" placeholder="' + tr('Email or Telegram handle, only if you want a reply') + '" /></div>' +
      '<div class="feedback-honeypot" aria-hidden="true"><label for="fb-website">Website</label><input type="text" id="fb-website" tabindex="-1" autocomplete="off" /></div>' +
      '<div class="lock-problem" id="fb-error" role="alert">' + esc(fb.error) + '</div>' +
      '<div class="toolbar-group modal-actions">' +
      '<button type="button" class="btn" data-action="close-modal">' + tr('Cancel') + '</button>' +
      '<button type="submit" class="btn btn-primary" data-action="feedback-send"' + (fb.busy ? ' disabled' : '') + '>' + (fb.busy ? tr('Sending…') : tr('Send')) + '</button>' +
      '</div></form></div></div>';
    document.getElementById('fb-message').focus();
  }

  function submitFeedback() {
    var fb = state.feedback;
    if (!fb || fb.busy) return;
    var catEl = document.querySelector('input[name="fb-category"]:checked');
    var msgEl = document.getElementById('fb-message');
    var contactEl = document.getElementById('fb-contact');
    var trapEl = document.getElementById('fb-website');
    fb.category = catEl ? catEl.value : 'idea';
    fb.message = msgEl ? msgEl.value.trim() : '';
    fb.contact = contactEl ? contactEl.value.trim() : '';
    var website = trapEl ? trapEl.value : '';
    if (fb.message.length < 3) {
      fb.error = tr('Write at least a few words before sending.');
      renderModal();
      return;
    }
    fb.busy = true;
    fb.error = '';
    renderModal();
    sendFeedbackPayload({
      kind: 'feedback',
      category: fb.category,
      message: fb.message,
      contact: fb.contact,
      website: website
    }).then(function () {
      if (state.feedback !== fb) return;
      fb.busy = false;
      fb.sent = true;
      renderModal();
    }).catch(function (err) {
      if (state.feedback !== fb) return;
      fb.busy = false;
      fb.error = feedbackErrorText(err.message);
      renderModal();
    });
  }

  function activePulsePrompt() {
    if (state.demo || state.tour || !canSendFeedback()) return { show: false, milestone: 0 };
    var loggedDays = Analytics.datesWithData(state.coreMap, state.logMap).filter(function (d) {
      return Analytics.isCheckinDay(d, state.coreMap, state.logMap);
    }).length;
    return Analytics.computeFeedbackPrompt({
      today: state.today,
      loggedDays: loggedDays,
      enabled: prefs.feedbackPrompts !== false,
      state: prefs.pulse || {}
    });
  }

  function renderPulseBanner() {
    if (state.pulseSent) {
      return (
        '<section class="card pulse-card">' +
        '<div class="pulse-head"><div><strong>' + tr('Thank you for your feedback!') + '</strong>' +
        '<div class="card-subtitle">' + tr('You can send ideas or disable check-in questions any time in Settings.') + '</div></div>' +
        '<button type="button" class="btn btn-sm" data-action="pulse-close">' + tr('Close') + '</button></div>' +
        '</section>'
      );
    }
    var prompt = activePulsePrompt();
    if (!prompt.show) return '';
    var choices = [
      [1, tr('Not at all')],
      [2, tr('A little')],
      [3, tr('So-so')],
      [4, tr('A lot')],
      [5, tr('Really a lot')]
    ];
    var title = prompt.milestone === 10
      ? tr('After {n} days: is the app helping you with your habits?', { n: prompt.milestone })
      : tr('Quick check-in ({n} days): is the app helping you keep up your habits?', { n: prompt.milestone });
    return (
      '<section class="card pulse-card" aria-label="' + tr('Quick check-in') + '">' +
      '<div class="pulse-head"><div><h2 class="card-title">' + esc(title) + '</h2>' +
      '<div class="card-subtitle">' + tr('Only this answer is sent. Your days stay on your device.') + '</div></div></div>' +
      '<div class="pulse-scale" role="group" aria-label="' + esc(title) + '">' +
      choices.map(function (c) {
        var on = state.pulseRating === c[0];
        return '<button type="button" class="btn btn-sm pulse-btn' + (on ? ' btn-primary' : '') + '" data-action="pulse-rate" data-rating="' + c[0] + '" aria-pressed="' + on + '">' + c[0] + ' · ' + esc(c[1]) + '</button>';
      }).join('') +
      '</div>' +
      (state.pulseRating > 0
        ? '<div class="pulse-extra"><textarea class="note-textarea" id="pulse-note" maxlength="2000" placeholder="' + tr('What is working best, or what is missing? (optional)') + '" aria-label="' + tr('Note') + '">' + esc(state.pulseMessage || '') + '</textarea>' +
          (state.pulseError ? '<div class="lock-problem" role="alert">' + esc(state.pulseError) + '</div>' : '') +
          '<div class="pulse-actions"><button type="button" class="btn btn-sm btn-primary" data-action="pulse-send"' + (state.pulseBusy ? ' disabled' : '') + '>' + (state.pulseBusy ? tr('Sending…') : tr('Send')) + '</button>' +
          '<button type="button" class="btn btn-sm" data-action="pulse-later">' + tr('Later') + '</button>' +
          '<button type="button" class="btn btn-sm" data-action="pulse-disable">' + tr('Don’t ask again') + '</button></div></div>'
        : '<div class="pulse-actions"><button type="button" class="btn btn-sm" data-action="pulse-later">' + tr('Later') + '</button>' +
          '<button type="button" class="btn btn-sm" data-action="pulse-disable">' + tr('Don’t ask again') + '</button></div>') +
      '</section>'
    );
  }

  function submitPulse() {
    if (state.pulseBusy || !(state.pulseRating >= 1 && state.pulseRating <= 5)) return;
    var prompt = activePulsePrompt();
    if (!prompt.show) return;
    var noteEl = document.getElementById('pulse-note');
    var note = (noteEl ? noteEl.value : state.pulseMessage || '').trim();
    state.pulseBusy = true;
    state.pulseError = '';
    render();
    sendFeedbackPayload({
      kind: 'pulse',
      rating: state.pulseRating,
      milestoneDays: prompt.milestone,
      message: note
    }).then(function () {
      state.pulseBusy = false;
      state.pulseError = '';
      state.pulseRating = 0;
      state.pulseMessage = '';
      state.pulseSent = true;
      prefs.pulse = Analytics.mergePulseState(prefs.pulse, { lastMilestone: prompt.milestone, lastAnsweredDate: state.today, snoozedUntil: '' });
      share('pulse', prefs.pulse);
      adapter.savePrefs(prefs);
      render();
    }).catch(function (err) {
      state.pulseBusy = false;
      state.pulseError = feedbackErrorText(err.message);
      render();
    });
  }

  /* ================= ANONYMOUS DAILY USAGE COUNT ================= */

  var pingInFlightDay = '';

  function pingUrl() {
    if (root.TRACKER_PAGE && location.href.indexOf(root.TRACKER_PAGE) === 0) return root.TRACKER_PING_SERVER || '';
    if ((location.hostname === '127.0.0.1' || location.hostname === 'localhost') && root.TRACKER_PING_TEST) {
      return new URL('ping', location.href).href;
    }
    return '';
  }

  function canSendPing() {
    if (state.mode === 'gas') return false;
    return Boolean(phone ? phone.sendPing : (root.TRACKER_PING_SERVER || root.TRACKER_PING_TEST));
  }

  function usageAnonId() {
    if (typeof prefs.usageAnonId === 'string' && /^[a-f0-9]{16,32}$/i.test(prefs.usageAnonId)) {
      return prefs.usageAnonId;
    }
    var hex = '';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      var arr = new Uint8Array(8);
      crypto.getRandomValues(arr);
      for (var i = 0; i < arr.length; i++) hex += arr[i].toString(16).padStart(2, '0');
    } else {
      for (var j = 0; j < 16; j++) hex += Math.floor(Math.random() * 16).toString(16);
    }
    prefs.usageAnonId = hex;
    adapter.savePrefs(prefs);
    return hex;
  }

  function onPhonePing(ok) {
    var day = pingInFlightDay;
    pingInFlightDay = '';
    if (ok && day && prefs.usagePing !== false) {
      prefs.lastPingDay = day;
      adapter.savePrefs(prefs);
    }
  }

  function maybeSendUsagePing() {
    if (state.mode === 'gas' || state.demo || state.tour || state.picker || state.loading) return;
    if (prefs.usagePing === false || !canSendPing()) return;
    var todayUtc = new Date().toISOString().slice(0, 10);
    if (prefs.lastPingDay === todayUtc || pingInFlightDay === todayUtc) return;

    var loggedDays = Analytics.datesWithData(state.coreMap, state.logMap).filter(function (d) {
      return Analytics.isCheckinDay(d, state.coreMap, state.logMap);
    }).length;
    var body = {
      anonId: usageAnonId(),
      platform: detectPlatform(),
      version: root.TRACKER_VERSION || '',
      lang: I18n.language(),
      daysBucket: Analytics.daysActiveBucket(loggedDays)
    };

    if (phone && phone.sendPing) {
      pingInFlightDay = todayUtc;
      phone.sendPing(JSON.stringify(body));
      return;
    }
    var url = pingUrl();
    if (!url) return;
    pingInFlightDay = todayUtc;
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body)
    }).then(function (res) {
      if (pingInFlightDay === todayUtc) pingInFlightDay = '';
      if (res && res.ok && prefs.usagePing !== false) {
        prefs.lastPingDay = todayUtc;
        adapter.savePrefs(prefs);
      }
    }).catch(function () {
      if (pingInFlightDay === todayUtc) pingInFlightDay = '';
    });
  }
