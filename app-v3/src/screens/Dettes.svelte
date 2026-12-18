<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA } from '../lib/format';
  import { route, aller } from '../lib/route.svelte';
  import { live, ecrire } from '../lib/live.svelte';
  import { eposDe } from '../lib/site.svelte';
  import { peutEncaisser } from '../lib/ramassage';
  import LigneOp from '../components/LigneOp.svelte';
  import { relevePdf, moisRecents } from '../lib/releve';
  import { partagerFichier } from '../lib/pdf';
  const k = $derived(calcul());
  let q = $state('');
  const liste = $derived(k.A.filter(a => (etat.role === 'proprietaire' || !(etat.perms.ag?.length) || etat.perms.ag.includes(a.id)) && (!q || (a.n + ' ' + (a.city || '') + ' ' + (a.cash || []).join(' ')).toLowerCase().includes(q.toLowerCase()))));
  const choisi = $derived(k.A.find(a => a.id === route.agent));
  // Même écriture que la v2 : ver/<jour> { o: { id: 1 } }.
  async function valider() {
    const par: Record<string, Record<string, number>> = {};
    k.aValider.forEach(d => { (par[d.day] = par[d.day] || {})[d.id] = 1; etat.valides.add(d.id); });
    etat.valides = new Set(etat.valides);
    if (live.mode === 'pret') for (const j in par) await ecrire('ver', j, { o: par[j] });
  }
  const payerCaissier = (c: string, mode: '' | 'encaisser' = '') => { etat.preCaissier = eposDe(c) || c; etat.preMode = mode; aller('payer'); };
  // Relevé mensuel en PDF : créé sur le téléphone, adem le partage lui-même (rien n'est envoyé tout seul).
  const MOIS_LISTE = moisRecents();
  let moisPdf = $state(MOIS_LISTE[1].v), caissierPdf = $state(''), msgPdf = $state(''), envoiPdf = $state(false);
  const peutReleve = () => etat.role === 'proprietaire' || !!Number(etat.perms.rel);
  async function creerPdf(a: any) {
    envoiPdf = true; msgPdf = '';
    try { const r = relevePdf(a, moisPdf, caissierPdf); msgPdf = await partagerFichier(r.octets, r.nom, r.titre); }
    catch (e) { msgPdf = 'PDF impossible : ' + String((e as Error)?.message || e); }
    envoiPdf = false;
  }
  const statut = (a: any) => a.off ? ['désactivé', ''] : a.c.over ? [Math.round(a.c.pct * 100) + ' % de la limite', 'dette'] : a.c.late ? ['retard ' + a.c.since + ' j', 'retard'] : a.c.debt > 0 ? ['en cours', 'recu'] : ['en règle', 'recu'];
</script>

