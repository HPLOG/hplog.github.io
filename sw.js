// Vault V2 service worker: serves the app shell from a hash-pinned cache so the page opens offline.
// Built by tools/build-sw.mjs, which writes the SHA-256 of the released index.html into INDEX_SHA256.
// Rules: same-origin GET for an exact allowlist only; everything else is left to the browser (no respondWith).
// No script imports, no cross-origin fetch, no skipWaiting unless the page asks for it after locking the vault.
'use strict';

const PREFIX = 'vault-v2-a7f3c91e-';
const INDEX_SHA256 = '0a99fae24825e250d0b4e59c10ba073d9d2c4ff9241a072b1b7d09255a217462';
const CACHE_NAME = PREFIX + INDEX_SHA256.slice(0, 12);
const INDEX_PATH = '/index.html';
const ALLOWLIST = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png'];
const PRECACHE = ['/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png'];

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Fails the install unless /index.html is exactly the build this worker was made for (a half-uploaded release never installs). */
async function install() {
  const page = await fetch(INDEX_PATH, { cache: 'reload' });
  if (!page.ok) throw new Error('index.html status ' + page.status);
  const digest = toHex(await crypto.subtle.digest('SHA-256', await page.clone().arrayBuffer()));
  if (digest !== INDEX_SHA256) throw new Error('index.html does not match this worker');
  const cache = await caches.open(CACHE_NAME);
  await cache.put(INDEX_PATH, page);
  for (const path of PRECACHE) {
    if (path === INDEX_PATH) continue;
    const res = await fetch(path, { cache: 'reload' });
    if (!res.ok) throw new Error(path + ' status ' + res.status);
    await cache.put(path, res);
  }
}

/** Removes only the caches this app created, then takes over the open pages. */
async function activate() {
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== CACHE_NAME) await caches.delete(name);
  }
  await self.clients.claim();
}

async function answer(request, pathname) {
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(pathname === '/' ? INDEX_PATH : pathname);
  return hit || fetch(request);
}

self.addEventListener('install', (event) => {
  event.waitUntil(install());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(activate());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!ALLOWLIST.includes(url.pathname)) return;
  event.respondWith(answer(request, url.pathname));
});

// The page asks for the switch only after it locked the vault; a new version never takes over by itself.
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
  // Informational (About card): the page asks which index.html this worker pinned; the answer goes back on the page's own port.
  else if (event.data === 'indexSha256' && event.ports && event.ports[0]) event.ports[0].postMessage(INDEX_SHA256);
});
