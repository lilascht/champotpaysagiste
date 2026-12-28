// Keeps /factures/ working offline. The saved copy opens at once, then it is refreshed for the next visit.
const CACHE = 'factures';
const PAGE = '/factures/';
const FIXED = ['/factures.webmanifest', '/favicon.png', '/apple-touch-icon.png', '/factures-192.png', '/factures-512.png'];

async function refresh() {
  const page = await fetch(PAGE, { cache: 'no-cache' });
  if (!page.ok) throw new Error(`${PAGE} ${page.status}`);
  const html = await page.clone().text();
  const files = [...new Set([...FIXED, ...(html.match(/\/_astro\/[\w.\/-]+/g) ?? [])])];
  const cache = await caches.open(CACHE);
  const saved = (await cache.keys()).map((request) => new URL(request.url).pathname);
  // The page is saved last, once every file it needs is there.
  await cache.addAll(files.filter((file) => !saved.includes(file)));
  await cache.put(PAGE, page);
  await Promise.all(saved.filter((path) => path !== PAGE && !files.includes(path)).map((path) => cache.delete(path)));
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(refresh());
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.match(PAGE).then((saved) => saved ?? fetch(request)));
    event.waitUntil(refresh().catch(() => {}));
  } else {
    event.respondWith(caches.match(url.pathname).then((saved) => saved ?? fetch(request)));
  }
});
