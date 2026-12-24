/* Mode réel : connexion Supabase (même compte que la v2), lecture de la table docs, écritures par merge_doc,
   état du site managment.io (app_site_state) et demandes à AutoMob (app_site_request / app_site_result). */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { demarrerNotif, arreterNotif } from './natif';
import * as C from './core';
import { etat } from './etat.svelte';

const URL = 'https://uaqevoulcbiphgdmwyev.supabase.co';
const KEY = 'sb_publishable_zQQ97jHFss9D4ETqN23v-Q_NL9zkb5z'; // clé publique (la même que la v2)

export const live = $state({
  mode: 'demarrage' as 'demarrage' | 'connexion' | 'code' | 'pret' | 'demo',
  login: '', erreur: '', charge: false, enLigne: true, attente: 0, perdu: 0
});

let sb: SupabaseClient | null = null;
export const client = () => sb!;
const cache: Record<string, Record<string, any>> = {};
let dernier = '';

export async function demarrer() {
  if (localStorage.getItem('moby-demo') === '1') { live.mode = 'demo'; return; }
  sb = createClient(URL, KEY);
  const s = (await sb.auth.getSession()).data.session;
  if (!s) { oublier(); live.mode = 'connexion'; return; }
  // Ouverture instantanée : on affiche la dernière copie gardée sur le téléphone, puis on vérifie et on met à jour.
  if (restaurer(s.user?.id)) { apresConnexion(true); return; }
  await apresConnexion();
}

/* Copie locale des données (quelques dizaines de Ko) pour ouvrir Moby sans attendre le réseau. */
const COPIE = 'moby-copie';
let moi = '';
function garder() {
  try { localStorage.setItem(COPIE, JSON.stringify({ uid: moi, dernier, cache, role: etat.role, perms: etat.perms, login: live.login })); } catch (e) { /* stockage plein */ }
}
function restaurer(id?: string): boolean {
  try {
    const c = JSON.parse(localStorage.getItem(COPIE) || 'null');
    if (!c || !id || c.uid !== id || !c.cache) return false;
    moi = id; Object.assign(cache, c.cache); dernier = c.dernier || '';
    etat.role = c.role; etat.perms = c.perms || {}; etat.permPay = etat.role === 'proprietaire' || !!etat.perms.pay;
    live.login = c.login || ''; live.mode = 'pret'; live.charge = false;
    appliquer(); return true;
  } catch (e) { return false; }
}
function oublier() { localStorage.removeItem(COPIE); localStorage.removeItem('moby-site'); localStorage.removeItem('moby-rapports'); localStorage.removeItem('moby-gerant'); }

export async function connecter(email: string, mdp: string) {
  live.erreur = '';
  const r = await sb!.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: mdp });
  if (r.error) { live.erreur = /invalid/i.test(r.error.message) ? 'E-mail ou mot de passe incorrect.' : /fetch|network/i.test(r.error.message) ? 'Pas de connexion Internet.' : r.error.message; return; }
  await apresConnexion();
}

async function facteur() {
  const f = await sb!.auth.mfa.listFactors();
  return ((f.data && f.data.totp) || []).find(x => x.status === 'verified');
}
export async function verifierCode(code: string) {
  live.erreur = '';
  const t = await facteur(); if (!t) return apresConnexion();
  const c = await sb!.auth.mfa.challenge({ factorId: t.id }); if (c.error) { live.erreur = c.error.message; return; }
  const v = await sb!.auth.mfa.verify({ factorId: t.id, challengeId: c.data.id, code: code.trim() });
  if (v.error) { live.erreur = 'Code refusé. Réessayez avec le code affiché maintenant.'; return; }
  await apresConnexion();
}

