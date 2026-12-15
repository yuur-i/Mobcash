<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { site, payer, repayer, relier, controle, STATUTS, PLAFOND } from '../lib/site.svelte';
  import { DA, heure } from '../lib/format';
  import { dayKey } from '../lib/core';

  const k = $derived(calcul());
  type Item = { c: string; a: any; cm: string };
  // Caissiers du site, reliés à leur agent et caissier Moby quand on les retrouve.
  const caissiers = $derived(site.epos.filter(e => !e.del).map(e => {
    const mc = relier(e.n), a = mc ? k.A.find(x => x.id === mc.a.id) || null : null;
    return { c: e.n, a, cm: mc?.c || '' } as Item;
  }).filter(x => (x.a ? !x.a.off && (etat.role === 'proprietaire' || !(etat.perms.ag?.length) || etat.perms.ag.includes(x.a.id)) : etat.role === 'proprietaire')));
  const reste = (x: Item) => (x.a ? Math.max(0, Math.round(Number(x.a.c.byCash?.[x.cm]) || 0)) : 0);
  const SEMAINE = 7 * 86400000;
  const frequents = $derived.by(() => {
    const n = new Map<string, number>();
    for (const d of etat.depots) if (!d.x && d.c && d.t > Date.now() - 30 * 86400000) n.set(d.a + '|' + d.c, (n.get(d.a + '|' + d.c) || 0) + (d.t > Date.now() - SEMAINE ? 3 : 1));
    const f = (x: Item) => (x.a ? n.get(x.a.id + '|' + x.cm) || 0 : 0);
    return [...caissiers].sort((x, y) => f(y) - f(x) || reste(y) - reste(x)).slice(0, 6);
  });

  let choix = $state<Item | null>(null);
  // Arrivée depuis la fiche d'un agent ou d'un caissier du site : caissier déjà choisi.
  $effect(() => {
    if (etat.preCaissier) { const p = etat.preCaissier; choix = caissiers.find(x => x.c === p) || caissiers.find(x => x.cm === p) || null; etat.preCaissier = ''; }
  });
  let q = $state(''), saisie = $state(''), message = $state(''), envoi = $state(false), accord = $state(false), motif = $state('');
  const recherche = $derived(q ? caissiers.filter(x => (x.c + ' ' + x.cm + ' ' + (x.a?.n || '')).toLowerCase().includes(q.toLowerCase())) : []);
  const montant = $derived(Number(saisie || 0));
  const verif = $derived(choix && montant > 0 ? controle(choix.a, choix.cm, montant, accord, motif) : { bloque: '' } as { bloque: string; accord?: string });
  const closAujourdhui = $derived(!!etat.clos[dayKey(Date.now())] && etat.role === 'proprietaire');

  const ROND = [50000, 100000, 200000, 300000, 500000, 1000000];
  const suggestions = $derived.by(() => {
    if (!choix) return ROND;
    // Un paiement sur le site est un dépôt : il augmente la dette de l'agent. On propose donc ses montants habituels, pas son reste dû.
    const out: number[] = [];
    const freq = new Map<number, number>();
    const ch = choix;
    for (const d of etat.depots) if (!d.x && ch.a && d.a === ch.a.id && d.c === ch.cm && d.m > 0) freq.set(d.m, (freq.get(d.m) || 0) + 1);
    out.push(...[...freq].sort((x, y) => y[1] - x[1] || y[0] - x[0]).slice(0, 3).map(([m]) => m));
    return [...new Set([...out, ...ROND])];
  });

  const touche = (t: string) => {
    message = ''; accord = false;
    if (t === '⌫') saisie = saisie.slice(0, -1);
    else if (saisie === '' && t.startsWith('0')) return;
    else if (saisie.length + t.length <= 9) saisie += t;
  };
  const choisir = (x: Item) => { choix = x; q = ''; saisie = ''; message = ''; accord = false; motif = ''; };

  async function go() {
    if (!choix || !(montant > 0) || envoi || verif.bloque || verif.accord) return;
    envoi = true;
    message = await payer(choix.c, montant, motif);
    if (!message) { saisie = ''; choix = null; accord = false; motif = ''; }
    envoi = false;
  }
  const libelle = $derived(!choix ? 'Choisissez un caissier' : !(montant > 0) ? 'Choisissez un montant' : envoi ? 'Envoi…'
    : 'Payer ' + DA(montant) + ' à ' + choix.c);
  const duJour = $derived(site.paiements.filter(p => p.t >= new Date().setHours(0, 0, 0, 0)));
</script>

