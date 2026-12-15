<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA } from '../lib/format';
  import { aller } from '../lib/route.svelte';
  const k = $derived(calcul());
  const types = $derived(etat.role === 'proprietaire'
    ? [['dep', 'Dépôt'], ['p', 'Paiement'], ['w', 'Retrait payé'], ['d', 'Je lui dois'], ['o', 'Payé à l’agent'], ['r', 'Correction']]
    : [['dep', 'Dépôt'], ['p', 'Encaissé']]);
  let type = $state('dep'), agent = $state(''), caissier = $state(''), saisie = $state(''), fait = $state('');
  const a = $derived(k.actifs.find(x => x.id === agent));
  // Saisie directe en DA : plus de « m » (millions de centimes) au clavier.
  const lu = $derived({ v: Number(saisie || 0) });
  const ok = $derived(!!agent && lu.v > 0);
  const touche = (t: string) => {
    if (t === '⌫') saisie = saisie.slice(0, -1);
    else if (saisie === '' && t.startsWith('0')) return;
    else if (saisie.length + t.length <= 10) saisie += t;
  };
  const ROND = [50000, 100000, 200000, 300000, 500000, 1000000];
  // Reste dû (paiement) puis les 3 montants les plus fréquents de l'agent ou du caissier, puis les montants ronds.
  const suggestions = $derived.by(() => {
    if (!a) return ROND;
    const out: number[] = [];
    if (type !== 'dep') {
      const reste = Math.round(Number(caissier ? a.c.byCash?.[caissier] : a.c.debt) || 0);
      if (reste > 0) out.push(reste);
    }
    const lignes = [...etat.depots, ...etat.paiements].filter(l => l.a === agent && (!caissier || l.c === caissier) && !l.x && Number(l.m) > 0);
    const freq = new Map<number, number>();
    for (const l of lignes) freq.set(Number(l.m), (freq.get(Number(l.m)) || 0) + 1);
    out.push(...[...freq].sort((x, y) => y[1] - x[1] || y[0] - x[0]).slice(0, 3).map(([m]) => m));
    out.push(...ROND);
    return [...new Set(out)];
  });
  const resteDu = $derived(a && type !== 'dep' ? Math.round(Number(caissier ? a.c.byCash?.[caissier] : a.c.debt) || 0) : 0);
  function valider() {
    if (!ok) return;
    const ligne: Record<string, any> = { id: crypto.randomUUID(), a: agent, m: lu.v, t: Date.now(), by: etat.role === 'proprietaire' ? 'o' : 's' };
    if (caissier) ligne.c = caissier;
    if (type === 'dep') etat.depots = [...etat.depots, { ...ligne, kind: 'dep' }];
    else etat.paiements = [...etat.paiements, { ...ligne, k: type, ...(type === 'p' && etat.role === 'operateur' ? { col: etat.reglages.colName } : {}) }];
    fait = (type === 'dep' ? 'Dépôt' : 'Ligne') + ' de ' + DA(lu.v) + ' pour ' + a?.n + ' enregistré.';
    saisie = ''; caissier = '';
  }
</script>

<div class="types">{#each types as [v, t]}<button class="puce" aria-pressed={type === v} onclick={() => (type = v)}>{t}</button>{/each}</div>

<label class="champ"><span class="discret">Agent</span>
  <select bind:value={agent} onchange={() => (caissier = '')}>
    <option value="">Choisir…</option>
    {#each k.actifs as x (x.id)}<option value={x.id}>{x.n} · {x.city}</option>{/each}
  </select>
</label>
{#if a && a.cash?.length}
  <div class="types">
    <button class="puce" aria-pressed={caissier === ''} onclick={() => (caissier = '')}>Compte principal</button>
    {#each a.cash as c}<button class="puce" aria-pressed={caissier === c} onclick={() => (caissier = c)}>{c}</button>{/each}
  </div>
{/if}

<div class="carte ecran">
  <div class="montant chiffre">{DA(lu.v)}</div>
  {#if a}<small class="discret">Dette actuelle de {a.n} : {DA(a.c.debt)}</small>{/if}
</div>

<div class="suggestions" aria-label="Montants suggérés">
  {#each suggestions as m (m)}<button class="puce" class:reste={m === resteDu && m > 0} aria-pressed={lu.v === m} onclick={() => (saisie = String(m))}>{m === resteDu && m > 0 ? 'Reste ' : ''}{DA(m)}</button>{/each}
</div>

<div class="pave">
  {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '000'] as t}<button class="btn" onclick={() => touche(t)}>{t}</button>{/each}
  <button class="btn efface large" onclick={() => (saisie = '')}>Effacer</button>
  <button class="btn efface" aria-label="Effacer un chiffre" onclick={() => touche('⌫')}>⌫</button>
</div>
<button class="btn principal valider" disabled={!ok} onclick={valider}>Valider</button>
{#if fait}<p class="recu ok" role="status">{fait} <button class="lien" onclick={() => aller('accueil')}>Voir l'accueil</button></p>{/if}

<style>
  .types { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 4px; }
  .champ { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 10px; font-size: 13px; }
  select { min-height: 48px; border-radius: var(--rayon); border: 1px solid var(--bord); background: var(--surface); padding: 0 12px; font-size: 16px; }
  .ecran { padding: 16px; text-align: end; display: flex; flex-direction: column; gap: 4px; margin: 6px 0 10px; }
  .montant { font-size: 40px; font-weight: 800; }
  .pave { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .pave .btn { min-height: 58px; font-size: 22px; }
  .pave .efface { font-size: 16px; }
  .pave .large { grid-column: span 2; }
  .suggestions { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 4px; }
  .suggestions .puce { white-space: nowrap; }
  .reste { border-color: var(--dette); color: var(--dette); font-weight: 700; }
  .valider { width: 100%; margin-top: 10px; min-height: 56px; font-size: 18px; }
  .valider:disabled { opacity: .45; }
  .ok { font-weight: 600; }
  .lien { background: none; border: 0; color: var(--action); text-decoration: underline; cursor: pointer; }
</style>
