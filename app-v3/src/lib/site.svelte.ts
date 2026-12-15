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
  // Caissiers du site sans agent Mobcash (paiement « site seulement »).
  seuls: ['Boutique Centre'],
  paiements: [] as PaiementSite[]
});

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
  }, 2600);
}

/** Paye sur le site et compte le dépôt dans Mobcash (un seul geste). Renvoie un message d'erreur ou ''. */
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
