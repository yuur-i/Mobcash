<script lang="ts">
  import { etat, peutPayer } from '../lib/etat.svelte';
  import { site } from '../lib/site.svelte';
  import { DA, heure, date } from '../lib/format';
  import { route, aller } from '../lib/route.svelte';
  const proprio = $derived(etat.role === 'proprietaire');
  const vue = $derived(route.agent || 'caissiers');
  const ONGLETS = $derived([['caissiers', 'Caissiers'], ['historique', 'Historique'], ...(proprio ? [['profit', 'Profit']] : [])]);
  let q = $state('');
  const agentDe = (n: string) => etat.agents.find(a => (a.cash || []).includes(n))?.n;
  const liste = $derived(site.epos.filter(e => !e.del && (!q || (e.n + ' ' + e.id + ' ' + (agentDe(e.n) || '')).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (site.soldes[a.n] || 0) - (site.soldes[b.n] || 0)));
  const fiche = $derived(site.epos.find(e => e.n === etat.ficheEpos));
  let filtre = $state('');
  const hist = $derived(site.historique.filter(h => !filtre || h.caissier === filtre));
  const jours = $derived.by(() => {
    const m = new Map<string, typeof hist>();
    for (const h of hist) { const d = date(h.t); m.set(d, [...(m.get(d) || []), h]); }
    return [...m];
  });
  let periode = $state(7);
  const prof = $derived(site.profit.map(p => ({ ...p, net: Math.round((p.mises - p.gains) * periode / 30) , mises: Math.round(p.mises * periode / 30) })).sort((a, b) => b.net - a.net));
  const total = $derived(prof.reduce((s, p) => s + p.net, 0));
  const payer = (n: string) => { etat.preCaissier = n; aller('payer'); };
</script>

{#if fiche}
  <button class="puce" onclick={() => (etat.ficheEpos = '')}>‹ Caissiers</button>
  <section class="carte fiche">
    <small class="discret">EPOS #{fiche.id}{agentDe(fiche.n) ? ' · agent ' + agentDe(fiche.n) : ' · site seulement'}</small>
    <h1>{fiche.n}</h1>
    <small class="discret">Solde sur le site</small>
    <b class="chiffre solde" class:rouge={(site.soldes[fiche.n] || 0) < 10000}>{DA(site.soldes[fiche.n] || 0)}</b>
    {#if peutPayer()}<button class="btn principal plein" onclick={() => payer(fiche.n)}>Payer {fiche.n}</button>{/if}
  </section>
  <section class="carte bloc">
    <h2>Derniers dépôts</h2>
    {#each site.historique.filter(h => h.caissier === fiche.n).slice(0, 8) as h (h.id)}
      <div class="rang"><span class="g"><span>{date(h.t)} · {heure(h.t)}</span><small class="discret">#{h.ref.split('#')[1]}</small></span><b class="chiffre">{DA(h.m)}</b></div>
    {:else}<p class="discret">Aucun dépôt récent.</p>{/each}
  </section>
{:else}
  <div class="segments" role="tablist">
    {#each ONGLETS as [v, t]}<button role="tab" aria-selected={vue === v} onclick={() => aller('site/' + v)}>{t}</button>{/each}
  </div>

  {#if vue === 'historique'}
    <div class="filtres">
      <button class="puce" aria-pressed={!filtre} onclick={() => (filtre = '')}>Tous</button>
      {#each site.epos.filter(e => !e.del) as e (e.n)}<button class="puce" aria-pressed={filtre === e.n} onclick={() => (filtre = e.n)}>{e.n}</button>{/each}
    </div>
    {#each jours as [j, lignes] (j)}
      <section class="carte bloc">
        <div class="tete"><h2>{j}</h2><b class="chiffre">{DA(lignes.reduce((s, h) => s + h.m, 0))}</b></div>
        {#each lignes as h (h.id)}
          <div class="rang"><span class="g"><b>{h.caissier}</b><small class="discret">{heure(h.t)} · #{h.ref.split('#')[1]}</small></span><span class="chiffre">{DA(h.m)}</span></div>
        {/each}
      </section>
    {/each}
  {:else if vue === 'profit' && proprio}
    <div class="filtres">{#each [[1, "Aujourd'hui"], [7, '7 jours'], [30, 'Mois']] as [v, t]}<button class="puce" aria-pressed={periode === v} onclick={() => (periode = Number(v))}>{t}</button>{/each}</div>
    <section class="carte total"><small class="discret">Profit net sur la période</small><b class="chiffre" class:recu={total >= 0} class:rouge={total < 0}>{DA(total)}</b></section>
    <section class="carte bloc">
      {#each prof as p (p.caissier)}
        <div class="rang"><span class="g"><b>{p.caissier}</b><small class="discret">mises {DA(p.mises)}</small></span>
          <b class="chiffre" class:recu={p.net >= 0} class:rouge={p.net < 0}>{p.net >= 0 ? '+' : ''}{DA(p.net)}</b></div>
      {/each}
      <p class="note discret">Données d'exemple : la page « Profit report » du site sera branchée quand AutoMob saura la lire.</p>
    </section>
  {:else}
    <input class="recherche" type="search" placeholder="Chercher un caissier, un numéro EPOS, un agent" bind:value={q} />
    <section class="carte">
      {#each liste as e (e.n)}
        <button class="ep" onclick={() => (etat.ficheEpos = e.n)}>
          <span class="g"><b>{e.n}</b><small class="discret">#{e.id} · {agentDe(e.n) || 'site seulement'}</small></span>
          <b class="chiffre" class:rouge={(site.soldes[e.n] || 0) < 10000}>{DA(site.soldes[e.n] || 0)}</b>
        </button>
      {/each}
    </section>
  {/if}
{/if}

<style>
  .segments { display: flex; background: var(--surface); border: 1px solid var(--bord); border-radius: 14px; padding: 4px; margin-bottom: 12px; }
  .segments button { flex: 1; min-height: 42px; border: 0; background: none; border-radius: 10px; font-weight: 600; color: var(--encre-2); cursor: pointer; }
  .segments button[aria-selected='true'] { background: var(--action); color: var(--action-txt); }
  .filtres { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 6px; }
  .filtres .puce { min-height: 40px; }
  .recherche { width: 100%; min-height: 48px; border-radius: 14px; border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-bottom: 12px; }
  .ep, .rang { display: flex; align-items: center; gap: 12px; width: 100%; padding: 13px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; }
  .rang { padding: 11px 0; cursor: default; }
  .ep:last-child, .rang:last-child { border-bottom: 0; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; } small { font-size: 13px; }
  .bloc { padding: 12px 16px; margin-bottom: 12px; }
  .tete { display: flex; justify-content: space-between; align-items: baseline; }
  .fiche { padding: 18px; margin: 12px 0; display: flex; flex-direction: column; gap: 4px; }
  .fiche h1 { margin-bottom: 8px; }
  .solde { font-size: 32px; font-weight: 800; }
  .plein { width: 100%; margin-top: 12px; min-height: 56px; font-size: 17px; }
  .total { padding: 16px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px; }
  .total b { font-size: 28px; font-weight: 800; }
  .note { font-size: 12.5px; margin: 10px 0 0; }
</style>
