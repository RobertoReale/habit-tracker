  function leaveDemo() {
    if (!state.demo) return;
    clearUndoHistory();
    delete prefs.tourStep;
    adapter.savePrefs(prefs);
    reloadFrom(adapter.stopDemo());
    maybeStartPicker();
    render();
    updateSyncBadge();
  }

  function restoreBackup(file) {
    file.text().then(function (text) {
      var parsed;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        throw new Error('This file is not a tracker backup.');
      }
      if (!root.TrackerLock.isLocked(parsed)) return restoreParsed(parsed);
      state.locking = { file: parsed };
      renderModal();
      return null;
    }).catch(restoreFailed);
  }

  function restoreParsed(parsed) {
    return Promise.resolve().then(function () {
      var backup = Analytics.normalizeBackup(parsed);
      if (!backup.ok) throw new Error(backup.error);
      leaveDemo();
      var current = Analytics.datesWithData(state.coreMap, state.logMap).length;
      if (current > 0) {
        state.restoring = { data: backup.data, days: backup.days, current: current };
        renderModal();
        return null;
      }
      return showConfirm(tr('Days in the backup: {days}. Items: {items}. Restore it?', {
        days: backup.days, items: backup.data.configItems.length
      })).then(function (yes) {
        return yes ? putBackup(backup.data, true) : null;
      });
    });
  }

  function backupText() {
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      configItems: state.configItems,
      dailyCore: state.dailyCore,
      dailyLog: state.dailyLog
    }, null, 2);
  }

  /** The password of a backup: a new one or, with `state.locking.file`, the one of the file to restore. */
  function renderLock(rootEl) {
    var isNew = !state.locking.file;
    function field(id, label, name) {
      return '<div class="form-field"><label for="' + id + '">' + label + '</label><input type="password" class="text-input" id="' + id + '" required' + (isNew ? ' minlength="8"' : '') + ' maxlength="200" autocomplete="' + name + '" autocapitalize="off" spellcheck="false" /></div>';
    }
    rootEl.innerHTML =
      '<div class="modal-backdrop" id="modal-backdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="card-header"><h3 class="card-title" id="modal-title">' + (isNew ? tr('Backup with a password') : tr('This backup has a password')) + '</h3>' +
      '<button type="button" class="btn btn-sm" data-action="close-modal" aria-label="' + tr('Close') + '">✕</button></div>' +
      '<form id="lock-form" novalidate>' +
      field('lock-password', isNew ? tr('Password, at least 8 characters') : tr('Password'), isNew ? 'new-password' : 'current-password') +
      (isNew ? field('lock-again', tr('Once more'), 'new-password') : '') +
      '<label class="export-tick"><input type="checkbox" id="lock-show" /><span>' + tr('Show it') + '</span></label>' +
      (isNew ? '<div class="setting-warn">' + tr('If you forget it, nobody can open the file any more, and there is no way to get it back. Write it down somewhere safe.') + '</div>' : '') +
      '<div class="lock-problem" id="lock-problem" role="alert"></div>' +
      '<div class="toolbar-group modal-actions"><button type="submit" class="btn btn-solid" id="lock-go">' + (isNew ? tr('Download backup') : tr('Open')) + '</button></div>' +
      '</form></div></div>';
    document.getElementById('lock-password').focus();
  }

  function submitLock() {
    var asked = state.locking;
    var password = document.getElementById('lock-password').value;
    var problem = document.getElementById('lock-problem');
    var go = document.getElementById('lock-go');
    if (go.disabled) return;
    problem.textContent = '';
    if (!asked.file && password.length < 8) problem.textContent = tr('At least 8 characters.');
    else if (!asked.file && password !== document.getElementById('lock-again').value) problem.textContent = tr('The two passwords are different.');
    else if (!password) problem.textContent = tr('Write the password.');
    if (problem.textContent) return;
    var isDone = false;
    go.disabled = true; // it takes a moment on purpose
    (asked.file ? root.TrackerLock.unlock(asked.file, password) : root.TrackerLock.lock(backupText(), password)).then(function (text) {
      if (state.locking !== asked) return null; // closed in the meantime
      isDone = true;
      closeModal();
      if (asked.file) return restoreParsed(JSON.parse(text));
      if (!phone) markBackup();
      downloadFile('tracker_backup_' + state.today + '_' + tr('password') + '.json', text, 'application/json');
      render();
      return null;
    }).catch(function (err) {
      if (state.locking !== asked) return isDone ? restoreFailed(err) : null;
      problem.textContent = tr(err.message);
      go.disabled = false;
      document.getElementById('lock-password').select();
    });
  }

  /** `isCopy`: what is here is now the same as the file. */
  function putBackup(backup, isCopy) {
    return adapter.importBackup(backup).then(function (data) {
      clearUndoHistory();
      state.picker = null;
      prefs.setupDone = true;
      reloadFrom(data);
      var restoredLogged = Analytics.datesWithData(state.coreMap, state.logMap).filter(function (d) {
        return Analytics.isCheckinDay(d, state.coreMap, state.logMap);
      }).length;
      if (restoredLogged >= 10) {
        prefs.pulse = Analytics.mergePulseState(prefs.pulse, {
          lastMilestone: Analytics.highestPulseMilestone(restoredLogged)
        });
        share('pulse', prefs.pulse);
      }
      if (isCopy) markBackup();
      else adapter.savePrefs(prefs);
      tellLogged();
      updateSyncBadge();
      showAlert(tr('Backup restored.'));
    });
  }

  function restoreFailed(err) {
    showAlert(tr('Restore failed:') + ' ' + tr(err.message));
  }

  function finishRestore(together) {
    var backup = state.restoring.data;
    closeModal();
    var here = Analytics.normalizeBackup({ configItems: state.configItems, dailyCore: state.dailyCore, dailyLog: state.dailyLog });
    (together ? Promise.resolve() : replaceCloud(backup)).then(function () {
      return putBackup(together && here.ok ? Analytics.mergeBackups(here.data, backup) : backup, !together);
    }).catch(function (err) {
      if (err.code === undefined) restoreFailed(err);
      else notDeleted(err);
    });
  }

  function importSleep(files) {
    Promise.all(files.map(function (f) { return f.text(); })).then(function (texts) {
      var byDate = {};
      var firstError = '';
      texts.forEach(function (t) {
        var parsed = Analytics.parseSleepFile(t);
        firstError = firstError || parsed.errors[0] || '';
        parsed.entries.forEach(function (en) { byDate[en.date] = en; });
      });
      var entries = Object.keys(byDate).sort().map(function (d) { return byDate[d]; });
      if (entries.length === 0) {
        showAlert(tr(firstError || 'No nights of sleep found.'));
        return;
      }
      leaveDemo();
      var overwritten = entries.filter(function (en) {
        var c = state.coreMap[en.date];
        return c && Analytics.hasValue(c.sleep_hours) && Number(c.sleep_hours) !== en.sleep_hours;
      }).length;
      return showConfirm(tr('Nights found: {n} ({from} → {to}).', { n: entries.length, from: entries[0].date, to: entries[entries.length - 1].date }) +
          (overwritten > 0 ? ' ' + tr('For {n} of them the existing value will be replaced.', { n: overwritten }) : '') + ' ' + tr('Import?'))
        .then(function (yes) {
          if (yes) {
            clearUndoHistory();
            reloadFrom(adapter.importSleepEntries(entries));
          }
        });
    }).catch(function (err) {
      showAlert(tr('Import failed:') + ' ' + tr(err.message));
    });
  }

  /** Reads Apple Health export.xml in 2 MB chunks so large iPhone exports never exhaust memory. Typed values stay. */
  function importAppleHealth(file) {
    var CHUNK = 2 * 1024 * 1024;
    var parser = Analytics.createAppleHealthParser();
    var decoder = new TextDecoder('utf-8');
    var offset = 0;

    function nextChunk() {
      if (offset >= file.size) {
        var tail = decoder.decode();
        if (tail) parser.feed(tail);
        return Promise.resolve(parser.finish());
      }
      var end = Math.min(file.size, offset + CHUNK);
      var slice = file.slice(offset, end);
      offset = end;
      return slice.arrayBuffer().then(function (buf) {
        parser.feed(decoder.decode(buf, { stream: true }));
        return nextChunk();
      });
    }

    nextChunk().then(function (parsed) {
      if (parsed.error) {
        showAlert(tr(parsed.error));
        return;
      }
      leaveDemo();
      var summary = Analytics.countAppleHealthImport(parsed.byDate, state.configItems, state.coreMap, state.logMap, state.today);
      if (summary.days === 0) {
        showAlert(tr('No sleep, steps or resting heart rate found in the file.'));
        return;
      }
      var parts = [];
      if (summary.sleepDays > 0) parts.push(trn(summary.sleepDays, '{n} night', '{n} nights'));
      if (summary.stepDays > 0) parts.push(trn(summary.stepDays, '{n} day of steps', '{n} days of steps'));
      if (summary.heartDays > 0) parts.push(trn(summary.heartDays, '{n} day of heart rate', '{n} days of heart rate'));
      return showConfirm(tr('Days found: {n} ({from} → {to}).', { n: summary.days, from: summary.first, to: summary.last }) +
          (parts.length > 0 ? ' ' + parts.join(', ') + '.' : '') + ' ' +
          tr('{n} will change.', { n: summary.changed }) +
          (summary.kept > 0 ? ' ' + tr('{n} keep the value you typed.', { n: summary.kept }) : '') + ' ' + tr('Import?'))
        .then(function (yes) {
          if (!yes) return;
          if (summary.itemsToAdd.length > 0) {
            summary.itemsToAdd.forEach(function (id) {
              var v = Seed.itemOf(id);
              setItemActive(v, true);
              state.configItems.push(Object.assign(v, { created_at: new Date().toISOString() }));
            });
            localizeItems(state.configItems);
            adapter.saveConfigItems(state.configItems);
          }
          clearUndoHistory();
          reloadFrom(adapter.queueAutoValues(summary.toQueue));
        });
    }).catch(function (err) {
      showAlert(tr('Import failed:') + ' ' + tr(err.message));
    });
  }

  /** Daily totals of the Online Time Diary extension, as PC screen time. Typed values stay. */
  function importTimeDiary(file, what) {
    leaveDemo();
    var screenCfg = getItemById('met_screen');
    if (!screenCfg || !screenCfg.active) {
      showAlert(screenCfg
        ? tr('The item {name} is hidden. Show it again in Items, then import.', { name: screenCfg.name })
        : tr('There is no Screen time item: add it from the suggestions in Items, then import.'));
      return;
    }
    file.text().then(function (text) {
      var parsed = Analytics.parseTimeDiaryBackup(text, what);
      if (parsed.error) {
        showAlert(tr(parsed.error));
        return;
      }
      var c = Analytics.countScreenImport(parsed.entries, state.coreMap);
      return showConfirm(tr('Days found: {n} ({from} → {to}).', { n: c.days, from: c.first, to: c.last }) + ' ' +
          tr('{n} will change.', { n: c.changed }) +
          (c.kept > 0 ? ' ' + tr('{n} keep the value you typed.', { n: c.kept }) : '') + ' ' + tr('Import?'))
        .then(function (yes) {
          if (!yes) return;
          var byDate = {};
          parsed.entries.forEach(function (en) { byDate[en.date] = { screen_pc: en.hours }; });
          clearUndoHistory();
          reloadFrom(adapter.queueAutoValues(byDate));
        });
    }).catch(function (err) {
      showAlert(tr('Import failed:') + ' ' + tr(err.message));
    });
  }
