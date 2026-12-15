<script lang="ts">
  import { live, connecter, verifierCode, demo } from '../lib/live.svelte';
  let email = $state(''), mdp = $state(''), code = $state(''), envoi = $state(false);
  async function go() { envoi = true; if (live.mode === 'code') await verifierCode(code); else await connecter(email, mdp); envoi = false; }
</script>

<div class="page">
  <img src="./icon.svg" alt="" width="72" height="72" />
  <h1>Moby</h1>
  {#if live.mode === 'demarrage'}
    <p class="discret">Chargement…</p>
  {:else}
    <form class="carte" onsubmit={(e) => { e.preventDefault(); go(); }}>
      {#if live.mode === 'code'}
        <p class="discret">Tapez le code de votre appli d'authentification.</p>
        <input inputmode="numeric" autocomplete="one-time-code" placeholder="Code à 6 chiffres" bind:value={code} />
      {:else}
        <p class="discret">Connectez-vous avec le même compte que l'application actuelle.</p>
        <input type="email" autocapitalize="none" autocomplete="username" placeholder="E-mail" bind:value={email} />
        <input type="password" autocomplete="current-password" placeholder="Mot de passe" bind:value={mdp} />
      {/if}
      {#if live.erreur}<p class="erreur">{live.erreur}</p>{/if}
      <button class="btn principal" disabled={envoi}>{envoi ? 'Connexion…' : live.mode === 'code' ? 'Valider le code' : 'Se connecter'}</button>
    </form>
    <button class="lien" onclick={() => demo(true)}>Voir la démo (données d'exemple)</button>
  {/if}
</div>

<style>
  .page { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; }
  img { border-radius: 18px; }
  h1 { font-size: 30px; margin: 0 0 6px; }
  form { width: 100%; max-width: 380px; padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  form p { margin: 0 0 4px; font-size: 14px; }
  input { min-height: 50px; border-radius: 14px; border: 1px solid var(--bord); background: var(--fond); padding: 0 14px; font-size: 16px; }
  .btn { min-height: 54px; font-size: 17px; }
  .erreur { color: var(--rouge); font-weight: 600; }
  .lien { background: none; border: 0; color: var(--action); text-decoration: underline; cursor: pointer; font-size: 14px; }
</style>
