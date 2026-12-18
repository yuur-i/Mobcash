<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { site, payer, repayer, relier, controle, STATUTS, PLAFOND } from '../lib/site.svelte';
  import { DA, heure } from '../lib/format';
  import { dayKey } from '../lib/core';
  import { empiler, depiler } from '../lib/retour';
  import { encaisser, propositions, peutEncaisser } from '../lib/ramassage';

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
    return [...caissiers].sort((x, y) => f(y) - f(x) || court(x).localeCompare(court(y), 'fr'));
  });
  // Les plus utilisés d'abord, puis par ordre alphabétique.
  const liste = $derived(frequents);
  // Nom du caissier sans la ville du site (« El Kseur - KMS-LaFac » → « KMS-LaFac »).
  function court(x: Item) { return x.cm || x.c.replace(/^.*? - /, ''); }

  let choix = $state<Item | null>(null);
  // Deux actions sur un caissier : payer sur le site (dépôt) ou encaisser ses espèces (ramassage).
  let mode = $state<'payer' | 'encaisser'>('payer');
  let journalOuvert = $state(false);
  // Arrivée depuis la fiche d'un agent ou d'un caissier du site : caissier déjà choisi.
  $effect(() => {
    if (etat.preCaissier) {
      const p = etat.preCaissier, m = etat.preMode, x = caissiers.find(x => x.c === p) || caissiers.find(x => x.cm === p);
      etat.preCaissier = ''; etat.preMode = '';
      if (x) { choisir(x); if (m === 'encaisser' && x.a) { mode = 'encaisser'; saisie = reste(x) > 0 ? String(reste(x)) : ''; } }
    }
  });
  let q = $state(''), saisie = $state(''), message = $state(''), envoi = $state(false), accord = $state(false), motif = $state(''), noteEnc = $state('');
  const recherche = $derived(q ? frequents.filter(x => (x.c + ' ' + x.cm).toLowerCase().includes(q.toLowerCase())) : []);
  const montant = $derived(Number(saisie || 0));
  const verif = $derived(choix && montant > 0 && mode === 'payer' ? controle(choix.a, choix.cm, montant, accord, motif) : { bloque: '' } as { bloque: string; accord?: string; info?: string });
  const closAujourdhui = $derived(!!etat.clos[dayKey(Date.now())] && etat.role === 'proprietaire');

  const ROND = [50000, 100000, 200000, 300000, 500000, 1000000];
  const suggestions = $derived.by(() => {
    if (!choix) return ROND;
    if (mode === 'encaisser') { const d = reste(choix); return d > 0 ? propositions(d) : ROND.slice(0, 3); }
    // Un paiement sur le site est un dépôt : il augmente la dette de l'agent. On propose donc ses montants habituels, pas son reste dû.
    const out: number[] = [];
    const freq = new Map<number, number>();
    const ch = choix;
    for (const d of etat.depots) if (!d.x && ch.a && d.a === ch.a.id && d.c === ch.cm && d.m > 0) freq.set(d.m, (freq.get(d.m) || 0) + 1);
    out.push(...[...freq].sort((x, y) => y[1] - x[1] || y[0] - x[0]).slice(0, 3).map(([m]) => m));
    return [...new Set([...out, ...ROND])];
  });

  const touche = (t: string) => {
    message = ''; accord = false; doublonOk = false;
    if (t === '⌫') saisie = saisie.slice(0, -1);
    else if (saisie === '' && t.startsWith('0')) return;
    else if (saisie.length + t.length <= 9) saisie += t;
  };
  const choisir = (x: Item) => { if (!choix) empiler(() => (choix = null)); choix = x; mode = 'payer'; q = ''; saisie = ''; message = ''; accord = false; motif = ''; };
  const fermerChoix = () => { if (choix) { choix = null; depiler(); } };

  let fait = $state('');
  // Garde-fou : même caissier et même montant payés il y a moins de 15 min → deuxième appui pour confirmer.
  let doublonOk = $state(false);
  const doublon = $derived(choix && mode === 'payer' && montant > 0 ? site.paiements.find(p => !p.retrait && p.caissier === choix!.c && p.m === montant && p.statut !== 'erreur' && Date.now() - p.t < 15 * 60000) : undefined);
  const vibrer = () => { try { navigator.vibrate?.(30); } catch (e) { /* pas de vibreur */ } };
  async function go() {
    if (!choix || !(montant > 0) || envoi) return;
    if (mode === 'encaisser') {
      if (!choix.a) return;
      envoi = true; const nom = court(choix), m = montant;
      message = await encaisser(choix.a.id, choix.cm, m, noteEnc.trim() || 'Ramassage');
      envoi = false;
      if (!message) { vibrer(); saisie = ''; noteEnc = ''; fermerChoix(); fait = DA(m) + ' encaissé chez ' + nom + '.'; setTimeout(() => (fait = ''), 5000); }
      return;
    }
    if (verif.bloque) return;
    if (doublon && !doublonOk) { doublonOk = true; return; }
    envoi = true;
    message = await payer(choix.c, montant, motif);
    if (!message) { vibrer(); saisie = ''; fermerChoix(); accord = false; motif = ''; doublonOk = false; }
    envoi = false;
  }
  const libelle = $derived(!choix ? 'Choisissez un caissier' : !(montant > 0) ? 'Choisissez un montant' : envoi ? 'Envoi…'
    : mode === 'encaisser' ? 'Encaissé ' + DA(montant) : doublonOk && doublon ? 'Confirmer : payer encore ' + DA(montant) : 'Payer ' + DA(montant));
  const duJour = $derived(site.paiements.filter(p => p.t >= new Date().setHours(0, 0, 0, 0)));
