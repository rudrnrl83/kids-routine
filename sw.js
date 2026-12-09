// 오프라인용 서비스 워커: 네트워크 먼저(늘 새 파일), 안 되면 캐시.
const CACHE = 'routine-v10';
const FILES = ['./', './index.html', './style.css', './app.js', './logic.js', './sound.js', './voice.js', './audio-clean.js', './tour.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png',
  './fonts/Jua-Regular.ttf', './LICENSES/Jua-OFL.txt', './LICENSES/noto-animated-emoji-CC-BY-4.0.txt',
  './emoji/1f305.avif', './emoji/1f308.avif', './emoji/1f31f.avif', './emoji/1f34e.avif', './emoji/1f353.avif', './emoji/1f369.avif', './emoji/1f381.avif', './emoji/1f388.avif', './emoji/1f389.avif', './emoji/1f3c1.avif', './emoji/1f3e0.avif', './emoji/1f419.avif', './emoji/1f41e.avif', './emoji/1f41f.avif', './emoji/1f425.avif', './emoji/1f427.avif', './emoji/1f433.avif', './emoji/1f438.avif', './emoji/1f43b.avif', './emoji/1f43c.avif', './emoji/1f44d.avif', './emoji/1f45f.avif', './emoji/1f4a7.avif', './emoji/1f600.avif', './emoji/1f634.avif', './emoji/1f680.avif', './emoji/1f682.avif', './emoji/1f981.avif', './emoji/1f984.avif', './emoji/1f98a.avif', './emoji/1f98b.avif', './emoji/1f996.avif', './emoji/1f9e6.avif', './emoji/2728.avif', './emoji/2b50.avif'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) =>
    fetch(e.request)
      .then((res) => { if (res.ok) c.put(e.request, res.clone()); return res; })
      .catch(() => c.match(e.request, { ignoreSearch: true }).then((hit) => hit || Response.error()))));
});
