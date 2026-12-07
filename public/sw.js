// Offline support (spec, "App shell": installable, full-screen, landscape,
// offline). The build writes the list of every file of the game and a version
// into this file (vite.config.ts, `precacheServiceWorker`), so the whole game
// is cached on the first visit and runs with no connection after that.
//
// - Pages: network first (a new deploy shows up on the next launch when
//   online), falling back to the cached page offline or after 3 s.
// - Everything else: cache first; the build's files have hashed names.
// A new deploy changes this file, so the browser installs the new version,
// caches it in full, then drops the old cache.
const VERSION = 'dev';
const PRECACHE = [];
const CACHE = `magnus-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(['./', ...PRECACHE]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('magnus-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function fromNetwork(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fromNetwork(req, 3000)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put('./', copy));
          }
          return res;
        })
        .catch(() => caches.open(CACHE).then((c) => c.match('./', { ignoreVary: true }).then((r) => r || c.match('./index.html', { ignoreVary: true })))),
    );
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
