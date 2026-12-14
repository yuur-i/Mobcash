<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA } from '../lib/format';
  import { aller } from '../lib/route.svelte';
  import LigneOp from '../components/LigneOp.svelte';
  const k = $derived(calcul());
  const nom = (id: string) => etat.agents.find(a => a.id === id)?.n || '?';
  const valider = () => { k.aValider.forEach(d => etat.valides.add(d.id)); etat.valides = new Set(etat.valides); };
</script>

<section class="kpis">
  <div class="carte kpi"><small class="discret">Dette totale</small><b class="chiffre">{DA(k.detteTotale)}</b></div>
  <div class="carte kpi"><small class="discret">À valider</small><b class="chiffre" class:retard={k.aValider.length}>{k.aValider.length}</b></div>
  <div class="carte kpi"><small class="discret">En retard</small><b class="chiffre" class:retard={k.retards}>{k.retards}</b></div>
  <div class="carte kpi"><small class="discret">Hors limite</small><b class="chiffre" class:dette={k.horsLimite}>{k.horsLimite}</b></div>
</section>

{#if k.aValider.length && etat.role === 'proprietaire'}
  <section class="carte bloc">
    <h2>Dépôts de Salim à valider</h2>
    {#each k.aValider as d (d.id)}<LigneOp o={d} nom={nom(d.a)} />{/each}
    <button class="btn principal plein" onclick={valider}>Valider {k.aValider.length} dépôt(s)</button>
  </section>
{/if}

<section class="carte bloc">
  <h2>Qui appeler aujourd'hui</h2>
  {#each k.risque.slice(0, 5) as r (r.a.id)}
    <button class="appel" onclick={() => aller('agents/' + r.a.id)}>
      <span class="score chiffre" class:dette={r.score >= 60} class:retard={r.score >= 35 && r.score < 60}>{r.score}</span>
      <span class="g"><b>{r.a.n}</b><small class="discret">{r.why.join(' · ') || 'à surveiller'}</small></span>
      <span class="chiffre dette">{DA(r.a.c.debt)}</span>
    </button>
  {:else}<p class="discret">Personne à relancer.</p>{/each}
</section>

<section class="carte bloc">
  <h2>Aujourd'hui</h2>
  {#each k.aujourdhui as o (o.id)}<LigneOp {o} nom={nom(o.a)} />{:else}<p class="discret">Aucune opération aujourd'hui.</p>{/each}
</section>

<style>
  .kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
  @media (min-width: 640px) { .kpis { grid-template-columns: repeat(4, 1fr); } }
  .kpi { padding: 14px; display: flex; flex-direction: column; gap: 4px; }
  .kpi b { font-size: 21px; white-space: nowrap; }
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .plein { width: 100%; margin-top: 10px; }
  .appel { display: flex; align-items: center; gap: 12px; width: 100%; background: none; border: 0; border-bottom: 1px solid var(--bord); padding: 12px 0; text-align: start; cursor: pointer; }
  .appel:last-of-type { border-bottom: 0; }
  .score { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--fond); font-weight: 700; flex: none; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  small { font-size: 13px; }
</style>
