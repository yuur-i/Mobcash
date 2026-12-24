<script lang="ts">
  import { etat } from '../lib/etat.svelte';
  import { site } from '../lib/site.svelte';
  import { theme, appliquer, PALETTES } from '../lib/theme.svelte';
  import { aller } from '../lib/route.svelte';
  import { live, deconnecter, demo } from '../lib/live.svelte';
  import { VERSION } from '../lib/version';
  import { natif, etatNotif } from '../lib/natif';
  import { onMount } from 'svelte';
  let notif = $state<Awaited<ReturnType<typeof etatNotif>>>(null);
  onMount(async () => { if (natif()) notif = await etatNotif(); });
  const proprio = $derived(etat.role === 'proprietaire');
  const entrees = $derived(proprio
    ? [['rapports', 'Rapports', 'Caissiers les plus performants et commission de chacun'], ['salim', 'Encaisseurs', 'Salim, Sam : encaissé, espèces en main, remises'], ['journal', 'Journal du jour', 'Tout ce qui s’est passé aujourd’hui'], ['caisse', 'Caisse', 'Trésorerie du mois, USDT, dépenses'], ['automob', 'AutoMob', 'Téléphone payeur : état, batterie, relancer à distance'], ['import', 'Import et rapprochement', 'Automatique toutes les 10 min, ou fichiers CSV du site'], ['erreurs', 'Journal des erreurs', 'Erreurs de Moby, d’AutoMob et du serveur'], ['jour', 'Clôture du jour', 'Espèces comptées et compte maître contre l’attendu'], ['cloture', 'Clôture du mois', 'Chiffres figés le 1er, confirmation et PDF'], ['audit', 'Journal des modifications', 'Qui a ajouté, modifié ou annulé quoi'], ['reglages', 'Réglages', 'Limites, accès de Salim et de Sam, tournée'], ['saisie', 'Saisie manuelle', 'Dépôt ou paiement sans le site'], ['tournee', 'Tournée de Salim', 'Arrêts du jour et encaissements']]
    : [['journal', 'Journal du jour', 'Vos opérations du jour'], ['cloture', 'Clôture du mois', 'Vérifier et confirmer les chiffres du mois'], ['saisie', 'Saisie manuelle', 'Dépôt ou encaissement sans le site'], ...(etat.permPay ? [['automob', 'AutoMob', 'Téléphone payeur : état et relance']] : [])]);
  const MODES = [['auto', 'Auto'], ['clair', 'Clair'], ['sombre', 'Sombre']];
</script>

<section class="carte">
  {#each entrees as [p, t, d]}
    <button class="rang" onclick={() => aller(p)}><span class="g"><b>{t}</b><small class="discret">{d}</small></span><span aria-hidden="true">›</span></button>
  {/each}
</section>

<h2>Thème</h2>
<div class="palettes">
  {#each PALETTES as [v, t, c]}
    <button class="pal" aria-pressed={theme.palette === v} onclick={() => { theme.palette = v; appliquer(); }}>
      <span class="pastille" style="background:{c}"></span>{t}</button>
  {/each}
</div>
{#if theme.palette !== 'nuit'}
  <div class="modes">{#each MODES as [v, t]}<button class="puce" aria-pressed={theme.v === v} onclick={() => { theme.v = v; appliquer(); }}>{t}</button>{/each}</div>
{/if}

{#if proprio}
  <h2>Droits de Salim</h2>
  <label class="carte bloc droit"><input type="checkbox" bind:checked={etat.permPay} disabled={live.mode === 'pret'} /> <span class="g"><b>Payer sur le site</b><small class="discret">{live.mode === 'pret' ? 'Se règle dans Plus > Réglages > Accès des opérateurs' : 'Salim voit l’écran Payer, sans le solde du compte maître'}</small></span></label>
  {#if live.mode === 'demo'}
    <h2>Démo</h2>
    <button class="btn secondaire" onclick={() => (site.connecte = !site.connecte)}>Simuler {site.connecte ? 'une coupure du site' : 'le retour du site'}</button>
  {/if}
{/if}

<h2>Compte</h2>
<section class="carte bloc compte">
  {#if live.mode === 'pret'}
    <span class="g"><b>{live.login}</b><small class="discret">{proprio ? 'Propriétaire' : 'Opérateur'}</small></span>
    <button class="btn" onclick={deconnecter}>Se déconnecter</button>
  {:else}
    <span class="g"><b>Mode démo</b><small class="discret">Données d'exemple</small></span>
    <button class="btn principal" onclick={() => demo(false)}>Se connecter</button>
  {/if}
</section>
{#if notif && etat.role === 'proprietaire'}
  <p class="ancienne">Notifications Telegram : {notif.running ? (notif.direct ? 'actives, instantanées' : 'actives (vérification toutes les 15 s)') : 'arrêtées'}{notif.lastError ? ' · ' + notif.lastError : ''}</p>
{/if}
<p class="ancienne">Moby · version du {VERSION}</p>
<a class="ancienne" href="../v2/">Ouvrir l'ancienne app (v2)</a>

<style>
  h2 { margin-top: 18px; }
  .rang { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 64px; padding: 12px 16px; background: none; border: 0; border-bottom: 1px solid var(--bord); text-align: start; cursor: pointer; font-size: 20px; color: var(--encre-2); }
  .rang:last-child { border-bottom: 0; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; color: var(--encre); font-size: 17px; }
  small { font-size: 13px; }
  .palettes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .pal { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 14px 6px; background: var(--surface); border: 2px solid var(--bord); border-radius: 16px; font-weight: 600; cursor: pointer; }
  .pal[aria-pressed='true'] { border-color: var(--action); }
  .pastille { width: 36px; height: 36px; border-radius: 50%; }
  .modes { display: flex; gap: 8px; margin-top: 10px; }
  .modes .puce { min-height: 40px; }
  .bloc { padding: 14px 16px; }
  .compte { display: flex; align-items: center; gap: 12px; }
  .ancienne { display: block; text-align: center; margin: 18px 0 6px; color: var(--encre-2); font-size: 14px; }
  .droit { display: flex; align-items: center; gap: 12px; cursor: pointer; }
  .droit input { width: 22px; height: 22px; accent-color: var(--action); }
</style>
