/**
 * Finds what is certainly a mistake: names that do not exist, values nobody uses, code that is never reached. It says
 * nothing about style. The pieces of src/ui/app/ see each other, so they are checked together.
 *
 *   npm run lint
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ESLint } = require('eslint');
const build = require('./build.js');

const ROOT = path.resolve(__dirname, '..');

const NODE = ['require', 'module', 'process', '__dirname', 'Buffer', 'console', 'global', 'setImmediate', 'TrackerPack', 'TrackerAnalytics'];
const BROWSER = [
  'window', 'document', 'navigator', 'location', 'localStorage', 'Storage', 'history', 'CSS', 'Image', 'Blob', 'Event', 'File', 'URL', 'URLSearchParams',
  'fetch', 'Response', 'Request', 'Headers', 'crypto', 'btoa', 'atob', 'TextEncoder', 'TextDecoder', 'XMLSerializer', 'setTimeout', 'clearTimeout',
  'setInterval', 'clearInterval', 'globalThis', 'console', 'google', 'module', 'require', 'self', 'caches', 'getComputedStyle', 'AbortSignal',
  'requestAnimationFrame', 'cancelAnimationFrame'
];
const SHEETS = ['SpreadsheetApp', 'HtmlService', 'Session', 'Utilities', 'LockService', 'PropertiesService', 'ScriptApp', 'ContentService', 'TrackerAuto', 'globalThis'];

const rules = Object.fromEntries([
  'constructor-super', 'for-direction', 'getter-return', 'no-class-assign', 'no-compare-neg-zero', 'no-const-assign', 'no-debugger',
  'no-dupe-args', 'no-dupe-keys', 'no-duplicate-case', 'no-func-assign', 'no-import-assign', 'no-invalid-regexp',
  'no-loss-of-precision', 'no-obj-calls', 'no-redeclare', 'no-self-assign', 'no-self-compare', 'no-sparse-arrays', 'no-undef',
  'no-unmodified-loop-condition', 'no-unreachable', 'no-unsafe-finally', 'no-unsafe-negation', 'no-unused-labels', 'use-isnan', 'valid-typeof'
].map((name) => [name, 'error']));
// Google calls the functions of Code.gs from outside.
const unused = (globals) => ['error', { args: 'none', caughtErrors: 'none', vars: globals === SHEETS ? 'local' : 'all' }];

function checker(globals, sourceType) {
  return new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: { files: ['**/*'], languageOptions: { ecmaVersion: 2022, sourceType, globals: Object.fromEntries(globals.map((g) => [g, 'readonly'])) }, rules: Object.assign({ 'no-unused-vars': unused(globals) }, rules) }
  });
}

/** Where a line of the whole is, among the pieces of src/ui/app/. */
function placeOf(line) {
  let at = 3; // the opening added by the build
  for (const name of build.APP_PARTS) {
    const file = 'src/ui/app/' + name + '.js';
    const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').length;
    if (line <= at + lines) return file + ':' + (line - at);
    at += lines;
  }
  return 'src/ui/app:' + line;
}

function filesOf(dir) {
  return fs.readdirSync(path.join(ROOT, dir)).filter((f) => /\.m?js$/.test(f)).map((f) => dir + '/' + f);
}

async function main() {
  const jobs = [[build.appJs(), 'src/ui/whole-app.js', BROWSER, 'script', placeOf]];
  const add = (files, globals, sourceType) => files.forEach((f) => jobs.push([fs.readFileSync(path.join(ROOT, f), 'utf8'), f, globals, sourceType, (line) => f + ':' + line]));
  add([].concat(filesOf('src/ui'), filesOf('src/core'), filesOf('src/data'), filesOf('src/i18n'), ['site/sw.js']), BROWSER, 'script');
  add([].concat(filesOf('scripts'), filesOf('tests'), filesOf('tests/helpers'), filesOf('tests/ui'), ['playwright.config.js']), NODE.concat(BROWSER), 'commonjs');
  add(['server/worker.mjs'], BROWSER, 'module');
  add(['src/gas/Code.gs'], SHEETS, 'script');

  // The code inside the pages of site/ and site-old/.
  ['site/move.html', 'site/google.html', 'site-old/index.html'].forEach((f) => {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const code = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
    const before = html.slice(0, html.lastIndexOf('<script>')).split('\n').length - 1;
    jobs.push([code, f.replace(/html$/, 'js'), BROWSER, 'script', (line) => f + ':' + (line + before)]);
  });

  let count = 0;
  const checkers = {};
  for (const [code, name, globals, sourceType, place] of jobs) {
    const key = sourceType + globals.join();
    const eslint = checkers[key] = checkers[key] || checker(globals, sourceType);
    const [found] = await eslint.lintText(code, { filePath: path.join(ROOT, name.replace(/\.(mjs|gs)$/, '.js')) });
    found.messages.forEach((m) => {
      count++;
      console.error(place(m.line) + '  ' + m.message + (m.ruleId ? '  (' + m.ruleId + ')' : ''));
    });
  }
  console.log(count === 0 ? 'No mistakes found in ' + jobs.length + ' files.' : count + ' to look at.');
  process.exit(count === 0 ? 0 : 1);
}

main();
