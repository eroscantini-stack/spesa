// Service worker generato da build.mjs: non modificare public/sw.js a mano.
// Strategia: l'app si apre SUBITO dalla cache (anche senza rete); gli aggiornamenti
// arrivano quando cambia questo file (nuova versione) e la pagina si ricarica da sola.
const CACHE = 'spesa-10c788267b';
const FILE = ["./","config.js","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","icons/icon.svg","index.html","js/chunk-752INDBD.js","js/main.js","js/store-NS4NDNEH.js","manifest.webmanifest","offerte.json","style.css"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((k) => Promise.all(k.filter((x) => x.startsWith('spesa-') && x !== CACHE).map((x) => caches.delete(x))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Le offerte Coop cambiano ogni settimana: prima la rete, la copia salvata solo se offline.
  if (url.pathname.endsWith('/offerte.json')) {
    e.respondWith(fetch(e.request).then((net) => {
      if (net.ok) caches.open(CACHE).then((c) => c.put(url.pathname, net.clone()));
      return net;
    }).catch(() => caches.match(url.pathname)));
    return;
  }
  // Le pagine (navigazione) usano sempre index.html dalla cache.
  const richiesta = e.request.mode === 'navigate' ? new URL('./', self.registration.scope).href : e.request;
  e.respondWith(
    caches.open(CACHE).then((c) => c.match(richiesta, { ignoreSearch: true }).then((r) => r || fetch(e.request).then((net) => {
      if (net.ok) c.put(e.request, net.clone());
      return net;
    })))
  );
});
