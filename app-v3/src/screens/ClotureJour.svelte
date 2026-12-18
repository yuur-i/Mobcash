<script lang="ts">
  // Clôture de la journée (reprise de la v2) : espèces comptées et solde du compte maître contre l'attendu,
  // enregistrée dans own/clos { o: { <jour>: { t, cash, cashExp, master, masterExp, dep, enc, n } } }.
  // Après la clôture, l'opérateur ne saisit plus sur ce jour et toute annulation du jour est signalée (lc).
  import { etat, calcul, verifie } from '../lib/etat.svelte';
  import { live, ecrire } from '../lib/live.svelte';
  import * as C from '../lib/core';
  import { DA, nombre, date } from '../lib/format';
  const k = $derived(calcul());
  const jour = C.dayKey(Date.now());
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const r = [t0.getTime(), t0.getTime() + C.DAY];
  // Attendu : trésorerie depuis toujours (comme la v2), pas seulement le mois.
  const t = $derived(C.treasury(etat.reglages, etat.depots, etat.paiements, etat.tresorerie, undefined));
  const ds = $derived(etat.depots.filter(o => !o.x && o.t >= r[0] && o.t < r[1]));
  const ps = $derived(etat.paiements.filter(o => !o.x && o.k === 'p' && o.t >= r[0] && o.t < r[1]));
  const somme = (l: any[]) => l.reduce((s, o) => s + (+o.m || 0), 0);
  const attente = $derived(ds.filter(d => d.by === 's' && !verifie(d)).length);
  const fait = $derived(etat.clos[jour]);
  const passees = $derived(Object.keys(etat.clos).sort().reverse().slice(0, 10));
  let cash = $state(''), master = $state(''), note = $state(''), msg = $state(''), occupe = $state(false);
  const lire = (s: string) => { const v = String(s).trim(); if (!v) return NaN; const n = Number(v.replace(/[^\d]/g, '')); return /^[-−]/.test(v) ? -n : n; };
  const ec = $derived(isFinite(lire(cash)) ? lire(cash) - Math.round(t.cash) : NaN);
  const em = $derived(isFinite(lire(master)) ? lire(master) - Math.round(t.master) : NaN);
  async function cloturer() {
    const c = lire(cash), m = lire(master);
    if (!isFinite(c)) { msg = 'Saisissez les espèces comptées.'; return; }
    if (((ec || 0) || (isFinite(em) ? em : 0)) && note.trim().length < 3) { msg = 'Il y a un écart : expliquez-le en une ligne.'; return; }
    occupe = true;
    const z = { t: Date.now(), cash: c, cashExp: Math.round(t.cash), master: isFinite(m) ? m : null, masterExp: Math.round(t.master), dep: somme(ds), enc: somme(ps), n: note.trim() };
    const e = await ecrire('own', 'clos', { o: { [jour]: z } });
    occupe = false;
    if (e) { msg = e; return; }
    if (live.mode !== 'pret') etat.clos = { ...etat.clos, [jour]: z };
    msg = 'Journée clôturée.'; cash = ''; master = ''; note = '';
  }
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">Réservé au propriétaire.</p>
{:else}
  {#if fait}<p class="info">Journée déjà clôturée à {new Date(fait.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}. Une nouvelle clôture remplace la précédente.</p>{/if}
  <section class="kpis">
    <div class="carte kpi"><small class="discret">Dépôts du jour</small><b class="chiffre">{DA(somme(ds))}</b></div>
    <div class="carte kpi"><small class="discret">Encaissé</small><b class="chiffre recu">{DA(somme(ps))}</b></div>
  </section>
  {#if attente}<p class="info alerte">{attente} dépôt(s) de {etat.reglages.colName} pas encore validé(s).</p>{/if}
  <section class="carte detail">
    <label>Espèces comptées (attendu {DA(t.cash)})<input class="champ" inputmode="numeric" bind:value={cash} /></label>
    <label>Solde réel du compte maître sur managment (attendu {DA(t.master)})<input class="champ" inputmode="numeric" bind:value={master} /></label>
    <p class="discret ecarts">{[isFinite(ec) ? 'Écart caisse : ' + DA(ec) : '', isFinite(em) ? 'Écart compte maître : ' + DA(em) : ''].filter(Boolean).join(' · ') || 'Comptez les espèces et relevez le solde du compte maître.'}</p>
    <label>Explication de l’écart (si écart)<input class="champ" bind:value={note} /></label>
    <p class="discret petit">Après la clôture, l’opérateur ne peut plus saisir sur cette journée, et toute annulation d’une ligne du jour demande un motif et reste signalée.</p>
    {#if msg}<p class="info">{msg}</p>{/if}
    <button class="btn principal" disabled={occupe} onclick={cloturer}>{fait ? 'Clôturer à nouveau' : 'Clôturer la journée'}</button>
  </section>
  {#if passees.length}
    <h2>Dernières clôtures</h2>
    <section class="carte detail">
      {#each passees as d (d)}{@const z = etat.clos[d]}
        <div class="rang"><span class="g"><b>{date(C.endOfDay(d))}</b><small class="discret">dépôts {nombre(z.dep || 0)} · encaissé {nombre(z.enc || 0)}{z.n ? ' · ' + z.n : ''}</small></span>
          <span class="chiffre" class:dette={z.cash - z.cashExp !== 0}>écart {nombre((z.cash || 0) - (z.cashExp || 0))}</span></div>
      {/each}
    </section>
  {/if}
{/if}

<style>
  h2 { margin-top: 14px; }
  .kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
  .kpi { padding: 12px; display: flex; flex-direction: column; gap: 2px; }
  .champ { width: 100%; min-height: 46px; border-radius: 12px; border: 1px solid var(--bord); background: var(--surface); padding: 0 12px; margin: 4px 0 10px; }
  .detail { padding: 12px 16px; display: flex; flex-direction: column; }
  label { font-size: 13px; color: var(--encre-2); font-weight: 600; }
  .info { background: var(--action-doux); border-radius: 12px; padding: 10px 12px; font-size: 14px; }
  .info.alerte { background: var(--retard-doux); }
  .ecarts, .petit { font-size: 13px; margin: 0 0 10px; }
  .rang { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .rang:last-child { border-bottom: 0; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; } small { font-size: 13px; }
</style>
