  /* ================= SESSION UNDO / REDO ================= */

  var UNDO_MAX = 30;
  var UNDO_CORE_FIELDS = ['mood', 'sleep_hours', 'sleep_source', 'screen_hours', 'no_symptoms_confirmed', 'symptom_time', 'symptom_context', 'auto'];
  var undoSeq = 0;
  var undoToastTimer = null;
  var restoredFlashTimer = null;

  function coreFieldValue(core, key) {
    if (!core || core[key] === undefined || core[key] === null) {
      if (key === 'no_symptoms_confirmed') return false;
      if (key === 'sleep_source') return 'manual';
      return '';
    }
    return key === 'no_symptoms_confirmed' ? Boolean(core[key]) : core[key];
  }

  function snapshotDay(ymd) {
    var core = state.coreMap[ymd];
    var coreSnap = {};
    UNDO_CORE_FIELDS.forEach(function (k) {
      coreSnap[k] = coreFieldValue(core, k);
    });
    var logSnap = {};
    var dayLog = state.logMap[ymd] || {};
    var dayDet = state.detailMap[ymd] || {};
    Object.keys(dayLog).forEach(function (id) {
      var val = Number(dayLog[id] || 0);
      if (val !== 0) {
        logSnap[id] = { value: val, detail: val > 0 ? String(dayDet[id] || '') : '' };
      }
    });
    return { core: coreSnap, log: logSnap };
  }

  function diffDaySnapshots(before, after) {
    var coreBefore = {};
    var coreAfter = {};
    UNDO_CORE_FIELDS.forEach(function (k) {
      if (before.core[k] !== after.core[k]) {
        coreBefore[k] = before.core[k];
        coreAfter[k] = after.core[k];
      }
    });
    var logBefore = {};
    var logAfter = {};
    var seen = {};
    Object.keys(before.log).concat(Object.keys(after.log)).forEach(function (id) {
      if (seen[id]) return;
      seen[id] = true;
      var b = before.log[id] || { value: 0, detail: '' };
      var a = after.log[id] || { value: 0, detail: '' };
      if (b.value !== a.value || b.detail !== a.detail) {
        logBefore[id] = { value: b.value, detail: b.detail };
        logAfter[id] = { value: a.value, detail: a.detail };
      }
    });
    return {
      hasChange: Object.keys(coreBefore).length > 0 || Object.keys(logBefore).length > 0,
      coreBefore: coreBefore,
      coreAfter: coreAfter,
      logBefore: logBefore,
      logAfter: logAfter
    };
  }

  function formatUndoDate(ymd) {
    if (!ymd || ymd === state.today) return '';
    if (ymd === Analytics.addDays(state.today, -1)) return tr('Yesterday');
    return formatShortDate(ymd);
  }

  function formatUndoTitle(name, ymd) {
    var d = formatUndoDate(ymd);
    return d ? name + ' · ' + d : name;
  }

  function formatItemUndoValue(item, val) {
    var n = Number(val || 0);
    if (!item) return n === 0 ? tr('empty') : String(n);
    if (item.item_id === 'met_screen') {
      if (!Analytics.hasValue(val)) return tr('empty');
      if (item.input_type === 'boolean') return Number(val) > 0 ? tr('Yes') : tr('No');
      return formatDuration(Number(val));
    }
    if (item.block === 'metrics' && item.input_type === 'number') {
      var logged = Analytics.loggedNumber(n);
      return logged === null ? tr('empty') : formatHoursValue(logged);
    }
    if (item.block === 'habits') {
      if (item.parent_id) return n > 0 ? '✓' : tr('empty');
      if (n === 0) return tr('empty');
      if (n < 0) return '✗';
      return isScale(item) ? String(n) : '✓';
    }
    if (item.block === 'symptoms') {
      if (n <= 0) return tr('none');
      if (item.input_type === 'scale_0_3') return tr(Seed.SCALE_0_3_LABELS.negative[n] || String(n));
      if (item.input_type === 'scale_0_10') return n + '/10';
      return '✓';
    }
    return n > 0 ? '✓' : tr('empty');
  }

  function describeUndoChange(ymd, opts, diff) {
    var kind = opts.kind || 'item';
    var title;
    var b;
    var a;
    if (kind === 'fill') {
      var count = Object.keys(diff.logAfter).length;
      title = formatUndoTitle(trn(count, '1 habit updated', '{n} habits updated'), ymd);
      return {
        label: title,
        undoneLabel: tr('Restored: {what}', { what: title }),
        redoneLabel: tr('Reapplied: {what}', { what: title })
      };
    }
    if (kind === 'calm') {
      title = formatUndoTitle(tr('Symptoms'), ymd);
      var label = diff.coreAfter.no_symptoms_confirmed ? formatUndoTitle(tr('No symptoms'), ymd) : title;
      return {
        label: label,
        undoneLabel: tr('Restored: {what}', { what: title }),
        redoneLabel: tr('Reapplied: {what}', { what: label })
      };
    }
    if (kind === 'mood') {
      title = formatUndoTitle(tr('Mood'), ymd);
      b = Seed.MOOD_BY_VALUE[diff.coreBefore.mood] ? tr(Seed.MOOD_BY_VALUE[diff.coreBefore.mood].label) : tr('empty');
      a = Seed.MOOD_BY_VALUE[diff.coreAfter.mood] ? tr(Seed.MOOD_BY_VALUE[diff.coreAfter.mood].label) : tr('empty');
      return {
        label: title + ': ' + b + ' → ' + a,
        undoneLabel: tr('Restored: {what}', { what: title + ' → ' + b }),
        redoneLabel: tr('Reapplied: {what}', { what: title + ' → ' + a })
      };
    }
    if (kind === 'sleep') {
      title = formatUndoTitle(tr('Sleep'), ymd);
      b = Analytics.hasValue(diff.coreBefore.sleep_hours) ? formatDuration(diff.coreBefore.sleep_hours) : tr('empty');
      a = Analytics.hasValue(diff.coreAfter.sleep_hours) ? formatDuration(diff.coreAfter.sleep_hours) : tr('empty');
      return {
        label: title + ': ' + b + ' → ' + a,
        undoneLabel: tr('Restored: {what}', { what: title + ' → ' + b }),
        redoneLabel: tr('Reapplied: {what}', { what: title + ' → ' + a })
      };
    }
    if (kind === 'screen') {
      var screenCfg = getItemById('met_screen');
      title = formatUndoTitle(screenCfg ? screenCfg.name : tr('Screen time'), ymd);
      b = formatItemUndoValue(screenCfg, diff.coreBefore.screen_hours);
      a = formatItemUndoValue(screenCfg, diff.coreAfter.screen_hours);
      return {
        label: title + ': ' + b + ' → ' + a,
        undoneLabel: tr('Restored: {what}', { what: title + ' → ' + b }),
        redoneLabel: tr('Reapplied: {what}', { what: title + ' → ' + a })
      };
    }
    if (kind === 'symptom-time') {
      var symItem = getItemById(opts.itemId);
      title = formatUndoTitle(symItem ? symItem.name : tr('Symptoms'), ymd);
      b = opts.beforeTime ? timeLabel(opts.beforeTime) : tr('empty');
      a = opts.afterTime ? timeLabel(opts.afterTime) : tr('empty');
      return {
        label: title + ': ' + b + ' → ' + a,
        undoneLabel: tr('Restored: {what}', { what: title + ' → ' + b }),
        redoneLabel: tr('Reapplied: {what}', { what: title + ' → ' + a })
      };
    }
    var itemId = opts.itemId || Object.keys(diff.logAfter)[0] || '';
    var item = getItemById(itemId);
    title = formatUndoTitle(item ? item.name : tr('Item'), ymd);
    var bSnap = diff.logBefore[itemId];
    var aSnap = diff.logAfter[itemId];
    var bVal = bSnap ? bSnap.value : 0;
    var aVal = aSnap ? aSnap.value : 0;
    if (bVal !== aVal) {
      b = formatItemUndoValue(item, bVal);
      a = formatItemUndoValue(item, aVal);
      return {
        label: title + ': ' + b + ' → ' + a,
        undoneLabel: tr('Restored: {what}', { what: title + ' → ' + b }),
        redoneLabel: tr('Reapplied: {what}', { what: title + ' → ' + a })
      };
    }
    return {
      label: title,
      undoneLabel: tr('Restored: {what}', { what: title }),
      redoneLabel: tr('Reapplied: {what}', { what: title })
    };
  }

  /**
   * Show the floating toast when a user overwrites/clears an existing value, touches a past day, or clears symptoms;
   * quiet new ticks on today still go into the header Undo button without cluttering the screen.
   */
  function isImportantUndoChange(ymd, opts, diff) {
    if (opts.suppressToast) return false;
    if (opts.forceToast) return true;
    if (ymd !== state.today) return true;
    var logIds = Object.keys(diff.logBefore);
    for (var i = 0; i < logIds.length; i++) {
      var snap = diff.logBefore[logIds[i]];
      if (snap.value !== 0 || snap.detail !== '') return true;
    }
    var coreKeys = Object.keys(diff.coreBefore);
    for (var j = 0; j < coreKeys.length; j++) {
      var k = coreKeys[j];
      if (k === 'sleep_source' || k === 'auto') continue;
      var v = diff.coreBefore[k];
      if (typeof v === 'boolean' ? v : Analytics.hasValue(v)) return true;
    }
    return false;
  }

  function showUndoToast(toast, ms) {
    if (undoToastTimer) clearTimeout(undoToastTimer);
    state.undoToast = toast;
    updateUndoUi();
    undoToastTimer = setTimeout(function () {
      undoToastTimer = null;
      state.undoToast = null;
      updateUndoUi();
    }, ms || 6000);
  }

  function hideUndoToast() {
    if (undoToastTimer) {
      clearTimeout(undoToastTimer);
      undoToastTimer = null;
    }
    if (!state.undoToast) return;
    state.undoToast = null;
    updateUndoUi();
  }

  function flashRestored(ymd, itemId) {
    if (restoredFlashTimer) clearTimeout(restoredFlashTimer);
    state.restoredFlash = itemId ? { date: ymd, itemId: itemId } : null;
    if (!state.restoredFlash) return;
    restoredFlashTimer = setTimeout(function () {
      restoredFlashTimer = null;
      state.restoredFlash = null;
      Array.prototype.forEach.call(document.querySelectorAll('.just-restored'), function (el) {
        el.classList.remove('just-restored');
      });
    }, 1200);
  }

  /** Wraps a discrete daily mutation so it can be cleanly undone and redone. */
  function withUndo(ymd, opts, fn) {
    var cfg = opts || {};
    var before = snapshotDay(ymd);
    var res = fn();
    var after = snapshotDay(ymd);
    var diff = diffDaySnapshots(before, after);
    if (!diff.hasChange) return res;
    var desc = describeUndoChange(ymd, cfg, diff);
    var entry = {
      id: ++undoSeq,
      date: ymd,
      itemId: cfg.itemId || '',
      coreBefore: diff.coreBefore,
      coreAfter: diff.coreAfter,
      logBefore: diff.logBefore,
      logAfter: diff.logAfter,
      label: desc.label,
      undoneLabel: desc.undoneLabel,
      redoneLabel: desc.redoneLabel,
      isFill: Boolean(cfg.isFill)
    };
    state.undoStack.push(entry);
    if (state.undoStack.length > UNDO_MAX) state.undoStack.shift();
    state.redoStack = [];
    if (entry.isFill && state.undo) state.undo.entryId = entry.id;
    if (isImportantUndoChange(ymd, cfg, diff)) {
      showUndoToast({ kind: 'change', text: entry.label, entryId: entry.id }, 6000);
    } else if (state.undoToast) {
      hideUndoToast();
    } else {
      updateUndoUi();
    }
    return res;
  }

  /** Applies an exact core + log + detail snapshot to `ymd` without side effects or pushing to undoStack. */
  function applyDaySnapshot(ymd, corePatch, logSnapshot) {
    var nowIso = new Date().toISOString();
    var coreOut = null;
    if (corePatch && Object.keys(corePatch).length > 0) {
      var rec = getOrCreateCore(ymd);
      Object.assign(rec, corePatch, { updated_at: nowIso });
      coreOut = corePatch;
      if (corePatch.no_symptoms_confirmed === true) delete state.symptomsExpandedOverride[ymd];
    }

    var logOut = {};
    var detailOut = {};
    var hasLog = false;
    var hasDetail = false;
    var ids = Object.keys(logSnapshot || {});
    if (ids.length > 0) {
      if (!state.logMap[ymd]) state.logMap[ymd] = {};
      for (var i = 0; i < ids.length; i++) {
        var itemId = ids[i];
        if (!getItemById(itemId)) continue;
        var snap = logSnapshot[itemId];
        var val = Number(snap.value || 0);
        if (Number.isNaN(val)) val = 0;
        var det = val > 0 ? String(snap.detail || '') : '';
        logOut[itemId] = val;
        hasLog = true;

        if (val !== 0) {
          state.logMap[ymd][itemId] = val;
          var row = null;
          for (var j = 0; j < state.dailyLog.length; j++) {
            if (state.dailyLog[j].date === ymd && state.dailyLog[j].item_id === itemId) {
              row = state.dailyLog[j];
              break;
            }
          }
          if (!row) {
            row = { date: ymd, item_id: itemId, value: val, updated_at: nowIso };
            state.dailyLog.push(row);
          } else {
            row.value = val;
            row.updated_at = nowIso;
          }
          if (val > 0 && det.trim() !== '') {
            row.detail = det;
            if (!state.detailMap[ymd]) state.detailMap[ymd] = {};
            state.detailMap[ymd][itemId] = det;
            detailOut[itemId] = det;
            hasDetail = true;
          } else {
            delete row.detail;
            if (state.detailMap[ymd]) delete state.detailMap[ymd][itemId];
            if (val > 0) {
              detailOut[itemId] = '';
              hasDetail = true;
            }
          }
        } else {
          delete state.logMap[ymd][itemId];
          if (state.detailMap[ymd]) delete state.detailMap[ymd][itemId];
          state.dailyLog = state.dailyLog.filter(function (r) {
            return !(r.date === ymd && r.item_id === itemId);
          });
        }
      }
    }

    if (coreOut || hasLog || hasDetail) {
      adapter.queueDayPatch(ymd, coreOut, hasLog ? logOut : null, hasDetail ? detailOut : null);
      tellLogged();
    }
  }

  function undoLast() {
    if (!state.undoStack.length) return;
    var entry = state.undoStack.pop();
    state.redoStack.push(entry);
    if (state.redoStack.length > UNDO_MAX) state.redoStack.shift();
    if (state.undo && state.undo.entryId === entry.id) state.undo = null;
    applyDaySnapshot(entry.date, entry.coreBefore, entry.logBefore);
    flashRestored(entry.date, entry.itemId);
    showUndoToast({
      kind: 'undone',
      text: entry.undoneLabel,
      canUndoMore: state.undoStack.length > 0,
      canRedo: true
    }, 5000);
    render();
    if (state.cellEdit) renderModal();
  }

  function redoLast() {
    if (!state.redoStack.length) return;
    var entry = state.redoStack.pop();
    state.undoStack.push(entry);
    if (state.undoStack.length > UNDO_MAX) state.undoStack.shift();
    applyDaySnapshot(entry.date, entry.coreAfter, entry.logAfter);
    flashRestored(entry.date, entry.itemId);
    showUndoToast({
      kind: 'redone',
      text: entry.redoneLabel,
      canUndoMore: true,
      canRedo: state.redoStack.length > 0
    }, 4500);
    render();
    if (state.cellEdit) renderModal();
  }

  function undoFill() {
    if (!state.undo) return;
    var top = state.undoStack.length ? state.undoStack[state.undoStack.length - 1] : null;
    if (state.undo.entryId && top && top.id === state.undo.entryId) {
      undoLast();
      return;
    }
    var ymd = state.undo.date;
    var cleared = {};
    state.undo.ids.forEach(function (id) { Object.assign(cleared, clearChildrenPatch(ymd, id))[id] = 0; });
    state.undo = null;
    setLogValues(ymd, cleared, null);
  }

  function clearUndoHistory() {
    state.undo = null;
    state.undoStack = [];
    state.redoStack = [];
    state.restoredFlash = null;
    if (restoredFlashTimer) {
      clearTimeout(restoredFlashTimer);
      restoredFlashTimer = null;
    }
    hideUndoToast();
    updateUndoUi();
  }

  function clearUndoForItems(itemIds) {
    if (!itemIds || !itemIds.length) return;
    var hasRemoved = false;
    function touches(entry) {
      if (itemIds.indexOf(entry.itemId) !== -1) return true;
      return itemIds.some(function (id) {
        return Object.prototype.hasOwnProperty.call(entry.logBefore, id) ||
          Object.prototype.hasOwnProperty.call(entry.logAfter, id);
      });
    }
    state.undoStack = state.undoStack.filter(function (e) {
      if (touches(e)) {
        hasRemoved = true;
        return false;
      }
      return true;
    });
    state.redoStack = state.redoStack.filter(function (e) { return !touches(e); });
    if (hasRemoved && state.undoToast && state.undoToast.entryId) hideUndoToast();
    updateUndoUi();
  }

  function updateUndoUi() {
    var btn = document.getElementById('undo-btn');
    var canUse = !state.loading && !state.picker && !state.phoneStep && !state.tour;
    if (btn) {
      var showBtn = canUse && state.undoStack.length > 0;
      btn.hidden = !showBtn;
      if (showBtn) {
        var top = state.undoStack[state.undoStack.length - 1];
        var label = tr('Undo: {what}', { what: top.label });
        btn.setAttribute('aria-label', label);
        btn.title = label;
      }
    }

    var box = document.getElementById('undo-toast-root');
    if (!box) return;
    var t = state.undoToast;
    var showToast = Boolean(t) && canUse && !isModalOpen();
    if (!showToast) {
      if (box.innerHTML !== '') box.innerHTML = '';
      return;
    }
    var actions = '';
    if (t.kind === 'change') {
      actions =
        '<button type="button" class="btn btn-sm btn-primary" data-action="undo-change">' + tr('Undo') + '</button>' +
        '<button type="button" class="btn btn-sm" data-action="dismiss-undo" aria-label="' + tr('Close') + '">✕</button>';
    } else {
      actions =
        (t.canUndoMore ? '<button type="button" class="btn btn-sm btn-primary" data-action="undo-change">' + tr('Undo') + '</button>' : '') +
        (t.canRedo ? '<button type="button" class="btn btn-sm" data-action="redo-change">' + tr('Redo') + '</button>' : '') +
        '<button type="button" class="btn btn-sm" data-action="dismiss-undo" aria-label="' + tr('Close') + '">✕</button>';
    }
    var html =
      '<div class="undo-toast">' +
      '<span class="undo-toast-text" role="status">' + esc(t.text) + '</span>' +
      '<div class="undo-toast-actions">' + actions + '</div>' +
      '</div>';
    if (box.innerHTML === html) return;
    var active = document.activeElement;
    var wasInside = active && box.contains(active);
    var prevAction = wasInside ? active.getAttribute('data-action') : '';
    box.innerHTML = html;
    if (wasInside) {
      var target = (prevAction && box.querySelector('[data-action="' + CSS.escape(prevAction) + '"]')) ||
        box.querySelector('[data-action="undo-change"]') ||
        box.querySelector('[data-action="redo-change"]') ||
        box.querySelector('[data-action="dismiss-undo"]');
      if (target) target.focus({ preventScroll: true });
    }
  }
