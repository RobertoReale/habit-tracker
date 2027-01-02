/**
 * Puts together what is published, in published/ (ignored by git):
 *
 *   published/page/   the tracker, at the address in "homepage" of package.json (Cloudflare, see wrangler.jsonc)
 *   published/old/    the address it had before, "oldHomepage": it brings the days to the new one (GitHub Pages)
 *
 *   node scripts/build-site.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');

const ROOT = path.resolve(__dirname, '..');

function filesOf(dir) {
  return Object.fromEntries(fs.readdirSync(path.join(ROOT, dir)).map((name) => [name, fs.readFileSync(path.join(ROOT, dir, name))]));
}

/** @returns {{page: Object<string, Buffer>, old: Object<string, Buffer>}} name → content. The tests use other addresses. */
function siteFiles(newPage, oldPage) {
  const page = filesOf('site');
  const old = filesOf('site-old');
  // A page left open asks for it, to say that there is a new version.
  page['version.txt'] = old['version.txt'] = Buffer.from(pkg.version + '\n');
  page['index.html'] = Buffer.from(
    fs.readFileSync(path.join(ROOT, 'dist/tracker.html'), 'utf8')
      .replace('</head>', '  <link rel="manifest" href="manifest.webmanifest" />\n</head>'),
    'utf8'
  );
  old['apple-touch-icon.png'] = page['apple-touch-icon.png'];

  const pack = fs.readFileSync(path.join(ROOT, 'src/core/pack.js'), 'utf8');
  const fill = (files, name) => {
    const text = files[name].toString('utf8').split('__NEW_PAGE__').join(newPage).split('__OLD_PAGE__').join(oldPage)
      .replace('/* __INJECT_PACK_JS__ */', () => pack);
    files[name] = Buffer.from(text);
  };
  fill(page, 'move.html');
  Object.keys(old).filter((name) => /\.html$/.test(name)).forEach((name) => fill(old, name));
  return { page, old };
}

function main() {
  const site = siteFiles(pkg.homepage, pkg.oldHomepage);
  Object.keys(site).forEach((part) => {
    const dir = path.join(ROOT, 'published', part);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    Object.keys(site[part]).forEach((name) => fs.writeFileSync(path.join(dir, name), site[part][name]));
    console.log('  published/' + part + '/: ' + Object.keys(site[part]).sort().join(', '));
  });
}

if (require.main === module) main();

module.exports = { siteFiles };
