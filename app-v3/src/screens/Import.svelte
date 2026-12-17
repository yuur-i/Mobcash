<script lang="ts">
  // Import et rapprochement : automatique avec AutoMob (historique du site déjà synchronisé), ou fichiers CSV du site.
  import * as C from '../lib/core';
  import { untrack } from 'svelte';
  import { etat } from '../lib/etat.svelte';
  import { site, lireHistorique, lireProfitPeriode } from '../lib/site.svelte';
  import { live, ecrire } from '../lib/live.svelte';
  import { DA, heure, date } from '../lib/format';
  import { lignesAutoMob, analyser, enregistrer, dernierImport, commissions, enregistrerCommissions, type LigneSite, type Resultat } from '../lib/rapprochement';

  const J = 86400000, t0 = new Date().setHours(0, 0, 0, 0);
  const nom = (id: string) => etat.agents.find((a: any) => a.id === id)?.n || '?';
  const auto = $derived(!!(etat.reglages as any).autoImp);
  let msg = $state(''), envoi = $state(false);

  async function basculer() {
    const on = !auto;
    const patch: any = { autoImp: on ? 1 : 0 }; if (on) patch.autoImpDe = t0;
    msg = live.mode === 'pret' ? await ecrire('own', 'cfg', patch) : '';
    if (!msg) { Object.assign(etat.reglages, patch); msg = on ? 'Import automatique activé : le serveur rapproche les dépôts du site toutes les 10 minutes, même quand Moby est fermée.' : 'Import automatique désactivé.'; }
  }

  // Source : AutoMob (par défaut) ou un fichier CSV.
  let source = $state<{ nom: string; lignes: LigneSite[] } | null>(null);
  const lignes = $derived(source ? source.lignes : lignesAutoMob());
  const dernier = $derived(dernierImport());
  let per = $state<'last' | 'jour' | '7' | 'tout'>(dernierImport() ? 'last' : 'jour');
  const de = $derived(per === 'last' ? dernier + 1 : per === 'jour' ? t0 : per === '7' ? t0 - 6 * J : 0);
  let r = $state<Resultat | null>(null);
  let coches = $state<Record<string, boolean>>({});
  let douteuxOk = $state<Record<string, boolean>>({});
  function analyse() {
    r = analyser(lignes, de);
    coches = Object.fromEntries(r.miss.map(x => [x.row.mg, true]));
    douteuxOk = Object.fromEntries(r.douteux.map(x => [x.row.mg, true]));
  }
  $effect(() => { void lignes; void de; void etat.depots.length; untrack(analyse); });
  const aAjouter = $derived(r ? r.miss.filter(x => coches[x.row.mg]) : []);
  const aValider = $derived(r ? [...r.match, ...r.douteux.filter(x => douteuxOk[x.row.mg])] : []);

  async function appliquer() {
    if (!r || envoi) return;
    if (!aAjouter.length && !aValider.length) { msg = 'Rien à valider : tout est déjà relié au site.'; return; }
    envoi = true;
    const e = await enregistrer(r, aAjouter, aValider);
    msg = e || aValider.length + ' saisie(s) validée(s), ' + aAjouter.length + ' dépôt(s) ajouté(s).';
    envoi = false; if (!e) setTimeout(analyse, 800);
  }

  // Fichiers CSV : Deposit history (rapprochement) ou Profit report (commissions).
  let profit = $state<any>(null), profitRows = $state<any[]>([]), profitIgn = $state(0), erreurs = $state<string[]>([]);
  async function fichiers(e: Event) {
    const champ = e.currentTarget as HTMLInputElement, fs = [...(champ.files || [])]; erreurs = [];
    for (const f of fs) {
      const rows = C.parseCsv(await f.text()), kind = C.csvKind(rows);
      if (kind === 'history') { const l = C.parseHistory(rows); if (l.length) { source = { nom: f.name, lignes: l }; per = 'tout'; } else erreurs = [...erreurs, f.name + ' : aucun dépôt.']; }
      else if (kind === 'profit') { const rep = C.parseProfit(rows); if (rep.list.length) montrerProfit(rep); else erreurs = [...erreurs, f.name + ' : aucun total par compte.']; }
      else erreurs = [...erreurs, f.name + ' : non reconnu (il faut l’export CSV « Deposit history » ou « Profit report » du site).'];
    }
    champ.value = '';
  }
  function montrerProfit(rep: any) { profit = rep; const c = commissions(rep); profitRows = c.rows; profitIgn = c.ign; }
  // Commissions du mois dernier lues directement par AutoMob (sans fichier).
  let lecture = $state(false);
  async function profitAutoMob() {
    const d = new Date(), de = new Date(d.getFullYear(), d.getMonth() - 1, 1), a = new Date(d.getFullYear(), d.getMonth(), 0);
    lecture = true; await lireProfitPeriode(de.getTime(), a.getTime()); lecture = false;
    if (site.profitErreur) { msg = site.profitErreur; return; }
    const label = C.dayKey(de.getTime()).slice(0, 7);
    montrerProfit({ from: C.dayKey(de.getTime()), to: C.dayKey(a.getTime()), label, full: true,
      list: site.profit.map(p => ({ epos: C.eposName(p.caissier), key: C.eposKey(p.caissier), dep: p.depIn, wd: p.depOut, credited: p.commission })) });
  }
  const aFaire = $derived(profitRows.filter(x => !x.fait && x.c.com > 0));
  async function enregistrerProfit() {
    if (!aFaire.length || envoi) return; envoi = true;
    const e = await enregistrerCommissions(profit, aFaire);
    msg = e || aFaire.length + ' commission(s) enregistrée(s) pour ' + profit.label + '.';
    if (!e) profit = null; envoi = false;
  }
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">Réservé au propriétaire.</p>
{:else}
  {#if msg}<p class="toast" role="status">{msg}</p>{/if}

  <section class="carte bloc">
    <div class="tete"><span class="g"><b>Import automatique</b><small class="discret">Valide les saisies qui correspondent au site et ajoute les dépôts faits sur le site sans passer par Moby. Fait par le serveur toutes les 10 minutes, même quand Moby est fermée ; un message Telegram dit ce qui a été ajouté.</small></span>
      <button class="interrupteur" role="switch" aria-checked={auto} aria-label="Import automatique" onclick={basculer}><span></span></button></div>
    <small class="discret">{dernier ? 'Dernier dépôt relié au site : ' + date(dernier) + ' ' + heure(dernier) : 'Aucun dépôt encore relié au site.'} · {lignesAutoMob().length} dépôt(s) du site sur 30 jours.</small>
  </section>

  <h2>{source ? 'Fichier : ' + source.nom : 'Rapprochement avec le site (AutoMob)'}</h2>
  {#if source}<button class="puce" onclick={() => { source = null; per = dernier ? 'last' : 'jour'; }}>‹ Revenir aux données d’AutoMob</button>{/if}
  <div class="filtres">
    {#each [...(dernier ? [['last', 'Depuis le dernier import']] : []), ['jour', "Aujourd'hui"], ['7', '7 jours'], ['tout', source ? 'Tout le fichier' : '30 jours']] as [v, t]}
      <button class="puce" aria-pressed={per === v} onclick={() => (per = v as any)}>{t}</button>{/each}
    {#if !source && live.mode === 'pret'}<button class="puce" onclick={() => lireHistorique(30)}>Relire</button>{/if}
  </div>

  {#if r}
    <section class="kpis">
      <div class="carte kpi"><small>Dépôts du site</small><b class="chiffre">{r.n}</b></div>
      <div class="carte kpi"><small>Déjà reliés</small><b class="chiffre">{r.skip}</b></div>
      <div class="carte kpi"><small>Correspondent</small><b class="chiffre recu">{r.match.length + r.douteux.length}</b></div>
      <div class="carte kpi"><small>Manquent dans Moby</small><b class="chiffre" class:dette={r.miss.length > 0}>{r.miss.length}</b></div>
    </section>
    {#if r.ign}<p class="note discret">{r.ign} dépôt(s) sur des comptes du site non reliés à un agent (ignorés).</p>{/if}

    {#if r.miss.length}
      <section class="carte bloc">
        <h2>À ajouter · {aAjouter.length} coché(s) · {DA(aAjouter.reduce((s, x) => s + x.row.m, 0))}</h2>
        {#each r.miss.slice(-300) as x (x.row.mg)}
          <label class="rang"><input type="checkbox" bind:checked={coches[x.row.mg]} />
            <span class="g"><b>{nom(x.a)}{x.c ? ' · ' + x.c : ''}</b><small class="discret">{date(x.row.t)} {heure(x.row.t)} · {x.row.epos}</small></span>
            <b class="chiffre dette">+{DA(x.row.m)}</b></label>
        {/each}
      </section>
    {/if}
    {#if r.douteux.length}
      <section class="carte bloc">
        <h2>Probablement la même opération ({r.douteux.length})</h2>
        <p class="note discret">Même agent, même montant, moins de 12 h d'écart, mais un autre caissier. Coché = on relie la saisie au site sans rien ajouter.</p>
        {#each r.douteux as x (x.row.mg)}
          <label class="rang"><input type="checkbox" bind:checked={douteuxOk[x.row.mg]} />
            <span class="g"><b>{nom(x.a)}</b><small class="discret">site : {x.row.epos} · Moby : {x.dep.c || 'compte principal'} · {heure(x.row.t)}</small></span>
            <b class="chiffre">{DA(x.row.m)}</b></label>
        {/each}
      </section>
    {/if}
    {#if r.extra.length}
      <section class="carte bloc">
        <h2>Saisies sans dépôt sur le site ({r.extra.length})</h2>
        <p class="note rouge">Ces dépôts sont dans Moby mais pas sur le site. Vérifiez-les puis annulez ceux qui sont faux dans Dettes.</p>
        {#each r.extra.slice(0, 50) as d (d.id)}
          <div class="rang"><span class="g"><b>{nom(d.a)}{d.c ? ' · ' + d.c : ''}</b><small class="discret">{date(d.t)} {heure(d.t)}</small></span><b class="chiffre">{DA(d.m)}</b></div>
        {/each}
      </section>
    {/if}
    {#if aAjouter.length || aValider.length}
      <button class="btn principal plein" disabled={envoi} onclick={appliquer}>Valider {aValider.length} saisie(s) et ajouter {aAjouter.length} dépôt(s)</button>
    {:else}<p class="note recu">Tout est relié au site sur cette période.{r.extra.length ? ' Seules les saisies ci-dessus n’ont pas de dépôt sur le site.' : ''}</p>{/if}
  {/if}

  <h2>Fichiers CSV du site</h2>
  <section class="carte bloc">
    <p class="note discret">Choisissez un ou plusieurs exports CSV de managment.io : « Deposit history » (rapprochement ci-dessus) ou « Profit report » (commissions). Importer deux fois le même fichier ne crée aucun doublon.</p>
    <label class="btn secondaire plein fichier">Choisir des fichiers CSV<input type="file" accept=".csv,text/csv" multiple onchange={fichiers} /></label>
    {#each erreurs as e}<p class="note rouge">{e}</p>{/each}
    <button class="btn secondaire plein" disabled={lecture} onclick={profitAutoMob}>{lecture ? 'Lecture par AutoMob…' : 'Commissions du mois dernier par AutoMob'}</button>
  </section>

  {#if profit}
    <section class="carte bloc">
      <h2>Profit report · {profit.from} → {profit.to}</h2>
      {#if !profit.full}<p class="note rouge">Ce fichier ne couvre pas un mois complet : la commission serait comptée en plusieurs morceaux.</p>{/if}
      {#if profitIgn}<p class="note discret">Comptes non reliés : {DA(profitIgn)} de commission non répartie.</p>{/if}
      {#each profitRows as x (x.a.id)}
        <div class="rang"><span class="g"><b>{x.a.n}</b><small class="discret">commission {DA(x.c.com)} · ma part {DA(x.c.mine)} ({x.a.mine == null ? 20 : x.a.mine} %) · côté agent {DA(x.c.side)}{x.fait ? ' · déjà saisie' : ''}</small></span></div>
      {/each}
      <button class="btn principal plein" disabled={envoi || !aFaire.length} onclick={enregistrerProfit}>Enregistrer {aFaire.length} commission(s)</button>
    </section>
  {/if}
{/if}

<style>
  h2 { margin-top: 14px; }
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .tete { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 8px; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; gap: 2px; } small { font-size: 13px; }
  .filtres { display: flex; gap: 8px; flex-wrap: wrap; padding-bottom: 6px; margin: 6px 0; }
  .kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 10px; }
  .kpi { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; } .kpi small { font-size: 12px; color: var(--encre-2); } .kpi b { font-size: 20px; }
  .rang { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .rang:last-child { border-bottom: 0; } .rang input { width: 20px; height: 20px; flex: none; }
  .note { font-size: 13px; margin: 6px 0; }
  .plein { width: 100%; margin-top: 8px; }
  .fichier { position: relative; overflow: hidden; } .fichier input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .interrupteur { flex: none; width: 52px; height: 30px; border-radius: 999px; border: 0; background: var(--bord); position: relative; cursor: pointer; transition: background .2s; }
  .interrupteur span { position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .2s; }
  .interrupteur[aria-checked='true'] { background: var(--action); } .interrupteur[aria-checked='true'] span { transform: translateX(22px); }
  .toast { position: fixed; left: 16px; right: 16px; bottom: calc(84px + env(safe-area-inset-bottom)); z-index: 20; background: var(--encre); color: var(--fond); padding: 12px 14px; border-radius: 12px; text-align: center; margin: 0; }
</style>
