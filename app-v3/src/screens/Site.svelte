<script lang="ts">
  import { etat, peutPayer } from '../lib/etat.svelte';
  import { site, relier, retirer, lireHistorique, lireProfit, lireProfitPeriode, lireListeEpos } from '../lib/site.svelte';
  import { live } from '../lib/live.svelte';
  import { onMount, untrack } from 'svelte';
  import { empiler, depiler } from '../lib/retour';
  import { DA, heure, date } from '../lib/format';
  import { route, aller } from '../lib/route.svelte';
  import { tauxDe, partDe, choixTaux, changerTaux, debutMois } from '../lib/commission';
  const proprio = $derived(etat.role === 'proprietaire');
  const vue = $derived(route.agent || 'caissiers');
  const ONGLETS = $derived([['caissiers', 'Caissiers'], ['historique', 'Historique'], ...(proprio ? [['profit', 'Profit']] : [])]);
  let q = $state('');
  const agentDe = (n: string) => { const m = relier(n); return m ? m.a.n + ' › ' + m.c : ''; };
  const reel = $derived(live.mode === 'pret');
  onMount(() => { if (reel) { lireHistorique(30); if (proprio) lireListeEpos(); } });
  // Retrait du pré-paiement (propriétaire) : montant puis confirmation.
  let retrait = $state(''), confirmer = $state(false), msgRetrait = $state(''), envoiR = $state(false);
  async function faireRetrait(n: string) {
    envoiR = true; msgRetrait = await retirer(n, Number(retrait || 0)); envoiR = false;
    if (!msgRetrait) { msgRetrait = 'Retrait envoyé. Il apparaît dans les paiements du jour.'; retrait = ''; }
    confirmer = false;
  }
  // Comme la « List of EPOSes » du site : filtres par état et tri.
  const FILTRES = [['tous', 'Tous'], ['en', 'En ligne'], ['hors', 'Hors ligne'], ['bas', 'Solde bas'], ['bloque', 'Bloqués'], ['suppr', 'Supprimés']] as const;
  let etatF = $state<string>('tous');
  const TRIS = [['solde', 'Solde ↑'], ['soldeD', 'Solde ↓'], ['nom', 'Nom'], ['activite', 'Activité']] as const;
  let tri = $state<string>('solde');
  const sol = (e: any) => site.soldes[e.n] || 0;
  const liste = $derived(site.epos.filter(e => !e.del
      && (etatF === 'tous' || (etatF === 'en' && e.enLigne) || (etatF === 'hors' && e.enLigne === false) || (etatF === 'bas' && sol(e) < 10000) || (etatF === 'bloque' && !!e.bloque))
      && (!q || (e.n + ' ' + e.id + ' ' + (e.ville || '') + ' ' + (e.login || '') + ' ' + (agentDe(e.n) || '')).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => tri === 'soldeD' ? sol(b) - sol(a) : tri === 'nom' ? a.n.localeCompare(b.n, 'fr') : tri === 'activite' ? (b.derniere || 0) - (a.derniere || 0) : sol(a) - sol(b)));
  const totalListe = $derived(liste.reduce((s, e) => s + sol(e), 0));
  const enLigneN = $derived(site.epos.filter(e => !e.del && e.enLigne).length);
  const fiche = $derived(site.epos.find(e => e.n === etat.ficheEpos));
  // Fiche ouverte : la touche retour la referme.
  let ficheEmpilee = false;
  $effect(() => {
    const ouverte = !!etat.ficheEpos;
    untrack(() => {
      if (ouverte && !ficheEmpilee) { ficheEmpilee = true; empiler(() => { ficheEmpilee = false; etat.ficheEpos = ''; }); }
      else if (!ouverte && ficheEmpilee) { ficheEmpilee = false; depiler(); }
    });
  });
  let filtre = $state('');
  // Historique comme « Deposit history » : période et caissier.
  let jh = $state(7);
  // Les 30 derniers jours sont déjà chargés (toutes les 5 min) : la période filtre seulement.
  const debutH = $derived(new Date().setHours(0, 0, 0, 0) - (jh - 1) * 86400000);
  const hist = $derived(site.historique.filter(h => h.t >= debutH && (!filtre || h.caissier === filtre)));
  const totalH = $derived(hist.reduce((s, h) => s + h.m, 0));
  const jours = $derived.by(() => {
    const m = new Map<string, typeof hist>();
    for (const h of hist) { const d = date(h.t); m.set(d, [...(m.get(d) || []), h]); }
    return [...m];
  });
  let periode = $state(30);
  let tauxMsg = $state('');
  const f = (n: number) => Math.round(n * periode / 30);
  const prof = $derived(site.profit.map(p => site.profitReel ? p : ({ caissier: p.caissier, depIn: f(p.depIn), depOut: f(p.depOut), commission: f(p.commission) }))
    .map(p => ({ ...p, taux: tauxDe(p.caissier), part: partDe(p.caissier, p.commission) })).sort((a, b) => b.part - a.part));
  // « Mois » = du 1er du mois à maintenant (la commission se calcule par mois calendaire).
  $effect(() => { if (reel && vue === 'profit' && proprio) { if (periode === 30) lireProfitPeriode(debutMois(), Date.now()); else lireProfit(periode); } });
  const somme = (k: 'depIn' | 'depOut' | 'commission' | 'part') => prof.reduce((s, p) => s + p[k], 0);
  const depuis = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? 'il y a ' + m + ' min' : m < 2880 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j'; };
  const payer = (n: string) => { etat.preCaissier = n; aller('payer'); };
</script>

{#if fiche}
  <button class="puce" onclick={() => (etat.ficheEpos = '')}>‹ Caissiers</button>
  <section class="carte fiche">
    <small class="discret">EPOS #{fiche.id}{agentDe(fiche.n) ? ' · agent ' + agentDe(fiche.n) : ' · site seulement'}</small>
    <h1>{fiche.n}</h1>
    <small class="discret">Solde sur le site</small>
    <b class="chiffre solde" class:rouge={(site.soldes[fiche.n] || 0) < 10000}>{DA(site.soldes[fiche.n] || 0)}</b>
    {#if peutPayer()}<button class="btn principal plein" onclick={() => payer(fiche.n)}>Payer {fiche.n}</button>{/if}
  </section>
  {#if fiche.enLigne !== undefined}
    <section class="carte bloc">
      <div class="info"><span class="discret">État</span><span class:recu={fiche.enLigne} class:discret={!fiche.enLigne}>{fiche.enLigne ? 'En ligne' : 'Hors ligne'}</span></div>
      {#if fiche.derniere}<div class="info"><span class="discret">Dernière opération</span><span>{depuis(fiche.derniere)}</span></div>{/if}
      {#if fiche.compte !== undefined}<div class="info"><span class="discret">Compte EPOS</span><span class="chiffre">{DA(fiche.compte)}</span></div>{/if}
      {#if fiche.login}<div class="info"><span class="discret">Login caissier</span><span>{fiche.login}</span></div>{/if}
      {#if fiche.ville}<div class="info"><span class="discret">Ville</span><span>{fiche.ville}</span></div>{/if}
      {#if fiche.adresse}<div class="info"><span class="discret">Adresse</span><span>{fiche.adresse}</span></div>{/if}
      {#if fiche.bloque}<div class="info"><span class="discret">Blocage</span><span class="rouge">{fiche.bloque}</span></div>{/if}
      {#if fiche.verifie !== undefined}<div class="info"><span class="discret">Agent vérifié</span><span>{fiche.verifie ? 'Oui' : 'Non'}</span></div>{/if}
      {#if fiche.cree}<div class="info"><span class="discret">Créé le</span><span>{date(fiche.cree)}</span></div>{/if}
    </section>
  {/if}
  {#if proprio}
    <section class="carte bloc">
      <h2>Retirer du pré-paiement</h2>
      <p class="note discret">L'argent revient sur le compte maître. Ce retrait ne change pas les dettes des agents.</p>
      <input class="recherche" inputmode="numeric" placeholder="Montant en DA" value={retrait} oninput={(e) => { retrait = (e.currentTarget as HTMLInputElement).value.replace(/\D/g, ''); confirmer = false; msgRetrait = ''; }} />
      {#if !confirmer}
        <button class="btn plein danger" disabled={!(Number(retrait) > 0)} onclick={() => (confirmer = true)}>Retirer {retrait ? DA(Number(retrait)) : ''}</button>
      {:else}
        <p class="alerte-r">Retirer {DA(Number(retrait))} de {fiche.n} ? L'argent revient sur le compte maître.</p>
        <div class="deux-btn"><button class="btn" onclick={() => (confirmer = false)}>Annuler</button>
          <button class="btn danger" disabled={envoiR} onclick={() => faireRetrait(fiche.n)}>Confirmer le retrait</button></div>
      {/if}
      {#if msgRetrait}<p class="note">{msgRetrait}</p>{/if}
    </section>
  {/if}
  <section class="carte bloc">
    <h2>Derniers dépôts</h2>
    {#each site.historique.filter(h => h.caissier === fiche.n).slice(0, 8) as h (h.id)}
      <div class="rang"><span class="g"><span>{date(h.t)} · {heure(h.t)}</span><small class="discret">#{h.ref.split('#')[1]}</small></span><b class="chiffre">{DA(h.m)}</b></div>
    {:else}<p class="discret">Aucun dépôt récent.</p>{/each}
  </section>
{:else}
  <div class="segments" role="tablist">
    {#each ONGLETS as [v, t]}<button role="tab" aria-selected={vue === v} onclick={() => aller('site/' + v)}>{t}</button>{/each}
  </div>

  {#if vue === 'historique'}
    <div class="filtres">{#each [[1, "Aujourd'hui"], [7, '7 jours'], [14, '14 jours'], [30, '30 jours']] as [v, t]}<button class="puce" aria-pressed={jh === v} onclick={() => (jh = Number(v))}>{t}</button>{/each}</div>
    <select class="recherche" bind:value={filtre} aria-label="Caissier">
      <option value="">Tous les caissiers</option>
      {#each [...site.epos].filter(e => !e.del).sort((a, b) => a.n.localeCompare(b.n, 'fr')) as e (e.n)}<option value={e.n}>{e.n}</option>{/each}
    </select>
    <section class="carte resume"><span><small class="discret">Total déposé</small><b class="chiffre">{DA(totalH)}</b></span><span><small class="discret">Dépôts</small><b class="chiffre">{hist.length}</b></span></section>
    {#each jours as [j, lignes] (j)}
      <section class="carte bloc">
        <div class="tete"><h2>{j}</h2><b class="chiffre">{DA(lignes.reduce((s, h) => s + h.m, 0))}</b></div>
        {#each lignes as h (h.id)}
          <div class="rang"><span class="g"><b>{h.caissier}</b><small class="discret">{heure(h.t)} · #{h.ref.split('#')[1]}</small></span><span class="chiffre">{DA(h.m)}</span></div>
        {/each}
      </section>
    {/each}
  {:else if vue === 'profit' && proprio}
    <div class="filtres">{#each [[1, "Aujourd'hui"], [7, '7 jours'], [30, 'Mois']] as [v, t]}<button class="puce" aria-pressed={periode === v} onclick={() => (periode = Number(v))}>{t}</button>{/each}</div>
    <section class="carte total"><small class="discret">Ma part{periode === 30 ? ' (ce mois)' : ''}</small><b class="chiffre recu">{DA(somme('part'))}</b>
      <small class="discret">sur {DA(somme('commission'))} de commission créditée aux caissiers</small>
      <div class="deux"><span><small class="discret">Dépôts joueurs</small><b class="chiffre">{DA(somme('depIn'))}</b></span>
        <span><small class="discret">Retraits joueurs</small><b class="chiffre">{DA(somme('depOut'))}</b></span></div></section>
    <section class="carte bloc">
      {#each prof as p (p.caissier)}
        <div class="rang"><span class="g"><b>{p.caissier}</b><small class="discret">dépôts {DA(p.depIn)} · retraits {DA(p.depOut)}</small>
            <span class="taux"><small class="discret">commission {DA(p.commission)} · ma part</small>
              <select aria-label="Taux de {p.caissier}" value={p.taux} onchange={async e => (tauxMsg = await changerTaux(p.caissier, +e.currentTarget.value))}>
                {#each choixTaux(p.taux) as t}<option value={t}>{t} %</option>{/each}</select></span></span>
          <b class="chiffre recu">{DA(p.part)}</b></div>
      {/each}
      {#if site.profitCharge}<p class="note discret">Lecture du rapport sur le site…</p>{/if}
      {#if site.profitErreur}<p class="note rouge">{site.profitErreur}</p>{/if}
      {#if tauxMsg}<p class="note rouge">{tauxMsg}</p>{/if}
      <p class="note discret">{site.profitReel ? 'Rapport « Profit report » du site, lu par AutoMob.' : 'Données d’exemple.'} Commission du caissier : 5 % des dépôts + 2 % des retraits. Ma part : 10 à 20 % selon le caissier.</p>
    </section>
  {:else}
    <input class="recherche" type="search" placeholder="Chercher un caissier, un numéro EPOS, une ville, un login" bind:value={q} />
    <div class="filtres">{#each FILTRES as [v, t]}<button class="puce" aria-pressed={etatF === v} onclick={() => (etatF = v)}>{t}</button>{/each}</div>
    {#if etatF === 'suppr'}
      <section class="carte">
        {#each site.supprimes as e (e.id)}
          <div class="ep"><span class="g"><b>{e.n}</b><small class="discret">#{e.id}{e.ville ? ' · ' + e.ville : ''}{e.le ? ' · supprimé le ' + date(e.le) : ''}</small></span></div>
        {:else}<p class="vide discret">{reel ? 'Aucun EPOS supprimé (ou liste pas encore lue par AutoMob).' : 'Aucun EPOS supprimé.'}</p>{/each}
      </section>
    {:else}
      <div class="barre-tri"><small class="discret">{liste.length} caissier(s) · {enLigneN} en ligne · {DA(totalListe)}</small>
        <select bind:value={tri} aria-label="Trier">{#each TRIS as [v, t]}<option value={v}>{t}</option>{/each}</select></div>
      <section class="carte">
        {#each liste as e (e.n)}
          <button class="ep" onclick={() => (etat.ficheEpos = e.n)}>
            <span class="enl" class:on={e.enLigne} title={e.enLigne ? 'En ligne' : 'Hors ligne'}></span>
            <span class="g"><b>{e.n}</b><small class="discret">#{e.id}{e.ville ? ' · ' + e.ville : ''}{e.derniere ? ' · ' + depuis(e.derniere) : ''}{e.bloque ? ' · bloqué' : ''}</small></span>
            <b class="chiffre" class:rouge={sol(e) < 10000}>{DA(sol(e))}</b>
          </button>
        {:else}<p class="vide discret">Aucun caissier.</p>{/each}
      </section>
    {/if}
  {/if}
{/if}

<style>
  .taux { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
  .taux select { min-height: 32px; border-radius: 10px; border: 1px solid var(--bord); background: var(--surface); color: var(--encre); padding: 0 8px; font-weight: 600; }
  .segments { display: flex; background: var(--surface); border: 1px solid var(--bord); border-radius: 14px; padding: 4px; margin-bottom: 12px; }
  .segments button { flex: 1; min-height: 42px; border: 0; background: none; border-radius: 10px; font-weight: 600; color: var(--encre-2); cursor: pointer; }
  .segments button[aria-selected='true'] { background: var(--action); color: var(--action-txt); }
  .filtres { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 6px; }
  .filtres .puce { min-height: 40px; }
  .barre-tri { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 8px; }
  .barre-tri select { min-height: 36px; border-radius: 10px; border: 1px solid var(--bord); background: var(--surface); padding: 0 8px; }
  select.recherche { appearance: auto; }
  .resume { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 12px 16px; margin-bottom: 12px; }
  .resume span { display: flex; flex-direction: column; } .resume b { font-size: 18px; }
  .vide { padding: 14px 16px; margin: 0; }
  .recherche { width: 100%; min-height: 48px; border-radius: 14px; border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-bottom: 12px; }
  .ep, .rang { display: flex; align-items: center; gap: 12px; width: 100%; padding: 13px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; }
  .rang { padding: 11px 0; cursor: default; }
  .ep:last-child, .rang:last-child { border-bottom: 0; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; } small { font-size: 13px; }
  .bloc { padding: 12px 16px; margin-bottom: 12px; }
  .tete { display: flex; justify-content: space-between; align-items: baseline; }
  .fiche { padding: 18px; margin: 12px 0; display: flex; flex-direction: column; gap: 4px; }
  .fiche h1 { margin-bottom: 8px; }
  .solde { font-size: 32px; font-weight: 800; }
  .plein { width: 100%; margin-top: 12px; min-height: 56px; font-size: 17px; }
  .total { padding: 16px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px; }
  .total b { font-size: 28px; font-weight: 800; }
  .info { display: flex; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid var(--bord); }
  .info:last-child { border-bottom: 0; }
  .bloc .plein { margin-top: 8px; }
  .btn:disabled { opacity: .5; cursor: not-allowed; }
  .deux { display: flex; gap: 16px; margin-top: 8px; } .deux span { display: flex; flex-direction: column; flex: 1; } .deux b { font-size: 16px; }
  .enl { width: 9px; height: 9px; border-radius: 50%; background: var(--bord); flex: none; } .enl.on { background: #22C55E; }
  .alerte-r { color: var(--rouge); font-weight: 600; }
  .deux-btn { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .note { font-size: 12.5px; margin: 10px 0 0; }
</style>
