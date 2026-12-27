/**
 * The language of the page. The English text is the key: tr('Save') looks it up in the dictionary of the
 * chosen language, and a text without a translation stays in English.
 */
(function (root) {
  'use strict';

  var LANGUAGES = [
    { key: 'en', label: 'English' },
    { key: 'it', label: 'Italiano' }
  ];
  var DICTIONARIES = { it: root.TrackerItalian || (typeof require === 'function' ? require('../i18n/it.js') : {}) };
  var current = 'en';

  function fill(text, params) {
    return text.replace(/\{(\w+)\}/g, function (whole, name) {
      return params && params[name] !== undefined ? String(params[name]) : whole;
    });
  }

  /** `{name}` in the text becomes params.name. HTML in the parameters must already be escaped. */
  function tr(text, params) {
    var words = DICTIONARIES[current];
    var found = words && Object.prototype.hasOwnProperty.call(words, text) ? words[text] : text;
    return fill(found, params);
  }

  /** Singular or plural; `{n}` is the number. */
  function trn(n, one, many, params) {
    return tr(n === 1 ? one : many, Object.assign({ n: n }, params));
  }

  /** A number written the way the language does: 7,5 in Italian. */
  function decimal(value) {
    return current === 'it' ? String(value).replace('.', ',') : String(value);
  }

  /** Hours to read: 7h15, 45m, 8h. */
  function duration(hours) {
    var minutes = Math.round(Number(hours) * 60);
    var whole = Math.floor(minutes / 60);
    return whole === 0 && minutes > 0 ? minutes + 'm' : whole + 'h' + (minutes % 60 ? String(minutes % 60).padStart(2, '0') : '');
  }

  /** The language to use: the chosen one, or the first of the device that has a dictionary. */
  function pick(chosen, deviceLanguages) {
    var known = function (key) { return LANGUAGES.some(function (l) { return l.key === key; }); };
    if (known(chosen)) return chosen;
    var fromDevice = (deviceLanguages || []).map(function (l) { return String(l).slice(0, 2).toLowerCase(); }).filter(known);
    return fromDevice[0] || 'en';
  }

  var TrackerI18n = {
    LANGUAGES: LANGUAGES,
    tr: tr,
    trn: trn,
    decimal: decimal,
    duration: duration,
    pick: pick,
    setLanguage: function (key) { current = DICTIONARIES[key] ? key : 'en'; },
    language: function () { return current; },
    /** Every text of an item name, one per language: tells a name left as it was from one written by hand. */
    variants: function (text) {
      return [text].concat(Object.keys(DICTIONARIES).map(function (key) { return DICTIONARIES[key][text] || text; }));
    },
    /** More translations for one language, for example those of a private build. */
    add: function (key, words) { DICTIONARIES[key] = Object.assign({}, DICTIONARIES[key], words); }
  };

  root.TrackerI18n = TrackerI18n;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrackerI18n;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
