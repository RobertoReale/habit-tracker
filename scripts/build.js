/**
 * Builds the ready-to-use files, with no external dependencies.
 *
 *   node scripts/build.js           → dist/ (generic items)
 *                                     and, if personal/items.json exists, a custom version
 *                                     in gas/ and local_preview.html (ignored by git)
 *   node scripts/build.js --check   → fails if dist/ does not match the sources
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');
var seed = require('../src/data/seed.js');
var pkg = require('../package.json');

var ROOT = path.resolve(__dirname, '..');
var PERSONAL_CONFIG = path.join(ROOT, 'personal', 'items.json');
var PERSONAL_EXTRA = path.join(ROOT, 'personal', 'extra.js'); // optional code, appended to the custom version only

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

/** The placeholder must appear exactly once; the function avoids interpreting "$&" in the code. */
function inject(template, placeholder, content) {
  if (template.split(placeholder).length !== 2) {
    throw new Error('Missing or duplicated placeholder: ' + placeholder);
  }
  return template.replace(placeholder, function () { return content; });
}

/** The interface: the pieces of src/ui/app/, put together in this order inside one function, so they see each other. */
var APP_PARTS = [
  'state', 'shared', 'google', 'days', 'undo', 'notices', 'format', 'today', 'month', 'stats', 'reorder', 'items', 'sources', 'settings', 'item-menu', 'pause', 'calendar', 'welcome', 'tour',
  'picker', 'dialogs', 'feedback', 'export-dialog', 'render', 'actions', 'listeners', 'backup', 'start'
];

function appJs() {
  var there = fs.readdirSync(path.join(ROOT, 'src/ui/app')).filter(function (f) { return /\.js$/.test(f); }).sort();
  var listed = APP_PARTS.map(function (name) { return name + '.js'; }).sort();
  if (there.join() !== listed.join()) throw new Error('src/ui/app/ and APP_PARTS are not the same list');
  return "(function (root) {\n  'use strict';\n\n" +
    APP_PARTS.map(function (name) { return read('src/ui/app/' + name + '.js'); }).join('\n') +
    "})(typeof globalThis !== 'undefined' ? globalThis : this);\n";
}

function personalExtra(customConfig) {
  return customConfig && fs.existsSync(PERSONAL_EXTRA) ? '\n' + fs.readFileSync(PERSONAL_EXTRA, 'utf8').replace(/\r\n/g, '\n') : '';
}

/**
 * The sync with Google Drive appears once "googleClientId" is in package.json. That code is public, it only
 * says which app is asking. "accessServer" is the address of server/worker.mjs, or empty.
 */
function googleJs() {
  return "globalThis.TRACKER_GOOGLE_CLIENT = '" + pkg.googleClientId + "';\n" +
    "globalThis.TRACKER_ACCESS_SERVER = '" + pkg.accessServer + "';\n" +
    "globalThis.TRACKER_FEEDBACK_SERVER = '" + (pkg.feedbackServer || '') + "';\n" +
    "globalThis.TRACKER_PING_SERVER = '" + (pkg.pingServer || '') + "';\n" +
    "globalThis.TRACKER_PAGE = '" + pkg.homepage + "';\n" +
    'globalThis.TRACKER_SYNC = ' + Boolean(pkg.googleClientId) + ';\n';
}

