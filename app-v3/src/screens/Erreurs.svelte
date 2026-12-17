<script lang="ts">
  // Journal des erreurs de Moby, d'AutoMob et des tâches serveur (rpc app_errors_recent, propriétaire seulement).
  import { onMount } from 'svelte';
  import { live, client } from '../lib/live.svelte';
  import { heure, date } from '../lib/format';

  type Err = { day: string; src: string; msg: string; n: number; first_at: string; last_at: string; info: any };
  let liste = $state<Err[]>([]), msg = $state(''), charge = $state(true), jours = $state(3), ouvert = $state('');
  async function lire() {
    charge = true; msg = '';
    if (live.mode !== 'pret') { liste = []; charge = false; return; }
    const r = await client().rpc('app_errors_recent', { p_days: jours });
    charge = false;
    if (r.error) { msg = 'Lecture impossible.'; return; }
    liste = (r.data || []) as Err[];
  }
  onMount(lire);
  const SRC: Record<string, string> = { moby: 'Moby', automob: 'AutoMob', 'moby-ops': 'Serveur', bot: 'Bot' };
  const t = (s: string) => { const d = Date.parse(s); return date(d) + ' ' + heure(d); };
</script>

<div class="filtres">
  {#each [[1, 'Aujourd’hui'], [3, '3 jours'], [7, '7 jours'], [30, '30 jours']] as [j, l]}
    <button class="puce" aria-pressed={jours === j} onclick={() => { jours = j as number; lire(); }}>{l}</button>
  {/each}
</div>
{#if charge}<p class="discret">Lecture…</p>
{:else if msg}<p class="discret">{msg}</p>
{:else if !liste.length}<section class="carte bloc"><b>Aucune erreur</b><p class="discret">Rien à signaler sur cette période.</p></section>
{:else}
  <section class="carte">
    {#each liste as e (e.day + e.msg + e.src)}
      <button class="rang" onclick={() => (ouvert = ouvert === e.day + e.msg ? '' : e.day + e.msg)}>
        <span class="src">{SRC[e.src] || e.src}</span>
        <span class="g"><b>{e.msg}</b><small class="discret">{e.n > 1 ? e.n + ' fois · ' : ''}dernière : {t(e.last_at)}</small>
          {#if ouvert === e.day + e.msg && e.info}<code>{JSON.stringify(e.info)}</code>{/if}</span>
      </button>
    {/each}
  </section>
{/if}
<p class="discret aide">Chaque soir à 21 h, adem reçoit sur Telegram le résumé des erreurs du jour (s’il y en a).</p>

<style>
  .filtres { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .bloc { padding: 14px 16px; }
  .rang { display: flex; gap: 12px; width: 100%; padding: 12px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; color: var(--encre); }
  .rang:last-child { border-bottom: 0; }
  .src { flex: none; font-size: 12px; font-weight: 700; color: var(--action); background: var(--action-doux); border-radius: 8px; padding: 3px 8px; height: fit-content; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; gap: 2px; overflow-wrap: anywhere; font-size: 15px; }
  code { font-size: 12px; color: var(--encre-2); white-space: pre-wrap; margin-top: 6px; }
  .aide { font-size: 13px; margin-top: 10px; }
</style>
