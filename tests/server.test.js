'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var pkg = require('../package.json');

var PAGE = 'https://habit-tracker.habit-tracker-application.workers.dev';

/** Asks the function as the page does. `google` answers in place of Google: (fields) → [status, body]. */
async function ask(body, google, options) {
  var asked = [];
  var realFetch = globalThis.fetch;
  globalThis.fetch = function (url, o) {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    asked.push(Object.fromEntries(o.body));
    var got = google(asked[asked.length - 1]);
    return Promise.resolve({ status: got[0], json: function () { return Promise.resolve(got[1]); } });
  };
  var req = Object.assign({ method: 'POST', headers: { Origin: PAGE }, body: JSON.stringify(body) }, options && options.req);
  if (req.method === 'GET') delete req.body;
  var env = { GOOGLE_CLIENT_SECRET: options && options.secret !== undefined ? options.secret : 'secret one' };
  try {
    var worker = (await import('../server/worker.mjs')).default;
    var res = await worker.fetch(new Request('https://access.example/', req), env);
    return { status: res.status, body: await res.json(), asked: asked, headers: res.headers };
  } finally {
    globalThis.fetch = realFetch;
  }
}

function good() { return [200, { access_token: 'access', expires_in: 3599, refresh_token: 'lasting', scope: 'x' }]; }

test('The server is set for the same page and the same Google client as the tracker', function () {
  var code = fs.readFileSync(path.join(__dirname, '../server/worker.mjs'), 'utf8');
  assert.ok(code.indexOf("'" + pkg.googleClientId + "'") !== -1);
  assert.ok(pkg.homepage.indexOf(PAGE + '/') === 0);
  assert.ok(code.indexOf("PAGE + '" + new URL('google.html', pkg.homepage).pathname + "'") !== -1);
  // On the same address as the page, but not one of its files: those do not take questions.
  assert.ok(pkg.accessServer.indexOf(pkg.homepage) === 0);
  assert.ok(!fs.existsSync(path.join(__dirname, '../site', pkg.accessServer.slice(pkg.homepage.length))) && pkg.accessServer !== pkg.homepage);
});

test('A code becomes an access and a locked key, and the key another access', async function () {
  var first = await ask({ code: 'abc' }, good);
  assert.equal(first.status, 200);
  assert.deepEqual([first.asked[0].grant_type, first.asked[0].code, first.asked[0].client_secret], ['authorization_code', 'abc', 'secret one']);
  assert.equal(first.body.access_token, 'access');
  assert.ok(first.body.key && JSON.stringify(first.body).indexOf('lasting') === -1, 'the page never sees it');
  assert.equal(first.headers.get('Access-Control-Allow-Origin'), PAGE);

  var next = await ask({ key: first.body.key }, function () { return [200, { access_token: 'second', expires_in: 3599 }]; });
  assert.equal(next.asked[0].refresh_token, 'lasting');
  assert.deepEqual(next.body, { access_token: 'second', expires_in: 3599 });

  var changed = first.body.key.slice(0, -2) + (first.body.key.slice(-2) === 'AA' ? 'BB' : 'AA');
  assert.deepEqual([(await ask({ key: changed }, good)).status, (await ask({ key: 'x' }, good)).asked.length], [400, 0]);
  assert.equal((await ask({ key: first.body.key }, good, { secret: 'another' })).body.error, 'signin');
});

test('The page is told whether the user has to sign in, or it is enough to try again', async function () {
  assert.equal((await ask({ code: 'old' }, function () { return [400, { error: 'invalid_grant' }]; })).body.error, 'signin');
  assert.equal((await ask({ code: 'a' }, function () { return [401, { error: 'invalid_client' }]; })).body.error, 'setup');
  assert.equal((await ask({ code: 'a' }, function () { return [503, {}]; })).body.error, 'google');
  assert.equal((await ask({ code: 'a' }, function () { throw new Error('no network'); })).body.error, 'google');
  assert.equal((await ask({ code: 'a' }, good, { secret: '' })).body.error, 'setup');
  assert.equal((await ask({}, good)).status, 400);
  assert.equal((await ask(null, good, { req: { body: 'not json' } })).status, 400);
  assert.equal((await ask({ code: 'a'.repeat(10001) }, good)).asked.length, 0);
});

test('Other pages get nothing', async function () {
  var other = await ask({ code: 'a' }, good, { req: { headers: { Origin: 'https://evil.example' } } });
  assert.deepEqual([other.status, other.asked.length], [403, 0]);
  assert.equal((await ask({ code: 'a' }, good, { req: { method: 'GET' } })).status, 405);
});
