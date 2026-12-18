<script lang="ts">
  // Journal des modifications (repris de la v2) : chaque ajout, modification et annulation, avec son auteur (rpc audit_feed).
  import { etat } from '../lib/etat.svelte';
  import { live, client } from '../lib/live.svelte';
  import { nombre, TYPES } from '../lib/format';
  import { onMount } from 'svelte';
  const ACT: Record<string, string> = { add: 'Ajout', edit: 'Modification', cancel: 'Annulation', restore: 'Rétablissement', doc: 'Document modifié' };
  const COLL: Record<string, string> = { dep: 'dépôt', pay: 'paiement', agents: 'agent', own: 'trésorerie / réglages', ver: 'validation' };
  let lignes = $state<any[]>([]), filtre = $state('all'), etatChargement = $state('Chargement…');
  const nom = (id: string) => etat.agents.find(a => a.id === id)?.n || id;
  function decrire(e: any) {
    const v = e.after || e.before || {};
    if (e.coll === 'ver') return 'validation de ' + Object.keys(e.after || {}).length + ' élément(s)';
    if (e.coll === 'agents') return 'fiche ' + ((e.after && e.after.n) || (e.before && e.before.n) || e.doc_id);
    if (e.coll === 'own') return e.doc_id === 'cfg' ? 'réglages' : e.doc_id === 'prom' ? 'promesse' + (v.a ? ' · ' + nom(v.a) : '') : e.doc_id === 'clos' ? 'clôture du ' + (e.entry_id || '') : 'trésorerie' + (v.m ? ' · ' + nombre(v.m) : '');
    const p = [(e.coll === 'dep' ? 'Dépôt' : TYPES[v.k] || 'Ligne') + ' ' + nombre(v.m || 0), v.a ? nom(v.a) : '', v.c || ''];
    if (e.action === 'edit' && e.before && e.after) {
      const ch = Object.keys(e.after).filter(k => JSON.stringify(e.after[k]) !== JSON.stringify(e.before[k]));
      p.push('changé : ' + ch.map(k => k + ' ' + (e.before[k] == null ? '∅' : e.before[k]) + ' → ' + e.after[k]).join(', '));
    }
    if (e.action === 'cancel' && v.xr) p.push('motif : ' + v.xr);
    return p.filter(Boolean).join(' · ');
  }
  onMount(async () => {
    if (live.mode !== 'pret') { etatChargement = 'Disponible une fois connecté à la base.'; return; }
    const r = await client().rpc('audit_feed', { p_limit: 300, p_before: null, p_entry: null });
    if (r.error) { etatChargement = 'Journal indisponible pour le moment.'; return; }
    lignes = r.data || []; etatChargement = '';
  });
  const vues = $derived(lignes.filter(e => filtre === 'all' || e.action === filtre));
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">Réservé au propriétaire.</p>
{:else}
  <p class="discret aide">Chaque ajout, modification et annulation, avec son auteur. Le bot Telegram apparaît comme « Bot Telegram ».</p>
  <div class="filtres">{#each [['all', 'Tout'], ['cancel', 'Annulations'], ['edit', 'Modifications'], ['add', 'Ajouts']] as [v, t] (v)}<button class="puce" aria-pressed={filtre === v} onclick={() => (filtre = v)}>{t}</button>{/each}</div>
  <section class="carte detail">
    {#if etatChargement}<p class="discret">{etatChargement}</p>
    {:else}
      {#each vues as e (e.id)}
        <div class="rang"><b>{ACT[e.action] || e.action} · {COLL[e.coll] || e.coll}</b>
          <small class="discret">{new Date(e.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {e.who}</small>
          <small>{decrire(e)}</small></div>
      {:else}<p class="discret">Rien dans le journal.</p>{/each}
    {/if}
  </section>
{/if}

<style>
  .aide { font-size: 13px; }
  .filtres { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  .detail { padding: 4px 16px; }
  .rang { display: flex; flex-direction: column; gap: 2px; padding: 10px 0; border-bottom: 1px solid var(--bord); overflow-wrap: anywhere; }
  .rang:last-child { border-bottom: 0; }
  small { font-size: 13px; }
</style>