function buildHtml(customConfig) {
  var configJs = customConfig
    ? 'globalThis.TRACKER_CUSTOM_CONFIG = ' + JSON.stringify(customConfig).replace(/</g, '\\u003c') + ';\n'
    : '';
  var html = read('src/ui/template.html');
  html = inject(html, '/* __INJECT_CSS__ */', read('src/ui/styles.css'));
  html = inject(html, '/* __INJECT_I18N_JS__ */', "globalThis.TRACKER_VERSION = '" + pkg.version + "';\n" + googleJs() + read('src/i18n/it.js') + '\n' + read('src/core/i18n.js'));
  html = inject(html, '/* __INJECT_SEED_JS__ */', configJs + read('src/data/seed.js'));
  html = inject(html, '/* __INJECT_AUTO_JS__ */', read('src/core/auto.js') + '\n' + read('src/core/pack.js') + '\n' + read('src/core/lock.js'));
  html = inject(html, '/* __INJECT_ANALYTICS_JS__ */', read('src/core/analytics.js'));
  html = inject(html, '/* __INJECT_CHARTS_JS__ */', read('src/ui/charts.js') + '\n' + read('src/core/export.js') + '\n' + read('src/ui/exporter.js'));
  html = inject(html, '/* __INJECT_STORAGE_JS__ */', read('src/ui/storage-adapter.js') + personalExtra(customConfig));
  html = inject(html, '/* __INJECT_SYNC_JS__ */', read('src/core/sync.js') + '\n' + read('src/ui/cloud.js'));
  html = inject(html, '/* __INJECT_APP_JS__ */', appJs());

  html.replace(/<script>([\s\S]*?)<\/script>/g, function (_, code) {
    new vm.Script(code); // a syntax error stops the build
    return '';
  });
  return html;
}

function buildGasCode(customConfig) {
  var config = customConfig || seed.INITIAL_CONFIG_ITEMS;
  var code = inject(read('src/gas/Code.gs'), '/* __SEED_CONFIG_ITEMS__ */ []', JSON.stringify(config, null, 2));
  code = inject(code, '/* __INJECT_AUTO_JS__ */', read('src/core/auto.js')) + personalExtra(customConfig);
  new vm.Script(code);
  return code;
}

/** @returns {Object<string, string>} relative path → content */
function buildFiles(gasDir, htmlPath, customConfig) {
  var html = buildHtml(customConfig);
  var files = {};
  files[htmlPath] = html;
  files[gasDir + '/index.html'] = html;
  files[gasDir + '/Code.gs'] = buildGasCode(customConfig);
  files[gasDir + '/appsscript.json'] = read('src/gas/appsscript.json');
  return files;
}

function writeFiles(files) {
  Object.keys(files).forEach(function (rel) {
    var full = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, files[rel], 'utf8');
    console.log('  ' + rel);
  });
}

/** Safety net: names from the custom list must not end up in the public files. */
function assertNoPersonalNames(files) {
  if (!fs.existsSync(PERSONAL_CONFIG)) return;
  var publicNames = seed.withSuggestions(seed.INITIAL_CONFIG_ITEMS).map(function (v) { return v.name; });
  JSON.parse(fs.readFileSync(PERSONAL_CONFIG, 'utf8')).forEach(function (v) {
    if (publicNames.indexOf(v.name) !== -1) return;
    Object.keys(files).forEach(function (rel) {
      if (files[rel].indexOf("'" + v.name + "'") !== -1 || files[rel].indexOf('"' + v.name + '"') !== -1) {
        throw new Error('The private item "' + v.name + '" appears in ' + rel);
      }
    });
  });
}

function main() {
  var publicFiles = buildFiles('dist/gas', 'dist/tracker.html', null);

  if (process.argv.indexOf('--check') !== -1) {
    var stale = Object.keys(publicFiles).filter(function (rel) {
      return !fs.existsSync(path.join(ROOT, rel)) || read(rel) !== publicFiles[rel];
    });
    if (stale.length > 0) {
      console.error('Outdated files, run "npm run build":\n  ' + stale.join('\n  '));
      process.exit(1);
    }
    console.log('dist/ is up to date.');
    return;
  }

  assertNoPersonalNames(publicFiles);
  console.log('Public version:');
  writeFiles(publicFiles);

  if (fs.existsSync(PERSONAL_CONFIG)) {
    console.log('Custom version (private, ignored by git):');
    writeFiles(buildFiles('gas', 'local_preview.html', JSON.parse(fs.readFileSync(PERSONAL_CONFIG, 'utf8'))));
  }
}

if (require.main === module) main();

module.exports = { buildFiles: buildFiles, appJs: appJs, APP_PARTS: APP_PARTS };
