/** The files of the public page, laid out as in .github/workflows/test.yml. Usage: node tests/ui/server.js <port> */
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };

function find(name) {
  if (name === '' || name === 'index.html') return fs.readFileSync(path.join(ROOT, 'dist/tracker.html'));
  if (name === 'version.txt') return Buffer.from(require('../../package.json').version + '\n');
  if (!/^[\w.-]+$/.test(name)) return null;
  const file = path.join(ROOT, 'site', name);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

http.createServer((req, res) => {
  const name = new URL(req.url, 'http://x').pathname.slice(1);
  const body = find(name);
  res.writeHead(body ? 200 : 404, { 'Content-Type': TYPES[path.extname(name || 'index.html')] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(body || 'Not found');
}).listen(Number(process.argv[2]), '127.0.0.1');
