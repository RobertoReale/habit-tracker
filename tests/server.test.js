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
  assert.ok(pkg.pingServer && pkg.pingServer.indexOf(pkg.homepage) === 0);
  assert.ok(!fs.existsSync(path.join(__dirname, '../site', pkg.pingServer.slice(pkg.homepage.length))) && pkg.pingServer !== pkg.homepage);
  var androidValues = fs.readFileSync(path.join(__dirname, '../android/res/values/values.xml'), 'utf8');
  assert.ok(androidValues.indexOf(pkg.feedbackServer) !== -1);
  assert.ok(androidValues.indexOf(pkg.pingServer) !== -1);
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

function createMemoryKv(initialEntries) {
  var store = new Map();
  (initialEntries || []).forEach(function (e) {
    store.set(e.name, { value: e.value || '1', metadata: e.metadata || {}, expirationTtl: e.expirationTtl || 0 });
  });
  return {
    store: store,
    put: async function (key, value, opts) {
      store.set(key, { value: String(value), metadata: (opts && opts.metadata) || {}, expirationTtl: (opts && opts.expirationTtl) || 0 });
    },
    list: async function (opts) {
      var prefix = (opts && opts.prefix) || '';
      var keys = Array.from(store.entries())
        .filter(function (kv) { return kv[0].indexOf(prefix) === 0; })
        .sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; })
        .map(function (kv) { return { name: kv[0], metadata: kv[1].metadata }; });
      var start = opts && opts.cursor ? Number(opts.cursor) : 0;
      var pageSize = 2; // small page size exercises multi-page cursor pagination
      var slice = keys.slice(start, start + pageSize);
      var next = start + slice.length;
      return { keys: slice, list_complete: next >= keys.length, cursor: next < keys.length ? String(next) : undefined };
    }
  };
}

function shiftUtc(ymd, delta) {
  var p = ymd.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + delta)).toISOString().slice(0, 10);
}

