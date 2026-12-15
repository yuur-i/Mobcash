/* Maquette : simulation du site managment.io (connexion, soldes, file des paiements).
   En vrai : app_site_state(day) pour l'état, app_site_pay(day, dep_id) pour payer ; l'exécuteur (PC d'adem ou téléphone) fait le transfert. */
import { etat } from './etat.svelte';

export type Statut = 'attente' | 'cours' | 'paye' | 'erreur' | 'local';
export interface PaiementSite { id: string; caissier: string; agent: string | null; m: number; t: number; statut: Statut; ref?: string; err?: string }

export const PLAFOND = 500000;
let ref = 1293700;

export const site = $state({
  connecte: true,
  depuis: Date.now() - 12 * 60000,
  maitre: 1240000,
  soldes: { 'Nadir06': 18500, 'Lina Bet': 7200, 'Akli1': 40100, 'Sofi06': 2300, 'Kseur Point': 15800, 'Dihia1': 9100, 'Massi': 0, 'Boutique Centre': 5600 } as Record<string, number>,
  // Caissiers du site sans agent Moby (paiement « site seulement »).
  seuls: ['Boutique Centre'],
  paiements: [] as PaiementSite[],
  // EPOS du site (getimperiumtree) : id du cashdesk, solde, supprimé.
  epos: [
    ['Nadir06', 1293601], ['Lina Bet', 1293602], ['Akli1', 1293640], ['Sofi06', 1319743], ['Kseur Point', 1425246],
    ['Dihia1', 1477118], ['Massi', 1312773, 1], ['Boutique Centre', 1388977]
  ].map(([n, id, del]) => ({ n: n as string, id: id as number, del: !!del })),
  // Historique des dépôts (imperiumhistory), les plus récents en premier.
  historique: [] as { id: string; caissier: string; m: number; t: number; ref: string }[],
  // Rapport de profit par EPOS (données d'exemple : page du site pas encore relevée).
  profit: [] as { caissier: string; mises: number; gains: number }[]
});

{
  const J = 86400000, now = Date.now();
  const noms = ['Lina Bet', 'Akli1', 'Sofi06', 'Nadir06', 'Kseur Point', 'Dihia1', 'Boutique Centre'];
  const montants = [50000, 100000, 150000, 200000, 80000, 300000, 120000];
  let r = 1293500;
  site.historique = Array.from({ length: 22 }, (_, i) => {
    const c = noms[(i * 3) % noms.length];
    return { id: 'h' + i, caissier: c, m: montants[(i * 5) % montants.length], t: now - Math.floor(i / 3) * J - (i % 3) * 3 * 3600000 - 1800000, ref: c + ' #' + ++r };
  });
  site.profit = noms.map((c, i) => ({ caissier: c, mises: 400000 + i * 135000, gains: 330000 + ((i * 97000) % 420000) }));
}

const avancer = (id: string, statut: Statut, extra: Partial<PaiementSite> = {}) => {
  site.paiements = site.paiements.map(p => (p.id === id ? { ...p, statut, ...extra } : p));
};

function executer(p: PaiementSite) {
  setTimeout(() => avancer(p.id, 'cours'), 900);
  setTimeout(() => {
    if (!site.connecte) return avancer(p.id, 'erreur', { err: 'site déconnecté pendant le paiement' });
    site.maitre -= p.m;
    site.soldes[p.caissier] = (site.soldes[p.caissier] || 0) + p.m;
    avancer(p.id, 'paye', { ref: p.caissier + ' #' + ++ref });
    site.historique = [{ id: p.id, caissier: p.caissier, m: p.m, t: Date.now(), ref: p.caissier + ' #' + ref }, ...site.historique];
  }, 2600);
}

/** Paye sur le site et compte le dépôt dans Moby (un seul geste). Renvoie un message d'erreur ou ''. */
export function payer(caissier: string, agent: string | null, m: number): string {
  if (!(m > 0)) return 'Montant vide.';
  if (m > PLAFOND) return 'Plafond de 500 000 DA par paiement dépassé.';
  const id = crypto.randomUUID();
  const p: PaiementSite = { id, caissier, agent, m, t: Date.now(), statut: site.connecte ? 'attente' : 'local' };
  if (agent) etat.depots = [...etat.depots, { id, kind: 'dep', a: agent, c: caissier, m, t: p.t, by: etat.role === 'proprietaire' ? 'o' : 's', day: '' }];
  site.paiements = [p, ...site.paiements];
  if (site.connecte) executer(p);
  return '';
}

export function repayer(id: string) {
  const p = site.paiements.find(x => x.id === id);
  if (!p || !site.connecte) return;
  avancer(id, 'attente', { err: undefined });
  executer(p);
}

export const STATUTS: Record<Statut, [string, string]> = {
  attente: ['En attente', 'retard'], cours: ['En cours', 'retard'], paye: ['Payé', 'recu'], erreur: ['Erreur', 'rouge'], local: ['Enregistré seulement', '']
};
