/**
 * A backup that opens only with its password. The key is made from the password with PBKDF2, slow on purpose so that
 * guessing takes long, and the content is locked with AES-256-GCM, which also notices any change to the file. Both
 * are those of the browser: nothing is invented here, and nothing can open the file without the password.
 */
(function (root) {
  'use strict';

  var FORMAT = 'habit-tracker-locked-backup';
  var ROUNDS = 600000;
  var MOST_ROUNDS = 10000000; // a file made on purpose could otherwise keep the page busy for hours

  function Pack() {
    return root.TrackerPack || require('./pack.js');
  }

  /** Not on a page that arrived without https, which is not a case of ours. */
  function isPossible() {
    return Boolean(root.crypto && root.crypto.subtle);
  }

  function keyOf(password, salt, rounds) {
    // The same accented letter can be written in two ways, depending on the keyboard.
    var secret = new TextEncoder().encode(String(password).normalize('NFKC'));
    return root.crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return root.crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: rounds }, base,
        { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }

  /** @returns {Promise<string>} the text of the file */
  function lock(text, password) {
    var salt = root.crypto.getRandomValues(new Uint8Array(16));
    var iv = root.crypto.getRandomValues(new Uint8Array(12));
    return keyOf(password, salt, ROUNDS).then(function (key) {
      return root.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(text));
    }).then(function (data) {
      return JSON.stringify({
        format: FORMAT,
        version: 1,
        about: 'Backup of Habit Tracker, AES-256-GCM. Key: PBKDF2, SHA-256, with the password in UTF-8.',
        rounds: ROUNDS,
        salt: Pack().toBase64(salt),
        iv: Pack().toBase64(iv),
        data: Pack().toBase64(new Uint8Array(data))
      });
    });
  }

  function isLocked(file) {
    return Boolean(file) && file.format === FORMAT;
  }

  /** @returns {Promise<string>} the text given to lock() */
  function unlock(file, password) {
    return Promise.resolve().then(function () {
      if (file.version !== 1) throw new Error('This backup comes from a newer version: update this one.');
      if (!(file.rounds > 0 && file.rounds <= MOST_ROUNDS)) throw new Error('Wrong password, or a damaged file.');
      return keyOf(password, Pack().fromBase64(file.salt), file.rounds).then(function (key) {
        return root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: Pack().fromBase64(file.iv) }, key, Pack().fromBase64(file.data));
      }).then(function (data) {
        return new TextDecoder().decode(data);
      }).catch(function () {
        throw new Error('Wrong password, or a damaged file.');
      });
    });
  }

  root.TrackerLock = { isPossible: isPossible, lock: lock, isLocked: isLocked, unlock: unlock };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.TrackerLock;
})(typeof globalThis !== 'undefined' ? globalThis : this);
