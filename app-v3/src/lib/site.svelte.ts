/* Site managment.io : soldes, file des paiements, retraits, historique, profit.
   Démo : données simulées. Réel : app_site_state (toutes les 30 s), app_site_pay / app_site_pay_direct / app_site_withdraw,
   app_site_history, et demandes à AutoMob (profit, liste des EPOS). */
import * as C from './core';
import { etat } from './etat.svelte';
import { live, client, ecrire, uid, demanderSite, enFile, horsLigneErr } from './live.svelte';

export type Statut = 'attente' | 'lent' | 'cours' | 'paye' | 'erreur' | 'local';
export interface PaiementSite { id: string; caissier: string; agent: string | null; m: number; t: number; statut: Statut; ref?: string; err?: string; retrait?: boolean }
export interface Epos { n: string; id: number; del: boolean; enLigne?: boolean; login?: string; compte?: number; derniere?: number; ville?: string; adresse?: string; cree?: number; bloque?: string; verifie?: boolean }

export let PLAFOND = 500000;
let ref = 1293700;
const reel = () => live.mode === 'pret';

export const site = $state({
  connecte: true,
  depuis: Date.now() - 12 * 60000,
  maitre: 1240000,
  soldes: { 'Nadir06': 18500, 'Lina Bet': 7200, 'Akli1': 40100, 'Sofi06': 2300, 'Kseur Point': 15800, 'Dihia1': 9100, 'Massi': 0, 'Boutique Centre': 5600 } as Record<string, number>,
  paiements: [] as PaiementSite[],
  // EPOS du site (getimperiumtree) : id du cashdesk, solde, supprimé.
  epos: [
    ['Nadir06', 1293601], ['Lina Bet', 1293602], ['Akli1', 1293640], ['Sofi06', 1319743], ['Kseur Point', 1425246],
    ['Dihia1', 1477118], ['Massi', 1312773, 1], ['Boutique Centre', 1388977]
  ].map(([n, id, del], i) => ({ n: n as string, id: id as number, del: !!del, enLigne: i % 3 !== 2, login: String(n).toLowerCase().replace(/\s/g, '') + '_c',
    compte: 2000 + i * 1750, derniere: Date.now() - (i * 47 + 12) * 60000 })) as Epos[],
  carte: [] as { cashier: string; id: number }[],
  // EPOS supprimés du site (liste des EPOS), pour consultation.
  // Profit par jour (totaux de tous les caissiers), du même rapport.
  profitJours: [] as { j: string; depIn: number; commission: number }[],
  supprimes: [] as { n: string; id: number; ville?: string; le?: number }[],
  profitReel: false, profitCharge: false, profitErreur: '',
  // Historique des dépôts (imperiumhistory), les plus récents en premier.
  historique: [] as { id: string; caissier: string; m: number; t: number; ref: string; at?: string }[],
  // Rapport de profit (reportbyprofit) par EPOS, sur 30 jours : dépôts et retraits des joueurs, commission créditée à l'agent.
  profit: [] as { caissier: string; depIn: number; depOut: number; commission: number }[]
});

{
  const J = 86400000, now = Date.now();
  const noms = ['Lina Bet', 'Akli1', 'Sofi06', 'Nadir06', 'Kseur Point', 'Dihia1', 'Boutique Centre'];
  const montants = [50000, 100000, 150000, 200000, 80000, 300000, 120000];
  let r = 1293500;
  site.historique = Array.from({ length: 22 }, (_, i) => {
    const c = noms[(i * 3) % noms.length];
    const t = now - Math.floor(i / 3) * J - (i % 3) * 3 * 3600000 - 1800000, d = new Date(t);
    const at = C.dayKey(t) + ' ' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(x => String(x).padStart(2, '0')).join(':');
    return { id: 'h' + i, caissier: c, m: montants[(i * 5) % montants.length], t, ref: c + ' #' + ++r, at };
  });
  site.profit = noms.map((c, i) => {
    const depIn = 1800000 + ((i * 731000) % 2600000), depOut = Math.round(depIn * (0.55 + (i % 4) * 0.07));
    return { caissier: c, depIn, depOut, commission: Math.round(depIn * 0.05 - depOut * 0.02) };
  });
}