{#if !choix}
  <h2>Payer un caissier</h2>
  <div class="tuiles">
    {#each frequents as x (x.c)}
      <button class="tuile" onclick={() => choisir(x)}>
        <b>{x.cm || x.c}</b>
        <small class="discret">{x.a ? x.a.n : x.c + ' · pas relié'}</small>
        <span class="chiffre" class:rouge={(site.soldes[x.c] || 0) < 10000}>site {DA(site.soldes[x.c] || 0)}</span>
      </button>
    {/each}
  </div>
  <input class="recherche" type="search" placeholder="Chercher un caissier ou un agent" bind:value={q} />
  {#if q}
    <section class="carte">
      {#each recherche as x (x.c)}
        <button class="rang" onclick={() => choisir(x)}><span class="g"><b>{x.cm || x.c}</b><small class="discret">{x.a ? x.a.n + ' · ' + x.c : x.c + ' · pas relié'}</small></span>
          <span class="chiffre" class:dette={reste(x) > 0}>{DA(reste(x))}</span></button>
      {:else}<p class="vide discret">Aucun caissier trouvé.</p>{/each}
    </section>
  {/if}
{:else}
  <section class="carte choisi">
    <div class="g"><b class="nom">{choix.c}</b>
      <small class="discret">{choix.a ? choix.a.n + ' › ' + choix.cm : 'Pas relié à un agent : hors dettes'} · solde site {DA(site.soldes[choix.c] || 0)}</small>
      {#if reste(choix) > 0}<small class="dette">Doit déjà {DA(reste(choix))}</small>{/if}
    </div>
    <button class="btn secondaire" onclick={() => (choix = null)}>Changer</button>
  </section>

  <div class="montant chiffre" class:vide={!saisie}>{DA(montant)}</div>
  {#if montant > PLAFOND}<p class="alerte">Au-dessus du plafond de {DA(PLAFOND)} : le site refusera.</p>{/if}
  {#if verif.bloque}<p class="alerte">{verif.bloque}</p>{/if}
  {#if verif.accord}<p class="alerte">{verif.accord} <button class="btn secondaire" onclick={() => (accord = true)}>Accepter le dépassement</button></p>{/if}
  {#if closAujourdhui}<input class="recherche" placeholder="Journée clôturée : motif du paiement" bind:value={motif} />{/if}
  {#if !site.connecte}<p class="discret centre">managment.io n'est pas connecté : le paiement partira dès sa reconnexion.</p>{/if}

  <div class="suggestions" aria-label="Montants suggérés">
    {#each suggestions as m (m)}
      <button class="puce" aria-pressed={montant === m} onclick={() => { saisie = String(m); message = ''; }}>{DA(m)}</button>
    {/each}
  </div>

  <div class="pave">
    {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'] as t}
      <button class="btn" aria-label={t === '⌫' ? 'Effacer un chiffre' : t} onclick={() => touche(t)}>{t}</button>
    {/each}
  </div>
{/if}

{#if message}<p class="alerte" role="alert">{message}</p>{/if}

<section class="carte bloc">
  <h2>Paiements du jour</h2>
  {#each duJour as p (p.id)}
    <div class="ligne">
      <span class="g"><b>{p.retrait ? 'Retrait · ' : ''}{p.caissier}</b><small class="discret">{heure(p.t)}{p.ref ? ' · ' + p.ref : ''}{p.err ? ' · ' + p.err : ''}</small></span>
      <span class="d"><b class="chiffre">{DA(p.m)}</b><span class="badge {STATUTS[p.statut][1]}">{STATUTS[p.statut][0]}</span></span>
      {#if !p.retrait && etat.depots.some(d => d.id === p.id) && (p.statut === 'erreur' || (p.statut === 'local' && site.connecte))}
        <button class="btn secondaire petit" onclick={() => repayer(p.id)}>{p.statut === 'erreur' ? 'Re-payer' : 'Payer maintenant'}</button>
      {/if}
    </div>
  {:else}<p class="discret">Aucun paiement aujourd'hui. Touchez un caissier pour commencer.</p>{/each}
</section>

{#if choix}
  <div class="place" aria-hidden="true"></div>
  <div class="barre">
    <button class="btn principal geant" class:hors={!site.connecte} disabled={!(montant > 0) || envoi || montant > PLAFOND || !!verif.bloque || !!verif.accord} onclick={go}>{libelle}</button>
  </div>
{/if}

<style>
  .tuiles { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
  @media (min-width: 560px) { .tuiles { grid-template-columns: repeat(3, 1fr); } }
  .tuile { min-height: 84px; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 12px 14px; text-align: start;
           background: var(--surface); border: 1px solid var(--bord); border-radius: var(--rayon); cursor: pointer; }
  .tuile b { font-size: 17px; } .tuile small { font-size: 13px; } .tuile span { font-size: 14px; font-weight: 600; margin-top: auto; }
  .tuile:active { border-color: var(--action); border-width: 2px; }
  .recherche { width: 100%; min-height: 48px; border-radius: var(--rayon); border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-bottom: 12px; }
  .rang { display: flex; align-items: center; gap: 12px; width: 100%; padding: 14px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; }
  .rang:last-child { border-bottom: 0; }
  .vide { padding: 14px 16px; margin: 0; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  small { font-size: 13px; }
  .choisi { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border: 2px solid var(--action); }
  .nom { font-size: 19px; }
  .montant { font-size: 40px; font-weight: 800; text-align: center; margin: 14px 0 8px; }
  .montant.vide { color: var(--encre-2); }
  .suggestions { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 8px; }
  .suggestions .puce { min-height: 44px; font-size: 15px; }
  .pave { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .pave .btn { min-height: 56px; font-size: 22px; }
  .bloc { padding: 14px 16px; margin: 14px 0; }
  .ligne { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 12px 0; border-bottom: 1px solid var(--bord); }
  .ligne:last-child { border-bottom: 0; }
  .d { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .petit { min-height: 40px; width: 100%; }
  .centre { text-align: center; font-size: 13px; }
  .alerte { color: var(--rouge); font-weight: 600; text-align: center; }
  .barre { position: fixed; inset-inline: 0; bottom: calc(68px + env(safe-area-inset-bottom)); padding: 8px 16px; background: linear-gradient(transparent, var(--fond) 30%); z-index: 9; }
  .place { height: 72px; }
  .geant { width: 100%; max-width: 728px; display: block; margin: 0 auto; min-height: 60px; font-size: 18px; }
  .geant:disabled { opacity: .45; }
  .geant.hors { background: var(--encre-2); border-color: var(--encre-2); }
</style>
