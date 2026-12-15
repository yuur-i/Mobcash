<script lang="ts">
  import { etat } from '../lib/etat.svelte';
  import { site } from '../lib/site.svelte';
  import { theme, appliquer } from '../lib/theme.svelte';
  import { aller } from '../lib/route.svelte';
  import { DA } from '../lib/format';
  const proprio = $derived(etat.role === 'proprietaire');
  const entrees = $derived(proprio
    ? [['caisse', 'Caisse', 'Trésorerie du mois, USDT, dépenses'], ['saisie', 'Saisie manuelle', 'Dépôt ou paiement sans le site, correction'], ['tournee', 'Tournée de Salim', 'Arrêts du jour et encaissements']]
    : [['saisie', 'Saisie manuelle', 'Dépôt ou encaissement sans le site']]);
  const THEMES = [['auto', 'Comme le téléphone'], ['clair', 'Clair'], ['sombre', 'Sombre']];
</script>

<section class="carte">
  {#each entrees as [p, t, d]}
    <button class="rang" onclick={() => aller(p)}><span class="g"><b>{t}</b><small class="discret">{d}</small></span><span aria-hidden="true">›</span></button>
  {/each}
</section>

{#if proprio}
  <h2>Site managment.io</h2>
  <section class="carte bloc">
    <div class="tete"><b class:recu={site.connecte} class:rouge={!site.connecte}>{site.connecte ? 'Connecté' : 'Déconnecté'}</b>
      <button class="btn secondaire" onclick={() => (site.connecte = !site.connecte)}>Simuler {site.connecte ? 'une coupure' : 'le retour'}</button></div>
    <div class="solde"><span>Compte maître</span><b class="chiffre">{DA(site.maitre)}</b></div>
    {#each Object.entries(site.soldes) as [c, m]}<div class="solde"><span class="discret">{c}</span><span class="chiffre">{DA(m)}</span></div>{/each}
  </section>
{/if}

{#if proprio}
  <h2>Droits de Salim</h2>
  <label class="carte bloc droit"><input type="checkbox" bind:checked={etat.permPay} /> <span class="g"><b>Payer sur le site</b><small class="discret">Salim voit l'écran Payer, sans le solde du compte maître</small></span></label>
{/if}

<h2>Thème</h2>
<div class="choix">{#each THEMES as [v, t]}<button class="puce" aria-pressed={theme.v === v} onclick={() => { theme.v = v; appliquer(); }}>{t}</button>{/each}</div>

<style>
  h2 { margin-top: 18px; }
  .rang { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 64px; padding: 12px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; font-size: 20px; color: var(--encre-2); }
  .rang:last-child { border-bottom: 0; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; color: var(--encre); font-size: 17px; }
  small { font-size: 13px; }
  .bloc { padding: 14px 16px; }
  .tete { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .solde { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--bord); }
  .solde:last-child { border-bottom: 0; }
  .droit { display: flex; align-items: center; gap: 12px; cursor: pointer; }
  .droit input { width: 22px; height: 22px; accent-color: var(--action); }
  .choix { display: flex; gap: 8px; flex-wrap: wrap; }
  .choix .puce { min-height: 44px; }
</style>
