<script lang="ts">
  // Réglages du propriétaire : limites par compte gérant et par caissier, réglages de tournée.
  // Mêmes champs que la v2 : agents/<id> { lim, days, cl: { caissier: limite }, ovr, off }, own/cfg { tourMin, tourStart }.
  import { calcul, etat } from '../lib/etat.svelte';
  import { live, ecrire, client, toutes, creerCompte } from '../lib/live.svelte';
  import { partagerFichier } from '../lib/pdf';
  import { onMount } from 'svelte';
  import { DA } from '../lib/format';
  import * as C from '../lib/core';
  const k = $derived(calcul());
  let q = $state(''), ouvert = $state(''), msg = $state('');
  const liste = $derived(k.A.filter(a => !q || (a.n + ' ' + (a.cash || []).join(' ')).toLowerCase().includes(q.toLowerCase())));
  const chiffre = (v: string) => Number(String(v).replace(/\D/g, '') || 0);

  async function enregistrer(id: string, patch: any, quoi: string) {
    const a = etat.agents.find(x => x.id === id); if (!a) return;
    const e = live.mode === 'pret' ? await ecrire('agents', id, patch) : '';
    if (!e && live.mode !== 'pret') Object.assign(a, patch.cl ? { cl: { ...(a.cl || {}), ...patch.cl } } : patch);
    msg = e || quoi + ' enregistré.';
    setTimeout(() => (msg = ''), 2500);
  }
  // Accès des opérateurs (Salim…) : mêmes droits que la v2, enregistrés par set_operator.
  const PERMS: [string, string][] = [['pay', 'Payer les caissiers sur le site (argent réel)'], ['enc', 'Encaisser en tournée (ramassage, carburant)'], ['det', 'Voir les dettes et les relevés'], ['val', 'Valider les dépôts'], ['ann', 'Annuler ses propres dépôts non validés'], ['rel', 'Envoyer un relevé à un agent'], ['rep', 'Voir les rapports']];
  let ops = $state<{ uid: string; login: string; perms: Record<string, any> }[]>([]);
  onMount(async () => {
    if (live.mode !== 'pret') { gers = [{ uid: 'demo-g', login: 'nadir', perms: { a: 'a1', col: 'Nadir Cash', pay: 1, enc: 1, max: 500000, jour: 1000000 } }]; ops = [{ uid: 'demo', login: 'salim', perms: { pay: 1, enc: 1, det: 0, val: 0 } }]; return; }
    const r = await client().from('members').select('uid,login,perms,role');
    if (!r.error) ops = (r.data || []).filter((m: any) => m.role === 'op').map((m: any) => ({ uid: m.uid, login: m.login, perms: m.perms || {} }));
    if (!r.error) gers = (r.data || []).filter((m: any) => m.role === 'ger').map((m: any) => ({ uid: m.uid, login: m.login, perms: m.perms || {} }));
  });
  // Accès des gérants (Sam…) : chacun ne voit que ses caissiers, envoie des dépôts dans ses plafonds et note ses ramassages (set_gerant).
  type Ger = { uid: string; login: string; perms: Record<string, any> };
  let gers = $state<Ger[]>([]), retrait = $state(''), nouveau = $state(false), occupe = $state(false), gerMsg = $state('');
  let ng = $state({ a: '', email: '', mdp: '', max: '500000', jour: '1000000' });
  const libres = $derived(k.A.filter(a => !a.off && C.eposKey(a.n) !== C.eposKey(etat.reglages.colName) && !gers.some(g => g.perms.a === a.id)));
  const nomAgent = (id: string) => etat.agents.find(a => a.id === id)?.n || 'Gérant';
  async function reglerGerant(g: Ger, patch: Record<string, any>) {
    const perms = { ...g.perms, ...patch };
    const e = live.mode === 'pret' ? (await client().rpc('set_gerant', { p_uid: g.uid, p_login: g.login, p_perms: perms })).error : null;
    if (!e) gers = gers.map(x => (x.uid === g.uid ? { ...x, perms } : x));
    msg = e ? 'Modification refusée.' : 'Accès de ' + nomAgent(g.perms.a) + ' enregistré. Effet immédiat.';
    setTimeout(() => (msg = ''), 3000);
  }
  async function retirerGerant(g: Ger) {
    const e = live.mode === 'pret' ? (await client().rpc('remove_gerant', { p_uid: g.uid })).error : null;
    if (!e) gers = gers.filter(x => x.uid !== g.uid);
    retrait = ''; gerMsg = e ? 'Suppression refusée.' : 'Accès retiré.';
  }
  async function creerGerant() {
    const email = ng.email.trim().toLowerCase();
    if (!ng.a) { gerMsg = 'Choisissez le compte gérant.'; return; }
    if (!/^\S+@\S+\.\S+$/.test(email) || ng.mdp.length < 8) { gerMsg = 'Il faut un e-mail valide et un mot de passe de 8 caractères au moins.'; return; }
    occupe = true; gerMsg = '';
    const perms = { a: ng.a, pay: 1, enc: 1, max: chiffre(ng.max), jour: chiffre(ng.jour) };
    let id: string = crypto.randomUUID();
    if (live.mode === 'pret') {
      const c = await creerCompte(email, ng.mdp);
      if (c.err) { gerMsg = c.err; occupe = false; return; }
      id = c.id;
      const r = await client().rpc('set_gerant', { p_uid: id, p_login: email, p_perms: perms });
      if (r.error) { gerMsg = 'Compte créé, mais l’accès n’a pas été enregistré. Réessayez avec un autre e-mail.'; occupe = false; return; }
    }
    gers = [...gers, { uid: id, login: email, perms }];
    gerMsg = 'Accès créé pour ' + nomAgent(ng.a) + '. Donnez-lui l’adresse ' + location.origin + location.pathname + ' (ou l’app Moby), cet e-mail et ce mot de passe.';
    ng = { a: '', email: '', mdp: '', max: '500000', jour: '1000000' }; nouveau = false; occupe = false;
  }
  async function droit(o: { uid: string; login: string; perms: Record<string, any> }, k: string, v: boolean) {
    const perms = { ...o.perms, [k]: v ? 1 : 0 };
    let e = '';
    if (live.mode === 'pret') { const r = await client().rpc('set_operator', { p_uid: o.uid, p_login: o.login, p_perms: perms }); e = r.error ? 'Modification refusée.' : ''; }
    if (!e) o.perms = perms;
    msg = e || 'Droits de ' + (o.login || 'l’opérateur').split('@')[0] + ' enregistrés. Ils s’appliquent à sa prochaine ouverture.';
    setTimeout(() => (msg = ''), 3000);
  }
  async function cfg(patch: any) {
    const e = live.mode === 'pret' ? await ecrire('own', 'cfg', patch) : '';
    if (!e) Object.assign(etat.reglages, patch);
    msg = e || 'Réglage enregistré.'; setTimeout(() => (msg = ''), 2500);
  }
  // Sauvegarde complète (comme la v2) : tous les documents lus, dans un fichier JSON gardé sur le téléphone.
  async function sauvegarde() {
    const data = live.mode === 'pret' ? toutes() : { agents: etat.agents, demo: true };
    const nom = 'moby-sauvegarde-' + C.dayKey(Date.now()) + '.json';
    const e = await partagerFichier(new TextEncoder().encode(JSON.stringify({ app: 'Moby', t: Date.now(), data }, null, 1)), nom, 'Sauvegarde Moby', 'application/json');
    msg = e || 'Sauvegarde créée : ' + nom; setTimeout(() => (msg = ''), 3000);
  }
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">Réservé au propriétaire.</p>
{:else}
  {#if msg}<p class="toast" role="status">{msg}</p>{/if}
  <h2>Limites de dette</h2>
  <input class="champ" type="search" placeholder="Chercher un compte gérant ou un caissier" bind:value={q} />
  <section class="carte">
    {#each liste as a (a.id)}
      <div class="agent">
        <button class="ligne" onclick={() => (ouvert = ouvert === a.id ? '' : a.id)} aria-expanded={ouvert === a.id}>
          <span class="g"><b>{a.n}</b><small class="discret">{a.lim ? 'limite ' + DA(a.lim) : 'sans limite'} · dette {DA(Math.max(0, a.c.debt))}{a.off ? ' · désactivé' : ''}</small></span>
          <span aria-hidden="true">{ouvert === a.id ? '▴' : '▾'}</span>
        </button>
        {#if ouvert === a.id}
          {@const sug = C.suggestLimit(a, etat.depots, etat.paiements, Date.now())}
          <div class="detail">
            <label>Limite du compte (DA, 0 = aucune)
              <input class="champ" inputmode="numeric" value={a.lim || ''} onchange={(e) => enregistrer(a.id, { lim: chiffre((e.currentTarget as HTMLInputElement).value) }, 'Limite de ' + a.n)} /></label>
            {#if sug.lim > 0 && sug.lim !== a.lim}
              <p class="sugg">Limite conseillée : <b>{DA(sug.lim)}</b> ({sug.why}, 3 jours de dépôts moyens)
                <button class="btn secondaire petit" onclick={() => enregistrer(a.id, { lim: sug.lim }, 'Limite de ' + a.n)}>Appliquer</button></p>
            {/if}
            <label>En retard après (jours sans paiement)
              <input class="champ" inputmode="numeric" value={a.days || 3} onchange={(e) => enregistrer(a.id, { days: chiffre((e.currentTarget as HTMLInputElement).value) || 3 }, 'Délai de ' + a.n)} /></label>
            {#each (a.cash || []) as c (c)}
              <label>Limite de {c}
                <input class="champ" inputmode="numeric" value={(a.cl && a.cl[c]) || ''} onchange={(e) => enregistrer(a.id, { cl: { [c]: chiffre((e.currentTarget as HTMLInputElement).value) } }, 'Limite de ' + c)} /></label>
            {/each}
            <label class="case"><input type="checkbox" checked={!!a.ovr} onchange={(e) => enregistrer(a.id, { ovr: (e.currentTarget as HTMLInputElement).checked ? 1 : 0 }, 'Dépassement')} /> Autoriser le dépassement sans demander</label>
            <label class="case"><input type="checkbox" checked={!!a.off} onchange={(e) => enregistrer(a.id, { off: (e.currentTarget as HTMLInputElement).checked ? 1 : 0 }, 'État du compte')} /> Compte désactivé</label>
          </div>
        {/if}
      </div>
    {/each}
  </section>

  <h2>Accès des opérateurs</h2>
  {#each ops as o (o.uid)}
    <section class="carte detail">
      <b class="op">{(o.login || 'Opérateur').split('@')[0]}</b>
      {#each PERMS as [cle, libelle] (cle)}
        <label class="case"><input type="checkbox" checked={!!Number(o.perms[cle])} onchange={(e) => droit(o, cle, (e.currentTarget as HTMLInputElement).checked)} /> {libelle}</label>
      {/each}
    </section>
  {:else}<p class="discret">Aucun opérateur.</p>{/each}

  <h2>Accès des gérants</h2>
  <p class="discret intro">Un gérant voit seulement ses caissiers. Il leur envoie des dépôts et note les espèces qu'il ramasse.</p>
  {#each gers as g (g.uid)}
    <section class="carte detail">
      <b class="op">{nomAgent(g.perms.a)}</b><small class="discret">{g.login}</small>
      <label class="case"><input type="checkbox" checked={!!Number(g.perms.pay)} onchange={(e) => reglerGerant(g, { pay: (e.currentTarget as HTMLInputElement).checked ? 1 : 0 })} /> Envoyer des dépôts sur le site (argent réel)</label>
      <label class="case"><input type="checkbox" checked={!!Number(g.perms.enc)} onchange={(e) => reglerGerant(g, { enc: (e.currentTarget as HTMLInputElement).checked ? 1 : 0 })} /> Ramasser chez ses caissiers</label>
      <label>Maximum par dépôt (DA)
        <input class="champ" inputmode="numeric" value={g.perms.max || ''} onchange={(e) => reglerGerant(g, { max: chiffre((e.currentTarget as HTMLInputElement).value) })} /></label>
      <label>Maximum par jour (DA)
        <input class="champ" inputmode="numeric" value={g.perms.jour || ''} onchange={(e) => reglerGerant(g, { jour: chiffre((e.currentTarget as HTMLInputElement).value) })} /></label>
      {#if retrait === g.uid}
        <p class="discret">Retirer l'accès de {nomAgent(g.perms.a)} ? Ses dépôts et ramassages restent enregistrés.</p>
        <div class="deux"><button class="btn" onclick={() => (retrait = '')}>Garder</button><button class="btn danger" onclick={() => retirerGerant(g)}>Retirer l'accès</button></div>
      {:else}<button class="btn danger" onclick={() => (retrait = g.uid)}>Retirer l'accès…</button>{/if}
    </section>
  {/each}
  {#if nouveau}
    <section class="carte detail nouveau">
      <label>Compte gérant
        <select class="champ" bind:value={ng.a}><option value="">Choisir…</option>{#each libres as a (a.id)}<option value={a.id}>{a.n} ({(a.cash || []).length} caissiers)</option>{/each}</select></label>
      <label>Son e-mail <input class="champ" type="email" autocapitalize="none" autocomplete="off" bind:value={ng.email} /></label>
      <label>Son mot de passe (8 caractères au moins) <input class="champ" type="text" autocapitalize="none" autocomplete="off" bind:value={ng.mdp} /></label>
      <label>Maximum par dépôt (DA) <input class="champ" inputmode="numeric" bind:value={ng.max} /></label>
      <label>Maximum par jour (DA) <input class="champ" inputmode="numeric" bind:value={ng.jour} /></label>
      <div class="deux"><button class="btn" onclick={() => { nouveau = false; gerMsg = ''; }}>Annuler</button><button class="btn principal" disabled={occupe} onclick={creerGerant}>{occupe ? 'Création…' : 'Créer l’accès'}</button></div>
    </section>
  {:else if libres.length}<button class="btn secondaire plein" onclick={() => { nouveau = true; gerMsg = ''; }}>Donner un accès à un gérant</button>{/if}
  {#if gerMsg}<p class="ger-msg" role="status">{gerMsg}</p>{/if}

  <h2>Tournée</h2>
  <section class="carte detail">
    <label>Durée moyenne d'un arrêt (minutes)
      <input class="champ" inputmode="numeric" value={etat.reglages.tourMin || 35} onchange={(e) => cfg({ tourMin: chiffre((e.currentTarget as HTMLInputElement).value) || 35 })} /></label>
    <label>Point de départ (adresse ou lien Maps)
      <input class="champ" value={etat.reglages.tourStart || ''} onchange={(e) => cfg({ tourStart: (e.currentTarget as HTMLInputElement).value.trim() })} /></label>
  </section>

  <h2>Sauvegarde</h2>
  <section class="carte detail">
    <p class="discret">Tous les agents, dépôts, paiements, trésorerie et réglages dans un fichier, à garder hors du téléphone.</p>
    <button class="btn secondaire" onclick={sauvegarde}>Télécharger une sauvegarde</button>
  </section>
{/if}

<style>
  h2 { margin-top: 14px; }
  .champ { width: 100%; min-height: 46px; border-radius: 12px; border: 1px solid var(--bord); background: var(--surface); padding: 0 12px; margin: 4px 0 10px; }
  .agent { border-bottom: 1px solid var(--bord); } .agent:last-child { border-bottom: 0; }
  .ligne { display: flex; align-items: center; gap: 10px; width: 100%; padding: 14px 16px; background: none; border: 0; text-align: start; cursor: pointer; color: inherit; }
  .g { flex: 1; display: flex; flex-direction: column; } small { font-size: 13px; }
  .detail { padding: 4px 16px 12px; display: flex; flex-direction: column; }
  label { font-size: 13px; color: var(--encre-2); font-weight: 600; }
  .case { display: flex; gap: 10px; align-items: center; padding: 8px 0; color: var(--encre); font-weight: 500; font-size: 14px; }
  .case input { width: 20px; height: 20px; }
  .op { padding: 12px 0 4px; font-size: 16px; text-transform: capitalize; }
  .intro { font-size: 13px; margin: 0 0 8px; } .nouveau { padding-top: 14px; } .plein { width: 100%; margin-top: 8px; }
  .deux { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .danger { color: var(--rouge); border-color: var(--rouge); background: transparent; }
  .ger-msg { font-size: 14px; background: var(--action-doux); border-radius: 12px; padding: 10px 12px; overflow-wrap: anywhere; }
  section.detail + section.detail { margin-top: 10px; }
  .sugg { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; background: var(--action-doux); border-radius: 12px; padding: 10px 12px; margin: 0 0 10px; }
  .toast { position: fixed; left: 16px; right: 16px; bottom: calc(84px + env(safe-area-inset-bottom)); z-index: 20; background: var(--encre); color: var(--fond); padding: 12px 14px; border-radius: 12px; text-align: center; margin: 0; }
</style>
