<script lang="ts">
  // Application du gérant (Sam) : ses caissiers seulement. Envoyer un dépôt, noter un ramassage, voir ses lignes.
  import { onMount } from 'svelte';
  import { etat } from '../lib/etat.svelte';
  import { live, deconnecter } from '../lib/live.svelte';
  import { ger, lire, calculGerant, envoyer, ramasser, annuler, nouvelId, ERREURS } from '../lib/gerant.svelte';
  import { DA, heure, date, typeDe } from '../lib/format';
  import { dayKey } from '../lib/core';
  import { propositions } from '../lib/ramassage';
  import { empiler, depiler } from '../lib/retour';
  import { theme, appliquer } from '../lib/theme.svelte';
  import { VERSION } from '../lib/version';

  onMount(() => {
    lire();
    const i = setInterval(() => { if (!document.hidden) lire(); }, 30000);
    const v = () => { if (!document.hidden) lire(); };
    document.addEventListener('visibilitychange', v); window.addEventListener('online', v);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', v); window.removeEventListener('online', v); };
  });

  const v = $derived(ger.vue);
  const k = $derived(v ? calculGerant(v) : null);
  let onglet = $state<'caissiers' | 'historique' | 'compte'>('caissiers');
  const ONGLETS = [['caissiers', 'Caissiers', 'M3 7h18v12H3zM3 11h18M16 15h2'], ['historique', 'Historique', 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'], ['compte', 'Compte', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1']] as const;

  let c = $state(''), mode = $state<'envoyer' | 'ramasser'>('envoyer'), saisie = $state(''), note = $state('');
  let etape = $state<'' | 'confirmer' | 'doublon'>(''), envoi = $state(false), message = $state(''), fait = $state(''), demande = '';
  const m = $derived(Number(saisie || 0));
  const doit = (x: string) => Math.round(k?.byCash[x] || 0);
  const peutEnvoyer = $derived(!!Number(v?.droits.pay)), peutRamasser = $derived(!!Number(v?.droits.enc));

  // Toute modification du montant ou de l'action est une nouvelle demande ; un simple nouvel essai garde la même.
  const nouvelle = () => { demande = nouvelId(); etape = ''; message = ''; };
  function changerMode(x: 'envoyer' | 'ramasser') { mode = x; saisie = x === 'ramasser' && doit(c) > 0 ? String(doit(c)) : ''; note = ''; nouvelle(); }
  function choisir(x: string) { empiler(() => (c = '')); c = x; fait = ''; changerMode(peutEnvoyer ? 'envoyer' : 'ramasser'); window.scrollTo(0, 0); }
  function fermer() { if (c) { c = ''; depiler(); } }
  function touche(t: string) {
    if (envoi) return;
    if (t === '⌫') saisie = saisie.slice(0, -1);
    else if (saisie === '' && t.startsWith('0')) return;
    else if (saisie.length + t.length <= 8) saisie += t;
    nouvelle();
  }
  // Refus connu d'avance : on le dit avant l'appui. La base refait tous ces contrôles.
  const refus = $derived(!v || !k || !(m > 0) || mode !== 'envoyer' ? '' : v.clos ? ERREURS.cloture : m > v.droits.max ? 'Votre maximum est de ' + DA(v.droits.max) + ' par dépôt.'
    : m > k.resteLimite ? ERREURS.limite : m > k.resteJour ? 'Il vous reste ' + DA(k.resteJour) + ' à envoyer aujourd’hui.' : '');
  const habituels = $derived.by(() => {
    if (!v || !k) return [];
    if (mode === 'ramasser') return doit(c) > 0 ? propositions(doit(c)) : [];
    const n = new Map<number, number>();
    for (const d of v.dep) if (!d.x && d.c === c && d.m >= 1000) n.set(d.m, (n.get(d.m) || 0) + 1);
    const h = [...n].sort((x, y) => y[1] - x[1]).slice(0, 3).map(x => x[0]);
    return [...new Set([...h, 20000, 50000, 100000, 200000, 300000, 500000])].filter(x => x <= k.possible).slice(0, 6);
  });

  async function go() {
    if (!(m > 0) || envoi || refus) return;
    if (mode === 'envoyer' && !etape) { etape = 'confirmer'; return; }
    envoi = true; message = '';
    const nom = c, montant = m, force = etape === 'doublon';
    const r = mode === 'envoyer' ? await envoyer(demande, nom, montant, force) : await ramasser(demande, nom, montant, note.trim(), force);
    envoi = false;
    if (r === 'ok') {
      try { navigator.vibrate?.(30); } catch (e) { /* pas de vibreur */ }
      fait = DA(montant) + (mode === 'envoyer' ? ' envoyés à ' : ' ramassés chez ') + nom + '.';
      saisie = ''; note = ''; fermer(); return;
    }
    if (r === 'doublon') { etape = 'doublon'; return; }
    message = ERREURS[r] || 'Refusé. Réessayez.';
  }
  const libelle = $derived(!(m > 0) ? 'Tapez un montant' : envoi ? 'Envoi…' : etape === 'doublon' ? 'Oui, encore ' + DA(m) : mode === 'ramasser' ? 'Ramassé ' + DA(m) : etape === 'confirmer' ? 'Confirmer ' + DA(m) + ' à ' + c : 'Envoyer ' + DA(m));

  const statut = (o: any): [string, string] | null => {
    if (o.x) return ['Annulé', ''];
    const s = v?.site[o.id]; if (o.kind !== 'dep' || !s) return null;
    if (s.s === 'paid') return ['Payé', 'recu'];
    if (s.s === 'error') return ['Non payé, adem est prévenu', 'rouge'];
    return Date.now() - new Date(s.at).getTime() > 60000 ? ['Toujours en attente', 'rouge'] : ['En cours', 'retard'];
  };
  const enRoute = $derived(k ? k.lignes.filter(o => o.kind === 'dep' && !o.x && o.t > Date.now() - 86400000 && ['pending', 'paying', 'error'].includes(v!.site[o.id]?.s || '')) : []);
  let aAnnuler = $state(''), msgAnnul = $state('');
  const annulable = (o: any) => o.k === 'p' && o.by === 'g' && !o.x && dayKey(o.t) === dayKey(Date.now());
  async function oui(id: string) { const r = await annuler(id); aAnnuler = ''; msgAnnul = r === 'ok' ? 'Ramassage annulé.' : ERREURS[r] || 'Annulation refusée.'; }
  let nb = $state(60);
  function aller(o: typeof onglet) { fermer(); fait = ''; msgAnnul = ''; onglet = o; window.scrollTo(0, 0); }