</script>

{#if !choix}
  <!-- Comme sur managment.io : une seule liste de caissiers, sans regroupement par agent. -->
  <input class="recherche" type="search" placeholder="Chercher un caissier" bind:value={q} />
  <h2>{q ? recherche.length + ' caissier(s)' : 'Caissiers · ' + caissiers.length}</h2>
  <div class="tuiles">
    {#each (q ? recherche : liste) as x (x.c)}
      <button class="tuile carte" onclick={() => choisir(x)}>
        <b>{court(x)}</b>
        <span class="chiffre" class:rouge={(site.soldes[x.c] || 0) < 10000}>{DA(site.soldes[x.c] || 0)}</span>
      </button>
    {:else}<p class="vide discret">Aucun caissier trouvé.</p>{/each}
  </div>
{:else}
  <section class="carte choisi">
    <div class="g"><b class="nom">{court(choix)}</b>
      <small class="discret">Solde site {DA(site.soldes[choix.c] || 0)}{choix.a ? '' : ' · hors dettes'}</small>
      {#if reste(choix) > 0}<small class="dette">Doit déjà {DA(reste(choix))}</small>{/if}
    </div>
    <button class="btn secondaire" onclick={fermerChoix}>Changer</button>
  </section>
  {#if choix.a && peutEncaisser()}
    <div class="modes" role="tablist">
      <button role="tab" aria-selected={mode === 'payer'} class:actif={mode === 'payer'} onclick={() => { mode = 'payer'; saisie = ''; message = ''; }}>Payer sur le site</button>
      <button role="tab" aria-selected={mode === 'encaisser'} class:actif={mode === 'encaisser'} onclick={() => { mode = 'encaisser'; saisie = reste(choix!) > 0 ? String(reste(choix!)) : ''; message = ''; }}>Encaisser (ramassage)</button>
    </div>
  {/if}

  <div class="montant chiffre" class:vide={!saisie}>{DA(montant)}</div>
  {#if doublon}<p class="alerte">Déjà payé {DA(montant)} à ce caissier à {heure(doublon.t)}. Appuyez deux fois pour payer encore.</p>{/if}
  {#if mode === 'payer' && montant > PLAFOND}<p class="alerte">Au-dessus du plafond de {DA(PLAFOND)} : le site refusera.</p>{/if}
  {#if verif.bloque}<p class="alerte">{verif.bloque}</p>{/if}
  {#if verif.info}<p class="info-limite">{verif.info}</p>{/if}
  {#if closAujourdhui}<input class="recherche" placeholder="Journée clôturée : motif du paiement" bind:value={motif} />{/if}
  {#if mode === 'encaisser'}<p class="discret centre">Espèces reçues · rien n'est envoyé au site</p>
    <input class="recherche" placeholder="Note (facultatif) : qui a remis, où…" bind:value={noteEnc} />
  {:else if !site.connecte}<p class="discret centre">managment.io n'est pas connecté : le paiement partira dès sa reconnexion.</p>{/if}

  <div class="suggestions" aria-label="Montants suggérés">
    {#each suggestions.slice(0, 6) as m (m)}
      <button class="puce" aria-pressed={montant === m} onclick={() => { saisie = String(m); message = ''; }}>{mode === 'encaisser' && choix && m === reste(choix) ? 'Tout ' : ''}{DA(m)}</button>
    {/each}
  </div>

  <div class="pave">
    {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'] as t}
      <button class="btn" aria-label={t === '⌫' ? 'Effacer un chiffre' : t} onclick={() => touche(t)}>{t}</button>
    {/each}
  </div>
  {#if message}<p class="alerte" role="alert">{message}</p>{/if}
  <!-- Bouton juste sous le clavier : toujours visible sans descendre. -->
  <button class="btn principal geant" class:encaisse={mode === 'encaisser'} class:hors={mode === 'payer' && !site.connecte}
    disabled={!(montant > 0) || envoi || (mode === 'payer' && (montant > PLAFOND || !!verif.bloque))} onclick={go}>{libelle}</button>
{/if}

{#if !choix && message}<p class="alerte" role="alert">{message}</p>{/if}
{#if fait}<p class="ok-msg" role="status">✓ {fait}</p>{/if}

<section class="carte bloc">
  <button class="tete-j" aria-expanded={!choix || journalOuvert} onclick={() => (journalOuvert = !journalOuvert)}>
    <h2>Paiements du jour · {duJour.length}</h2>{#if choix}<span class="discret">{journalOuvert ? 'Masquer' : 'Afficher'}</span>{/if}
  </button>
  {#if !choix || journalOuvert}
  {#each duJour as p (p.id)}
    <div class="ligne">
      <span class="g"><b>{p.retrait ? 'Retrait · ' : ''}{p.caissier}</b><small class="discret">{heure(p.t)}{p.ref ? ' · ' + p.ref : ''}{p.err ? ' · ' + p.err : ''}</small></span>
      <span class="d"><b class="chiffre">{DA(p.m)}</b><span class="badge {STATUTS[p.statut][1]}">{STATUTS[p.statut][0]}</span></span>
      {#if !p.retrait && etat.depots.some(d => d.id === p.id) && (p.statut === 'erreur' || (p.statut === 'local' && site.connecte))}
        <button class="btn secondaire petit" onclick={() => repayer(p.id)}>{p.statut === 'erreur' ? 'Re-payer' : 'Payer maintenant'}</button>
      {/if}
    </div>
  {:else}<p class="discret">Aucun paiement aujourd'hui. Touchez un caissier pour commencer.</p>{/each}
  {/if}
</section>

<style>
  .info-limite { margin: 8px 0; padding: 8px 12px; border-radius: 12px; background: var(--retard-doux); color: var(--encre); font-size: 13px; }
  .tuiles { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
  @media (min-width: 560px) { .tuiles { grid-template-columns: repeat(3, 1fr); } }
  .tuile { min-height: 76px; display: flex; flex-direction: column; align-items: flex-start; justify-content: space-between; gap: 6px; padding: 12px 14px; color: inherit; }
  .tuile b { font-size: 16px; overflow-wrap: anywhere; } .tuile span { font-size: 14px; font-weight: 600; color: var(--encre-2); }
  .tuile span.rouge { color: var(--rouge); }
  .vide { grid-column: 1 / -1; }
  .recherche { width: 100%; min-height: 48px; border-radius: var(--rayon); border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-bottom: 12px; }
  .vide { padding: 14px 16px; margin: 0; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  small { font-size: 13px; }
  .choisi { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border: 2px solid var(--action); }
  .nom { font-size: 19px; }
  .montant { font-size: 40px; font-weight: 800; text-align: center; margin: 14px 0 8px; }
  .montant.vide { color: var(--encre-2); }
  .suggestions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px; }
  .suggestions .puce { justify-content: center; }
  .suggestions .puce { min-height: 44px; font-size: 15px; }
  .pave { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .pave .btn { min-height: 52px; font-size: 22px; }
  .bloc { padding: 14px 16px; margin: 14px 0; }
  .ligne { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 12px 0; border-bottom: 1px solid var(--bord); }
  .ligne:last-child { border-bottom: 0; }
  .d { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .petit { min-height: 40px; width: 100%; }
  .centre { text-align: center; font-size: 13px; }
  .alerte { color: var(--rouge); font-weight: 600; text-align: center; }
  .geant { width: 100%; display: flex; margin: 12px 0 0; min-height: 60px; font-size: 19px; }
  .geant.encaisse { background: var(--ok); box-shadow: none; }
  .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; margin-top: 10px; border-radius: 14px; background: var(--surface); border: 1px solid var(--bord); }
  .modes button { min-height: 42px; border: 0; border-radius: 10px; background: transparent; font-weight: 600; font-size: 14px; color: var(--encre-2); cursor: pointer; }
  .modes button.actif { background: var(--action-doux); color: var(--action); }
  .tete-j { display: flex; justify-content: space-between; align-items: center; width: 100%; background: none; border: 0; padding: 0; cursor: pointer; text-align: start; color: inherit; }
  .tete-j h2 { margin: 0; }
  .ok-msg { background: var(--action-doux); color: var(--action); border-radius: 12px; padding: 10px 14px; font-weight: 600; margin: 12px 0 0; }
  .geant:disabled { opacity: .45; }
  .geant.hors { background: var(--encre-2); border-color: var(--encre-2); }
</style>
