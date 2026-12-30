  function openPicker(isFirst) {
    // Locally, with no logged days, start again from the latest initial list.
    var base = isFirst && state.mode === 'local' ? Seed.cloneInitialConfigItems() : Analytics.getFilteredItems(state.configItems, { includeHidden: true });
    var items = localizeItems(Seed.withSuggestions(base, state.demo));
    state.configItems.forEach(function (v) {
      if (!items.some(function (x) { return x.item_id === v.item_id; })) items.push(Object.assign({}, v));
    });
    state.picker = { first: isFirst, items: items, sets: null };
    if (isFirst && Seed.STARTER_SETS) {
      items.forEach(function (v) { setItemActive(v, false); });
      state.picker.sets = {};
      toggleSet(Seed.STARTER_SETS[0].key);
    }
  }

  /** Turns a starter set on or off. An item that is also in another chosen set stays. */
  function toggleSet(key) {
    var sets = state.picker.sets;
    sets[key] = !sets[key];
    var kept = {};
    Seed.STARTER_SETS.forEach(function (s) {
      if (sets[s.key]) s.ids.forEach(function (id) { kept[id] = true; });
    });
    var changed = Seed.STARTER_SETS.filter(function (s) { return s.key === key; })[0];
    state.picker.items.forEach(function (v) {
      if (changed.ids.indexOf(v.item_id) !== -1) setItemActive(v, Boolean(kept[v.item_id]));
    });
  }

  function pickerCount() {
    return state.picker.items.filter(function (v) { return v.active && !v.parent_id; }).length;
  }

  function pickerCountText() {
    var n = pickerCount();
    if (!state.picker.first) return trn(n, 'Save with {n} item', 'Save with {n} items');
    return n === 0 ? tr('Start with mood and sleep only') : trn(n, 'Start with {n} item', 'Start with {n} items');
  }

  function renderPickerChip(v) {
    return '<button type="button" class="pick-chip" data-action="pick-item" data-id="' + esc(v.item_id) + '" aria-pressed="' + v.active + '">' + esc(v.name) + '</button>';
  }

  function renderPickerBlocks(p) {
    return [
      ['habits', tr('Habits'), tr('Things you would like to do more often, or to avoid'), tr('E.g. Play the guitar')],
      ['symptoms', tr('Symptoms'), tr('Things you want to keep an eye on'), tr('E.g. Insomnia')],
      ['metrics', tr('Numbers'), tr('Hours or amounts to log'), tr('E.g. Glasses of water')]
    ].map(function (b) {
      var items = p.items.filter(function (v) { return v.block === b[0] && !v.parent_id; });
      return (
        '<section class="card" data-pick-block="' + b[0] + '">' +
        '<h2 class="card-title">' + b[1] + '</h2><div class="card-subtitle">' + b[2] + '</div>' +
        splitByGroup(items, b[0]).map(function (g) {
          return (g.label ? '<div class="habit-group-title pick-title">' + esc(g.label) + '</div>' : '<div class="pick-title"></div>') +
            '<div class="pick-row">' + g.items.map(renderPickerChip).join('') + '</div>';
        }).join('') +
        '<form class="pick-add" data-pick-form="' + b[0] + '">' +
        '<input type="text" class="text-input" maxlength="60" aria-label="' + tr('Add your own') + ': ' + b[1] + '" placeholder="' + esc(b[3]) + '" />' +
        '<button type="submit" class="btn">' + tr('Add') + '</button></form>' +
        '</section>'
      );
    }).join('');
  }

  function renderPicker() {
    var p = state.picker;
    var byId = {};
    p.items.forEach(function (v) { byId[v.item_id] = v; });
    var one = Boolean(state.expanded.pickOne);
    var sets = p.sets
      ? '<div class="set-grid">' + Seed.STARTER_SETS.map(function (s) {
          return '<button type="button" class="set-card" data-action="pick-set" data-key="' + s.key + '" aria-pressed="' + Boolean(p.sets[s.key]) + '"><strong>' + esc(tr(s.label)) + '</strong>' +
            '<small>' + esc(s.ids.map(function (id) { return byId[id] ? byId[id].name : tr(Seed.nameOf(id)); }).join(' · ')) + '</small></button>';
        }).join('') + '</div>' +
        '<button type="button" class="more-toggle" data-action="toggle-more" data-key="pickOne" aria-expanded="' + one + '"><span><strong>' + tr('Choose one by one') + '</strong><small>' + tr('Or add something of your own') + '</small></span>' +
        '<i aria-hidden="true">' + (one ? '▴' : '▾') + '</i></button>'
      : '';

    return (
      '<section class="card pick-intro">' +
      '<h1 class="pick-heading">' + (p.first ? tr('What do you want to keep track of?') : tr('Choose your items')) + '</h1>' +
      '<div class="card-subtitle">' +
      (p.first
        ? tr('Mood and sleep are always there. A short list is easier to keep up, and you can change it any time.')
        : tr('Removing an item does not delete the days already logged.')) +
      '</div>' +
      (p.first && state.mode === 'local'
        ? '<div class="pick-links"><button type="button" class="btn btn-sm" data-action="tour-start">' + tr('Show me how it works') + '</button>' + renderPickLinks() + '</div>'
        : '') +
      '</section>' +
      (p.first ? renderHomeScreenTip() : '') +
      sets +
      (!p.sets || one ? renderPickerBlocks(p) : '') +
      '<div class="pick-bar">' +
      (p.first ? '' : '<button type="button" class="btn" data-action="cancel-picker">' + tr('Cancel') + '</button>') +
      '<button type="button" class="btn btn-solid" data-action="save-picker" id="pick-save">' + pickerCountText() + '</button>' +
      '</div>'
    );
  }

  /** Android app only, after the first choice: what the phone can do. Everything here can wait. */
  function renderPhoneStep() {
    var info = phoneInfo();
    return (
      '<section class="card pick-intro"><h1 class="pick-heading">' + tr('Make it easier to remember') + '</h1>' +
      '<div class="card-subtitle">' + tr('You can change it later in Settings (⚙), where sleep, steps and heart rate can also fill in by themselves.') + '</div></section>' +
      settingsCard(tr('When should it remind you?'), (info.reminder || {}).on ? renderReminder(info) : renderRemindChoice()) +
      renderWidgetCard(info) +
      '<div class="pick-bar"><button type="button" class="btn btn-solid" data-action="finish-setup">' + tr('Start') + '</button></div>'
    );
  }

  function togglePick(id, btn) {
    var item = state.picker.items.filter(function (v) { return v.item_id === id; })[0];
    if (!item) return;
    setItemActive(item, !item.active);
    state.picker.items.forEach(function (kid) {
      if (kid.parent_id === id) setItemActive(kid, item.active);
    });
    // No render(): keeps whatever is being typed in the "Add" fields.
    btn.setAttribute('aria-pressed', item.active);
    document.getElementById('pick-save').textContent = pickerCountText();
  }

  function addPick(form) {
    var input = form.querySelector('input');
    var name = input.value.trim();
    if (!name) return;
    var block = form.getAttribute('data-pick-form');
    var same = state.picker.items.filter(function (v) {
      return v.block === block && !v.parent_id && v.name.toLowerCase() === name.toLowerCase();
    })[0];
    if (!same) {
      same = newItem(block, name);
      state.picker.items.push(same);
    } else {
      setItemActive(same, true);
    }
    render();
    var again = document.querySelector('[data-pick-form="' + block + '"] input');
    if (again) again.focus();
  }

  function savePicker() {
    var isFirst = state.picker.first;
    var before = {};
    state.configItems.forEach(function (v) { before[v.item_id] = v; });
    var hadMoreBefore = Object.keys(before).some(function (id) {
      var v = before[id];
      return v.active && !v.parent_id && (v.block === 'symptoms' || v.block === 'metrics');
    });
    var hasDays = hasAnyDay();
    var now = new Date().toISOString();
    var order = {};
    state.phoneStep = Boolean(phone) && isFirst;
    // Added by another device while the choice was open.
    state.configItems.forEach(function (v) {
      if (!state.picker.items.some(function (x) { return x.item_id === v.item_id; })) state.picker.items.push(v);
    });
    state.configItems = state.picker.items.filter(function (v) {
      // A suggestion that was never used is not a hidden item: it stays a suggestion. One written by hand is not lost.
      return v.active || (before[v.item_id] && (itemHasData(v.item_id) || !Seed.nameOf(v.item_id)));
    });
    state.configItems.forEach(function (v) {
      order[v.block] = (order[v.block] || 0) + 1;
      v.order = order[v.block];
      if (!v.active && !v.archived_at) v.archived_at = now;
      if (!before[v.item_id]) v.created_at = hasDays ? now : '';
    });
    var hasMoreNow = state.configItems.some(function (v) {
      return v.active && !v.parent_id && (v.block === 'symptoms' || v.block === 'metrics');
    });
    if (hasMoreNow && (isFirst || !hadMoreBefore)) prefs.moreOpen = true;
    state.picker = null;
    if (!state.demo) prefs.setupDone = true;
    adapter.savePrefs(prefs);
    adapter.saveConfigItems(state.configItems);
    takePhoneValues();
    render();
    maybeSendUsagePing();
    window.scrollTo(0, 0);
  }

  /** What an option has in place of a polarity: that of its block. One of a habit to avoid says what it was, it is not to avoid. */
  function optionPolarity(block) {
    return block === 'habits' ? 'positive' : 'negative';
  }

  function newOption(parent, name) {
    return Object.assign(newItem(parent.block, name), {
      parent_id: parent.item_id,
      group: parent.group,
      polarity: optionPolarity(parent.block),
      input_type: 'boolean'
    });
  }

  /** Adds a detail to a habit or symptom, or brings back the one with the same name. */
  function addDetail(form) {
    var input = form.querySelector('input');
    var name = input.value.trim();
    var parent = getItemById(form.getAttribute('data-detail-form'));
    if (!name || !parent) return;
    var same = state.configItems.filter(function (v) {
      return v.parent_id === parent.item_id && v.name.toLowerCase() === name.toLowerCase();
    })[0];
    if (same) setItemActive(same, true);
    else state.configItems.push(newOption(parent, name));
    adapter.saveConfigItems(state.configItems);
    render();
    var again = document.getElementById('detail-name');
    if (again) {
      again.value = '';
      again.focus();
    }
  }

  /** Adds a named detail right from Today and marks it ticked on the selected day. */
  function addQuickDetail(form) {
    var input = form.querySelector('input');
    var name = input.value.trim();
    var parent = getItemById(form.getAttribute('data-quick-detail-form'));
    if (!name || !parent) return;
    var same = state.configItems.filter(function (v) {
      return v.parent_id === parent.item_id && v.name.toLowerCase() === name.toLowerCase();
    })[0];
    if (same) {
      setItemActive(same, true);
    } else {
      same = newOption(parent, name);
      state.configItems.push(same);
    }
    adapter.saveConfigItems(state.configItems);
    state.quickDetailFor = parent.item_id;
    var ymd = form.getAttribute('data-date') || state.selectedDate;
    var patch = {};
    patch[same.item_id] = 1;
    if (Number((state.logMap[ymd] && state.logMap[ymd][parent.item_id]) || 0) <= 0) patch[parent.item_id] = 1;
    setLogValues(ymd, patch, parent.block === 'symptoms' ? { no_symptoms_confirmed: false } : null);
    if (state.cellEdit) renderModal();
    var again = document.getElementById('quick-detail-input-' + parent.item_id);
    if (again) {
      again.value = '';
      again.focus();
    }
  }

  /** One never logged is deleted; the others are hidden, so their days stay in the statistics. */
  function removeDetail(item) {
    if (!itemHasData(item.item_id)) {
      state.configItems = state.configItems.filter(function (v) { return v !== item; });
      adapter.saveConfigItems(state.configItems);
      render();
      return;
    }
    showConfirm(tr('Remove “{name}”? The days already logged are kept, and you can bring it back from the hidden items.', { name: item.name })).then(function (yes) {
      if (!yes) return;
      setItemActive(item, false);
      adapter.saveConfigItems(state.configItems);
      render();
    });
  }

  /** The block chosen in the dialog: habits, symptoms or metrics. */
  function modalBlock() {
    return document.querySelector('input[name="m-block"]:checked').value;
  }

  function newItem(block, name) {
    var prefix = { symptoms: 'sym_', metrics: 'met_', habits: 'hab_' }[block];
    var maxOrd = state.configItems.reduce(function (max, v) {
      return v.block === block ? Math.max(max, Number(v.order) || 0) : max;
    }, 0);
    return {
      item_id: prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name: name,
      block: block,
      group: '',
      input_type: { symptoms: 'scale_0_3', metrics: 'number', habits: 'boolean' }[block],
      active: true,
      order: maxOrd + 1,
      weekly_goal: '',
      polarity: block === 'habits' ? 'positive' : 'negative',
      parent_id: '',
      created_at: new Date().toISOString(),
      archived_at: '',
      daily_goal: '',
      paused: '',
      detail_mode: '',
      detail_prompt: ''
    };
  }
