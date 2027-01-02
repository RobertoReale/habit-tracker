(function (root) {
  'use strict';

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** 2026-12-23 → "23 Dec" */
  function shortDate(ymd) {
    return Number(ymd.slice(8, 10)) + ' ' + root.TrackerAnalytics.monthShort(Number(ymd.slice(5, 7)));
  }

  function tr(text, params) {
    return root.TrackerI18n.tr(text, params);
  }

  function trn(n, one, many, params) {
    return root.TrackerI18n.trn(n, one, many, params);
  }

  function decimal(value) {
    return root.TrackerI18n.decimal(value);
  }

  /** How many days each point of a chart covers: in a long period one for each day would be an unreadable block. */
  function groupSize(days) {
    return days <= 92 ? 1 : days <= 400 ? 7 : 30;
  }

  /** The days in groups of groupSize(), each with its place on the axis. */
  function inGroups(days) {
    var size = groupSize(days.length);
    var out = [];
    for (var i = 0; i < days.length; i += size) {
      out.push({ at: Math.min(days.length - 1, i + (size - 1) / 2), days: days.slice(i, i + size) });
    }
    return out;
  }

  function average(values) {
    return values.length > 0 ? values.reduce(function (sum, v) { return sum + v; }, 0) / values.length : null;
  }

  /** "2026-12-23", or "from 2026-12-23" for a group. */
  function whenText(ymd, size) {
    return size > 1 ? tr('from {date}', { date: ymd }) : ymd;
  }

  function averageText(size) {
    return size > 1 ? ' (' + tr('average of {n} days', { n: size }) + ')' : '';
  }

  /** The dates under a chart, with the year when there is more than one. */
  function dateLabels(dates, xFor, y, compact) {
    var step = Math.max(1, Math.ceil(dates.length / (compact ? 5 : 6)));
    var out = '';
    for (var i = 0; i < dates.length; i += step) {
      var text = dates.length > 400
        ? root.TrackerAnalytics.monthShort(Number(dates[i].slice(5, 7))) + ' ' + dates[i].slice(0, 4)
        : shortDate(dates[i]);
      out += '<text x="' + xFor(i).toFixed(1) + '" y="' + y + '" text-anchor="middle" fill="var(--text-muted)" font-size="11">' + esc(text) + '</text>';
    }
    return out;
  }

  function renderMoodFaceSvg(level, size) {
    var sz = size || 28;
    var Seed = root.TrackerSeed;
    var m = Seed && Seed.MOOD_BY_VALUE ? Seed.MOOD_BY_VALUE[level] : null;
    var color = m ? m.color : 'var(--text-muted)';
    var face = '';

    if (level === 5) {
      face =
        '<path d="M9 10.5c.8-1 2.2-1 3 0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/>' +
        '<path d="M14 10.5c.8-1 2.2-1 3 0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/>' +
        '<path d="M8.5 14.5c1.1 2.6 5.9 2.6 7 0Z" fill="currentColor"/>';
    } else if (level === 4) {
      face =
        '<circle cx="9.8" cy="10.2" r="1.2" fill="currentColor"/>' +
        '<circle cx="14.2" cy="10.2" r="1.2" fill="currentColor"/>' +
        '<path d="M8.8 14.3c1.1 2.1 5.3 2.1 6.4 0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/>';
    } else if (level === 3) {
      face =
        '<circle cx="9.8" cy="10.5" r="1.2" fill="currentColor"/>' +
        '<circle cx="14.2" cy="10.5" r="1.2" fill="currentColor"/>' +
        '<line x1="9" y1="15" x2="15" y2="15" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>';
    } else if (level === 2) {
      face =
        '<circle cx="9.8" cy="10.4" r="1.2" fill="currentColor"/>' +
        '<circle cx="14.2" cy="10.4" r="1.2" fill="currentColor"/>' +
        '<path d="M9 16c1.2-1.8 4.8-1.8 6 0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/>';
    } else {
      face =
        '<path d="M8.5 9.2l2.6 2.2M11.1 9.2l-2.6 2.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
        '<path d="M12.9 9.2l2.6 2.2M15.5 9.2l-2.6 2.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
        '<path d="M8.8 16.5c1.3-2.1 5.1-2.1 6.4 0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/>';
    }

    return (
      '<svg width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" style="color:' + color + ';display:block">' +
      '<circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
      face +
      '</svg>'
    );
  }

  /**
   * Sleep chart (hours), aligned exactly with the N columns of the month grid.
   */
  function renderGridSleepChartSvg(dates, dayWidth, coreMap) {
    var width = dates.length * dayWidth;
    var height = 132;
    var padTop = 12;
    var padBot = 14;
    var plotH = height - padTop - padBot;
    var maxH = 10;

    function yFor(hrs) {
      var clamped = Math.max(0, Math.min(maxH, hrs));
      return padTop + plotH - (clamped / maxH) * plotH;
    }

    var lines = [];
    // Squared notebook-style grid
    for (var h = 0; h <= maxH; h += 2) {
      var y = yFor(h);
      lines.push(
        '<line x1="0" y1="' + y.toFixed(1) + '" x2="' + width + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1" opacity="0.65"/>'
      );
    }
    for (var c = 1; c <= dates.length; c++) {
      var vx = c * dayWidth;
      lines.push(
        '<line x1="' + vx + '" y1="' + padTop + '" x2="' + vx + '" y2="' + (height - padBot) + '" stroke="var(--border)" stroke-width="1" opacity="0.4"/>'
      );
    }

    // 7.5h target line
    var yTarget = yFor(7.5);
    lines.push(
      '<line x1="0" y1="' + yTarget.toFixed(1) + '" x2="' + width + '" y2="' + yTarget.toFixed(1) + '" stroke="var(--accent)" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.85"/>'
    );

    var segments = [];
    var curSeg = [];
    var dots = [];

    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      var core = coreMap[d];
      var hrs = core && core.sleep_hours !== '' && core.sleep_hours !== null && core.sleep_hours !== undefined
        ? Number(core.sleep_hours)
        : null;
      if (hrs !== null && !Number.isNaN(hrs)) {
        var cx = (i + 0.5) * dayWidth;
        var cy = yFor(hrs);
        curSeg.push(cx.toFixed(1) + ',' + cy.toFixed(1));
        var dotColor = hrs < 6 ? 'var(--mood-1)' : hrs < 7 ? 'var(--warn)' : 'var(--mood-5)';
        dots.push(
          '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.6" fill="' + dotColor + '" stroke="var(--surface)" stroke-width="1.3">' +
          '<title>' + esc(d + ': ' + root.TrackerI18n.duration(hrs) + ' ' + tr('sleep')) + '</title></circle>'
        );
      } else if (curSeg.length > 0) {
        segments.push(curSeg);
        curSeg = [];
      }
    }
    if (curSeg.length > 0) segments.push(curSeg);

    var poly = segments.map(function (seg) {
      if (seg.length < 2) return '';
      return '<polyline fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" points="' + seg.join(' ') + '"/>';
    }).join('');

    return (
      '<svg width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" class="grid-chart-canvas">' +
      lines.join('') +
      poly +
      dots.join('') +
      '</svg>'
    );
  }

  /**
   * Mood chart (1-5), aligned exactly with the N columns of the month grid.
   * `isMarked(ymd)`: adds a small dot under that day.
   */
  function renderGridMoodChartSvg(dates, dayWidth, coreMap, isMarked) {
    var width = dates.length * dayWidth;
    var height = 128;
    var padTop = 14;
    var padBot = 14;
    var plotH = height - padTop - padBot;
    var Seed = root.TrackerSeed;

    function yFor(m) {
      return padTop + plotH - ((m - 1) / 4) * plotH;
    }

    var lines = [];
    for (var m = 1; m <= 5; m++) {
      var y = yFor(m);
      lines.push(
        '<line x1="0" y1="' + y.toFixed(1) + '" x2="' + width + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1" opacity="0.65"/>'
      );
    }
    for (var c = 1; c <= dates.length; c++) {
      var vx = c * dayWidth;
      lines.push(
        '<line x1="' + vx + '" y1="' + padTop + '" x2="' + vx + '" y2="' + (height - padBot) + '" stroke="var(--border)" stroke-width="1" opacity="0.4"/>'
      );
    }

    var segments = [];
    var curSeg = [];
    var dots = [];

    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      var core = coreMap[d];
      var mv = core && core.mood !== '' && core.mood !== null && core.mood !== undefined
        ? Number(core.mood)
        : null;
      var marked = Boolean(isMarked(d));
      var cx = (i + 0.5) * dayWidth;

      if (mv !== null && mv >= 1 && mv <= 5) {
        var cy = yFor(mv);
        curSeg.push(cx.toFixed(1) + ',' + cy.toFixed(1));
        var meta = Seed && Seed.MOOD_BY_VALUE ? Seed.MOOD_BY_VALUE[Math.round(mv)] : null;
        var col = meta ? meta.color : 'var(--mood-3)';
        var label = meta ? tr(meta.label) : mv;
        dots.push(
          '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="4.2" fill="' + col + '" stroke="var(--surface)" stroke-width="1.3">' +
          '<title>' + esc(d + ': ' + label + (marked ? ' (' + tr('strong symptoms') + ')' : '')) + '</title></circle>'
        );
      } else if (curSeg.length > 0) {
        segments.push(curSeg);
        curSeg = [];
      }

      if (marked) {
        dots.push(
          // Not a circle: those are the moods.
          '<path d="M' + cx.toFixed(1) + ' ' + (height - 10) + 'l4 7h-8z" fill="var(--danger)"><title>' + esc(d + ': ' + tr('strong symptoms')) + '</title></path>'
        );
      }
    }
    if (curSeg.length > 0) segments.push(curSeg);

    var poly = segments.map(function (seg) {
      if (seg.length < 2) return '';
      return '<polyline fill="none" stroke="var(--text-muted)" stroke-width="1.8" stroke-linejoin="round" points="' + seg.join(' ') + '"/>';
    }).join('');

    return (
      '<svg width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" class="grid-chart-canvas">' +
      lines.join('') +
      poly +
      dots.join('') +
      '</svg>'
    );
  }

  /**
   * Mood over time (line or bars, with an optional highlighted activity/symptom). In a group of days the highlight
   * means at least half of them.
   * `compact`: narrow drawing for phones, so labels stay readable.
   */
  function renderMoodTimelineSvg(points, mode, highlightLabel, compact) {
    var width = compact ? 330 : 680;
    var height = compact ? 190 : 210;
    var padL = compact ? 24 : 34;
    var padR = compact ? 10 : 16;
    var groups = inGroups(points);
    var size = groupSize(points.length);
    var dotR = compact && groups.length > 45 ? 1.8 : compact ? 3.2 : 3.8;
    var padT = 18;
    var padB = 30;
    var plotW = width - padL - padR;
    var plotH = height - padT - padB;
    var Seed = root.TrackerSeed;

    function xFor(idx) {
      if (points.length <= 1) return padL + plotW / 2;
      return padL + (idx / (points.length - 1)) * plotW;
    }

    function yFor(m) {
      return padT + plotH - ((m - 1) / 4) * plotH;
    }

    var bg = [];
    for (var lvl = 1; lvl <= 5; lvl++) {
      var y = yFor(lvl);
      bg.push(
        '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (width - padR) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
        renderMoodFaceSvg(lvl, 16).replace('<svg ', '<svg x="' + (compact ? 0 : 7) + '" y="' + (y - 8).toFixed(1) + '" ')
      );
    }

    var segments = [];
    var curSeg = [];
    var nodes = [];
    var barW = Math.max(compact ? 1 : 4, Math.min(18, (plotW / Math.max(1, groups.length)) * 0.65));

    for (var i = 0; i < groups.length; i++) {
      var rated = groups[i].days.filter(function (p) { return p.mood !== null; });
      var marked = rated.filter(function (p) { return p.highlighted; }).length;
      var pt = {
        date: groups[i].days[0].date,
        mood: average(rated.map(function (p) { return p.mood; })),
        highlighted: marked > 0 && marked * 2 >= rated.length
      };
      var cx = xFor(groups[i].at);
      if (pt.mood !== null) {
        var cy = yFor(pt.mood);
        var mMeta = Seed && Seed.MOOD_BY_VALUE ? Seed.MOOD_BY_VALUE[Math.round(pt.mood)] : null;
        var col = mMeta ? mMeta.color : 'var(--mood-3)';
        var tip = whenText(pt.date, size) + ': ' +
          (size > 1 ? decimal(pt.mood.toFixed(1)) + ' / 5' + averageText(size) : mMeta ? tr(mMeta.label) : pt.mood) +
          (size > 1 && highlightLabel ? ' • ' + highlightLabel + ': ' + marked + '/' + rated.length : pt.highlighted ? ' • ' + highlightLabel : '');

        if (mode === 'bar') {
          var base = yFor(1) + 6;
          var barH = Math.max(6, base - cy);
          nodes.push(
            '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + cy.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + barH.toFixed(1) + '" rx="3" fill="' + col + '" opacity="' + (highlightLabel && !pt.highlighted ? '0.35' : '0.9') + '"' +
            (pt.highlighted ? ' stroke="var(--text)" stroke-width="1.6"' : '') + '><title>' + esc(tip) + '</title></rect>'
          );
        } else {
          curSeg.push(cx.toFixed(1) + ',' + cy.toFixed(1));
          if (pt.highlighted) {
            nodes.push(
              '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="7.5" fill="none" stroke="var(--accent)" stroke-width="2"/>'
            );
          }
          nodes.push(
            '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (pt.highlighted ? dotR + 1 : dotR) + '" fill="' + col + '" opacity="' + (highlightLabel && !pt.highlighted ? '0.45' : '1') + '" stroke="var(--surface)" stroke-width="' + (dotR < 2 ? 0 : 1.3) + '"><title>' + esc(tip) + '</title></circle>'
          );
        }
      } else if (curSeg.length > 0) {
        segments.push(curSeg);
        curSeg = [];
      }
    }
    if (curSeg.length > 0) segments.push(curSeg);

    var poly = mode === 'line'
      ? segments.map(function (seg) {
          if (seg.length < 2) return '';
          return '<polyline fill="none" stroke="var(--text-muted)" stroke-width="2.2" stroke-linejoin="round" points="' + seg.join(' ') + '"/>';
        }).join('')
      : '';

    return (
      '<svg viewBox="0 0 ' + width + ' ' + height + '">' +
      bg.join('') +
      poly +
      nodes.join('') +
      dateLabels(points.map(function (p) { return p.date; }), xFor, height - 8, compact) +
      '</svg>'
    );
  }

  /**
   * Half-circle arc for the mood count.
   */
  function renderMoodArcSvg(levels, total) {
    var width = 260;
    var height = 148;
    var cx = 130;
    var cy = 128;
    var r = 92;
    var Seed = root.TrackerSeed;

    function polar(angleDeg) {
      var rad = (angleDeg * Math.PI) / 180;
      return {
        x: cx + r * Math.cos(rad),
        y: cy - r * Math.sin(rad)
      };
    }

    if (!total) {
      return '<svg viewBox="0 0 ' + width + ' ' + height + '"><path d="M 38 128 A 92 92 0 0 1 222 128" fill="none" stroke="var(--border)" stroke-width="20" stroke-linecap="round"/></svg>';
    }

    var arcs = [];
    var currentAngle = 180;
    // From left (5 Great) to right (1 Awful)
    for (var i = 0; i < levels.length; i++) {
      var lvl = levels[i];
      if (!lvl.count) continue;
      var sweep = (lvl.count / total) * 180;
      var nextAngle = currentAngle - sweep;
      var p1 = polar(currentAngle);
      var p2 = polar(nextAngle);
      var meta = Seed && Seed.MOOD_BY_VALUE ? Seed.MOOD_BY_VALUE[lvl.value] : null;
      var col = meta ? meta.color : 'var(--mood-3)';
      // Avoids a degenerate arc when a single mood is 100%
      if (sweep >= 179.9) {
        var mid = polar(90);
        arcs.push(
          '<path d="M ' + p1.x.toFixed(1) + ' ' + p1.y.toFixed(1) + ' A ' + r + ' ' + r + ' 0 0 1 ' + mid.x.toFixed(1) + ' ' + mid.y.toFixed(1) + ' A ' + r + ' ' + r + ' 0 0 1 ' + p2.x.toFixed(1) + ' ' + p2.y.toFixed(1) + '" fill="none" stroke="' + col + '" stroke-width="22"/>'
        );
      } else {
        arcs.push(
          '<path d="M ' + p1.x.toFixed(1) + ' ' + p1.y.toFixed(1) + ' A ' + r + ' ' + r + ' 0 0 1 ' + p2.x.toFixed(1) + ' ' + p2.y.toFixed(1) + '" fill="none" stroke="' + col + '" stroke-width="22"><title>' + esc((meta ? tr(meta.label) : lvl.value) + ': ' + lvl.count + ' (' + lvl.pct + '%)') + '</title></path>'
        );
      }
      currentAngle = nextAngle;
    }

    return (
      '<svg viewBox="0 0 ' + width + ' ' + height + '">' +
      arcs.join('') +
      '<text x="' + cx + '" y="' + (cy - 20) + '" text-anchor="middle" fill="var(--text)" font-size="24" font-weight="800">' + total + '</text>' +
      '<text x="' + cx + '" y="' + (cy - 3) + '" text-anchor="middle" fill="var(--text-muted)" font-size="11.5">' + tr('days logged') + '</text>' +
      '</svg>'
    );
  }

  function renderWeekdayBarsSvg(weekdays, bestDow) {
    var width = 380;
    var height = 165;
    var padL = 26;
    var padR = 12;
    var padT = 22;
    var padB = 28;
    var plotW = width - padL - padR;
    var plotH = height - padT - padB;
    var colW = plotW / 7;
    var barW = 26;
    var Seed = root.TrackerSeed;

    var grid = [];
    for (var m = 1; m <= 5; m++) {
      var gy = padT + plotH - ((m - 1) / 4) * plotH;
      grid.push(
        '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (width - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
        '<text x="10" y="' + (gy + 3.5).toFixed(1) + '" fill="var(--text-dim)" font-size="11">' + m + '</text>'
      );
    }

    var bars = weekdays.map(function (w, idx) {
      var cx = padL + (idx + 0.5) * colW;
      var x = cx - barW / 2;
      var label = '<text x="' + cx.toFixed(1) + '" y="' + (height - 8) + '" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-weight="600">' + esc(tr(w.label)) + '</text>';
      if (w.avg === null) {
        return label + '<rect x="' + x.toFixed(1) + '" y="' + (padT + plotH - 4) + '" width="' + barW + '" height="4" rx="2" fill="var(--border)"/>';
      }
      var y = padT + plotH - ((w.avg - 1) / 4) * plotH;
      var h = Math.max(8, padT + plotH - y);
      var rounded = Math.max(1, Math.min(5, Math.round(w.avg)));
      var meta = Seed && Seed.MOOD_BY_VALUE ? Seed.MOOD_BY_VALUE[rounded] : null;
      var col = meta ? meta.color : 'var(--mood-3)';
      var isBest = bestDow && bestDow.dowIndex === w.dowIndex;
      return (
        '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW + '" height="' + h.toFixed(1) + '" rx="6" fill="' + col + '">' +
        '<title>' + esc(tr('{day}: average {avg} ({days})', { day: tr(w.label), avg: decimal(w.avg.toFixed(2)), days: trn(w.count, '{n} day', '{n} days') })) + '</title></rect>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" fill="var(--text)" font-size="11" font-weight="700">' + decimal(w.avg.toFixed(1)) + (isBest ? ' ★' : '') + '</text>' +
        label
      );
    });

    return '<svg viewBox="0 0 ' + width + ' ' + height + '">' + grid.join('') + bars.join('') + '</svg>';
  }

  function renderStabilityWaveSvg(vals) {
    var width = 260;
    var height = 74;
    var list = (vals || []).slice(-20);
    if (list.length === 0) return '';
    var step = width / Math.max(1, list.length);
    var barW = Math.max(4, step * 0.58);
    var bars = list.map(function (v, idx) {
      var deviation = Math.abs(v - 3);
      var h = 14 + deviation * 22;
      var y = (height - h) / 2;
      var x = idx * step + (step - barW) / 2;
      var col = v >= 4 ? 'var(--mood-5)' : v === 3 ? 'var(--mood-3)' : 'var(--mood-2)';
      return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + col + '" opacity="0.85"/>';
    }).join('');
    return '<svg viewBox="0 0 ' + width + ' ' + height + '">' + bars + '</svg>';
  }

  /**
   * The days with a symptom (bars, as high as it was strong) and the hours of sleep (line). In a long period a bar
   * is how often it was there.
   */
  function renderFocusTimelineSvg(symptomId, dates, coreMap, logMap, compact, max) {
    var width = compact ? 330 : 660;
    var height = 165;
    var padL = compact ? 28 : 34;
    var padR = compact ? 10 : 14;
    var padT = 16;
    var padB = 26;
    var plotW = width - padL - padR;
    var plotH = height - padT - padB;

    function xFor(i) {
      if (dates.length <= 1) return padL + plotW / 2;
      return padL + (i / (dates.length - 1)) * plotW;
    }

    function yForSleep(h) {
      return padT + plotH - (Math.max(0, Math.min(10, h)) / 10) * plotH;
    }

    var grid = [
      '<line x1="' + padL + '" y1="' + yForSleep(6).toFixed(1) + '" x2="' + (width - padR) + '" y2="' + yForSleep(6).toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>',
      '<text x="4" y="' + (yForSleep(6) + 3).toFixed(1) + '" fill="var(--text-dim)" font-size="11">6h</text>',
      '<line x1="' + padL + '" y1="' + yForSleep(8).toFixed(1) + '" x2="' + (width - padR) + '" y2="' + yForSleep(8).toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>',
      '<text x="4" y="' + (yForSleep(8) + 3).toFixed(1) + '" fill="var(--text-dim)" font-size="11">8h</text>'
    ];

    var segs = [];
    var cur = [];
    var markers = [];

    var size = groupSize(dates.length);
    var groups = inGroups(dates).map(function (g) {
      var hours = g.days.map(function (d) { return (coreMap[d] || {}).sleep_hours; })
        .filter(function (h) { return h !== '' && h !== null && h !== undefined && !Number.isNaN(Number(h)); });
      var levels = g.days.map(function (d) { return Number((logMap[d] || {})[symptomId] || 0); }).filter(function (v) { return v > 0; });
      return { at: g.at, date: g.days[0], total: g.days.length, sleep: average(hours.map(Number)), times: levels.length, level: levels[0] || 0 };
    });
    var most = Math.max.apply(null, groups.map(function (g) { return g.times / g.total; }).concat(0.3));
    var bw = Math.max(compact ? 2 : 5, Math.min(16, plotW / Math.max(1, groups.length) * 0.7));

    groups.forEach(function (g) {
      var cx = xFor(g.at);
      if (g.times > 0) {
        var bandH = size > 1 ? plotH * (g.times / g.total) / most
          : max === 10 ? plotH * (0.2 + 0.08 * Math.min(10, g.level))
          : max === 1 ? plotH * 0.68
          : g.level >= 3 ? plotH : g.level === 2 ? plotH * 0.68 : plotH * 0.42;
        markers.push(
          '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + (padT + plotH - bandH).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bandH.toFixed(1) + '" rx="3" fill="var(--mood-2)" opacity="0.34">' +
          '<title>' + esc(whenText(g.date, size) + ': ' + (size > 1 ? trn(g.times, '{n} day out of {total}', '{n} days out of {total}', { total: g.total }) : max === 1 ? '✓' : g.level + ' / ' + (max || 3))) + '</title></rect>'
        );
      }

      if (g.sleep !== null) {
        var cy = yForSleep(g.sleep);
        cur.push(cx.toFixed(1) + ',' + cy.toFixed(1));
        markers.push(
          '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (compact ? (groups.length > 45 ? 1.8 : 3) : 3.4) + '" fill="' + (size === 1 && g.times > 0 ? 'var(--mood-2)' : 'var(--mood-5)') + '"><title>' +
          esc(whenText(g.date, size) + ': ' + root.TrackerI18n.duration(g.sleep) + ' ' + tr('sleep') + averageText(size)) + '</title></circle>'
        );
      } else if (cur.length > 0) {
        segs.push(cur);
        cur = [];
      }
    });
    if (cur.length > 0) segs.push(cur);

    var poly = segs.map(function (s) {
      if (s.length < 2) return '';
      return '<polyline fill="none" stroke="var(--accent)" stroke-width="2" points="' + s.join(' ') + '"/>';
    }).join('');

    return '<svg viewBox="0 0 ' + width + ' ' + height + '">' + grid.join('') + markers.join('') + poly + dateLabels(dates, xFor, height - 6, compact) + '</svg>';
  }

  /**
   * Compact symptom trend: one bar per day (or per group of days for long periods).
   * A grey tick is a logged day without the symptom, a gap means "no data".
   */
  function renderSymptomTrendSvg(series, label, max) {
    var third = (max === 10 ? 10 : 3) / 3;
    var width = 180;
    var height = 30;
    var maxBars = 30;
    var size = Math.max(1, Math.ceil(series.length / maxBars));
    var groups = [];
    for (var i = 0; i < series.length; i += size) {
      var known = series.slice(i, i + size).filter(function (s) { return s.value !== null; });
      groups.push({ from: series[i].date, avg: average(known.map(function (s) { return s.value; })) });
    }
    // The average of a group is low even for a frequent symptom: the highest one fills the height.
    var top = size > 1 ? Math.max.apply(null, groups.map(function (g) { return g.avg || 0; })) : 3 * third;
    var step = width / Math.max(1, groups.length);
    var barW = Math.max(2, Math.min(12, step * 0.7));
    var bars = groups.map(function (g, idx) {
      if (g.avg === null) return '';
      var h = g.avg > 0 ? Math.max(4, Math.min(1, g.avg / top) * (height - 2)) : 1.5;
      var fill = g.avg === 0 ? 'var(--border-strong)' : g.avg > 2 * third ? 'var(--danger)' : g.avg > third ? 'var(--orange)' : 'var(--warn)';
      return '<rect x="' + (idx * step + (step - barW) / 2).toFixed(1) + '" y="' + (height - h).toFixed(1) +
        '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1" fill="' + fill + '"><title>' +
        esc(whenText(g.from, size) + ': ' + decimal(g.avg.toFixed(1).replace('.0', ''))) + '</title></rect>';
    }).join('');
    return '<svg class="trend-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' +
      esc(tr('Trend') + ': ' + label) + '">' + bars + '</svg>';
  }

  /** 1, 2 or 5 times a power of ten, so that about `lines` steps cover `span`. */
  function niceStep(span, lines) {
    var raw = span / lines;
    var power = Math.pow(10, Math.floor(Math.log10(raw)));
    var times = raw / power;
    return (times <= 1 ? 1 : times <= 2 ? 2 : times <= 5 ? 5 : 10) * power;
  }

  /**
   * Any number over time. Long periods are drawn as averages, see groupSize(). The scale starts from zero unless the values are all far from it, as a heart rate is.
   * @param {Array<{date: string, value: number|null}>} series
   */
  function renderNumberTrendSvg(series, unit, compact) {
    var size = groupSize(series.length);
    var segments = [];
    var curSeg = [];
    var points = [];
    inGroups(series).forEach(function (g) {
      var some = g.days.filter(function (p) { return p.value !== null; });
      if (some.length > 0) {
        var pt = { at: g.at, date: some[0].date, value: average(some.map(function (p) { return p.value; })) };
        points.push(pt);
        curSeg.push(pt);
      } else if (curSeg.length > 0) {
        segments.push(curSeg);
        curSeg = [];
      }
    });
    if (curSeg.length > 0) segments.push(curSeg);
    if (points.length === 0) return '';
    var values = points.map(function (p) { return p.value; });
    var top = Math.max.apply(null, values);
    var low = Math.min.apply(null, values);
    if (low < top * 0.6) low = 0;
    var step = niceStep(Math.max(top - low, top * 0.05, 0.1), 3);
    low = Math.floor(low / step) * step;
    top = Math.max(low + step, Math.ceil(top / step) * step);

    function text(value) {
      return decimal(value >= 100 ? Math.round(value) : Math.round(value * 100) / 100);
    }

    var ticks = [];
    var maxLen = 0;
    for (var line = low; line <= top + step / 2; line += step) {
      var lbl = text(line);
      ticks.push({ value: line, label: lbl });
      if (lbl.length > maxLen) maxLen = lbl.length;
    }

    var width = compact ? 330 : 660;
    var height = 140;
    var padL = Math.max(34, maxLen * 7 + 10);
    var padR = 12;
    var padT = 10;
    var plotH = height - padT - 24;
    function xFor(index) {
      return padL + (series.length > 1 ? index / (series.length - 1) : 0.5) * (width - padL - padR);
    }
    function yFor(value) {
      return padT + plotH - ((value - low) / (top - low)) * plotH;
    }

    var out = [];
    ticks.forEach(function (t) {
      out.push(
        '<line x1="' + padL + '" y1="' + yFor(t.value).toFixed(1) + '" x2="' + (width - padR) + '" y2="' + yFor(t.value).toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
        '<text x="' + (padL - 6) + '" y="' + (yFor(t.value) + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--text-dim)" font-size="11">' + t.label + '</text>'
      );
    });
    segments.forEach(function (seg) {
      if (seg.length < 2) return;
      out.push('<polyline fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" points="' +
        seg.map(function (p) { return xFor(p.at).toFixed(1) + ',' + yFor(p.value).toFixed(1); }).join(' ') + '"/>');
    });
    var radius = points.length > 45 ? 1.8 : 3;
    points.forEach(function (p) {
      out.push('<circle cx="' + xFor(p.at).toFixed(1) + '" cy="' + yFor(p.value).toFixed(1) + '" r="' + radius + '" fill="var(--accent)"><title>' +
        esc(whenText(p.date, size) + ': ' + (unit === 'h' ? root.TrackerI18n.duration(p.value) : text(p.value) + unit) + averageText(size)) + '</title></circle>');
    });
    out.push(dateLabels(series.map(function (p) { return p.date; }), xFor, height - 6, compact));
    return '<svg viewBox="0 0 ' + width + ' ' + height + '">' + out.join('') + '</svg>';
  }

  /** One square per day of the year, colored by mood: a row for each month. */
  function renderYearSvg(year, coreMap, compact) {
    var width = compact ? 330 : 660;
    var left = 34;
    var step = (width - left) / 31;
    var side = step - (compact ? 1.4 : 3);
    var row = Math.max(step, 13.5); // room for the names of the months
    var Seed = root.TrackerSeed;
    var out = [];
    root.TrackerAnalytics.MONTH_NAMES.forEach(function (_, m) {
      out.push('<text x="0" y="' + (m * row + (row - step + side) / 2 + 4).toFixed(1) + '" fill="var(--text-dim)" font-size="11">' + esc(root.TrackerAnalytics.monthShort(m + 1)) + '</text>');
      for (var d = 1; d <= new Date(year, m + 1, 0).getDate(); d++) {
        var ymd = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        var mood = Seed.MOOD_BY_VALUE[(coreMap[ymd] || {}).mood];
        out.push('<rect x="' + (left + (d - 1) * step).toFixed(1) + '" y="' + (m * row).toFixed(1) + '" width="' + side.toFixed(1) + '" height="' + (row - step + side).toFixed(1) +
          '" rx="' + (compact ? 1.5 : 3) + '" fill="' + (mood ? mood.color : 'var(--border)') + '"/>');
      }
    });
    return '<svg viewBox="0 0 ' + width + ' ' + (12 * row).toFixed(1) + '">' + out.join('') + '</svg>';
  }

  /**
   * One line for each row, with its name above it.
   * @param {Array<{name: string, pct: number, text: string}>} rows
   */
  function renderBarsSvg(rows, color, compact) {
    var width = compact ? 330 : 660;
    var most = compact ? 34 : 74;
    var step = 34;
    return '<svg viewBox="0 0 ' + width + ' ' + (rows.length * step) + '">' + rows.map(function (r, i) {
      var y = i * step;
      var name = r.name.length > most ? r.name.slice(0, most - 1).trim() + '…' : r.name;
      var fill = Math.max(0, Math.min(100, r.pct)) / 100 * width;
      return '<text x="0" y="' + (y + 13) + '" fill="var(--text)" font-size="12.5" font-weight="600">' + esc(name) + '</text>' +
        '<text x="' + width + '" y="' + (y + 13) + '" text-anchor="end" fill="var(--text-muted)" font-size="12">' + esc(r.text) + '</text>' +
        '<rect x="0" y="' + (y + 19) + '" width="' + width + '" height="7" rx="3.5" fill="var(--border)"/>' +
        (fill > 0 ? '<rect x="0" y="' + (y + 19) + '" width="' + Math.max(7, fill).toFixed(1) + '" height="7" rx="3.5" fill="' + color + '"/>' : '');
    }).join('') + '</svg>';
  }

  var TrackerCharts = {
    renderYearSvg: renderYearSvg,
    renderBarsSvg: renderBarsSvg,
    groupSize: groupSize,
    renderSymptomTrendSvg: renderSymptomTrendSvg,
    renderMoodFaceSvg: renderMoodFaceSvg,
    renderGridSleepChartSvg: renderGridSleepChartSvg,
    renderGridMoodChartSvg: renderGridMoodChartSvg,
    renderMoodTimelineSvg: renderMoodTimelineSvg,
    renderMoodArcSvg: renderMoodArcSvg,
    renderWeekdayBarsSvg: renderWeekdayBarsSvg,
    renderStabilityWaveSvg: renderStabilityWaveSvg,
    renderNumberTrendSvg: renderNumberTrendSvg,
    renderFocusTimelineSvg: renderFocusTimelineSvg
  };

  root.TrackerCharts = TrackerCharts;
})(typeof globalThis !== 'undefined' ? globalThis : this);
