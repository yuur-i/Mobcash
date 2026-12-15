<script lang="ts">
  let { page, aller, role, paye }: { page: string; aller: (p: string) => void; role: string; paye: boolean } = $props();
  const I = {
    accueil: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    site: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    payer: 'M3 7h18v12H3zM3 11h18M16 15h2',
    dettes: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
    journal: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    tournee: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
    plus: 'M5 12h.01M12 12h.01M19 12h.01'
  };
  // Un onglet d'action en premier, selon le rôle ; le reste est rangé dans Plus.
  const entrees = $derived([
    { p: 'accueil', t: 'Accueil' },
    ...(role === 'proprietaire' ? [{ p: 'payer', t: 'Payer' }, { p: 'site', t: 'Site' }] : [{ p: 'tournee', t: 'Tournée' }, ...(paye ? [{ p: 'payer', t: 'Payer' }] : [])]),
    { p: 'dettes', t: 'Dettes' }, { p: 'plus', t: 'Plus' }
  ] as { p: keyof typeof I; t: string }[]);
  const actif = $derived(page === 'caisse' || page === 'saisie' || page === 'journal' || (page === 'tournee' && role === 'proprietaire') ? 'plus' : page);
</script>

<nav aria-label="Navigation principale">
  {#each entrees as e (e.p)}
    <button class:actif={actif === e.p} onclick={() => aller(e.p)} aria-current={actif === e.p ? 'page' : undefined}>
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={I[e.p]} /></svg>
      <span>{e.t}</span>
    </button>
  {/each}
</nav>

<style>
  nav { position: fixed; inset-inline: 0; bottom: 0; display: flex; justify-content: space-around;
        background: var(--surface); border-top: 1px solid var(--bord); padding: 6px 8px calc(6px + env(safe-area-inset-bottom)); z-index: 10; }
  button { flex: 1; max-width: 120px; display: flex; flex-direction: column; align-items: center; gap: 2px; background: none; border: 0; border-radius: 12px;
           color: var(--encre-2); font-size: 12px; font-weight: 600; min-height: 56px; cursor: pointer; }
  button.actif { color: var(--action); background: var(--action-doux); }
</style>