test('Ping stores anonymous daily usage key in KV with TTL and enforces validation, origin and rate limit', async function () {
  var kv = createMemoryKv();
  var worker = (await import('../server/worker.mjs')).default;

  async function callPing(body, opts) {
    var headers = Object.assign({ Origin: PAGE }, opts && opts.headers);
    if (opts && opts.noOrigin) delete headers.Origin;
    var req = Object.assign({ method: 'POST', headers: headers }, opts && opts.req);
    if (req.method !== 'GET') req.body = typeof body === 'string' ? body : JSON.stringify(body);
    var res = await worker.fetch(new Request(PAGE + '/ping', req), opts && opts.noKv ? {} : { STATS_KV: kv });
    return { status: res.status, body: await res.json() };
  }

  var okWeb = await callPing({ anonId: 'ABCDEF0123456789', platform: 'web', version: '1.21.0', lang: 'it', daysBucket: '7-29' });
  assert.equal(okWeb.status, 200);
  var todayUtc = new Date().toISOString().slice(0, 10);
  var stored = kv.store.get('u:' + todayUtc + ':abcdef0123456789');
  assert.ok(stored);
  assert.equal(stored.expirationTtl, 65 * 86400);
  assert.deepEqual(stored.metadata, { p: 'web', v: '1.21.0', l: 'it', b: '7-29' });

  var okAndroid = await callPing(
    { anonId: '1122334455667788', platform: 'android', version: '1.21.0', lang: 'en', daysBucket: 'bad' },
    { noOrigin: true, headers: { 'X-Tracker-Client': 'android-app' } }
  );
  assert.equal(okAndroid.status, 200);
  assert.equal(kv.store.get('u:' + todayUtc + ':1122334455667788').metadata.b, '0');

  assert.equal((await callPing({ anonId: 'short', platform: 'web' })).status, 400);
  assert.equal((await callPing({ anonId: '1122334455667788', platform: 'windows' })).status, 400);
  assert.equal((await callPing({ anonId: '1122334455667788', platform: 'web' }, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await callPing({ anonId: '1122334455667788', platform: 'web' }, { req: { method: 'GET' } })).status, 405);
  assert.equal((await callPing({ anonId: '1122334455667788', platform: 'web' }, { noKv: true })).status, 503);

  var burstIp = { headers: { 'CF-Connecting-IP': '203.0.113.99' } };
  for (var i = 0; i < 15; i++) {
    assert.equal((await callPing({ anonId: '1122334455667788', platform: 'web' }, burstIp)).status, 200);
  }
  assert.equal((await callPing({ anonId: '1122334455667788', platform: 'web' }, burstIp)).status, 429);
});

test('Stats endpoint and scheduled Cron compute DAU/WAU/MAU, 7d retention and deliver Telegram report', async function () {
  var worker = (await import('../server/worker.mjs')).default;
  var today = new Date().toISOString().slice(0, 10);
  var yest = shiftUtc(today, -1);
  var wauOlder = shiftUtc(today, -4);
  var prevWeek1 = shiftUtc(today, -8);
  var prevWeek2 = shiftUtc(today, -10);
  var olderMau = shiftUtc(today, -20);

  var kv = createMemoryKv([
    // u1: active last week AND today with upgraded version/bucket -> counts in DAU, WAU (using today's metadata), prevWau, returning7d, MAU
    { name: 'u:' + prevWeek1 + ':aaaa1111aaaa1111', metadata: { p: 'android', v: '1.20.0', l: 'it', b: '3-6' } },
    { name: 'u:' + wauOlder + ':aaaa1111aaaa1111', metadata: { p: 'android', v: '1.20.0', l: 'it', b: '3-6' } },
    { name: 'u:' + today + ':aaaa1111aaaa1111', metadata: { p: 'android', v: '1.21.0', l: 'it', b: '7-29' } },
    // u2: active yesterday -> counts in yesterday, WAU, MAU
    { name: 'u:' + yest + ':bbbb2222bbbb2222', metadata: { p: 'web', v: '1.21.0', l: 'en', b: '1-2' } },
    // u3: active only prevWeek -> counts in prevWau, MAU (did not return)
    { name: 'u:' + prevWeek2 + ':cccc3333cccc3333', metadata: { p: 'ios', v: '1.20.0', l: 'it', b: '0' } },
    // u4: active 20 days ago -> counts in MAU only
    { name: 'u:' + olderMau + ':dddd4444dddd4444', metadata: { p: 'web', v: '1.19.0', l: 'it', b: '30+' } }
  ]);

  var env = {
    STATS_KV: kv,
    STATS_SECRET: 'super-secret-stats',
    FEEDBACK_TELEGRAM_TOKEN: 'bot-tok',
    FEEDBACK_TELEGRAM_CHAT_ID: 'chat-42'
  };

  // Auth & setup checks
  assert.equal((await worker.fetch(new Request(PAGE + '/stats'), {})).status, 503);
  assert.equal((await worker.fetch(new Request(PAGE + '/stats'), env)).status, 401);
  assert.equal((await worker.fetch(new Request(PAGE + '/stats?key=wrong'), env)).status, 401);

  // JSON stats
  var res = await worker.fetch(new Request(PAGE + '/stats', { headers: { Authorization: 'Bearer super-secret-stats' } }), env);
  assert.equal(res.status, 200);
  var got = await res.json();
  assert.equal(got.ok, true);
  assert.equal(got.stats.dau, 1);
  assert.equal(got.stats.yesterday, 1);
  assert.equal(got.stats.wau, 2);
  assert.equal(got.stats.prevWau, 2);
  assert.equal(got.stats.returning7d, 1);
  assert.equal(got.stats.retention7dPct, 50);
  assert.equal(got.stats.mau, 4);
  assert.deepEqual(got.stats.platforms, { android: 1, web: 1, ios: 0 });
  assert.deepEqual(got.stats.versions, { '1.21.0': 2 });
  assert.deepEqual(got.stats.buckets, { '0': 0, '1-2': 1, '3-6': 0, '7-29': 1, '30+': 0 });

  // Text stats
  var txtRes = await worker.fetch(new Request(PAGE + '/stats?key=super-secret-stats&format=text'), env);
  assert.equal(txtRes.status, 200);
  assert.match(txtRes.headers.get('Content-Type'), /text\/plain/);
  var txtBody = await txtRes.text();
  assert.match(txtBody, /Oggi \(DAU\): 1 \| Ieri: 1/);
  assert.match(txtBody, /Retention 7g: 50% \(1\/2/);

  // Scheduled cron delivery via Telegram
  var sent = [];
  var realFetch = globalThis.fetch;
  globalThis.fetch = function (url, o) {
    sent.push({ url: url, body: JSON.parse(o.body) });
    return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve({ ok: true }); } });
  };
  try {
    var waited = null;
    await worker.scheduled(
      { scheduledTime: Date.parse(today + 'T20:00:00.000Z') },
      env,
      { waitUntil: function (p) { waited = p; } }
    );
    await waited;
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://api.telegram.org/botbot-tok/sendMessage');
    assert.equal(sent[0].body.chat_id, 'chat-42');
    assert.match(sent[0].body.text, /Ultimi 7g \(WAU\): 2 \| Ultimi 30g \(MAU\): 4/);
  } finally {
    globalThis.fetch = realFetch;
  }
});
