/* État de l'app et valeurs calculées avec core (mêmes règles que la v2). Maquette : données d'exemple en mémoire. */
import * as C from './core';
import * as X from './exemple';

export const etat = $state({
  agents: X.agents, depots: X.depots, paiements: X.paiements, tresorerie: X.tresorerie, promesses: X.promesses,
  reglages: X.reglages as Record<string, any>, role: 'proprietaire' as 'proprietaire' | 'operateur' | 'gerant', valides: new Set<string>(), preCaissier: '', preMode: '' as '' | 'encaisser', ficheEpos: '', permPay: true, perms: {} as Record<string, any>, clos: {} as Record<string, any>
});

/** Droit de payer sur le site : adem, ou Salim avec perms.pay=1 (can_pay_site() en base). */
export const peutPayer = () => etat.role === 'proprietaire' || etat.permPay;

export const verifie = (d: C.Ligne) => d.by === 'o' || d.imp || etat.valides.has(d.id);

export function calcul() {
  const now = Date.now();
  const A: C.Agent[] = etat.agents.filter(a => !a.del).map(a => ({ ...a, c: C.calcAgent(a, etat.depots, etat.paiements, now) }) as C.Agent)
    .sort((x, y) => (x.off ? 1 : 0) - (y.off ? 1 : 0) || y.c.debt - x.c.debt);
  const permis = (id: string) => etat.role === 'proprietaire' || !(etat.perms.ag?.length) || etat.perms.ag.includes(id);
  const actifs = A.filter(a => !a.off && permis(a.id));
  const aValider = etat.depots.filter(d => !d.x && !verifie(d));
  const debut = new Date(); debut.setHours(0, 0, 0, 0);
  const t0 = debut.getTime();
  const mois = new Date(debut.getFullYear(), debut.getMonth(), 1).getTime();
  const tresor = C.treasury(etat.reglages, etat.depots, etat.paiements, etat.tresorerie, [mois, now + 1]);
  const risque = C.riskRank(actifs, etat.promesses, etat.paiements, now);
  const plan = C.tourPlan(actifs, etat.promesses, etat.paiements, now, etat.reglages.tourMin);
  const route = C.routeOrder(plan.map(r => r.a), etat.reglages.tourStart);
  const encaisseur = C.collectorDay(etat.reglages.colName, etat.paiements, etat.tresorerie, t0, t0 + C.DAY);
  return {
    A, actifs, aValider, tresor, risque, plan, route, encaisseur,
    detteTotale: actifs.reduce((s, a) => s + Math.max(0, a.c.debt), 0),
    retards: actifs.filter(a => a.c.late).length,
    horsLimite: actifs.filter(a => a.c.over).length,
    aujourdhui: [...etat.depots, ...etat.paiements].filter(o => o.t >= t0).sort((x, y) => y.t - x.t)
  };
}
