<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { site, STATUTS } from '../lib/site.svelte';
  import LigneOp from '../components/LigneOp.svelte';
  const k = $derived(calcul());
  const nom = (id: string) => etat.agents.find(a => a.id === id)?.n || '?';
  let filtre = $state('tout');
  const FILTRES = [['tout', 'Tout'], ['dep', 'Dépôts'], ['enc', 'Encaissements'], ['site', 'Payés sur le site']];
  const statutSite = (id: string) => site.paiements.find(p => p.id === id);
  const lignes = $derived(k.aujourdhui.filter(o =>
    (etat.role === 'proprietaire' || o.by === 's' || o.col === etat.reglages.colName) &&
    (filtre === 'tout' || (filtre === 'dep' && o.kind === 'dep') || (filtre === 'enc' && o.k === 'p') || (filtre === 'site' && statutSite(o.id)))));
</script>

<div class="filtres">{#each FILTRES as [v, t]}<button class="puce" aria-pressed={filtre === v} onclick={() => (filtre = v)}>{t}</button>{/each}</div>
<section class="carte bloc">
  {#each lignes as o (o.id)}
    <LigneOp {o} nom={nom(o.a)} annulable={!!o.a} />
    {#if statutSite(o.id)}{@const p = statutSite(o.id)!}<div class="site"><span class="badge {STATUTS[p.statut][1]}">Site : {STATUTS[p.statut][0]}</span></div>{/if}
  {:else}<p class="discret">Rien aujourd'hui pour ce filtre.</p>{/each}
</section>

<style>
  .filtres { display: flex; gap: 8px; flex-wrap: wrap; padding-bottom: 6px; margin-bottom: 4px; }
  .filtres .puce { min-height: 40px; }
  .bloc { padding: 4px 16px; }
  .site { margin: -6px 0 10px; }
</style>
