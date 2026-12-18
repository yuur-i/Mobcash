<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA } from '../lib/format';
  import { aller } from '../lib/route.svelte';
  import { dayKey } from '../lib/core';
  import { live, ecrire, uid } from '../lib/live.svelte';
  import { controle } from '../lib/site.svelte';
  const k = $derived(calcul());
  const types = $derived(etat.role === 'proprietaire'
    ? [['dep', 'Dépôt'], ['p', 'Paiement'], ['r', 'Correction']]
    : etat.perms.enc || live.mode !== 'pret' ? [['dep', 'Dépôt'], ['p', 'Encaissé']] : [['dep', 'Dépôt']]);
  let type = $state('dep'), agent = $state(''), caissier = $state(''), saisie = $state(''), fait = $state(''), note = $state(''), negatif = $state(false), accord = $state(false), envoi = $state(false), erreur = $state('');
  const a = $derived(k.actifs.find(x => x.id === agent));
  // Saisie directe en DA : plus de « m » (millions de centimes) au clavier.
  const lu = $derived({ v: Number(saisie || 0) });
  const verif = $derived(a && lu.v > 0 && type === 'dep' ? controle(a, caissier, lu.v, accord, note)
    : { bloque: etat.clos[dayKey(Date.now())] ? (etat.role !== 'proprietaire' ? 'Journée clôturée par adem : saisie impossible aujourd’hui.' : note.trim().length < 3 ? 'Journée clôturée : écrivez le motif dans la note.' : '') : '' } as { bloque: string; accord?: string; info?: string });
  const sansCaissier = $derived(!!(a && a.nm && a.cash?.length && type === 'dep' && !caissier));
  const ok = $derived(!!agent && lu.v > 0 && !verif.bloque && !verif.accord && !sansCaissier && !envoi);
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
  async function valider() {
    if (!ok || !a) return;
    envoi = true; erreur = '';
    const t = Date.now(), id = uid(), jour = dayKey(t), m = type === 'r' && negatif ? -lu.v : lu.v, proprio = etat.role === 'proprietaire';
    const lc = etat.clos[jour] ? { lc: 1 } : {};
    let ligne: Record<string, any>;
    if (type === 'dep') ligne = { a: agent, c: caissier, m, t, by: proprio ? 'o' : 's', n: note.trim(), ...lc };
    else ligne = { k: type, a: agent, m, t, n: note.trim(), ...(proprio ? {} : { by: 's' }), ...(type === 'p' && !proprio ? { col: etat.reglages.colName } : {}), ...(type !== 'r' && caissier ? { c: caissier } : {}), ...lc };
    if (live.mode === 'pret') {
      erreur = await ecrire(type === 'dep' ? 'dep' : 'pay', jour, { o: { [id]: ligne } });
      envoi = false;
      if (erreur) return;
    } else {
      envoi = false;
      if (type === 'dep') etat.depots = [...etat.depots, { ...ligne, id, day: jour, kind: 'dep' }];
      else etat.paiements = [...etat.paiements, { ...ligne, id, day: jour }];
    }
    fait = (type === 'dep' ? 'Dépôt' : type === 'p' ? 'Paiement' : 'Correction') + ' de ' + DA(Math.abs(m)) + ' pour ' + a.n + ' enregistré.';
    saisie = ''; caissier = ''; note = ''; negatif = false; accord = false;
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
    {#if !(a.nm && type === 'dep')}<button class="puce" aria-pressed={caissier === ''} onclick={() => (caissier = '')}>{a.mn || 'Compte principal'}</button>{/if}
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
<input class="note" placeholder="Note (facultatif)" bind:value={note} />
{#if type === 'r'}<label class="neg"><input type="checkbox" bind:checked={negatif} /> Correction en moins (baisse la dette)</label>{/if}
{#if sansCaissier}<p class="alerte">Choisissez le caissier qui reçoit ce dépôt.</p>{/if}
{#if verif.bloque}<p class="alerte">{verif.bloque}</p>{/if}
{#if verif.info}<p class="info-limite">{verif.info}</p>{/if}
{#if erreur}<p class="alerte">{erreur}</p>{/if}
<button class="btn principal valider" disabled={!ok} onclick={valider}>{envoi ? 'Envoi…' : 'Enregistrer'}</button>
{#if fait}<p class="recu ok" role="status">{fait} <button class="lien" onclick={() => aller('journal')}>Voir le journal</button></p>{/if}

<style>
  .info-limite { margin: 8px 0; padding: 8px 12px; border-radius: 12px; background: var(--retard-doux); color: var(--encre); font-size: 13px; }
  .types { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 4px; }
  .champ { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 10px; font-size: 13px; }
  select { min-height: 48px; border-radius: var(--rayon); border: 1px solid var(--bord); background: var(--surface); padding: 0 12px; font-size: 16px; }
  .ecran { padding: 16px; text-align: end; display: flex; flex-direction: column; gap: 4px; margin: 6px 0 10px; }
  .montant { font-size: 40px; font-weight: 800; }
  .note { width: 100%; min-height: 46px; border-radius: 14px; border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-top: 10px; }
  .neg { display: flex; gap: 8px; align-items: center; margin-top: 8px; font-size: 14px; }
  .alerte { color: var(--rouge); font-weight: 600; margin: 8px 0 0; }
  .pave { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .pave .btn { min-height: 58px; font-size: 22px; }
  .pave .efface { font-size: 16px; }
  .pave .large { grid-column: span 2; }
  .suggestions { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; margin-bottom: 10px; }
  .suggestions .puce { justify-content: center; }
  .suggestions .puce { white-space: nowrap; }
  .reste { border-color: var(--dette); color: var(--dette); font-weight: 700; }
  .valider { width: 100%; margin-top: 10px; min-height: 56px; font-size: 18px; }
  .valider:disabled { opacity: .45; }
  .ok { font-weight: 600; }
  .lien { background: none; border: 0; color: var(--action); text-decoration: underline; cursor: pointer; }
</style>
