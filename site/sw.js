/**
 * Lets the page open without a network. It keeps the last page seen, and nothing else: the days are in the storage of
 * the browser, and everything that is not the page goes through as if this file were not here.
 *
 * The network always comes first, so a new version is there as soon as it is published. The page kept is used when
 * there is no network, or when it does not answer for a while.
 */
'use strict';

const CACHE = 'habit-tracker-page';
const PAGE = self.registration.scope;
const PATIENCE_MS = 4000;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(PAGE)));
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const address = event.request.url.split(/[?#]/)[0];
  if (event.request.mode !== 'navigate' || (address !== PAGE && address !== PAGE + 'index.html')) return;
  event.respondWith(openPage(event));
});

async function openPage(event) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(PAGE);
  const fresh = fetch(event.request).then(async (answer) => {
    if (answer.ok && !answer.redirected) await cache.put(PAGE, answer.clone());
    return answer.status >= 500 && kept ? kept : answer;
  });
  if (!kept) return fresh;
  event.waitUntil(fresh.catch(() => {})); // it may arrive late: good for the next time
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS, kept));
  return Promise.race([fresh.catch(() => kept), late]);
}
