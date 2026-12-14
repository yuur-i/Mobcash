<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA } from '../lib/format';
  import { route, aller } from '../lib/route.svelte';
  import LigneOp from '../components/LigneOp.svelte';
  const k = $derived(calcul());
  let q = $state('');
  const liste = $derived(k.A.filter(a => !q || (a.n + ' ' + (a.city || '') + ' ' + (a.cash || []).join(' ')).toLowerCase().includes(q.toLowerCase())));
  const choisi = $derived(k.A.find(a => a.id === route.agent));
  const statut = (a: any) => a.off ? ['désactivé', ''] : a.c.over ? [Math.round(a.c.pct * 100) + ' % de la limite', 'dette'] : a.c.late ? ['retard ' + a.c.since + ' j', 'retard'] : a.c.debt > 0 ? ['en cours', 'recu'] : ['en règle', 'recu'];
</script>

{#if choisi}
  {@const a = choisi}
  <button class="puce" onclick={() => aller('agents')}>‹ Tous les agents</button>
  <section class="carte fiche">
    <div class="tete"><div><h1>{a.n}</h1><small class="discret">{a.city} · {a.tel || 'pas de téléphone'}</small></div>
      <span class="badge {statut(a)[1]}">{statut(a)[0]}</span></div>
    <div class="solde chiffre" class:dette={a.c.debt > 0}>{DA(a.c.debt)}</div>
    <div class="jauge"><div style="inline-size: {Math.min(100, a.c.pct * 100)}%" class:rouge={a.c.over}></div></div>
    <small class="discret">Limite {DA(a.lim)} · paiement attendu tous les {a.days} j · ancienneté : {DA(a.c.age.a)} (0-3 j), {DA(a.c.age.b)} (4-7 j), {DA(a.c.age.c)} (+7 j)</small>
  </section>
  <section class="carte bloc">
    <h2>Reste par caissier</h2>
    {#each Object.entries(a.c.byCash) as [c, m]}
      <div class="caissier"><span>{c}</span><b class="chiffre" class:dette={Number(m) > 0} class:recu={Number(m) < 0}>{DA(Number(m))}</b></div>
    {:else}<p class="discret">Rien à répartir.</p>{/each}
  </section>
  <section class="carte bloc">
    <h2>Relevé</h2>
    {#each [...a.c.lines].reverse() as o (o.id)}<LigneOp {o} jour />{/each}
  </section>
{:else}
  <input class="recherche" type="search" placeholder="Chercher un agent, une ville, un caissier" bind:value={q} />
  <section class="carte">
    {#each liste as a (a.id)}
      <button class="agent" class:off={a.off} onclick={() => aller('agents/' + a.id)}>
        <span class="point {statut(a)[1]}"></span>
        <span class="g"><b>{a.n}</b><small class="discret">{a.city} · {statut(a)[0]}</small></span>
        <span class="chiffre" class:dette={a.c.debt > 0}>{etat.role === 'proprietaire' ? DA(a.c.debt) : ''}</span>
      </button>
    {/each}
  </section>
{/if}

<style>
  .recherche { width: 100%; min-height: 48px; border-radius: var(--rayon); border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-bottom: 12px; }
  .agent { display: flex; align-items: center; gap: 12px; width: 100%; padding: 14px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; }
  .agent:last-child { border-bottom: 0; }
  .agent.off { opacity: .5; }
  .point { width: 10px; height: 10px; border-radius: 50%; background: var(--bord); flex: none; }
  .point.dette { background: var(--dette); } .point.retard { background: var(--retard); } .point.recu { background: var(--action); }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  small { font-size: 13px; }
  .fiche, .bloc { padding: 16px; margin: 12px 0; }
  .tete { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .solde { font-size: 32px; font-weight: 800; margin: 12px 0 8px; }
  .jauge { height: 8px; border-radius: 4px; background: var(--fond); overflow: hidden; margin-bottom: 8px; }
  .jauge div { height: 100%; background: var(--action); } .jauge div.rouge { background: var(--dette); }
  .caissier { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .caissier:last-child { border-bottom: 0; }
</style>
