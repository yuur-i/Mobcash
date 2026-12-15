/* État de l'application et valeurs dérivées (dettes, statuts, caissiers). */
import { C, MAIN } from './lib.js';

export const S = {
  role: null, local: false, loaded: false, view: 'accueil',
  f: 'all', per: 'jour', q: '', mode: 'agents', showOff: false,
  agents: {}, dep: {}, pay: {}, ver: {}, own: {},
  D: [], P: [], O: [], V: new Set(), A: [], cfg: {}, HINTS: {}, PROM: [], CLOS: {}
};
/* Contexte d'exécution : stockage, comptes, mode. */
export const X = {
  store: null, sb: null, downloads: null, users: {},
  standalone: !(window.claude && window.claude.use),
  get cloud() { return this.standalone && !!(window.MOBCASH_SUPA && window.supabase); }
};

export const PERMS = [['det', 'Voir les dettes et les relevés des agents'], ['rel', 'Envoyer un relevé à un agent'], ['ann', 'Annuler ses propres dépôts non validés'], ['rep', 'Voir les rapports'], ['enc', 'Encaisser en tournée (paiements reçus, carburant)'], ['val', 'Valider les dépôts'], ['pay', 'Payer les caissiers sur le site (argent réel)']];
export const owner = () => S.role === 'owner';
export const can = p => owner() || !X.standalone || !!(X.users.op && X.users.op.perms && X.users.op.perms[p]);
export const opName = () => S.cfg.opName || 'opérateur';
/* L'opérateur peut-il faire la tournée (encaisser, carburant) ? valider les dépôts ? */
export const canPay = () => X.cloud && (owner() || (X.standalone && can('pay')));
export const canTour = () => owner() || (X.standalone && can('enc'));
export const canVal = () => owner() || (X.standalone && can('val'));
/* Encaisseur de la tournée de ramassage (par défaut l'opérateur). */
export const colName = () => S.cfg.colName || S.cfg.opName || 'Encaisseur';

/* Répartition des comptes du site : « compte = Agent / Caissier », une ligne par compte (own/cfg.hintsTxt). */
export function parseHints(txt) {
  const out = {};
  String(txt || '').split(/\r?\n/).forEach(line => {
    const i = line.indexOf('='); if (i < 0) return;
    const k = C.eposKey(line.slice(0, i)), rest = line.slice(i + 1).split('/'), a = (rest[0] || '').trim(), c = (rest.slice(1).join('/') || '').trim();
    if (k && a) out[k] = [a, c];
  });
  return out;
}

export function derive() {
  const now = Date.now();
  const gone = id => !!(S.agents[id] && S.agents[id].del);
  S.D = C.flat(S.dep).filter(d => !gone(d.a)).map(d => Object.assign(d, { kind: 'dep' }));
  S.P = C.flat(S.pay).filter(d => !gone(d.a));
  /* own : documents mensuels de trésorerie, plus cfg (réglages), prom (promesses) et clos (journées clôturées). */
  const tx = {}; for (const k in S.own) if (k !== 'prom' && k !== 'clos' && k !== 'cfg') tx[k] = S.own[k];
  S.O = C.flat(tx);
  S.PROM = C.flat({ prom: S.own.prom });
  S.CLOS = (S.own.clos && S.own.clos.o) || {};
  S.cfg = S.own.cfg || {};
  S.HINTS = parseHints(S.cfg.hintsTxt);
  S.V = new Set(); for (const d in S.ver) for (const id in (S.ver[d].o || {})) S.V.add(id);
  S.A = Object.keys(S.agents).filter(id => !S.agents[id].del).map(id => { const a = Object.assign({ id: id }, S.agents[id]); a.c = C.calcAgent(a, S.D, S.P, now); return a; })
    .sort((x, y) => (x.off ? 1 : 0) - (y.off ? 1 : 0) || y.c.debt - x.c.debt);
}

/* Journée clôturée : toute modification d'une ligne de ce jour demande un motif. */
export const closedDay = t => !!S.CLOS[C.dayKey(t)];
/* Agents permis à l'opérateur (perms.ag vide = tous). */
export const allowedAg = id => { const ag = !owner() && X.users.op && X.users.op.perms && X.users.op.perms.ag; return !(Array.isArray(ag) && ag.length) || ag.includes(id); };
export const verified = d => d.imp || d.by === 'o' || S.V.has(d.id);
export const pending = () => S.D.filter(d => !d.x && !verified(d));
export const agentName = id => (S.agents[id] && S.agents[id].n) || 'Agent supprimé';
export const active = () => S.A.filter(a => !a.off && allowedAg(a.id));
export const findA = id => S.A.find(x => x.id === id);
export const bal = n => n < 0 ? 'je lui dois ' + fmtDA(-n) : fmtDA(n);
const fmtDA = n => Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ') + ' DA';
export const mainName = a => (a && a.mn) || (a && a.nm ? 'Sans caissier' : MAIN);
export const noMain = a => !!(a && a.nm && a.cash && a.cash.length);
export const cName = (a, k) => k === MAIN ? mainName(a) : k;
export const cLim = (a, k) => +((a && a.cl && a.cl[k]) || 0);
export const cOver = (a, k) => { const l = cLim(a, k); return l > 0 && (a.c.byCash[k] || 0) > l; };
export const cOverList = a => a.off ? [] : (a.cash || []).filter(k => cOver(a, k));
export const state = a => a.c.over || cOverList(a).length ? 'bad' : a.c.late ? 'warn' : 'ok';
export const dueToday = a => a.c.debt > 0 && a.jour != null && a.jour !== '' && +a.jour === new Date().getDay();
export const blankAgent = (n, city) => ({ n: n, city: city || '', cash: [], lim: S.cfg.defLim || 500000, days: S.cfg.defDays || 3, rd: 5, rw: 2, mine: 20, mode: 'deduct', ep: {} });

/* Statut lisible d'un agent (tuile, fiche). */
export function statusText(a) {
  if (a.off) return 'désactivé';
  if (!can('det')) return a.city || '';
  if (a.c.debt < 0) return 'je lui dois';
  if (a.c.over) return Math.round(a.c.pct * 100) + ' % de la limite';
  const ol = cOverList(a).length; if (ol) return ol + ' caissier(s) hors limite';
  if (a.c.late) return 'retard ' + a.c.since + ' j';
  if (dueToday(a)) return 'à encaisser aujourd’hui';
  return a.c.debt > 0 ? 'en cours' : 'en règle';
}
