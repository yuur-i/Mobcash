<script lang="ts">
  // Contrôle des encaisseurs (Salim, et les gérants comme Sam qui ramassent eux-mêmes) par le propriétaire : bilan par période, espèces en main, remise reçue, validations, détail.
  import * as C from '../lib/core';
  import { calcul, etat } from '../lib/etat.svelte';
  import { live, ecrire, uid } from '../lib/live.svelte';
  import { DA } from '../lib/format';
  import { aller } from '../lib/route.svelte';
  import LigneOp from '../components/LigneOp.svelte';

  const k = $derived(calcul());
  const principal = $derived(etat.reglages.colName || 'Salim');
  // Un gérant apparaît ici dès son premier ramassage ou dépôt envoyé par lui-même.
  const cle = (x: any) => String(x || '').trim().toLowerCase();
  const encaisseurs = $derived.by(() => {
    const m = new Map<string, string>([[cle(principal), principal]]);
    for (const n of Object.keys(k.tresor.held || {})) if (n && !m.has(cle(n))) m.set(cle(n), n);
    for (const d of etat.depots) if (d.by === 'g') { const n = nom(d.a); if (!m.has(cle(n))) m.set(cle(n), n); }
    return [...m.values()];
  });
  let choisi = $state('');
  const col = $derived(choisi || principal);
  const estPrincipal = $derived(cle(col) === cle(principal));
  const PERIODES = [['jour', "Aujourd'hui"], ['7', '7 jours'], ['mois', 'Ce mois']] as const;
  let periode = $state<'jour' | '7' | 'mois'>('jour');
  const t0 = new Date().setHours(0, 0, 0, 0);
  const debut = $derived(periode === 'jour' ? t0 : periode === '7' ? t0 - 6 * C.DAY : new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime());
  const b = $derived(C.collectorDay(col, etat.paiements, etat.tresorerie, debut, Date.now() + 1));
  const especes = $derived(k.tresor.held?.[col] || 0);
  const nom = (id: string) => etat.agents.find(a => a.id === id)?.n || '?';
  const estCol = (x: any) => cle(x) === cle(col);
  // Tout ce que l'encaisseur a fait sur la période : encaissements, dépenses, remises, dépôts qu'il a saisis.
  const ops = $derived([
    ...etat.paiements.filter(o => estCol(o.col) || (estPrincipal && o.by === 's')),
    ...etat.tresorerie.filter(o => estCol(o.col)),
    ...etat.depots.filter(o => (estPrincipal ? o.by === 's' : o.by === 'g' && estCol(nom(o.a))))
  ].filter(o => o.t >= debut).sort((x, y) => y.t - x.t));
  const aValider = $derived(k.aValider);

  async function validerTout() {
    const par: Record<string, Record<string, number>> = {};
    aValider.forEach(d => { (par[d.day] = par[d.day] || {})[d.id] = 1; etat.valides.add(d.id); });
    etat.valides = new Set(etat.valides);
    if (live.mode === 'pret') for (const j in par) await ecrire('ver', j, { o: par[j] });
  }

  // Remise : Salim te donne les espèces. Même écriture que la v2 et le bot : own/<AAAA-MM> { k:'h', m, col }.
  let remise = $state(''), confirmer = $state(false), msg = $state(''), envoi = $state(false);
  async function remettre() {
    const m = Number(remise || 0); if (!(m > 0) || envoi) return;
    envoi = true;
    const t = Date.now(), mois = C.dayKey(t).slice(0, 7), id = uid();
    const ligne = { k: 'h', m, col, t, n: 'Remise reçue (Moby)' };
    if (live.mode === 'pret') msg = await ecrire('own', mois, { o: { [id]: ligne } });
    else { etat.tresorerie = [...etat.tresorerie, { ...ligne, id } as any]; msg = ''; }
    if (!msg) { msg = 'Remise de ' + DA(m) + ' enregistrée.'; remise = ''; confirmer = false; }
    envoi = false;
  }
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">Réservé au propriétaire.</p>
{:else}
  {#if encaisseurs.length > 1}<div class="periodes">{#each encaisseurs as n (n)}<button class="puce" aria-pressed={col === n} onclick={() => { choisi = n; remise = ''; confirmer = false; msg = ''; }}>{n}</button>{/each}</div>{/if}
  <div class="periodes">{#each PERIODES as [v, t]}<button class="puce" aria-pressed={periode === v} onclick={() => (periode = v)}>{t}</button>{/each}</div>

  <section class="kpis">
    <div class="carte kpi"><small>Encaissé</small><b class="chiffre recu">{DA(b.got)}</b><small>{b.n} encaissement(s) · {b.agents} agent(s)</small></div>
    <div class="carte kpi"><small>Espèces en main</small><b class="chiffre" class:dette={especes > 0}>{DA(especes)}</b><small>à remettre</small></div>
    <div class="carte kpi"><small>Carburant et frais</small><b class="chiffre">{DA(b.exp)}</b></div>
    <div class="carte kpi"><small>Remis à toi</small><b class="chiffre">{DA(b.rem)}</b></div>
  </section>

  <section class="carte bloc">
    <h2>Remise reçue de {col}</h2>
    <div class="rangee">
      <input class="champ" inputmode="numeric" placeholder="Montant en DA" value={remise}
        oninput={(e) => { remise = (e.currentTarget as HTMLInputElement).value.replace(/\D/g, ''); confirmer = false; msg = ''; }} />
      {#if especes > 0}<button class="puce" onclick={() => { remise = String(Math.round(especes)); confirmer = false; }}>Tout : {DA(especes)}</button>{/if}
    </div>
    {#if !confirmer}
      <button class="btn principal plein" disabled={!(Number(remise) > 0)} onclick={() => (confirmer = true)}>Enregistrer la remise</button>
    {:else}
      <p class="note">{col} t'a remis {DA(Number(remise))} en espèces ?</p>
      <div class="deux"><button class="btn" onclick={() => (confirmer = false)}>Annuler</button><button class="btn principal" disabled={envoi} onclick={remettre}>Oui, reçu</button></div>
    {/if}
    {#if msg}<p class="note">{msg}</p>{/if}
  </section>

  {#if aValider.length}
    <section class="carte bloc">
      <div class="tete"><h2>À valider · {aValider.length}</h2><button class="btn principal petit" onclick={validerTout}>Tout valider</button></div>
      {#each aValider.slice(0, 20) as o (o.id)}<LigneOp {o} nom={nom(o.a)} jour />{/each}
    </section>
  {/if}

  <section class="carte bloc">
    <div class="tete"><h2>Détail · {ops.length}</h2><button class="btn secondaire petit" onclick={() => aller('tournee')}>Tournée</button></div>
    {#each ops.slice(0, 80) as o (o.id)}<LigneOp {o} nom={o.a ? nom(o.a) : ''} jour={periode !== 'jour'} />
    {:else}<p class="discret">Rien sur cette période.</p>{/each}
  </section>
{/if}

<style>
  .periodes { display: flex; gap: 8px; margin-bottom: 12px; }
  .kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
  .kpi { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; }
  .kpi small { font-size: 12px; color: var(--encre-2); } .kpi b { font-size: 19px; }
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .rangee { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
  .champ { flex: 1; min-width: 160px; min-height: 48px; border-radius: 14px; border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; }
  .plein { width: 100%; }
  .deux { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .note { font-size: 14px; margin: 8px 0; }
  .tete { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 4px; }
  .tete h2 { margin: 0; }
</style>
