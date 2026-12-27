/**
 * The access to Google for the page in the browser, renewed the way Google recommends: it needs a secret, which
 * cannot be in a page that everybody can read. One function, no database, nothing kept or logged.
 *
 *   { code }  what Google gave the page after the sign-in → { access_token, expires_in, key }
 *   { key }   → { access_token, expires_in }
 *
 * `key` is the lasting permission of Google, locked with the secret of this server: it stays in the browser of the
 * user and is of no use anywhere else. The days never pass through here.
 *
 * It uses only what browsers and servers have in common, so it runs on Cloudflare Workers and in Node alike.
 * There it also stands behind the page itself: what is not one of its files (wrangler.jsonc) arrives here, such as /access.
 * Environment: GOOGLE_CLIENT_SECRET. How to put it online: README.md in this folder.
 */
const CLIENT_ID = '15902571684-vmlub443kshlu750oc2ud62a3r471lhe.apps.googleusercontent.com';
const PAGE = 'https://habit-tracker.habit-tracker-application.workers.dev';
const BACK = PAGE + '/google.html';
const GOOGLE = 'https://oauth2.googleapis.com/token';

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

/** Throws if it is too long or not JSON. */
async function read(request) {
  if (Number(request.headers.get('Content-Length')) > 10000) throw new Error('too long');
  const text = await request.text();
  if (text.length > 10000) throw new Error('too long');
  return JSON.parse(text);
}

export default {
  async fetch(request, env) {
    let out = [405, { error: 'method' }];
    if (request.method === 'POST' && request.headers.get('Origin') !== PAGE) {
      out = [403, { error: 'origin' }];
    } else if (request.method === 'POST') {
      // What cannot be read is answered as an empty question.
      out = await answer(await read(request).catch(() => null), env.GOOGLE_CLIENT_SECRET);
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
