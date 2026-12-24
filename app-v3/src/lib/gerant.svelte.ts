/* Écran du gérant (Sam) : ses caissiers, ses dépôts, ses ramassages. Tout passe par gerant_vue / gerant_payer /
   gerant_encaisser / gerant_annuler (supabase-gerant.sql) : la base décide des plafonds, l'écran ne fait que les afficher. */
import * as C from './core';
import { etat } from './etat.svelte';
import { live, client, uid, horsLigneErr } from './live.svelte';

export interface Vue {
  agent: any; droits: { pay: number; enc: number; max: number; jour: number; col: string }; jour: string; clos: boolean; utilise: number; dette: number; en_main: number;
  connecte: boolean; soldes: Record<string, number | null>; dep: any[]; pay: any[]; remises: { id: string; m: number; t: number }[]; site: Record<string, { s: string; at: string; e?: string }>;
}
export const ger = $state({ vue: null as Vue | null, enLigne: true, refuse: false });
const COPIE = 'moby-gerant';

export const ERREURS: Record<string, string> = {
  interdit: 'adem a coupé ce droit pour votre compte.', demande: 'Demande illisible. Réessayez.', desactive: 'Votre compte est désactivé. Voyez avec adem.',
  caissier: 'Ce caissier n’est pas dans votre liste.', caissier_inconnu: 'Ce caissier n’est pas relié au site. Voyez avec adem.', montant: 'Montant invalide.',
  cloture: 'La journée est clôturée. Réessayez demain ou voyez avec adem.', plafond: 'Au-dessus de votre maximum par dépôt. Demandez à adem.',
  plafond_jour: 'Vous dépassez votre maximum du jour. Demandez à adem.', limite: 'Votre limite de dette est atteinte. Remettez des espèces à adem pour continuer.',
  introuvable: 'Ce ramassage ne peut plus être annulé.', remis: 'Cet argent a déjà été remis à adem. Voyez avec lui.', reseau: 'Pas de réseau. Réessayez : rien ne sera compté deux fois.'
};

/** Dette par caissier et lignes, avec les mêmes règles de calcul que l'app d'adem. */
export function calculGerant(v: Vue) {
  const dep = v.dep.map(d => ({ ...d, kind: 'dep' }));
  const c = C.calcAgent(v.agent, dep, v.pay, Date.now());
  const lim = Number(v.agent.lim) || 0, engage = v.dette + v.en_main;
  const resteJour = Math.max(0, v.droits.jour - v.utilise), resteLimite = lim > 0 ? Math.max(0, lim - engage) : Infinity;
  return { byCash: c.byCash as Record<string, number>, engage, lim, resteJour, resteLimite, possible: Math.min(v.droits.max, resteJour, resteLimite),
    lignes: [...dep, ...v.pay, ...v.remises.map(r => ({ ...r, k: 'h' }))].sort((x: any, y: any) => y.t - x.t) as any[] };
}

export async function lire() {
  if (live.mode === 'demo') { if (!ger.vue) ger.vue = exemple(); return; }
  if (!ger.vue) try { ger.vue = JSON.parse(localStorage.getItem(COPIE) || 'null'); } catch (e) { /* copie illisible */ }
  let r: any; try { r = await client().rpc('gerant_vue'); } catch (e) { r = { error: e }; }
  if (r.error) {
    ger.refuse = r.error.code === '42501'; ger.enLigne = ger.refuse;
    if (ger.refuse) { ger.vue = null; localStorage.removeItem(COPIE); }
    return;
  }
  ger.vue = r.data; ger.enLigne = true; ger.refuse = false;
  try { localStorage.setItem(COPIE, JSON.stringify(r.data)); } catch (e) { /* stockage plein */ }
}

let suivi: ReturnType<typeof setTimeout> | null = null, fin = 0;
/** Après un dépôt : relit toutes les 2 s, pendant 60 s au plus, tant qu'un dépôt est en route. */
function suivre() {
  fin = Date.now() + 60000; if (suivi) return;
  const tour = async () => { await lire(); const v = ger.vue; suivi = v && Date.now() < fin && Object.values(v.site).some(s => s.s === 'pending' || s.s === 'paying') ? setTimeout(tour, 2000) : null; };
  suivi = setTimeout(tour, 1500);
}

export const nouvelId = () => uid();
/** Renvoie 'ok' ou un code. Le même id peut être renvoyé après une coupure : la base ne compte qu'une fois. */
async function appeler(fn: string, args: any): Promise<string> {
  let r: any; try { r = await client().rpc(fn, args); } catch (e) { r = { error: e }; }
  if (r.error) return horsLigneErr(r.error) ? 'reseau' : r.error.code === '42501' ? 'interdit' : 'demande';
  await lire();
  return r.data;
}
export async function envoyer(id: string, c: string, m: number, force: boolean): Promise<string> {
  if (live.mode === 'demo') {
    const v = ger.vue!; v.dep.push({ id, a: v.agent.id, c, m, t: Date.now(), by: 'g' }); v.dette += m; v.utilise += m;
    v.site[id] = { s: 'pending', at: new Date().toISOString() };
    setTimeout(() => { if (ger.vue) { ger.vue.site[id].s = 'paid'; ger.vue.soldes[c] = (ger.vue.soldes[c] || 0) + m; } }, 2500);
    return 'ok';
  }
  const r = await appeler('gerant_payer', { p_id: id, p_c: c, p_m: m, p_force: force });
  if (r === 'ok') suivre();
  return r;
}
export async function ramasser(id: string, c: string, m: number, note: string, force: boolean): Promise<string> {
  if (live.mode === 'demo') { const v = ger.vue!; v.pay.push({ id, k: 'p', a: v.agent.id, c, m, t: Date.now(), by: 'g', col: v.droits.col, n: note || 'Ramassage' }); v.dette -= m; v.en_main += m; return 'ok'; }
  return appeler('gerant_encaisser', { p_id: id, p_c: c, p_m: m, p_note: note, p_force: force });
}
export async function annuler(id: string): Promise<string> {
  if (live.mode === 'demo') { const v = ger.vue!, o = v.pay.find(p => p.id === id); if (o) { o.x = 1; v.dette += o.m; v.en_main -= o.m; } return 'ok'; }
  return appeler('gerant_annuler', { p_id: id });
}

function exemple(): Vue {
  const a = etat.agents.find(x => x.id === 'a1')!, col = a.n;
  const dep = etat.depots.filter(d => d.a === 'a1').map(d => ({ ...d })), pay = etat.paiements.filter(p => p.a === 'a1').map(p => ({ ...p }));
  return { agent: { ...a, lim: 1200000 }, droits: { pay: 1, enc: 1, max: 500000, jour: 1000000, col }, jour: C.dayKey(Date.now()), clos: false, utilise: 0, dette: C.calcAgent(a, dep, pay, Date.now()).debt, en_main: 40000,
    connecte: true, soldes: { 'Nadir06': 18500, 'Lina Bet': 7200 }, dep, pay, remises: [], site: {} };
}