</script>

{#if live.mode === 'demo'}<div class="info">Démo · données d'exemple, rien n'est envoyé</div>{/if}
{#if !ger.enLigne}<div class="info">Hors ligne · chiffres de la dernière lecture</div>
{:else if v && !v.connecte}<div class="info">managment.io est déconnecté · vos dépôts partiront à son retour</div>{/if}

<header>
  <h1>{onglet === 'caissiers' ? c || (v ? v.agent.n : 'Moby') : onglet === 'historique' ? 'Historique' : 'Compte'}</h1>
  {#if live.mode === 'demo'}<button class="puce" onclick={() => (etat.role = 'proprietaire')} aria-label="Changer de rôle (démo)">Vue : gérant</button>{/if}
</header>

<main>
{#if onglet === 'compte'}
  <section class="carte bloc">
    <div class="ligne"><span class="g"><b>{live.login || 'Gérant'}</b><small class="discret">Compte gérant{v ? ' · ' + v.agent.n : ''}</small></span></div>
    {#if v}
      <div class="ligne"><span class="g">Maximum par dépôt</span><b class="chiffre">{DA(v.droits.max)}</b></div>
      <div class="ligne"><span class="g">Maximum par jour</span><b class="chiffre">{DA(v.droits.jour)}</b></div>
      {#if k && k.lim}<div class="ligne"><span class="g">Limite de dette</span><b class="chiffre">{DA(k.lim)}</b></div>{/if}
    {/if}
  </section>
  <h2>Affichage</h2>
  <div class="rang">{#each [['auto', 'Auto'], ['clair', 'Clair'], ['sombre', 'Sombre']] as [x, t]}<button class="puce" aria-pressed={theme.v === x} onclick={() => { theme.v = x; appliquer(); }}>{t}</button>{/each}</div>
  {#if live.mode === 'pret'}<button class="btn plein" onclick={deconnecter}>Se déconnecter</button>{/if}
  <p class="discret pied">Moby · version du {VERSION}</p>
{:else if ger.refuse}
  <p class="alerte">Votre accès a été retiré. Voyez avec adem.</p><button class="btn plein" onclick={deconnecter}>Se déconnecter</button>
{:else if !v || !k}
  <p class="discret">{ger.enLigne ? 'Chargement…' : 'Pas de connexion Internet.'}</p>
{:else if onglet === 'historique'}
  {#if msgAnnul}<p class="ok" role="status">{msgAnnul}</p>{/if}
  <section class="carte bloc">
    {#each k.lignes.slice(0, nb) as o (o.id)}
      {@const s = statut(o)}
      <div class="ligne" class:annule={o.x}>
        <span class="g"><b>{o.k === 'h' ? 'Remis à adem' : o.k === 'p' && o.by === 'g' ? 'Ramassage' : typeDe(o)}{o.c ? ' · ' + o.c : ''}</b>
          <small class="discret">{date(o.t)} à {heure(o.t)}{o.n && o.n !== 'Ramassage' ? ' · ' + o.n : ''}</small></span>
        <span class="d"><b class="chiffre">{DA(o.m)}</b>{#if s}<span class="badge {s[1]}">{s[0]}</span>{/if}
          {#if annulable(o) && aAnnuler !== o.id}<button class="lien" onclick={() => { aAnnuler = o.id; msgAnnul = ''; }}>Annuler…</button>{/if}</span>
        {#if aAnnuler === o.id}<div class="deux"><button class="btn" onclick={() => (aAnnuler = '')}>Garder</button><button class="btn danger" onclick={() => oui(o.id)}>Annuler ce ramassage</button></div>{/if}
      </div>
    {:else}<p class="discret">Vos dépôts et ramassages s'afficheront ici.</p>{/each}
  </section>
  {#if k.lignes.length > nb}<button class="btn plein" onclick={() => (nb += 60)}>Afficher la suite</button>{/if}
{:else if !c}
  {#if fait}<p class="ok" role="status">{fait}</p>{/if}
  <section class="heros">
    <small>À rendre à adem</small>
    <b class="gros chiffre">{DA(k.engage)}</b>
    <div class="paire"><span><small>Espèces chez vous</small><b class="chiffre">{DA(v.en_main)}</b></span><span><small>Encore chez les caissiers</small><b class="chiffre">{DA(v.dette)}</b></span></div>
    {#if k.lim}<div class="jauge" role="img" aria-label={'Limite utilisée : ' + Math.round(k.engage / k.lim * 100) + ' %'}><span style="width:{Math.max(0, Math.min(100, k.engage / k.lim * 100))}%"></span></div>
      <small>Limite {DA(k.lim)}</small>{/if}
  </section>
  {#if peutEnvoyer}<p class="reste">{k.possible > 0 ? 'Vous pouvez encore envoyer ' + DA(Math.min(k.resteJour, k.resteLimite)) + ' aujourd’hui.' : k.resteLimite <= 0 ? ERREURS.limite : 'Maximum du jour atteint.'}</p>{/if}

  {#if enRoute.length}
    <section class="carte bloc">
      {#each enRoute as o (o.id)}{@const s = statut(o)}
        <div class="ligne"><span class="g"><b>{o.c}</b><small class="discret">Dépôt de {heure(o.t)}</small></span><span class="d"><b class="chiffre">{DA(o.m)}</b>{#if s}<span class="badge {s[1]}">{s[0]}</span>{/if}</span></div>
      {/each}
    </section>
  {/if}

  <h2>Mes caissiers · {(v.agent.cash || []).length}</h2>
  <section class="carte">
    {#each [...(v.agent.cash || [])].sort((x, y) => doit(y) - doit(x) || x.localeCompare(y, 'fr')) as x (x)}
      <button class="caissier" onclick={() => choisir(x)} disabled={!peutEnvoyer && !peutRamasser}>
        <span class="g"><b>{x}</b><small class="discret">{v.soldes[x] == null ? 'Pas relié au site' : 'Solde site ' + DA(v.soldes[x] || 0)}</small></span>
        <span class="d"><b class="chiffre" class:dette={doit(x) > 0}>{DA(Math.abs(doit(x)))}</b><small class="discret">{doit(x) > 0 ? 'vous doit' : doit(x) < 0 ? 'd’avance' : 'à jour'}</small></span>
        <span class="fleche" aria-hidden="true">›</span>
      </button>
    {/each}
  </section>
{:else}
  <section class="resume"><span class="g"><small class="discret">{doit(c) < 0 ? 'D’avance' : 'Vous doit'}</small><b class="chiffre" class:dette={doit(c) > 0}>{DA(Math.abs(doit(c)))}</b></span>
    <span class="g"><small class="discret">Solde site</small><b class="chiffre">{v.soldes[c] == null ? '?' : DA(v.soldes[c] || 0)}</b></span>
    <button class="btn" onclick={fermer}>Retour</button></section>
  {#if peutEnvoyer && peutRamasser}
    <div class="modes" role="tablist">
      <button role="tab" aria-selected={mode === 'envoyer'} onclick={() => changerMode('envoyer')}>Envoyer un dépôt</button>
      <button role="tab" aria-selected={mode === 'ramasser'} onclick={() => changerMode('ramasser')}>Ramasser</button>
    </div>
  {/if}
  <div class="montant chiffre" class:discret={!saisie}>{DA(m)}</div>
  {#if refus}<p class="alerte">{refus}</p>
  {:else if etape === 'doublon'}<p class="alerte">Le même montant vient d'être enregistré pour {c}. Encore une fois ?</p>
  {:else if etape === 'confirmer'}<p class="aide">L'argent part tout de suite sur le compte de {c}.</p>
  {:else if mode === 'ramasser' && doit(c) >= 0 && m > doit(c)}<p class="aide">C'est plus que sa dette : le reste sera noté d'avance.</p>
  {:else}<p class="aide">{mode === 'envoyer' ? 'Le dépôt s’ajoute à ce que ' + c + ' vous doit.' : 'Espèces reçues en main, à remettre à adem.'}</p>{/if}
  {#if habituels.length}<div class="sugg">{#each habituels as x (x)}<button class="puce" aria-pressed={m === x} disabled={envoi} onclick={() => { saisie = String(x); nouvelle(); }}>{DA(x)}</button>{/each}</div>{/if}
  <div class="pave">{#each ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'] as t}<button class="btn" aria-label={t === '⌫' ? 'Effacer un chiffre' : t} onclick={() => touche(t)}>{t}</button>{/each}</div>
  {#if mode === 'ramasser'}<input class="champ" placeholder="Note (facultatif)" maxlength="200" bind:value={note} />{/if}
  {#if message}<p class="alerte" role="alert">{message}</p>{/if}
  <button class="btn principal geant" class:vert={mode === 'ramasser'} disabled={!(m > 0) || envoi || !!refus} onclick={go}>{libelle}</button>
{/if}
</main>

<nav aria-label="Navigation principale">
  {#each ONGLETS as [p, t, i] (p)}
    <button class:actif={onglet === p} aria-current={onglet === p ? 'page' : undefined} onclick={() => aller(p)}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={i} /></svg><span>{t}</span></button>
  {/each}
</nav>

<style>
  .info { background: var(--retard-doux); color: var(--retard); font-size: 13px; font-weight: 600; text-align: center; padding: 6px 12px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px 6px; max-width: 560px; margin: 0 auto; }
  h1 { font-size: 26px; overflow-wrap: anywhere; } h2 { margin: 18px 0 8px; }
  main { max-width: 560px; margin: 0 auto; padding: 8px 16px calc(96px + env(safe-area-inset-bottom)); }
  small { font-size: 13px; }
  .heros { background: var(--heros); color: #fff; border-radius: 20px; padding: 18px; display: flex; flex-direction: column; gap: 4px; }
  .heros small { opacity: .9; } .gros { font-size: 34px; line-height: 1.15; }
  .paire { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 10px 0 6px; } .paire span { display: flex; flex-direction: column; } .paire b { font-size: 17px; }
  .jauge { height: 8px; border-radius: 8px; background: rgba(255, 255, 255, .28); overflow: hidden; } .jauge span { display: block; height: 100%; background: #fff; border-radius: 8px; }
  .reste { font-size: 14px; margin: 12px 2px 0; }
  .bloc { padding: 4px 16px; margin: 12px 0; }
  .ligne { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 12px 0; border-bottom: 1px solid var(--bord); } .ligne:last-child { border-bottom: 0; }
  .annule b { text-decoration: line-through; opacity: .6; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; } .d { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
  .caissier { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 68px; padding: 12px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; color: inherit; cursor: pointer; }
  .caissier:last-child { border-bottom: 0; } .caissier:active { background: var(--action-doux); } .fleche { color: var(--encre-2); font-size: 22px; }
  .resume { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; } .resume b { font-size: 18px; }
  .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: 14px; background: var(--surface); border: 1px solid var(--bord); }
  .modes button { min-height: 46px; border: 0; border-radius: 10px; background: transparent; font-weight: 600; color: var(--encre-2); cursor: pointer; }
  .modes button[aria-selected='true'] { background: var(--action-doux); color: var(--action); }
  .montant { font-size: 40px; font-weight: 800; text-align: center; margin: 14px 0 2px; }
  .aide, .alerte { text-align: center; font-size: 14px; margin: 0 0 10px; min-height: 20px; } .aide { color: var(--encre-2); } .alerte { color: var(--rouge); font-weight: 600; }
  .sugg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px; } .sugg .puce { justify-content: center; min-height: 44px; font-size: 15px; padding: 6px; }
  .pave { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; } .pave .btn { min-height: 52px; font-size: 22px; }
  .champ { width: 100%; min-height: 48px; border-radius: 14px; border: 1px solid var(--bord); background: var(--surface); padding: 0 14px; margin-top: 10px; }
  .geant { width: 100%; min-height: 60px; font-size: 18px; margin-top: 12px; } .geant.vert { background: var(--ok); border-color: var(--ok); box-shadow: none; } .geant:disabled { opacity: .45; }
  .ok { background: var(--action-doux); color: var(--action); border-radius: 12px; padding: 10px 14px; font-weight: 600; margin: 0 0 12px; }
  .lien { background: none; border: 0; color: var(--encre-2); text-decoration: underline; font-size: 13px; padding: 6px 0; cursor: pointer; }
  .deux { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; } .danger { color: var(--rouge); border-color: var(--rouge); }
  .rang { display: flex; gap: 8px; } .plein { width: 100%; margin-top: 16px; } .pied { text-align: center; font-size: 13px; margin-top: 18px; }
  nav { position: fixed; inset-inline: 0; bottom: 0; z-index: 10; display: flex; justify-content: center; background: var(--surface); border-top: 1px solid var(--bord); padding: 6px 8px calc(6px + env(safe-area-inset-bottom)); }
  nav button { flex: 1; max-width: 160px; min-height: 54px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; background: none; border: 0; color: var(--encre-2); font-size: 12px; font-weight: 600; cursor: pointer; }
  nav button.actif { color: var(--action); }
</style>