const avancer = (id: string, statut: Statut, extra: Partial<PaiementSite> = {}) => {
  site.paiements = site.paiements.map(p => (p.id === id ? { ...p, statut, ...extra } : p));
};


/* ---------- Correspondance caissier du site ↔ agent et caissier Moby (même règle que la v2). ---------- */
function indices(): Record<string, [string, string]> {
  const out: Record<string, [string, string]> = {};
  String(etat.reglages.hintsTxt || '').split(/\r?\n/).forEach(l => {
    const i = l.indexOf('='); if (i < 0) return;
    const k = C.eposKey(l.slice(0, i)), r = l.slice(i + 1).split('/'), a = (r[0] || '').trim(), c = (r.slice(1).join('/') || '').trim();
    if (k && a) out[k] = [a, c];
  });
  return out;
}
/** Même normalisation que site_norm() en base : sans « Ville - », minuscules, lettres et chiffres seulement. */
export const norm = (s: string) => String(s || '').replace(/^.*? - /, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function relier(nom: string): { a: any; c: string } | null {
  const e = site.epos.find(x => x.n === nom);
  const noms = new Set([norm(nom)]);
  if (e) site.carte.forEach(m => { if (+m.id === +e.id) noms.add(norm(m.cashier)); });
  // Un caissier Moby relié par tg_site_map à un autre EPOS ne doit pas être pris par le nom.
  const ailleurs = new Set(site.carte.filter(m => !e || +m.id !== +e.id).map(m => norm(m.cashier)));
  for (const a of etat.agents) {
    if (a.del) continue;
    const c = (a.cash || []).find((n: string) => noms.has(norm(n)) && !(ailleurs.has(norm(n)) && !site.carte.some(m => e && +m.id === +e.id && norm(m.cashier) === norm(n))));
    if (c) return { a, c };
  }
  const h = indices()[C.eposKey(nom)];
  if (h) { const a = etat.agents.find(x => !x.del && C.eposKey(x.n) === C.eposKey(h[0])); if (a && h[1]) return { a, c: h[1] }; }
  return null;
}
/** Caissier du site qui correspond à un caissier Moby (pour « Payer » depuis la fiche d'un agent). */
export const eposDe = (caissier: string) => site.epos.find(e => !e.del && relier(e.n)?.c === caissier)?.n || '';

/* ---------- Démo : exécution simulée. ---------- */
function executer(p: PaiementSite) {
  setTimeout(() => avancer(p.id, 'cours'), 900);
  setTimeout(() => {
    if (!site.connecte) return avancer(p.id, 'erreur', { err: 'site déconnecté pendant le paiement' });
    const s = p.retrait ? -1 : 1;
    site.maitre -= s * p.m;
    site.soldes[p.caissier] = (site.soldes[p.caissier] || 0) + s * p.m;
    avancer(p.id, 'paye', { ref: p.caissier + ' #' + ++ref });
    if (!p.retrait) site.historique = [{ id: p.id, caissier: p.caissier, m: p.m, t: Date.now(), ref: p.caissier + ' #' + ref }, ...site.historique];
  }, 2600);
}

const ERREURS: Record<string, string> = {
  introuvable: 'Dépôt introuvable.', annule: 'Ce dépôt est annulé.', sans_caissier: 'Pas de caissier : impossible de savoir qui payer.',
  caissier_inconnu: 'Ce caissier n’existe pas sur le site (ou porte un autre nom).', montant: 'Montant invalide.',
  plafond: 'Au-dessus du plafond autorisé : à payer à la main sur le site.', solde: 'Le caissier n’a pas autant sur son pré-paiement.',
  en_cours: 'Un retrait est déjà en cours pour ce caissier.'
};

/** Contrôles avant paiement : journée clôturée (bloque) et limites de l'agent et du caissier (info seulement).
 *  Règle d'adem (18/12/2026) : un dépôt au-dessus de la limite passe quand même ; l'agent reçoit un rappel chaque matin sur Telegram. */
export function controle(a: any, cm: string, m: number, _accord: boolean, motif: string): { bloque: string; accord?: string; info?: string } {
  if (!a) return { bloque: etat.role === 'proprietaire' ? '' : 'Ce caissier n’est relié à aucun agent : seul adem peut le payer.' };
  const apres = (a.c?.debt || 0) + m, cl = +((a.cl && a.cl[cm]) || 0), cApres = ((a.c?.byCash || {})[cm] || 0) + m;
  const jour = C.dayKey(Date.now());
  if (etat.clos[jour]) {
    if (etat.role !== 'proprietaire') return { bloque: 'Journée clôturée par adem : paiement impossible aujourd’hui.' };
    if (motif.trim().length < 3) return { bloque: 'Journée clôturée : écrivez le motif pour payer.' };
  }
  const overC = cl > 0 && cApres > cl, overA = a.lim > 0 && apres > a.lim;
  if (overC || overA) {
    const quoi = overC ? 'la limite de ' + cm + ' (' + DAc(cl) + ')' : 'la limite de ' + a.n + ' (' + DAc(a.lim) + ')';
    return { bloque: '', info: 'Au-dessus de ' + quoi + ' : le dépôt passe, et un rappel part à l’agent chaque matin sur Telegram.' };
  }
  return { bloque: '' };
}
const DAc = (n: number) => Math.round(n).toLocaleString('fr-FR') + ' DA';

/** Paye sur le site et compte le dépôt dans Moby (un seul geste). Renvoie un message d'erreur ou ''. */
export async function payer(nom: string, m: number, motif = ''): Promise<string> {
  if (!(m > 0)) return 'Montant vide.';
  if (m > PLAFOND) return 'Au-dessus du plafond de ' + PLAFOND.toLocaleString('fr-FR') + ' DA par paiement.';
  const mc = relier(nom);
  if (!reel()) {
    const id = crypto.randomUUID();
    const p: PaiementSite = { id, caissier: nom, agent: mc?.a.id || null, m, t: Date.now(), statut: site.connecte ? 'attente' : 'local' };
    if (mc) etat.depots = [...etat.depots, { id, kind: 'dep', a: mc.a.id, c: mc.c, m, t: p.t, by: etat.role === 'proprietaire' ? 'o' : 's', day: C.dayKey(p.t) }];
    site.paiements = [p, ...site.paiements];
    if (site.connecte) executer(p);
    return '';
  }
  const sb = client();
  if (mc) {
    const t = Date.now(), id = uid(), jour = C.dayKey(t);
    const ligne: any = { a: mc.a.id, c: mc.c, m, t, by: etat.role === 'proprietaire' ? 'o' : 's', n: motif.trim() || 'Payé depuis Moby' };
    if (etat.clos[jour]) ligne.lc = 1;
    const e = await ecrire('dep', jour, { o: { [id]: ligne } });
    if (e) return e;
    site.paiements = [{ id, caissier: nom, agent: mc.a.id, m, t, statut: 'attente' }, ...site.paiements];
    let r: any; try { r = await sb.rpc('app_site_pay', { p_day: jour, p_dep_id: id }); } catch (e) { r = { error: e }; }
    // Hors ligne : le paiement part tout seul au retour du réseau, juste après le dépôt (file de Moby).
    if (r.error && horsLigneErr(r.error)) { enFile('app_site_pay', { p_day: jour, p_dep_id: id }); return ''; }
    suivre();
    if (r.error) return 'Dépôt enregistré, mais l’envoi au site a échoué. Réessayez avec « Re-payer ».';
    return ERREURS[r.data] ? 'Dépôt enregistré, pas payé : ' + ERREURS[r.data] : '';
  }
  if (etat.role !== 'proprietaire') return 'Ce caissier n’est relié à aucun agent : seul adem peut le payer.';
  const e = site.epos.find(x => x.n === nom);
  const r = await sb.rpc('app_site_pay_direct', { p_epos: e?.id, p_amount: m });
  suivre();
  if (r.error) return 'Demande refusée.';
  return ERREURS[r.data] || '';
}

/** Retire de l'argent du pré-paiement d'un caissier (retour sur le compte maître). Propriétaire seulement. */
export async function retirer(nom: string, m: number): Promise<string> {
  if (!(m > 0)) return 'Montant vide.';
  if (m > (site.soldes[nom] || 0)) return ERREURS.solde;
  if (!reel()) {
    const p: PaiementSite = { id: crypto.randomUUID(), caissier: nom, agent: null, m, t: Date.now(), statut: 'attente', retrait: true };
    site.paiements = [p, ...site.paiements]; executer(p); return '';
  }
  const e = site.epos.find(x => x.n === nom);
  const r = await client().rpc('app_site_withdraw', { p_epos: e?.id, p_amount: m });
  suivre();
  if (r.error) return 'Demande refusée.';
  return ERREURS[r.data] || '';
}

export async function repayer(id: string) {
  const p = site.paiements.find(x => x.id === id);
  if (!p) return;
  if (!reel()) { if (site.connecte) { avancer(id, 'attente', { err: undefined }); executer(p); } return; }
  const d = etat.depots.find(x => x.id === id);
  if (!d) return;
  await client().rpc('app_site_pay', { p_day: d.day, p_dep_id: id });
  suivre();
}

/* ---------- Lecture de l'état réel. ---------- */
/** Efface les données de démo avant de charger les vraies. */
export function viderDemo() {
  site.connecte = false; site.maitre = 0; site.soldes = {}; site.epos = []; site.paiements = []; site.historique = []; site.profit = []; site.carte = [];
  // Dernier état du site gardé sur le téléphone : affiché tout de suite, remplacé dès la réponse de la base.
  try { const c = JSON.parse(localStorage.getItem('moby-site') || 'null'); if (c && c.st) appliquerEtat(c.st); } catch (e) { /* copie illisible */ }
}
const STAT: Record<string, Statut> = { pending: 'attente', paying: 'cours', paid: 'paye', error: 'erreur' };
export async function lireEtat() {
  if (!reel() || !etat.permPay) return;
  const r = await client().rpc('app_site_state', { p_day: C.dayKey(Date.now()) });
  if (r.error || !r.data) return;
  try { localStorage.setItem('moby-site', JSON.stringify({ st: r.data })); } catch (e) { /* stockage plein */ }
  appliquerEtat(r.data);
}
function appliquerEtat(st: any) {
  const sync = st.sync || {};
  const frais = sync.last_push && Date.now() - new Date(sync.last_push).getTime() < 15 * 60000;
  site.connecte = !!frais && sync.logged_in !== false;
  site.depuis = sync.last_push ? new Date(sync.last_push).getTime() : Date.now();
  const epos = st.epos || [], m = epos.find((e: any) => e.master);
  site.maitre = m ? Number(m.balance) : 0;
  const vieux = new Map(site.epos.map(e => [e.id, e]));
  site.epos = epos.filter((e: any) => !e.master).map((e: any) => ({ ...(vieux.get(e.id) || {}), n: e.name, id: e.id, del: false }));
  site.soldes = Object.fromEntries(epos.filter((e: any) => !e.master).map((e: any) => [e.name, Number(e.balance)]));
  site.carte = st.map || [];
  site.paiements = (st.pays || []).map((p: any, i: number) => ({
    id: p.dep_id || 'l' + i + p.at, caissier: nomSite(p.cashier), agent: null, m: Number(p.amount), t: new Date(p.at).getTime(),
    statut: statutDe(p), ref: p.ref || undefined, err: p.error || undefined, retrait: p.coll === 'wd'
  }));
}
/* Une demande encore « pending » après 60 s : AutoMob ne l'a pas prise (téléphone éteint, déconnecté…). */
function statutDe(p: any): Statut {
  const s = STAT[p.status] || 'attente';
  return s === 'attente' && Date.now() - new Date(p.at).getTime() > 60000 ? 'lent' : s;
}

/* Après un Payer / Retirer : relit l'état toutes les 2 s pendant 60 s au plus, jusqu'à ce que plus rien ne soit en cours. */
let suivi: ReturnType<typeof setTimeout> | null = null, finSuivi = 0;
export function suivre() {
  finSuivi = Date.now() + 60000;
  if (suivi) return;
  const tour = async () => {
    await lireEtat();
    const encours = site.paiements.some(p => p.statut === 'attente' || p.statut === 'cours');
    if (encours && Date.now() < finSuivi) suivi = setTimeout(tour, 2000);
    else suivi = null;
  };
  suivi = setTimeout(tour, 1000);
}

/* Les paiements portent le nom du caissier Moby : on affiche le nom du site quand on le retrouve. */
function nomSite(c: string) {
  if (!c) return '?';
  const m = site.carte.find(x => norm(x.cashier) === norm(c));
  const e = (m && site.epos.find(x => +x.id === +m.id)) || site.epos.find(x => norm(x.n) === norm(c));
  return e ? e.n : (eposDe(c) || c);
}

export async function lireHistorique(jours = 14) { return lireHistoriquePeriode(Date.now() - jours * 86400000, Date.now()); }
export async function lireHistoriquePeriode(de: number, a: number) {
  if (!reel() || etat.role !== 'proprietaire') return;
  const r = await client().rpc('app_site_history', { p_from: C.dayKey(de), p_to: C.dayKey(a) });
  if (r.error || !r.data) return;
  site.historique = r.data.map((h: any) => ({ id: h.k, caissier: h.name, m: Number(h.amount), t: new Date(String(h.at).replace(' ', 'T')).getTime(), ref: h.name + ' #' + h.id, at: String(h.at) }));
}

const jj = (t: number) => { const d = new Date(t); return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear(); };
/** Rapport de profit du site sur N jours (demande à AutoMob). */
export async function lireProfit(jours: number) { return lireProfitPeriode(Date.now() - (jours - 1) * 86400000, Date.now()); }
/* Rapports gardés sur le téléphone par période : affichage immédiat, mise à jour en arrière-plan par AutoMob. */
type Rapport = { profit: typeof site.profit; jours: typeof site.profitJours; at: number };
const RAP = 'moby-rapports';
const rapports = (): Record<string, Rapport> => { try { return JSON.parse(localStorage.getItem(RAP) || '{}'); } catch (e) { return {}; } };
const enCours = new Map<string, Promise<Rapport | null>>();
let cleAffichee = '';
function afficher(r: Rapport) { site.profit = r.profit; site.profitJours = r.jours; site.profitReel = true; }

async function demanderProfit(de: number, a: number, cle: string): Promise<Rapport | null> {
  const deja = enCours.get(cle); if (deja) return deja;
  const p = (async () => {
    const res = await demanderSite('read', { path: '/en/admin/report/reportbyprofit', body: { date_from: jj(de), date_to: jj(a), fin_group: [173147], kassa: [], showTotal: false } }, 45000);
    const rows = Array.isArray(res?.data) ? res.data : [];
    const par = new Map<string, { caissier: string; depIn: number; depOut: number; commission: number }>();
    const pj = new Map<string, { j: string; depIn: number; commission: number }>();
    for (const r of rows) {
      if (Number(r.rowTypeId) !== 0) continue;
      const n = String(r.name || '').replace(/\s*\([^)]*\)\s*$/, '');
      const o = par.get(n) || { caissier: n, depIn: 0, depOut: 0, commission: 0 };
      o.depIn += Number(r.sumDepIn) || 0; o.depOut += Number(r.sumDepOut) || 0; o.commission += Number(r.itogoNachislAgent) || 0;
      par.set(n, o);
      if (/^\d{4}-\d{2}-\d{2}/.test(String(r.dt || ''))) {
        const j = String(r.dt).slice(0, 10), q = pj.get(j) || { j, depIn: 0, commission: 0 };
        q.depIn += Number(r.sumDepIn) || 0; q.commission += Number(r.itogoNachislAgent) || 0; pj.set(j, q);
      }
    }
    const rap: Rapport = { profit: [...par.values()], jours: [...pj.values()].sort((x, y) => x.j.localeCompare(y.j)), at: Date.now() };
    const tout = rapports(); tout[cle] = rap;
    // On ne garde que les 12 rapports les plus récents.
    const cles = Object.keys(tout).sort((x, y) => tout[y].at - tout[x].at).slice(0, 12);
    try { localStorage.setItem(RAP, JSON.stringify(Object.fromEntries(cles.map(k => [k, tout[k]])))); } catch (e) { /* stockage plein */ }
    return rap;
  })();
  enCours.set(cle, p);
  try { return await p; } finally { enCours.delete(cle); }
}

