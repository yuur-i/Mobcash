/* Rapprochement des dépôts du site (lus par AutoMob, ou fichier CSV « Deposit history ») avec les dépôts de Moby.
   Même logique et mêmes clés que l'import CSV de la v2 (C.reconcile, mg) : importer deux fois ne crée aucun doublon. */
import * as C from './core';
import { etat } from './etat.svelte';
import { site, relier } from './site.svelte';
import { live, ecrire, uid } from './live.svelte';

export type LigneSite = { t: number; epos: string; key: string; m: number; mg: string };
const nk = (s: any) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const H12 = 12 * 3600000;

/** Dépôts du site déjà synchronisés par AutoMob (30 derniers jours), au format de l'import CSV. */
export function lignesAutoMob(): LigneSite[] {
  return site.historique.filter(h => h.m > 0 && h.at).map(h => {
    const key = C.eposKey(h.caissier), m = Math.round(h.m);
    return { t: h.t, epos: C.eposName(h.caissier), key, m, mg: 'm' + String(h.at).replace(/\D/g, '').slice(0, 14) + key.slice(0, 14) + m };
  }).sort((a, b) => a.t - b.t);
}

/** Compte du site → agent et caissier : liaisons enregistrées (agents.ep), sinon la correspondance des noms de Moby. */
export function carte(lignes: LigneSite[]): Record<string, { a: string; c: string } | null> {
  const map: Record<string, { a: string; c: string } | null> = {};
  for (const a of etat.agents as any[]) if (!a.del) for (const k in (a.ep || {})) map[k] = { a: a.id, c: a.ep[k] || '' };
  const ign = (etat.reglages as any).ign || {};
  for (const l of lignes) {
    if (l.key in map) continue;
    if (ign[l.key]) { map[l.key] = null; continue; }
    const e = site.epos.find(x => C.eposKey(x.n) === l.key);
    const r = relier(e ? e.n : l.epos);
    map[l.key] = r ? { a: r.a.id, c: r.c } : null;
  }
  return map;
}

export type Resultat = { n: number; skip: number; ign: number; match: any[]; miss: any[]; extra: any[]; douteux: any[] };

/** Compare à partir de `de`. Un manquant qui a une saisie proche (même agent, même montant, moins de 12 h, autre caissier) est mis à part. */
export function analyser(lignes: LigneSite[], de: number): Resultat {
  const map = carte(lignes);
  const r: any = C.reconcile(lignes, etat.depots, map, de);
  const pris = new Set(r.match.map((x: any) => x.dep.id));
  const douteux: any[] = [], miss: any[] = [];
  for (const x of r.miss) {
    const proche = etat.depots.find((d: any) => !d.x && !d.mg && !pris.has(d.id) && d.a === x.a && d.m === x.row.m && Math.abs(d.t - x.row.t) < H12);
    if (proche) { pris.add(proche.id); douteux.push({ ...x, dep: proche }); } else miss.push(x);
  }
  r.extra = r.extra.filter((d: any) => !pris.has(d.id));
  return { ...r, miss, douteux };
}

/** Début de la période « depuis le dernier import » : dernier dépôt déjà relié au site, sinon aujourd'hui. */
export function dernierImport(): number {
  return etat.depots.reduce((m: number, d: any) => (d.mg && d.t > m ? d.t : m), 0);
}

/** Enregistre : valide les saisies qui correspondent (ver + mg) et ajoute les dépôts manquants cochés. */
export async function enregistrer(r: Resultat, ajouter: any[], valider: any[] = r.match): Promise<string> {
  const dep: Record<string, any> = {}, ver: Record<string, any> = {};
  for (const x of valider) { (dep[x.dep.day] = dep[x.dep.day] || {})[x.dep.id] = { mg: x.row.mg }; (ver[x.dep.day] = ver[x.dep.day] || {})[x.dep.id] = 1; }
  for (const x of ajouter) {
    const j = C.dayKey(x.row.t);
    (dep[j] = dep[j] || {})[uid()] = { a: x.a, c: x.c, m: x.row.m, t: x.row.t, by: 'o', mg: x.row.mg, n: 'Site management' };
  }
  if (live.mode !== 'pret') return '';
  for (const j in dep) { const e = await ecrire('dep', j, { o: dep[j] }); if (e) return e; }
  for (const j in ver) { const e = await ecrire('ver', j, { o: ver[j] }); if (e) return e; }
  return '';
}

