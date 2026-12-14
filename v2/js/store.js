/* Stockage : Supabase (en ligne), base de l'artefact Claude, ou navigateur (local).
   Mêmes collections et même format que la version précédente : agents, dep, pay, ver, own. */
import { X } from './state.js';
import { note, toast, setSync } from './ui.js';

function showQueue(n) { const e = document.getElementById('queue'); if (!e) return; e.textContent = n ? n + ' saisie(s) en attente d’envoi (hors ligne)' : ''; e.hidden = !n; }

function deep(a, b) { const o = Object.assign({}, a); for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? deep(o[k] || {}, b[k]) : b[k]; return o; }

export function mkLocal() {
  const K = 'mobcash-agents-v1'; let data = {}; const subs = {};
  try { data = JSON.parse(localStorage.getItem(K)) || {}; } catch (e) {}
  const save = () => { try { localStorage.setItem(K, JSON.stringify(data)); } catch (e) {} };
  const fire = c => subs[c] && subs[c](data[c] || {});
  return {
    sub(c, cb) { subs[c] = cb; cb(data[c] || {}); },
    async merge(c, id, patch) { data[c] = data[c] || {}; data[c][id] = deep(data[c][id] || {}, patch); save(); fire(c); },
    async put(c, id, doc) { data[c] = data[c] || {}; data[c][id] = doc; save(); fire(c); }
  };
}

export function mkRemote(db) {
  const cache = {};
  return {
    sub(c, cb) {
      cache[c] = {};
      db.collection(c).onSnapshot(s => { const o = {}; s.docs.forEach(d => { o[d.id] = d.data(); }); cache[c] = o; cb(o, s.metadata && s.metadata.fromCache); },
        e => note(e && e.code === 'revoked' ? 'Accès aux données interrompu. Rouvrez la page.' : 'Lecture des données impossible pour le moment.'));
    },
    async merge(c, id, patch) {
      const ref = db.doc(c + '/' + id);
      if (cache[c] && cache[c][id]) { try { await ref.update(patch); return; } catch (e) { if (e.code !== 'invalid_argument') throw e; } }
      const s = await ref.get();
      if (s.exists) await ref.update(patch); else await ref.set(patch);
    },
    async put(c, id, doc) { await db.doc(c + '/' + id).set(doc); }
  };
}

