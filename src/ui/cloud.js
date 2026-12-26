/**
 * Keeps the days of this device and those in the user's Google Drive the same. The file is in the folder
 * that Drive reserves to the app: the user does not see it among the others, and no other app can open it.
 *
 * There are two ways to reach Google: the Android app asks the phone for the access (DriveCopy.java); in the
 * browser it is the Google sign-in window, whose code is loaded only when the user asks to sync.
 */
(function (root) {
  'use strict';

  var SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  var FILE_NAME = 'habit-tracker.json';
  var FILES = 'https://www.googleapis.com/drive/v3/files';
  var UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  var STATE_KEY = 'tracker_cloud_state_v1';
  var SEEN_KEY = 'tracker_cloud_seen_v1';
  var WAIT_MS = 4000;

  /** `code`: signin (the user has to do something), offline, setup, or '' for the rest. */
  function failure(code, message) {
    var err = new Error(message || code);
    err.code = code;
    return err;
  }

  /* ---------- The Android app ---------- */

  function phoneLink(app) {
    var waiting = {};
    var next = 1;

    function ask(what, text) {
      return new Promise(function (resolve, reject) {
        waiting[next] = { resolve: resolve, reject: reject };
        app.cloud(String(next++), what, text || '');
      });
    }

    var link = {
      silent: true,
      where: '', // which account or file this is: with another one, what was known so far no longer counts
      connect: function () {
        return ask('connect').then(function (account) {
          link.where = account;
          return account;
        });
      },
      disconnect: function () { return ask('disconnect'); },
      read: function () { return ask('read'); },
      write: function (text) { return ask('write', text); },
      /** The answer of the app: `code` is empty when it went well. */
      answer: function (id, code, text) {
        var asked = waiting[id];
        delete waiting[id];
        if (!asked) return;
        if (code) asked.reject(failure(code === 'error' ? '' : code, text));
        else asked.resolve(text);
      }
    };
    return link;
  }

  /* ---------- The browser ---------- */

  function browserLink(clientId) {
    var token = '';
    var fileId = ''; // looked for at every reading, so a duplicate does not last

    function loadGoogle() {
      if (root.google && root.google.accounts) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.onload = function () { resolve(); };
        script.onerror = function () {
          script.remove();
          reject(failure('offline'));
        };
        document.head.appendChild(script);
      });
    }

    /** Opens the window of Google, so it must follow a click. */
    function signIn() {
      return loadGoogle().then(function () {
        return new Promise(function (resolve, reject) {
          root.google.accounts.oauth2.initTokenClient({
            client_id: clientId,
            scope: SCOPE,
            callback: function (res) {
              if (!res.access_token) return reject(failure('signin', res.error_description || res.error));
              if (!root.google.accounts.oauth2.hasGrantedAllScopes(res, SCOPE)) return reject(failure('signin'));
              token = res.access_token;
              resolve('');
            },
            error_callback: function (err) { reject(failure('signin', err && err.message)); }
          }).requestAccessToken({ prompt: '' });
        });
      });
    }

    function call(url, options) {
      if (!token) return Promise.reject(failure('signin'));
      var o = Object.assign({ headers: {} }, options);
      o.headers = Object.assign({ Authorization: 'Bearer ' + token }, o.headers);
      return fetch(url, o).catch(function () {
        throw failure('offline');
      }).then(function (res) {
        if (res.status === 401) {
          token = ''; // it lasts one hour
          throw failure('signin');
        }
        if (res.status === 404) fileId = '';
        return res.text().then(function (text) {
          if (!res.ok) throw failure('', 'Google: ' + res.status);
          return text;
        });
      });
    }

    /** The oldest one, if two devices created it at the same moment: so all of them choose the same. */
    function findFile() {
      return call(FILES + '?spaces=appDataFolder&orderBy=createdTime&pageSize=1&fields=files(id)&q=' + encodeURIComponent("name='" + FILE_NAME + "' and trashed=false"))
        .then(function (text) {
          var found = JSON.parse(text).files[0];
          fileId = found ? found.id : '';
          link.where = fileId;
          return fileId;
        });
    }

    var link = {
      silent: false,
      where: '',
      connect: signIn,
      disconnect: function () {
        token = '';
        fileId = '';
        return Promise.resolve('');
      },
      read: function () {
        return findFile().then(function (id) { return id ? call(FILES + '/' + id + '?alt=media') : ''; });
      },
      write: function (text) {
        return Promise.resolve(fileId || findFile()).then(function (id) {
          if (id) return id;
          return call(FILES + '?fields=id', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] })
          }).then(findFile);
        }).then(function (id) {
          return call(UPLOAD + '/' + id + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text });
        });
      }
    };
    return link;
  }

  /* ---------- Putting things together ---------- */

  /**
   * @param {Object} host
   *   store          { read(key), write(key, value), remove(key) }
   *   readDays()     the days of this device
   *   writeDays(db)  → false if they cannot be saved
   *   isEmpty()      nothing logged here yet
   *   isBusy()       not now: the user is choosing the items or answering a question
   *   originalName   see TrackerSync.flatten
   *   onDays()       the days changed because of another device
   *   onStatus()     something of status() changed
   */
  function createCloud(link, host) {
    var Sync = root.TrackerSync;
    var saved = host.store.read(STATE_KEY) || {};
    var running = null;
    var again = false;
    var timer = null;
    var problem = null;
    var dirty = false;
    var asked = 0; // when Google was last asked, since the page was opened
    var round = 0; // changes when the user stops: what is still on its way is dropped

    function save() {
      if (saved.on) host.store.write(STATE_KEY, saved);
      else host.store.remove(STATE_KEY);
      host.onStatus();
    }

    /** What changed here since the last time, with its time. Also offline, so the times are true. */
    function look() {
      dirty = false;
      var seen = host.store.read(SEEN_KEY) || {};
      var now = Sync.stamp(seen, Sync.flatten(host.readDays(), host.originalName), Date.now());
      host.store.write(SEEN_KEY, now);
      return now;
    }

    /** The first time it also runs while the items are being chosen: what is in Google may make that useless. */
    function sync() {
      saved = host.store.read(STATE_KEY) || {}; // another tab may have stopped
      if (!saved.on) return Promise.resolve();
      if (host.isBusy() && !saved.first) {
        schedule();
        return Promise.resolve();
      }
      if (running) {
        again = true;
        return running;
      }
      clearTimeout(timer);
      var mine = round;
      asked = Date.now();
      if (!saved.first) look();
      running = link.read().then(function (text) {
        if (mine !== round) return null;
        var theirs = Sync.decode(text);
        if (saved.where && link.where && saved.where !== link.where) {
          host.store.remove(SEEN_KEY);
          saved.first = true;
        }
        if (link.where) saved.where = link.where;
        if (host.isBusy() && !(saved.first && Sync.hasContent(theirs))) {
          again = !saved.first;
          return null;
        }
        // A new device takes what it finds, instead of adding the list it started with.
        var all = saved.first && host.isEmpty() && Sync.hasContent(theirs) ? theirs : Sync.join(look(), theirs, Boolean(saved.first));
        var db = Sync.inflate(all);
        if (Sync.encode(Sync.stamp(all, Sync.flatten(host.readDays(), host.originalName), 1)) !== Sync.encode(all)) {
          if (host.writeDays(db) === false) throw failure('', 'This device cannot save.');
          host.store.write(SEEN_KEY, all);
          host.onDays();
        } else {
          host.store.write(SEEN_KEY, all);
        }
        delete saved.first;
        save();
        return Sync.encode(all) === Sync.encode(theirs) ? null : link.write(Sync.encode(all));
      }).then(function () {
        if (mine !== round) return;
        if (link.where) saved.where = link.where; // the file may have been created just now
        running = null;
        problem = null;
        saved.last = Date.now();
        save();
        if (!again) return;
        again = false;
        if (host.isBusy()) schedule();
        else return sync();
      }, function (err) {
        if (mine !== round) return;
        running = null;
        again = false;
        problem = { code: err.code || '', message: err.message || '' };
        host.onStatus();
      });
      host.onStatus();
      return running;
    }

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(sync, WAIT_MS);
    }

    return {
      status: function () {
        return { on: Boolean(saved.on), running: Boolean(running), problem: problem, last: saved.last || 0, account: saved.account || '' };
      },
      /** After a click: chooses the account, then puts the two together. */
      connect: function () {
        return link.connect().then(function (account) {
          if (!saved.on) {
            host.store.remove(SEEN_KEY);
            saved = { on: true, first: true };
          }
          saved.account = account || '';
          problem = null;
          save();
          return sync();
        });
      },
      /**
       * Leaves only these days in Google, and so on the other devices, also when they have some this one has
       * never seen. If it fails nothing changed. Those here are up to the caller.
       */
      replace: function (db) {
        var mine = ++round;
        clearTimeout(timer);
        // A write on its way must not arrive after this one.
        running = Promise.resolve(running).then(function () { return link.read(); }).then(function (text) {
          var theirs = {};
          try {
            theirs = Sync.decode(text);
          } catch (e) {
            // not readable: starting again is the way out
          }
          var all = Sync.replace(Sync.merge(look(), theirs), Sync.flatten(db, host.originalName), Date.now());
          return link.write(Sync.encode(all)).then(function () {
            if (mine !== round) return;
            host.store.write(SEEN_KEY, all);
            if (link.where) saved.where = link.where;
            delete saved.first;
            problem = null;
            saved.last = Date.now();
            save();
          });
        }).then(function () {
          if (mine === round) running = null;
        }, function (err) {
          if (mine === round) {
            running = null;
            problem = { code: err.code || '', message: err.message || '' };
            host.onStatus();
          }
          throw err;
        });
        again = false;
        host.onStatus();
        return running;
      },
      /** The days stay on this device, and the copy stays in Google. */
      disconnect: function () {
        round++;
        clearTimeout(timer);
        saved = {};
        running = null;
        again = false;
        dirty = false;
        problem = null;
        host.store.remove(SEEN_KEY);
        save();
        return link.disconnect().catch(function () {});
      },
      sync: sync,
      /** The days changed here. */
      changed: function () {
        if (!saved.on) return;
        dirty = true;
        schedule();
      },
      /** The page is about to be left: no time to wait. */
      leave: function () {
        if (!saved.on || !dirty) return;
        if (!saved.first) look();
        sync();
      },
      /** On start and on the way back. In the browser it waits for a click when Google has to be asked again. */
      wake: function () {
        if (saved.on && !(problem && problem.code === 'signin' && !link.silent) && (problem || Date.now() - asked > 15000)) sync();
      },
      answer: link.answer
    };
  }

  root.TrackerCloud = { createCloud: createCloud, phoneLink: phoneLink, browserLink: browserLink };
})(typeof globalThis !== 'undefined' ? globalThis : this);
