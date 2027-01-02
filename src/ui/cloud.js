/**
 * Keeps the days of this device and those in the user's Google Drive the same. The file is in the folder
 * that Drive reserves to the app: the user does not see it among the others, and no other app can open it.
 *
 * There are two ways to reach Google: the Android app asks the phone for the access (DriveCopy.java); in the
 * browser it is the Google sign-in, after which the page renews the access by itself. With a server for the access
 * (server/, `accessServer` in package.json) it does so the way Google recommends; without one, or when it does not
 * answer, through google.html, as long as the user is signed in to Google in that browser.
 *
 * Google cannot call a page that has no server, so while the page is in front it asks every few seconds whether
 * the file has changed: a very small question, and the file is read only when the answer is yes.
 */
(function (root) {
  'use strict';

  var SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  var FILE_NAME = 'habit-tracker.json';
  var FILES = 'https://www.googleapis.com/drive/v3/files';
  var UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  var ABOUT = 'https://www.googleapis.com/drive/v3/about';
  var MARK = 'md5Checksum,modifiedTime';
  var STATE_KEY = 'tracker_cloud_state_v1';
  var SEEN_KEY = 'tracker_cloud_seen_v2'; // written in little space by storage-adapter.js
  var ACCESS_KEY = 'tracker_google_access_v1';
  var ANSWER_KEY = 'tracker_google_answer_v1'; // written by google.html
  var WAIT_MS = 1000; // after a change, to send together those made in a row
  var LOOK_MS = 3000; // between two questions to Google
  var LOOK_SLOW_MS = 10000; // the same, when nothing has changed for a while
  var ACTIVE_MS = 600000;
  var RETRY_MS = 30000;
  var PATIENCE_MS = 60000; // for one answer: a connection may die without telling anybody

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
      /** Whether the file is no longer the one last read or written here. */
      changed: function () { return ask('changed').then(Boolean); },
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

  /**
   * @param {Object} host
   *   store        { read(key), write(key, value), remove(key) }
   *   mayLeave()   the page can go to Google and back without disturbing the user
   *   beforeLeaving()  it is about to
   * @param {string} [server] the address of server/worker.mjs
   */
  function browserLink(clientId, host, server) {
    var fileId = ''; // looked for at every reading, so a duplicate does not last
    var mark = ''; // of the content last read or written here
    var turn = 0; // of the reading or writing on its way: one given up on may still end, and its mark is an old one
    var renewing = null;
    var back = null; // the sign-in to finish, when the page has just come back from Google

    /**
     * What this browser remembers of the access, the same for all its tabs:
     *   token, until   the access, which lasts one hour
     *   email          whose it is, so Google does not ask which account
     *   relay          google.html is known to Google: seen working
     *   asked          the code sent with the last trip to Google, to recognise the answer
     *   stuck          that trip was useless: only a click can help
     *   key            the lasting permission, locked by the server: only the server can use it
     *   serverFailed   when the sign-in through the server did not work: for a day the window of Google is used
     */
    function access() { return host.store.read(ACCESS_KEY) || {}; }

    function remember(changes) {
      host.store.write(ACCESS_KEY, Object.assign(access(), changes));
    }

    function keepToken(res) {
      // Two minutes less, so it does not end halfway.
      remember({ token: res.access_token, until: Date.now() + (Number(res.expires_in) || 3600) * 1000 - 120000, asked: '', stuck: false });
    }

    function hasToken() {
      var a = access();
      return Boolean(a.token) && a.until > Date.now();
    }

    function googleAddress(what, code) {
      var email = access().email;
      return 'https://accounts.google.com/o/oauth2/v2/auth?' + what + '&client_id=' + encodeURIComponent(clientId) +
        '&scope=' + encodeURIComponent(SCOPE) + '&redirect_uri=' + encodeURIComponent(new URL('google.html', root.location.href).href) +
        '&state=' + code + (email ? '&login_hint=' + encodeURIComponent(email) : '');
    }

    /** The address where Google answers at once, without showing anything: with the access, or with a refusal. */
    function quietAddress(code) {
      return googleAddress('response_type=token&prompt=none', code);
    }

    /** `ask` is { code } or { key }, see server/worker.mjs. */
    function askServer(ask) {
      // As plain text the browser sends it at once, without asking the server for permission first.
      return fetch(server, { method: 'POST', body: JSON.stringify(ask), headers: { 'Content-Type': 'text/plain' } }).then(function (res) {
        return res.json().then(function (got) {
          if (!res.ok || !got.access_token) throw failure(got.error === 'signin' ? 'signin' : '', 'The server for the access does not answer.');
          keepToken(got);
          if (got.key) remember({ key: got.key });
        });
      });
    }

    /** So a page without a network is not sent to an address that cannot open. */
    function reachGoogle() {
      return fetch('https://accounts.google.com/', { mode: 'no-cors', credentials: 'omit', cache: 'no-store' }).catch(function () {
        throw failure('offline');
      });
    }

    function randomCode() {
      return Array.prototype.map.call(root.crypto.getRandomValues(new Uint8Array(16)), function (n) { return (n + 256).toString(16).slice(1); }).join('');
    }

    /** In a hidden frame. It fails in the browsers that keep Google from recognising the user inside another page. */
    function askInFrame() {
      return new Promise(function (resolve, reject) {
        var code = randomCode();
        var frame = document.createElement('iframe');
        var timer = setTimeout(end, 10000);

        function end(answer) {
          clearTimeout(timer);
          root.removeEventListener('message', onMessage);
          frame.remove();
          if (answer) remember({ relay: true });
          if (!answer || !answer.access_token) return reject(failure('signin', answer && answer.error));
          keepToken(answer);
          resolve();
        }

        function onMessage(e) {
          var answer = e.origin === root.location.origin && e.source === frame.contentWindow && e.data && e.data.trackerGoogle;
          if (answer && answer.state === code) end(answer);
        }

        root.addEventListener('message', onMessage);
        frame.hidden = true;
        // When Google shows a page of its own instead of coming back, there is no answer to wait for.
        frame.onload = function () {
          clearTimeout(timer);
          timer = setTimeout(end, 1500);
        };
        frame.src = quietAddress(code);
        document.body.appendChild(frame);
      });
    }

    /** The same trip with the whole page, which every browser allows. Once: if it is useless, a click is needed. */
    function askWithPage() {
      var a = access();
      if (!a.relay || a.stuck || !host.mayLeave()) return false;
      var code = randomCode();
      remember({ asked: code, stuck: true, signingIn: false }); // no longer stuck when the access arrives
      host.beforeLeaving();
      root.location.assign(quietAddress(code));
      return true;
    }

    function takeAnswer() {
      var answer = host.store.read(ANSWER_KEY);
      if (!answer) return;
      host.store.remove(ANSWER_KEY);
      if (!access().asked || answer.state !== access().asked) return;
      if (answer.access_token) keepToken(answer);
      else if (access().signingIn) back = answer.code ? signedIn(answer.code) : Promise.reject(failure('signin', answer.error));
      remember({ asked: '', signingIn: false });
      if (back) back.catch(function () {}); // told when connect() asks for it
    }

    function signedIn(code) {
      return askServer({ code: code }).then(whoIsIt, function (err) {
        remember({ serverFailed: Date.now() });
        throw err;
      });
    }

    function renew() {
      if (!renewing) {
        renewing = (server && access().key ? askServer({ key: access().key }).catch(function (err) {
          if (err.code === 'signin') remember({ key: '' }); // no longer valid
          return askInFrame();
        }) : askInFrame()).catch(function (err) {
          return reachGoogle().then(function () {
            if (askWithPage()) return new Promise(function () {}); // the page is about to go
            throw err;
          });
        });
        renewing.then(forget, forget);
      }
      return renewing;
    }

    function forget() { renewing = null; }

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

    /** After a click. With the server the whole page goes to Google and back, and signIn() is asked again there. */
    function signIn() {
      if (back) {
        var answer = back;
        back = null;
        return answer;
      }
      if (!server || Date.now() - (access().serverFailed || 0) < 86400000) return signInWindow();
      return reachGoogle().then(function () {
        var code = randomCode();
        remember({ asked: code, signingIn: true });
        host.beforeLeaving();
        root.location.assign(googleAddress('response_type=code&access_type=offline&prompt=consent', code));
        return new Promise(function () {}); // the page is about to go
      });
    }

    /** Only to show it, and to renew without questions. */
    function whoIsIt() {
      return call(ABOUT + '?fields=user(emailAddress)').then(function (text) {
        var email = JSON.parse(text).user.emailAddress || '';
        remember({ email: email });
        return email;
      }).catch(function () { return access().email || ''; });
    }

    /** The window of Google, whose code is loaded only now. */
    function signInWindow() {
      return loadGoogle().then(function () {
        return new Promise(function (resolve, reject) {
          root.google.accounts.oauth2.initTokenClient({
            client_id: clientId,
            scope: SCOPE,
            callback: function (res) {
              if (!res.access_token) return reject(failure('signin', res.error_description || res.error));
              if (!root.google.accounts.oauth2.hasGrantedAllScopes(res, SCOPE)) return reject(failure('signin'));
              keepToken(res);
              resolve();
            },
            error_callback: function (err) { reject(failure('signin', err && err.message)); }
          }).requestAccessToken(Object.assign({ prompt: '' }, access().email ? { login_hint: access().email } : {}));
        });
      }).then(whoIsIt);
    }

    function call(url, options, isRetry) {
      if (!hasToken()) {
        if (root.navigator.onLine === false) return Promise.reject(failure('offline'));
        return renew().then(function () { return call(url, options, true); });
      }
      var o = Object.assign({ headers: {} }, options);
      o.headers = Object.assign({ Authorization: 'Bearer ' + access().token }, o.headers);
      return fetch(url, o).catch(function () {
        throw failure('offline');
      }).then(function (res) {
        if (res.status === 401) {
          remember({ token: '' });
          if (isRetry) throw failure('signin');
          return call(url, options, true);
        }
        if (res.status === 404) fileId = '';
        return res.text().then(function (text) {
          if (!res.ok) throw failure('', 'Google: ' + res.status);
          return text;
        });
      });
    }

    /** The oldest one, if two devices created it at the same moment: so all of them choose the same. */
    function findFile(mine) {
      return call(FILES + '?spaces=appDataFolder&orderBy=createdTime&pageSize=1&fields=files(id,' + MARK + ')&q=' + encodeURIComponent("name='" + FILE_NAME + "' and trashed=false"))
        .then(function (text) {
          var found = JSON.parse(text).files[0];
          fileId = found ? found.id : '';
          if (mine === turn) mark = found ? markOf(found) : ''; // before the content: a change in between is seen at the next look
          link.where = fileId;
          return fileId;
        });
    }

    function markOf(file) { return file.md5Checksum || file.modifiedTime || ''; }

    var link = {
      where: '',
      connect: signIn,
      isBack: function () { return Boolean(back); },
      disconnect: function () {
        host.store.remove(ACCESS_KEY);
        fileId = '';
        mark = '';
        return Promise.resolve('');
      },
      changed: function () {
        if (!fileId) return Promise.resolve(true);
        return call(FILES + '/' + fileId + '?fields=' + MARK).then(function (text) { return markOf(JSON.parse(text)) !== mark; });
      },
      read: function () {
        return findFile(++turn).then(function (id) { return id ? call(FILES + '/' + id + '?alt=media') : ''; });
      },
      write: function (text) {
        var mine = ++turn;
        return Promise.resolve(fileId || findFile(mine)).then(function (id) {
          if (id) return id;
          return call(FILES + '?fields=id', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] })
          }).then(function () { return findFile(mine); });
        }).then(function (id) {
          return call(UPLOAD + '/' + id + '?uploadType=media&fields=' + MARK, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text });
        }).then(function (text) {
          if (mine === turn) mark = markOf(JSON.parse(text));
        });
      }
    };
    takeAnswer();
    return link;
  }

  /* ---------- Putting things together ---------- */

  /**
   * @param {Object} host
   *   store          { read(key), write(key, value), remove(key) }
   *   readDays()     the days of this device, with the settings that follow the user
   *   takeSettings(settings)  the same settings, as they are now on all the devices
   *   writeDays(db)  → false if they cannot be saved
   *   hasDays()      false if they are missing or can no longer be read
   *   isEmpty()      nothing logged here yet
   *   isBusy()       not now: the user is choosing the items, typing or answering a question
   *   isVisible()    the page is in front
   *   originalName   see TrackerSync.flatten
   *   onDays()       the days changed because of another device
   *   onStatus()     something of status() changed
   */
  function createCloud(link, host) {
    var Sync = root.TrackerSync;
    var Pack = root.TrackerPack;
    var saved = host.store.read(STATE_KEY) || {};
    var running = null;
    var again = false;
    var timer = null;
    var problem = null;
    var dirty = false;
    var asked = 0; // when Google was last asked, since the page was opened
    var active = Date.now(); // when something last changed, here or on another device
    var beat = null;
    var round = 0; // changes when the user stops: what is still on its way is dropped

    /** The file in Google, which is compressed when it is large. */
    function readThere() { return link.read().then(Pack.unsqueeze); }
    function writeThere(all) { return Pack.squeeze(Sync.encode(all)).then(link.write); }

    /** An answer, or a failure after a while: without it, one lost answer would stop the sync until the next start. */
    function patiently(answer) {
      return new Promise(function (resolve, reject) {
        var limit = setTimeout(function () { reject(failure('offline')); }, PATIENCE_MS);
        answer.then(resolve, reject).then(function () { clearTimeout(limit); });
      });
    }

    /**
     * Days that vanished or can no longer be read were not deleted by the user: they come back from the last ones
     * seen, before anybody takes the empty list for the true one.
     */
    function recover() {
      var seen = saved.on && !saved.first && !host.hasDays() && host.store.read(SEEN_KEY);
      if (!seen || !Sync.hasContent(seen)) return;
      var db = Sync.inflate(seen);
      delete db.settings;
      host.writeDays(db);
    }

    function save() {
      if (saved.on) host.store.write(STATE_KEY, saved);
      else host.store.remove(STATE_KEY);
      host.onStatus();
    }

    /** What changed here since the last time, with its time. Also offline, so the times are true. */
    function look() {
      dirty = false;
      recover();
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
        if (!saved.first) look(); // the times of the changes stay true, even if the answer takes long
        return running;
      }
      clearTimeout(timer);
      var mine = round;
      asked = Date.now();
      if (!saved.first) look();
      running = patiently(readThere()).then(function (text) {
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
        host.takeSettings(db.settings);
        delete db.settings; // kept apart from the days
        if (Sync.encode(Sync.stamp(all, Sync.flatten(host.readDays(), host.originalName), 1)) !== Sync.encode(all)) {
          if (host.writeDays(db) === false) throw failure('', 'This device cannot save.');
          host.store.write(SEEN_KEY, all);
          active = Date.now();
          host.onDays();
        } else {
          host.store.write(SEEN_KEY, all);
        }
        delete saved.first;
        save();
        if (Sync.encode(all) === Sync.encode(theirs)) return null;
        // Another device may have written since the reading: then its changes are read first.
        return patiently(text ? link.changed() : Promise.resolve(false)).then(function (isNew) {
          if (mine !== round) return null;
          if (isNew) again = true;
          else return patiently(writeThere(all));
        });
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

    /** While the page is in front, what changes on the other devices arrives here by itself. */
    function follow() {
      clearTimeout(beat);
      beat = setTimeout(function () {
        lookThere().then(follow, follow);
      }, Date.now() - active < ACTIVE_MS ? LOOK_MS : LOOK_SLOW_MS);
    }

    function lookThere() {
      if (!saved.on || running || !host.isVisible()) return Promise.resolve();
      if (problem) return Date.now() - asked > RETRY_MS ? sync() : Promise.resolve();
      return patiently(link.changed()).then(function (isNew) {
        if (isNew) return sync();
      }, function (err) {
        if (!saved.on || running || (err.code !== 'signin' && err.code !== 'offline')) return; // the next one may go well
        asked = Date.now();
        problem = { code: err.code, message: err.message };
        host.onStatus();
      });
    }

    recover();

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
        running = Promise.resolve(running).then(function () { return patiently(readThere()); }).then(function (text) {
          var theirs = {};
          try {
            theirs = Sync.decode(text);
          } catch (e) {
            // not readable: starting again is the way out
          }
          var all = Sync.replace(Sync.merge(look(), theirs), Sync.flatten(db, host.originalName), Date.now());
          return patiently(writeThere(all)).then(function () {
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
      follow: follow,
      /** The days changed here. */
      changed: function () {
        if (!saved.on) return;
        dirty = true;
        active = Date.now();
        schedule();
      },
      /** The page is about to be left: no time to wait. */
      leave: function () {
        if (!saved.on || !dirty) return;
        if (!saved.first) look();
        sync();
      },
      /** On start and on the way back. */
      wake: function () {
        active = Date.now();
        if (saved.on && (problem || Date.now() - asked > 2000)) sync();
      },
      answer: link.answer,
      /** The page has just come back from the sign-in of Google: connect() finishes it. */
      isBack: function () { return Boolean(link.isBack) && link.isBack(); }
    };
  }

  root.TrackerCloud = { createCloud: createCloud, phoneLink: phoneLink, browserLink: browserLink };
})(typeof globalThis !== 'undefined' ? globalThis : this);