/* Supabase : table docs (coll, id, data, updated_at), écritures par les fonctions merge_doc et put_doc. */
export function mkSupa() {
  const sb = X.sb, cache = {}, subs = {}; let last = '', loaded = false, busy = false;
  const fire = c => subs[c] && subs[c](cache[c] || {});
  const take = rows => { const ch = {}; rows.forEach(r => { if (!r || !r.coll) return; (cache[r.coll] = cache[r.coll] || {})[r.id] = r.data || {}; ch[r.coll] = 1; if (r.updated_at && r.updated_at > last) last = r.updated_at; }); return ch; };
  /* File hors ligne : une saisie faite sans réseau est gardée sur le téléphone puis envoyée au retour du réseau.
     merge_doc est une fusion : renvoyer deux fois la même saisie ne crée pas de doublon. */
  const QK = 'mobcash-queue';
  const qGet = () => { try { return JSON.parse(localStorage.getItem(QK)) || []; } catch (e) { return []; } };
  const qSet = q => { try { if (q.length) localStorage.setItem(QK, JSON.stringify(q)); else localStorage.removeItem(QK); } catch (e) {} showQueue(q.length); };
  const offline = e => !navigator.onLine || /fetch|network|load failed|timeout/i.test(String((e && (e.message || e.details)) || ''));
  async function flush() {
    let q = qGet(); if (!q.length) return;
    while (q.length) {
      const it = q[0], r = await sb.rpc(it.f === 'put' ? 'put_doc' : 'merge_doc', it.f === 'put' ? { p_coll: it.c, p_id: it.id, p_data: it.d } : { p_coll: it.c, p_id: it.id, p_patch: it.d });
      if (r.error && offline(r.error)) break;
      if (r.error) toast('Une saisie faite hors ligne a été refusée par la base.');
      q.shift(); qSet(q);
    }
    if (!q.length) toast('Saisies hors ligne envoyées');
  }
  const queue = (f, c, id, d) => { const q = qGet(); q.push({ f: f, c: c, id: id, d: d, at: Date.now() }); qSet(q); toast('Hors ligne : gardé sur ce téléphone, envoi automatique au retour du réseau.'); };
  async function pull() {
    if (busy) return; busy = true;
    try { await flush(); } catch (e) {}
    try {
      const since = last; let from = 0; const ch = {};
      for (;;) {
        let q = sb.from('docs').select('coll,id,data,updated_at').order('updated_at').order('coll').order('id').range(from, from + 999);
        if (since) q = q.gte('updated_at', since);
        const r = await q; if (r.error) throw r.error;
        Object.assign(ch, take(r.data || [])); if (!r.data || r.data.length < 1000) break; from += 1000;
      }
      if (!loaded) { loaded = true; ['agents', 'dep', 'pay', 'ver', 'own'].forEach(fire); note(''); } else Object.keys(ch).forEach(fire);
      setSync('on', 'En ligne');
    } catch (e) {
      setSync('off', 'Hors ligne');
      if (!loaded) note('Connexion aux données impossible. Vérifiez Internet ; nouvel essai automatique.');
    }
    busy = false;
  }
  showQueue(qGet().length); pull(); setInterval(pull, 25000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
  window.addEventListener('online', pull);
  window.addEventListener('offline', () => setSync('off', 'Hors ligne'));
  try { sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => { if (p && p.new && p.new.coll && loaded) Object.keys(take([p.new])).forEach(fire); }).subscribe(); } catch (e) {}
  const err = e => ({ code: e && (e.code === '42501' || e.code === 'PGRST301') ? 'invalid_argument' : 'unavailable', message: e && e.message });
  return {
    sub(c, cb) { subs[c] = cb; if (loaded) fire(c); },
    async merge(c, id, patch) {
      let r; try { r = await sb.rpc('merge_doc', { p_coll: c, p_id: id, p_patch: patch }); } catch (e) { r = { error: e }; }
      if (r.error && offline(r.error)) { queue('merge', c, id, patch); (cache[c] = cache[c] || {})[id] = deep(cache[c][id] || {}, patch); fire(c); return; }
      if (r.error) throw err(r.error); take([{ coll: c, id: id, data: r.data }]); fire(c);
      if (c === 'own' && X.reloadOwn) X.reloadOwn();
    },
    async put(c, id, doc) {
      let r; try { r = await sb.rpc('put_doc', { p_coll: c, p_id: id, p_data: doc }); } catch (e) { r = { error: e }; }
      if (r.error && offline(r.error)) { queue('put', c, id, doc); (cache[c] = cache[c] || {})[id] = doc; fire(c); return; }
      if (r.error) throw err(r.error); take([{ coll: c, id: id, data: r.data }]); fire(c);
    }
  };
}

/* File d'écriture : les enregistrements partent dans l'ordre, un message en cas d'échec. */
export let chain = Promise.resolve();
export function write(fn, okMsg) {
  chain = chain.then(fn).then(() => { if (okMsg) toast(okMsg); }, e => {
    const c = e && e.code;
    toast(c === 'quota_exceeded' ? 'Stockage plein : exportez puis archivez.' : c === 'invalid_argument' ? 'Action non autorisée pour ce compte.' : 'Enregistrement impossible. Réessayez.');
  });
  return chain;
}
export const after = fn => chain.then(fn);
export const merge = (c, id, patch, ok) => write(() => X.store.merge(c, id, patch), ok);
export const put = (c, id, doc, ok) => write(() => X.store.put(c, id, doc), ok);
export const done = msg => write(() => Promise.resolve(), msg);
/* Écrit un lot { jour: { id: patch } } dans une collection. */
export const mergeDays = (c, byDay) => Object.keys(byDay).forEach(d => merge(c, d, { o: byDay[d] }));
