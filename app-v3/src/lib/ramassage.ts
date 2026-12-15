// Ramassage : espèces reçues d'un caissier (paiement « p » rattaché au caissier).
// Fait par Salim : marqué by 's' et col = encaisseur (les espèces restent chez lui jusqu'à la remise).
import { etat } from './etat.svelte';
import { live, ecrire, uid } from './live.svelte';
import { dayKey } from './core';

/** Le ramassage est permis au propriétaire, et à l'opérateur qui a le droit « enc ». */
export const peutEncaisser = () => etat.role === 'proprietaire' || !!Number(etat.perms.enc);

export async function encaisser(agentId: string, caissier: string, m: number, note = 'Ramassage'): Promise<string> {
  const t = Date.now(), id = uid(), j = dayKey(t), proprio = etat.role === 'proprietaire';
  const ligne: Record<string, any> = { k: 'p', a: agentId, c: caissier, m, t, n: note, ...(proprio ? {} : { by: 's', col: etat.reglages.colName }), ...(etat.clos[j] ? { lc: 1 } : {}) };
  if (live.mode === 'pret') return ecrire('pay', j, { o: { [id]: ligne } });
  etat.paiements = [...etat.paiements, { ...ligne, id, day: j }];
  return '';
}
/** Montants proposés pour un ramassage : tout ce qu'il doit, la moitié, puis des montants ronds en dessous. */
export const propositions = (d: number) => [...new Set([d, Math.round(d / 2 / 1000) * 1000, 50000, 100000, 200000, 500000].filter(v => v > 0 && v <= d))].slice(0, 5);
