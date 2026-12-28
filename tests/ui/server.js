/**
 * The files that are published (scripts/build-site.js), with the addresses of this computer: the tracker on the port, and
 * the address it had before on the next one. Usage: node tests/ui/server.js <port>
 */
'use strict';

const http = require('node:http');
const path = require('node:path');
const { siteFiles } = require('../../scripts/build-site.js');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };
const PORT = Number(process.argv[2]);
const at = (port) => 'http://127.0.0.1:' + port + '/';

function serve(part, port) {
  http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
    const files = siteFiles(at(PORT), at(PORT + 1))[part]; // read again each time, so a new build is enough
    const body = Object.hasOwn(files, name) ? files[name] : null;
    res.writeHead(body ? 200 : 404, { 'Content-Type': TYPES[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body || 'Not found');
  }).listen(port, '127.0.0.1');
}

serve('old', PORT + 1);
serve('page', PORT);
