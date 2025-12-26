const CACHE_NAME = 'medsales-cache-v1';
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k=>k!==CACHE_NAME).map(k=>caches.delete(k))))
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  e.respondWith(
    caches.match(req).then(res => res || fetch(req).then(r => {
      // Cache same-origin GET requests
      if(req.method==='GET' && req.url.startsWith(self.location.origin)){
        const clone = r.clone(); caches.open(CACHE_NAME).then(c=>c.put(req, clone));
      }
      return r;
    }).catch(()=>caches.match('./index.html')))
  );
});
