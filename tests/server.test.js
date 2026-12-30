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
  assert.ok(pkg.feedbackServer && pkg.feedbackServer.indexOf(pkg.homepage) === 0);
  assert.ok(!fs.existsSync(path.join(__dirname, '../site', pkg.feedbackServer.slice(pkg.homepage.length))) && pkg.feedbackServer !== pkg.homepage);
  var androidValues = fs.readFileSync(path.join(__dirname, '../android/res/values/values.xml'), 'utf8');
  assert.ok(androidValues.indexOf(pkg.feedbackServer) !== -1);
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

async function askFeedback(body, env, options) {
  var sent = [];
  var realFetch = globalThis.fetch;
  globalThis.fetch = function (url, o) {
    sent.push({ url: url, method: o.method, headers: o.headers, body: JSON.parse(o.body) });
    var ok = !(options && options.failDelivery);
    return Promise.resolve({ ok: ok, status: ok ? 200 : 500, json: function () { return Promise.resolve({ ok: ok }); } });
  };
  var headers = Object.assign({ Origin: PAGE }, options && options.headers);
  if (options && options.noOrigin) delete headers.Origin;
  var req = Object.assign({ method: 'POST', headers: headers }, options && options.req);
  if (req.method !== 'GET') req.body = typeof body === 'string' ? body : JSON.stringify(body);
  try {
    var worker = (await import('../server/worker.mjs')).default;
    var res = await worker.fetch(new Request(PAGE + '/feedback', req), env || {});
    return { status: res.status, body: await res.json(), sent: sent, headers: res.headers };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('Feedback forwards via Telegram, Resend, or Webhook and enforces origin, honeypot, and validation', async function () {
  var tg = await askFeedback(
    { kind: 'feedback', category: 'idea', message: 'Add a weekly view', contact: 'me@example.com', platform: 'web', version: '1.18.0', lang: 'it' },
    { FEEDBACK_TELEGRAM_TOKEN: 'bot123', FEEDBACK_TELEGRAM_CHAT_ID: '999' }
  );
  assert.equal(tg.status, 200);
  assert.deepEqual(tg.body, { ok: true });
  assert.equal(tg.sent.length, 1);
  assert.equal(tg.sent[0].url, 'https://api.telegram.org/botbot123/sendMessage');
  assert.equal(tg.sent[0].body.chat_id, '999');
  assert.match(tg.sent[0].body.text, /\[Habit Tracker · Idea\]/);
  assert.match(tg.sent[0].body.text, /Add a weekly view/);
  assert.match(tg.sent[0].body.text, /Contact: me@example.com/);

  var resend = await askFeedback(
    { kind: 'pulse', rating: 5, milestoneDays: 10, message: 'Super helpful', platform: 'android', version: '1.18.0', lang: 'en' },
    { FEEDBACK_RESEND_KEY: 're_key', FEEDBACK_TO_EMAIL: 'dev@example.com' },
    { noOrigin: true, headers: { 'X-Tracker-Client': 'android-app' } }
  );
  assert.equal(resend.status, 200);
  assert.equal(resend.sent[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(resend.sent[0].body.to, ['dev@example.com']);
  assert.match(resend.sent[0].body.subject, /Pulse 5\/5 · Day 10/);

  var hook = await askFeedback(
    { kind: 'feedback', category: 'bug', message: 'Widget did not refresh', platform: 'android', version: '1.18.0', lang: 'it' },
    { FEEDBACK_WEBHOOK_URL: 'https://discord.example/hook' }
  );
  assert.equal(hook.status, 200);
  assert.equal(hook.sent[0].url, 'https://discord.example/hook');
  assert.match(hook.sent[0].body.content, /\[Habit Tracker · Problem\]/);

  // Honeypot silently succeeds without forwarding
  var spam = await askFeedback(
    { kind: 'feedback', category: 'idea', message: 'Buy crypto', website: 'http://spam.example' },
    { FEEDBACK_WEBHOOK_URL: 'https://discord.example/hook' }
  );
  assert.equal(spam.status, 200);
  assert.equal(spam.sent.length, 0);

  // Setup missing, delivery failure, validation, origin, method
  assert.equal((await askFeedback({ kind: 'feedback', message: 'Hello there' }, {})).body.error, 'setup');
  assert.equal((await askFeedback({ kind: 'feedback', message: 'Hello there' }, { FEEDBACK_WEBHOOK_URL: 'https://x.example' }, { failDelivery: true })).status, 502);
  assert.equal((await askFeedback({ kind: 'feedback', message: 'hi' }, { FEEDBACK_WEBHOOK_URL: 'https://x.example' })).body.error, 'empty');
  assert.equal((await askFeedback({ kind: 'feedback', message: 'x'.repeat(2001) }, { FEEDBACK_WEBHOOK_URL: 'https://x.example' })).body.error, 'length');
  assert.equal((await askFeedback({ kind: 'pulse', rating: 6 }, { FEEDBACK_WEBHOOK_URL: 'https://x.example' })).body.error, 'rating');
  assert.equal((await askFeedback('not json', { FEEDBACK_WEBHOOK_URL: 'https://x.example' })).status, 400);
  assert.equal((await askFeedback({ kind: 'feedback', message: 'Valid' }, {}, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await askFeedback({ kind: 'feedback', message: 'Valid' }, {}, { noOrigin: true })).status, 403);
  assert.equal((await askFeedback({ kind: 'feedback', message: 'Valid' }, {}, { req: { method: 'GET' } })).status, 405);
});

test('Feedback rate limiter blocks excessive bursts from the same IP', async function () {
  var env = { FEEDBACK_WEBHOOK_URL: 'https://discord.example/hook' };
  var opts = { headers: { 'CF-Connecting-IP': '198.51.100.77' } };
  for (var i = 0; i < 5; i++) {
    var ok = await askFeedback({ kind: 'feedback', message: 'Message ' + i }, env, opts);
    assert.equal(ok.status, 200);
  }
  var blocked = await askFeedback({ kind: 'feedback', message: 'Too many' }, env, opts);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error, 'rate');
});