{#if choisi}
  {@const a = choisi}
  <button class="puce" onclick={() => aller('dettes')}>‹ Toutes les dettes</button>
  <section class="carte fiche">
    <div class="tete"><div><h1>{a.n}</h1><small class="discret">{a.city} · {a.tel || 'pas de téléphone'}</small></div>
      <span class="badge {statut(a)[1]}">{statut(a)[0]}</span></div>
    <div class="solde chiffre" class:dette={a.c.debt > 0}>{DA(a.c.debt)}</div>
    <div class="jauge"><div style="inline-size: {Math.min(100, a.c.pct * 100)}%" class:rouge={a.c.over}></div></div>
    <small class="discret">Limite {DA(a.lim)} · paiement attendu tous les {a.days} j · ancienneté : {DA(a.c.age.a)} (0-3 j), {DA(a.c.age.b)} (4-7 j), {DA(a.c.age.c)} (+7 j)</small>
  </section>
  <section class="carte bloc">
    <h2>Reste par caissier</h2>
    {#each Object.entries(a.c.byCash) as [c, m]}
      <div class="caissier"><div class="g"><span class="nom">{c}</span><b class="chiffre" class:dette={Number(m) > 0} class:recu={Number(m) < 0}>{DA(Number(m))}</b></div>
        {#if etat.permPay && eposDe(c)}
          {#if Number(m) > 0 && peutEncaisser()}<button class="btn secondaire petit" onclick={() => payerCaissier(c, 'encaisser')}>Encaisser</button>{/if}
          <button class="btn secondaire petit" onclick={() => payerCaissier(c)}>Payer</button>{/if}</div>
    {:else}<p class="discret">Rien à répartir.</p>{/each}
  </section>
  {#if peutReleve()}
    <section class="carte bloc">
      <h2>Relevé du mois (PDF)</h2>
      <div class="pdf">
        <select class="champ" bind:value={moisPdf} aria-label="Mois">{#each MOIS_LISTE as m (m.v)}<option value={m.v}>{m.nom}</option>{/each}</select>
        <select class="champ" bind:value={caissierPdf} aria-label="Caissier"><option value="">Tous les caissiers</option>{#each (a.cash || []) as c (c)}<option value={c}>{c}</option>{/each}</select>
        <button class="btn principal" disabled={envoiPdf} onclick={() => creerPdf(a)}>{envoiPdf ? 'Création…' : 'Créer et partager'}</button>
      </div>
      <small class="discret">Le PDF reste sur ce téléphone : c'est vous qui choisissez à qui l'envoyer.</small>
      {#if msgPdf}<p class="alerte">{msgPdf}</p>{/if}
    </section>
  {/if}
  <section class="carte bloc">
    <h2>Relevé</h2>
    {#each [...a.c.lines].reverse() as o (o.id)}<LigneOp {o} jour />{/each}
  </section>
{:else}
  {#if etat.role === 'proprietaire' || etat.perms.det}
  <section class="kpis">
    <div class="carte kpi"><small class="discret">Dette totale</small><b class="chiffre dette">{DA(k.detteTotale)}</b></div>
    <div class="carte kpi"><small class="discret">En retard</small><b class="chiffre" class:retard={k.retards}>{k.retards}</b></div>
    <div class="carte kpi"><small class="discret">Hors limite</small><b class="chiffre" class:dette={k.horsLimite}>{k.horsLimite}</b></div>
  </section>
  {/if}
  {#if k.aValider.length && (etat.role === 'proprietaire' || etat.perms.val)}
    <section class="carte bloc valider">
      <span class="g"><b>{k.aValider.length} dépôt(s) de Salim à valider</b><small class="discret">{DA(k.aValider.reduce((s, d) => s + d.m, 0))}</small></span>
      <button class="btn principal" onclick={valider}>Valider</button>
    </section>
  {/if}
  <input class="recherche" type="search" placeholder="Chercher un agent, une ville, un caissier" bind:value={q} />
  <section class="carte">
    {#each liste as a (a.id)}
      <button class="agent" class:off={a.off} onclick={() => aller('dettes/' + a.id)}>
        <span class="point {statut(a)[1]}"></span>
        <span class="g"><b>{a.n}</b><small class="discret">{a.city} · {statut(a)[0]}</small></span>
        <span class="chiffre" class:dette={a.c.debt > 0}>{etat.role === 'proprietaire' || etat.perms.det ? DA(a.c.debt) : ''}</span>
      </button>
    {/each}
  </section>
{/if}

<style>
  .pdf { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
  .pdf .champ { flex: 1 1 140px; min-height: 44px; }
  .recherche { width: 100%; min-height: 48px; border-radius: var(--rayon); border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-bottom: 12px; }
  .agent { display: flex; align-items: center; gap: 12px; width: 100%; padding: 14px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; }
  .agent:last-child { border-bottom: 0; }
  .agent.off { opacity: .5; }
  .point { width: 10px; height: 10px; border-radius: 50%; background: var(--bord); flex: none; }
  .point.dette { background: var(--dette); } .point.retard { background: var(--retard); } .point.recu { background: var(--action); }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  small { font-size: 13px; }
  .fiche, .bloc { padding: 16px; margin: 12px 0; }
  .tete { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .solde { font-size: 32px; font-weight: 800; margin: 12px 0 8px; }
  .jauge { height: 8px; border-radius: 4px; background: var(--fond); overflow: hidden; margin-bottom: 8px; }
  .jauge div { height: 100%; background: var(--action); } .jauge div.rouge { background: var(--dette); }
  .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
  .kpi { padding: 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .kpi b { font-size: clamp(14px, 3.9vw, 17px); white-space: nowrap; }
  .valider { display: flex; align-items: center; gap: 12px; margin: 0 0 12px; }
  .petit { min-height: 40px; }
  .caissier { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .caissier:last-child { border-bottom: 0; }
  .caissier .nom { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .caissier b { white-space: nowrap; }
  .caissier .btn { flex: none; }
</style>
