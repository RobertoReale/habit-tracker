  /* ================= PAUSE A HABIT ================= */

  function pauseDays(p) {
    return p.to === '' ? tr('from {date}, still going on', { date: formatShortDate(p.from) })
      : p.to === p.from ? formatShortDate(p.from) : formatShortDate(p.from) + ' – ' + formatShortDate(p.to);
  }

  /** From which day to which, also in the past: often one knows it was a pause only afterwards. */
  function renderPause(rootEl) {
    var item = getItemById(state.pausing);
    if (!item) {
      closeModal();
      return;
    }
    var others = Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false, includeChildren: false }).length > 1;
    var pauses = Analytics.parsePauses(item.paused);
    var preset = state.pausePreset || {};
    var fromVal = preset.from || state.selectedDate;
    var toVal = preset.to || '';
    var allChecked = Boolean(preset.all);
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + tr('Pause: {name}', { name: esc(item.name) }) + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<p class="card-subtitle">' + tr('The days of the pause do not count, for or against, and do not break the days in a row. If you do it anyway, tick it: that counts.') + '</p>' +
      '<form id="pause-form" novalidate>' + // an emptied date can keep some browsers from sending it, without a word
      '<div class="pause-days">' +
      '<div class="form-field"><label for="pause-from">' + tr('From the day') + '</label><input type="date" class="text-input" id="pause-from" required min="' + FIRST_DAY + '" value="' + esc(fromVal) + '" /></div>' +
      '<div class="form-field"><label for="pause-to">' + tr('To the day (optional)') + '</label><input type="date" class="text-input" id="pause-to" min="' + FIRST_DAY + '" value="' + esc(toVal) + '" /></div>' +
      '</div>' +
      '<small class="card-subtitle">' + tr('Without the last day it goes on until you press Resume.') + '</small>' +
      (others ? '<label class="setting-row"><strong>' + tr('All the habits') + '</strong><input type="checkbox" class="switch" role="switch" id="pause-all"' + (allChecked ? ' checked' : '') + ' /></label>' : '') +
      '<div class="toolbar-group modal-actions">' +
      '<button type="button" class="btn" data-action="close-modal">' + tr('Cancel') + '</button>' +
      '<button type="submit" class="btn btn-primary">' + tr('Pause') + '</button>' +
      '</div></form>' +
      (pauses.length === 0 ? '' : '<div class="pause-list"><strong>' + tr('Pauses so far') + '</strong>' + pauses.map(function (p, i) {
        return '<div class="auto-none"><span>' + esc(pauseDays(p)) + '</span><button type="button" class="btn btn-sm" data-action="remove-pause" data-index="' + i + '" aria-label="' +
          tr('Remove the pause {days}', { days: esc(pauseDays(p)) }) + '">' + tr('Remove') + '</button></div>';
      }).join('') + '</div>') +
      '</div></div>';
    rootEl.querySelector('[type=submit]').focus();
  }

  function savePauses() {
    adapter.saveConfigItems(state.configItems);
    tellLogged(); // the reminder and the widget leave them out
    render();
  }

  function submitPause() {
    var first = document.getElementById('pause-from');
    var from = first.value;
    var to = document.getElementById('pause-to');
    var wrong = !from || from < FIRST_DAY ? first : to.value && to.value < from ? to : null;
    [first, to].forEach(function (field) { field.setAttribute('aria-invalid', String(field === wrong)); });
    if (wrong) {
      wrong.focus();
      return;
    }
    var all = document.getElementById('pause-all');
    var chosen = all && all.checked
      ? Analytics.getFilteredItems(state.configItems, { block: 'habits', includeHidden: false, includeChildren: false })
      : [getItemById(state.pausing)];
    chosen.forEach(function (v) { v.paused = Analytics.addPause(v, from, to.value); });
    closeModal();
    savePauses();
  }

  function removePause(item, index) {
    item.paused = Analytics.pausesText(Analytics.parsePauses(item.paused).filter(function (p, i) { return i !== index; }));
    savePauses();
    renderModal();
  }

  function resumeItems(items) {
    items.forEach(function (v) { v.paused = Analytics.endPause(v, state.today); });
    savePauses();
  }
