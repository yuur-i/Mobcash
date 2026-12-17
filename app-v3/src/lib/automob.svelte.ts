/* État résumé d'AutoMob pour l'accueil (rpc automob_state, relu chaque minute tant que Moby est ouverte). */
import { live, client } from './live.svelte';

export const automob = $state({ connu: false, muetMin: 0, deconnecte: false, batterie: null as number | null, charge: false });

export async function lireAutoMob() {
  if (live.mode !== 'pret') return;
  try {
    const r = await client().rpc('automob_state');
    const a = !r.error && r.data && r.data[0];
    if (!a) { automob.connu = false; return; }
    automob.connu = true;
    automob.muetMin = a.age_s >= 600 ? Math.round(a.age_s / 60) : 0;
    automob.deconnecte = a.info?.logged_in === false;
    automob.batterie = typeof a.info?.battery === 'number' ? a.info.battery : null;
    automob.charge = !!a.info?.charging;
  } catch (e) { /* hors ligne */ }
}
