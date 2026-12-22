const CACHE = 'skinav-v5';
const LEAFLET = ['https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'];
const SHELL = ['./', 'index.html', 'routing.js', 'nav.js', 'plans.js', 'planner.js', 'manifest.json', 'icon.svg'];
const DATA = ['data/osm.json', 'data/status.json', 'data/plan.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(async c => {
  await c.addAll(SHELL);
  for (const u of LEAFLET) { try { await c.add(new Request(u, { mode: 'cors' })); } catch (err) {} }
  for (const u of DATA) { try { await c.add(u); } catch (err) {} }
}).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('skinav-v') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET') return;
  const mine = u.origin === location.origin, cdn = u.hostname === 'cdnjs.cloudflare.com';
  if (!mine && !cdn) return;                         // map tiles from USGS, Overpass: straight to network
  if (mine && u.pathname.includes('/tiles/')) {      // offline map: saved tiles first
    e.respondWith(caches.open('skinav-tiles').then(c => c.match(req, { ignoreSearch: true }).then(m => m || fetch(req))));
    return;
  }
  // App and data: network first so they stay fresh, cache when offline.
  e.respondWith(fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then(m => m || (mine && req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