/** Même rapport entre deux dates (incluses). Affiche tout de suite la dernière copie de cette période. */
export async function lireProfitPeriode(de: number, a: number) {
  if (!reel() || etat.role !== 'proprietaire') return;
  const cle = C.dayKey(de) + '_' + C.dayKey(a);
  cleAffichee = cle; site.profitErreur = '';
  const copie = rapports()[cle];
  if (copie) afficher(copie); else { site.profit = []; site.profitJours = []; }
  // Copie de moins de 2 minutes : rien à redemander.
  if (copie && Date.now() - copie.at < 120000) { site.profitCharge = false; return; }
  site.profitCharge = true;
  try { const r = await demanderProfit(de, a, cle); if (r && cleAffichee === cle) afficher(r); }
  catch (e: any) { if (cleAffichee === cle && !copie) site.profitErreur = e.message || 'Lecture impossible.'; }
  if (cleAffichee === cle) site.profitCharge = false;
}

/** Prépare en arrière-plan les rapports des périodes habituelles, pour qu'ils s'ouvrent sans attendre. */
export async function prechargerRapports() {
  if (!reel() || etat.role !== 'proprietaire' || document.hidden) return;
  const d = new Date(), t0 = new Date(d).setHours(0, 0, 0, 0), J = 86400000, now = Date.now();
  const debut = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), prec = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
  const periodes: [number, number][] = [[t0 - 6 * J, now], [debut, now], [t0, now], [prec, debut - 1]];
  const tout = rapports();
  for (const [de, a] of periodes) {
    const cle = C.dayKey(de) + '_' + C.dayKey(a), c = tout[cle];
    // Mois dernier : une fois par jour suffit ; les autres : toutes les 10 minutes.
    if (c && Date.now() - c.at < (a < t0 ? 86400000 : 600000)) continue;
    try { await demanderProfit(de, a, cle); } catch (e) { return; } // AutoMob absent : on réessaiera plus tard
  }
}

