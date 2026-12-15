<script lang="ts">
  // Rapport des caissiers : classement par performance et commission de chacun (Profit report du site, lu par AutoMob),
  // avec ce que Moby leur a rechargé sur la même période.
  import * as C from '../lib/core';
  import { etat } from '../lib/etat.svelte';
  import { site, relier, lireProfitPeriode } from '../lib/site.svelte';
  import { live } from '../lib/live.svelte';
  import { tauxDe, choixTaux, changerTaux as ecrireTaux, commissionDe } from '../lib/commission';
  import { DA } from '../lib/format';

  const J = 86400000;
  const t0 = new Date().setHours(0, 0, 0, 0);
  const auj = new Date();
  const PERIODES: [string, string, number, number][] = [
    ['jour', "Aujourd'hui", t0, Date.now()],
    ['7', '7 jours', t0 - 6 * J, Date.now()],
    ['mois', 'Ce mois', new Date(auj.getFullYear(), auj.getMonth(), 1).getTime(), Date.now()],
    ['prec', 'Mois dernier', new Date(auj.getFullYear(), auj.getMonth() - 1, 1).getTime(), new Date(auj.getFullYear(), auj.getMonth(), 1).getTime() - 1]
  ];
  let periode = $state('mois');
  // Dates choisies (du … au …, incluses).
  let du = $state(C.dayKey(t0 - 6 * J)), au = $state(C.dayKey(t0));
  const enT = (j: string) => new Date(j + 'T00:00').getTime();
  const p = $derived<[string, string, number, number]>(periode === 'perso'
    ? ['perso', 'du ' + du.slice(8) + '/' + du.slice(5, 7) + ' au ' + au.slice(8) + '/' + au.slice(5, 7), enT(du <= au ? du : au), Math.min(Date.now(), enT(du <= au ? au : du) + J - 1)]
    : PERIODES.find(x => x[0] === periode)!);
  // Filtres : nom du caissier, compte gérant (agent), caissiers actifs seulement.
  let cherche = $state(''), agentF = $state(''), actifsSeuls = $state(false);
  const TRIS = [['part', 'Ma part'], ['commission', 'Commission'], ['depIn', 'Dépôts joueurs'], ['net', 'Net joueurs'], ['recharge', 'Rechargé']] as const;
  let tri = $state<'part' | 'commission' | 'depIn' | 'net' | 'recharge'>('part');

  let tauxMsg = $state('');
  const changerTaux = async (nom: string, t: number) => { tauxMsg = await ecrireTaux(nom, t); };

  const reel = $derived(live.mode === 'pret');
  // Petite attente pour les dates choisies à la main (pas une lecture par chiffre tapé).
  $effect(() => { const [, , de, a] = p; if (!(reel && etat.role === 'proprietaire')) return; const t = setTimeout(() => lireProfitPeriode(de, a), periode === 'perso' ? 700 : 0); return () => clearTimeout(t); });

  // En démo, les chiffres d'exemple (30 jours) sont ramenés à la période.
  const facteur = $derived(site.profitReel ? 1 : Math.max(1, Math.round((p[3] - p[2]) / J)) / 30);
  const lignes = $derived(site.profit.map(x => {
    const mc = relier(x.caissier) || relier(site.epos.find(e => e.n.replace(/^.*? - /, '') === x.caissier.replace(/^.*? - /, ''))?.n || '');
    const recharge = mc ? etat.depots.filter(d => !d.x && d.c === mc.c && d.a === mc.a.id && d.t >= p[2] && d.t <= p[3]).reduce((s, d) => s + d.m, 0) : 0;
    const depIn = Math.round(x.depIn * facteur), depOut = Math.round(x.depOut * facteur), commission = site.profitReel ? Math.round(x.commission) : commissionDe(depIn, depOut);
    const nom = x.caissier.replace(/^.*? - /, ''), taux = tauxDe(nom);
    return { nom, agent: mc?.a?.n || '', depIn, depOut, net: depIn - depOut, commission, taux, part: Math.round(commission * taux / 100), recharge };
  }).filter(x => (!cherche || x.nom.toLowerCase().includes(cherche.trim().toLowerCase()))
    && (!agentF || (agentF === '-' ? !x.agent : x.agent === agentF)) && (!actifsSeuls || x.depIn > 0))
    .sort((a, b) => b[tri] - a[tri]));
  const agentsListe = $derived([...new Set(site.profit.map(x => (relier(x.caissier) || relier(site.epos.find(e => e.n.replace(/^.*? - /, '') === x.caissier.replace(/^.*? - /, ''))?.n || ''))?.a?.n || '').filter(Boolean))].sort());
  const filtre = $derived(!!(cherche || agentF || actifsSeuls));
  const tot = (k: 'depIn' | 'depOut' | 'commission' | 'part' | 'recharge' | 'net') => lignes.reduce((s, x) => s + x[k], 0);
  const max = $derived(Math.max(1, ...lignes.map(x => Math.abs(x[tri]))));
  const actifs = $derived(lignes.filter(x => x.depIn > 0).length);

  // Commission par jour (rapport réel seulement ; en démo, une courbe d'exemple).
  const parJour = $derived(site.profitReel ? site.profitJours.filter(x => { const t = new Date(x.j + 'T12:00').getTime(); return t >= p[2] && t <= p[3] + J; })
    : Array.from({ length: Math.min(31, Math.max(1, Math.round((p[3] - p[2]) / J))) }, (_, i) => ({ j: C.dayKey(p[2] + i * J), depIn: 0, commission: Math.round(tot('commission') / Math.max(1, Math.round((p[3] - p[2]) / J)) * (0.7 + ((i * 37) % 60) / 100)) })));
  const maxJ = $derived(Math.max(1, ...parJour.map(x => x.commission)));
  function exporter() {
    const l = [['Caissier', 'Dépôts', 'Retraits', 'Net', 'Commission (5 % + 2 %)', 'Taux', 'Ma part', 'Rechargé par Moby'], ...lignes.map(x => [x.nom, x.depIn, x.depOut, x.net, x.commission, x.taux + ' %', x.part, x.recharge])];
    const csv = '﻿' + l.map(r => r.join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'moby-caissiers-' + C.dayKey(p[2]) + '-' + C.dayKey(p[3]) + '.csv';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">Réservé au propriétaire.</p>
{:else}
  <div class="filtres">{#each PERIODES as [v, t]}<button class="puce" aria-pressed={periode === v} onclick={() => (periode = v)}>{t}</button>{/each}
    <button class="puce" aria-pressed={periode === 'perso'} onclick={() => (periode = 'perso')}>📅 Dates</button></div>
  {#if periode === 'perso'}
    <div class="dates carte">
      <label>Du<input type="date" bind:value={du} max={C.dayKey(Date.now())} /></label>
      <label>Au<input type="date" bind:value={au} max={C.dayKey(Date.now())} /></label>
    </div>
  {/if}

  <section class="carte total">
    <small>Ma part ({p[1].toLowerCase()})</small><b class="chiffre gros recu">{DA(tot('part'))}</b>
    <small>sur {DA(tot('commission'))} de commission des caissiers</small>
    <div class="trois">
      <span><small>Dépôts joueurs</small><b class="chiffre">{DA(tot('depIn'))}</b></span>
      <span><small>Retraits joueurs</small><b class="chiffre">{DA(tot('depOut'))}</b></span>
      <span><small>Caissiers actifs</small><b class="chiffre">{actifs} / {lignes.length}</b></span>
    </div>
  </section>

  {#if parJour.length > 1}
    <section class="carte bloc">
      <h2>Commission par jour</h2>
      <div class="graphe" role="img" aria-label="Commission par jour">
        {#each parJour as x (x.j)}<span class="col" title="{x.j} : {DA(x.commission)}"><span class="b" style="height:{Math.max(2, (x.commission / maxJ) * 100)}%"></span></span>{/each}
      </div>
      <div class="axe"><small class="discret">{parJour[0].j.slice(8)}/{parJour[0].j.slice(5, 7)}</small><small class="discret">meilleur jour {DA(maxJ)}</small><small class="discret">{parJour[parJour.length - 1].j.slice(8)}/{parJour[parJour.length - 1].j.slice(5, 7)}</small></div>
    </section>
  {/if}

  <div class="filtres">{#each TRIS as [v, t]}<button class="puce" aria-pressed={tri === v} onclick={() => (tri = v)}>{t}</button>{/each}</div>

  <div class="filtre-l">
    <input type="search" placeholder="Chercher un caissier" bind:value={cherche} />
    <select aria-label="Compte gérant" bind:value={agentF}>
      <option value="">Tous les comptes</option>
      {#each agentsListe as a}<option value={a}>{a}</option>{/each}
      <option value="-">Non reliés</option>
    </select>
    <button class="puce" aria-pressed={actifsSeuls} onclick={() => (actifsSeuls = !actifsSeuls)}>Actifs</button>
    {#if filtre}<button class="puce" onclick={() => { cherche = ''; agentF = ''; actifsSeuls = false; }}>✕</button>{/if}
  </div>

  <section class="carte bloc">
    <div class="tete"><h2>Classement des caissiers{filtre ? ' (filtré)' : ''}</h2><button class="btn secondaire petit" onclick={exporter} disabled={!lignes.length}>Exporter</button></div>
    {#each lignes as x, i (x.nom)}
      <div class="rang">
        <span class="num" class:podium={i < 3}>{i + 1}</span>
        <span class="g">
          <span class="haut"><b>{x.nom}</b><b class="chiffre recu">{DA(x.part)}</b></span>
          <span class="taux"><small class="discret">commission {DA(x.commission)} · ma part</small>
            <select aria-label="Taux de {x.nom}" value={x.taux} onchange={e => changerTaux(x.nom, +e.currentTarget.value)}>
              {#each choixTaux(x.taux) as t}<option value={t}>{t} %</option>{/each}
            </select></span>
          <span class="barre"><span style="width:{Math.max(2, (Math.abs(x[tri]) / max) * 100)}%"></span></span>
          <small class="discret">{x.agent ? x.agent + ' · ' : ''}dépôts {DA(x.depIn)} · retraits {DA(x.depOut)} · net {DA(x.net)}{x.recharge ? ' · rechargé ' + DA(x.recharge) : ''}</small>
        </span>
      </div>
    {:else}<p class="discret">{site.profitCharge ? '' : 'Aucune donnée pour cette période.'}</p>{/each}
    {#if site.profitCharge}<p class="note discret">{lignes.length ? 'Mise à jour par AutoMob…' : 'Lecture du rapport sur le site par AutoMob…'}</p>{/if}
    {#if site.profitErreur}<p class="note rouge">{site.profitErreur}</p>{/if}
    {#if tauxMsg}<p class="note rouge">{tauxMsg}</p>{/if}
    <p class="note discret">{site.profitReel ? 'Profit report du site.' : 'Données d’exemple.'} Commission d'un caissier (créditée par le site) = 5 % de ses dépôts + 2 % de ses retraits, du 1er à la fin du mois. Ma part = 10 à 20 % de cette commission, selon le taux choisi pour chaque caissier. « Rechargé » = ce que Moby a payé à ce caissier sur la période.</p>
  </section>
{/if}

<style>
  .dates { display: flex; gap: 10px; padding: 10px 12px; margin-bottom: 10px; }
  .dates label { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--encre-2); }
  .dates input, .filtre-l input, .filtre-l select { min-height: 42px; border-radius: 12px; border: 1px solid var(--bord); background: var(--surface); color: var(--encre); padding: 0 10px; font: inherit; }
  .filtre-l { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
  .filtre-l input { flex: 1 1 100%; min-width: 0; }
  .filtre-l select { flex: 1; min-width: 0; }
  .taux { display: flex; align-items: center; gap: 6px; margin: 2px 0 4px; }
  .taux select { min-height: 32px; border-radius: 10px; border: 1px solid var(--bord); background: var(--surface); color: var(--encre); padding: 0 8px; font-weight: 600; }
  .filtres { display: flex; gap: 8px; flex-wrap: wrap; padding-bottom: 6px; margin-bottom: 4px; }
  .total { padding: 16px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 2px; }
  .total small, .trois small { font-size: 12px; color: var(--encre-2); }
  .gros { font-size: 28px; font-weight: 800; }
  .trois { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
  .trois span { display: flex; flex-direction: column; gap: 2px; } .trois b { font-size: 14px; }
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .tete { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 6px; } .tete h2 { margin: 0; }
  .rang { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--bord); }
  .rang:last-of-type { border-bottom: 0; }
  .num { width: 28px; height: 28px; flex: none; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 13px; background: var(--bord); color: var(--encre-2); }
  .num.podium { background: var(--action-doux); color: var(--action); }
  .g { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .haut { display: flex; justify-content: space-between; gap: 8px; }
  .barre { height: 6px; border-radius: 3px; background: var(--fond); overflow: hidden; }
  .barre span { display: block; height: 100%; background: var(--heros, var(--action)); border-radius: 3px; }
  small { font-size: 12px; }
  .graphe { display: flex; align-items: flex-end; gap: 3px; height: 90px; }
  .graphe .col { flex: 1; height: 100%; display: flex; align-items: flex-end; }
  .graphe .b { width: 100%; border-radius: 3px 3px 0 0; background: var(--heros, var(--action)); }
  .axe { display: flex; justify-content: space-between; margin-top: 6px; }
  .note { font-size: 13px; margin-top: 10px; }
</style>
