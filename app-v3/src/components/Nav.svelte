<script lang="ts">
  let { page, aller, role }: { page: string; aller: (p: string) => void; role: string } = $props();
  const entrees = [
    { p: 'accueil', t: 'Accueil', d: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
    { p: 'agents', t: 'Agents', d: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8' },
    { p: 'saisie', t: 'Saisie', d: 'M12 5v14M5 12h14' },
    { p: 'tournee', t: 'Tournée', d: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5' },
    { p: 'caisse', t: 'Caisse', d: 'M3 7h18v12H3zM3 11h18M7 15h3' }
  ];
</script>

<nav aria-label="Navigation principale">
  {#each entrees as e}
    {#if e.p !== 'caisse' || role === 'proprietaire'}
      <button class:actif={page === e.p} class:centre={e.p === 'saisie'} onclick={() => aller(e.p)} aria-current={page === e.p ? 'page' : undefined}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={e.d} /></svg>
        <span>{e.t}</span>
      </button>
    {/if}
  {/each}
</nav>

<style>
  nav { position: fixed; inset-inline: 0; bottom: 0; display: flex; justify-content: space-around; align-items: flex-end;
        background: var(--surface); border-top: 1px solid var(--bord); padding: 6px 8px calc(8px + env(safe-area-inset-bottom)); z-index: 10; }
  button { flex: 1; max-width: 120px; display: flex; flex-direction: column; align-items: center; gap: 2px; background: none; border: 0;
           color: var(--encre-2); font-size: 12px; font-weight: 600; min-height: 52px; cursor: pointer; }
  button.actif { color: var(--action); }
  .centre svg { background: var(--action); color: var(--action-txt); border-radius: 16px; width: 52px; height: 52px; padding: 13px; margin-top: -22px; box-shadow: 0 4px 12px rgba(15, 118, 110, .35); }
</style>
