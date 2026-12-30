  /* ================= VIEW 3: STATS & REPORTS ================= */
  function renderStatsView() {
    var allDataDates = Analytics.datesWithData(state.coreMap, state.logMap);
    var range = Analytics.resolveDateRange(state.statsPeriod, state.today, state.gridMonthYM, allDataDates);
    // Current month and year: future days would squash the charts.
    var pastDates = range.dates.filter(function (d) { return d <= state.today; });
    if (pastDates.length > 0) range = Object.assign({}, range, { dates: pastDates });

    var logged = allDataDates.filter(function (d) {
      return Analytics.isCheckinDay(d, state.coreMap, state.logMap);
    }).length;
    if (logged < DAYS_FOR_STATS) return renderStatsWelcome(logged);

    var focus = getFocusSymptom();
    var tabs = [['overview', tr('Overview')], ['numbers', tr('Numbers')], ['impacts', tr('Impacts')]];
    if (focus) tabs.push(['symptoms', tr('Symptoms')]);
    var hasNotes = Analytics.findNotes(state.dailyCore, '').length > 0 ||
      state.dailyLog.some(function (l) { return Number(l.value) > 0 && Boolean(l.detail) && String(l.detail).trim() !== ''; });
    if (hasNotes) {
      tabs.push(['notes', tr('Notes')]);
    }
    if (!tabs.some(function (t) { return t[0] === state.statsSubtab; })) state.statsSubtab = 'overview';

    var hasHidden = state.configItems.some(function (v) { return !v.active; });
    var headerHtml =
      '<section class="card stats-head' + (state.statsMoreOpen ? ' more-open' : '') + '">' +
      '<div class="toolbar-row" style="margin-bottom:10px;">' +
      '<div class="toolbar-group">' +
      '<select class="select-input" id="stats-period-select" aria-label="' + tr('Period') + '"' + (state.statsSubtab === 'notes' ? ' hidden' : '') + '>' +
      options([
        ['7d', tr('Last 7 days')], ['month', tr('Month') + ': ' + monthYear(state.gridMonthYM)], ['30d', tr('Last 30 days')],
        ['90d', tr('Last 90 days')], ['year', tr('This year')], ['all', tr('All history')]
      ], state.statsPeriod) + '</select>' +
      (hasHidden ? '<button type="button" class="btn btn-sm phone-only" data-action="stats-more" aria-expanded="' + state.statsMoreOpen + '">' + tr('More') + '</button>' : '') +
      (hasHidden
        ? '<label class="toggle-label stats-extra"><input type="checkbox" id="stats-include-hidden"' + (state.statsIncludeHidden ? ' checked' : '') + '/> ' + tr('Include hidden items') + '</label>'
        : '') +
      '</div>' +
      '<button type="button" class="btn btn-sm stats-export" data-action="export-open">' + EXPORT_ICON + '<span>' + tr('Export') + '</span></button>' +
      '</div>' +
      '<div class="subtabs-row">' +
      tabs.map(function (t) {
        var on = state.statsSubtab === t[0];
        return '<button type="button" class="subtab-btn' + (on ? ' active' : '') + '" data-action="stats-subtab" data-subtab="' + t[0] + '" aria-pressed="' + on + '">' + t[1] + '</button>';
      }).join('') +
      '</div>' +
      '</section>';

    if (state.statsSubtab === 'numbers') return headerHtml + renderStatsNumbers(range, allDataDates);
    if (state.statsSubtab === 'impacts') return headerHtml + renderStatsImpacts(range);
    if (state.statsSubtab === 'symptoms') return headerHtml + renderSymptomReport(range) + renderStatsFocus(range, focus);
    if (state.statsSubtab === 'notes') return headerHtml + renderNotesCard();
    return headerHtml + renderStatsOverview(range);
  }

  function milestoneInfo(id) {
    if (id === 'charts') return { title: tr('First charts and weekly summary'), desc: tr('Mood trend, habit strength and your week at a glance') };
    if (id === 'week') return { title: tr('First full week'), desc: tr('Compare goals and see your first weekly rhythm') };
    if (id === 'impacts') return { title: tr('What goes with your better days'), desc: tr('Impacts compares days with and without each habit and sleep range') };
    return { title: tr('Mood stability'), desc: tr('A 0–100 score showing how steady your days are') };
  }

  function renderRoadmapList(milestones, onlyLocked) {
    var list = onlyLocked ? milestones.filter(function (m) { return !m.unlocked; }) : milestones;
    return '<div class="roadmap-list">' + list.map(function (m) {
      var info = milestoneInfo(m.id);
      var pct = Math.min(100, Math.round((m.current / m.target) * 100));
      var badge = m.unlocked
        ? '<span class="pill-badge positive">✓ ' + m.target + '/' + m.target + '</span>'
        : '<span class="pill-badge">' + trn(m.missing, '{n} day left', '{n} days left') + ' · ' + m.current + '/' + m.target + '</span>';
      return (
        '<div class="roadmap-item' + (m.unlocked ? ' unlocked' : '') + '">' +
        '<div class="roadmap-head"><strong>' + esc(info.title) + '</strong>' + badge + '</div>' +
        '<div class="card-subtitle">' + esc(info.desc) + '</div>' +
        '<div class="progress-track"><div class="progress-fill' + (m.unlocked ? ' positive' : '') + '" style="width:' + pct + '%;"></div></div>' +
        '</div>'
      );
    }).join('') + '</div>';
  }

  function renderUnlockProgressCard(roadmap) {
    if (state.demo || roadmap.allUnlocked) return '';
    return (
      '<section class="card journey-card">' +
      '<div class="card-header keep-row"><div><h3 class="card-title">' + tr('Coming up next') + '</h3>' +
      '<div class="card-subtitle">' + tr('{done} of {total} unlocked', { done: roadmap.unlockedCount, total: roadmap.totalMilestones }) + '</div></div></div>' +
      renderRoadmapList(roadmap.milestones, true) +
      '</section>'
    );
  }

  /** With almost no days every chart would only say that it is empty: once is enough. */
  function renderStatsWelcome(logged) {
    var roadmap = Analytics.computeUnlockRoadmap(state.configItems, state.coreMap, state.logMap, state.today);
    var head = logged === 0
      ? tr('Your charts appear after {n} days', { n: DAYS_FOR_STATS })
      : trn(DAYS_FOR_STATS - logged, '1 more day to unlock your first charts', '{n} more days to unlock your first charts');
    return (
      '<section class="card welcome-card">' +
      '<h2 class="card-title">' + head + '</h2>' +
      '<div class="card-subtitle">' + (logged === 0
        ? tr('Here you will see how mood, sleep and habits change, and what goes together with your better days.')
        : trn(logged, 'You have logged {n} day so far.', 'You have logged {n} days so far.')) + '</div>' +
      renderRoadmapList(roadmap.milestones, false) +
      (state.mode === 'local' && !state.demo ? '<div class="toolbar-group" style="margin-top:14px;"><button type="button" class="btn btn-primary" data-action="load-demo">' + tr('See an example with sample data') + '</button></div>' : '') +
      '</section>'
    );
  }

  /** Average, trend and months of everything that is a number: sleep, resting heart rate, steps, hours... */
  function renderStatsNumbers(range, allDates) {
    var report = Analytics.computeNumbersReport(range.dates, range.prevDates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden, state.today);
    var cards = report.rows.filter(function (r) { return r.id !== 'mood'; }).map(function (r) {
      var diff = r.prevAvg !== null ? r.avg - r.prevAvg : null;
      var small = diff !== null && Math.abs(diff) < Math.max(0.05, r.avg * 0.005);
      var countsMeta = tr('This week') + ': ' + trn(r.weekCount, '{n} day', '{n} days') +
        (state.statsPeriod !== 'all' ? ' · ' + tr('Total') + ': ' + trn(r.totalCount, '{n} day', '{n} days') : '');
      return (
        '<section class="card"><div class="card-header keep-row"><div><h3 class="card-title">' + esc(r.name) + '</h3>' +
        '<div class="card-subtitle">' + esc(range.label) + ' · ' + trn(r.count, '{n} day', '{n} days') + '</div></div>' +
        '<div class="number-now"><strong>' + withUnit(r.avg, r.unit) + '</strong><small>' +
        (diff === null ? tr('average') : small ? tr('same as before') : (diff > 0 ? '▲ ' : '▼ ') + tr('{diff} vs before', { diff: withUnit(Math.abs(diff), r.unit) })) + '</small></div></div>' +
        (r.count > 1 ? chartWrap(Charts.renderNumberTrendSvg(r.series, r.unit, isPhone()), 'num:' + r.id) : '') +
        '<div class="card-subtitle">' + tr('From {min} to {max}', { min: withUnit(r.min, r.unit), max: withUnit(r.max, r.unit) }) + ' · ' + countsMeta + '</div>' +
        (r.goal ? '<div class="card-subtitle">' + tr('Goal') + ': ' + goalText(getItemById(r.id), r.goal) + ' · <strong>' + trn(r.goalDays, '{n} day out of {total}', '{n} days out of {total}', { total: r.count }) + '</strong></div>' : '') +
        (r.id === 'sleep' ? renderSleepTable(range) : '') +
        '</section>'
      );
    }).join('');

    var boolMetricItems = Analytics.getFilteredItems(state.configItems, { block: 'metrics', includeHidden: state.statsIncludeHidden, includeChildren: false })
      .filter(function (v) { return v.input_type === 'boolean'; });
    var boolMetrics = boolMetricItems.length === 0 ? [] : (function () {
      var tracked = Analytics.buildTrackedTest(state.configItems, state.logMap);
      return boolMetricItems.map(function (item) {
        return Analytics.computeItemSummary(item, range.dates, state.today, state.coreMap, state.logMap, tracked);
      });
    })();
    var boolCard = boolMetrics.length === 0 ? '' :
      '<section class="card"><h3 class="card-title">' + tr('Other numbers') + '</h3>' +
      '<div class="card-subtitle" style="margin-bottom:8px;">' + esc(range.label) + '</div>' +
      boolMetrics.map(function (m) {
        return (
          '<div class="activity-line"><div><strong>' + esc(m.name) + '</strong><small>' +
          tr('{n}× this week', { n: m.weekCount }) +
          (state.statsPeriod !== 'all' ? ' · ' + tr('{n} total', { n: m.totalCount }) : '') +
          (m.daysSince !== null ? ' · ' + tr('last: {when}', { when: formatDaysAgo(m.daysSince) }) : '') +
          '</small></div><span><strong>' + m.periodCount + '×</strong></span></div>'
        );
      }).join('') +
      '</section>';

    return (
      ((cards || boolCard) ? cards + boolCard : '<section class="card"><div class="empty-chart-box">' + tr('No sleep or other numbers in this period.') + '</div></section>') +
      renderMonthsTable(allDates)
    );
  }

  /** Every month with something logged, whatever the chosen period, and the average of each year. */
  function renderMonthsTable(allDates) {
    var report = Analytics.computeNumbersReport(allDates, [], state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    var months = report.months.slice().reverse();
    if (months.length < 2) return ''; // one month alone says what is already above

    function row(label, yms, isYear) {
      return '<tr' + (isYear ? ' class="year-line"' : '') + '><th scope="row">' + esc(label) + '</th>' + report.rows.map(function (r) {
        var sum = 0;
        var count = 0;
        yms.forEach(function (ym) {
          var m = r.byMonth[ym];
          if (!m) return;
          sum += m.avg * m.count;
          count += m.count;
        });
        return '<td' + (count > 0 ? ' title="' + trn(count, '{n} day', '{n} days') + '"' : '') + '>' + (count > 0 ? withUnit(sum / count, r.unit) : '—') + '</td>';
      }).join('') + '</tr>';
    }

    var rows = [];
    months.forEach(function (ym, i) {
      var year = ym.slice(0, 4);
      if (i === 0 || months[i - 1].slice(0, 4) !== year) {
        rows.push(row(year, months.filter(function (m) { return m.slice(0, 4) === year; }), true));
      }
      rows.push(row(capitalize(Analytics.monthName(Number(ym.slice(5, 7)))), [ym], false));
    });
    var open = Boolean(state.expanded.months);
    return (
      '<section class="card"><h3 class="card-title">' + tr('Month by month') + '</h3>' +
      '<div class="card-subtitle">' + tr('All history') + ' · ' + tr('Average of the days that have a value') + '</div>' +
      '<div class="table-scroll"><table class="data-table compact-table months-table"><thead><tr><th></th>' +
      report.rows.map(function (r) { return '<th>' + esc(r.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (open ? rows : rows.slice(0, 13)).join('') + '</tbody></table></div>' +
      (rows.length > 13
        ? '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="months" aria-expanded="' + open + '">' + (open ? tr('Show less') : tr('Show all ({n})', { n: months.length })) + '</button>'
        : '') +
      '</section>'
    );
  }

  function renderEmptyBanner(missingDays, msg, current, target) {
    var pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
    return (
      '<div class="empty-chart-box">' +
      '<strong>' + tr('More data is needed to draw this chart.') + '</strong><br/>' +
      esc(msg || trn(missingDays, 'About one more logged day is needed to see reliable trends.', 'About {n} more logged days are needed to see reliable trends.')) +
      (target > 0
        ? '<div class="empty-progress"><div class="progress-track"><div class="progress-fill" style="width:' + pct + '%;"></div></div><small>' + current + ' / ' + target + '</small></div>'
        : '') +
      '</div>'
    );
  }

  /** The symptom shown in the Focus tab: the chosen one, or the first in the list. */
  function getFocusSymptom() {
    var list = Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeHidden: state.statsIncludeHidden, includeChildren: false });
    var chosen = list.filter(function (v) { return v.item_id === state.focusSymptomId; })[0];
    if (chosen) return chosen;
    var times = {};
    state.dailyLog.forEach(function (l) { if (l.value > 0) times[l.item_id] = (times[l.item_id] || 0) + 1; });
    // The one with most to say.
    return list.reduce(function (best, v) { return !best || (times[v.item_id] || 0) > (times[best.item_id] || 0) ? v : best; }, null);
  }

  function renderStatsFocus(range, focus) {
    var name = esc(focus.name);
    var picker =
      '<select class="select-input select-sm" id="focus-select" aria-label="' + tr('Symptom') + '">' +
      Analytics.getFilteredItems(state.configItems, { block: 'symptoms', includeHidden: state.statsIncludeHidden, includeChildren: false }).map(function (v) {
        return '<option value="' + esc(v.item_id) + '"' + (v === focus ? ' selected' : '') + '>' + esc(v.name) + '</option>';
      }).join('') + '</select>';
    var rep = Analytics.computeFocusReport(
      focus.item_id,
      range.dates,
      state.configItems,
      state.coreMap,
      state.logMap,
      state.statsIncludeHidden,
      state.today
    );

    if (!rep.hasEnoughData) {
      return '<section class="card"><div class="card-header"><h3 class="card-title">' + tr('Focus') + '</h3>' + picker + '</div>' +
        renderEmptyBanner(rep.missingDays, tr('Log at least 3 full days ({n} to go) to spot times, triggers and protective factors.', { n: rep.missingDays }), rep.compiledCount, 3) +
        '</section>';
    }

    if (rep.episodeCount === 0) {
      return '<section class="card"><div class="card-header"><h3 class="card-title">' + name + '</h3>' + picker + '</div>' +
        '<div class="card-subtitle">' + tr('Never logged in this period.') + '</div></section>';
    }

    var kpis =
      '<div class="kpi-row">' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Days with {name}', { name: name }) + '</div><div class="kpi-val" style="color:var(--orange);">' + rep.episodeCount + ' <span style="font-size:14px;color:var(--text-muted);">' + tr('of {total}', { total: rep.compiledCount }) + ' (' + rep.episodePct + '%)</span></div><div class="kpi-sub">' +
      tr('{n}× this week', { n: rep.weekCount }) + (state.statsPeriod !== 'all' ? ' · ' + tr('{n} total', { n: rep.totalCount }) : '') +
      (rep.daysSince !== null ? ' · ' + tr('last: {when}', { when: formatDaysAgo(rep.daysSince) }) : '') + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Other days') + '</div><div class="kpi-val" style="color:var(--positive);">' + rep.calmDaysCount + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Most frequent time of day') + '</div><div class="kpi-val">' + (rep.peakTimeOfDay ? esc(tr(rep.peakTimeOfDay.label)) : '—') + '</div><div class="kpi-sub">' + (rep.peakTimeOfDay ? tr('{pct}% of timed episodes', { pct: rep.peakTimeOfDay.pct }) : rep.timeOfDay.some(function (t) { return t.count > 0; }) ? tr('Not clear yet') : tr('Use Morning/Afternoon/Evening')) + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Most sensitive day') + '</div><div class="kpi-val">' + (rep.peakWeekday ? esc(tr(rep.peakWeekday.label)) : '—') + '</div><div class="kpi-sub">' + (rep.peakWeekday ? trn(rep.peakWeekday.episodeCount, '{n} episode ({pct}%)', '{n} episodes ({pct}%)', { pct: rep.peakWeekday.episodePct }) : tr('Not clear yet')) + '</div></div>' +
      '</div>';

    var timeBars = rep.timeOfDay.map(function (t) {
      return (
        '<div style="margin-bottom:9px;">' +
        '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:600;"><span>' + esc(tr(t.label)) + '</span><span>' + t.count + ' (' + t.pct + '%)</span></div>' +
        '<div class="progress-track"><div class="progress-fill" style="width:' + t.pct + '%;background:var(--orange);"></div></div>' +
        '</div>'
      );
    }).join('');

    var weekdayBars = rep.weekdayStats.map(function (w) {
      return (
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12.5px;">' +
        '<span style="width:32px;font-weight:700;">' + esc(tr(w.label)) + '</span>' +
        '<div class="progress-track" style="flex:1;margin-top:0;"><div class="progress-fill" style="width:' + w.episodePct + '%;background:var(--orange);"></div></div>' +
        '<span style="min-width:60px;text-align:right;color:var(--text-muted);">' + w.episodeCount + '/' + w.totalCompiled + ' (' + w.episodePct + '%)</span>' +
        '</div>'
      );
    }).join('');

    var triggersHtml = rep.triggerFactors.length === 0
      ? '<div class="card-subtitle">' + tr('No clear difference yet between days with it and the others.') + '</div>'
      : factorRows('triggers', rep.triggerFactors, function (tf) {
          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(tf.label) + doubtBadge(tf) + '</span>' +
            '<span class="impact-delta' + (tf.isClear ? ' bad' : '') + '">+' + tf.diffPct + ' ' + tr('pct. points') + '</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill danger" style="width:' + tf.pctInEpisodes + '%;"></div></div>' +
            '<div class="impact-meta">' +
            '<span>' + tr('Present on <strong>{a}%</strong> of days with it and <strong>{b}%</strong> of the others', { a: tf.pctInEpisodes, b: tf.pctInCalm }) + '</span>' +
            '</div>' +
            lowSampleNote(tf) +
            '</div>'
          );
        });

    var protectiveHtml = rep.protectiveFactors.length === 0
      ? '<div class="card-subtitle">' + tr('Keep logging habits and sleep to find what goes with better days.') + '</div>'
      : factorRows('protective', rep.protectiveFactors, function (pf) {
          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(pf.label) + ' <span class="pill-badge">' + esc(tr(pf.lagLabel)) + '</span>' + doubtBadge(pf) + '</span>' +
            '<span class="impact-delta' + (pf.isClear ? ' good' : '') + '">' + '−' + num(pf.meanWithout - pf.meanWith, 1) + ' ' + tr('pt') + '</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill positive" style="width:' + Math.min(100, pf.effect * 200).toFixed(1) + '%;"></div></div>' +
            '<div class="impact-meta">' +
            '<span>' + tr('Average level <strong>{a}</strong> with, <strong>{b}</strong> without', { a: num(pf.meanWith, 1), b: num(pf.meanWithout, 1) }) + '</span>' +
            '<span>' + tr('{days} with, {b} without', { days: trn(pf.nWith, '{n} day', '{n} days'), b: pf.nWithout }) + '</span>' +
            '</div>' +
            lowSampleNote(pf) +
            '</div>'
          );
        });

    var logRows = rep.episodesLog.length === 0
      ? '<div class="card-subtitle">' + tr('Never logged in this period.') + '</div>'
      : '<div style="overflow-x:auto;"><table class="data-table stack-table"><thead><tr>' +
        '<th>' + tr('Date') + '</th><th>' + tr('Intensity') + '</th><th>' + tr('When') + '</th><th>' + tr('Sleep (that night / the one before)') + '</th><th>' + tr('Context and details') + '</th>' +
        '</tr></thead><tbody>' +
        rep.episodesLog.slice(0, state.expanded.episodes ? undefined : 5).map(function (ep) {
          var sleepStr = (ep.sleepHours !== null ? formatDuration(ep.sleepHours) : '—') + ' / ' + (ep.prevSleepHours !== null ? formatDuration(ep.prevSleepHours) : '—');
          var details = [];
          if (ep.context) details.push(ep.context);
          if (ep.themes.length > 0) details.push(tr('Details') + ': ' + ep.themes.join(', '));
          if (ep.note) details.push(tr('Note') + ': ' + ep.note);
          return (
            '<tr>' +
            '<td><strong>' + esc(formatShortDate(ep.date)) + '</strong></td>' +
            '<td data-label="' + tr('Intensity') + '">' + (isScale(focus) ? ep.level + '/' + Analytics.scaleMax(focus) : tr('Yes')) + '</td>' +
            '<td data-label="' + tr('When') + '">' + esc(timeLabel(ep.time)) + '</td>' +
            '<td data-label="' + tr('Sleep (that night / the one before)') + '">' + esc(sleepStr) + '</td>' +
            '<td class="wide-cell">' + (details.length > 0 ? esc(details.join(' · ')) : '<span style="color:var(--text-dim);">' + tr('No notes') + '</span>') + '</td>' +
            '</tr>'
          );
        }).join('') +
        '</tbody></table></div>' +
        (rep.episodesLog.length > 5
          ? '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="episodes" aria-expanded="' + Boolean(state.expanded.episodes) + '">' +
            (state.expanded.episodes ? tr('Show less') : tr('Show all ({n})', { n: rep.episodesLog.length })) + '</button>'
          : '');

    return (
      '<section class="card">' +
      '<div class="card-header"><div><h3 class="card-title">' + name + '</h3><div class="card-subtitle">' + esc(range.label) + ' · ' + tr('When it shows up and what goes with it') + '</div></div>' + picker + '</div>' +
      kpis +
      chartWrap(Charts.renderFocusTimelineSvg(focus.item_id, range.dates, state.coreMap, state.logMap, isPhone(), Analytics.scaleMax(focus)), 'focus') +
      '<div class="card-subtitle" style="margin-top:6px;">' + (Charts.groupSize(range.dates.length) > 1
        ? tr('Line = hours of sleep · Orange bars = how often there was {name}', { name: name })
        : tr('Line = hours of sleep · Orange bars = days with {name}', { name: name })) + '</div>' +
      '</section>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('What comes with it') + '</h3><div class="card-subtitle">' + tr('More common on days with it than on others. This is an association, not necessarily the cause') + '</div></div></div>' + triggersHtml + '</section>' +
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('When there is less') + '</h3><div class="card-subtitle">' + tr('Habits and sleep linked to lower levels, on the same or the next day') + '</div></div></div>' + protectiveHtml + '</section>' +
      '</div>' +

      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('When it happens (time of day)') + '</h3>' + timeBars + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Frequency by weekday') + '</h3>' + weekdayBars + '</section>' +
      '</div>' +

      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Episode log') + '</h3>' + logRows + '</section>'
    );
  }

  /** One square per day of the year, colored by mood. */
  function renderYearCard() {
    var year = state.yearView;
    var thisYear = Number(state.today.slice(0, 4));
    var firstRated = Object.keys(state.coreMap).filter(function (d) { return Seed.MOOD_BY_VALUE[(state.coreMap[d] || {}).mood]; }).sort()[0] || state.today;
    var firstYear = Number(firstRated.slice(0, 4));
    var count = 0;
    var rows = Analytics.MONTH_NAMES.map(function (_, m) {
      // No rows of gray for the months before the first day or after today.
      if ((year === firstYear && m + 1 < Number(firstRated.slice(5, 7))) || (year === thisYear && m + 1 > Number(state.today.slice(5, 7)))) return '';
      var name = Analytics.monthShort(m + 1);
      var days = new Date(year, m + 1, 0).getDate();
      var cells = '';
      for (var d = 1; d <= days; d++) {
        var ymd = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        var mood = Seed.MOOD_BY_VALUE[(state.coreMap[ymd] || {}).mood];
        if (mood) count += 1;
        cells += '<i' + (mood
          ? ' style="background:' + mood.color + '" title="' + d + ' ' + name + ': ' + esc(tr(mood.label)) + '" data-tip="' + ymd + ': ' + esc(tr(mood.label)) + '"'
          : '') + '></i>';
      }
      return '<div class="year-row"><span>' + name + '</span>' + cells + '</div>';
    }).join('');
    return (
      '<section class="card">' +
      '<div class="card-header keep-row"><div><h3 class="card-title">' + tr('Your year in color') + '</h3>' +
      '<div class="card-subtitle">' + tr('Each square is a day, from 1 to 31') + '</div></div>' +
      '<div class="toolbar-group no-wrap">' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="year-shift" data-shift="-1" aria-label="' + tr('Previous year') + '"' + (year <= firstYear ? ' disabled' : '') + '>‹</button>' +
      '<strong>' + year + '</strong>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="year-shift" data-shift="1" aria-label="' + tr('Next year') + '"' + (year >= thisYear ? ' disabled' : '') + '>›</button>' +
      '</div></div>' +
      '<div class="tip-area"><div class="year-grid" role="img" aria-label="' + tr('Mood in {year}, days logged: {n}', { year: year, n: count }) + '">' + rows + '</div>' +
      (count > 0 ? '<div class="chart-foot"><div class="chart-tip hint" aria-live="polite">' + tr('Tap a colored day to read it') + '</div>' + exportButton('year:' + year) + '</div>' : '<div class="chart-tip"></div>') + '</div>' +
      '<div class="year-legend">' + Seed.MOOD_LEVELS.map(function (l) {
        return '<span><i style="background:' + l.color + '"></i>' + esc(tr(l.label)) + '</span>';
      }).join('') + '</div>' +
      '</section>'
    );
  }

  /** The main numbers of the period, before the charts. */
  function renderSummaryCard(range, actRes, hasMood) {
    function avg(dates, field) {
      var vals = (dates || []).map(function (d) { return (state.coreMap[d] || {})[field]; }).filter(Analytics.hasValue).map(Number);
      return vals.length > 0 ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
    }
    function box(label, field, unit) {
      var now = avg(range.dates, field);
      if (now === null) return ''; // never logged in the period: a dash would only take room
      var before = avg(range.prevDates, field);
      var diff = before !== null ? now - before : null;
      var sub = diff === null ? '' : Math.abs(diff) < 0.05 ? tr('same as before') : (diff > 0 ? '▲ ' : '▼ ') + tr('{diff} vs before', { diff: unit === 'h' ? formatDuration(Math.abs(diff)) : num(Math.abs(diff), 1) });
      return '<div class="kpi-box"><div class="kpi-label">' + label + '</div><div class="kpi-val">' +
        (unit === 'h' ? formatDuration(now) : num(now, 1) + '<small> / 5</small>') + '</div><div class="kpi-sub">' + sub + '</div></div>';
    }
    var compiled = range.dates.filter(function (d) { return Analytics.isCheckinDay(d, state.coreMap, state.logMap); }).length;
    return (
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('At a glance') + '</h3><div class="card-subtitle">' + esc(range.label) + '</div></div></div>' +
      '<div class="kpi-row kpi-4" style="margin-bottom:0;">' +
      box(tr('Average mood'), 'mood', '') +
      box(tr('Average sleep'), 'sleep_hours', 'h') +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Days logged') + '</div><div class="kpi-val">' + compiled + '<small> ' + tr('of {total}', { total: range.dates.length }) + '</small></div></div>' +
      (hasMood ? '<div class="kpi-box"><div class="kpi-label">' + tr('Days in a good mood in a row') + '</div><div class="kpi-val">' + actRes.currentGoodMoodStreak + '</div><div class="kpi-sub">' + tr('best {n}', { n: actRes.bestGoodMoodStreak }) + '</div></div>' : '') +
      '</div></section>'
    );
  }

  function renderStatsOverview(range) {
    // Not the options: the average below is against all the other days, see computeImpacts.
    var allTrackable = Analytics.getFilteredItems(state.configItems, {
      includeHidden: state.statsIncludeHidden,
      includeChildren: false
    }).filter(function (v) { return v.block !== 'metrics'; });

    if (!allTrackable.some(function (v) { return v.item_id === state.highlightId; })) state.highlightId = '';
    var timeline = Analytics.computeMoodTimeline(range.dates, state.coreMap, state.logMap, state.highlightId);
    var highlightItem = state.highlightId ? getItemById(state.highlightId) : null;
    var counts = Analytics.computeMoodCounts(range.dates, state.coreMap);
    var weekday = Analytics.computeWeekdayMoods(range.dates, state.coreMap);
    var stability = Analytics.computeMoodStability(range.dates, range.prevDates, state.coreMap);
    var actRes = Analytics.computeActivitiesGoalsAndStreaks(
      range.dates,
      state.today,
      state.configItems,
      state.coreMap,
      state.logMap,
      state.statsIncludeHidden
    );
    var often = Analytics.computeOftenTogether(
      range.dates,
      state.oftenMood,
      state.configItems,
      state.coreMap,
      state.logMap,
      state.statsIncludeHidden
    );

    // Without any mood its charts would only say that they are empty, one after the other: a line is enough.
    var hasMood = Object.keys(state.coreMap).some(function (d) { return Analytics.hasValue(state.coreMap[d].mood); });

    // 1. Mood over time
    var timelineContent = !timeline.hasEnoughData
      ? renderEmptyBanner(timeline.missingDays, tr('Log your mood on at least 2 days to draw the chart.'), timeline.ratedCount, 2)
      : chartWrap(Charts.renderMoodTimelineSvg(timeline.points, state.moodChartMode, highlightItem ? highlightItem.name : '', isPhone()), 'mood') +
        (highlightItem && timeline.highlightedCount > 0
          ? '<div class="card-subtitle" style="margin-top:8px;">' + tr('With <strong>{name}</strong> ({days}): average mood <strong>{a}</strong>, other days <strong>{b}</strong>', {
              name: esc(highlightItem.name),
              days: trn(timeline.highlightedCount, '{n} day', '{n} days'),
              a: timeline.avgHighlighted !== null ? num(timeline.avgHighlighted, 2) : '—',
              b: timeline.avgNonHighlighted !== null ? num(timeline.avgNonHighlighted, 2) : '—'
            }) + '</div>'
          : '');

    var timelineCard = !hasMood
      ? '<section class="card"><h3 class="card-title">' + tr('Mood chart') + '</h3><div class="card-subtitle">' + tr('Tap a face in Today for a couple of days: its charts appear here.') + '</div></section>'
      : '<section class="card">' +
      '<div class="card-header">' +
      '<div><h3 class="card-title">' + tr('Mood chart') + '</h3><div class="card-subtitle">' + esc(range.label) + (timeline.avgMood ? ' · ' + tr('Average') + ' ' + num(timeline.avgMood, 1) + '/5' : '') + '</div></div>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn btn-sm ' + (state.moodChartMode === 'line' ? 'btn-primary' : '') + '" data-action="chart-mode" data-mode="line">' + tr('Line') + '</button>' +
      '<button type="button" class="btn btn-sm ' + (state.moodChartMode === 'bar' ? 'btn-primary' : '') + '" data-action="chart-mode" data-mode="bar">' + tr('Bars') + '</button>' +
      '<select class="select-input select-sm" id="highlight-select" aria-label="' + tr('Highlight an item on the chart') + '">' +
      '<option value="">' + tr('Highlight a habit or symptom...') + '</option>' +
      allTrackable.map(function (v) {
        return '<option value="' + esc(v.item_id) + '"' + (state.highlightId === v.item_id ? ' selected' : '') + '>' + esc(v.name) + '</option>';
      }).join('') +
      '</select>' +
      '</div>' +
      '</div>' +
      timelineContent +
      '</section>';

    // 2. Mood count
    var countsContent = '<div style="display:flex;flex-direction:column;align-items:center;gap:10px;">' +
        '<div class="mood-arc">' + Charts.renderMoodArcSvg(counts.levels, counts.total) + '</div>' +
        '<div class="mood-row" style="width:100%;margin-bottom:0;">' +
        counts.levels.slice().reverse().map(function (lvl) {
          var meta = Seed.MOOD_BY_VALUE[lvl.value];
          return (
            '<div class="mood-btn" style="min-height:66px;cursor:default;">' +
            Charts.renderMoodFaceSvg(lvl.value, 24) +
            '<strong style="font-size:13px;">' + lvl.count + ' <span style="font-size:11px;color:var(--text-muted);">(' + lvl.pct + '%)</span></strong>' +
            '<span class="mood-btn-label">' + esc(tr(meta.label)) + '</span>' +
            '</div>'
          );
        }).join('') +
        '</div>' +
        '</div><div class="chart-foot">' + exportButton('count') + '</div>';

    // 3. Average mood Mon-Sun
    var weekdayContent = !weekday.hasEnoughData
      ? renderEmptyBanner(weekday.missingDays, '', weekday.ratedCount, 3)
      : '<div class="svg-chart-wrap">' + Charts.renderWeekdayBarsSvg(weekday.weekdays, weekday.bestDow) + '</div>' +
        '<div class="card-subtitle" style="margin-top:6px;">' +
        (weekday.isTooEarly ? tr('The best day appears when at least two weekdays have 3 moods each.')
          : [[tr('Best day'), weekday.bestDow], [tr('Lowest'), weekday.worstDow]].filter(function (x) { return x[1]; }).map(function (x) {
              return x[0] + ': <strong>' + esc(tr(x[1].label)) + '</strong> (' + num(x[1].avg, 2) + ')';
            }).join(' · ')) +
        '</div>' + '<div class="chart-foot">' + exportButton('weekday') + '</div>';

    // 4. Mood stability (0-100)
    var stabilityContent = !stability.hasEnoughData
      ? renderEmptyBanner(stability.missingDays, stability.explanation, Math.max(0, 14 - stability.missingDays), 14)
      : '<div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;">' +
        '<div><div style="font-size:38px;font-weight:800;line-height:1;color:var(--accent);">' + stability.score + '<span style="font-size:16px;color:var(--text-muted);"> / 100</span></div>' +
        '<div style="margin-top:6px;"><span class="pill-badge accent">' + esc(tr(stability.bandLabel)) + '</span>' +
        (stability.delta !== null
          ? ' <span class="pill-badge ' + (stability.delta >= 0 ? 'positive' : 'warn') + '">' + tr('{diff} vs previous period', { diff: (stability.delta >= 0 ? '+' : '') + stability.delta }) + '</span>'
          : '') +
        '</div></div>' +
        '<div style="flex:1;min-width:160px;">' + Charts.renderStabilityWaveSvg(stability.vals) + '</div>' +
        '</div>' +
        '<div class="card-subtitle" style="margin-top:8px;">' + esc(stability.explanation) + '</div>';

    // 5. Goals, streaks & activity count
    function goalLine(name, text, pct, isKept, isOver) {
      return (
        '<div style="margin-bottom:10px;">' +
        '<div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;font-weight:700;">' +
        '<span class="goal-name">' + esc(name) + '</span>' +
        '<span style="text-align:right;color:' + (isKept ? 'var(--positive)' : isOver ? 'var(--danger)' : 'var(--text)') + ';">' + text + '</span>' +
        '</div>' +
        '<div class="progress-track"><div class="progress-fill ' + (isKept ? 'positive' : isOver ? 'danger' : '') + '" style="width:' + pct + '%;"></div></div>' +
        '</div>'
      );
    }
    var goalLines = actRes.goals.map(function (g) {
      return goalLine(g.name, g.isLimit ? tr('{done} this week, at most {target}', { done: g.doneThisWeek, target: g.target }) : tr('{done}/{target} this week', { done: g.doneThisWeek, target: g.target }),
        g.pct, g.achieved, g.isLimit && !g.achieved);
    });
    var thisWeek = Analytics.listDatesBetween(Analytics.getWeekMonday(state.today), state.today);
    Analytics.computeNumbersReport(thisWeek, [], state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden).rows.forEach(function (r) {
      if (r.goal) goalLines.push(goalLine(r.name + ' (' + goalText(getItemById(r.id), r.goal) + ')', trn(r.goalDays, '{n} day out of {total}', '{n} days out of {total}', { total: r.count }), Math.round(r.goalDays / r.count * 100), r.goalDays === r.count, false));
    });
    var goalsHtml = goalLines.join('');

    /** The goal of some days a week and the weeks in a row it was kept. Alone, the best says its unit: "best 7" would look like days. */
    function goalRow(a) {
      return [
        tr('goal {n}× a week', { n: esc(a.item.weekly_goal) }),
        a.currentStreak > 0 ? trn(a.currentStreak, '{n} week in a row', '{n} weeks in a row') : '',
        a.maxStreak === 0 ? '' : a.currentStreak > 0 ? tr('best {n}', { n: a.maxStreak }) : trn(a.maxStreak, 'best {n} week', 'best {n} weeks')
      ].filter(Boolean).join(' · ');
    }

    var activitiesHtml = limitRows('activities', actRes.activities.map(function (a) {
      var hasDet = itemHasAnyDetails(a.item, state.statsIncludeHidden);
      var countSub = a.isAvoid
        ? tr('{n}× this week', { n: a.weekSlips }) + (state.statsPeriod !== 'all' ? ' · ' + tr('{n} total', { n: a.totalSlips }) : '')
        : tr('{n}× this week', { n: a.weekCount }) + (state.statsPeriod !== 'all' ? ' · ' + tr('{n} total', { n: a.totalCount }) : '') +
          (a.daysSince !== null && a.daysSince >= 2 ? ' · ' + tr('last: {when}', { when: formatDaysAgo(a.daysSince) }) : '');
      var mainSub = a.isAvoid
        ? (a.currentStreak > 0 ? trn(a.currentStreak, '{n} day without', '{n} days without') + ' · ' : '') + tr('best {n}', { n: a.maxStreak }) + ' · ' + trn(a.slips, 'happened {n} time', 'happened {n} times')
        : a.streakUnit === 'weeks' ? goalRow(a)
        : (a.currentStreak > 0 ? trn(a.currentStreak, '{n} day in a row', '{n} days in a row') + ' · ' : '') + tr('best {n}', { n: a.maxStreak });
      return (
        '<div class="activity-line">' +
        '<div><div class="activity-title-row"><strong>' + esc(a.name) + '</strong>' +
        (hasDet ? '<button type="button" class="inline-detail-btn" data-action="open-item-details" data-id="' + esc(a.item_id) + '">' + tr('Details') + ' ›</button>' : '') +
        '</div><small>' + mainSub +
        (Analytics.isPaused(a.item, state.today) ? ' · ' + tr('on pause') : '') + '</small>' +
        '<small class="activity-counts">' + countSub + '</small></div>' +
        '<div class="strength" role="img" aria-label="' + tr('Strength {n} out of 100', { n: a.strength }) + '"><div class="strength-bar"><i style="width:' + a.strength + '%"></i></div><small>' + a.strength + '</small></div>' +
        '<span><strong>' + a.count + '×</strong> ' + a.pct + '%</span>' +
        '</div>'
      );
    }), 6);

    // 6. Often together
    var oftenButtons = [5, 4, 3, 2, 1].map(function (mv) {
      var mMeta = Seed.MOOD_BY_VALUE[mv];
      return (
        '<button type="button" class="btn btn-sm ' + (state.oftenMood === mv ? 'btn-primary' : '') + '" data-action="often-mood" data-mood="' + mv + '">' +
        esc(tr(mMeta.label)) +
        '</button>'
      );
    }).join('');

    var oftenList = !often.hasEnoughData
      ? '<div class="empty-chart-box" style="margin-top:10px;">' + (often.totalMoodDays === 0 ? tr('No days with this mood in the selected period.')
        : tr('It takes at least 3 days with this mood ({n} so far in this period).', { n: often.totalMoodDays })) + '</div>'
      : often.items.length === 0
      ? '<div class="card-subtitle" style="margin-top:10px;">' + tr('No activity or symptom logged on these days.') + '</div>'
      : '<div style="display:flex;flex-wrap:wrap;gap:7px;margin-top:10px;">' +
        often.items.slice(0, 8).map(function (it) {
          // One of the options of something to avoid is as welcome as that.
          var cls = it.block === 'habits' && !Analytics.isAvoid(getItemById(it.item.parent_id) || it.item) ? 'positive' : 'warn';
          var lbl = it.parentName ? it.name + ' (' + it.parentName + ')' : it.name;
          return '<span class="pill-badge ' + cls + '">' + esc(lbl) + ' · ' + it.count + '× (' + it.pct + '%)</span>';
        }).join('') +
        '</div>';

    var detailsCard = renderItemDetailsCard(range);

    var moreCharts = Boolean(prefs.moodMore);
    // Whoever rates few of the days came for the habits.
    var loggedDays = range.dates.filter(function (d) { return Analytics.isCheckinDay(d, state.coreMap, state.logMap); });
    var ratedDays = loggedDays.filter(function (d) { return Analytics.hasValue((state.coreMap[d] || {}).mood); });
    var habitsFirst = actRes.activities.length > 0 && ratedDays.length < loggedDays.length / 2;
    var habitsRow =
      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title">' + tr('Your habits') + '</h3><div class="card-subtitle" style="margin-bottom:8px;">' + tr('The bar is the strength of the habit, 0–100: it grows each time and drops only a little when you miss a day') +
      (actRes.activities.some(function (a) { return a.isAvoid; }) ? '. ' + tr('For the things to avoid the days without count') : '') +
      (actRes.activities.some(function (a) { return Analytics.hasRestDays(a.item); }) ? '. ' + tr('With a goal for the week, the percentage is how much of it you reached, and the weeks in a row are all counted with the goal it has now') : '') + '</div>' + (activitiesHtml ? '<div class="activity-line activity-head"><div></div><small>' + tr('Strength') + '</small><small>' + tr('Times') + '</small></div>' + activitiesHtml : '<div class="card-subtitle">' + tr('No activity in this period.') + '</div>') + '</section>' +
      '<div>' + (goalsHtml ? '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Goals this week') + '</h3>' + goalsHtml + '</section>' : '') +
      renderWeeklyCard() + '</div>' +
      '</div>';
    var roadmap = state.demo ? null : Analytics.computeUnlockRoadmap(state.configItems, state.coreMap, state.logMap, state.today);
    var html =
      renderSummaryCard(range, actRes, hasMood) +
      (roadmap ? renderUnlockProgressCard(roadmap) : '') +
      (habitsFirst ? habitsRow + detailsCard + timelineCard : timelineCard + habitsRow + detailsCard);
    if (!hasMood) return html;
    html +=
      (counts.hasEnoughData
        ? '<div class="stats-grid-2">' +
          '<section class="card" id="mood-count"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Mood count') + '</h3>' + countsContent + '</section>' +
          '<section class="card" id="mood-weekday"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Average mood by weekday') + '</h3>' + weekdayContent + '</section>' +
          '</div>'
        : '') +
      renderYearCard() +
      '<button type="button" class="more-toggle" data-action="toggle-more" data-key="moodCharts" aria-expanded="' + moreCharts + '"><span><strong>' + tr('More about mood') + '</strong><small>' + tr('How steady it is, and what comes with it') + '</small></span><i aria-hidden="true">' + (moreCharts ? '▴' : '▾') + '</i></button>';
    if (!moreCharts) return html;
    return (
      html +
      '<div class="stats-grid-2">' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + tr('Mood stability') + '</h3>' + stabilityContent + '</section>' +
      '<section class="card"><h3 class="card-title" style="margin-bottom:8px;">' + tr('Often together') + '</h3><div class="card-subtitle" style="margin-bottom:8px;">' + tr('What comes up most often when you feel') + ':</div><div class="toolbar-group">' + oftenButtons + '</div>' + oftenList + '</section>' +
      '</div>'
    );
  }

  function renderStatsImpacts(range) {
    var symptomOptions = Analytics.getFilteredItems(state.configItems, {
      block: 'symptoms',
      includeHidden: state.statsIncludeHidden,
      includeChildren: true
    });

    if (['mood', 'symptom_index'].indexOf(state.impactOutcome) === -1 && !symptomOptions.some(function (s) { return s.item_id === state.impactOutcome; })) {
      state.impactOutcome = 'mood'; // hidden or deleted in the meantime
    }
    if (state.impactOutcome === 'mood' && symptomOptions.length > 0 && !Object.keys(state.coreMap).some(function (d) { return Analytics.hasValue(state.coreMap[d].mood); })) {
      state.impactOutcome = 'symptom_index';
    }
    var res = Analytics.computeImpacts({
      dates: range.dates,
      factorCategory: state.impactFactorCat,
      outcomeTarget: state.impactOutcome,
      lagDays: state.impactLag,
      configItems: state.configItems,
      coreMap: state.coreMap,
      logMap: state.logMap,
      includeHidden: state.statsIncludeHidden,
      today: state.today
    });

    var controls =
      '<section class="card">' +
      '<div class="card-header"><div><h3 class="card-title">' + tr('Impacts') + '</h3><div class="card-subtitle">' + tr('Average on days with and without each factor. It shows what goes together, not what causes what') + '. ' +
      tr('A link is shown as clear only when chance would rarely give it, among all the comparisons made here. Something else may still explain it.') + '</div></div></div>' +
      '<div class="toolbar-group impact-controls" style="gap:10px;">' +
      '<label style="font-size:13px;font-weight:700;">' + tr('How') + ' ' +
      '<select class="select-input" id="impact-factor-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="all"' + (state.impactFactorCat === 'all' ? ' selected' : '') + '>' + tr('All factors') + '</option>' +
      '<option value="habits"' + (state.impactFactorCat === 'habits' ? ' selected' : '') + '>' + tr('Habits') + '</option>' +
      '<option value="sleep"' + (state.impactFactorCat === 'sleep' ? ' selected' : '') + '>' + tr('Sleep ranges') + '</option>' +
      '<option value="screen_hours"' + (state.impactFactorCat === 'screen_hours' ? ' selected' : '') + '>' + tr('Screen time') + '</option>' +
      '<option value="metrics"' + (state.impactFactorCat === 'metrics' ? ' selected' : '') + '>' + tr('Other numbers') + '</option>' +
      '<option value="symptoms"' + (state.impactFactorCat === 'symptoms' ? ' selected' : '') + '>' + tr('Symptoms') + '</option>' +
      '</select></label>' +

      '<label style="font-size:13px;font-weight:700;">' + tr('relate to') + ' ' +
      '<select class="select-input" id="impact-outcome-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="mood"' + (state.impactOutcome === 'mood' ? ' selected' : '') + '>' + tr('Mood (1–5)') + '</option>' +
      (symptomOptions.length > 0 ? '<option value="symptom_index"' + (state.impactOutcome === 'symptom_index' ? ' selected' : '') + '>' + tr('All symptoms together') + '</option>' : '') +
      symptomOptions.map(function (s) {
        return '<option value="' + esc(s.item_id) + '"' + (state.impactOutcome === s.item_id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('') +
      '</select></label>' +

      '<label style="font-size:13px;font-weight:700;">' + tr('on the') + ' ' +
      '<select class="select-input" id="impact-lag-select" style="width:auto;display:inline-block;margin-left:4px;">' +
      '<option value="0"' + (state.impactLag === 0 ? ' selected' : '') + '>' + tr('Same day') + '</option>' +
      '<option value="1"' + (state.impactLag === 1 ? ' selected' : '') + '>' + tr('Next day') + '</option>' +
      '</select></label>' +
      '</div>' +
      '</section>';

    if (!res.hasEnoughData) {
      return controls + '<section class="card">' + renderEmptyBanner(res.missingDays, tr('At least 10 logged days with the selected outcome are needed to compute impacts ({n} to go).', { n: res.missingDays }), res.totalEvaluatedDays, 10) + '</section>';
    }

    function impactRows(list) {
      return list.map(function (f) {
          var isGood = f.isImprovement === true;
          // What may be chance has no color: it is neither good nor bad.
          var colorCls = !f.isClear || f.isImprovement === null ? '' : isGood ? 'good' : 'bad';
          // Half of the scale fills the bar.
          var barHalfWidth = Math.min(48, Math.max(2, Math.abs(f.effect) * 96));
          var fillStyle = (isGood ? 'left' : 'right') + ':50%;width:' + barHalfWidth.toFixed(1) + '%;';

          return (
            '<div class="impact-row">' +
            '<div class="impact-head">' +
            '<span class="impact-name">' + esc(f.label) + doubtBadge(f) + '</span>' +
            '<span class="impact-delta ' + colorCls + '">' + (f.deltaAbs < 0 ? '−' : '+') + num(Math.abs(f.deltaAbs), 1) + ' ' + tr('pt') + '</span>' +
            '</div>' +
            '<div class="diverge-track"><div class="diverge-center"></div><div class="diverge-fill ' + colorCls + '" style="' + fillStyle + '"></div></div>' +
            '<div class="impact-meta">' +
            '<span>' + tr('Average <strong>{a}</strong> with, <strong>{b}</strong> without', { a: num(f.meanWith, 1), b: num(f.meanWithout, 1) }) + '</span>' +
            '<span>' + tr('{days} with, {b} without', { days: trn(f.nWith, '{n} day', '{n} days'), b: f.nWithout }) + '</span>' +
            '</div>' +
            lowSampleNote(f) +
            '</div>'
          );
      });
    }

    if (res.factors.length === 0) {
      return controls + '<section class="card"><div class="empty-chart-box">' + tr('No factor has both days with it and days without it in this period yet.') + '</div></section>';
    }

    var better = res.factors.filter(function (f) { return !f.lowSample && f.isClear && f.isImprovement === true; });
    var worse = res.factors.filter(function (f) { return !f.lowSample && f.isClear && f.isImprovement === false; });
    var rest = res.factors.filter(function (f) { return better.indexOf(f) === -1 && worse.indexOf(f) === -1; });

    function impactCard(key, title, list, max) {
      return '<section class="card"><h3 class="card-title" style="margin-bottom:10px;">' + title + '</h3>' +
        (list.length > 0 ? limitRows(key, impactRows(list), max) : '<div class="card-subtitle">' + tr('Nothing clear yet in this period.') + '</div>') +
        '</section>';
    }

    return (
      controls +
      '<div class="stats-grid-2">' +
      impactCard('better', tr('When things go better'), better, 5) +
      impactCard('worse', tr('When things go worse'), worse, 5) +
      '</div>' +
      (rest.length > 0 ? impactCard('rest', tr('Little data, or no clear difference'), rest, 0) : '')
    );
  }

  function formatIntensity(row) {
    if (row.daysCount === 0 || !isScale(row.item)) return '—';
    return num(row.avgIntensity, 1) + ' / ' + Analytics.scaleMax(row.item);
  }

  function renderWeeklyCard() {
    function versusLastWeek(diff, toText) {
      if (diff === null) return '';
      return Math.abs(diff) < 0.05 ? tr('same as before') : tr('{diff} vs last week', { diff: (diff > 0 ? '+' : '−') + toText(Math.abs(diff)) });
    }
    function reportOf(monday) {
      return Analytics.computeWeeklyReport(monday, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden, state.today);
    }
    var weekly = reportOf(state.reportWeekMonday);
    // On a Monday the week has just begun: the one that is over is what there is to look at.
    if (!weekly.hasEnoughData && !state.weekPicked) {
      var lastOne = reportOf(Analytics.addDays(state.reportWeekMonday, -7));
      if (lastOne.hasEnoughData) weekly = lastOne;
    }
    var title = weekly.weekEnd >= state.today ? tr('This week') : weekly.weekEnd >= Analytics.addDays(state.today, -7) ? tr('Last week') : tr('Week');

    // Only the boxes with something to say.
    var boxes =
      (weekly.avgMood === null ? '' : '<div class="kpi-box"><div class="kpi-label">' + tr('Average mood') + '</div><div class="kpi-val">' + num(weekly.avgMood, 1) + '</div><div class="kpi-sub">' + versusLastWeek(weekly.deltaMood, function (v) { return num(v, 1); }) + '</div></div>') +
      (weekly.avgSleep === null ? '' : '<div class="kpi-box"><div class="kpi-label">' + tr('Average sleep') + '</div><div class="kpi-val">' + formatDuration(weekly.avgSleep) + '</div><div class="kpi-sub">' + versusLastWeek(weekly.deltaSleep, formatDuration) + '</div></div>') +
      (!weekly.tracksSymptoms ? '' : '<div class="kpi-box"><div class="kpi-label">' + tr('Symptom-free days') + '</div><div class="kpi-val">' + weekly.symptomFreeDays + '<small> ' + tr('of {total}', { total: weekly.compiledDays }) + '</small></div><div class="kpi-sub">' + trn(weekly.daysWithSymptoms, '{n} day with symptoms', '{n} days with symptoms') + '</div></div>');
    var allWeekRows = [];
    weekly.allHabits.forEach(function (h) {
      var val = h.isAvoid
        ? (h.slips > 0 ? tr('{n}×', { n: h.slips }) : '0×') + (h.count > 0 ? ' · ' + trn(h.count, '{n} without', '{n} without') : '')
        : h.goal ? h.count + '/' + h.goal : h.count + '×';
      allWeekRows.push('<div class="week-item-line"><span>' + esc(h.name) + '</span><strong>' + esc(val) + '</strong></div>');
    });
    weekly.allSymptoms.forEach(function (s) {
      allWeekRows.push('<div class="week-item-line"><span>' + esc(s.name) + '</span><strong>' + s.count + '×</strong></div>');
    });
    weekly.allMetrics.forEach(function (m) {
      var mVal = m.input_type === 'number'
        ? trn(m.count, '{n} day', '{n} days') + (m.avg !== null ? ' (' + tr('avg') + ' ' + withUnit(m.avg, m.unit) + ')' : '')
        : m.count + '×';
      allWeekRows.push('<div class="week-item-line"><span>' + esc(m.name) + '</span><strong>' + esc(mVal) + '</strong></div>');
    });
    var weekAllOpen = Boolean(state.expanded.weekAll);
    var allWeekSection = allWeekRows.length === 0 ? '' :
      '<div class="week-all-wrap">' +
      '<button type="button" class="btn btn-sm show-more" data-action="toggle-more" data-key="weekAll" aria-expanded="' + weekAllOpen + '">' +
      (weekAllOpen ? tr('Show less') : tr('All items this week ({n})', { n: allWeekRows.length })) +
      '</button>' +
      (weekAllOpen ? '<div class="week-all-list">' + allWeekRows.join('') + '</div>' : '') +
      '</div>';

    var weeklyBody = !weekly.hasEnoughData
      ? renderEmptyBanner(weekly.missingDays, tr('Log at least 2 days this week to get the weekly report.')) + allWeekSection
      : (boxes ? '<div class="kpi-row">' + boxes + '</div>' : '') +
        '<div class="card-subtitle"><strong>' + tr('Top 3 habits') + ':</strong> ' +
        (weekly.topHabits.length > 0 ? weekly.topHabits.map(function (h) { return esc(h.name) + ' (' + h.count + '×)'; }).join(', ') : tr('None')) +
        '</div>' +
        (weekly.avoided.length > 0
          ? '<div class="card-subtitle"><strong>' + tr('Days without') + ':</strong> ' +
            weekly.avoided.map(function (h) { return esc(h.name) + ' (' + tr('{n} of {total}', { n: h.count, total: h.answered }) + ')'; }).join(', ') + '</div>'
          : '') +
        (weekly.topSymptoms.length > 0
          ? '<div class="card-subtitle"><strong>' + tr('Most frequent symptoms') + ':</strong> ' +
            weekly.topSymptoms.map(function (s) { return esc(s.name) + ' (' + s.count + '×)'; }).join(', ') + '</div>'
          : '') +
        allWeekSection;

    return (
      '<section class="card">' +
      '<div class="card-header keep-row">' +
      '<div><h3 class="card-title">' + title + '</h3><div class="card-subtitle">' + esc(formatShortDate(weekly.weekStart) + ' – ' + formatShortDate(weekly.weekEnd)) + '</div></div>' +
      '<div class="toolbar-group no-wrap">' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="report-shift-week" data-monday="' + Analytics.addDays(weekly.weekStart, -7) + '" aria-label="' + tr('Previous week') + '">‹</button>' +
      '<button type="button" class="btn btn-sm btn-arrow" data-action="report-shift-week" data-monday="' + Analytics.addDays(weekly.weekStart, 7) + '" aria-label="' + tr('Next week') + '"' + (weekly.weekEnd >= state.today ? ' disabled' : '') + '>›</button>' +
      '</div>' +
      '</div>' +
      weeklyBody +
      '</section>'
    );
  }

  /** The item currently shown in the Details card (preferring a habit with details). */
  function getDetailsItem() {
    var list = Analytics.getFilteredItems(state.configItems, {
      includeHidden: state.statsIncludeHidden,
      includeChildren: false
    }).filter(function (v) { return itemHasAnyDetails(v, state.statsIncludeHidden); });
    if (list.length === 0) return { list: [], chosen: null };
    var chosen = list.filter(function (v) { return v.item_id === state.detailsItemId; })[0];
    if (!chosen) {
      chosen = list.filter(function (v) { return v.block === 'habits'; })[0] || list[0];
    }
    return { list: list, chosen: chosen };
  }

  /** Filtered chronological entries of the chosen detailed item. */
  function renderDetailsEntriesList(repArg) {
    var rep = repArg;
    if (!rep) {
      var pick = getDetailsItem();
      if (!pick.chosen) return '';
      var allDates = Analytics.datesWithData(state.coreMap, state.logMap);
      var range = Analytics.resolveDateRange(state.statsPeriod, state.today, state.gridMonthYM, allDates);
      var past = range.dates.filter(function (d) { return d <= state.today; });
      if (past.length > 0) range = Object.assign({}, range, { dates: past });
      rep = Analytics.computeItemDetailsReport(
        pick.chosen.item_id, range.dates, state.today, state.configItems,
        state.coreMap, state.logMap, state.detailMap, state.statsIncludeHidden
      );
    }
    if (!rep) return '';
    var list = state.detailsScope === 'period' && state.statsPeriod !== 'all' ? rep.entries : rep.allEntries;
    var q = state.detailsQuery.trim();
    if (q) {
      list = list.filter(function (e) {
        var text = e.detail + ' ' + e.tags.map(function (t) { return t.name; }).join(' ');
        return Analytics.hasWords(text, q);
      });
    }
    if (list.length === 0) return '<div class="card-subtitle">' + (q ? tr('No detail with these words.') : tr('No details logged yet.')) + '</div>';
    return limitRows('detailEntries', list.map(function (e) {
      var mood = e.mood !== null ? Seed.MOOD_BY_VALUE[e.mood] : null;
      var tagsHtml = e.tags.length > 0
        ? '<span class="detail-entry-tags">' + e.tags.map(function (t) { return '<span class="pill-badge accent">' + esc(t.name) + '</span>'; }).join('') + '</span>'
        : '';
      return (
        '<button type="button" class="note-line" data-action="open-day" data-date="' + esc(e.date) + '">' +
        '<small><i' + (mood ? ' style="background:' + mood.color + '"' : '') + '></i>' + esc(formatDisplayDate(e.date)) + '</small>' +
        tagsHtml +
        (e.detail ? '<span>' + esc(e.detail) + '</span>' : '') +
        '</button>'
      );
    }), rep.children.length > 0 && !q ? 0 : 6);
  }

  /**
   * The mood of the days with an option against those with the others; nothing when the days are too few. No color, no
   * arrow and no order by mood: options may be the names of people, and this is not a ranking of them.
   */
  function optionMoodText(m) {
    if (m.lowSample) return '';
    return m.isClear
      ? tr('mood {a}, {b} with the others ({n} and {m} days)', { a: num(m.meanWith, 1), b: num(m.meanWithout, 1), n: m.nWith, m: m.nWithout })
      : tr('no clear difference in mood');
  }

  /** Card showing counts, recency ("days since last time") and entry log for any item with details. */
  function renderItemDetailsCard(range) {
    var pick = getDetailsItem();
    if (!pick.chosen) return '';
    var chosen = pick.chosen;
    var rep = Analytics.computeItemDetailsReport(
      chosen.item_id, range.dates, state.today, state.configItems,
      state.coreMap, state.logMap, state.detailMap, state.statsIncludeHidden
    );
    if (!rep) return '';

    var picker = pick.list.length > 1
      ? '<select class="select-input select-sm" id="details-item-select" aria-label="' + tr('Item') + '">' +
        pick.list.map(function (v) {
          return '<option value="' + esc(v.item_id) + '"' + (v.item_id === chosen.item_id ? ' selected' : '') + '>' + esc(v.name) + '</option>';
        }).join('') + '</select>'
      : '';

    var s = rep.summary;
    var wkNum = s.isAvoid ? s.weekSlips : s.weekCount;
    var perNum = s.isAvoid ? s.periodSlips : s.periodCount;
    var totNum = s.isAvoid ? s.totalSlips : s.totalCount;
    var kpis =
      '<div class="kpi-row' + (state.statsPeriod !== 'all' ? ' kpi-4' : '') + '">' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('This week') + '</div><div class="kpi-val">' + wkNum + '×</div>' +
      (chosen.weekly_goal ? '<div class="kpi-sub">' + tr('goal {n}× a week', { n: esc(chosen.weekly_goal) }) + '</div>' : '') + '</div>' +
      (state.statsPeriod !== 'all'
        ? '<div class="kpi-box"><div class="kpi-label">' + esc(range.label) + '</div><div class="kpi-val">' + perNum + '×</div>' +
          (!s.isAvoid ? '<div class="kpi-sub">' + s.periodPct + '%</div>' : '') + '</div>'
        : '') +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Total') + '</div><div class="kpi-val">' + totNum + '×</div>' +
      '<div class="kpi-sub">' + [
        state.statsPeriod === 'all' && !s.isAvoid ? s.totalPct + '%' : '',
        totNum >= 3 && s.avgGapDays !== null ? tr('every ~{n} days', { n: num(s.avgGapDays, 1) }) : ''
      ].filter(Boolean).join(' · ') + '</div></div>' +
      '<div class="kpi-box"><div class="kpi-label">' + tr('Last time') + '</div><div class="kpi-val">' + esc(formatDaysAgo(s.daysSince)) + '</div>' +
      (s.lastDate && s.daysSince >= 2 ? '<div class="kpi-sub">' + esc(formatShortDate(s.lastDate)) + '</div>' : '') + '</div>' +
      '</div>';

    var childrenHtml = '';
    if (rep.children.length > 0) {
      var sorted = rep.children.slice().sort(function (a, b) {
        if (state.detailsSort === 'frequency') {
          if (b.periodCount !== a.periodCount) return b.periodCount - a.periodCount;
          if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
          return (Number(a.item.order) || 0) - (Number(b.item.order) || 0);
        }
        // Recency: longest since last time first; never logged at the end.
        if ((a.daysSince === null) !== (b.daysSince === null)) return a.daysSince === null ? 1 : -1;
        if (a.daysSince !== null && b.daysSince !== a.daysSince) return b.daysSince - a.daysSince;
        return (Number(a.item.order) || 0) - (Number(b.item.order) || 0);
      });

      var childRows = sorted.map(function (c) {
        var overdue = c.daysSince !== null && c.totalCount >= 3 && c.avgGapDays !== null && c.daysSince > c.avgGapDays * 1.5;
        var meta = [
          tr('{n}× this week', { n: c.weekCount }),
          tr('{n} total', { n: c.totalCount })
        ];
        if (c.totalCount > 0) {
          meta.push(trn(c.shareTotalDays, '{pct}% of the only day with one of these', '{pct}% of the {n} days with one of these', { pct: c.shareOfParentTotalPct }));
        }
        if (c.totalCount >= 3 && c.avgGapDays !== null) {
          meta.push(tr('every ~{n} days', { n: num(c.avgGapDays, 1) }));
        }
        var mood = optionMoodText(c.mood);
        return (
          '<div class="detail-stat-row">' +
          '<div class="detail-stat-main"><strong>' + esc(c.name) + (c.active ? '' : ' (' + tr('hidden') + ')') + '</strong>' +
          '<small>' + esc(meta.join(' · ')) + '</small>' + (mood ? '<small>' + mood + '</small>' : '') + '</div>' +
          '<div class="detail-stat-right">' +
          '<span class="pill-badge' + (overdue ? ' warn' : c.daysSince === 0 ? ' positive' : '') + '">' + esc(formatDaysAgo(c.daysSince)) +
          (c.lastDate && c.daysSince >= 2 ? ' · ' + esc(formatShortDate(c.lastDate)) : '') + '</span>' +
          (state.statsPeriod !== 'all' ? '<small>' + tr('{n}× in period', { n: c.periodCount }) + (c.periodCount > 0 ? ' (' + tr('{pct}% of {n}', { pct: c.shareOfParentPct, n: c.shareDays }) + ')' : '') + '</small>' : '') +
          '</div>' +
          '</div>'
        );
      });

      childrenHtml =
        '<div class="details-subhead">' +
        '<h4 class="sub-heading">' + esc(chosen.detail_prompt || tr('Details')) + '</h4>' +
        '<div class="toolbar-group">' +
        '<button type="button" class="btn btn-sm' + (state.detailsSort === 'recency' ? ' btn-primary' : '') + '" data-action="details-sort" data-sort="recency" aria-pressed="' + (state.detailsSort === 'recency') + '">' + tr('Longest since last time') + '</button>' +
        '<button type="button" class="btn btn-sm' + (state.detailsSort === 'frequency' ? ' btn-primary' : '') + '" data-action="details-sort" data-sort="frequency" aria-pressed="' + (state.detailsSort === 'frequency') + '">' + tr('Most frequent') + '</button>' +
        '</div></div>' +
        limitRows('detailKids', childRows, 8) +
        (rep.children.some(function (c) { return !c.mood.lowSample && !c.mood.isClear; })
          ? '<div class="card-subtitle details-note">' + tr('“No clear difference” means there is not enough to tell, not that it has no effect.') + '</div>' : '');
    }

    var entriesHtml = '';
    if (rep.allEntries.length > 0) {
      var showScope = state.statsPeriod !== 'all' && rep.allEntries.length !== rep.entries.length;
      var activeList = state.detailsScope === 'period' && state.statsPeriod !== 'all' ? rep.entries : rep.allEntries;
      entriesHtml =
        '<div class="details-subhead">' +
        '<h4 class="sub-heading">' + tr('Logged details') + '</h4>' +
        (showScope
          ? '<div class="toolbar-group">' +
            '<button type="button" class="btn btn-sm' + (state.detailsScope === 'all' ? ' btn-primary' : '') + '" data-action="details-scope" data-scope="all" aria-pressed="' + (state.detailsScope === 'all') + '">' + tr('All ({n})', { n: rep.allEntries.length }) + '</button>' +
            '<button type="button" class="btn btn-sm' + (state.detailsScope === 'period' ? ' btn-primary' : '') + '" data-action="details-scope" data-scope="period" aria-pressed="' + (state.detailsScope === 'period') + '">' + tr('Period ({n})', { n: rep.entries.length }) + '</button>' +
            '</div>'
          : '') +
        '</div>' +
        ((rep.children.length === 0 || state.expanded.detailEntries) && activeList.length > 5 || state.detailsQuery
          ? '<input type="search" class="text-input" id="details-search" value="' + esc(state.detailsQuery) + '" placeholder="' + tr('Search details') + '" aria-label="' + tr('Search details') + '" style="margin-bottom:8px;" />'
          : '') +
        '<div id="details-entries-list">' + renderDetailsEntriesList(rep) + '</div>';
    } else if (rep.children.length === 0) {
      entriesHtml = '<div class="card-subtitle">' + tr('No details logged yet.') + '</div>';
    }

    return (
      '<section class="card" id="item-details-card">' +
      '<div class="card-header"><div><h3 class="card-title">' + tr('Details: {name}', { name: esc(chosen.name) }) + '</h3>' +
      '<div class="card-subtitle">' + esc(range.label) + (chosen.detail_prompt ? ' · ' + esc(chosen.detail_prompt) : '') + '</div></div>' + picker + '</div>' +
      kpis +
      childrenHtml +
      entriesHtml +
      '</section>'
    );
  }

  function renderSymptomReport(range) {
    var symRep = Analytics.computeSymptomsReport(range.dates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden, state.today);
    var shownRows = symRep.breakdown.filter(function (row) { return row.daysCount > 0 || row.totalCount > 0; });
    var symBody = !symRep.hasEnoughData
      ? renderEmptyBanner(symRep.missingDays)
      : '<div class="kpi-row">' +
        '<div class="kpi-box"><div class="kpi-label">' + tr('Symptom-free days') + '</div><div class="kpi-val" style="color:var(--positive);">' + symRep.symptomFreeDays + ' (' + symRep.symptomFreePct + '%)</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">' + tr('Days logged in the period') + '</div><div class="kpi-val">' + symRep.compiledCount + '</div></div>' +
        '</div>' +
        (shownRows.length === 0 ? '' :
        '<div style="overflow-x:auto;"><table class="data-table sym-table"><thead><tr><th>' + tr('Symptom') + '</th><th>' + tr('Trend') + '</th><th>' + tr('Days') + '</th><th>%</th><th>' + tr('Average intensity') + '</th></tr></thead><tbody>' +
        shownRows.map(function (row) {
          var prefix = row.parent_id ? '↳ ' : '';
          var wkTot = tr('{n}× this week', { n: row.weekCount }) +
            (state.statsPeriod !== 'all' ? ' · ' + tr('{n} total', { n: row.totalCount }) : '');
          return (
            '<tr><td>' + esc(prefix + row.name) +
            '<small class="sym-meta-sub">' + esc(wkTot) + '</small>' +
            (isScale(row.item) ? '<small class="phone-only">' + tr('intensity') + ' ' + formatIntensity(row) + '</small>' : '') + '</td><td>' + Charts.renderSymptomTrendSvg(row.series, row.name, Analytics.scaleMax(row.item)) + '</td><td>' + row.daysCount + '</td><td>' + row.pct + '%</td><td>' +
            formatIntensity(row) +
            '</td></tr>'
          );
        }).join('') +
        '</tbody></table></div>' +
        '<h4 class="sub-heading">' + tr('Linked to more or fewer symptoms') + '</h4>' +
        (symRep.topFactors.length === 0
          ? '<div class="card-subtitle">' + tr('Nothing clear yet in this period.') + '</div>'
          : symRep.topFactors.map(function (f) {
              return '<div class="factor-line"><span>' + esc(f.label) + '</span><span class="impact-delta ' +
                (f.isImprovement ? 'good">' + tr('fewer symptoms') : 'bad">' + tr('more symptoms')) + '</span><span class="card-subtitle">' +
                tr('symptom total {a} with, {b} without ({x}/{y} days)', { a: num(f.meanWith, 1), b: num(f.meanWithout, 1), x: f.nWith, y: f.nWithout }) + '</span></div>';
            }).join('')));

    return '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('Symptom report') + '</h3><div class="card-subtitle">' + esc(range.label) + '</div></div></div>' + symBody + '</section>';
  }

  /** What changes with more or less sleep. */
  function renderSleepTable(range) {
    var sleepRep = Analytics.computeSleepReport(range.dates, state.configItems, state.coreMap, state.logMap, state.statsIncludeHidden);
    if (!sleepRep.hasEnoughData) return '';
    return (
      '<h4 class="sub-heading">' + tr('With more or less sleep') + '</h4>' +
      '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>' + tr('Hours') + '</th><th>' + tr('Nights') + '</th><th>' + tr('Mood') + '</th><th>' + tr('Mood the day after') + '</th><th>' + tr('Symptoms') + '</th></tr></thead><tbody>' +
      sleepRep.buckets.filter(function (b) { return b.nights > 0; }).map(function (b) {
        return (
          '<tr><th scope="row">' + esc(b.label) + '</th><td>' + b.nights + '</td>' +
          '<td>' + (b.avgMoodSameDay !== null ? num(b.avgMoodSameDay, 1) : '—') + '</td>' +
          '<td>' + (b.avgMoodNextDay !== null ? num(b.avgMoodNextDay, 1) : '—') + '</td>' +
          '<td>' + (b.symptomPct !== null ? b.symptomPct + '%' : '—') + '</td></tr>'
        );
      }).join('') +
      '</tbody></table></div>'
    );
  }

  /** The notes and item text details of every day, newest first. */
  function renderNotesList() {
    var notes = Analytics.findNotes(state.dailyCore, state.noteQuery).map(function (n) {
      return { date: n.date, mood: n.mood, text: n.note, label: '' };
    });
    var details = Analytics.findItemDetails(state.dailyLog, state.configItems, state.coreMap, state.noteQuery).map(function (d) {
      return { date: d.date, mood: d.mood, text: d.detail, label: d.name };
    });
    var found = notes.concat(details).sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (Boolean(a.label) !== Boolean(b.label)) return a.label ? 1 : -1;
      return a.label.localeCompare(b.label);
    });
    if (found.length === 0) return '<div class="card-subtitle">' + tr('No note with these words.') + '</div>';
    return limitRows('notes', found.map(function (n) {
      var mood = Seed.MOOD_BY_VALUE[n.mood];
      return (
        '<button type="button" class="note-line" data-action="open-day" data-date="' + esc(n.date) + '">' +
        '<small><i' + (mood ? ' style="background:' + mood.color + '"' : '') + '></i>' + esc(formatDisplayDate(n.date)) +
        (n.label ? ' <span class="pill-badge accent">' + esc(n.label) + '</span>' : '') + '</small>' +
        '<span>' + esc(n.text) + '</span></button>'
      );
    }), 8);
  }

  function renderNotesCard() {
    var total = Analytics.findNotes(state.dailyCore, '').length +
      Analytics.findItemDetails(state.dailyLog, state.configItems, state.coreMap, '').length;
    if (total === 0) return '';
    return (
      '<section class="card"><div class="card-header"><div><h3 class="card-title">' + tr('Notes') + '</h3>' +
      '<div class="card-subtitle">' + tr('All {n}, newest first. Tap one to open its day', { n: total }) + '</div></div></div>' +
      '<input type="search" class="text-input" id="note-search" value="' + esc(state.noteQuery) + '" placeholder="' + tr('Search your notes') + '" aria-label="' + tr('Search your notes') + '" />' +
      '<div id="note-list">' + renderNotesList() + '</div></section>'
    );
  }
