  /* ================= VIEW 4: ITEMS ================= */
  /** The details of an item (names, topics, options): one tap adds or removes them. */
  function renderDetails(parentItem) {
    var kids = Analytics.getFilteredItems(state.configItems, { block: parentItem.block, includeHidden: false })
      .filter(function (v) { return v.parent_id === parentItem.item_id; });
    var adding = state.detailFor === parentItem.item_id;
    if (kids.length === 0 && !adding) return '';
    return (
      '<div class="detail-row">' +
      kids.map(function (v) {
        return '<span class="detail-chip"><button type="button" data-action="open-edit-item" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Edit {name}', { name: esc(v.name) }) + '">' + esc(v.name) + '</button>' +
          '<button type="button" class="detail-remove" data-action="remove-detail" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Remove {name}', { name: esc(v.name) }) + '">✕</button></span>';
      }).join('') +
      (adding
        ? '<form class="detail-form" data-detail-form="' + esc(parentItem.item_id) + '">' +
          '<input type="text" class="text-input" id="detail-name" maxlength="60" autocomplete="off" aria-label="' + tr('New detail of {name}', { name: esc(parentItem.name) }) + '" placeholder="' + (parentItem.block === 'habits' ? tr('Add name or option') : tr('E.g. Work')) + '" />' +
          '<button type="submit" class="btn btn-sm btn-primary">' + tr('Add') + '</button>' +
          '<button type="button" class="btn btn-sm" data-action="add-detail" data-id="' + esc(parentItem.item_id) + '">' + tr('Done') + '</button></form>'
        : '<button type="button" class="detail-add" data-action="add-detail" data-id="' + esc(parentItem.item_id) + '" aria-label="' + tr('Add a detail to {name}', { name: esc(parentItem.name) }) + '">+ ' + tr('Detail') + '</button>') +
      '</div>'
    );
  }

  var ICON_DRAG = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';

  /** `siblings`: the list it is in. While searching some are missing, so nothing can be moved. */
  function renderItemRow(v, pos, siblings) {
    var canMove = siblings.length > 1 && !state.itemQuery.trim();
    var isOpen = state.listOpenId === v.item_id;
    // Only what tells an item from the ordinary ones: a plain tick needs no label.
    var detailBadge = v.detail_mode
      ? '<span class="pill-badge accent">' + esc(v.detail_prompt || (v.detail_mode === 'note' ? tr('Text detail') : v.detail_mode === 'tags' ? tr('Names / options') : tr('Details'))) + '</span>'
      : '';
    var badges = (isScale(v) ? '<span class="pill-badge">0–' + Analytics.scaleMax(v) + '</span>' : '') +
      (v.block === 'habits' && Analytics.isPaused(v, state.today) ? '<span class="pill-badge warn">' + tr('on pause') + '</span>' : '') +
      (Analytics.isAvoid(v) && !v.weekly_goal ? '<span class="pill-badge">' + tr('To avoid') + '</span>' : '') +
      (v.weekly_goal ? '<span class="pill-badge positive">' + (Analytics.isAvoid(v) ? tr('at most {n}× a week', { n: esc(v.weekly_goal) }) : tr('{n}× a week', { n: esc(v.weekly_goal) })) + '</span>' : '') +
      (Analytics.dailyGoal(v) ? '<span class="pill-badge positive">' + goalText(v, Analytics.dailyGoal(v)) + '</span>' : '') +
      detailBadge;
    return (
      '<div class="list-item-row can-open' + (isOpen ? ' open' : '') + (canMove ? ' can-drag' : '') + '" data-item="' + esc(v.item_id) + '">' +
      (canMove ? '<span class="drag-handle" aria-hidden="true">' + ICON_DRAG + '</span>' : '') +
      '<div class="list-item-info">' +
      '<div class="list-item-title">' + esc(v.name) + '</div>' +
      '<div class="list-item-meta">' + badges + '</div>' +
      '<button type="button" class="list-open phone-only" data-action="list-open" data-id="' + esc(v.item_id) + '" aria-expanded="' + isOpen + '" aria-label="' + tr('Options for {name}', { name: esc(v.name) }) + '">⋯</button>' +
      '</div>' +
      '<div class="list-item-actions">' +
      (canMove ? '<button type="button" class="btn btn-sm" data-action="move-item" data-id="' + esc(v.item_id) + '" data-dir="-1" aria-label="' + tr('Move up {name}', { name: esc(v.name) }) + '"' + (pos > 0 ? '' : ' disabled') + '>↑</button>' +
      '<button type="button" class="btn btn-sm" data-action="move-item" data-id="' + esc(v.item_id) + '" data-dir="1" aria-label="' + tr('Move down {name}', { name: esc(v.name) }) + '"' + (pos < siblings.length - 1 ? '' : ' disabled') + '>↓</button>' : '') +
      ((v.block === 'habits' || v.block === 'symptoms') && !v.parent_id
        ? '<button type="button" class="btn btn-sm" data-action="add-detail" data-id="' + esc(v.item_id) + '" aria-expanded="' + (state.detailFor === v.item_id) + '">+ ' + tr('Detail') + '</button>'
        : '') +
      (v.block === 'habits' && !v.parent_id
        ? (Analytics.isPaused(v, state.today)
          ? '<button type="button" class="btn btn-sm" data-action="resume-item" data-id="' + esc(v.item_id) + '">' + tr('Resume') + '</button>'
          : '<button type="button" class="btn btn-sm" data-action="pause-item" data-id="' + esc(v.item_id) + '">' + tr('Pause') + '</button>')
        : '') +
      '<div class="list-item-main-actions">' +
      '<button type="button" class="btn btn-sm" data-action="open-edit-item" data-id="' + esc(v.item_id) + '">' + tr('Edit') + '</button>' +
      '<button type="button" class="btn btn-sm" data-action="toggle-archive" data-id="' + esc(v.item_id) + '">' + tr('Hide') + '</button>' +
      '<button type="button" class="btn btn-sm btn-danger" data-action="delete-item" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Delete {name}', { name: esc(v.name) }) + '">' + tr('Delete') + '</button>' +
      '</div></div>' +
      (v.block === 'habits' || v.block === 'symptoms' ? renderDetails(v) : '') +
      '</div>'
    );
  }

  /** By name, or by the name of one of its details. */
  function matchesSearch(item) {
    var names = [item].concat(state.configItems.filter(function (v) { return v.parent_id === item.item_id; })).map(function (v) { return v.name; });
    return Analytics.hasWords(names.join(' '), state.itemQuery);
  }

  /** The lists, without the search field above them: it must not be redrawn under who is typing. */
  function renderItemLists() {
    var isSearching = Boolean(state.itemQuery.trim());
    var hidden = state.configItems.filter(function (v) { return !v.active && (!isSearching || matchesSearch(v)); });
    var showHidden = state.hiddenSectionOpen || isSearching;

    function blockCard(title, block, hint) {
      var mains = mainItems(block).filter(function (v) { return !isSearching || matchesSearch(v); });
      if (mains.length === 0) return '';
      var bulk = block === 'symptoms' && mains.length > 1 && !isSearching
        ? '<div class="bulk-row"><span class="card-subtitle">' + tr('Log all of them with:') + '</span>' +
          [['boolean', tr('a tick')], ['scale_0_3', '0–3'], ['scale_0_10', '0–10']].map(function (o) {
            var same = mains.every(function (v) { return v.input_type === o[0]; });
            return '<button type="button" class="btn btn-sm' + (same ? ' btn-primary' : '') + '" data-action="bulk-symptoms-mode" data-mode="' + o[0] + '" aria-pressed="' + same + '">' + o[1] + '</button>';
          }).join('') + '</div>'
        : '';
      return (
        '<section class="card" id="list-' + block + '">' +
        '<h3 class="card-title">' + title + '</h3>' +
        (hint && !isSearching ? '<div class="card-subtitle">' + hint + '</div>' : '') +
        '<div class="list-rows">' +
        listGroups(mains, block).map(function (g, i, all) {
          return (all.length > 1 ? '<div class="habit-group-title">' + esc(g.label) + '</div>' : '') + '<div class="sort-list">' + g.items.map(renderItemRow).join('') + '</div>';
        }).join('') + '</div>' + bulk +
        '</section>'
      );
    }

    var html =
      blockCard(tr('Habits'), 'habits', isPhone()
        ? tr('Tap ⋯ to add details (names, options) with “+ Detail”, or a question like “What?” in Edit.')
        : tr('You can add details (names, options) with “+ Detail”, or ask a question like “What?” in Edit. In Today they appear when you tick the habit.')) +
      blockCard(tr('Symptoms'), 'symptoms', isPhone()
        ? tr('A symptom can have details, for example what it was about: tap ⋯, then “+ Detail”. In Today they appear when you tap the symptom.')
        : tr('A symptom can have details, for example what it was about: add them with “+ Detail”. In Today they appear when you tap the symptom.')) +
      blockCard(tr('Numbers'), 'metrics') +

      (hidden.length > 0
        ? '<section class="card">' +
          '<div class="card-header">' +
          '<h3 class="card-title">' + tr('Hidden items ({n})', { n: hidden.length }) + '</h3>' +
          (isSearching ? '' : '<button type="button" class="btn btn-sm" data-action="toggle-hidden-section" aria-expanded="' + state.hiddenSectionOpen + '">' + (state.hiddenSectionOpen ? tr('Close') : tr('Show')) + '</button>') +
          '</div>' +
          (showHidden
            ? hidden.map(function (v) {
              var parent = v.parent_id && getItemById(v.parent_id);
              var kind = parent ? tr('Detail of {name}', { name: parent.name }) : tr({ habits: 'Habit', symptoms: 'Symptom', metrics: 'Number' }[v.block]);
              return (
                '<div class="list-item-row">' +
                '<div class="list-item-info"><div class="list-item-title">' + esc(v.name) + '</div><div class="list-item-meta"><span class="pill-badge">' + esc(kind) + '</span></div></div>' +
                '<div class="toolbar-group"><button type="button" class="btn btn-sm btn-primary" data-action="toggle-archive" data-id="' + esc(v.item_id) + '">' + tr('Restore') + '</button>' +
                '<button type="button" class="btn btn-sm btn-danger" data-action="delete-item" data-id="' + esc(v.item_id) + '" aria-label="' + tr('Delete {name}', { name: esc(v.name) }) + '">' + tr('Delete') + '</button></div>' +
                '</div>'
              );
            }).join('')
            : '') +
          '</section>'
        : '');
    return html || (isSearching ? '<section class="card"><div class="card-subtitle">' + tr('No item with this name.') + '</div></section>' : '');
  }

  function renderListView() {
    var isLong = state.configItems.filter(function (v) { return !v.parent_id; }).length > 10;
    return (
      '<section class="card">' +
      '<div class="card-header">' +
      '<div><h2 class="card-title">' + tr('Your items') + '</h2><div class="card-subtitle">' + tr('Drag the dots on the left to choose the order, the same in Today and Month. “Hide” takes an item off Today and keeps its days. “Delete” removes its days too.') + '</div></div>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn btn-primary" data-action="open-add-item">+ ' + tr('New item') + '</button>' +
      '<button type="button" class="btn" data-action="open-picker">' + tr('Suggestions') + '</button>' +
      '</div>' +
      '</div>' +
      (isLong || state.itemQuery ? '<input type="search" class="text-input item-search" id="item-search" autocomplete="off" value="' + esc(state.itemQuery) + '" placeholder="' + tr('Search your items') + '" aria-label="' + tr('Search your items') + '" />' : '') +
      '</section>' +
      '<div id="item-lists">' + renderItemLists() + '</div>'
    );
  }
