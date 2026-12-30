/**
 * Small stateless functions behind the page on Cloudflare Workers:
 *   1. /access: renews the Google Drive access token the way Google recommends (uses GOOGLE_CLIENT_SECRET).
 *   2. /feedback: forwards optional in-app feedback and periodic helpfulness check-ins without keeping a database.
 *   3. /ping: records anonymous daily usage counts (platform, version, lang, daysBucket) in Cloudflare KV (STATS_KV).
 *   4. /stats (+ scheduled Cron): computes DAU/WAU/MAU & 7-day retention and optionally forwards a summary via Telegram/Email/Webhook.
 *
 * Nothing about the user's days, habits, moods or notes ever passes through here.
 * It uses only what browsers and servers have in common, so it runs on Cloudflare Workers and in Node alike.
 * Environment: GOOGLE_CLIENT_SECRET, optional FEEDBACK_TELEGRAM_TOKEN + FEEDBACK_TELEGRAM_CHAT_ID,
 * FEEDBACK_RESEND_KEY + FEEDBACK_TO_EMAIL (+ FEEDBACK_FROM_EMAIL), FEEDBACK_WEBHOOK_URL,
 * optional STATS_KV (KV Namespace) and STATS_SECRET.
 */
const CLIENT_ID = '15902571684-vmlub443kshlu750oc2ud62a3r471lhe.apps.googleusercontent.com';
const PAGE = 'https://habit-tracker.habit-tracker-application.workers.dev';
const BACK = PAGE + '/google.html';
const GOOGLE = 'https://oauth2.googleapis.com/token';

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;
const PING_RATE_MAX = 15;
const PING_TTL_SECONDS = 65 * 86400;
const VALID_BUCKETS = ['0', '1-2', '3-6', '7-29', '30+'];
const rateBuckets = new Map();

const bytes = (text) => new TextEncoder().encode(text);

async function lockWith(secret) {
  const from = await crypto.subtle.importKey('raw', bytes(secret), 'HKDF', false, ['deriveKey']);
  const how = { name: 'HKDF', hash: 'SHA-256', salt: bytes('habit-tracker'), info: bytes('refresh token') };
  return crypto.subtle.deriveKey(how, from, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function lock(text, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockWith(secret), bytes(text)));
  return btoa(String.fromCharCode(...iv, ...body)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Throws if it was not locked here, or was changed. */
async function unlock(key, secret) {
  const all = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const how = { name: 'AES-GCM', iv: all.slice(0, 12) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(how, await lockWith(secret), all.slice(12)));
}

/** `error` is signin (the user has to sign in again), setup (this server is not ready) or google (try again). */
async function answer(ask, secret) {
  if (!secret) return [500, { error: 'setup' }];
  const fields = { client_id: CLIENT_ID, client_secret: secret };
  if (ask && typeof ask.code === 'string' && ask.code) {
    Object.assign(fields, { grant_type: 'authorization_code', code: ask.code, redirect_uri: BACK });
  } else if (ask && typeof ask.key === 'string' && ask.key) {
    try {
      Object.assign(fields, { grant_type: 'refresh_token', refresh_token: await unlock(ask.key, secret) });
    } catch (e) {
      return [400, { error: 'signin' }];
    }
  } else {
    return [400, { error: 'signin' }];
  }

  let status;
  let got;
  try {
    const res = await fetch(GOOGLE, { method: 'POST', body: new URLSearchParams(fields), signal: AbortSignal.timeout(8000) });
    status = res.status;
    got = await res.json();
  } catch (e) {
    return [502, { error: 'google' }];
  }
  if (status !== 200 || !got.access_token) {
    if (got.error === 'invalid_grant') return [400, { error: 'signin' }];
    return got.error === 'invalid_client' ? [500, { error: 'setup' }] : [502, { error: 'google' }];
  }
  const out = { access_token: got.access_token, expires_in: got.expires_in };
  if (got.refresh_token) out.key = await lock(got.refresh_token, secret);
  return [200, out];
}

/** Best-effort per-isolate rate limiter by IP. */
function checkRateLimit(bucketKey, now, max) {
  if (!bucketKey) return true;
  const limit = max || RATE_MAX;
  if (rateBuckets.size > 500) {
    for (const [k, list] of rateBuckets) {
      if (list.every((t) => now - t >= RATE_WINDOW_MS)) rateBuckets.delete(k);
    }
  }
  const recent = (rateBuckets.get(bucketKey) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= limit) {
    rateBuckets.set(bucketKey, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(bucketKey, recent);
  return true;
}

function isAllowedClient(request) {
  const origin = request.headers.get('Origin');
  const client = request.headers.get('X-Tracker-Client');
  return origin === PAGE || (!origin && client === 'android-app');
}

function utcDay(ms) {
  return new Date(ms === undefined ? Date.now() : ms).toISOString().slice(0, 10);
}

function shiftUtcDay(ymd, delta) {
  const parts = ymd.split('-').map(Number);
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta)).toISOString().slice(0, 10);
}

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ba = bytes(a);
  const bb = bytes(b);
  const len = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < len; i++) diff |= (ba[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}

function formatFeedbackText(clean) {
  const title = clean.kind === 'pulse'
    ? '[Habit Tracker · Pulse ' + clean.rating + '/5' + (clean.milestoneDays ? ' · Day ' + clean.milestoneDays : '') + ']'
    : '[Habit Tracker · ' + ({ idea: 'Idea', bug: 'Problem', other: 'Other' }[clean.category]) + ']';
  const meta = [clean.platform, clean.version ? 'v' + clean.version : '', clean.lang].filter(Boolean).join(' | ');
  const parts = [title];
  if (meta) parts.push(meta);
  if (clean.message) parts.push('', clean.message);
  if (clean.contact) parts.push('', 'Contact: ' + clean.contact);
  return { subject: title, text: parts.join('\n') };
}

async function deliverFeedback(formatted, env) {
  const tasks = [];
  if (env.FEEDBACK_TELEGRAM_TOKEN && env.FEEDBACK_TELEGRAM_CHAT_ID) {
    tasks.push(fetch('https://api.telegram.org/bot' + env.FEEDBACK_TELEGRAM_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.FEEDBACK_TELEGRAM_CHAT_ID, text: formatted.text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000)
    }));
  }
  if (env.FEEDBACK_RESEND_KEY && env.FEEDBACK_TO_EMAIL) {
    tasks.push(fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.FEEDBACK_RESEND_KEY },
      body: JSON.stringify({
        from: env.FEEDBACK_FROM_EMAIL || 'Habit Tracker <onboarding@resend.dev>',
        to: [env.FEEDBACK_TO_EMAIL],
        subject: formatted.subject,
        text: formatted.text
      }),
      signal: AbortSignal.timeout(8000)
    }));
  }
  if (env.FEEDBACK_WEBHOOK_URL) {
    tasks.push(fetch(env.FEEDBACK_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: formatted.text, text: formatted.text }),
      signal: AbortSignal.timeout(8000)
    }));
  }
  if (tasks.length === 0) return [503, { error: 'setup' }];
  const settled = await Promise.allSettled(tasks);
  const ok = settled.some((r) => r.status === 'fulfilled' && r.value && r.value.ok);
  return ok ? [200, { ok: true }] : [502, { error: 'delivery' }];
}

