  /* ================= ADD / EDIT ITEM DIALOG ================= */

  /** Whether the habit in the dialog is one to avoid. */
  function modalAvoid() {
    return modalBlock() === 'habits' && document.querySelector('input[name="m-aim"]:checked').value === 'avoid';
  }

  /** The days a week: how many to reach or, for something to avoid, how many are still fine. Twice in a day counts once. */
  function goalOptions(isAvoid, chosen) {
    function days(n) {
      return [String(n), trn(n, '{n} day', '{n} days')];
    }
    var list = isAvoid
      ? [['', tr('Never: I want to avoid it')]].concat([1, 2, 3, 4, 5, 6].map(days))
      : [['', tr('No goal')]].concat([1, 2, 3, 4, 5, 6].map(days), [['7', tr('Every day')]]);
    return options(list, String(chosen || ''));
  }

  /** Parent choices for the chosen block: main habits or main symptoms. */
  function parentOptionsHtml(block, m, chosen) {
    var hasChildren = state.configItems.some(function (v) { return v.parent_id && v.parent_id === m.item_id; });
    var candidates = hasChildren || (block !== 'habits' && block !== 'symptoms') ? [] : state.configItems.filter(function (v) {
      return v.block === block && !v.parent_id && v.item_id !== m.item_id && (v.active || v.item_id === m.parent_id);
    });
    var noneLabel = block === 'habits' ? tr('None: a habit of its own') : tr('None: a symptom of its own');
    return options([['', noneLabel]].concat(candidates.map(function (p) { return [esc(p.item_id), p.name]; })), chosen);
  }

  /** Shows only the fields the chosen block needs. */
  function updateModalFields() {
    var block = modalBlock();
    var m = state.modalItem || {};
    var hasChildren = state.configItems.some(function (v) { return v.parent_id && v.parent_id === m.item_id; });
    var parent = document.getElementById('m-parent');
    var keepParent = parent.value && state.configItems.some(function (v) { return v.item_id === parent.value && v.block === block && !v.parent_id; }) ? parent.value : '';
    parent.innerHTML = parentOptionsHtml(block, m, keepParent);
    var isChild = Boolean(parent.value) && (block === 'habits' || block === 'symptoms');
    var isAvoid = !isChild && modalAvoid();
    var type = document.getElementById('m-type');
    function show(id, visible) {
      document.getElementById(id).closest('.form-field').hidden = !visible;
    }
    var goal = document.getElementById('m-goal');
    goal.innerHTML = goalOptions(isAvoid, goal.value);
    document.querySelector('label[for="m-goal"]').textContent = isAvoid ? tr('At most, days a week') : tr('Days a week (optional)');
    show('m-aim-do', block === 'habits' && !isChild);
    document.getElementById('m-aim-hint').textContent = isAvoid ? tr('The good answer is ✗, in green, and you see how many days you have gone without.') : tr('The good answer is ✓.');
    var limit = document.getElementById('m-limit');
    show('m-limit', block === 'metrics' && type.value !== 'boolean');
    document.getElementById('m-limit-value').hidden = !limit.value;
    var group = document.getElementById('m-group');
    var groups = groupsOf(block);
    var wanted = group.value || (m && m.group) || '';
    group.innerHTML = options(groups.concat([{ key: '', label: 'Other' }]).map(function (g) { return [esc(g.key), tr(g.label)]; }), wanted);
    show('m-group', block !== 'habits' && groups.length > 0 && !isChild);
    show('m-goal', block === 'habits' && !isChild);
    show('m-parent', (block === 'habits' || block === 'symptoms') && parent.options.length > 1);
    var detailMode = document.getElementById('m-detail-mode');
    var canDetail = !isChild && m.item_id !== 'met_screen';
    Array.prototype.forEach.call(detailMode.options, function (o) {
      o.hidden = o.disabled = block === 'metrics' && (o.value === 'tags' || o.value === 'both');
    });
    if (detailMode.selectedOptions[0] && detailMode.selectedOptions[0].disabled) detailMode.value = '';
    show('m-detail-mode', canDetail);
    show('m-detail-prompt', canDetail && (Boolean(detailMode.value) || hasChildren));
    Array.prototype.forEach.call(type.options, function (o) {
      o.hidden = o.disabled = block === 'metrics' ? o.value.indexOf('scale_') === 0 : o.value === 'number';
    });
    if (type.selectedOptions[0] && type.selectedOptions[0].disabled) {
      type.value = block === 'metrics' ? 'number' : 'boolean';
    }
    document.getElementById('m-block-hint').textContent = {
      habits: tr('Something you do, or want to stop doing'),
      symptoms: tr('Something you feel'),
      metrics: tr('Hours, an amount, or how many times a day')
    }[block];
  }

  function closeModal() {
    var from = state.modalFrom;
    state.modalFrom = '';
    state.modalItem = null;
    state.scalePick = null;
    state.numberPick = null;
    if (state.cellEdit) state.quickDetailFor = '';
    state.cellEdit = null;
    state.itemMenu = '';
    state.pausing = '';
    state.pausePreset = null;
    state.restoring = null;
    state.resetting = false;
    if (state.exporting && state.exporting.url) URL.revokeObjectURL(state.exporting.url);
    state.exporting = null;
    state.locking = null;
    state.feedback = null;
    renderModal();
    updateUndoUi();
    // Back to the button that opened it.
    var opener = from && document.querySelector(from);
    if (opener && document.activeElement === document.body) opener.focus({ preventScroll: true });
  }

  /* ================= CUSTOM ALERT / CONFIRM DIALOGS ================= */

  var dialogQueue = [];

  function enqueueDialog(spec) {
    spec.fromEl = document.activeElement;
    spec.fromSelector = focusSelector(document.activeElement);
    if (state.promptDialog) dialogQueue.push(spec);
    else {
      state.promptDialog = spec;
      renderDialog();
    }
  }

  function showAlert(message, opts) {
    return new Promise(function (resolve) {
      enqueueDialog({
        kind: 'alert',
        title: (opts && opts.title) || '',
        message: String(message || ''),
        okLabel: (opts && opts.okLabel) || tr('OK'),
        danger: false,
        resolve: resolve
      });
    });
  }

  function showConfirm(message, opts) {
    return new Promise(function (resolve) {
      enqueueDialog({
        kind: 'confirm',
        title: (opts && opts.title) || '',
        message: String(message || ''),
        okLabel: (opts && opts.okLabel) || tr('Continue'),
        danger: Boolean(opts && opts.danger),
        resolve: resolve
      });
    });
  }

  function renderDialog() {
    var rootEl = document.getElementById('dialog-root');
    if (!rootEl) return;
    var d = state.promptDialog;
    if (!d) {
      rootEl.innerHTML = '';
      updateUndoUi();
      return;
    }
    var paragraphs = d.message.split(/\n\n+/).map(function (p) {
      return '<p class="dialog-message">' + esc(p) + '</p>';
    }).join('');
    var labelAttr = d.title ? 'aria-labelledby="dialog-title"' : 'aria-label="' + esc(d.kind === 'confirm' ? tr('Confirm') : tr('Notice')) + '"';
    rootEl.innerHTML =
      '<div class="modal-backdrop dialog-backdrop" id="dialog-backdrop">' +
      '<div class="modal-card dialog-card" role="alertdialog" aria-modal="true" ' + labelAttr + ' aria-describedby="dialog-body">' +
      (d.title ? '<div class="card-header"><h3 class="card-title" id="dialog-title">' + esc(d.title) + '</h3></div>' : '') +
      '<div id="dialog-body">' + paragraphs + '</div>' +
      '<div class="toolbar-group modal-actions">' +
      (d.kind === 'confirm' ? '<button type="button" class="btn" data-action="dialog-cancel">' + tr('Cancel') + '</button>' : '') +
      '<button type="button" class="btn ' + (d.danger ? 'btn-danger' : 'btn-primary') + '" data-action="dialog-ok">' + esc(d.okLabel) + '</button>' +
      '</div></div></div>';
    var focusTarget = rootEl.querySelector(d.kind === 'confirm' && d.danger ? '[data-action="dialog-cancel"]' : '[data-action="dialog-ok"]');
    if (focusTarget) focusTarget.focus({ preventScroll: true });
    updateUndoUi();
  }

  function resolveDialog(accepted) {
    var d = state.promptDialog;
    if (!d) return;
    state.promptDialog = dialogQueue.shift() || null;
    renderDialog();
    d.resolve(d.kind === 'confirm' ? Boolean(accepted) : undefined);
    if (!state.promptDialog && document.activeElement === document.body) {
      var back = (d.fromEl && document.body.contains(d.fromEl) ? d.fromEl : null) ||
        (d.fromSelector ? document.querySelector(d.fromSelector) : null);
      if (back) back.focus({ preventScroll: true });
    }
  }

  /** What is about to be deleted, a way to keep a copy, and where: here only, or on every synced device. */
  function renderResetChoice(rootEl) {
    var days = Analytics.datesWithData(state.coreMap, state.logMap).length;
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
      '<p>' + tr('This deletes {days} and {items}. It cannot be undone.', { days: trn(days, '{n} day', '{n} days'), items: trn(state.configItems.length, '{n} item', '{n} items') }) +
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
    showConfirm(tr('Really delete everything and start again?'), { danger: true, okLabel: tr('Delete') }).then(function (yes) {
      if (!yes) return;
      Array.prototype.forEach.call(document.querySelectorAll('#modal-root .modal-card button'), function (b) { b.disabled = true; });
      var first = everywhere ? replaceCloud({ configItems: [], dailyCore: [], dailyLog: [] }) : cloudIsOn() ? cloud.disconnect() : Promise.resolve();
      first.then(adapter.resetAll).then(function (data) {
        ['setupDone', 'lastBackup', 'backupLater', 'pulse', 'hideJourney', 'yesterdayDismissed', 'moreOpen', 'usageAnonId', 'lastPingDay'].forEach(function (key) { delete prefs[key]; });
        adapter.savePrefs(prefs);
        if (phone) phone.setReminder(false, (phoneInfo().reminder || {}).time || '21:30');
        closeModal();
        state.phoneStep = false;
        state.remindAt = '21:00';
        clearUndoHistory();
        state.autoEdit = {};
        state.expanded = {};
        state.focusSymptomId = '';
        state.detailsItemId = '';
        state.detailsQuery = '';
        state.quickDetailFor = '';
        state.noteQuery = '';
        state.itemQuery = '';
        state.pulseRating = 0;
        state.pulseMessage = '';
        state.pulseBusy = false;
        state.pulseError = '';
        state.pulseSent = false;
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
    });
  }

  function notDeleted(err) {
    showAlert(tr('Nothing was deleted:') + ' ' + (err.code === 'offline' ? tr('No connection: try again later.') : 'code' in err ? cloudProblem(err) : tr(err.message)));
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

  function openNumberPick(itemId, ymd) {
    state.numberPick = { id: itemId, date: ymd };
    renderModal();
  }

  function openCellEdit(itemId, ymd) {
    state.cellEdit = { id: itemId, date: ymd };
    renderModal();
  }

  /** Compact modal opened from Month for items that carry text or named details. */
  function renderCellEdit(rootEl) {
    var item = getItemById(state.cellEdit.id);
    if (!item) {
      closeModal();
      return;
    }
    var ymd = state.cellEdit.date;
    var val = habitValue(item.item_id, ymd);
    var isHabit = item.block === 'habits';
    var controlsHtml = '';
    if (usesPad(item)) {
      var nums = [];
      for (var n = 0; n <= 10; n++) {
        var sel = n === 0 ? val < 0 : val === n;
        nums.push('<button type="button" class="pad-btn' + (n > 0 ? ' pad-lvl-' + Analytics.scaleLevel(item, n) : '') + (isHabit && !Analytics.isAvoid(item) ? ' positive' : '') +
          (sel ? ' selected' : '') + '" data-action="cell-set-val" data-val="' + (n === 0 && isHabit ? -1 : n) + '" aria-pressed="' + sel + '">' + n + '</button>');
      }
      controlsHtml =
        '<div class="scale-pad">' + nums.join('') + '</div>' +
        '<div class="scale-pad-ends"><span>0 = ' + (Analytics.isAvoid(item) ? tr('avoided') : isHabit ? tr('not done') : tr('none')) + '</span><span>10 = ' + tr('maximum') + '</span></div>' +
        (isHabit && val !== 0 ? '<button type="button" class="btn btn-sm" data-action="cell-set-val" data-val="0">' + tr('Clear answer') + '</button>' : '');
    } else if (isHabit && item.input_type === 'scale_0_3') {
      var hBtns = [1, 2, 3].map(function (v) {
        return '<button type="button" class="btn' + habitClass(item, v, ymd) + '" data-action="cell-set-val" data-val="' + v + '" aria-pressed="' + (val === v) + '">' + v + '</button>';
      });
      hBtns.push('<button type="button" class="btn' + habitClass(item, -1, ymd) + '" data-action="cell-set-val" data-val="-1" aria-pressed="' + (val < 0) + '">✗ ' + capitalize(habitAnswerText(item, -1)) + '</button>');
      hBtns.push('<button type="button" class="btn" data-action="cell-set-val" data-val="0" aria-pressed="' + (val === 0) + '">' + capitalize(habitAnswerText(item, 0)) + '</button>');
      controlsHtml = '<div class="answers" role="group" aria-label="' + tr('Answer') + '"><div>' + hBtns.join('') + '</div></div>';
    } else if (isHabit) {
      var answers = Analytics.isAvoid(item) ? [-1, 1, 0] : [1, -1, 0];
      controlsHtml = '<div class="answers" role="group" aria-label="' + tr('Answer') + '"><div>' + answers.map(function (v) {
        return '<button type="button" class="btn' + (v === 0 ? '' : habitClass(item, v, ymd)) + '" data-action="cell-set-val" data-val="' + v + '" aria-pressed="' + (v === val) + '">' +
          (v > 0 ? '✓ ' : v < 0 ? '✗ ' : '') + capitalize(habitAnswerText(item, v)) + '</button>';
      }).join('') + '</div></div>';
    } else if (item.block === 'symptoms' && item.input_type === 'scale_0_3') {
      var sLabels = Seed.SCALE_0_3_LABELS.negative;
      controlsHtml = '<div class="answers" role="group" aria-label="' + tr('Answer') + '"><div>' +
        [1, 2, 3].map(function (lvl) {
          return '<button type="button" class="btn' + (val === lvl ? ' btn-primary' : '') + '" data-action="cell-set-val" data-val="' + lvl + '" aria-pressed="' + (val === lvl) + '">' + esc(tr(sLabels[lvl])) + '</button>';
        }).join('') +
        '<button type="button" class="btn" data-action="cell-set-val" data-val="0" aria-pressed="' + (val === 0) + '">' + tr('None') + '</button>' +
        '</div></div>';
    } else {
      controlsHtml = '<div class="answers" role="group" aria-label="' + tr('Answer') + '"><div>' +
        '<button type="button" class="btn' + (val > 0 ? ' yes' : '') + '" data-action="cell-set-val" data-val="1" aria-pressed="' + (val > 0) + '">✓ ' + tr('Yes') + '</button>' +
        '<button type="button" class="btn" data-action="cell-set-val" data-val="0" aria-pressed="' + (val <= 0) + '">' + tr('None') + '</button>' +
        '</div></div>';
    }

    var active = document.activeElement;
    var wasIn = active && rootEl.contains(active) ? (active.id ? '#' + CSS.escape(active.id) : active.getAttribute('data-action') ? '[data-action="' + CSS.escape(active.getAttribute('data-action')) + '"]' + (active.getAttribute('data-val') !== null ? '[data-val="' + CSS.escape(active.getAttribute('data-val')) + '"]' : active.getAttribute('data-id') ? '[data-id="' + CSS.escape(active.getAttribute('data-id')) + '"]' : '') : '') : '';
    var detailBar = val > 0 ? renderItemDetailBar(item, ymd, isHabit) : '';
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><div><h3 class="card-title" id="modal-title">' + esc(item.name) + '</h3>' +
      '<div class="card-subtitle">' + esc(formatDisplayDate(ymd)) + '</div></div>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      controlsHtml +
      (detailBar ? '<div class="cell-edit-details">' + detailBar + '</div>' : '') +
      '<div class="toolbar-group modal-actions">' +
      '<button type="button" class="btn btn-sm" data-action="open-day" data-date="' + esc(ymd) + '">' + tr('Open day') + '</button>' +
      '<button type="button" class="btn btn-primary" data-action="close-modal">' + tr('Done') + '</button>' +
      '</div></div></div>';
    var target = (wasIn && rootEl.querySelector(wasIn)) || rootEl.querySelector('[data-action="cell-set-val"][aria-pressed="true"]') || rootEl.querySelector('[data-action="cell-set-val"]');
    if (target) target.focus({ preventScroll: true });
  }

  function updateNumberPickChips(val) {
    var box = document.getElementById('grid-number-form');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('.qchip'), function (chip) {
      var on = val !== '' && val !== null && !Number.isNaN(Number(val)) && Math.abs(Number(chip.getAttribute('data-val')) - Number(val)) < 0.01;
      chip.classList.toggle('active', on);
      chip.setAttribute('aria-pressed', on);
    });
  }

  function renderNumberPick(rootEl) {
    var item = getItemById(state.numberPick.id);
    if (!item) {
      closeModal();
      return;
    }
    var ymd = state.numberPick.date;
    var core = state.coreMap[ymd] || {};
    var dayLog = state.logMap[ymd] || {};
    var isScreen = item.item_id === 'met_screen';
    var val = isScreen
      ? (Analytics.hasValue(core.screen_hours) ? core.screen_hours : '')
      : Analytics.loggedNumber(dayLog[item.item_id]);
    var displayVal = val === null || val === '' ? '' : (isScreen ? formatClock(val) : formatHoursValue(val));
    var note = goalNote(item, val);
    var chips = isScreen
      ? '<div class="quick-chips">' + [0, 0.5, 1, 1.5, 2, 3].map(function (h) {
          var act = val !== '' && val !== null && Math.abs(Number(val) - h) < 0.01;
          return '<button type="button" class="qchip' + (act ? ' active' : '') + '" data-action="chip-grid-number" data-val="' + h + '" aria-pressed="' + act + '">' + formatDuration(h) + '</button>';
        }).join('') + '</div>'
      : '';
    var detVal = !isScreen && state.detailMap[ymd] && state.detailMap[ymd][item.item_id] ? state.detailMap[ymd][item.item_id] : '';
    var showDetField = !isScreen && (item.detail_mode === 'note' || item.detail_mode === 'both' || Boolean(detVal));
    var detPrompt = item.detail_prompt || tr('Detail');
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><div><h3 class="card-title" id="modal-title">' + esc(item.name) + '</h3>' +
      '<div class="card-subtitle">' + esc(formatDisplayDate(ymd)) + '</div></div>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<form id="grid-number-form" novalidate>' +
      (note ? '<div style="margin-bottom:8px;">' + note + '</div>' : '') +
      '<div class="form-field">' +
      '<div class="stepper-row">' +
      '<button type="button" class="btn btn-sm" data-action="step-grid-number" data-delta="' + (isScreen ? '-0.25' : '-1') + '" aria-label="' +
      (isScreen ? tr('Remove 15 minutes') : tr('Decrease {name}', { name: esc(item.name) })) + '">' + (isScreen ? '−15m' : '−1') + '</button>' +
      '<input type="text" inputmode="' + (isScreen ? 'text' : 'decimal') + '" autocomplete="off" class="stepper-input" id="grid-number-input" value="' + esc(displayVal) + '" placeholder="' + (isScreen ? tr('hours') : '—') + '" aria-label="' +
      (isScreen ? tr('{name} in hours, for example 1.5 or 1:30', { name: esc(item.name) }) : esc(item.name)) + '" />' +
      '<button type="button" class="btn btn-sm" data-action="step-grid-number" data-delta="' + (isScreen ? '0.25' : '1') + '" aria-label="' +
      (isScreen ? tr('Add 15 minutes') : tr('Increase {name}', { name: esc(item.name) })) + '">' + (isScreen ? '+15m' : '+1') + '</button>' +
      '</div>' +
      chips +
      '</div>' +
      (showDetField
        ? '<div class="form-field"><label for="grid-number-detail">' + esc(detPrompt) + '</label>' +
          '<input type="text" class="text-input" id="grid-number-detail" value="' + esc(detVal) + '" maxlength="200" placeholder="' + esc(item.detail_prompt || tr('Write a detail…')) + '" /></div>'
        : '') +
      '<div class="lock-problem" id="grid-number-error" role="alert"></div>' +
      '<div class="toolbar-group modal-actions">' +
      (displayVal !== '' ? '<button type="button" class="btn" data-action="clear-grid-number">' + tr('Clear') + '</button>' : '') +
      '<button type="button" class="btn" data-action="close-modal">' + tr('Cancel') + '</button>' +
      '<button type="submit" class="btn btn-primary">' + tr('Save') + '</button>' +
      '</div>' +
      '</form>' +
      '</div></div>';
    var input = document.getElementById('grid-number-input');
    input.focus();
    input.select();
  }

  function submitGridNumber() {
    var pick = state.numberPick;
    if (!pick) return;
    var isScreen = pick.id === 'met_screen';
    var max = isScreen ? 24 : 100000;
    var input = document.getElementById('grid-number-input');
    var detInput = document.getElementById('grid-number-detail');
    var detText = detInput ? detInput.value : null;
    var errEl = document.getElementById('grid-number-error');
    var val = Analytics.parseHours(input.value);
    if (Number.isNaN(val) || val > max) {
      input.setAttribute('aria-invalid', 'true');
      errEl.textContent = isScreen
        ? tr('Enter hours, for example 7.5 or 7:30 (maximum {max})', { max: max })
        : tr('Enter a number, for example 3 or 2.5');
      input.focus();
      return;
    }
    closeModal();
    if (isScreen) {
      withUndo(pick.date, { kind: 'screen', itemId: 'met_screen' }, function () {
        setCoreFields(pick.date, { screen_hours: val });
      });
    } else {
      var patch = {};
      patch[pick.id] = Analytics.numberToLog(val);
      withUndo(pick.date, { kind: 'item', itemId: pick.id }, function () {
        setLogValues(pick.date, patch, null);
        if (detText !== null && val !== '' && Number(val) > 0) {
          setLogDetail(pick.date, pick.id, detText);
        }
      });
    }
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
        ? tr('The values already logged ({days}) will be converted to 3 levels: 1–3 → 1, 4–6 → 2, 7–10 → 3. The exact numbers cannot be recovered. Continue?', { days: trn(days, '{n} day', '{n} days') })
        : tr('The values already logged ({days}) will be converted to the 0–10 scale: 1 → 2, 2 → 5, 3 → 8, a plain tick → 5. Continue?', { days: trn(days, '{n} day', '{n} days') });
      return showConfirm(rule).then(function (yes) {
        if (!yes) return false;
        clearUndoForItems(items.map(function (v) { return v.item_id; }));
        state.dailyLog = adapter.queueLogChanges(byDate).dailyLog;
        rebuildMaps();
        items.forEach(function (item) { item.input_type = newType; });
        return true;
      });
    }
    items.forEach(function (item) { item.input_type = newType; });
    return Promise.resolve(true);
  }

  /**
   * An item becomes an option of this one, or of none (`parentId` empty). An option counts only on the days with its
   * habit or symptom, so where that has no answer it is marked too, as when an option is ticked. False if the user cancels.
   */
  function changeParent(item, parentId) {
    var parent = parentId && parentId !== item.parent_id ? getItemById(parentId) : null;
    var byDate = {};
    if (parent) {
      var answered = {};
      state.dailyLog.forEach(function (l) { if (l.item_id === parentId && Number(l.value)) answered[l.date] = true; });
      state.dailyLog.forEach(function (l) {
        if (l.item_id === item.item_id && Number(l.value) > 0 && !answered[l.date]) (byDate[l.date] = {})[parentId] = 1;
      });
    }
    var days = Object.keys(byDate).length;
    return (days === 0 ? Promise.resolve(true) : showConfirm(tr('“{parent}” will also be marked on {days} when only “{name}” is. Continue?', {
      parent: parent.name, name: item.name, days: trn(days, '{n} day', '{n} days')
    }))).then(function (yes) {
      if (!yes) return false;
      if (item.parent_id !== parentId) clearUndoForItems([item.item_id, parentId]);
      if (days > 0) state.dailyLog = adapter.queueLogChanges(byDate).dailyLog;
      item.parent_id = parentId;
      rebuildMaps();
      return true;
    });
  }

  /** Another option of the same habit or symptom with this name, whatever the capitals: two would split its days. */
  function sameOption(parentId, name, item) {
    return state.configItems.filter(function (v) {
      return parentId && v.parent_id === parentId && v !== item && v.name.trim().toLowerCase() === name.trim().toLowerCase();
    })[0] || null;
  }

  /** Whether the option with this name, already there, may become one with `item`: see joinOption. */
  function askJoinOption(same) {
    return !same ? Promise.resolve(true) : showConfirm(tr('“{name}” is already here. Put the two together? The days of both are kept, and it cannot be undone.', { name: same.name }),
      { okLabel: tr('Put together') });
  }

  /** `item` takes the days of `same`, which goes away. Ticked where either was. */
  function joinOption(item, same) {
    var byDate = {};
    state.dailyLog.forEach(function (l) {
      if (l.item_id !== same.item_id) return;
      var here = Number((state.logMap[l.date] || {})[item.item_id] || 0);
      var value = Analytics.convertScaleValue(l.value, same.input_type, item.input_type);
      byDate[l.date] = {};
      byDate[l.date][same.item_id] = 0;
      if (value > 0 && !(here > 0)) byDate[l.date][item.item_id] = value;
    });
    clearUndoForItems([item.item_id, same.item_id]);
    if (Object.keys(byDate).length > 0) state.dailyLog = adapter.queueLogChanges(byDate).dailyLog;
    // Its days count from when the first of the two was there, always if one always was.
    item.created_at = [item.created_at || '', same.created_at || ''].sort()[0];
    if (same.active) setItemActive(item, true);
    state.configItems = state.configItems.filter(function (v) { return v !== same; });
    rebuildMaps();
  }

  function renderModal() {
    var rootEl = document.getElementById('modal-root');
    if (!rootEl) return;
    if (!rootEl.firstChild) state.modalFrom = focusSelector(document.activeElement);
    updateUndoUi();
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
    if (state.numberPick) {
      renderNumberPick(rootEl);
      return;
    }
    if (state.cellEdit) {
      renderCellEdit(rootEl);
      return;
    }
    if (state.itemMenu) {
      renderItemMenu(rootEl);
      return;
    }
    if (state.pausing) {
      renderPause(rootEl);
      return;
    }
    if (state.feedback) {
      renderFeedbackModal(rootEl);
      return;
    }
    if (!state.modalItem) {
      rootEl.innerHTML = '';
      return;
    }
    var m = state.modalItem;
    var hasChildren = state.configItems.some(function (v) { return v.parent_id && v.parent_id === m.item_id; });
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
      '<div class="form-field"><label for="m-detail-mode">' + tr('Details when logged (optional)') + '</label><select class="select-input" id="m-detail-mode">' +
      options([
        ['', tr('None')],
        ['note', tr('Short text (e.g. What? Why?)')],
        ['tags', tr('List of names / options')],
        ['both', tr('Names / options + text')]
      ], m.detail_mode || '') + '</select></div>' +
      '<div class="form-field"><label for="m-detail-prompt">' + tr('Question (optional)') + '</label><input type="text" class="text-input" id="m-detail-prompt" maxlength="80" value="' + esc(m.detail_prompt || '') + '" placeholder="' + tr('E.g. What? Which friends?') + '" /></div>' +
      '<div class="form-field"><label for="m-parent">' + tr('Detail of') + '</label><select class="select-input" id="m-parent">' +
      parentOptionsHtml(m.block, m, m.parent_id || '') +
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
