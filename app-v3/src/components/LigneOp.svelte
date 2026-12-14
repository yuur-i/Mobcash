<script lang="ts">
  import { effect } from '../lib/core';
  import { DA, heure, date, typeDe } from '../lib/format';
  import { verifie } from '../lib/etat.svelte';
  let { o, nom = '', jour = false }: { o: Record<string, any>; nom?: string; jour?: boolean } = $props();
  const e = $derived(effect(o));
</script>

<div class="ligne" class:annule={o.x}>
  <div class="g">
    <b>{nom || typeDe(o)}</b>
    <small class="discret">
      {jour ? date(o.t) + ' · ' : ''}{heure(o.t)} · {typeDe(o)}{o.c ? ' · ' + o.c : ''}{o.col ? ' · encaissé par ' + o.col : ''}
      {#if o.kind === 'dep' && !o.x && !verifie(o)}<span class="badge retard">à valider</span>{/if}
      {#if o.x}<span class="badge dette">annulé{o.xr ? ' : ' + o.xr : ''}</span>{/if}
    </small>
  </div>
  <div class="m chiffre" class:dette={e > 0} class:recu={e < 0}>{e > 0 ? '+' : e < 0 ? '−' : ''}{DA(Math.abs(o.m))}</div>
</div>

<style>
  .ligne { display: flex; justify-content: space-between; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--bord); }
  .ligne:last-child { border-bottom: 0; }
  .g { display: flex; flex-direction: column; min-width: 0; }
  small { font-size: 13px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .m { font-weight: 700; white-space: nowrap; }
  .annule { opacity: .55; } .annule .m { text-decoration: line-through; }
</style>
