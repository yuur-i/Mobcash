<script lang="ts">
  import { effect, dayKey } from '../lib/core';
  import { DA, heure, date, typeDe } from '../lib/format';
  import { verifie, etat } from '../lib/etat.svelte';
  import { live, ecrire } from '../lib/live.svelte';
  let { o, nom = '', jour = false, annulable = false }: { o: Record<string, any>; nom?: string; jour?: boolean; annulable?: boolean } = $props();
  const e = $derived(effect(o));
  // Annulation avec motif obligatoire (comme la v2) : le propriétaire annule toute ligne ; l'opérateur ses dépôts non validés s'il a le droit « ann ».
  const proprio = $derived(etat.role === 'proprietaire');
  const peut = $derived(annulable && !o.x && (proprio || (o.kind === 'dep' && o.by === 's' && !verifie(o) && !!Number(etat.perms.ann))));
  const MOTIFS = ['Doublon', 'Erreur de montant', 'Mauvais agent', 'Refusé'];
  let ouvert = $state(false), motif = $state(''), msg = $state(''), occupe = $state(false);
  const close = $derived(!!etat.clos[o.day || dayKey(o.t)]);
  async function annuler() {
    if (motif.trim().length < 3) { msg = 'Indiquez le motif de l’annulation.'; return; }
    occupe = true;
    const patch = { x: 1, xt: Date.now(), xb: proprio ? 'o' : 's', xr: motif.trim(), ...(proprio && close ? { lc: 1 } : {}) };
    const err = await ecrire(o.kind === 'dep' ? 'dep' : 'pay', o.day || dayKey(o.t), { o: { [o.id]: patch } });
    occupe = false;
    if (err) { msg = err; return; }
    if (live.mode !== 'pret') { const l = o.kind === 'dep' ? etat.depots : etat.paiements, i = l.findIndex(x => x.id === o.id); if (i >= 0) l[i] = { ...l[i], ...patch }; }
    ouvert = false; motif = ''; msg = '';
  }
</script>

<div class="bloc">
  <div class="ligne" class:annule={o.x}>
    <div class="g">
      <b>{nom || typeDe(o)}</b>
      <small class="discret">
        {jour ? date(o.t) + ' · ' : ''}{heure(o.t)} · {typeDe(o)}{o.c ? ' · ' + o.c : ''}{o.col ? ' · encaissé par ' + o.col : ''}{o.n && o.n !== 'Tournée' ? ' · ' + o.n : ''}
        {#if o.kind === 'dep' && !o.x && !verifie(o)}<span class="badge retard">à valider</span>{/if}
        {#if o.x}<span class="badge dette">annulé{o.xr ? ' : ' + o.xr : ''}</span>{/if}
      </small>
    </div>
    <div class="droite">
      <div class="m chiffre" class:dette={e > 0} class:recu={e < 0}>{e > 0 ? '+' : e < 0 ? '−' : ''}{DA(Math.abs(o.m))}</div>
      {#if peut}<button class="x" onclick={() => (ouvert = !ouvert)} aria-expanded={ouvert}>{ouvert ? 'Fermer' : 'Annuler…'}</button>{/if}
    </div>
  </div>
  {#if ouvert}
    <div class="form">
      {#if close}<p class="note">Cette journée est clôturée : l’annulation sera signalée dans le journal.</p>{/if}
      <div class="puces">{#each MOTIFS as m (m)}<button class="puce" aria-pressed={motif === m} onclick={() => (motif = m)}>{m}</button>{/each}</div>
      <input class="champ" placeholder="Motif (obligatoire)" bind:value={motif} />
      {#if msg}<p class="note">{msg}</p>{/if}
      <button class="btn danger" disabled={occupe} onclick={annuler}>Annuler la ligne</button>
    </div>
  {/if}
</div>

<style>
  .bloc { border-bottom: 1px solid var(--bord); }
  .bloc:last-child { border-bottom: 0; }
  .ligne { display: flex; justify-content: space-between; gap: 12px; padding: 12px 0; }
  .g { display: flex; flex-direction: column; min-width: 0; }
  small { font-size: 13px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .droite { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .m { font-weight: 700; white-space: nowrap; }
  .x { background: none; border: 0; color: var(--encre-2); font-size: 12px; text-decoration: underline; cursor: pointer; padding: 2px 0; }
  .annule { opacity: .55; } .annule .m { text-decoration: line-through; }
  .form { display: flex; flex-direction: column; gap: 8px; padding: 0 0 12px; }
  .puces { display: flex; flex-wrap: wrap; gap: 6px; }
  .champ { width: 100%; min-height: 44px; border-radius: 12px; border: 1px solid var(--bord); background: var(--surface); padding: 0 12px; }
  .note { font-size: 13px; margin: 0; color: var(--retard); }
  .danger { color: var(--dette); border-color: var(--dette); background: transparent; }
</style>
