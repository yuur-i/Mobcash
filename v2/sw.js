/* Service worker : la page s'ouvre même sans réseau.
   Réseau d'abord pour les fichiers de l'application (toujours la dernière version), copie locale en secours.
   Les appels à Supabase ne passent jamais par ici. */
const CACHE = 'mobcash-v2-6';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', 'index.html', 'css/app.css?v=3', 'js/core.js?v=4', 'js/config.js?v=1', 'js/vendor/supabase.js?v=2.49.4', 'js/auth.js', 'js/i18n.js', 'js/lib.js', 'js/main.js', 'js/sheets/agent.js', 'js/sheets/cleanup.js', 'js/sheets/entry.js', 'js/sheets/extra.js', 'js/sheets/imports.js', 'js/sheets/links.js', 'js/sheets/ops.js', 'js/sheets/proofs.js', 'js/sheets/settings.js', 'js/sheets/site.js', 'js/sheets/treasury.js', 'js/state.js', 'js/store.js', 'js/ui.js', 'js/views/agents.js', 'js/views/caisse.js', 'js/views/home.js', 'js/views/plus.js', 'js/views/rapports.js', 'js/views/report.js', 'js/views/tournee.js']).catch(() => {}))); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const same = u.origin === location.origin, font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (!same && !font) return;
  e.respondWith(fetch(e.request, same ? { cache: 'no-cache' } : {}).then(r => {
    if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: false }).then(r => r || caches.match(e.request, { ignoreSearch: true }))));
});
