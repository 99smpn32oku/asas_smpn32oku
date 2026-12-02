// Naikkan angka versi ini setiap kali Anda mengunggah perubahan ke GitHub Pages
const CACHE_NAME = 'cbt-smp-v6';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './config.js',
  './manifest.json',
  'https://cdn.tailwindcss.com',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // cache:'reload' = abaikan cache HTTP GitHub Pages agar yang tersimpan versi terbaru
      return Promise.all(ASSETS_TO_CACHE.map((url) =>
        fetch(new Request(url, { cache: 'reload' }))
          .then((resp) => { if (resp && (resp.ok || resp.type === 'opaque')) return cache.put(url, resp); })
          .catch(() => {})
      ));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Hanya intercept GET http/https dan lewati request API Google Apps Script
  if (req.method !== 'GET') return;
  if (!req.url.startsWith('http')) return;
  if (req.url.includes('script.google.com') || req.url.includes('script.googleusercontent.com')) return;

  const sameOrigin = new URL(req.url).origin === self.location.origin;

  // Halaman & berkas aplikasi sendiri: NETWORK-FIRST (agar update dari GitHub langsung terpakai),
  // jatuh ke cache hanya saat offline / sinyal hilang.
  if (sameOrigin) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).then((networkResponse) => {
        const halamanSensitif = /\/(admin|guru)(\.html)?(\?|#|$)/.test(req.url);
        if (networkResponse && networkResponse.ok && !halamanSensitif) {
          const salinan = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, salinan)).catch(() => {});
        }
        return networkResponse;
      }).catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === 'navigate') return caches.match('./index.html');
        })
      )
    );
    return;
  }

  // Pustaka CDN (Tailwind, FontAwesome): CACHE-FIRST agar hemat kuota
  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req))
  );
});