/** Rapprochement automatique (réglage own/cfg autoImp) : fait par le serveur toutes les 10 min (fonction moby-ops,
    mêmes règles), même quand Moby est fermée. Moby ne le fait plus elle-même : deux imports en même temps
    pourraient ajouter deux fois le même dépôt. `autoLocal` reste pour un essai manuel. */
export async function auto(): Promise<{ v: number; a: number } | null> { return null; }
let enCours = false;
export async function autoLocal(): Promise<{ v: number; a: number } | null> {
  if (enCours || live.mode !== 'pret' || etat.role !== 'proprietaire' || !(etat.reglages as any).autoImp) return null;
  enCours = true;
  try {
    const de = Math.max(dernierImport() + 1, Number((etat.reglages as any).autoImpDe) || 0, new Date().setHours(0, 0, 0, 0) - 2 * 86400000);
    const r = analyser(lignesAutoMob(), de);
    if (!r.match.length && !r.miss.length) return { v: 0, a: 0 };
    const e = await enregistrer(r, r.miss);
    return e ? null : { v: r.match.length, a: r.miss.length };
  } finally { enCours = false; }
}

export { nk };

/* ---------- Profit report (CSV) : commission créditée par agent, comme la v2 (own k:'m', part agent déduite en pay k:'c'). ---------- */
export function commissions(rep: any) {
  const lignes = rep.list.map((r: any) => ({ t: 0, epos: r.epos, key: r.key, m: 0, mg: '' }));
  const map = carte(lignes);
  const by: Record<string, { dep: number; wd: number; com: number }> = {}; let ign = 0;
  for (const r of rep.list) { const tg = map[r.key]; if (!tg) { ign += r.credited; continue; } const g = by[tg.a] = by[tg.a] || { dep: 0, wd: 0, com: 0 }; g.dep += r.dep; g.wd += r.wd; g.com += r.credited; }
  const rows = Object.keys(by).map(id => {
    const a: any = etat.agents.find((x: any) => x.id === id) || { id, n: '?' }, g = by[id], c = C.commission(a, 0, 0, Math.round(g.com));
    return { a, g, c, fait: etat.tresorerie.some((o: any) => o.k === 'm' && !o.x && o.a === id && o.month === rep.label) };
  }).sort((x, y) => y.c.com - x.c.com);
  return { rows, ign };
}
export async function enregistrerCommissions(rep: any, rows: any[]): Promise<string> {
  const now = Date.now(), pay: any = {}, own: any = {}, day = C.dayKey(now);
  rows.forEach((x, i) => {
    const op: any = { k: 'm', a: x.a.id, month: rep.label, dep: Math.round(x.g.dep), wd: Math.round(x.g.wd), com: x.c.com, mine: x.c.mine, side: x.c.side, his: x.c.his, mode: x.a.mode === 'cash' ? 'cash' : 'deduct', t: now + i, src: 'site' };
    if (op.mode === 'deduct' && op.side > 0) { op.payId = uid(); op.payDay = day; pay[op.payId] = { k: 'c', a: x.a.id, m: op.side, t: now + i, n: 'Commission ' + rep.label }; }
    own[uid()] = op;
  });
  if (live.mode !== 'pret') return '';
  if (Object.keys(pay).length) { const e = await ecrire('pay', day, { o: pay }); if (e) return e; }
  return ecrire('own', C.monthKey(now), { o: own });
}
