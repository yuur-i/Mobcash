<script lang="ts">
  import { calcul, etat, peutPayer } from '../lib/etat.svelte';
  import { site, STATUTS } from '../lib/site.svelte';
  import { DA, heure } from '../lib/format';
  import { aller } from '../lib/route.svelte';
  import * as C from '../lib/core';
  import { automob } from '../lib/automob.svelte';
  const k = $derived(calcul());
  const autoKo = $derived(peutPayer() && automob.connu && (automob.muetMin > 0 || automob.deconnecte || (automob.batterie !== null && automob.batterie <= 15 && !automob.charge)));
  const proprio = $derived(etat.role === 'proprietaire');
  const t0 = new Date().setHours(0, 0, 0, 0);
  const payeJour = $derived(site.historique.filter(h => h.t >= t0).reduce((s, h) => s + h.m, 0));
  const bas = $derived(site.epos.filter(e => !e.del && (site.soldes[e.n] || 0) < 10000));
  const erreurs = $derived(site.paiements.filter(p => p.statut === 'erreur'));
  const lents = $derived(site.paiements.filter(p => p.statut === 'lent'));
  const recents = $derived(site.paiements.slice(0, 4));
  // Tableau de bord du propriétaire : chiffres du jour / du mois, Salim, plus grosses dettes, 7 derniers jours.
  const mois0 = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const somme = (l: any[], de: number, a = Infinity) => l.filter(o => !o.x && o.t >= de && o.t < a).reduce((s, o) => s + (Number(o.m) || 0), 0);
  const recus = $derived(etat.paiements.filter((o: any) => o.k === 'p'));
  const depMois = $derived(somme(etat.depots, mois0)), recuMois = $derived(somme(recus, mois0));
  const depJour = $derived(somme(etat.depots, t0)), recuJour = $derived(somme(recus, t0));
  const col = $derived(etat.reglages.colName || 'Salim');
  const especes = $derived(k.tresor.held?.[col] || 0);
  const top = $derived(k.actifs.filter(a => a.c.debt > 0).slice(0, 5));
  const jours = $derived.by(() => Array.from({ length: 7 }, (_, i) => {
    const de = t0 - (6 - i) * 86400000, a = de + 86400000;
    return { j: new Date(de).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', ''), d: somme(etat.depots, de, a), r: somme(recus, de, a) };
  }));
  const maxJ = $derived(Math.max(1, ...jours.map(j => Math.max(j.d, j.r))));
  // Propositions : besoin en solde maître (moyenne par jour de semaine sur 4 semaines), contrôles automatiques, promesses du jour.
  const prevision = $derived(C.forecast(etat.depots, Date.now(), 3));
  const manque = $derived(Math.max(0, Math.round(prevision.total - site.maitre)));
  const parId = $derived(Object.fromEntries(etat.agents.map(a => [a.id, a])));
  const controles = $derived(C.anomalies(etat.depots, etat.paiements, parId, Date.now(), 7).filter((c: any) => !/^Dépôt à \d+ h/.test(c.txt)).slice(0, 5));
  // Qui appeler aujourd'hui (repris de la v2) : score de risque 0 à 100 de core.riskRank.
  const appeler = $derived(k.risque.filter((r: any) => r.score >= 20 || r.why.length));
  let tousAppels = $state(false);
  const promJour = $derived(etat.promesses.filter((p: any) => !p.x && p.d === C.dayKey(Date.now())).map((p: any) => ({ p, s: C.promiseStatus(p, etat.paiements, Date.now()) })));
  const ouvrir = (n: string) => { etat.ficheEpos = n; aller('site'); };
</script>

<section class="heros">
  <div class="etat"><span class="point" class:off={!site.connecte}></span>
    {site.connecte ? 'managment.io fonctionne sur Moby' : 'managment.io déconnecté'}</div>
  {#if proprio}
    <small>Solde du compte maître</small>
    <b class="chiffre gros">{DA(site.maitre)}</b>
  {:else}
    <small>Encaissé aujourd'hui</small>
    <b class="chiffre gros">{DA(k.encaisseur.got)}</b>
  {/if}
  <div class="ligne-h"><span>Payé sur le site aujourd'hui</span><b class="chiffre">{DA(payeJour)}</b></div>
</section>

<div class="actions">
  {#if peutPayer()}<button class="action" onclick={() => aller('payer')}><span class="ic">＋</span>Payer</button>{/if}
  {#if proprio}
    <button class="action" onclick={() => aller('site')}><span class="ic">▦</span>Caissiers</button>
    <button class="action" onclick={() => { etat.ficheEpos = ''; aller('site/historique'); }}><span class="ic">↺</span>Historique</button>
    <button class="action" onclick={() => aller('rapports')}><span class="ic">%</span>Rapports</button>
  {:else}
    <button class="action" onclick={() => aller('tournee')}><span class="ic">⌖</span>Tournée</button>
    <button class="action" onclick={() => aller('dettes')}><span class="ic">≡</span>Dettes</button>
    <button class="action" onclick={() => aller('saisie')}><span class="ic">✎</span>Saisie</button>
  {/if}
</div>

{#if autoKo || erreurs.length || bas.length || k.retards || (proprio && (k.horsLimite || k.aValider.length || !site.connecte || lents.length))}
  <section class="carte bloc">
    <h2>À regarder</h2>
    {#if autoKo}<button class="alerte rouge" onclick={() => aller('automob')}>AutoMob : {automob.muetMin ? 'aucun signe depuis ' + automob.muetMin + ' min' : automob.deconnecte ? 'déconnecté du site' : 'batterie à ' + automob.batterie + ' %'} · toucher pour relancer</button>{/if}
    {#each erreurs as p (p.id)}<button class="alerte rouge" onclick={() => aller('payer')}>Paiement en erreur : {p.caissier} · {DA(p.m)}</button>{/each}
    {#if bas.length}
      <div class="alerte groupe"><span>Solde bas sur le site · {bas.length} caissier(s) — touchez pour payer</span>
        <span class="mini">{#each bas as e (e.n)}<button class="puce" onclick={() => ouvrir(e.n)}>{e.n} · {DA(site.soldes[e.n] || 0)}</button>{/each}</span></div>
    {/if}
    {#if proprio && !site.connecte}<button class="alerte rouge" onclick={() => aller('site')}>managment.io déconnecté : ouvre AutoMob sur le téléphone</button>{/if}
    {#each lents as p (p.id)}<button class="alerte rouge" onclick={() => aller('payer')}>Paiement pas pris par AutoMob : {p.caissier} · {DA(p.m)}</button>{/each}
    {#if proprio && k.horsLimite}<button class="alerte retard" onclick={() => aller('dettes')}>{k.horsLimite} agent(s) au-dessus de leur limite</button>{/if}
    {#if proprio && k.aValider.length}<button class="alerte" onclick={() => aller('dettes')}>{k.aValider.length} opération(s) de {col} ou du bot à valider</button>{/if}
    {#if k.retards}<button class="alerte retard" onclick={() => aller('dettes')}>{k.retards} agent(s) en retard de paiement</button>{/if}
  </section>
{/if}

{#if proprio}
  <section class="kpis">
    <button class="carte kpi" onclick={() => aller('dettes')}><small>Dette totale</small><b class="chiffre dette">{DA(k.detteTotale)}</b></button>
    <button class="carte kpi" onclick={() => aller('dettes')}><small>À valider</small><b class="chiffre" class:retard={k.aValider.length > 0}>{k.aValider.length} opération(s)</b></button>
    <div class="carte kpi"><small>Déposé aujourd'hui</small><b class="chiffre">{DA(depJour)}</b></div>
    <div class="carte kpi"><small>Reçu aujourd'hui</small><b class="chiffre recu">{DA(recuJour)}</b></div>
    <div class="carte kpi"><small>Déposé ce mois</small><b class="chiffre">{DA(depMois)}</b></div>
    <div class="carte kpi"><small>Reçu ce mois</small><b class="chiffre recu">{DA(recuMois)}</b></div>
  </section>

  <button class="carte bloc salim" onclick={() => aller('salim')}>
    <h2>{col} aujourd'hui</h2>
    <div class="trois">
      <span><small class="discret">Encaissé</small><b class="chiffre recu">{DA(k.encaisseur.got)}</b></span>
      <span><small class="discret">Carburant</small><b class="chiffre">{DA(k.encaisseur.exp)}</b></span>
      <span><small class="discret">Espèces en main</small><b class="chiffre">{DA(especes)}</b></span>
    </div>
    <small class="discret">{k.route.stops.length} compte(s) à visiter · contrôler ›</small>
  </button>

  <section class="carte bloc">
    <h2>7 derniers jours</h2>
    <div class="graphe" role="img" aria-label="Déposé et reçu par jour sur 7 jours">
      {#each jours as j}
        <div class="col"><div class="barres"><span class="b bd" style="height:{(j.d / maxJ) * 100}%"></span><span class="b br" style="height:{(j.r / maxJ) * 100}%"></span></div><small>{j.j}</small></div>
      {/each}
    </div>
    <div class="legende"><span><i class="bd"></i>Déposé</span><span><i class="br"></i>Reçu</span></div>
  </section>

  <section class="carte bloc">
    <h2>Besoin en solde maître</h2>
    <div class="prev">
      {#each prevision.days as d (d.t)}<span><small class="discret">{d.today ? 'Reste aujourd’hui' : new Date(d.t).toLocaleDateString('fr-FR', { weekday: 'long' })}</small><b class="chiffre">{DA(Math.round(d.need))}</b></span>{/each}
    </div>
    <p class="note" class:rouge={manque > 0}>{manque > 0 ? 'Il manquera environ ' + DA(manque) + ' sur le compte maître d’ici 3 jours : pense à le recharger.' : 'Le compte maître couvre les 3 prochains jours (' + DA(Math.round(prevision.total)) + ' prévus).'}</p>
  </section>

  {#if promJour.length}
    <section class="carte bloc">
      <h2>Promesses du jour</h2>
      {#each promJour as { p, s } (p.id)}
        <div class="rec"><span class="g"><b>{parId[p.a]?.n || '?'}</b><small class="discret">promis {DA(p.m)} · reçu {DA(s.paid)}</small></span>
          <span class="badge {s.st === 'ok' ? 'recu' : 'retard'}">{s.st === 'ok' ? 'Tenue' : 'En attente'}</span></div>
      {/each}
    </section>
  {/if}

  {#if controles.length}
    <section class="carte bloc">
      <h2>Contrôles automatiques (7 jours)</h2>
      {#each controles as c, i (i)}<p class="ctrl" class:grave={c.lvl === 'bad'}>{c.txt}</p>{/each}
    </section>
  {/if}

  {#if appeler.length}
    <section class="carte bloc">
      <h2>Qui appeler aujourd’hui ({appeler.length})</h2>
      {#each appeler.slice(0, tousAppels ? 99 : 5) as r (r.a.id)}
        <div class="rec"><span class="score" class:grave={r.score >= 60} class:moyen={r.score >= 35 && r.score < 60}>{r.score}</span>
          <button class="g ligne-btn appel" onclick={() => aller('dettes/' + r.a.id)}><b>{r.a.n}</b><small class="discret">{r.why.join(' · ') || 'dette en cours'}</small></button>
          {#if r.a.tel}<a class="btn tel" href={'tel:' + String(r.a.tel).replace(/[^\d+]/g, '')} aria-label="Appeler {r.a.n}">☎</a>{/if}</div>
      {/each}
      {#if appeler.length > 5}<button class="puce" onclick={() => (tousAppels = !tousAppels)}>{tousAppels ? 'Moins' : 'Tout voir'}</button>{/if}
    </section>
  {/if}

  {#if top.length}
    <section class="carte bloc">
      <h2>Plus grosses dettes</h2>
      {#each top as a (a.id)}
        <button class="rec ligne-btn" onclick={() => aller('dettes')}><span class="g"><b>{a.n}</b><small class="discret">{a.c.late ? 'En retard · ' : ''}{a.c.over ? 'Hors limite · ' : ''}{a.city || ''}</small></span>
          <span class="chiffre dette">{DA(a.c.debt)}</span></button>
      {/each}
    </section>
  {/if}
{/if}


{#if recents.length}
  <section class="carte bloc">
    <h2>Derniers paiements</h2>
    {#each recents as p (p.id)}
      <div class="rec"><span class="g"><b>{p.caissier}</b><small class="discret">{heure(p.t)}</small></span>
        <span class="chiffre">{DA(p.m)}</span><span class="badge {STATUTS[p.statut][1]}">{STATUTS[p.statut][0]}</span></div>
    {/each}
  </section>
{/if}

<style>
  .heros { background: var(--heros); color: #fff; border-radius: 20px; padding: 18px 18px 14px; display: flex; flex-direction: column; gap: 4px; margin-bottom: 14px; }
  .etat { display: inline-flex; align-items: center; gap: 8px; align-self: flex-start; background: rgba(255,255,255,.16); border-radius: 999px; padding: 5px 12px; font-size: 13px; font-weight: 600; margin-bottom: 10px; }
  .point { width: 8px; height: 8px; border-radius: 50%; background: #4ADE80; box-shadow: 0 0 0 3px rgba(74,222,128,.3); }
  .point.off { background: #F87171; box-shadow: 0 0 0 3px rgba(248,113,113,.3); }
  .heros small { opacity: .85; font-size: 13px; }
  .gros { font-size: 34px; font-weight: 800; letter-spacing: -.01em; }
  .ligne-h { display: flex; justify-content: space-between; border-top: 1px solid rgba(255,255,255,.2); margin-top: 10px; padding-top: 10px; font-size: 14px; }
  .actions { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .action { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 4px; background: var(--surface); border: 1px solid var(--bord); border-radius: 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
  .ic { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: var(--action-doux); color: var(--action); font-size: 20px; font-weight: 700; }
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .alerte { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; text-align: start; background: var(--retard-doux); color: var(--encre); border: 0; border-radius: 12px; padding: 12px 14px; margin-bottom: 8px; font-size: 14px; font-weight: 500; cursor: pointer; }
  button.alerte::after { content: '›'; font-size: 20px; line-height: 1; opacity: .6; }
  button.alerte:active { transform: scale(.985); }
  .alerte.groupe { display: block; cursor: default; }
  .mini { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .mini .puce { font-size: 13px; padding: 5px 10px; }
  .alerte.rouge { background: var(--rouge-doux); color: var(--rouge); font-weight: 600; }
  .alerte.retard { background: var(--dette-doux); }
  .rec { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .rec:last-child { border-bottom: 0; }
  .kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
  .kpi { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; text-align: start; color: inherit; }
  .kpi small { font-size: 12px; color: var(--encre-2); } .kpi b { font-size: 18px; }
  .salim { display: block; width: 100%; text-align: start; color: inherit; }
  .trois { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px; }
  .trois span { display: flex; flex-direction: column; gap: 2px; } .trois b { font-size: 15px; }
  .graphe { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; height: 120px; align-items: end; }
  .col { display: flex; flex-direction: column; align-items: center; gap: 4px; height: 100%; }
  .barres { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; gap: 3px; }
  .b { width: 9px; min-height: 2px; border-radius: 4px 4px 0 0; }
  .bd { background: var(--dette); } .br { background: var(--action); }
  .col small { font-size: 11px; color: var(--encre-2); }
  .legende { display: flex; gap: 14px; margin-top: 8px; font-size: 12px; color: var(--encre-2); }
  .legende i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
  .prev { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 12px; }
  .prev span { display: flex; flex-direction: column; } .prev small { text-transform: capitalize; }
  .note { font-size: 13px; margin: 10px 0 0; }
  .ctrl { margin: 0 0 8px; padding: 10px 12px; border-radius: 12px; background: var(--retard-doux); font-size: 14px; }
  .ctrl.grave { background: var(--rouge-doux); color: var(--rouge); font-weight: 600; }
  .ligne-btn { width: 100%; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; color: inherit; }
  .ligne-btn:last-child { border-bottom: 0; }
  .g { flex: 1; display: flex; flex-direction: column; } small { font-size: 13px; }
  .score { flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 13px; background: var(--action-doux); color: var(--action); }
  .score.moyen { background: var(--retard-doux); color: var(--retard); }
  .score.grave { background: var(--dette-doux, var(--retard-doux)); color: var(--dette); }
  .appel { flex: 1; display: flex; flex-direction: column; align-items: flex-start; background: none; border: 0; text-align: start; padding: 0; cursor: pointer; color: inherit; min-width: 0; }
  .tel { min-height: 40px; padding: 0 12px; text-decoration: none; }
</style>
