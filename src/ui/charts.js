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

  function decimal(value) {
    return root.TrackerI18n.decimal(value);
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
          '<title>' + esc(d + ': ' + decimal(hrs.toFixed(2).replace(/\.00$/, '')) + 'h ' + tr('sleep')) + '</title></circle>'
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
   * Mood over time (line or bars, with an optional highlighted activity/symptom).
   * `compact`: narrow drawing for phones, so labels stay readable.
   */
  function renderMoodTimelineSvg(points, mode, highlightLabel, compact) {
    var width = compact ? 330 : 680;
    var height = compact ? 190 : 210;
    var padL = compact ? 24 : 34;
    var padR = compact ? 10 : 16;
    var dotR = compact && points.length > 45 ? 1.8 : compact ? 3.2 : 3.8;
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
      var meta = Seed && Seed.MOOD_BY_VALUE ? Seed.MOOD_BY_VALUE[lvl] : null;
      bg.push(
        '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (width - padR) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
        '<circle cx="' + (compact ? 6 : 14) + '" cy="' + y.toFixed(1) + '" r="4.5" fill="' + (meta ? meta.color : 'var(--text-dim)') + '"/>'
      );
    }

    var segments = [];
    var curSeg = [];
    var nodes = [];
    var barW = Math.max(compact ? 1 : 4, Math.min(18, (plotW / Math.max(1, points.length)) * 0.65));

    for (var i = 0; i < points.length; i++) {
      var pt = points[i];
      var cx = xFor(i);
      if (pt.mood !== null) {
        var cy = yFor(pt.mood);
        var mMeta = Seed && Seed.MOOD_BY_VALUE ? Seed.MOOD_BY_VALUE[Math.round(pt.mood)] : null;
        var col = mMeta ? mMeta.color : 'var(--mood-3)';
        var tip = pt.date + ': ' + (mMeta ? tr(mMeta.label) : pt.mood) + (pt.highlighted ? ' • ' + highlightLabel : '');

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

    // X axis labels (max 6 ticks)
    var xLabels = [];
    if (points.length > 0) {
      var step = Math.max(1, Math.ceil(points.length / (compact ? 5 : 6)));
      for (var xi = 0; xi < points.length; xi += step) {
        var dtStr = shortDate(points[xi].date);
        xLabels.push(
          '<text x="' + xFor(xi).toFixed(1) + '" y="' + (height - 8) + '" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">' + esc(dtStr) + '</text>'
        );
      }
    }

    return (
      '<svg viewBox="0 0 ' + width + ' ' + height + '">' +
      bg.join('') +
      poly +
      nodes.join('') +
      xLabels.join('') +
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
        '<text x="10" y="' + (gy + 3.5).toFixed(1) + '" fill="var(--text-dim)" font-size="10">' + m + '</text>'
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
        '<title>' + esc(tr('{day}: average {avg} ({n} days)', { day: tr(w.label), avg: decimal(w.avg.toFixed(2)), n: w.count })) + '</title></rect>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" fill="var(--text)" font-size="10.5" font-weight="700">' + decimal(w.avg.toFixed(1)) + (isBest ? ' ★' : '') + '</text>' +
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

  function renderSleepTrendSvg(series, compact) {
    var width = compact ? 330 : 660;
    var height = 165;
    var padL = compact ? 28 : 34;
    var padR = compact ? 10 : 14;
    var padT = 16;
    var padB = 26;
    var plotW = width - padL - padR;
    var plotH = height - padT - padB;
    var maxH = 10;

    function xFor(i) {
      if (series.length <= 1) return padL + plotW / 2;
      return padL + (i / (series.length - 1)) * plotW;
    }

    function yFor(h) {
      return padT + plotH - (Math.max(0, Math.min(maxH, h)) / maxH) * plotH;
    }

    var grid = [];
    for (var h = 0; h <= maxH; h += 2) {
      var y = yFor(h);
      grid.push(
        '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (width - padR) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
        '<text x="4" y="' + (y + 3.5).toFixed(1) + '" fill="var(--text-dim)" font-size="10">' + h + 'h</text>'
      );
    }
    var y75 = yFor(7.5);
    grid.push(
      '<line x1="' + padL + '" y1="' + y75.toFixed(1) + '" x2="' + (width - padR) + '" y2="' + y75.toFixed(1) + '" stroke="var(--accent)" stroke-width="1.2" stroke-dasharray="4 4"/>'
    );

    var segs = [];
    var cur = [];
    var dots = [];
    for (var i = 0; i < series.length; i++) {
      var pt = series[i];
      if (pt.hours !== null) {
        var cx = xFor(i);
        var cy = yFor(pt.hours);
        cur.push(cx.toFixed(1) + ',' + cy.toFixed(1));
        var col = pt.hours < 6 ? 'var(--mood-1)' : pt.hours < 7 ? 'var(--warn)' : 'var(--mood-5)';
        dots.push(
          '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (compact ? (series.length > 45 ? 1.8 : 3) : 3.8) + '" fill="' + col + '"><title>' + esc(pt.date + ': ' + pt.hours + 'h') + '</title></circle>'
        );
      } else if (cur.length > 0) {
        segs.push(cur);
        cur = [];
      }
    }
    if (cur.length > 0) segs.push(cur);

    var poly = segs.map(function (s) {
      if (s.length < 2) return '';
      return '<polyline fill="none" stroke="var(--accent)" stroke-width="2" points="' + s.join(' ') + '"/>';
    }).join('');

    var xLabels = [];
    if (series.length > 0) {
      var step = Math.max(1, Math.ceil(series.length / (compact ? 5 : 6)));
      for (var xi = 0; xi < series.length; xi += step) {
        var lbl = shortDate(series[xi].date);
        xLabels.push('<text x="' + xFor(xi).toFixed(1) + '" y="' + (height - 6) + '" text-anchor="middle" fill="var(--text-muted)" font-size="10">' + esc(lbl) + '</text>');
      }
    }

    return '<svg viewBox="0 0 ' + width + ' ' + height + '">' + grid.join('') + poly + dots.join('') + xLabels.join('') + '</svg>';
  }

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
      '<text x="4" y="' + (yForSleep(6) + 3).toFixed(1) + '" fill="var(--text-dim)" font-size="10">6h</text>',
      '<line x1="' + padL + '" y1="' + yForSleep(8).toFixed(1) + '" x2="' + (width - padR) + '" y2="' + yForSleep(8).toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>',
      '<text x="4" y="' + (yForSleep(8) + 3).toFixed(1) + '" fill="var(--text-dim)" font-size="10">8h</text>'
    ];

    var segs = [];
    var cur = [];
    var markers = [];

    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      var core = coreMap[d] || {};
      var dayLog = logMap[d] || {};
      var cx = xFor(i);
      var hrs = core.sleep_hours !== '' && core.sleep_hours !== null && core.sleep_hours !== undefined ? Number(core.sleep_hours) : null;
      var intensity = Number(dayLog[symptomId] || 0);

      if (intensity > 0) {
        var bandH = max === 10
          ? plotH * (0.2 + 0.08 * Math.min(10, intensity))
          : max === 1 ? plotH * 0.68
          : intensity >= 3 ? plotH : intensity === 2 ? plotH * 0.68 : plotH * 0.42;
        var bw = Math.max(compact ? 2 : 5, Math.min(16, plotW / Math.max(1, dates.length) * 0.7));
        markers.push(
          '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + (padT + plotH - bandH).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bandH.toFixed(1) + '" rx="3" fill="var(--mood-2)" opacity="0.34">' +
          '<title>' + esc(d + ': ' + (max === 1 ? '✓' : intensity + ' / ' + (max || 3))) + '</title></rect>'
        );
      }

      if (hrs !== null && !Number.isNaN(hrs)) {
        var cy = yForSleep(hrs);
        cur.push(cx.toFixed(1) + ',' + cy.toFixed(1));
        markers.push(
          '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (compact ? (dates.length > 45 ? 1.8 : 3) : 3.4) + '" fill="' + (intensity > 0 ? 'var(--mood-2)' : 'var(--mood-5)') + '"><title>' + esc(d + ': ' + hrs + 'h ' + tr('sleep')) + '</title></circle>'
        );
      } else if (cur.length > 0) {
        segs.push(cur);
        cur = [];
      }
    }
    if (cur.length > 0) segs.push(cur);

    var poly = segs.map(function (s) {
      if (s.length < 2) return '';
      return '<polyline fill="none" stroke="var(--accent)" stroke-width="2" points="' + s.join(' ') + '"/>';
    }).join('');

    var xLabels = [];
    if (dates.length > 0) {
      var step = Math.max(1, Math.ceil(dates.length / (compact ? 5 : 6)));
      for (var xi = 0; xi < dates.length; xi += step) {
        var lbl = shortDate(dates[xi]);
        xLabels.push('<text x="' + xFor(xi).toFixed(1) + '" y="' + (height - 6) + '" text-anchor="middle" fill="var(--text-muted)" font-size="10">' + esc(lbl) + '</text>');
      }
    }

    return '<svg viewBox="0 0 ' + width + ' ' + height + '">' + grid.join('') + markers.join('') + poly + xLabels.join('') + '</svg>';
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
      var sum = known.reduce(function (acc, s) { return acc + s.value; }, 0);
      groups.push({ from: series[i].date, avg: known.length > 0 ? sum / known.length : null });
    }
    var step = width / Math.max(1, groups.length);
    var barW = Math.max(2, Math.min(12, step * 0.7));
    var bars = groups.map(function (g, idx) {
      if (g.avg === null) return '';
      var h = g.avg > 0 ? Math.max(4, (Math.min(3, g.avg / third) / 3) * (height - 2)) : 1.5;
      var fill = g.avg === 0 ? 'var(--border-strong)' : g.avg > 2 * third ? 'var(--danger)' : g.avg > third ? 'var(--orange)' : 'var(--warn)';
      return '<rect x="' + (idx * step + (step - barW) / 2).toFixed(1) + '" y="' + (height - h).toFixed(1) +
        '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1" fill="' + fill + '"><title>' +
        esc((size > 1 ? tr('from {date}', { date: g.from }) : g.from) + ': ' + decimal(g.avg.toFixed(1).replace('.0', ''))) + '</title></rect>';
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
   * Any number over time. Long periods are drawn as weekly averages, otherwise the days would be an
   * unreadable zigzag. The scale starts from zero unless the values are all far from it, as a heart rate is.
   * @param {Array<{date: string, value: number|null}>} series
   */
  function renderNumberTrendSvg(series, unit, compact) {
    var size = series.length > 92 ? 7 : 1;
    var points = [];
    for (var i = 0; i < series.length; i += size) {
      var some = series.slice(i, i + size).filter(function (p) { return p.value !== null; });
      if (some.length === 0) continue;
      points.push({
        at: Math.min(series.length - 1, i + (size - 1) / 2),
        date: some[0].date,
        value: some.reduce(function (sum, p) { return sum + p.value; }, 0) / some.length
      });
    }
    var values = points.map(function (p) { return p.value; });
    var top = Math.max.apply(null, values);
    var low = Math.min.apply(null, values);
    if (low < top * 0.6) low = 0;
    var step = niceStep(Math.max(top - low, top * 0.05, 0.1), 3);
    low = Math.floor(low / step) * step;
    top = Math.max(low + step, Math.ceil(top / step) * step);

    var width = compact ? 330 : 660;
    var height = 140;
    var padL = 34;
    var padR = 12;
    var padT = 10;
    var plotH = height - padT - 24;
    function xFor(index) {
      return padL + (series.length > 1 ? index / (series.length - 1) : 0.5) * (width - padL - padR);
    }
    function yFor(value) {
      return padT + plotH - ((value - low) / (top - low)) * plotH;
    }
    function text(value) {
      return decimal(value >= 100 ? Math.round(value) : Math.round(value * 100) / 100);
    }

    var out = [];
    for (var line = low; line <= top + step / 2; line += step) {
      out.push(
        '<line x1="' + padL + '" y1="' + yFor(line).toFixed(1) + '" x2="' + (width - padR) + '" y2="' + yFor(line).toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
        '<text x="' + (padL - 6) + '" y="' + (yFor(line) + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--text-dim)" font-size="10">' + text(line) + '</text>'
      );
    }
    if (points.length > 1) {
      out.push('<polyline fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" points="' +
        points.map(function (p) { return xFor(p.at).toFixed(1) + ',' + yFor(p.value).toFixed(1); }).join(' ') + '"/>');
    }
    var radius = points.length > 45 ? 1.8 : 3;
    points.forEach(function (p) {
      out.push('<circle cx="' + xFor(p.at).toFixed(1) + '" cy="' + yFor(p.value).toFixed(1) + '" r="' + radius + '" fill="var(--accent)"><title>' +
        esc(p.date + ': ' + text(p.value) + unit + (size > 1 ? ' (' + tr('average of the week') + ')' : '')) + '</title></circle>');
    });
    var every = Math.max(1, Math.ceil(series.length / (compact ? 5 : 6)));
    for (var x = 0; x < series.length; x += every) {
      out.push('<text x="' + xFor(x).toFixed(1) + '" y="' + (height - 6) + '" text-anchor="middle" fill="var(--text-muted)" font-size="10">' + esc(shortDate(series[x].date)) + '</text>');
    }
    return '<svg viewBox="0 0 ' + width + ' ' + height + '">' + out.join('') + '</svg>';
  }

  var TrackerCharts = {
    renderSymptomTrendSvg: renderSymptomTrendSvg,
    renderMoodFaceSvg: renderMoodFaceSvg,
    renderGridSleepChartSvg: renderGridSleepChartSvg,
    renderGridMoodChartSvg: renderGridMoodChartSvg,
    renderMoodTimelineSvg: renderMoodTimelineSvg,
    renderMoodArcSvg: renderMoodArcSvg,
    renderWeekdayBarsSvg: renderWeekdayBarsSvg,
    renderStabilityWaveSvg: renderStabilityWaveSvg,
    renderSleepTrendSvg: renderSleepTrendSvg,
    renderNumberTrendSvg: renderNumberTrendSvg,
    renderFocusTimelineSvg: renderFocusTimelineSvg
  };

  root.TrackerCharts = TrackerCharts;
})(typeof globalThis !== 'undefined' ? globalThis : this);