async function handleFeedback(request, env) {
  if (!isAllowedClient(request)) {
    return [403, { error: 'origin' }];
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (!checkRateLimit(ip ? 'fb:' + ip : '', Date.now(), RATE_MAX)) {
    return [429, { error: 'rate' }];
  }
  const ask = await read(request).catch(() => null);
  if (!ask || typeof ask !== 'object' || Array.isArray(ask)) return [400, { error: 'invalid' }];
  if (ask.website && String(ask.website).trim() !== '') return [200, { ok: true }];

  const kind = ask.kind === 'pulse' ? 'pulse' : 'feedback';
  const message = typeof ask.message === 'string' ? ask.message.trim() : '';
  const contact = typeof ask.contact === 'string' ? ask.contact.trim() : '';
  if (message.length > 2000 || contact.length > 200) return [400, { error: 'length' }];

  const clean = {
    kind,
    category: ['idea', 'bug', 'other'].includes(ask.category) ? ask.category : 'other',
    rating: null,
    milestoneDays: null,
    message,
    contact,
    platform: ['web', 'android', 'ios'].includes(ask.platform) ? ask.platform : 'web',
    version: typeof ask.version === 'string' && /^[\d.a-z-]{1,24}$/i.test(ask.version) ? ask.version : '',
    lang: ['it', 'en'].includes(ask.lang) ? ask.lang : ''
  };

  if (kind === 'feedback') {
    if (clean.message.length < 3) return [400, { error: 'empty' }];
  } else {
    const rating = Number(ask.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return [400, { error: 'rating' }];
    clean.rating = rating;
    const ms = Number(ask.milestoneDays);
    if (Number.isInteger(ms) && ms > 0 && ms <= 10000) clean.milestoneDays = ms;
  }

  return deliverFeedback(formatFeedbackText(clean), env || {});
}

async function handlePing(request, env, nowMs) {
  if (!isAllowedClient(request)) {
    return [403, { error: 'origin' }];
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (!checkRateLimit(ip ? 'ping:' + ip : '', Date.now(), PING_RATE_MAX)) {
    return [429, { error: 'rate' }];
  }
  const ask = await read(request).catch(() => null);
  if (!ask || typeof ask !== 'object' || Array.isArray(ask)) return [400, { error: 'invalid' }];

  const anonId = typeof ask.anonId === 'string' && /^[a-f0-9]{8,32}$/i.test(ask.anonId) ? ask.anonId.toLowerCase() : '';
  const platform = ['web', 'android', 'ios'].includes(ask.platform) ? ask.platform : '';
  if (!anonId || !platform) return [400, { error: 'invalid' }];

  const version = typeof ask.version === 'string' && /^[\d.a-z-]{1,24}$/i.test(ask.version) ? ask.version : '';
  const lang = ['it', 'en'].includes(ask.lang) ? ask.lang : '';
  const daysBucket = VALID_BUCKETS.includes(ask.daysBucket) ? ask.daysBucket : '0';

  if (!env || !env.STATS_KV || typeof env.STATS_KV.put !== 'function') {
    return [503, { error: 'setup' }];
  }

  const day = utcDay(nowMs);
  await env.STATS_KV.put('u:' + day + ':' + anonId, '1', {
    expirationTtl: PING_TTL_SECONDS,
    metadata: { p: platform, v: version, l: lang, b: daysBucket }
  });
  return [200, { ok: true }];
}

async function computeUsageStats(kv, todayUtc) {
  const yesterdayUtc = shiftUtcDay(todayUtc, -1);
  const wauStart = shiftUtcDay(todayUtc, -6);
  const prevWauStart = shiftUtcDay(todayUtc, -13);
  const prevWauEnd = shiftUtcDay(todayUtc, -7);
  const mauStart = shiftUtcDay(todayUtc, -29);

  const byDay = new Map();
  const wauLatest = new Map();
  const prevWauSet = new Set();
  const mauSet = new Set();

  let cursor;
  for (let page = 0; page < 50; page++) {
    const listed = await kv.list(cursor ? { prefix: 'u:', cursor } : { prefix: 'u:' });
    for (const entry of listed.keys || []) {
      const m = /^u:(\d{4}-\d{2}-\d{2}):([a-f0-9]{8,32})$/i.exec(entry.name || '');
      if (!m) continue;
      const day = m[1];
      const id = m[2].toLowerCase();
      if (day > todayUtc) continue;
      if (!byDay.has(day)) byDay.set(day, new Set());
      byDay.get(day).add(id);

      if (day >= wauStart && day <= todayUtc) {
        const prev = wauLatest.get(id);
        if (!prev || day >= prev.day) wauLatest.set(id, { day, meta: entry.metadata || {} });
      } else if (day >= prevWauStart && day <= prevWauEnd) {
        prevWauSet.add(id);
      }
      if (day >= mauStart && day <= todayUtc) mauSet.add(id);
    }
    if (listed.list_complete || !listed.cursor) break;
    cursor = listed.cursor;
  }

  let returning7d = 0;
  for (const id of prevWauSet) {
    if (wauLatest.has(id)) returning7d++;
  }

  const platforms = { android: 0, web: 0, ios: 0 };
  const versions = {};
  const langs = { it: 0, en: 0 };
  const buckets = { '0': 0, '1-2': 0, '3-6': 0, '7-29': 0, '30+': 0 };

  for (const { meta } of wauLatest.values()) {
    if (meta.p && Object.prototype.hasOwnProperty.call(platforms, meta.p)) platforms[meta.p]++;
    if (meta.v) versions[meta.v] = (versions[meta.v] || 0) + 1;
    if (meta.l && Object.prototype.hasOwnProperty.call(langs, meta.l)) langs[meta.l]++;
    const b = VALID_BUCKETS.includes(meta.b) ? meta.b : '0';
    buckets[b]++;
  }

  const last7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = shiftUtcDay(todayUtc, -i);
    last7Days.push({ date: d, count: byDay.has(d) ? byDay.get(d).size : 0 });
  }

  return {
    asOf: todayUtc,
    dau: byDay.has(todayUtc) ? byDay.get(todayUtc).size : 0,
    yesterday: byDay.has(yesterdayUtc) ? byDay.get(yesterdayUtc).size : 0,
    wau: wauLatest.size,
    prevWau: prevWauSet.size,
    returning7d,
    retention7dPct: prevWauSet.size > 0 ? Math.round((returning7d / prevWauSet.size) * 100) : null,
    mau: mauSet.size,
    platforms,
    versions,
    langs,
    buckets,
    last7Days
  };
}

function formatStatsReport(stats) {
  const subject = '[Habit Tracker · Stats · ' + stats.asOf + ']';
  const retLine = stats.retention7dPct === null
    ? 'Retention 7g: — (nessun dato settimana prima)'
    : 'Retention 7g: ' + stats.retention7dPct + '% (' + stats.returning7d + '/' + stats.prevWau + ' tornati dalla settimana prima)';
  const verEntries = Object.entries(stats.versions).sort((a, b) => b[1] - a[1]);
  const verText = verEntries.length > 0 ? verEntries.map(([v, n]) => 'v' + v + ': ' + n).join(' · ') : '—';
  const platText = ['android', 'web', 'ios'].map((p) => p + ' ' + (stats.platforms[p] || 0)).join(' · ');
  const bucketText = VALID_BUCKETS.map((b) => b + ': ' + (stats.buckets[b] || 0)).join(' · ');
  const langText = ['it', 'en'].map((l) => l + ' ' + (stats.langs[l] || 0)).join(' · ');
  const trendText = stats.last7Days.map((d) => d.date.slice(8) + ':' + d.count).join(' · ');

  const lines = [
    subject,
    'Oggi (DAU): ' + stats.dau + ' | Ieri: ' + stats.yesterday,
    'Ultimi 7g (WAU): ' + stats.wau + ' | Ultimi 30g (MAU): ' + stats.mau,
    retLine,
    '',
    'Piattaforme (7g): ' + platText,
    'Giorni compilati (7g): ' + bucketText,
    'Versioni (7g): ' + verText,
    'Lingue (7g): ' + langText,
    'Ultimi 7 giorni: ' + trendText
  ];
  return { subject, text: lines.join('\n') };
}

async function handleStats(request, env, nowMs) {
  if (!env || !env.STATS_SECRET || !env.STATS_KV || typeof env.STATS_KV.list !== 'function') {
    return { status: 503, body: { error: 'setup' } };
  }
  const url = new URL(request.url);
  const auth = request.headers.get('Authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const given = bearer || url.searchParams.get('key') || '';
  if (!sameSecret(given, env.STATS_SECRET)) {
    return { status: 401, body: { error: 'unauthorized' } };
  }
  const stats = await computeUsageStats(env.STATS_KV, utcDay(nowMs));
  const report = formatStatsReport(stats);
  let delivered = null;
  if (request.method === 'POST' || url.searchParams.get('notify') === '1') {
    const res = await deliverFeedback(report, env);
    delivered = res[0] === 200;
  }
  if (url.searchParams.get('format') === 'text') {
    return { status: 200, text: report.text + '\n' };
  }
  return { status: 200, body: Object.assign({ ok: true, stats, text: report.text }, delivered !== null ? { delivered } : {}) };
}

/** Throws if it is too long or not JSON. */
async function read(request) {
  if (Number(request.headers.get('Content-Length')) > 10000) throw new Error('too long');
  const text = await request.text();
  if (text.length > 10000) throw new Error('too long');
  return JSON.parse(text);
}

export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/stats') {
      if (request.method !== 'GET' && request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'method' }), {
          status: 405,
          headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' }
        });
      }
      const res = await handleStats(request, env || {});
      return new Response(res.text !== undefined ? res.text : JSON.stringify(res.body), {
        status: res.status,
        headers: {
          'Cache-Control': 'no-store',
          'Content-Type': (res.text !== undefined ? 'text/plain' : 'application/json') + '; charset=utf-8'
        }
      });
    }
    let out = [405, { error: 'method' }];
    if (pathname === '/feedback') {
      if (request.method === 'POST') out = await handleFeedback(request, env || {});
    } else if (pathname === '/ping') {
      if (request.method === 'POST') out = await handlePing(request, env || {});
    } else if (request.method === 'POST' && request.headers.get('Origin') !== PAGE) {
      out = [403, { error: 'origin' }];
    } else if (request.method === 'POST') {
      // What cannot be read is answered as an empty question.
      out = await answer(await read(request).catch(() => null), (env || {}).GOOGLE_CLIENT_SECRET);
    }
    return new Response(JSON.stringify(out[1]), {
      status: out[0],
      headers: {
        'Access-Control-Allow-Origin': PAGE,
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        Vary: 'Origin',
      },
    });
  },

  async scheduled(event, env, ctx) {
    if (!env || !env.STATS_KV || typeof env.STATS_KV.list !== 'function') return;
    const job = (async () => {
      const stats = await computeUsageStats(env.STATS_KV, utcDay(event && event.scheduledTime ? event.scheduledTime : Date.now()));
      await deliverFeedback(formatStatsReport(stats), env);
    })();
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
    else await job;
  },
};
