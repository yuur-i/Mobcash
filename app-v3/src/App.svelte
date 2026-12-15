<script lang="ts">
  import { route, aller } from './lib/route.svelte';
  import { etat, peutPayer } from './lib/etat.svelte';
  import { site } from './lib/site.svelte';
  import { appliquer } from './lib/theme.svelte';
  import { DA } from './lib/format';
  import Payer from './screens/Payer.svelte';
  import Dettes from './screens/Dettes.svelte';
  import Journal from './screens/Journal.svelte';
  import Plus from './screens/Plus.svelte';
  import Saisie from './screens/Saisie.svelte';
  import Tournee from './screens/Tournee.svelte';
  import Caisse from './screens/Caisse.svelte';
  import Nav from './components/Nav.svelte';

  appliquer();
  // Écran d'accueil selon le rôle : adem paye, Salim fait la tournée.
  const accueil = $derived(etat.role === 'proprietaire' ? 'payer' : 'tournee');
  const page = $derived(!route.page || route.page === 'accueil' || (route.page === 'payer' && !peutPayer()) ? accueil : route.page);
  const titres: Record<string, string> = { payer: 'Payer', dettes: 'Dettes', journal: "Journal du jour", plus: 'Plus', saisie: 'Saisie manuelle', tournee: 'Tournée', caisse: 'Caisse' };
  const minutes = $derived(Math.max(1, Math.round((Date.now() - site.depuis) / 60000)));
</script>

<div class="maquette">Moby (maquette) · données d'exemple, rien n'est envoyé</div>
{#if peutPayer()}
  <button class="bandeau" class:coupe={!site.connecte} onclick={() => etat.role === 'proprietaire' && aller('plus')}>
    <span class="point"></span>
    {site.connecte ? 'Site connecté' + (etat.role === 'proprietaire' ? ' · maître ' + DA(site.maitre) : '') : 'Site déconnecté depuis ' + minutes + ' min · les paiements attendent'}
  </button>
{/if}
<header>
  <h1>{titres[page] || 'Moby'}</h1>
  <button class="puce" onclick={() => (etat.role = etat.role === 'proprietaire' ? 'operateur' : 'proprietaire')} aria-label="Changer de rôle (maquette)">
    Vue : {etat.role === 'proprietaire' ? 'adem' : 'Salim'}
  </button>
</header>
<main>
  {#if page === 'payer'}<Payer />
  {:else if page === 'dettes'}<Dettes />
  {:else if page === 'journal'}<Journal />
  {:else if page === 'plus'}<Plus />
  {:else if page === 'saisie'}<Saisie />
  {:else if page === 'tournee'}<Tournee />
  {:else if page === 'caisse' && etat.role === 'proprietaire'}<Caisse />
  {:else}<Dettes />{/if}
</main>
<Nav {page} {aller} role={etat.role} paye={peutPayer()} />

<style>
  .maquette { background: var(--retard-doux); color: var(--retard); font-size: 12px; font-weight: 600; text-align: center; padding: 4px 12px; }
  .bandeau { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; border: 0; padding: 7px 12px; font-size: 13px; font-weight: 600;
             background: var(--action-doux); color: var(--action); cursor: pointer; }
  .bandeau.coupe { background: var(--rouge-doux); color: var(--rouge); }
  .point { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 6px; max-width: 760px; margin: 0 auto; }
  h1 { font-size: 26px; }
  main { max-width: 760px; margin: 0 auto; padding: 8px 16px calc(96px + env(safe-area-inset-bottom)); }
</style>