async function apresConnexion(depuisCopie = false) {
  try {
    const a = (await sb!.auth.mfa.getAuthenticatorAssuranceLevel()).data;
    if (a && a.nextLevel === 'aal2' && a.currentLevel !== 'aal2' && await facteur()) { live.mode = 'code'; return; }
  } catch (e) { /* pas de double authentification */ }
  const w = await sb!.rpc('whoami');
  if (depuisCopie && w.error && horsLigne(w.error)) { live.enLigne = false; ecouter(); return; } // hors ligne : on garde la copie
  if (w.error || !w.data) { oublier(); live.erreur = w.error ? 'Base injoignable. Vérifiez Internet.' : 'Ce compte n’a pas d’accès à Moby.'; live.mode = 'connexion'; return; }
  etat.role = w.data.role === 'owner' ? 'proprietaire' : w.data.role === 'ger' ? 'gerant' : 'operateur';
  etat.perms = w.data.perms || {};
  etat.permPay = etat.role === 'proprietaire' || !!etat.perms.pay;
  live.login = String(w.data.login || '').split('@')[0];
  // Gérant (Sam) : il ne lit aucune table, son écran a ses propres fonctions (lib/gerant.svelte.ts).
  if (etat.role === 'gerant') { live.charge = false; live.mode = 'pret'; return; }
  try { moi = (await sb!.auth.getSession()).data.session?.user?.id || ''; } catch (e) { /* sans identifiant : pas de copie */ }
  if (!depuisCopie) {
    live.mode = 'pret'; live.charge = true;
    etat.agents = []; etat.depots = []; etat.paiements = []; etat.tresorerie = []; etat.promesses = []; etat.reglages = { tourMin: 35 }; etat.valides = new Set();
  }
  await tirer();
  ecouter();
  if (etat.role === 'proprietaire') demarrerNotif(sb!);
}

let ecoute = false;
async function ecouter() {
  if (ecoute) return; ecoute = true;
  setInterval(tirer, 25000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tirer(); });
  window.addEventListener('online', tirer);
  try {
    sb!.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, (p: any) => {
      if (p && p.new && p.new.coll) { prendre([p.new]); appliquer(); }
    }).subscribe();
  } catch (e) { /* le rechargement toutes les 25 s suffit */ }
  if (etat.role !== 'proprietaire') { await vueOperateur(); setInterval(vueOperateur, 60000); }
}

/** Crée un compte de connexion sans toucher à la session d'adem (client temporaire, rien n'est gardé). */
export async function creerCompte(email: string, mdp: string): Promise<{ id: string; err: string }> {
  const tmp = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'moby-tmp' } });
  let r: any; try { r = await tmp.auth.signUp({ email, password: mdp }); } catch (e) { r = { error: e }; }
  if (r.error || !r.data?.user) return { id: '', err: horsLigne(r.error) ? 'Pas de connexion Internet.' : /registered|exists/i.test(r.error?.message || '') ? 'Un compte existe déjà avec cet e-mail.' : 'Compte refusé : ' + (r.error?.message || 'réessayez.') };
  if (r.data.user.identities && !r.data.user.identities.length) return { id: '', err: 'Un compte existe déjà avec cet e-mail.' };
  return { id: r.data.user.id, err: '' };
}

export async function deconnecter() {
  oublier();
  await arreterNotif();
  try { await sb!.auth.signOut(); } catch (e) { /* déjà déconnecté */ }
  location.hash = ''; location.reload();
}
export function demo(on: boolean) { if (on) localStorage.setItem('moby-demo', '1'); else localStorage.removeItem('moby-demo'); location.reload(); }

function prendre(rows: any[]) {
  for (const r of rows) {
    if (!r || !r.coll) continue;
    (cache[r.coll] = cache[r.coll] || {})[r.id] = r.data || {};
    if (r.updated_at && r.updated_at > dernier) dernier = r.updated_at;
  }
}

/* Recharge ce qui a changé depuis la dernière lecture (par pages de 1000). */
export async function tirer() {
  if (live.mode !== 'pret' || etat.role === 'gerant') return;
  await viderFile();
  try {
    const depuis = dernier; let de = 0;
    for (;;) {
      let q = sb!.from('docs').select('coll,id,data,updated_at').order('updated_at').order('coll').order('id').range(de, de + 999);
      if (depuis) q = q.gte('updated_at', depuis);
      const r = await q; if (r.error) throw r.error;
      prendre(r.data || []); if (!r.data || r.data.length < 1000) break; de += 1000;
    }
    appliquer(); live.enLigne = true; if (moi) garder();
  } catch (e) { live.enLigne = false; }
  live.charge = false;
}

