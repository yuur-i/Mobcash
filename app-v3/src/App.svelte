<script lang="ts">
  import { route, aller } from './lib/route.svelte';
  import { etat } from './lib/etat.svelte';
  import Accueil from './screens/Accueil.svelte';
  import Agents from './screens/Agents.svelte';
  import Saisie from './screens/Saisie.svelte';
  import Tournee from './screens/Tournee.svelte';
  import Caisse from './screens/Caisse.svelte';
  import Nav from './components/Nav.svelte';

  let theme = $state(localStorage.getItem('mc-theme') || 'auto');
  $effect(() => {
    if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
    localStorage.setItem('mc-theme', theme);
  });
  const suivant = () => { theme = theme === 'auto' ? 'sombre' : theme === 'sombre' ? 'clair' : 'auto'; };
  const titres: Record<string, string> = { accueil: 'Mobcash', agents: 'Agents', saisie: 'Saisie', tournee: 'Tournée', caisse: 'Caisse' };
</script>

<div class="maquette">Maquette v3 · données d'exemple, rien n'est enregistré</div>
<header>
  <h1>{titres[route.page] || 'Mobcash'}</h1>
  <div class="outils">
    <button class="puce" onclick={() => (etat.role = etat.role === 'proprietaire' ? 'operateur' : 'proprietaire')} aria-label="Changer de rôle">
      {etat.role === 'proprietaire' ? 'adem' : 'Salim'}
    </button>
    <button class="puce" onclick={suivant} aria-label="Thème">{theme === 'auto' ? 'Auto' : theme === 'sombre' ? 'Sombre' : 'Clair'}</button>
  </div>
</header>
<main>
  {#if route.page === 'agents'}<Agents />
  {:else if route.page === 'saisie'}<Saisie />
  {:else if route.page === 'tournee'}<Tournee />
  {:else if route.page === 'caisse'}<Caisse />
  {:else}<Accueil />{/if}
</main>
<Nav page={route.page} {aller} role={etat.role} />

<style>
  .maquette { background: var(--retard-doux); color: var(--retard); font-size: 12.5px; font-weight: 600; text-align: center; padding: 6px 12px; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 6px; max-width: 760px; margin: 0 auto; }
  .outils { display: flex; gap: 8px; }
  main { max-width: 760px; margin: 0 auto; padding: 8px 16px calc(96px + env(safe-area-inset-bottom)); }
</style>
