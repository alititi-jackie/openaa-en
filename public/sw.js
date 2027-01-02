/* EN offline learning: network-first for pages/index/code, refresh other cached assets. */
var CACHE = 'openaa-en-v2';
var PREFIX = 'openaa-en-';
var STATIC_RE = /\.(?:css|js|png|jpg|jpeg|gif|webp|svg|ico|json|woff2?)$/;
var INDEX_RE = /^\/search-index\.(?:words|phrases|scenes)\.json$/;

self.addEventListener('install', function (e) { e.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k.startsWith(PREFIX) && k !== CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function cached(cache, req) {
  if (!cache) return Promise.resolve(undefined);
  return cache.match(req).then(function (hit) {
    return hit || (req.mode === 'navigate' ? cache.match(req, { ignoreSearch: true }) : undefined);
  }).catch(function () { return undefined; });
}
async function fetchAndCache(cache, req) {
  var res = await fetch(req);
  if (cache && res.ok) {
    try { await cache.put(req, res.clone()); } catch (e) { /* network response still usable */ }
  }
  return res;
}
function unavailable(req, path) {
  if (req.mode === 'navigate') {
    return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>暂时离线｜OpenAA 英语</title><main><h1>暂时离线</h1><p>这页还没有缓存，请联网后重试。</p><p><a href="/">返回英语首页</a></p></main></html>', {
      status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
  if (INDEX_RE.test(path)) return new Response('{"error":"offline"}', {
    status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
  return Response.error();
}
async function networkFirst(cache, req, path) {
  try {
    var res = await fetchAndCache(cache, req);
    if (res.status < 500) return res;
    return await cached(cache, req) || res;
  } catch (e) { return await cached(cache, req) || unavailable(req, path); }
}
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  var path = url.pathname;
  var cache = caches.open(CACHE).catch(function () { return null; });
  if (req.mode === 'navigate' || INDEX_RE.test(path) || /\.(?:js|css)$/.test(path) || !STATIC_RE.test(path)) {
    e.respondWith(cache.then(function (c) { return networkFirst(c, req, path); }));
    return;
  }
  var network = cache.then(function (c) { return fetchAndCache(c, req); }).catch(function () { return null; });
  e.waitUntil(network.then(function () {}));
  e.respondWith(cache.then(function (c) { return cached(c, req); }).then(function (hit) {
    return hit || network.then(function (res) { return res || unavailable(req, path); });
  }));
});