let vueOp: any = null;
async function vueOperateur() {
  try { const r = await sb!.rpc('op_view'); if (!r.error && r.data) { vueOp = r.data; appliquer(); } } catch (e) { /* hors ligne */ }
}

/* Transforme les documents v2 en données de Moby (mêmes règles que la v2). */
function appliquer() {
  const ag = cache.agents || {};
  const supprime = (id: string) => !!(ag[id] && ag[id].del);
  etat.agents = Object.keys(ag).map(id => ({ ...ag[id], id }));
  etat.depots = C.flat(cache.dep).filter(d => !supprime(d.a)).map(d => ({ ...d, kind: 'dep' }));
  etat.paiements = C.flat(cache.pay).filter(d => !supprime(d.a));
  const own = etat.role === 'proprietaire' ? (cache.own || {}) : { ...(vueOp?.mine || {}), cfg: vueOp?.cfg || {}, prom: vueOp?.prom || {}, clos: vueOp?.clos || {} };
  const tx: Record<string, any> = {}; for (const k in own) if (!['prom', 'clos', 'cfg'].includes(k)) tx[k] = own[k];
  etat.tresorerie = C.flat(tx);
  etat.promesses = C.flat({ prom: own.prom });
  etat.clos = (own.clos && own.clos.o) || {};
  etat.reglages = { tourMin: 35, ...(own.cfg || {}), colName: (own.cfg && (own.cfg.colName || own.cfg.opName)) || 'Encaisseur' };
  const v = new Set<string>(); for (const d in cache.ver || {}) for (const id in (cache.ver[d].o || {})) v.add(id);
  etat.valides = v;
}

/* ---------- Écritures : merge_doc, avec file hors ligne (renvoyer deux fois la même fusion ne crée pas de doublon). ---------- */
const FILE = 'moby-file';
const lireFile = (): any[] => { try { return JSON.parse(localStorage.getItem(FILE) || '[]'); } catch (e) { return []; } };
const ecrireFile = (q: any[]) => { if (q.length) localStorage.setItem(FILE, JSON.stringify(q)); else localStorage.removeItem(FILE); live.attente = q.length; };
const horsLigne = (e: any) => !navigator.onLine || /fetch|network|load failed|timeout/i.test(String((e && (e.message || e.details)) || ''));
function fusion(a: any, b: any): any { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? fusion(o[k] || {}, b[k]) : b[k]; return o; }

/* La file garde aussi les paiements sur le site demandés hors ligne (rpc app_site_pay) : ils partent dès le retour
   du réseau, juste après le dépôt qu'ils paient. Un paiement resté plus de 2 h en file n'est jamais envoyé (trop tard
   pour être sûr qu'il est encore voulu) : il est signalé et reste à payer avec « Re-payer ». */
const RPC_OK = ['app_site_pay'];
/** Branché par lib/erreurs.ts (journal des erreurs). */
export const crochets = { erreur: (_m: string, _i?: any) => {} };
const VIEUX = 2 * 3600000;
export const horsLigneErr = (e: any) => horsLigne(e);
export function enFile(rpc: string, args: any) {
  if (!RPC_OK.includes(rpc)) return;
  ecrireFile([...lireFile(), { rpc, args, at: Date.now() }]);
}
let vidage = false;
async function viderFile() {
  if (vidage || !sb) return; vidage = true;
  try {
    let q = lireFile();
    while (q.length) {
      const it = q[0];
      let r: any;
      if (it.rpc) {
        if (!RPC_OK.includes(it.rpc)) { q.shift(); ecrireFile(q); continue; }
        if (Date.now() - (it.at || 0) > VIEUX) {
          crochets.erreur('Paiement hors ligne trop ancien, non envoyé au site', { args: it.args });
          live.perdu = (live.perdu || 0) + 1;
          q.shift(); ecrireFile(q); continue;
        }
        try { r = await sb.rpc(it.rpc, it.args); } catch (e) { r = { error: e }; }
      } else {
        try { r = await sb.rpc('merge_doc', { p_coll: it.c, p_id: it.id, p_patch: it.d }); } catch (e) { r = { error: e }; }
      }
      if (r.error && horsLigne(r.error)) break;
      if (r.error) crochets.erreur('Saisie hors ligne refusée par la base : ' + String(r.error.message || r.error.code || ''), { it });
      q.shift(); ecrireFile(q);
    }
  } finally { vidage = false; }
}
// Tant que la file n'est pas vide : nouvel essai toutes les 5 s (en plus du retour du réseau et du rechargement).
setInterval(() => { if (live.mode === 'pret' && lireFile().length && navigator.onLine) viderFile().then(() => { if (!lireFile().length) tirer(); }); }, 5000);

