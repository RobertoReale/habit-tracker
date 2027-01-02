/**
 * The charts outside the page: as pictures (.png) and as a report to print or save as a PDF.
 *
 * `what` is the one of core/export.js, plus { period, today, compact, mode, highlight, focus, wholeYears }: how the
 * charts are shown in the page. `focus` is the symptom with its own chart, or null.
 */
(function (root) {
  'use strict';

  var Analytics = root.TrackerAnalytics;
  var Charts = root.TrackerCharts;
  var Seed = root.TrackerSeed;
  var I18n = root.TrackerI18n;
  var tr = I18n.tr;
  var trn = I18n.trn;

  function esc(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function num(v, decimals) {
    return I18n.decimal(Number(v).toFixed(decimals));
  }

  function shortNumber(v) {
    return I18n.decimal(Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  }

  function withUnit(v, unit) {
    return unit === 'h' ? I18n.duration(v) : shortNumber(v) + unit;
  }

  function moodLegend() {
    return Seed.MOOD_LEVELS.map(function (l) { return { color: l.color, text: tr(l.label) }; });
  }

  /* ================= THE CHARTS ================= */

  /**
   * Every chart that has something to show in the period.
   * @returns {Array<{id: string, title: string, note: string, svg: string, legend: Array<{color: string, text: string}>, narrow: boolean}>}
   */
  function charts(what) {
    var dates = what.dates;
    var compact = what.compact;
    var out = [];
    function add(id, title, note, svg, legend, narrow) {
      out.push({ id: id, title: title, note: note || '', svg: svg, legend: legend || [], narrow: Boolean(narrow) });
    }

    var timeline = Analytics.computeMoodTimeline(dates, what.coreMap, what.logMap, what.highlight ? what.highlight.item_id : '');
    if (timeline.hasEnoughData) {
      var isMarked = what.highlight && timeline.highlightedCount > 0;
      add('mood', tr('Mood chart'), tr('Average') + ' ' + num(timeline.avgMood, 1) + '/5',
        Charts.renderMoodTimelineSvg(timeline.points, what.mode, isMarked ? what.highlight.name : '', compact),
        moodLegend().concat(isMarked
          ? [{ color: what.mode === 'bar' ? 'var(--text)' : 'var(--accent)', ring: true, text: tr('Days with {name}', { name: what.highlight.name }) }]
          : []));
    }

    var done = habits(what).filter(function (a) { return a.count > 0; });
    if (done.length > 0) {
      add('habits', tr('Habits'), tr('Days each one was done'), Charts.renderBarsSvg(done.map(function (a) {
        return { name: habitName(a), pct: a.pct, text: trn(a.count, '{n} day', '{n} days') + ' · ' + a.pct + '%' };
      }), 'var(--accent)', compact));
    }

    Analytics.computeNumbersReport(dates, [], what.configItems, what.coreMap, what.logMap, what.includeHidden).rows.forEach(function (r) {
      if (r.id === 'mood' || r.count < 2) return;
      add('num:' + r.id, r.name, tr('Average') + ' ' + withUnit(r.avg, r.unit) + ' · ' + tr('From {min} to {max}', { min: withUnit(r.min, r.unit), max: withUnit(r.max, r.unit) }) +
        (r.goal ? ' · ' + tr('Goal reached on {days}', { days: trn(r.goalDays, '{n} day out of {total}', '{n} days out of {total}', { total: r.count }) }) : ''),
        Charts.renderNumberTrendSvg(r.series, r.unit, compact));
    });

    if (what.symptoms) {
      var found = symptoms(what).breakdown.filter(function (b) { return b.daysCount > 0; });
      if (found.length > 0) {
        add('symptoms', tr('Symptoms'), tr('Days each one was there'), Charts.renderBarsSvg(found.map(function (b) {
          return { name: (b.parent_id ? '↳ ' : '') + b.name, pct: b.pct, text: trn(b.daysCount, '{n} day', '{n} days') + ' · ' + b.pct + '%' };
        }), 'var(--mood-2)', compact));
      }
      if (what.focus && found.some(function (b) { return b.item_id === what.focus.item_id; })) {
        add('focus', what.focus.name, '', Charts.renderFocusTimelineSvg(what.focus.item_id, dates, what.coreMap, what.logMap, compact, Analytics.scaleMax(what.focus)), [
          { color: 'var(--accent)', text: tr('Hours of sleep') },
          { color: 'var(--mood-2)', text: Charts.groupSize(dates.length) > 1 ? tr('How often there was {name}', { name: what.focus.name }) : tr('Days with {name}', { name: what.focus.name }) }
        ]);
      }
    }
    var counts = Analytics.computeMoodCounts(dates, what.coreMap);
    if (counts.hasEnoughData) {
      add('count', tr('Mood count'), '', Charts.renderMoodArcSvg(counts.levels, counts.total), counts.levels.map(function (l) {
        var mood = Seed.MOOD_BY_VALUE[l.value];
        return { color: mood.color, text: tr(mood.label) + ': ' + l.count + ' (' + l.pct + '%)' };
      }), true);
    }

    var weekday = Analytics.computeWeekdayMoods(dates, what.coreMap);
    if (weekday.hasEnoughData) add('weekday', tr('Average mood by weekday'), '', Charts.renderWeekdayBarsSvg(weekday.weekdays, weekday.bestDow), [], true);

    // Alone, a year is shown whole. Among the others it keeps to the period, which must be long enough to make sense.
    var rated = {};
    (what.wholeYears ? Object.keys(what.coreMap) : dates.length > 60 ? dates : []).forEach(function (d) {
      var core = what.coreMap[d];
      if (!core || !Seed.MOOD_BY_VALUE[core.mood]) return;
      var year = d.slice(0, 4);
      if (!rated[year]) rated[year] = {};
      rated[year][d] = core;
    });
    var years = Object.keys(rated).sort().reverse();
    years.forEach(function (year) {
      if (!what.wholeYears && years.length > 1 && Object.keys(rated[year]).length < 15) return; // almost all gray
      add('year:' + year, tr('Year in color: {year}', { year: year }), trn(Object.keys(rated[year]).length, '{n} day', '{n} days'), Charts.renderYearSvg(Number(year), rated[year], compact), moodLegend());
    });

    return out;
  }

  /** The days of a habit to avoid are those without it. */
  function habitName(activity) {
    return activity.isAvoid ? tr('{name} (avoided)', { name: activity.name }) : activity.name;
  }

  function longestRowText(activity) {
    return activity.streakUnit === 'weeks' ? trn(activity.maxStreak, '{n} week', '{n} weeks') : trn(activity.maxStreak, '{n} day', '{n} days');
  }

  function habits(what) {
    return Analytics.computeActivitiesGoalsAndStreaks(what.dates, what.today, what.configItems, what.coreMap, what.logMap, what.includeHidden).activities
      .slice().sort(function (a, b) { return b.pct - a.pct || b.count - a.count; });
  }

  function symptoms(what) {
    return Analytics.computeSymptomsReport(what.dates, what.configItems, what.coreMap, what.logMap, what.includeHidden, what.today);
  }

  /* ================= PICTURES ================= */

  var FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  var pen = null;

  function textWidth(text, size, weight) {
    if (!pen) pen = document.createElement('canvas').getContext('2d');
    pen.font = weight + ' ' + size + 'px ' + FONT;
    return pen.measureText(text).width;
  }

  function wrap(text, size, weight, width) {
    var lines = [''];
    text.split(' ').forEach(function (word) {
      var longer = (lines[lines.length - 1] + ' ' + word).trim();
      if (lines[lines.length - 1] === '' || textWidth(longer, size, weight) <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
    });
    return lines;
  }

  /** The colors of the light theme, whatever the page shows: a picture goes on white pages and in chats. */
  function withLightColors(svg) {
    var probe = document.createElement('div');
    probe.setAttribute('data-theme', 'light');
    document.body.appendChild(probe);
    var style = getComputedStyle(probe);
    var out = svg.replace(/var\((--[\w-]+)\)/g, function (whole, name) { return style.getPropertyValue(name).trim() || '#000000'; });
    document.body.removeChild(probe);
    return out;
  }

  /**
   * One or more charts under each other, with title, period and legend: it must make sense away from the page.
   * @returns {{svg: string, width: number, height: number}}
   */
  function poster(list, period, compact) {
    var width = compact ? 390 : 760;
    var pad = compact ? 22 : 36;
    var inner = width - 2 * pad;
    var y = pad;
    var out = [];

    function write(text, size, weight, color) {
      wrap(text, size, weight, inner).forEach(function (line) {
        y += size;
        out.push('<text x="' + pad + '" y="' + y.toFixed(1) + '" font-size="' + size + '" font-weight="' + weight + '" fill="' + color + '">' + esc(line) + '</text>');
        y += Math.round(size * 0.35);
      });
    }

    function legend(items) {
      var x = pad;
      var size = compact ? 12 : 13;
      y += 12;
      items.forEach(function (l) {
        var long = 16 + textWidth(l.text, size, 400);
        if (x > pad && x + long > width - pad) {
          x = pad;
          y += size + 9;
        }
        out.push(l.ring
          ? '<circle cx="' + (x + 5) + '" cy="' + (y + size / 2) + '" r="4.5" fill="none" stroke="' + l.color + '" stroke-width="2"/>'
          : '<circle cx="' + (x + 5) + '" cy="' + (y + size / 2) + '" r="5" fill="' + l.color + '"/>');
        out.push('<text x="' + (x + 15) + '" y="' + (y + size - 1.5).toFixed(1) + '" font-size="' + size + '" fill="var(--text-muted)">' + esc(l.text) + '</text>');
        x += long + 16;
      });
      y += size;
    }

    function draw(chart) {
      var box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(chart.svg);
      var w = chart.narrow ? Math.min(inner, Number(box[1]) * (compact ? 1 : 1.35)) : inner;
      var h = w * Number(box[2]) / Number(box[1]);
      y += 14;
      out.push(chart.svg.replace('<svg ', '<svg x="' + ((width - w) / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" '));
      y += h;
      if (chart.legend.length > 0) legend(chart.legend);
    }

    var isOne = list.length === 1;
    write(isOne ? list[0].title : tr('Habits and mood'), compact ? 20 : 25, 700, 'var(--text)');
    if (isOne) {
      write([/^year:/.test(list[0].id) ? '' : period, list[0].note].filter(Boolean).join(' · '), compact ? 13 : 14.5, 400, 'var(--text-muted)');
      draw(list[0]);
    } else {
      write(period, compact ? 13 : 14.5, 400, 'var(--text-muted)');
      list.forEach(function (chart) {
        y += compact ? 20 : 26;
        out.push('<line x1="' + pad + '" y1="' + y + '" x2="' + (width - pad) + '" y2="' + y + '" stroke="var(--border)"/>');
        y += compact ? 16 : 20;
        write(chart.title, compact ? 16 : 18, 700, 'var(--text)');
        if (chart.note) write(chart.note, compact ? 12.5 : 13.5, 400, 'var(--text-muted)');
        draw(chart);
      });
    }
    var height = Math.ceil(y + pad);
    return {
      width: width,
      height: height,
      svg: withLightColors('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" font-family="' + FONT + '">' +
        '<rect width="' + width + '" height="' + height + '" fill="#ffffff"/>' + out.join('') + '</svg>')
    };
  }

  var MOST_PIXELS = 16000000; // a phone draws nothing at all beyond this

  /** @returns {Promise<Blob>} */
  function toPng(picture) {
    return new Promise(function (resolve, reject) {
      var scale = Math.min(picture.width < 500 ? 3 : 2, Math.sqrt(MOST_PIXELS / (picture.width * picture.height)));
      var image = new Image();
      image.onload = function () {
        var canvas = document.createElement('canvas');
        canvas.width = Math.floor(picture.width * scale);
        canvas.height = Math.floor(picture.height * scale);
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('No picture'));
        }, 'image/png');
      };
      image.onerror = function () { reject(new Error('No picture')); };
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(picture.svg);
    });
  }

  /* ================= REPORT ================= */

  function table(heads, rows, className) {
    return '<table class="print-table' + (className ? ' ' + className : '') + '"><thead><tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (row) { return '<tr>' + row.map(function (cell) { return '<td>' + cell + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  }

  function figure(chart) {
    return '<figure class="print-chart' + (chart.narrow ? ' narrow' : '') + '"><figcaption><strong>' + esc(chart.title) + '</strong>' + (chart.note ? '<span>' + esc(chart.note) + '</span>' : '') + '</figcaption>' +
      chart.svg +
      (chart.legend.length > 0
        ? '<div class="print-legend">' + chart.legend.map(function (l) {
            return '<span><i class="' + (l.ring ? 'ring' : '') + '" style="' + (l.ring ? 'border-color:' : 'background:') + l.color + '"></i>' + esc(l.text) + '</span>';
          }).join('') + '</div>'
        : '') + '</figure>';
  }

  function section(title, note, body) {
    return body ? '<section class="print-section"><h2>' + title + '</h2>' + (note ? '<p class="print-note">' + note + '</p>' : '') + body + '</section>' : '';
  }

  function levelText(item, level) {
    return item.input_type === 'boolean' ? '✓' : I18n.decimal(level) + '/' + Analytics.scaleMax(item);
  }

  /** What goes with better and worse days: only what is unlikely to be chance. */
  function linksTable(what) {
    var factors = Analytics.computeImpacts({
      dates: what.dates, factorCategory: 'all', outcomeTarget: 'mood', lagDays: 0,
      configItems: what.configItems, coreMap: what.coreMap, logMap: what.logMap, includeHidden: what.includeHidden, today: what.today
    }).factors.filter(function (f) {
      return f.isClear && !f.lowSample && f.isImprovement !== null && (what.symptoms || f.category !== 'symptoms');
    });
    if (factors.length === 0) return '';
    return table([tr('Factor'), tr('Mood with it'), tr('Mood without it'), tr('Difference')], factors.slice(0, 12).map(function (f) {
      return [
        esc(f.label), num(f.meanWith, 1) + ' <small>(' + trn(f.nWith, '{n} day', '{n} days') + ')</small>',
        num(f.meanWithout, 1) + ' <small>(' + trn(f.nWithout, '{n} day', '{n} days') + ')</small>',
        '<strong class="' + (f.isImprovement ? 'good' : 'bad') + '">' + (f.deltaAbs > 0 ? '+' : '−') + num(Math.abs(f.deltaAbs), 1) + '</strong>'
      ];
    }));
  }

  function monthsTable(what) {
    var report = Analytics.computeNumbersReport(what.dates, [], what.configItems, what.coreMap, what.logMap, what.includeHidden);
    if (what.dates.length <= 62) return ''; // pieces of two months say nothing
    var shown = report.rows.slice(0, 7); // more do not fit on a sheet
    return table([tr('Month')].concat(shown.map(function (r) { return esc(r.name); })), report.months.map(function (ym) {
      return [esc(Analytics.monthName(Number(ym.slice(5, 7))) + ' ' + ym.slice(0, 4))].concat(shown.map(function (r) {
        return r.byMonth[ym] ? withUnit(r.byMonth[ym].avg, r.unit) : '—';
      }));
    }));
  }

  var MOST_EPISODES = 40; // about a page: a report is for reading, all of them are in the spreadsheet

  function episodesTable(what) {
    if (!what.focus) return '';
    var found = Analytics.computeFocusReport(what.focus.item_id, what.dates, what.configItems, what.coreMap, what.logMap, what.includeHidden, what.today).episodesLog || [];
    if (found.length === 0) return '';
    return table([tr('Date'), tr('Intensity'), tr('When'), tr('Sleep'), what.notes ? tr('Notes and details') : tr('Details')], found.slice(0, MOST_EPISODES).map(function (ep) {
      var when = Seed.TIMES_OF_DAY.filter(function (t) { return t.key === ep.time; })[0];
      var det = what.notes && what.detailMap && what.detailMap[ep.date] && what.detailMap[ep.date][what.focus.item_id]
        ? String(what.detailMap[ep.date][what.focus.item_id]).trim() : '';
      return [
        '<span class="print-date">' + esc(Analytics.dayText(ep.date)) + '</span>', levelText(what.focus, ep.level), when ? esc(tr(when.label)) : '—',
        ep.sleepHours !== null ? I18n.duration(ep.sleepHours) : '—',
        esc((what.notes ? [ep.context, det] : []).concat(ep.themes, what.notes ? [ep.note] : []).filter(Boolean).join(' · '))
      ];
    })) + (found.length > MOST_EPISODES
      ? '<p class="print-note">' + tr('The latest {n} of {total}. All of them are in the spreadsheet.', { n: MOST_EPISODES, total: found.length }) + '</p>'
      : '');
  }

  /** Named details summary per item (counts, share of the days with one of them, last time). */
  function detailsTables(what) {
    var dates = what.dates;
    var ref = dates.length > 0 && dates[dates.length - 1] < what.today ? dates[dates.length - 1] : what.today;
    var isCurrent = ref === what.today;
    var parents = Analytics.getFilteredItems(what.configItems, { includeHidden: what.includeHidden, includeChildren: false })
      .filter(function (v) { return what.symptoms || v.block !== 'symptoms'; });
    var allKids = Analytics.getFilteredItems(what.configItems, { includeHidden: what.includeHidden, includeChildren: true });
    var html = [];
    parents.forEach(function (parent) {
      if (!allKids.some(function (k) { return k.parent_id === parent.item_id; })) return;
      var rep = Analytics.computeItemDetailsReport(
        parent.item_id, dates, ref, what.configItems, what.coreMap, what.logMap, what.detailMap, what.includeHidden
      );
      if (!rep || !rep.children.length) return;
      var rows = rep.children.filter(function (c) { return c.periodCount > 0; }).sort(function (a, b) {
        return b.periodCount - a.periodCount || (b.lastDate || '').localeCompare(a.lastDate || '') || a.name.localeCompare(b.name);
      });
      if (rows.length === 0) return;
      html.push(
        '<h3 class="print-subhead">' + esc(parent.name) + '</h3>' +
        table([tr('Detail'), tr('Times'), '%', tr('Last time')], rows.map(function (c) {
          var lastText = !c.lastDate ? '—'
            : !isCurrent ? Analytics.dayText(c.lastDate)
            : c.daysSince === 0 ? tr('Today')
            : c.daysSince === 1 ? tr('Yesterday')
            : trn(c.daysSince, '{n} day ago', '{n} days ago') + ' (' + Analytics.dayText(c.lastDate) + ')';
          return [
            esc(c.name),
            c.periodCount,
            c.shareOfParentPct !== null ? c.shareOfParentPct + '%' : '—',
            '<span class="print-date">' + esc(lastText) + '</span>'
          ];
        }))
      );
    });
    return html.join('');
  }

  /** Daily notes and per-item text details for the period, when `what.notes` is enabled. */
  function notesHtml(what) {
    if (!what.notes) return '';
    var visibleItems = Analytics.getFilteredItems(what.configItems, { includeHidden: what.includeHidden, includeChildren: true })
      .filter(function (v) { return what.symptoms || v.block !== 'symptoms'; });
    var entries = [];
    what.dates.forEach(function (d) {
      var parts = [];
      var core = what.coreMap[d];
      if (core && core.note && String(core.note).trim()) parts.push(esc(core.note));
      var dets = what.detailMap && what.detailMap[d];
      if (dets) {
        var dayLog = what.logMap[d] || {};
        visibleItems.forEach(function (v) {
          if (Number(dayLog[v.item_id] || 0) > 0 && dets[v.item_id] && String(dets[v.item_id]).trim()) {
            parts.push('<strong>' + esc(v.name) + ':</strong> ' + esc(String(dets[v.item_id]).trim()));
          }
        });
      }
      if (parts.length > 0) {
        entries.push('<div><dt>' + esc(Analytics.dayText(d)) + '</dt><dd>' + parts.join('\n') + '</dd></div>');
      }
    });
    return entries.length === 0 ? '' : '<dl class="print-notes">' + entries.join('') + '</dl>';
  }

  /** The page to print. It reads without colors too, and on paper of any size. */
  function reportHtml(what) {
    var dates = what.dates;
    var list = charts(Object.assign({}, what, { compact: false, wholeYears: false }));
    var byId = {};
    list.forEach(function (c) { byId[c.id] = c; });
    var pick = function (ids) { return ids.map(function (id) { return byId[id] ? figure(byId[id]) : ''; }).join(''); };
    var logged = dates.filter(function (d) { return Analytics.isCheckinDay(d, what.coreMap, what.logMap); }).length;
    var mood = Analytics.computeMoodCounts(dates, what.coreMap);
    var sleep = Analytics.computeSleepReport(dates, what.configItems, what.coreMap, what.logMap, what.includeHidden);
    var done = habits(what);
    var hasWeeks = done.some(function (a) { return a.streakUnit === 'weeks'; });
    var sym = what.symptoms ? symptoms(what) : null;
    var found = sym ? sym.breakdown.filter(function (b) { return b.daysCount > 0; }) : [];
    function box(label, value) {
      return '<div><span>' + label + '</span><strong>' + value + '</strong></div>';
    }

    var numbers = list.filter(function (c) { return c.id.indexOf('num:') === 0; }).map(figure).join('');
    return (
      '<header class="print-head"><h1>' + tr('Habits and mood') + '</h1>' +
      '<p>' + esc(what.period) + '</p></header>' +
      '<div class="print-boxes">' +
      box(tr('Days logged'), logged + ' <small>' + tr('of {total}', { total: dates.length }) + '</small>') +
      box(tr('Average mood'), mood.avgMood ? num(mood.avgMood, 1) + ' <small>/ 5</small>' : '—') +
      box(tr('Average sleep'), sleep.avgSleep ? I18n.duration(sleep.avgSleep) : '—') +
      (found.length > 0 ? box(tr('Symptom-free days'), sym.symptomFreeDays + ' <small>(' + sym.symptomFreePct + '%)</small>') : '') +
      '</div>' +
      section(tr('Mood'), '', pick(['mood']) + '<div class="print-pair">' + pick(['count', 'weekday']) + '</div>' + list.filter(function (c) { return c.id.indexOf('year:') === 0; }).map(figure).join('')) +
      section(tr('Habits'), hasWeeks ? tr('With a goal for the week, the longest row is in weeks, all counted with the goal it has now.') : '', done.length === 0 ? '' : table([tr('Item'), tr('Days'), '%', '', tr('Longest row')], done.map(function (a) {
        return [esc(habitName(a)), a.count, a.pct + '%', '<i class="print-bar"><i style="width:' + a.pct + '%"></i></i>', longestRowText(a)];
      }), 'with-bars')) +
      section(tr('Sleep and other numbers'), '', numbers) +
      section(tr('What goes with better or worse days'), tr('Average mood on days with and without each one. It shows what goes together, not what causes what.'), linksTable(what)) +
      (found.length > 0
        ? section(tr('Symptoms'), '', table([tr('Symptom'), tr('Days'), '%', '', tr('Average intensity')], found.map(function (b) {
            return [esc((b.parent_id ? '↳ ' : '') + b.name), b.daysCount, b.pct + '%', '<i class="print-bar warm"><i style="width:' + b.pct + '%"></i></i>',
              b.item.input_type === 'boolean' ? '—' : num(b.avgIntensity, 1) + ' / ' + Analytics.scaleMax(b.item)];
          }), 'with-bars') + pick(['focus']) + episodesTable(what))
        : '') +
      section(tr('Details'), tr('The percentage is of the days with at least one detail marked, from when that one was added'), detailsTables(what)) +
      section(tr('Month by month'), tr('Average of the days that have a value'), monthsTable(what)) +
      section(tr('Notes'), '', notesHtml(what)) +
      '<p class="print-foot">Habit Tracker · ' + tr('Generated on {date}', { date: esc(Analytics.dayText(what.today)) }) + '</p>'
    );
  }

  root.TrackerExporter = { charts: charts, poster: poster, toPng: toPng, reportHtml: reportHtml };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.TrackerExporter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