/** Détails d'un caissier (en ligne, login, compte, dernière opération) depuis la liste des EPOS du site. */
let listeLue = 0;
export async function lireListeEpos(forcer = false) {
  if (!reel() || etat.role !== 'proprietaire') return;
  // La liste des EPOS change peu : une lecture par AutoMob toutes les 10 minutes suffit.
  if (!forcer && Date.now() - listeLue < 600000) return;
  listeLue = Date.now();
  try {
    const res = await demanderSite('read', { path: '/en/admin/report/cashboxlist', body: { fin_group_id: null, country_id: null, city_id: null, ref_id: null, kassa_id: null, teamId: null } }, 45000);
    const rows = Array.isArray(res?.data) ? res.data : [];
    const par = new Map<number, any>();
    for (const r of rows) { const id = Number((r.cashdeskId && r.cashdeskId[0] && r.cashdeskId[0].name) || r.cashdeskId); if (id) par.set(id, r); }
    const dt = (v: any) => (v ? new Date(String(v).replace(' ', 'T')).getTime() : undefined);
    site.epos = site.epos.map(e => {
      const r = par.get(e.id); if (!r) return e;
      return { ...e, enLigne: r.online === 'Yes', login: r.cashierLogin || undefined, compte: r.balanceRaw != null ? Number(r.balanceRaw) : undefined,
        derniere: dt(r.lastOperationDt), ville: r.cityName || undefined, adresse: r.adress || undefined, cree: dt(r.kassaCreateDt),
        bloque: r.blockTypeName && !/^(no|non|-|none)?$/i.test(String(r.blockTypeName).trim()) ? String(r.blockTypeName) : undefined,
        verifie: r.verifyAgent ? r.verifyAgent === 'Yes' : undefined };
    });
    const actifs = new Set(site.epos.map(e => e.id));
    site.supprimes = [...par.entries()].filter(([id, r]) => r.deleted === 'Yes' && !actifs.has(id))
      .map(([id, r]) => ({ n: String(r.name || id), id, ville: r.cityName || undefined, le: dt(r.kassaDeleteDt) }));
  } catch (e) { /* détails facultatifs */ }
}

export const STATUTS: Record<Statut, [string, string]> = {
  attente: ['En attente', 'retard'], lent: ['En attente d’AutoMob', 'rouge'], cours: ['En cours', 'retard'], paye: ['Payé', 'recu'], erreur: ['Erreur', 'rouge'], local: ['Enregistré seulement', '']
};
