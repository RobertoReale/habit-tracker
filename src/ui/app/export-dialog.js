  /* ================= EXPORT ================= */

  /** `content`: a text, or the bytes of a file. */
  function downloadFile(filename, content, mimeType) {
    if (phone) {
      // The app asks where to save and answers with TrackerPage.saved().
      var isText = typeof content === 'string';
      phone.saveFile(filename, mimeType, isText ? content : Exports.base64(content), !isText);
      return;
    }
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  var EXPORT_TYPES = {
    picture: ['png', 'image/png'],
    sheet: ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    csv: ['csv', 'text/csv']
  };

  /** `format`: report, picture, sheet or csv. `chart`: the id of one chart, or nothing for all of them. */
  function openExport(format, period, chart) {
    state.exporting = Object.assign({ symptoms: true, notes: true }, state.exportChoices, {
      format: format, period: period, chart: chart || 'all', hidden: state.statsIncludeHidden, from: '', to: '', file: null, url: '', done: ''
    });
    renderModal();
  }

  /** What the choices of the dialog mean: the days, and how the charts look. */
  function exportWhat() {
    var x = state.exporting;
    var range = x.period === 'custom' && x.from && x.to
      ? Analytics.customDateRange(x.from, x.to)
      : Analytics.resolveDateRange(x.period, state.today, state.gridMonthYM, Analytics.datesWithData(state.coreMap, state.logMap));
    var dates = range.dates.filter(function (d) { return d <= state.today; });
    var isOne = x.format === 'picture' && x.chart !== 'all';
    return {
      dates: dates,
      period: dates.length > 0 ? Analytics.customDateRange(dates[0], dates[dates.length - 1]).label : range.label,
      today: state.today,
      configItems: state.configItems, coreMap: state.coreMap, logMap: state.logMap, detailMap: state.detailMap,
      includeHidden: x.hidden,
      symptoms: isOne || x.symptoms,
      notes: x.notes,
      compact: isPhone(),
      mode: state.moodChartMode,
      highlight: isOne && state.highlightId ? getItemById(state.highlightId) : null,
      focus: getFocusSymptom(),
      wholeYears: isOne
    };
  }

  /** "Umore più alto" → umore-piu-alto */
  function fileWords(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';
  }

  function exportName(what, extension) {
    var x = state.exporting;
    var first = what.dates[0];
    var last = what.dates[what.dates.length - 1];
    var one = x.format === 'picture' && x.chart !== 'all' ? '-' + fileWords(x.title) : '';
    return 'habit-tracker' + (state.demo ? '-demo' : '') + one +
      (/^year:/.test(x.chart) && one ? '' : '_' + first + (last === first ? '' : '_' + last)) + (extension ? '.' + extension : '');
  }

  /** Whether this browser can hand a file of this kind to other apps. The Android app always can. */
  function canShare(format) {
    if (!EXPORT_TYPES[format]) return false;
    if (phone) return Boolean(phone.shareFile);
    if (state.mode === 'gas' || !navigator.canShare) return false; // not from inside a page of Google
    try {
      return navigator.canShare({ files: [new File(['x'], 'x.' + EXPORT_TYPES[format][0], { type: EXPORT_TYPES[format][1] })] });
    } catch (e) {
      return false;
    }
  }

  function renderExport(rootEl) {
    var x = state.exporting;
    var active = document.activeElement;
    var wasIn = active && rootEl.contains(active) ? (active.id ? '#' + CSS.escape(active.id) : active.getAttribute('data-format') ? '[data-format="' + active.getAttribute('data-format') + '"]' : '') : '';
    var scrolled = rootEl.querySelector('.export-body') ? rootEl.querySelector('.export-body').scrollTop : 0;

    var formats = [
      ['report', tr('Report'), 'PDF', tr('Charts and tables, to print or show to someone')],
      ['picture', tr('Picture'), 'PNG', tr('One chart or all of them, to send')],
      ['sheet', tr('Spreadsheet'), 'Excel', tr('Every day in a table, also for Google Sheets')],
      ['csv', tr('Raw data'), 'CSV', tr('For other programs')]
    ];
    var what = exportWhat();
    var filled = Analytics.datesWithData(state.coreMap, state.logMap);
    var count = what.dates.filter(function (d) { return filled.indexOf(d) !== -1; }).length;
    var hasDays = count > 0;
    var list = x.format === 'picture' ? Exporter.charts(Object.assign({}, what, { symptoms: true, wholeYears: true })) : [];
    if (x.chart !== 'all' && x.format === 'picture' && !list.some(function (c) { return c.id === x.chart; })) {
      if (list.length === 0) hasDays = false;
      else {
        x.chart = 'all';
        what = exportWhat();
      }
    }
    var isOne = x.format === 'picture' && x.chart !== 'all';
    var isYear = isOne && /^year:/.test(x.chart);

    function hasWrittenNotes(includeHidden, includeSymptoms) {
      if (Analytics.findNotes(state.dailyCore, '').length > 0) return true;
      if (includeSymptoms && state.dailyCore.some(function (c) { return Boolean(c && c.symptom_context && String(c.symptom_context).trim()); })) return true;
      return state.dailyLog.some(function (l) {
        if (!l || !(Number(l.value) > 0) || !l.detail || String(l.detail).trim() === '') return false;
        var item = getItemById(l.item_id);
        if (!item) return false;
        if (!includeHidden && !item.active) return false;
        if (!includeSymptoms && item.block === 'symptoms') return false;
        return true;
      });
    }

    function tick(name, label, note) {
      return '<label class="export-tick"><input type="checkbox" data-export="' + name + '" id="export-' + name + '"' + (x[name] ? ' checked' : '') + ' /><span>' + label + (note ? '<small>' + note + '</small>' : '') + '</span></label>';
    }
    var ticks = isOne ? '' :
      (state.configItems.some(function (v) { return v.block === 'symptoms' && (v.active || itemHasData(v.item_id)); }) ? tick('symptoms', tr('Symptoms')) : '') +
      (x.format !== 'picture' && hasWrittenNotes(x.hidden, x.symptoms) ? tick('notes', tr('Notes'), tr('What you wrote, word for word')) : '') +
      (state.configItems.some(function (v) { return !v.active; }) ? tick('hidden', tr('Hidden items')) : '');

    var about = !hasDays ? tr('Nothing logged in this period.')
      : x.format === 'report' ? tr('A window for printing opens: to get a file, choose “Save as PDF” there.')
      : x.format === 'sheet' ? trn(count, '{n} day. Four sheets: days, items, months and a guide to the numbers.', '{n} days. Four sheets: days, items, months and a guide to the numbers.')
      : x.format === 'csv' ? trn(count, '{n} day, one line each. To open it in Excel, choose the spreadsheet.', '{n} days, one line each. To open them in Excel, choose the spreadsheet.')
      : '';

    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card export-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header keep-row"><h3 class="card-title" id="modal-title">' + tr('Export') + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<div class="export-body">' +
      '<div class="export-formats" role="group" aria-label="' + tr('Format') + '">' + formats.map(function (f) {
        return '<button type="button" class="export-format" data-action="export-format" data-format="' + f[0] + '" aria-pressed="' + (x.format === f[0]) + '"><strong>' + f[1] + ' <span>' + f[2] + '</span></strong><small>' + f[3] + '</small></button>';
      }).join('') + '</div>' +
      (list.length > 0
        ? '<div class="form-field"><label for="export-chart">' + tr('Chart') + '</label><select class="select-input" id="export-chart" data-export="chart">' +
          options([['all', tr('All together')]].concat(list.map(function (c) { return [esc(c.id), c.title]; })), x.chart) + '</select></div>'
        : '') +
      (isYear ? '' :
        '<div class="form-field"><label for="export-period">' + tr('Period') + '</label><select class="select-input" id="export-period" data-export="period">' +
        options([
          ['7d', tr('Last 7 days')], ['month', capitalize(monthYear(state.gridMonthYM))], ['30d', tr('Last 30 days')], ['90d', tr('Last 90 days')],
          ['year', tr('This year')], ['all', tr('All history')], ['custom', tr('From one day to another…')]
        ], x.period) + '</select></div>' +
        (x.period === 'custom'
          ? '<div class="export-dates">' + [['from', tr('From')], ['to', tr('To')]].map(function (d) {
              return '<div class="form-field"><label for="export-' + d[0] + '">' + d[1] + '</label><input type="date" class="text-input" id="export-' + d[0] + '" data-export="' + d[0] + '" min="' + FIRST_DAY + '" max="' + state.today + '" value="' + esc(x[d[0]]) + '" /></div>';
            }).join('') + '</div>'
          : '')) +
      (ticks ? '<div class="export-ticks" role="group" aria-label="' + tr('Include') + '"><strong>' + tr('Include') + '</strong>' + ticks + '</div>' : '') +
      (x.format === 'picture' && hasDays ? '<div class="export-preview" id="export-preview"><span>' + tr('Drawing…') + '</span></div>' : '') +
      (about ? '<p class="card-subtitle">' + about + '</p>' : '') +
      '</div>' +
      '<div class="export-foot"><div class="card-subtitle" id="export-done" role="status">' + esc(x.done) + '</div><div class="toolbar-group modal-actions">' +
      (canShare(x.format) ? '<button type="button" class="btn" data-action="export-share"' + (hasDays && x.format !== 'picture' ? '' : ' disabled') + '>' + tr('Send') + '</button>' : '') +
      '<button type="button" class="btn btn-solid" data-action="export-save"' + (hasDays && x.format !== 'picture' ? '' : ' disabled') + '>' +
      (x.format === 'report' ? tr('Print or save as PDF') : tr('Save')) + '</button>' +
      '</div></div></div></div>';

    rootEl.querySelector('.export-body').scrollTop = scrolled;
    (wasIn && rootEl.querySelector(wasIn) || rootEl.querySelector('[data-format="' + x.format + '"]')).focus({ preventScroll: true });
    if (x.format === 'picture' && hasDays) drawPicture(what);
  }

  /** Made before it is asked for: a browser lets a page send a file only right after a tap. */
  function drawPicture(what) {
    var x = state.exporting;
    var turn = x.turn = (x.turn || 0) + 1;
    var isStill = function () { return state.exporting === x && x.turn === turn; };
    x.file = null;
    setTimeout(function () {
      if (!isStill()) return;
      var list = Exporter.charts(what).filter(function (c) { return x.chart === 'all' || c.id === x.chart; });
      x.title = list.length > 0 ? list[0].title : '';
      var picture = list.length > 0 ? Exporter.poster(list, what.period, what.compact) : null;
      (picture ? Exporter.toPng(picture) : Promise.reject(new Error('Nothing to draw'))).then(function (blob) {
        return blob.arrayBuffer().then(function (buffer) {
          if (!isStill()) return;
          x.file = new Uint8Array(buffer);
          if (x.url) URL.revokeObjectURL(x.url);
          x.url = URL.createObjectURL(blob);
          document.getElementById('export-preview').innerHTML = '<img src="' + x.url + '" alt="' + esc(list.map(function (c) { return c.title; }).join(', ')) + '" />';
          Array.prototype.forEach.call(document.querySelectorAll('.export-foot button'), function (b) { b.disabled = false; });
        });
      }).catch(function () {
        if (isStill()) document.getElementById('export-preview').innerHTML = '<span>' + (picture ? tr('The picture could not be made.') : tr('More data is needed to draw a chart.')) + '</span>';
      });
    }, 30);
  }

  function setExport(name, value) {
    var x = state.exporting;
    if (name === 'period' && value === 'custom') {
      var before = exportWhat().dates;
      x.from = before[0] || state.today;
      x.to = before[before.length - 1] || state.today;
    }
    x[name] = value;
    x.done = '';
    x.turn = (x.turn || 0) + 1; // the picture still being drawn is not wanted any more
    state.exportChoices = { symptoms: x.symptoms, notes: x.notes };
    renderModal();
  }

  function saveExport(share) {
    var x = state.exporting;
    var what = exportWhat();
    if (x.format === 'report') {
      printReport(what, exportName(what));
      return;
    }
    var type = EXPORT_TYPES[x.format];
    var name = exportName(what, type[0]);
    var content = x.format === 'picture' ? x.file
      : x.format === 'sheet' ? Exports.toXlsx(what, what.period, state.today)
      : new TextEncoder().encode(Exports.toCsv(what));
    if (!share) {
      downloadFile(name, content, type[1]);
      if (!phone) document.getElementById('export-done').textContent = '✓ ' + tr('Downloaded: {name}', { name: name });
    } else if (phone) {
      phone.shareFile(name, type[1], Exports.base64(content));
    } else {
      navigator.share({ files: [new File([content], name, { type: type[1] })] }).catch(function (err) {
        // Closed without choosing: nothing to say. Anything else: at least the file is there.
        if (err.name !== 'AbortError') downloadFile(name, content, type[1]);
      });
    }
  }

  /** The name of the page is the one suggested for the file. */
  function printReport(what, name) {
    document.getElementById('print-report-area').innerHTML = Exporter.reportHtml(what);
    if (phone) {
      phone.print(name);
      return;
    }
    var title = document.title;
    document.title = name;
    window.addEventListener('afterprint', function () { document.title = title; }, { once: true });
    window.print();
  }

  /** Under a chart: opens the export with that chart ready. */
  function exportButton(chart) {
    return '<button type="button" class="chart-export" data-action="export-chart" data-chart="' + esc(chart) + '" title="' + tr('Save or send this chart') + '" aria-label="' + tr('Save or send this chart') + '">' + EXPORT_ICON + '</button>';
  }

  var EXPORT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M8 7.5L12 3.5l4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';
