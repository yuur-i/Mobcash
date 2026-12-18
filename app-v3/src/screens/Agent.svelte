<script lang="ts">
  // Fiche d'un agent (repris de la v2) : identité, dette recalée, caissiers, liens de relevé, suppression.
  // Les limites et l'état actif/désactivé restent dans Réglages.
  import { calcul, etat } from '../lib/etat.svelte';
  import { route, aller } from '../lib/route.svelte';
  import { DA } from '../lib/format';
  import { docAgent, enregistrerAgent, nouvelId, renommerCaissier, ajouterCaissier, nouveauJeton, urlReleve, lienReleve, PRINCIPAL } from '../lib/gestion';

  const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const nouveau = $derived(route.agent === 'nouveau' || !route.agent);
  const k = $derived(calcul());
  const a = $derived(nouveau ? null : k.A.find(x => x.id === route.agent));
  let f = $state({ n: '', city: '', tel: '', adr: '', geo: '', jour: '' as string | number, lim: '', open: '' });
  let charge = '';
  $effect(() => {
    const cle = route.agent || 'nouveau';
    if (charge === cle) return; charge = cle;
    const d = nouveau ? {} : docAgent(route.agent);
    f = { n: d.n || '', city: d.city || '', tel: d.tel || '', adr: d.adr || '', geo: d.geo || '', jour: d.jour ?? '', lim: nouveau ? '500000' : '', open: '' };
  });
  let msg = $state(''), occupe = $state(false), nouveauC = $state(''), renomme = $state<Record<string, string>>({}), lienOuvert = $state<string | null>(null), confirmer = $state('');
  const dire = (m: string) => { msg = m; setTimeout(() => { if (msg === m) msg = ''; }, 3000); };
  // Montant signé en DA : « −385 000 » si c'est vous qui lui devez.
  const montant = (s: string) => { const t = String(s).trim(); if (!t) return NaN; const n = Number(t.replace(/[^\d]/g, '')); return /^[-−]/.test(t) ? -n : n; };

  async function enregistrer() {
    if (!f.n.trim()) return dire('Indiquez le nom de l’agent.');
    occupe = true;
    const id = nouveau ? nouvelId() : route.agent;
    const doc = nouveau ? { days: 3, cash: [] } : docAgent(id);
    Object.assign(doc, { n: f.n.trim(), city: f.city.trim(), tel: f.tel.trim(), adr: f.adr.trim(), geo: f.geo.trim(), jour: f.jour === '' ? '' : Number(f.jour) });
    if (nouveau) { const l = montant(f.lim); doc.lim = isFinite(l) && l > 0 ? l : 0; }
    const o = montant(f.open);
    if (isFinite(o) && (!nouveau || o > 0)) { doc.open = o; doc.openT = Date.now(); }
    const e = await enregistrerAgent(id, doc);
    occupe = false;
    if (e) return dire(e);
    f.open = '';
    dire(nouveau ? 'Agent créé.' : 'Fiche enregistrée.');
    if (nouveau) { charge = id; aller('agent/' + id); }
  }
  async function supprimer() {
    if (!a) return;
    const doc = docAgent(a.id); Object.assign(doc, { del: 1, off: 1, ep: {} });
    const e = await enregistrerAgent(a.id, doc);
    if (e) return dire(e);
    aller('dettes');
  }
  async function caissier(from: string, to: string) {
    occupe = true; const e = await renommerCaissier(route.agent, from, to.trim()); occupe = false;
    dire(e || (to ? 'Caissier renommé.' : 'Caissier retiré.')); if (!e) { delete renomme[from]; confirmer = ''; }
  }
  async function ajouter() {
    occupe = true; const e = await ajouterCaissier(route.agent, nouveauC); occupe = false;
    dire(e || 'Caissier ajouté.'); if (!e) nouveauC = '';
  }
  // Liens : l'agent (clé '') et chaque caissier, plus le compte principal s'il existe.
  const cles = $derived(a ? ['', ...(a.nm ? [] : [PRINCIPAL]), ...(a.cash || [])] : []);
  const jeton = (c: string) => a ? (c ? (a.ctok || {})[c] : a.tok) : '';
  async function lien(c: string, tok: string | null, m: string) { const e = await lienReleve(route.agent, c, tok); dire(e || m); }
  async function copier(c: string) {
    const t = 'Votre relevé Mobcash' + (c ? ' (' + c + ')' : '') + ', à jour à chaque ouverture : ' + urlReleve(jeton(c));
    try { await navigator.clipboard.writeText(t); dire('Copié : collez-le dans le groupe Telegram.'); } catch (e) { dire('Copie impossible : appuyez longuement sur le lien.'); }
  }
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">Réservé au propriétaire.</p>
{:else if !nouveau && !a}
  <p class="discret">Agent introuvable.</p>
{:else}
  {#if msg}<p class="toast" role="status">{msg}</p>{/if}
  <button class="puce" onclick={() => aller(a ? 'dettes/' + a.id : 'dettes')}>‹ {a ? a.n : 'Dettes'}</button>
  <h2>{nouveau ? 'Nouvel agent' : 'Fiche'}</h2>
  <section class="carte detail">
    <label>Nom de l’agent<input class="champ" bind:value={f.n} /></label>
    <div class="deux">
      <label>Ville<input class="champ" bind:value={f.city} /></label>
      <label>Téléphone<input class="champ" inputmode="tel" bind:value={f.tel} /></label>
    </div>
    <label>Adresse (tournée)<input class="champ" placeholder="ex. Cité 500 logts, Bab Ezzouar" bind:value={f.adr} /></label>
    <label>Position GPS ou lien Google Maps<input class="champ" placeholder="ex. 36.72, 3.18" bind:value={f.geo} /></label>
    <label>Jour de règlement
      <select class="champ" bind:value={f.jour}><option value="">Aucun</option>{#each JOURS as j, i (i)}<option value={i}>{j}</option>{/each}</select></label>
    {#if nouveau}<label>Limite de dette (DA, 0 = aucune)<input class="champ" inputmode="numeric" bind:value={f.lim} /></label>{/if}
    <label>{nouveau ? 'Dette actuelle (solde de départ)' : 'Recaler la dette : dette réelle à partir de maintenant (vide = ne rien changer, −385 000 si c’est vous qui lui devez)'}
      <input class="champ" inputmode="text" placeholder={nouveau ? '0' : a ? 'actuellement ' + DA(a.c.debt) : ''} bind:value={f.open} /></label>
    <button class="btn principal" disabled={occupe} onclick={enregistrer}>{nouveau ? 'Créer l’agent' : 'Enregistrer'}</button>
  </section>

  {#if a}
    <h2>Caissiers</h2>
    <section class="carte detail">
      {#each (a.cash || []) as c (c)}
        <div class="caissier">
          <div class="ligne"><span class="g"><b>{c}</b><small class="discret">reste {DA(a.c.byCash[c] || 0)}</small></span>
            <button class="btn petit" onclick={() => (renomme[c] = renomme[c] ?? c)}>Renommer</button>
            <button class="btn petit danger" onclick={() => (confirmer = confirmer === c ? '' : c)}>Retirer</button></div>
          {#if renomme[c] !== undefined}
            <div class="ligne"><input class="champ" bind:value={renomme[c]} aria-label="Nouveau nom de {c}" />
              <button class="btn principal petit" disabled={occupe || !renomme[c]?.trim() || renomme[c] === c} onclick={() => caissier(c, renomme[c])}>OK</button></div>
          {/if}
          {#if confirmer === c}
            <p class="avert">Retirer « {c} » de {a.n} ? Ses dépôts restent dans la dette de {a.n}, sans caissier.
              <button class="btn petit danger" disabled={occupe} onclick={() => caissier(c, '')}>Oui, retirer</button></p>
          {/if}
        </div>
      {:else}<p class="discret">Aucun caissier.</p>{/each}
      <div class="ligne"><input class="champ" placeholder="Nouveau caissier : son nom" bind:value={nouveauC} />
        <button class="btn secondaire petit" disabled={occupe || !nouveauC.trim()} onclick={ajouter}>Ajouter</button></div>
    </section>

    <h2>Liens de relevé</h2>
    <p class="discret aide">Un lien secret que l’agent (ou un caissier) garde : il y voit son reste et ses mouvements des 90 derniers jours, sans compte, en lecture seule.</p>
    <section class="carte detail">
      {#each cles as c (c)}
        <div class="caissier">
          <button class="ligne bouton" onclick={() => (lienOuvert = lienOuvert === c ? null : c)} aria-expanded={lienOuvert === c}>
            <span class="g"><b>{c || a.n + ' (agent)'}</b><small class="discret">{jeton(c) ? 'lien actif' : 'pas de lien'}</small></span>
            <span class="badge {jeton(c) ? 'recu' : ''}">{jeton(c) ? 'actif' : '—'}</span></button>
          {#if lienOuvert === c}
            {#if jeton(c)}
              <input class="champ" readonly value={urlReleve(jeton(c))} aria-label="Lien de relevé" />
              <div class="actions">
                <button class="btn principal petit" onclick={() => copier(c)}>Copier pour Telegram</button>
                <a class="btn petit" href={urlReleve(jeton(c))} target="_blank" rel="noopener">Ouvrir</a>
                <button class="btn petit" onclick={() => lien(c, nouveauJeton(), 'Nouveau lien créé : l’ancien ne marche plus.')}>Changer le lien</button>
                <button class="btn petit danger" onclick={() => lien(c, null, 'Lien retiré.')}>Retirer</button>
              </div>
            {:else}
              <button class="btn secondaire petit" onclick={() => lien(c, nouveauJeton(), 'Lien créé.')}>Créer le lien</button>
            {/if}
          {/if}
        </div>
      {/each}
    </section>

    <h2>Supprimer</h2>
    <section class="carte detail">
      {#if confirmer === '__agent'}
        <p class="avert">Supprimer « {a.n} » ? Sa dette de {DA(a.c.debt)} et ses opérations ne seront plus comptées nulle part.</p>
        <div class="actions"><button class="btn danger" onclick={supprimer}>Oui, supprimer</button><button class="btn" onclick={() => (confirmer = '')}>Non</button></div>
      {:else}
        <button class="btn danger" onclick={() => (confirmer = '__agent')}>Supprimer cet agent</button>
      {/if}
    </section>
  {/if}
{/if}

<style>
  h2 { margin-top: 14px; }
  .champ { width: 100%; min-height: 46px; border-radius: 12px; border: 1px solid var(--bord); background: var(--surface); padding: 0 12px; margin: 4px 0 10px; }
  .detail { padding: 12px 16px; display: flex; flex-direction: column; margin-bottom: 8px; }
  label { font-size: 13px; color: var(--encre-2); font-weight: 600; }
  .deux { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .caissier { border-bottom: 1px solid var(--bord); padding: 6px 0; } .caissier:last-of-type { border-bottom: 0; }
  .ligne { display: flex; align-items: center; gap: 8px; width: 100%; }
  .ligne .champ { flex: 1; margin: 6px 0; }
  .bouton { background: none; border: 0; padding: 8px 0; text-align: start; cursor: pointer; color: inherit; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; } small { font-size: 13px; }
  .petit { min-height: 40px; padding: 0 12px; font-size: 14px; }
  .danger { color: var(--dette); border-color: var(--dette); background: transparent; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
  .avert { font-size: 14px; background: var(--retard-doux); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
  .aide { font-size: 13px; margin: 0 0 8px; }
  .toast { position: fixed; left: 16px; right: 16px; bottom: calc(84px + env(safe-area-inset-bottom)); z-index: 20; background: var(--encre); color: var(--fond); padding: 12px 14px; border-radius: 12px; text-align: center; margin: 0; }
</style>
