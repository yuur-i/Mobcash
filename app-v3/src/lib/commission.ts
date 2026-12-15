// Commission des caissiers (règle d'adem) : 5 % des dépôts + 2 % des retraits, du 1er à la fin du mois.
// Le site crédite cette commission (Profit report) ; la part d'adem = 10 à 20 % selon le caissier (own/cfg taux).
import { etat } from './etat.svelte';
import { live, ecrire } from './live.svelte';

export const TAUX = [10, 12, 15, 18, 20];
export const nomCourt = (caissier: string) => caissier.replace(/^.*? - /, '');
export const commissionDe = (depIn: number, depOut: number) => Math.round(depIn * 0.05 + depOut * 0.02);
export function tauxDe(caissier: string): number {
  const t = Number(etat.reglages.taux?.[nomCourt(caissier)]);
  return t >= 1 && t <= 100 ? t : 20;
}
export const partDe = (caissier: string, commission: number) => Math.round(commission * tauxDe(caissier) / 100);
export const choixTaux = (t: number) => (TAUX.includes(t) ? TAUX : [...TAUX, t].sort((a, b) => a - b));
export async function changerTaux(caissier: string, t: number): Promise<string> {
  const nom = nomCourt(caissier);
  if (live.mode === 'pret') return ecrire('own', 'cfg', { taux: { [nom]: t } });
  etat.reglages = { ...etat.reglages, taux: { ...(etat.reglages.taux || {}), [nom]: t } };
  return '';
}
export const debutMois = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
