  /* ================= RENDER & EVENT DELEGATION ================= */

  /** Selector that finds the same control again after the HTML is regenerated. */
  function focusSelector(el) {
    if (!el || !document.getElementById('app-root').contains(el)) return '';
    if (el.id) return '#' + CSS.escape(el.id);
    if (!el.hasAttribute('data-action')) return '';
    return Array.prototype.map.call(el.attributes, function (a) {
      return a.name.indexOf('data-') === 0 ? '[' + a.name + '="' + CSS.escape(a.value) + '"]' : '';
    }).join('');
  }

  /** Redraws while keeping focus, caret and grid scroll position. */
  function render() {
    var active = document.activeElement;
    var selector = focusSelector(active);
    var caret = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    var oldGrid = document.querySelector('.grid-scroll-shell');
    var oldMonth = oldGrid ? oldGrid.getAttribute('data-month') : '';
    var oldLeft = oldGrid ? oldGrid.scrollLeft : 0;
    var oldTop = oldGrid ? oldGrid.scrollTop : 0;

    renderContent();
    updateTour();
    tellLogged();

    var grid = document.querySelector('.grid-scroll-shell');
    if (grid) {
      if (grid.getAttribute('data-month') === oldMonth) {
        grid.scrollLeft = oldLeft;
        grid.scrollTop = oldTop;
      } else {
        var todayHead = grid.querySelector('th.today-col');
        var sticky = grid.querySelector('th.grid-sticky-col');
        grid.scrollLeft = todayHead
          ? todayHead.offsetLeft + todayHead.offsetWidth * (sticky ? 2 : 1) - grid.clientWidth
          : 0;
        if (sticky && grid.scrollLeft < 0) grid.scrollLeft = 0;
      }
    }

    var next = selector ? document.querySelector(selector) : null;
    if (next && next !== document.activeElement) {
      next.focus({ preventScroll: true });
      if (caret !== null && typeof next.setSelectionRange === 'function') {
        try {
          next.setSelectionRange(caret, caret);
        } catch (e) {
          // date fields have no caret
        }
      }
    }
  }

  function renderContent() {
    renderNavState();
    updateSyncBadge();
    updateUndoUi();
    var rootEl = document.getElementById('app-root');
    if (!rootEl) return;

    if (state.loading) {
      rootEl.innerHTML = '<div class="card">' + tr('Loading…') + '</div>';
      return;
    }
    if (state.loadError) {
      rootEl.innerHTML =
        '<div class="card"><h2 class="card-title">' + tr('Could not read your data') + '</h2>' +
        '<p class="card-subtitle">' + esc(tr(state.loadError)) + '</p>' +
        '<button type="button" class="btn btn-primary" data-action="reload-data">' + tr('Retry') + '</button></div>';
      return;
    }
    document.body.classList.toggle('picking', Boolean(state.picker) || state.phoneStep);
    rootEl.classList.toggle('wide', ['today', 'month'].indexOf(state.activeTab) !== -1 && !state.picker);
    if (state.picker) {
      rootEl.innerHTML = state.welcome ? renderWelcome() : renderPicker();
      return;
    }
    if (state.phoneStep) {
      rootEl.innerHTML = renderPhoneStep();
      return;
    }

    if (state.activeTab === 'today') rootEl.innerHTML = renderTodayView();
    else if (state.activeTab === 'month') rootEl.innerHTML = renderMonthView();
    else if (state.activeTab === 'stats') rootEl.innerHTML = renderStatsView();
    else if (state.activeTab === 'settings') rootEl.innerHTML = renderSettingsView();
    else rootEl.innerHTML = renderListView();
  }

  function showTab(tab) {
    if (tab === 'settings' && state.activeTab !== 'settings') state.previousTab = state.activeTab;
    state.activeTab = tab;
    state.itemQuery = '';
    hideUndoToast();
    render();
    window.scrollTo(0, 0);
  }

  function isModalOpen() {
    return Boolean(state.promptDialog || state.modalItem || state.scalePick || state.numberPick || state.cellEdit || state.itemMenu || state.pausing || state.restoring || state.resetting || state.exporting || state.locking || state.feedback);
  }

  /** The back button of the phone. Returns false when there is nowhere to go back to: the app closes. */
  function goBack() {
    if (state.promptDialog) resolveDialog(false);
    else if (isModalOpen()) closeModal();
    else if (state.picker && !state.picker.first) {
      state.picker = null;
      render();
    } else if (state.picker || state.phoneStep) return false;
    else if (state.tour) {
      if (state.tour.step > 0) showTourStep(state.tour.step - 1);
      else endTour(true);
    }
    else if (state.activeTab === 'settings') showTab(state.previousTab);
    else if (state.activeTab !== 'today') showTab('today');
    else return false;
    return true;
  }

  function setSleep(ymd, value) {
    setCoreFields(ymd, { sleep_hours: value, sleep_source: 'manual' });
  }