/** Écrit une fusion dans un document v2. Renvoie '' si c'est enregistré (ou gardé hors ligne), sinon un message d'erreur. */
export async function ecrire(c: string, id: string, patch: any): Promise<string> {
  if (live.mode !== 'pret') return '';
  let r: any; try { r = await sb!.rpc('merge_doc', { p_coll: c, p_id: id, p_patch: patch }); } catch (e) { r = { error: e }; }
  if (r.error && horsLigne(r.error)) {
    ecrireFile([...lireFile(), { c, id, d: patch, at: Date.now() }]);
    (cache[c] = cache[c] || {})[id] = fusion(cache[c][id] || {}, patch); appliquer();
    return '';
  }
  if (r.error) return r.error.code === '42501' ? 'Action non autorisée pour ce compte.' : 'Enregistrement impossible. Réessayez.';
  prendre([{ coll: c, id, data: r.data }]); appliquer();
  return '';
}
/** Remplace un document v2 en entier (put_doc, propriétaire seulement) : sert quand une clé doit disparaître
    (caissier retiré, lien de relevé retiré), ce que merge_doc ne sait pas faire. */
export async function remplacer(c: string, id: string, doc: any): Promise<string> {
  if (live.mode !== 'pret') return ''; // démo : l'écran modifie lui-même les données d'exemple
  let r: any; try { r = await sb!.rpc('put_doc', { p_coll: c, p_id: id, p_data: doc }); } catch (e) { r = { error: e }; }
  if (r.error) return horsLigne(r.error) ? 'Pas de réseau : réessayez une fois connecté.' : r.error.code === '42501' ? 'Action réservée au propriétaire.' : 'Enregistrement impossible. Réessayez.';
  prendre([{ coll: c, id, data: r.data }]); appliquer();
  return '';
}
/** Document v2 brut tel que lu (copie), pour le modifier avant remplacer(). */
export const brut = (c: string, id: string): any => JSON.parse(JSON.stringify((cache[c] || {})[id] || {}));
/** Toutes les données v2 lues, pour la sauvegarde. */
export const toutes = (): any => JSON.parse(JSON.stringify(cache));
// Saisies restées en file à la dernière fermeture de Moby.
live.attente = lireFile().length;

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Demandes à AutoMob (lectures à la demande sur managment.io). ---------- */
export async function demanderSite(action: string, params: any, max = 30000): Promise<any> {
  const r = await sb!.rpc('app_site_request', { p_action: action, p_params: params });
  if (r.error) throw new Error('Demande refusée.');
  const id = r.data, fin = Date.now() + max;
  let pause = 800; // AutoMob répond en 3 à 6 s : on regarde souvent au début
  while (Date.now() < fin) {
    await new Promise(ok => setTimeout(ok, pause)); pause = Math.min(1500, pause + 200);
    const s = await sb!.rpc('app_site_result', { p_id: id });
    // app_site_result renvoie une table : une ligne dans un tableau.
    const l = Array.isArray(s.data) ? s.data[0] : s.data;
    if (l && l.status === 'done') return l.result;
    if (l && l.status === 'error') throw new Error(l.error || 'Erreur du site.');
  }
  throw new Error('AutoMob n’a pas répondu. Vérifiez qu’il est connecté sur le téléphone.');
}
