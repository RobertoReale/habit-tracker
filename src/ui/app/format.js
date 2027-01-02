  function reloadFrom(data) {
    state.mode = data.mode;
    state.demo = Boolean(data.demo);
    if (!state.demo) state.tour = null;
    state.configItems = localizeItems(data.configItems);
    state.dailyCore = data.dailyCore;
    state.dailyLog = data.dailyLog;
    rebuildMaps();
    // Deleted in the meantime on another device or in another tab: there is nothing left to choose about it.
    var shown = state.itemMenu || state.pausing || (state.scalePick || {}).id || (state.numberPick || {}).id || (state.modalItem || {}).item_id;
    if (shown && !getItemById(shown)) closeModal();
    render();
  }

  /** Number with a fixed count of decimals. */
  function num(v, decimals) {
    return I18n.decimal(Number(v).toFixed(decimals));
  }

  function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /** morning → "Morning" */
  function timeLabel(key) {
    var found = Seed.TIMES_OF_DAY.filter(function (t) { return t.key === key; })[0];
    return found ? tr(found.label) : '—';
  }

  /** 2026-12 → "December 2026" */
  function monthYear(ym) {
    return Analytics.monthName(Number(ym.slice(5, 7))) + ' ' + ym.slice(0, 4);
  }

  /** Short enough for a cell or a box: 6432, 58, 7.4. */
  function formatNumber(v) {
    return I18n.decimal(Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  }

  function formatHoursValue(v) {
    return Analytics.hasValue(v) ? I18n.decimal(Math.round(Number(v) * 100) / 100) : '';
  }

  /** A length of time to edit: 7.25 → 7:15. */
  function formatClock(v) {
    if (!Analytics.hasValue(v)) return '';
    var minutes = Math.round(Number(v) * 60);
    return Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0');
  }

  /** The same, to read: 7h15, 45m, 8h. */
  function formatDuration(v) {
    return I18n.duration(v);
  }

  /** A number of the statistics with its unit. */
  function withUnit(v, unit) {
    return unit === 'h' ? formatDuration(v) : formatNumber(v) + unit;
  }

  /** Exact human-readable recency for calendar days since last occurrence. */
  function formatDaysAgo(daysSince) {
    if (daysSince === null || daysSince === undefined) return tr('Never');
    if (daysSince === 0) return tr('Today');
    if (daysSince === 1) return tr('Yesterday');
    return trn(daysSince, '{n} day ago', '{n} days ago');
  }

  /** `field`: sleep_hours, screen_hours or item:<id>. */
  function autoPill(core, dayLog, field) {
    return Auto.isAutomatic(core, dayLog, field)
      ? ' <span class="pill-badge auto-pill" title="' + tr('Filled in automatically. Change it and your value stays.') + '">auto</span>'
      : '';
  }

  /** The name above a number, which opens what can be done with it. Sleep is always there: its name is only a name. */
  function numberName(name, field, pill) {
    var id = field === 'screen_hours' ? 'met_screen' : field.indexOf('item:') === 0 ? field.slice(5) : '';
    return '<span class="metric-label">' + (id
      ? '<button type="button" class="metric-name" data-action="item-menu" data-id="' + esc(id) + '" aria-haspopup="dialog" aria-label="' + tr('Options for {name}', { name: esc(name) }) + '">' + esc(name) + '&nbsp;<i aria-hidden="true">›</i></button>'
      : esc(name)) + pill + '</span>';
  }

  /** A value that came by itself needs one line, not the controls to type it. */
  function renderAutoValue(name, field, value, note) {
    return (
      '<div class="metric-box auto-box"><div class="auto-line"><div>' + numberName(name, field, ' <span class="pill-badge auto-pill">auto</span>') + (note || '') + '</div><strong>' + value + '</strong>' +
      '<button type="button" class="btn btn-sm" data-action="edit-auto" data-field="' + esc(field) + '" aria-label="' + tr('Change {name}', { name: esc(name) }) + '">' + tr('Change') + '</button>' +
      '</div></div>'
    );
  }

  /** After two days it is no longer on its way: the watch may be off, or its app may have stopped sharing. */
  function missingText(field) {
    if (state.selectedDate !== state.today) return tr('Nothing arrived for this day');
    var last = Analytics.lastArrival(state.coreMap, state.today, field);
    if (!last || !Analytics.isLate(last.date, state.today)) return tr('Not here yet: it fills in by itself');
    return tr('Nothing after {date}', { date: formatShortDate(last.date) }) +
      (phone ? '. <button type="button" class="text-link" data-action="see-sources">' + tr('See why') + '</button>' : '');
  }

  /** The same line while the value is on its way, or when nothing came that day. */
  function renderMissingValue(name, field, note) {
    return (
      '<div class="metric-box auto-box"><div class="auto-line"><div>' + numberName(name, field, ' <span class="pill-badge auto-pill">auto</span>') + (note || '') + '<small>' +
      missingText(field) + '</small></div>' +
      '<button type="button" class="btn btn-sm" data-action="edit-auto" data-field="' + esc(field) + '" aria-label="' + tr('Write {name}', { name: esc(name) }) + '">' + tr('Write it') + '</button>' +
      '</div></div>'
    );
  }

  /** Empty, but it usually arrives from the watch or the phone: nobody has to type it, unless they want to. */
  function isOnItsWay(core, dayLog, field) {
    var value = field.indexOf('item:') === 0 ? Number(dayLog[field.slice(5)] || 0) || '' : core[field];
    return !state.demo && !Analytics.hasValue(value) && !state.autoEdit[state.selectedDate + ' ' + field] &&
      (Auto.parseAuto(core.auto).typed || []).indexOf(field) === -1 && Analytics.arrivesByItself(state.coreMap, state.selectedDate, field);
  }

  /** The goal of the day of a number, green once it is kept. */
  function goalNote(item, value) {
    var goal = Analytics.dailyGoal(item);
    if (!goal) return '';
    var met = Analytics.meetsGoal(item, value);
    var cls = met ? ' met' : met === false && !goal.atLeast ? ' over' : '';
    return '<small class="goal-note' + cls + '">' + (met ? '✓ ' : '') + goalText(item, goal) + '</small>';
  }

  function goalText(item, goal) {
    var n = item.item_id === 'met_screen' ? formatDuration(goal.value) : formatHoursValue(goal.value);
    return goal.atLeast ? tr('at least {n}', { n: n }) : tr('at most {n}', { n: n });
  }

  function showsAutoValue(core, dayLog, field) {
    return Auto.isAutomatic(core, dayLog, field) && !state.autoEdit[state.selectedDate + ' ' + field];
  }

  /** Metrics added by the user: values live in Daily_Log like any other item. */
  /** All the numbers in their order. The screen time, kept with the day, has its own controls. */
  function renderCustomMetrics(core, dayLog, screenHtml) {
    return Analytics.getFilteredItems(state.configItems, { block: 'metrics', includeHidden: false })
      .map(function (v) {
        if (v.item_id === 'met_screen') return screenHtml;
        var isNumber = v.input_type === 'number';
        var val = isNumber ? Analytics.loggedNumber(dayLog[v.item_id]) : Number(dayLog[v.item_id] || 0);
        var field = 'item:' + v.item_id;
        var note = goalNote(v, val);
        if (isNumber && showsAutoValue(core, dayLog, field)) return renderAutoValue(v.name, field, formatHoursValue(val), note);
        if (isNumber && isOnItsWay(core, dayLog, field)) return renderMissingValue(v.name, field, note);
        var body = isNumber
          ? '<div class="stepper-row">' +
            '<button type="button" class="btn btn-sm" data-action="step-metric" data-id="' + esc(v.item_id) + '" data-delta="-1" aria-label="' + tr('Decrease {name}', { name: esc(v.name) }) + '">−1</button>' +
            '<input type="text" inputmode="decimal" autocomplete="off" class="stepper-input" data-metric-id="' + esc(v.item_id) + '" id="metric-' + esc(v.item_id) + '" value="' + esc(formatHoursValue(val)) + '" placeholder="—" aria-label="' + esc(v.name) + '" />' +
            '<button type="button" class="btn btn-sm" data-action="step-metric" data-id="' + esc(v.item_id) + '" data-delta="1" aria-label="' + tr('Increase {name}', { name: esc(v.name) }) + '">+1</button>' +
            '</div>'
          : '<button type="button" class="btn btn-sm ' + (val > 0 ? 'btn-primary' : '') + '" data-action="toggle-item" data-id="' + esc(v.item_id) + '" aria-pressed="' + (val > 0) + '">' + tr('Yes') + '</button>';
        var detVal = (state.detailMap[state.selectedDate] && state.detailMap[state.selectedDate][v.item_id]) || '';
        var showDet = (isNumber ? val !== null && val > 0 : val > 0) && (v.detail_mode === 'note' || v.detail_mode === 'both' || Boolean(detVal));
        var detHtml = showDet
          ? '<div class="metric-detail-row"><input type="text" class="text-input habit-detail-input" id="item-detail-' + esc(v.item_id) + '" data-item-detail="' + esc(v.item_id) + '" value="' + esc(detVal) + '" maxlength="200" placeholder="' + esc(v.detail_prompt || tr('Write a detail…')) + '" aria-label="' + esc(v.name + ': ' + (v.detail_prompt || tr('Detail'))) + '" /></div>'
          : '';
        return '<div class="metric-box with-chips"><div class="metric-box-head"><div>' + numberName(v.name, field, autoPill(core, dayLog, field)) + note + '</div></div>' + body + detHtml + '</div>';
      }).join('');
  }

  /* ================= SHARED PIECES ================= */
  var phoneQuery = window.matchMedia('(max-width: 640px)');

  function isPhone() {
    return phoneQuery.matches;
  }

  /** Chart plus a line describing the tapped point (phones have no hover). */
  /** For a comparison that is not to be trusted yet. */
  function doubtBadge(f) {
    var text = f.lowSample ? tr('Little data') : !f.isClear ? tr('Could be chance') : '';
    return text ? ' <span class="pill-badge warn">' + text + '</span>' : '';
  }

  /** Explains why a factor is marked "Little data" with exact remaining days against MIN_GROUP. */
  function lowSampleNote(f) {
    if (!f || !f.lowSample) return '';
    var min = Analytics.MIN_GROUP;
    var text = '';
    if (typeof f.nWith === 'number' && typeof f.nWithout === 'number') {
      var needWith = Math.max(0, min - f.nWith);
      var needWithout = Math.max(0, min - f.nWithout);
      if (needWith > 0 && needWithout > 0) text = tr('Needs at least {min} days with and {min} without', { min: min });
      else if (needWith > 0) text = trn(needWith, 'Needs 1 more day with it (min {min})', 'Needs {n} more days with it (min {min})', { min: min });
      else if (needWithout > 0) text = trn(needWithout, 'Needs 1 more day without it (min {min})', 'Needs {n} more days without it (min {min})', { min: min });
    } else if (typeof f.epValid === 'number' && typeof f.calmValid === 'number') {
      var present = (Number(f.epTrue) || 0) + (Number(f.calmTrue) || 0);
      if (f.epValid < min || f.calmValid < min) text = tr('Needs at least {min} days with and {min} without', { min: min });
      else if (present < min) text = trn(min - present, 'Needs 1 more day with it (min {min})', 'Needs {n} more days with it (min {min})', { min: min });
    }
    return text ? '<div class="impact-need">' + text + '</div>' : '';
  }

  /** Rows of factors: those that may be chance wait behind a button. */
  function factorRows(key, factors, toRow) {
    var clear = factors.filter(function (f) { return !f.lowSample && f.isClear; }).length;
    return (clear === 0 ? '<div class="card-subtitle" style="margin-bottom:10px;">' + tr('Nothing clear yet in this period.') + '</div>' : '') +
      limitRows(key, factors.map(toRow), Math.min(4, clear));
  }

  function chartWrap(svg, id) {
    return '<div class="tip-area svg-chart-wrap">' + svg + '<div class="chart-foot"><div class="chart-tip hint" aria-live="polite">' + tr('Tap the chart to read a day') + '</div>' + exportButton(id) + '</div></div>';
  }

  /** Shows the first `max` rows; the others behind a button. */
  function limitRows(key, rows, max) {
    if (rows.length === 0 || (max > 0 && rows.length <= max + 1)) return rows.join('');
    var open = Boolean(state.expanded[key]);
    return (
      (open ? rows : rows.slice(0, max)).join('') +
      '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="' + key + '" aria-expanded="' + open + '">' +
      (open ? tr('Show less') : max === 0 ? tr('Show ({n})', { n: rows.length }) : tr('Show all ({n})', { n: rows.length })) +
      '</button>'
    );
  }

  /** Writes the data of the point closest to the tap under the chart. */
  function showChartTip(area, x, y) {
    var best = null;
    var bestDist = Infinity;
    Array.prototype.forEach.call(area.querySelectorAll('svg title, i[data-tip]'), function (t) {
      var shape = t.tagName.toLowerCase() === 'title' ? t.parentNode : t;
      var r = shape.getBoundingClientRect();
      var dx = r.left + r.width / 2 - x;
      var dy = r.top + r.height / 2 - y;
      // On time charts the day matters most, so horizontal distance weighs more.
      var dist = shape === t ? dx * dx + dy * dy : dx * dx + dy * dy / 400;
      if (dist < bestDist) {
        bestDist = dist;
        best = shape;
      }
    });
    if (!best) return;
    var titleEl = best.querySelector('title');
    var text = (titleEl ? titleEl.textContent : best.getAttribute('data-tip')) || '';
    var m = /^([^0-9]*)(\d{4}-\d{2}-\d{2})([\s\S]*)$/.exec(text);
    var date = m && Analytics.parseYMD(m[2]) ? m[2] : '';
    var old = area.querySelector('.picked');
    if (old) old.classList.remove('picked');
    best.classList.add('picked');
    var tip = area.querySelector('.chart-tip');
    tip.classList.remove('hint');
    tip.innerHTML = date
      ? '<span><strong>' + esc(m[1] + formatDisplayDate(date)) + '</strong>' + esc(m[3]) + '</span>' +
        '<button type="button" class="btn btn-sm" data-action="open-day" data-date="' + esc(date) + '">' + tr('Open') + '</button>'
      : '<span>' + esc(text) + '</span>';
  }
