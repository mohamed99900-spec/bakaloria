const VER = 'bk7';
const SHELL = VER + '-shell', PAGES = VER + '-pages', DATA = VER + '-data';
const SHELL_URLS = ['/vendor/app/', '/app.css', '/vendor/app.js', '/manifest.json', '/data/curriculum.json'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    for (const u of SHELL_URLS) {
      try { await c.add(new Request(u, { cache: 'reload' })); } catch (err) { }
    }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    for (const k of ks) if (k.indexOf(VER + '-') !== 0) { try { await caches.delete(k); } catch (err) { } }
    await self.clients.claim();
  })());
});

async function cacheFirst(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok && res.type !== 'opaque') { try { await c.put(req, res.clone()); } catch (err) { } }
  return res;
}

async function netFirst(req, name) {
  const c = await caches.open(name);
  try {
    const res = await fetch(req);
    if (res && res.ok) { try { await c.put(req, res.clone()); } catch (err) { } }
    return res;
  } catch (err) {
    const hit = await c.match(req);
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await c.match('/vendor/app/');
      if (shell) return shell;
    }
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  if (p === '/_adm' || p.indexOf('/_adm/') === 0) return;
  if (p.indexOf('/api/') === 0) return;
  if (/\.(jpg|jpeg|png|webp|gif)$/i.test(p)) { e.respondWith(cacheFirst(req, PAGES)); return; }
  if (p.indexOf('/data/') === 0) { e.respondWith(netFirst(req, DATA)); return; }
  if (p === '/vendor/app.js' || p === '/app.css') { e.respondWith(netFirst(req, SHELL)); return; }
  if (/\.(js|css|woff2|woff|ttf)$/i.test(p)) { e.respondWith(cacheFirst(req, SHELL)); return; }
  if (req.mode === 'navigate') { e.respondWith(netFirst(req, SHELL)); return; }
});

async function stats() {
  let n = 0, bytes = 0;
  const ks = await caches.keys();
  for (const k of ks) {
    if (k.indexOf(VER + '-') !== 0) continue;
    const c = await caches.open(k);
    const rs = await c.keys();
    n += rs.length;
    for (const r of rs) {
      let res = null;
      try { res = await c.match(r); } catch (err) { }
      if (!res) continue;
      const cl = Number(res.headers.get('content-length') || 0);
      if (cl) { bytes += cl; continue; }
      try { bytes += (await res.clone().blob()).size; } catch (err) { }
    }
  }
  return { n, bytes };
}

async function prefetch(urls, key, src) {
  const cp = await caches.open(PAGES), cd = await caches.open(DATA);
  const q = urls.slice(), seen = new Set(urls);
  let done = 0;
  while (done < q.length) {
    const u = q[done];
    try {
      const res = await fetch(new Request(u, { cache: 'no-store' }));
      if (res && res.ok) {
        const isImg = /\.(jpg|jpeg|png|webp)$/i.test(u);
        await (isImg ? cp : cd).put(u, res.clone());
        if (!isImg && u.indexOf('/data/study/') === 0) {
          try {
            const j = await res.clone().json();
            (j.pages || []).forEach(p => { if (p && !seen.has(p)) { seen.add(p); q.push(p); } });
          } catch (err) { }
        }
      }
    } catch (err) { }
    done++;
    if (done % 5 === 0) { try { src && src.postMessage({ type: 'prefetch', key, done, total: q.length }); } catch (err) { } }
  }
  try { src && src.postMessage({ type: 'prefetch', key, done, total: q.length, finished: true }); } catch (err) { }
}

self.addEventListener('message', e => {
  const d = e.data || {};
  const src = e.source;
  if (d.type === 'prefetch') { e.waitUntil(prefetch(d.urls || [], d.key || '', src)); return; }
  if (d.type === 'stats') {
    e.waitUntil(stats().then(s => { try { src && src.postMessage({ type: 'stats', n: s.n, bytes: s.bytes }); } catch (err) { } }));
  } else if (d.type === 'clear') {
    e.waitUntil((async () => {
      const ks = await caches.keys();
      let n = 0;
      for (const k of ks) {
        if (k.indexOf(VER + '-') !== 0) continue;
        try {
          const c = await caches.open(k);
          n += (await c.keys()).length;
          await caches.delete(k);
        } catch (err) { }
      }
      try { src && src.postMessage({ type: 'cleared', n }); } catch (err) { }
    })());
  }
});
