  /** In the Android app, pulling the page down from the top asks at once for what is new. In a browser it reloads the page. */
  function setupPull() {
    var ENOUGH = 70;
    var mark = document.createElement('div');
    var from = null;
    var pulled = 0;
    var working = false;
    mark.className = 'pull-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v4.5h-4.5"/></svg>';
    document.body.appendChild(mark);

    function place(y) {
      mark.style.transform = 'translate(-50%, ' + y + 'px) rotate(' + y * 3 + 'deg)';
      mark.style.opacity = Math.min(1, y / ENOUGH);
    }

    function canPull(e) {
      if (working || e.touches.length !== 1 || window.scrollY > 0 || state.picker || document.querySelector('.modal-card') || e.target.closest('.drag-handle')) return false;
      for (var el = e.target; el && el !== document.body; el = el.parentElement) {
        if (el.scrollTop > 0) return false; // a list that scrolls by itself
      }
      return true;
    }

    document.addEventListener('touchstart', function (e) {
      from = canPull(e) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      pulled = 0;
    }, { passive: true });

    document.addEventListener('touchmove', function (e) {
      if (!from) return;
      var dx = Math.abs(e.touches[0].clientX - from.x);
      var dy = e.touches[0].clientY - from.y;
      if (!pulled && (dy < -4 || dx > Math.max(dy, 8))) from = null; // scrolling down, or sideways
      if (!from || dy < 8) return;
      if (e.cancelable) e.preventDefault();
      pulled = Math.min(110, dy / 2);
      mark.classList.add('moving');
      place(pulled);
    }, { passive: false });

    function release() {
      if (!from) return;
      from = null;
      mark.classList.remove('moving');
      if (pulled < ENOUGH) return place(0);
      working = true;
      place(ENOUGH);
      mark.classList.add('working');
      if (phone.refresh) phone.refresh(); // sleep, steps and the rest: they arrive with TrackerPage.resume()
      Promise.all([cloudIsOn() ? cloud.sync() : null, new Promise(function (r) { setTimeout(r, 700); })]).then(function () {
        working = false;
        mark.classList.remove('working');
        place(0);
      });
    }

    document.addEventListener('touchend', release);
    document.addEventListener('touchcancel', function () {
      pulled = 0;
      release();
    });
  }

  function setupListeners() {
    setupDragging();
    // Phone rotated or window resized: charts must be redrawn at the other size.
    phoneQuery.addEventListener('change', render);
    darkQuery.addEventListener('change', function () { applyTheme(prefs.theme); });

    document.addEventListener('click', function (e) {
      var navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        showTab(navBtn.getAttribute('data-nav'));
        return;
      }

      if (e.target.id === 'sync-status-btn' && state.syncStatus === 'error') {
        if (state.syncError) showAlert(tr(state.syncError));
        adapter.flush();
        return;
      }
      if (e.target.id === 'sync-status-btn' && state.demo) {
        leaveDemo();
        return;
      }
      if (e.target.id === 'sync-status-btn' && cloudIsOn()) {
        if (!cloudAsks()) cloud.sync();
        else if (cloud.status().problem.code === 'signin') connectCloud();
        else showTab('settings');
        return;
      }

      if (e.target.id === 'dialog-backdrop') {
        resolveDialog(false);
        return;
      }

      if (e.target.id === 'modal-backdrop') {
        closeModal();
        return;
      }

      var actBtn = e.target.closest('[data-action]');
      var tipArea = actBtn ? null : e.target.closest('.tip-area');
      if (tipArea && !e.target.closest('.chart-tip')) {
        showChartTip(tipArea, e.clientX, e.clientY);
      } else if (actBtn) {
        handleAction(actBtn.getAttribute('data-action'), actBtn);
      }
    });

    document.addEventListener('keydown', function (e) {
      if (!isModalOpen()) {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !state.loading && !state.picker && !state.phoneStep && !state.tour) {
          var activeEl = document.activeElement;
          var inText = activeEl && (activeEl.isContentEditable || activeEl.tagName === 'TEXTAREA' ||
            (activeEl.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset)$/i.test(activeEl.type)));
          if (!inText) {
            var key = String(e.key || '').toLowerCase();
            if (key === 'z' && !e.shiftKey && state.undoStack.length > 0) {
              e.preventDefault();
              undoLast();
            } else if (((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) && state.redoStack.length > 0) {
              e.preventDefault();
              redoLast();
            }
          }
        }
        return;
      }
      if (e.key === 'Escape') {
        if (state.promptDialog) resolveDialog(false);
        else closeModal();
      } else if (e.key === 'Tab') {
        // Focus stays inside the topmost dialog while it is open.
        var scope = state.promptDialog ? '#dialog-root .modal-card' : '#modal-root .modal-card';
        var items = Array.prototype.filter.call(
          document.querySelectorAll(scope + ' button, ' + scope + ' input, ' + scope + ' select, ' + scope + ' textarea, ' + scope + ' summary'),
          function (el) { return !el.disabled && el.offsetParent !== null && el.tabIndex !== -1; }
        );
        var edge = e.shiftKey ? items[0] : items[items.length - 1];
        if (document.activeElement === edge) {
          e.preventDefault();
          (e.shiftKey ? items[items.length - 1] : items[0]).focus();
        }
      }
    });

    // While typing, save without redrawing
    document.addEventListener('input', function (e) {
      lastTyped = Date.now();
      var ymd = state.selectedDate;
      if (e.target.id === 'note-search') {
        state.noteQuery = e.target.value;
        document.getElementById('note-list').innerHTML = renderNotesList();
      } else if (e.target.id === 'details-search') {
        state.detailsQuery = e.target.value;
        var detList = document.getElementById('details-entries-list');
        if (detList) detList.innerHTML = renderDetailsEntriesList();
      } else if (e.target.id === 'item-search') {
        state.itemQuery = e.target.value;
        document.getElementById('item-lists').innerHTML = renderItemLists();
      } else if (e.target.id === 'fb-message') {
        if (state.feedback) state.feedback.message = e.target.value;
        var fbCount = document.getElementById('fb-counter');
        if (fbCount) fbCount.textContent = e.target.value.length + ' / 2000';
      } else if (e.target.id === 'fb-contact') {
        if (state.feedback) state.feedback.contact = e.target.value;
      } else if (e.target.id === 'pulse-note') {
        state.pulseMessage = e.target.value;
      } else if (e.target.id === 'daily-note-input') {
        setCoreFields(ymd, { note: e.target.value }, true);
      } else if (e.target.id === 'symptom-context-input') {
        setCoreFields(ymd, { symptom_context: e.target.value }, true);
      } else if (e.target.hasAttribute('data-item-detail')) {
        var detItemId = e.target.getAttribute('data-item-detail');
        var detDate = e.target.getAttribute('data-date') || ymd;
        setLogDetail(detDate, detItemId, e.target.value, true);
        var detTextNow = (state.detailMap[detDate] && state.detailMap[detDate][detItemId]) || '';
        var cellBtn = document.querySelector('.day-cell[data-id="' + CSS.escape(detItemId) + '"][data-date="' + CSS.escape(detDate) + '"]');
        if (cellBtn) {
          var hasAnyDet = Boolean(detTextNow) ||
            childItemsOf(detItemId, false).some(function (k) { return habitValue(k.item_id, detDate) > 0; });
          cellBtn.classList.toggle('has-detail', hasAnyDet);
        }
        var gridBtn = document.querySelector('.grid-cell-btn[data-id="' + CSS.escape(detItemId) + '"][data-date="' + CSS.escape(detDate) + '"]');
        if (gridBtn) {
          gridBtn.classList.toggle('has-detail', Boolean(detTextNow));
          var detCfg = getItemById(detItemId);
          if (detCfg) gridBtn.title = formatDisplayDate(detDate) + ' — ' + detCfg.name + (detTextNow ? ': ' + detTextNow : '');
        }
      }
    });

    /** Number fields are saved on leaving the field, so a half-typed "7:" is not parsed. */
    function commitNumber(el) {
      el.removeAttribute('data-draft');
      var error = el.closest('.metric-box').querySelector('.field-error');
      if (error) error.remove();
      var ymd = state.selectedDate;
      var isMetric = el.hasAttribute('data-metric-id');
      var max = el.id === 'sleep-input' || el.id === 'screen-input' ? 24 : 100000;
      var val = Analytics.parseHours(el.value);
      if (Number.isNaN(val) || val > max) {
        el.setAttribute('aria-invalid', 'true');
        el.closest('.stepper-row').insertAdjacentHTML('afterend', '<small class="field-error" role="alert">' +
          (isMetric ? tr('Enter a number, for example 3 or 2.5') : tr('Enter hours, for example 7.5 or 7:30 (maximum {max})', { max: max })) + '</small>');
        return;
      }
      if (isMetric) {
        var mId = el.getAttribute('data-metric-id');
        var patch = {};
        patch[mId] = Analytics.numberToLog(val);
        withUndo(ymd, { kind: 'item', itemId: mId }, function () {
          setLogValues(ymd, patch, null, true);
        });
      } else if (el.id === 'sleep-input') {
        withUndo(ymd, { kind: 'sleep' }, function () {
          setCoreFields(ymd, { sleep_hours: val, sleep_source: 'manual' }, true);
        });
      } else {
        withUndo(ymd, { kind: 'screen', itemId: 'met_screen' }, function () {
          setCoreFields(ymd, { screen_hours: val }, true);
        });
      }
      // No render(): this event fires while another button is already being tapped, and
      // replacing the HTML at that moment would lose the tap.
      el.removeAttribute('aria-invalid');
      el.value = isMetric ? formatHoursValue(val) : formatClock(val);
      var box = el.closest('.metric-box');
      Array.prototype.forEach.call(box.querySelectorAll('.qchip'), function (chip) {
        var on = val !== '' && Number(chip.getAttribute('data-val')) === val;
        chip.classList.toggle('active', on);
        chip.setAttribute('aria-pressed', on);
      });
      var label = box.querySelector('.metric-label');
      var pill = label.querySelector('.auto-pill');
      if (pill) pill.remove();
      var field = fieldOfInput(el);
      label.insertAdjacentHTML('beforeend', autoPill(state.coreMap[ymd], state.logMap[ymd] || {}, field));
      var item = getItemById(isMetric ? el.getAttribute('data-metric-id') : 'met_screen');
      var note = box.querySelector('.goal-note');
      if (note) note.outerHTML = goalNote(item, val);
      if (isMetric && item && (item.detail_mode === 'note' || item.detail_mode === 'both' || box.querySelector('.metric-detail-row'))) {
        var existingDet = box.querySelector('.metric-detail-row');
        var wantDet = val !== '' && Number(val) > 0 && (item.detail_mode === 'note' || item.detail_mode === 'both' || Boolean(state.detailMap[ymd] && state.detailMap[ymd][item.item_id]));
        if (wantDet && !existingDet) {
          var curDet = (state.detailMap[ymd] && state.detailMap[ymd][item.item_id]) || '';
          box.insertAdjacentHTML('beforeend',
            '<div class="metric-detail-row"><input type="text" class="text-input habit-detail-input" id="item-detail-' + esc(item.item_id) + '" data-item-detail="' + esc(item.item_id) + '" value="' + esc(curDet) + '" maxlength="200" placeholder="' + esc(item.detail_prompt || tr('Write a detail…')) + '" aria-label="' + esc(item.name + ': ' + (item.detail_prompt || tr('Detail'))) + '" /></div>');
        } else if (!wantDet && existingDet) {
          existingDet.remove();
        }
      }
    }

    /** Leaving the app does not leave the field, and the page may never come back. */
    commitTyping = function () {
      var el = document.activeElement;
      if (el && el.classList.contains('stepper-input') && (el.value !== el.defaultValue || el.hasAttribute('data-draft'))) commitNumber(el);
    };

    document.addEventListener('focusout', function (e) {
      if (e.target.isConnected && e.target.hasAttribute('data-draft')) commitNumber(e.target);
    });

    // Coming back from the choice of a file redraws the page, and the event of a removed field stops there.
    document.addEventListener('click', function (e) {
      if (e.target.type !== 'file') return;
      e.target.onchange = function (chosen) {
        if (!chosen.target.isConnected) onChange(chosen);
      };
    });

    document.addEventListener('change', onChange);

    /** While a date is typed it is empty at first, then its year is 0002, 0020 and 0202: only the last one is a day. */
    function isWholeDate(el) {
      return el.value >= el.min && el.value !== '';
    }

    function onChange(e) {
      var id = e.target.id;
      if (e.target.hasAttribute('data-export')) {
        if (e.target.type !== 'date' || isWholeDate(e.target)) setExport(e.target.getAttribute('data-export'), e.target.type === 'checkbox' ? e.target.checked : e.target.value);
      } else if (id === 'sleep-input' || id === 'screen-input' || e.target.hasAttribute('data-metric-id')) {
        commitNumber(e.target);
      } else if (id === 'today-date-picker' && isWholeDate(e.target)) {
        var picked = e.target.value > state.today ? state.today : e.target.value;
        state.selectedDate = picked;
        state.weekAnchorDate = picked;
        render();
      } else if (id === 'grid-block-filter') {
        state.gridBlockFilter = e.target.value;
        render();
      } else if (id === 'grid-show-hidden') {
        state.gridShowHidden = e.target.checked;
        render();
      } else if (id === 'grid-show-details') {
        state.gridShowDetails = e.target.checked;
        render();
      } else if (id === 'stats-period-select') {
        state.statsPeriod = e.target.value;
        render();
      } else if (id === 'stats-include-hidden') {
        state.statsIncludeHidden = e.target.checked;
        render();
      } else if (id === 'highlight-select') {
        state.highlightId = e.target.value;
        render();
      } else if (id === 'focus-select') {
        state.focusSymptomId = e.target.value;
        render();
      } else if (id === 'details-item-select') {
        state.detailsItemId = e.target.value;
        state.detailsQuery = '';
        render();
      } else if (id === 'impact-factor-select') {
        state.impactFactorCat = e.target.value;
        render();
      } else if (id === 'impact-outcome-select') {
        state.impactOutcome = e.target.value;
        render();
      } else if (id === 'impact-lag-select') {
        state.impactLag = Number(e.target.value);
        render();
      } else if (id === 'pref-theme') {
        applyTheme(e.target.value);
        adapter.savePrefs(prefs);
      } else if (id === 'pref-language') {
        chooseLanguage(e.target.value);
      } else if (id === 'pref-calendar-time') {
        prefs.calendarTime = e.target.value;
        adapter.savePrefs(prefs);
      } else if (id === 'pref-day-end') {
        share('dayEnd', Number(e.target.value));
        useSetting('dayEnd', Number(e.target.value));
        render();
      } else if (id === 'pref-reminder' || id === 'pref-reminder-time') {
        // Choosing a time also turns it on: nobody picks one for a reminder they do not want.
        if (id === 'pref-reminder-time') document.getElementById('pref-reminder').checked = true;
        var rings = document.getElementById('pref-reminder').checked;
        var ringsAt = document.getElementById('pref-reminder-time').value || '21:30';
        setReminder(rings, ringsAt);
        render();
      } else if (id === 'pref-yesterday' || id === 'pref-yesterday-time') {
        var asksAt = document.getElementById('pref-yesterday-time'); // there only while it is on
        setYesterday(document.getElementById('pref-yesterday').checked, (asksAt && asksAt.value) || (readTime(shared().yesterday) || {}).time || '10:00');
        render();
      } else if (id === 'lock-show') {
        ['lock-password', 'lock-again'].forEach(function (name) {
          var field = document.getElementById(name);
          if (field) field.type = e.target.checked ? 'text' : 'password';
        });
      } else if (id === 'pref-lock') {
        phone.setLock(e.target.checked); // it asks to unlock first, then tells how it went with resume()
      } else if (id === 'pref-updates') {
        phone.tellUpdates(e.target.checked);
        render();
      } else if (id === 'pref-feedback-prompts') {
        prefs.feedbackPrompts = e.target.checked;
        share('feedbackPrompts', e.target.checked);
        adapter.savePrefs(prefs);
        render();
      } else if (id === 'pref-usage-ping') {
        prefs.usagePing = e.target.checked;
        share('usagePing', e.target.checked);
        if (!prefs.usagePing) {
          delete prefs.usageAnonId;
          delete prefs.lastPingDay;
        }
        adapter.savePrefs(prefs);
        if (prefs.usagePing) maybeSendUsagePing();
        render();
      } else if (e.target.name === 'm-aim') {
        document.getElementById('m-goal').value = ''; // three times to reach are not three times to allow
        updateModalFields();
      } else if (id === 'm-type' || id === 'm-limit') {
        updateModalFields();
        if (id === 'm-limit' && e.target.value) document.getElementById('m-limit-value').focus();
      } else if (id === 'm-detail-mode') {
        updateModalFields();
        if (e.target.value) document.getElementById('m-detail-prompt').focus();
      } else if (id === 'm-parent') {
        if (e.target.value) document.getElementById('m-type').value = 'boolean';
        updateModalFields();
      } else if (e.target.name === 'm-block') {
        document.getElementById('m-type').value = { symptoms: 'scale_0_3', metrics: 'number', habits: 'boolean' }[e.target.value];
        document.getElementById('m-parent').value = '';
        updateModalFields();
      } else if (id === 'import-json-input' && e.target.files && e.target.files[0]) {
        restoreBackup(e.target.files[0]);
        e.target.value = '';
      } else if (id === 'import-fitbit-input' && e.target.files && e.target.files[0]) {
        importSleep(Array.prototype.slice.call(e.target.files));
        e.target.value = '';
      } else if (id === 'import-apple-input' && e.target.files && e.target.files[0]) {
        importAppleHealth(e.target.files[0]);
        e.target.value = '';
      } else if (id === 'import-diary-what') {
        state.diaryWhat = e.target.value;
        share('diary', e.target.value);
      } else if (id === 'import-diary-input' && e.target.files && e.target.files[0]) {
        importTimeDiary(e.target.files[0], state.diaryWhat);
        e.target.value = '';
      }
    }

    document.addEventListener('submit', function (e) {
      if (e.target.hasAttribute('data-pick-form')) {
        e.preventDefault();
        addPick(e.target);
        return;
      }
      if (e.target.hasAttribute('data-detail-form')) {
        e.preventDefault();
        addDetail(e.target);
        return;
      }
      if (e.target.hasAttribute('data-quick-detail-form')) {
        e.preventDefault();
        addQuickDetail(e.target);
        return;
      }
      if (e.target.id === 'lock-form') {
        e.preventDefault();
        submitLock();
        return;
      }
      if (e.target.id === 'pause-form') {
        e.preventDefault();
        submitPause();
        return;
      }
      if (e.target.id === 'grid-number-form') {
        e.preventDefault();
        submitGridNumber();
        return;
      }
      if (e.target.id === 'feedback-form') {
        e.preventDefault();
        submitFeedback();
        return;
      }
      if (e.target.id !== 'item-modal-form') return;
      e.preventDefault();
      var name = document.getElementById('m-name').value.trim();
      if (!name) return;
      var block = modalBlock();
      var group = document.getElementById('m-group').value;
      var type = document.getElementById('m-type').value;
      var limit = block === 'metrics' && type === 'number' ? document.getElementById('m-limit').value : '';
      var limitValue = limit ? Analytics.parseHours(document.getElementById('m-limit-value').value) : '';
      if (limit && !(limitValue > 0 && limitValue <= 100000)) {
        document.getElementById('m-limit-value').setAttribute('aria-invalid', 'true');
        document.getElementById('m-limit-value').focus();
        return;
      }
      var parentRaw = (block === 'habits' || block === 'symptoms') ? document.getElementById('m-parent').value : '';
      var parentItem = parentRaw ? getItemById(parentRaw) : null;
      var parentId = parentItem && parentItem.block === block && !parentItem.parent_id ? parentItem.item_id : '';
      // For a habit: something to do or to avoid.
      var polarity = parentId ? optionPolarity(block)
        : block === 'habits' ? (modalAvoid() ? 'negative' : 'positive')
        : limit === 'least' ? 'positive' : 'negative';
      var obRaw = block === 'habits' && !parentId ? document.getElementById('m-goal').value : '';
      var goal = obRaw ? Number(obRaw) : '';
      var detailMode = !parentId && state.modalItem.item_id !== 'met_screen' ? document.getElementById('m-detail-mode').value : '';
      if (block === 'metrics' && detailMode !== 'note') detailMode = '';
      var hasKids = !state.modalItem.isNew && state.configItems.some(function (v) { return v.parent_id === state.modalItem.item_id; });
      var detailPrompt = !parentId && state.modalItem.item_id !== 'met_screen' && (detailMode || hasKids)
        ? document.getElementById('m-detail-prompt').value.trim().slice(0, 80)
        : '';

      var added = null;
      var ready = Promise.resolve(true);
      var same = sameOption(parentId, name, state.modalItem.isNew ? null : getItemById(state.modalItem.item_id));
      if (state.modalItem.isNew && same) {
        setItemActive(same, true);
      } else if (state.modalItem.isNew) {
        added = Object.assign(newItem(block, name), {
          group: parentId ? parentItem.group : group,
          input_type: type,
          weekly_goal: goal,
          daily_goal: limitValue,
          polarity: polarity,
          parent_id: parentId,
          detail_mode: detailMode,
          detail_prompt: detailPrompt
        });
      } else {
        var existing = getItemById(state.modalItem.item_id);
        if (existing) {
          ready = askJoinOption(same).then(function (ok) {
            return ok && changeInputType([existing], type);
          }).then(function (ok) {
            return ok && changeParent(existing, parentId);
          }).then(function (ok) {
            if (!ok) {
              adapter.saveConfigItems(state.configItems); // the first question may have been accepted
              return false;
            }
            if (existing.block !== block || existing.input_type !== type) clearUndoForItems([existing.item_id]);
            existing.name = name;
            if (existing.block === block && existing.polarity && block !== 'habits' && !limit && !parentId) polarity = existing.polarity;
            if (existing.block !== block) existing.order = newItem(block, name).order;
            existing.block = block;
            existing.group = parentId ? parentItem.group : group;
            existing.input_type = type;
            existing.polarity = polarity;
            existing.weekly_goal = goal;
            existing.daily_goal = limitValue;
            existing.detail_mode = detailMode;
            existing.detail_prompt = detailPrompt;
            if (same) joinOption(existing, same);
            return true;
          });
        }
      }
      ready.then(function (ok) {
        if (!ok) return;
        if (added) state.configItems.push(added);
        renumber(block);
        closeModal();
        adapter.saveConfigItems(state.configItems);
        // Symptoms and numbers are in the part of Today that may be closed: what was just added has to be seen.
        var isBelow = added && block !== 'habits' && state.activeTab === 'today';
        if (isBelow && !prefs.moreOpen) {
          prefs.moreOpen = true;
          adapter.savePrefs(prefs);
        }
        render();
        var place = isBelow && document.querySelector('[data-id="' + CSS.escape(added.item_id) + '"]');
        if (place) place.scrollIntoView({ block: 'center' });
      });
    });
  }
