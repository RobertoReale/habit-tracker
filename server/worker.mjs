/**
 * Two small stateless functions behind the page on Cloudflare Workers:
 *   1. /access: renews the Google Drive access token the way Google recommends (uses GOOGLE_CLIENT_SECRET).
 *   2. /feedback: forwards optional in-app feedback and periodic helpfulness check-ins without keeping a database.
 *
 * Nothing about the user's days, habits, moods or notes ever passes through here.
 * It uses only what browsers and servers have in common, so it runs on Cloudflare Workers and in Node alike.
 * Environment: GOOGLE_CLIENT_SECRET, and optionally FEEDBACK_TELEGRAM_TOKEN + FEEDBACK_TELEGRAM_CHAT_ID,
 * FEEDBACK_RESEND_KEY + FEEDBACK_TO_EMAIL (plus optional FEEDBACK_FROM_EMAIL), or FEEDBACK_WEBHOOK_URL.
 */
const CLIENT_ID = '15902571684-vmlub443kshlu750oc2ud62a3r471lhe.apps.googleusercontent.com';
const PAGE = 'https://habit-tracker.habit-tracker-application.workers.dev';
const BACK = PAGE + '/google.html';
const GOOGLE = 'https://oauth2.googleapis.com/token';

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;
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

/** Best-effort per-isolate rate limiter by IP for /feedback. */
function checkRateLimit(ip, now) {
  if (!ip) return true;
  if (rateBuckets.size > 500) {
    for (const [k, list] of rateBuckets) {
      if (list.every((t) => now - t >= RATE_WINDOW_MS)) rateBuckets.delete(k);
    }
  }
  const recent = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    rateBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return true;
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
  const origin = request.headers.get('Origin');
  const client = request.headers.get('X-Tracker-Client');
  if (origin !== PAGE && !(!origin && client === 'android-app')) {
    return [403, { error: 'origin' }];
  }
  if (!checkRateLimit(request.headers.get('CF-Connecting-IP'), Date.now())) {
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
    let out = [405, { error: 'method' }];
    if (pathname === '/feedback') {
      if (request.method === 'POST') out = await handleFeedback(request, env || {});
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
};
