<script lang="ts">
  import { route, aller } from './lib/route.svelte';
  import { etat, peutPayer } from './lib/etat.svelte';
  import { site } from './lib/site.svelte';
  import { appliquer } from './lib/theme.svelte';
  import { DA } from './lib/format';
  import Accueil from './screens/Accueil.svelte';
  import Site from './screens/Site.svelte';
  import Payer from './screens/Payer.svelte';
  import Dettes from './screens/Dettes.svelte';
  import Journal from './screens/Journal.svelte';
  import Plus from './screens/Plus.svelte';
  import Saisie from './screens/Saisie.svelte';
  import Tournee from './screens/Tournee.svelte';
  import Caisse from './screens/Caisse.svelte';
  import Salim from './screens/Salim.svelte';
  import Rapports from './screens/Rapports.svelte';
  import Reglages from './screens/Reglages.svelte';
  import Import from './screens/Import.svelte';
  import { auto as importAuto } from './lib/rapprochement';
  import Nav from './components/Nav.svelte';
  import Connexion from './screens/Connexion.svelte';
  import { live, demarrer } from './lib/live.svelte';
  import { lireEtat, lireHistorique, viderDemo } from './lib/site.svelte';
  import { onMount } from 'svelte';
  import { onglets, ongletDe, balayage, balayable } from './lib/onglets';

  onMount(() => { demarrer(); });
  // Après une connexion faite depuis l'écran de connexion.
  $effect(() => { if (live.mode === 'pret' && !lance) { lance = true; viderDemo(); lireEtat(); lireHistorique(30).then(importAuto); setInterval(lireEtat, 30000); setInterval(() => lireHistorique(30).then(importAuto), 300000); } });
  let lance = false;

  appliquer();
  const page = $derived(!route.page || (route.page === 'payer' && !peutPayer()) || (route.page === 'site' && etat.role !== 'proprietaire') ? 'accueil' : route.page);
  const titres: Record<string, string> = { accueil: 'Moby', site: 'Site managment', payer: 'Payer', dettes: 'Dettes', journal: "Journal du jour", plus: 'Plus', saisie: 'Saisie manuelle', tournee: 'Tournée', caisse: 'Caisse', rapports: 'Rapports', reglages: 'Réglages', import: 'Import et rapprochement', salim: 'Contrôle de ' + (etat.reglages.colName || 'Salim') };
  // Balayer à gauche ou à droite passe à l'onglet voisin (même ordre que la barre du bas).
  let depart: { x: number; y: number; t: number } | null = null;
  let sens = $state(0);
  function debut(e: TouchEvent) {
    const t = e.touches[0];
    depart = e.touches.length === 1 && balayable(e.target) ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
  }
  function fin(e: TouchEvent) {
    if (!depart) return;
    const t = e.changedTouches[0], d = balayage(t.clientX - depart.x, t.clientY - depart.y, Date.now() - depart.t);
    depart = null;
    if (!d) return;
    const liste = onglets(etat.role, peutPayer()).map(o => o.p as string);
    const i = liste.indexOf(ongletDe(page, etat.role)), j = i - d;
    if (i < 0 || j < 0 || j >= liste.length) return;
    allerOnglet(liste[j]);
  }
  // L'écran arrive du côté de l'onglet choisi, que ce soit par balayage ou par la barre.
  function allerOnglet(p: string) {
    const liste = onglets(etat.role, peutPayer()).map(o => o.p as string);
    sens = Math.sign(liste.indexOf(p) - liste.indexOf(ongletDe(page, etat.role)));
    aller(p);
    setTimeout(() => (sens = 0), 300);
  }
  const minutes = $derived(Math.max(1, Math.round((Date.now() - site.depuis) / 60000)));
</script>

{#if live.mode === 'demarrage' || live.mode === 'connexion' || live.mode === 'code'}
  <Connexion />
{:else}
{#if live.mode === 'demo'}<div class="maquette">Démo · données d'exemple, rien n'est envoyé</div>{/if}
{#if live.mode === 'pret' && (!live.enLigne || live.attente)}<div class="maquette">{!live.enLigne ? 'Hors ligne · ' : ''}{live.attente ? live.attente + ' saisie(s) en attente d’envoi' : 'nouvel essai automatique'}</div>{/if}
{#if peutPayer() && page !== 'accueil'}
  <button class="bandeau" class:coupe={!site.connecte} onclick={() => etat.role === 'proprietaire' && aller('site')}>
    <span class="point"></span>
    {site.connecte ? 'managment.io fonctionne sur Moby' + (etat.role === 'proprietaire' ? ' · maître ' + DA(site.maitre) : '') : 'managment.io déconnecté depuis ' + minutes + ' min · les paiements attendent'}
  </button>
{/if}
<header>
  <h1>{titres[page] || 'Moby'}</h1>
  {#if live.mode === 'demo'}
    <button class="puce" onclick={() => (etat.role = etat.role === 'proprietaire' ? 'operateur' : 'proprietaire')} aria-label="Changer de rôle (démo)">
      Vue : {etat.role === 'proprietaire' ? 'adem' : 'Salim'}
    </button>
  {:else if live.charge}<span class="discret">Chargement…</span>{/if}
</header>
<main ontouchstart={debut} ontouchend={fin} ontouchcancel={() => (depart = null)}>
  {#key page}<div class="vue" class:depuis-droite={sens > 0} class:depuis-gauche={sens < 0}>
  {#if page === 'accueil'}<Accueil />
  {:else if page === 'site'}<Site />
  {:else if page === 'payer'}<Payer />
  {:else if page === 'dettes'}<Dettes />
  {:else if page === 'journal'}<Journal />
  {:else if page === 'plus'}<Plus />
  {:else if page === 'saisie'}<Saisie />
  {:else if page === 'tournee'}<Tournee />
  {:else if page === 'caisse' && etat.role === 'proprietaire'}<Caisse />
  {:else if page === 'salim' && etat.role === 'proprietaire'}<Salim />
  {:else if page === 'rapports' && etat.role === 'proprietaire'}<Rapports />
  {:else if page === 'reglages' && etat.role === 'proprietaire'}<Reglages />
  {:else if page === 'import' && etat.role === 'proprietaire'}<Import />
  {:else}<Accueil />{/if}
  </div>{/key}
</main>
<Nav {page} aller={allerOnglet} role={etat.role} paye={peutPayer()} />
{/if}

<style>
  .maquette { background: var(--retard-doux); color: var(--retard); font-size: 12px; font-weight: 600; text-align: center; padding: 4px 12px; }
  .bandeau { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; border: 0; padding: 7px 12px; font-size: 13px; font-weight: 600;
             background: var(--action-doux); color: var(--action); cursor: pointer; }
  .bandeau.coupe { background: var(--rouge-doux); color: var(--rouge); }
  .point { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 6px; max-width: 760px; margin: 0 auto; }
  h1 { font-size: 26px; }
  main { touch-action: pan-y; min-height: 70vh; }
  .vue { animation: entree .22s ease-out; }
  .vue.depuis-droite { animation-name: droite; } .vue.depuis-gauche { animation-name: gauche; }
  @keyframes entree { from { opacity: 0; } }
  @keyframes droite { from { opacity: .3; transform: translateX(36px); } }
  @keyframes gauche { from { opacity: .3; transform: translateX(-36px); } }
  @media (prefers-reduced-motion: reduce) { .vue { animation: none !important; } }
  main { max-width: 760px; margin: 0 auto; padding: 8px 16px calc(96px + env(safe-area-inset-bottom)); }
</style>
