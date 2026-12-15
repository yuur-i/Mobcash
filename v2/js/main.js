/* Mobcash — démarrage, navigation et rendu des écrans. */
import { $, h, icon, setKids } from './lib.js';
import { S, X, derive, owner, can, canTour, canVal, pending } from './state.js';
import { note, setSync } from './ui.js';
import { mkLocal, mkRemote, mkSupa, after } from './store.js';
import { loadUsers, localLogin, cloudLogin } from './auth.js';
import { vAccueil } from './views/home.js';
import { vAgents } from './views/agents.js';
import { vCaisse } from './views/caisse.js';
import { vPlus } from './views/plus.js';
import { vRapports } from './views/rapports.js';
import { vTournee } from './views/tournee.js';
import { sheetAgent } from './sheets/agent.js';
import { sheetOp } from './sheets/entry.js';
import { applyState } from './sheets/settings.js';
import './i18n.js';

/* ---------- Navigation ---------- */
const VIEWS = {
  accueil: { t: 'Accueil', f: vAccueil, tab: 'accueil' },
  agents: { t: 'Agents', f: vAgents, tab: 'agents' },
  caisse: { t: 'Caisse', f: vCaisse, tab: 'caisse', ok: () => owner() },
  plus: { t: 'Plus', f: vPlus, tab: 'plus' },
  rapports: { t: 'Rapports', f: vRapports, tab: 'plus', ok: () => can('rep') },
  tournee: { t: 'Tournée', f: vTournee, get tab() { return owner() ? 'plus' : 'tournee'; }, ok: () => canTour() }
};
export function go(v) {
  if (!VIEWS[v] || (VIEWS[v].ok && !VIEWS[v].ok())) v = 'accueil';
  S.view = v; try { history.replaceState(history.state, '', '#' + v); } catch (e) {}
  render(); window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS[v] && v !== S.view) go(v); });

function tabs() {
  const pend = canVal() ? pending().length : 0;
  const list = [['accueil', 'home', 'Accueil', pend], ['agents', 'users', 'Agents']];
  list.push(['+', 'plus', owner() && X.cloud ? 'Payer' : 'Saisie']);
  if (owner()) list.push(['caisse', 'wallet', 'Caisse']);
  else if (canTour()) list.push(['tournee', 'car', 'Tournée']);
  list.push(['plus', 'grid', 'Plus']);
  const cur = (VIEWS[S.view] || {}).tab;
  const mk = ([k, ic, l, badge]) => k === '+'
    ? h('button', { class: 'tab add', onclick: () => sheetOp('dep'), 'aria-label': owner() && X.cloud ? 'Payer un caissier' : 'Nouvelle saisie' }, h('span', { class: 'plus' }, icon('plus')), h('span', null, l))
    : h('button', { class: 'tab', 'aria-current': cur === k ? 'page' : null, onclick: () => go(k) }, icon(ic), h('span', null, l), badge ? h('span', { class: 'dot' }, String(badge)) : null);
  setKids($('#tabbar'), list.map(mk));
  setKids($('#sideNav'), list.map(mk));
}

export function render() {
  if (!S.role || !S.loaded) return;
  tabs();
  const V = VIEWS[S.view] || VIEWS.accueil;
  $('#title').textContent = V.t;
  document.title = V.t + ' · Mobcash';
  const v = $('#view'), q = document.activeElement && document.activeElement.id === 'q';
  const body = h('div', null, V.f());
  /* pendant la recherche, ne remplacer que la liste pour garder le clavier ouvert */
  if (q && $('#agList') && body.querySelector('#agList')) { $('#agList').replaceWith(body.querySelector('#agList')); return; }
  v.replaceChildren(...body.childNodes);
}

let raf = 0;
export function changed() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; derive(); render(); if (S.sheetAgent) sheetAgent(S.sheetAgent, true); });
}

window.addEventListener('scroll', () => $('.top').classList.toggle('scrolled', window.scrollY > 4), { passive: true });

/* ---------- Démarrage ---------- */
async function boot() {
  let db = null, user = null;
  const slow = setTimeout(() => { if (!S.loaded) note('Connexion aux données plus longue que prévu…'); }, 10000);
  if (window.claude && window.claude.use) {
    try { db = await window.claude.use('db'); } catch (e) {}
    try { user = await window.claude.use('user'); } catch (e) {}
    try { X.downloads = await window.claude.use('downloads'); } catch (e) {}
  }
  if (X.cloud) {
    clearTimeout(slow);
    const cf = window.MOBCASH_SUPA; X.sb = window.supabase.createClient(cf.url, cf.key);
    const me = await cloudLogin();
    S.role = me.role === 'owner' ? 'owner' : 'op';
    const nm = String(me.login || '').split('@')[0];
    X.users = me.role === 'owner' ? { admin: { id: nm || 'Administrateur' } } : { op: { id: nm || 'Opérateur', perms: me.perms || {} } };
    X.store = mkSupa();
    $('#view').replaceChildren(h('div', { class: 'boot' }, h('span', { class: 'logo lg' }, 'M'), h('p', null, 'Chargement des données…')));
  } else if (db) {
    let own = false; try { own = !!(user && await user.isOwner()); } catch (e) {}
    S.role = own ? 'owner' : 'op'; X.store = mkRemote(db); setSync('on', 'En ligne');
  } else {
    S.local = true; X.store = mkLocal(); clearTimeout(slow); setSync('', 'Local');
    let r = 'owner';
    if (X.standalone) { loadUsers(); r = await localLogin(applyState, after); }
    S.role = r === 'op' ? 'op' : 'owner';
    note(X.standalone ? 'Version fichier : les données sont sur ce téléphone. Échangez les mises à jour depuis Réglages.' : 'Mode local : les données restent sur cet appareil et ne sont pas partagées.');
  }
  const who = X.standalone ? (owner() ? X.users.admin.id : X.users.op.id) : owner() ? 'Administrateur' : 'Opérateur dépôts';
  $('#role').textContent = who;
  setKids($('#sideFoot'), h('span', null, owner() ? 'Administrateur' : 'Opérateur'), h('b', null, who));
  const start = location.hash.slice(1); if (VIEWS[start]) S.view = start;
  const on = k => (docs, fromCache) => {
    S[k] = docs;
    if (k === 'agents') { S.loaded = true; if (!fromCache) { clearTimeout(slow); if (!S.local) note(''); } }
    changed();
  };
  ['agents', 'dep', 'pay', 'ver'].forEach(k => X.store.sub(k, on(k)));
  if (owner()) X.store.sub('own', on('own'));
  else if (X.cloud) {
    /* L'opérateur ne lit pas la collection own : la base lui donne seulement réglages utiles, promesses, clôtures et ses lignes d'encaisseur. */
    let tm = 0;
    const loadOwn = async () => { try { const r = await X.sb.rpc('op_view'); if (!r.error && r.data) { S.own = Object.assign({}, r.data.mine || {}, { cfg: r.data.cfg || {}, prom: r.data.prom || {}, clos: r.data.clos || {} }); changed(); } } catch (e) {} };
    X.reloadOwn = () => { clearTimeout(tm); tm = setTimeout(loadOwn, 400); };
    loadOwn(); setInterval(loadOwn, 60000);
    X.store.sub('pay', (docs, c) => { on('pay')(docs, c); X.reloadOwn(); });
  }
}
boot();

/* Hors ligne : la page reste disponible grâce au service worker. */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
