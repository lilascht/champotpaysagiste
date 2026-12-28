// Keeps a page such as /factures/ working offline. Each page registers this file with its own scope.
// The saved copy opens at once, then it is refreshed, and open pages are told when there is a new version.
const CACHE = new URL(self.registration.scope).pathname.replaceAll('/', '');
const PAGE = `/${CACHE}/`;
const FIXED = ['/factures.webmanifest', '/favicon.png', '/apple-touch-icon.png', '/factures-192.png', '/factures-512.png'];

async function download(openingId) {
  const page = await fetch(PAGE, { cache: 'no-cache' });
  if (!page.ok) throw new Error(`${PAGE} ${page.status}`);
  const html = await page.clone().text();
  const built = [...new Set(html.match(/\/_astro\/[\w.\/-]+/g) ?? [])];
  const cache = await caches.open(CACHE);
  const before = await (await cache.match(PAGE))?.text();
  const saved = (await cache.keys()).map((request) => new URL(request.url).pathname);
  // Built files change name with their content, the fixed ones do not. The page is saved last, once every file it needs is there.
  await cache.addAll([
    ...built.filter((file) => !saved.includes(file)),
    ...FIXED.map((file) => new Request(file, { cache: 'no-cache' })),
  ]);
  await cache.put(PAGE, page);
  if (before === undefined || before === html) return;

  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // The page being opened may not be in that list yet.
  const opening = openingId && (await self.clients.get(openingId));
  if (opening && !open.some((client) => client.id === opening.id)) open.push(opening);
  open.filter((client) => new URL(client.url).pathname.replaceAll('/', '') === CACHE).forEach((client) => client.postMessage('updated'));
}

let running;
const refresh = (openingId) => (running ??= download(openingId).finally(() => (running = undefined)));

// Files of older versions stay until the next start, because an open page may still need them.
async function clean() {
  const cache = await caches.open(CACHE);
  const html = await (await cache.match(PAGE))?.text();
  if (!html) return;
  const old = (await cache.keys()).filter(({ url }) => {
    const { pathname } = new URL(url);
    return pathname.startsWith('/_astro/') && !html.includes(pathname);
  });
  await Promise.all(old.map((request) => cache.delete(request)));
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(refresh());
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => {
  if (event.data === 'check') event.waitUntil(refresh().catch(() => {}));
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(PAGE)).then((saved) => saved ?? fetch(request)));
    event.waitUntil(clean().then(() => refresh(event.resultingClientId)).catch(() => {}));
  } else {
    event.respondWith(caches.match(url.pathname).then((saved) => saved ?? fetch(request)));
  }
});
