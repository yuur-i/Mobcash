/* Stockage : Supabase (en ligne), base de l'artefact Claude, ou navigateur (local).
   Mêmes collections et même format que la version précédente : agents, dep, pay, ver, own. */
import { X } from './state.js';
import { note, toast, setSync } from './ui.js';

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
  async function pull() {
    if (busy) return; busy = true;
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
  pull(); setInterval(pull, 25000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
  window.addEventListener('online', pull);
  window.addEventListener('offline', () => setSync('off', 'Hors ligne'));
  try { sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => { if (p && p.new && p.new.coll && loaded) Object.keys(take([p.new])).forEach(fire); }).subscribe(); } catch (e) {}
  const err = e => ({ code: e && (e.code === '42501' || e.code === 'PGRST301') ? 'invalid_argument' : 'unavailable', message: e && e.message });
  return {
    sub(c, cb) { subs[c] = cb; if (loaded) fire(c); },
    async merge(c, id, patch) { const r = await sb.rpc('merge_doc', { p_coll: c, p_id: id, p_patch: patch }); if (r.error) throw err(r.error); take([{ coll: c, id: id, data: r.data }]); fire(c); },
    async put(c, id, doc) { const r = await sb.rpc('put_doc', { p_coll: c, p_id: id, p_data: doc }); if (r.error) throw err(r.error); take([{ coll: c, id: id, data: r.data }]); fire(c); }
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
