<script lang="ts">
  import { route, aller } from './lib/route.svelte';
  import { etat, peutPayer } from './lib/etat.svelte';
  import { site } from './lib/site.svelte';
  import { appliquer } from './lib/theme.svelte';
  import { DA } from './lib/format';
  import Accueil from './screens/Accueil.svelte';
  import Site from './screens/Site.svelte';
  import Payer from './screens/Payer.svelte';
  import Dettes from './screens/Dettes.svelte';
  import Journal from './screens/Journal.svelte';
  import Plus from './screens/Plus.svelte';
  import Saisie from './screens/Saisie.svelte';
  import Tournee from './screens/Tournee.svelte';
  import Caisse from './screens/Caisse.svelte';
  import Salim from './screens/Salim.svelte';
  import Rapports from './screens/Rapports.svelte';
  import Reglages from './screens/Reglages.svelte';
  import Import from './screens/Import.svelte';
  import AutoMob from './screens/AutoMob.svelte';
  import Erreurs from './screens/Erreurs.svelte';
  import Cloture from './screens/Cloture.svelte';
  import ClotureJour from './screens/ClotureJour.svelte';
  import Audit from './screens/Audit.svelte';
  import Agent from './screens/Agent.svelte';
  import Gerant from './screens/Gerant.svelte';
  import { installer as journalErreurs } from './lib/erreurs';
  import { lireAutoMob } from './lib/automob.svelte';
  import { auto as importAuto } from './lib/rapprochement';
  import { prechargerRapports } from './lib/site.svelte';
  import Nav from './components/Nav.svelte';
  import Connexion from './screens/Connexion.svelte';
  import { live, demarrer, tirer } from './lib/live.svelte';
  import { lireEtat, lireHistorique, viderDemo } from './lib/site.svelte';
  import { onMount } from 'svelte';
  import { onglets, ongletDe, balayage, balayable } from './lib/onglets';
  import { vider as viderRetour } from './lib/retour';

  onMount(() => { journalErreurs(); demarrer(); });
  // Après une connexion faite depuis l'écran de connexion.
  $effect(() => { if (live.mode === 'pret' && !lance && etat.role !== 'gerant') { lance = true; viderDemo(); lireEtat(); lireHistorique(30).then(importAuto); setInterval(lireEtat, 30000); setInterval(() => lireHistorique(30).then(importAuto), 300000); setTimeout(prechargerRapports, 4000); setInterval(prechargerRapports, 600000); if (peutPayer()) { lireAutoMob(); setInterval(lireAutoMob, 60000); } } });
  let lance = false;

  appliquer();
  const page = $derived(!route.page || (route.page === 'payer' && !peutPayer()) || (route.page === 'site' && etat.role !== 'proprietaire') ? 'accueil' : route.page);
  const titres: Record<string, string> = { accueil: 'Moby', site: 'Site', payer: 'Payer', dettes: 'Dettes', journal: 'Journal', plus: 'Plus', saisie: 'Saisie manuelle', tournee: 'Tournée', caisse: 'Caisse', rapports: 'Rapports', reglages: 'Réglages', import: 'Import', automob: 'AutoMob', erreurs: 'Journal des erreurs', cloture: 'Clôture du mois', jour: 'Clôture du jour', audit: 'Journal des modifications', agent: 'Fiche agent', salim: 'Encaisseurs' };
  // Balayer à gauche ou à droite passe à l'onglet voisin (même ordre que la barre du bas).
  let depart: { x: number; y: number; t: number } | null = null;
  let sens = $state(0);
  // Balayage suivi au doigt : décalage en px pendant le geste, axe décidé après 10 px.
  let glisse = $state(0), axe: '' | 'h' | 'v' = '', relache2 = $state(false);
  const voisin = (d: number) => { const l = onglets(etat.role, peutPayer()).map(o => o.p as string), i = l.indexOf(ongletDe(page, etat.role)); return i < 0 ? '' : l[i + d] || ''; };
  // Tirer vers le bas en haut de l'écran : recharge les données, et la nouvelle version de Moby s'il y en a une.
  let tirage = $state(0), actualise = $state(false), haut0 = false, y0 = 0;
  const SEUIL = 80;
  function debut(e: TouchEvent) {
    const t = e.touches[0];
    depart = e.touches.length === 1 && balayable(e.target) ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
    haut0 = e.touches.length === 1 && window.scrollY <= 0 && !actualise; y0 = t.clientY;
    axe = ''; relache2 = false;
  }
  function bouge(e: TouchEvent) {
    const t = e.touches[0];
    if (depart && !axe) { const dx = t.clientX - depart.x, dy = t.clientY - depart.y; if (Math.abs(dx) > 10 || Math.abs(dy) > 10) axe = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v'; }
    if (axe === 'h' && depart) {
      const dx = t.clientX - depart.x;
      // Résistance au bord (pas d'onglet de ce côté).
      glisse = voisin(dx < 0 ? 1 : -1) ? dx : dx * 0.25;
      tirage = 0; return;
    }
    if (!haut0) return;
    const d = t.clientY - y0;
    tirage = d > 0 && window.scrollY <= 0 ? Math.min(130, d * 0.5) : 0;
  }
  async function nouvelleVersion() {
    try {
      const h = await (await fetch(location.pathname + '?v=' + Date.now(), { cache: 'no-store' })).text();
      const m = h.match(/assets\/index-[\w-]+\.js/), ici = [...document.scripts].map(x => x.src).find(x => /assets\/index-/.test(x)) || '';
      return !!(m && ici && !ici.includes(m[0]));
    } catch (e) { return false; }
  }
  async function actualiser() {
    actualise = true;
    // Base d'abord (moins d'une seconde) ; l'historique du site passe par AutoMob et se met à jour en arrière-plan.
    const version = nouvelleVersion();
    if (live.mode === 'pret') { lireHistorique(30).then(importAuto); await Promise.all([tirer(), lireEtat()]); }
    else await new Promise(ok => setTimeout(ok, 300));
    if (await version) { location.reload(); return; }
    actualise = false;
  }
  function relache() {
    const go = haut0 && tirage >= SEUIL * 0.5 + 10;
    tirage = 0; haut0 = false;
    if (go) actualiser();
  }
  function fin(e: TouchEvent) {
    relache();
    if (!depart) return;
    const t = e.changedTouches[0], dx = t.clientX - depart.x, dy = t.clientY - depart.y;
    // Geste rapide (balayage) ou lent mais au-delà du quart de l'écran.
    let d = axe === 'h' ? balayage(dx, dy, Date.now() - depart.t) : 0;
    if (!d && axe === 'h' && Math.abs(dx) > window.innerWidth * 0.25) d = dx < 0 ? -1 : 1;
    depart = null; axe = '';
    if (!d || !voisin(-d)) { relache2 = true; glisse = 0; return; }
    const liste = onglets(etat.role, peutPayer()).map(o => o.p as string);
    const i = liste.indexOf(ongletDe(page, etat.role)), j = i - d;
    if (i < 0 || j < 0 || j >= liste.length) return;
    allerOnglet(liste[j]);
  }
  // L'écran arrive du côté de l'onglet choisi, que ce soit par balayage ou par la barre.
  function allerOnglet(p: string) {
    const liste = onglets(etat.role, peutPayer()).map(o => o.p as string);
    sens = Math.sign(liste.indexOf(p) - liste.indexOf(ongletDe(page, etat.role)));
    glisse = 0; relache2 = false; viderRetour();
    aller(p);
    setTimeout(() => (sens = 0), 350);
  }
  // Écrans ouverts depuis « Plus » : flèche retour dans l'en-tête.
  const sousPage = $derived(ongletDe(page, etat.role) === 'plus' && page !== 'plus');
  const minutes = $derived(Math.max(1, Math.round((Date.now() - site.depuis) / 60000)));
</script>

{#if live.mode === 'demarrage' || live.mode === 'connexion' || live.mode === 'code'}
  <Connexion />
{:else if etat.role === 'gerant'}
  <Gerant />
{:else}
{#if live.mode === 'demo'}<div class="maquette">Démo · données d'exemple, rien n'est envoyé</div>{/if}
{#if live.perdu}<button class="maquette" onclick={() => (live.perdu = 0)}>{live.perdu} paiement(s) saisi(s) hors ligne il y a plus de 2 h : non envoyé(s) au site. Vérifiez dans Payer, puis « Re-payer ». (toucher pour fermer)</button>{/if}
{#if live.mode === 'pret' && (!live.enLigne || live.attente)}<div class="maquette">{!live.enLigne ? 'Hors ligne · ' : ''}{live.attente ? live.attente + ' saisie(s) en attente d’envoi' : 'nouvel essai automatique'}</div>{/if}
{#if peutPayer() && page !== 'accueil'}
  <button class="bandeau" class:coupe={!site.connecte} onclick={() => etat.role === 'proprietaire' && aller('site')}>
    <span class="point"></span>
    {site.connecte ? 'managment.io fonctionne sur Moby' + (etat.role === 'proprietaire' ? ' · maître ' + DA(site.maitre) : '') : 'managment.io déconnecté depuis ' + minutes + ' min · les paiements attendent'}
  </button>
{/if}
<header>
  <div class="titre">
    {#if sousPage}<button class="retour-btn" aria-label="Retour" onclick={() => allerOnglet('plus')}>‹</button>{/if}
    <h1>{titres[page] || 'Moby'}</h1>
  </div>
  {#if live.mode === 'demo'}
    <button class="puce" onclick={() => (etat.role = etat.role === 'proprietaire' ? 'operateur' : 'gerant')} aria-label="Changer de rôle (démo)">
      Vue : {etat.role === 'proprietaire' ? 'adem' : 'Salim'}
    </button>
  {:else if live.charge}<span class="discret">Chargement…</span>{/if}
</header>
<div class="tirage" class:actif={actualise} style="height:{actualise ? 48 : tirage}px" aria-live="polite">
  {#if actualise || tirage > 8}<span class="rond" class:tourne={actualise} style="transform: rotate({tirage * 3}deg); opacity:{actualise ? 1 : Math.min(1, tirage / 50)}"></span>
    <small>{actualise ? 'Actualisation…' : tirage >= 50 ? 'Relâchez pour actualiser' : 'Tirez pour actualiser'}</small>{/if}
</div>
<main ontouchstart={debut} ontouchmove={bouge} ontouchend={fin} ontouchcancel={() => { depart = null; tirage = 0; haut0 = false; axe = ''; relache2 = true; glisse = 0; }}>
  {#key page}<div class="vue" class:depuis-droite={sens > 0} class:depuis-gauche={sens < 0} class:retour={relache2}
    style={glisse ? `transform: translate3d(${glisse}px,0,0); opacity: ${1 - Math.min(0.35, Math.abs(glisse) / 900)}` : ''}>
  {#if page === 'accueil'}<Accueil />
  {:else if page === 'site'}<Site />
  {:else if page === 'payer'}<Payer />
  {:else if page === 'dettes'}<Dettes />
  {:else if page === 'journal'}<Journal />
  {:else if page === 'plus'}<Plus />
  {:else if page === 'saisie'}<Saisie />
  {:else if page === 'tournee'}<Tournee />
  {:else if page === 'caisse' && etat.role === 'proprietaire'}<Caisse />
  {:else if page === 'salim' && etat.role === 'proprietaire'}<Salim />
  {:else if page === 'rapports' && etat.role === 'proprietaire'}<Rapports />
  {:else if page === 'reglages' && etat.role === 'proprietaire'}<Reglages />
  {:else if page === 'import' && etat.role === 'proprietaire'}<Import />
  {:else if page === 'automob' && peutPayer()}<AutoMob />
  {:else if page === 'erreurs' && etat.role === 'proprietaire'}<Erreurs />
  {:else if page === 'cloture'}<Cloture />
  {:else if page === 'jour'}<ClotureJour />
  {:else if page === 'audit'}<Audit />
  {:else if page === 'agent'}<Agent />
  {:else}<Accueil />{/if}
  </div>{/key}
</main>
<Nav {page} aller={allerOnglet} role={etat.role} paye={peutPayer()} />
{/if}

<style>
  .maquette { background: var(--retard-doux); color: var(--retard); font-size: 12px; font-weight: 600; text-align: center; padding: 4px 12px; }
  .bandeau { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; border: 0; padding: 7px 12px; font-size: 13px; font-weight: 600;
             background: var(--action-doux); color: var(--action); cursor: pointer; }
  .bandeau.coupe { background: var(--rouge-doux); color: var(--rouge); }
  .point { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 6px; max-width: 760px; margin: 0 auto; }
  h1 { font-size: 26px; line-height: 1.15; }
  .titre { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .retour-btn { width: 40px; height: 40px; flex: none; margin-left: -8px; border: 0; border-radius: 12px; background: transparent; color: var(--action); font-size: 34px; line-height: 1; cursor: pointer; display: grid; place-items: center; padding-bottom: 4px; }
  .retour-btn:active { background: var(--action-doux); }
  main { touch-action: pan-y; min-height: 70vh; }
  .tirage { display: flex; align-items: center; justify-content: center; gap: 10px; overflow: hidden; color: var(--encre-2); transition: height .2s; }
  .rond { width: 22px; height: 22px; border-radius: 50%; border: 3px solid var(--action-doux); border-top-color: var(--action); }
  .rond.tourne { animation: tour .8s linear infinite; }
  @keyframes tour { to { transform: rotate(360deg); } }
  main { overflow-x: clip; }
  .vue { animation: entree .25s ease-out; }
  .vue.retour { transition: transform .28s cubic-bezier(.2, .8, .2, 1), opacity .28s; }
  .vue.depuis-droite { animation: droite .34s cubic-bezier(.2, .8, .2, 1); } .vue.depuis-gauche { animation: gauche .34s cubic-bezier(.2, .8, .2, 1); }
  @keyframes entree { from { opacity: 0; transform: translate3d(0, 8px, 0); } }
  @keyframes droite { from { opacity: .35; transform: translate3d(42%, 0, 0); } }
  @keyframes gauche { from { opacity: .35; transform: translate3d(-42%, 0, 0); } }
  @media (prefers-reduced-motion: reduce) { .vue { animation: none !important; } }
  main { max-width: 760px; margin: 0 auto; padding: 8px 16px calc(96px + env(safe-area-inset-bottom)); }
</style>
