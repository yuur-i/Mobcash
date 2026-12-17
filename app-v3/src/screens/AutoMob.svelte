<script lang="ts">
  // État d'AutoMob sur le téléphone (battement toutes les 30 s, rpc automob_state) et commandes à distance.
  import { onMount, onDestroy } from 'svelte';
  import { live, client } from '../lib/live.svelte';
  import { heure, date } from '../lib/format';
  import { etat } from '../lib/etat.svelte';

  type Appareil = { device: string; info: any; beat_at: string; age_s: number; cmd: string | null; cmd_at: string | null; cmd_done_at: string | null };
  let liste = $state<Appareil[]>([]), msg = $state(''), charge = $state(true), envoi = $state('');
  let minuteur: any;

  async function lire() {
    if (live.mode !== 'pret') {
      liste = [{ device: 'Téléphone de démo', info: { status: 'payeur actif, en attente', logged_in: true, battery: 72, charging: false, version: '1.0', last_paid: Date.now() - 900000, last_paid_text: '30 000 DA → Bejaia - Milano06' }, beat_at: new Date().toISOString(), age_s: 12, cmd: null, cmd_at: null, cmd_done_at: null }];
      charge = false; return;
    }
    const r = await client().rpc('automob_state');
    charge = false;
    if (r.error) { msg = 'Lecture impossible : ' + (r.error.message || 'erreur'); return; }
    liste = (r.data || []) as Appareil[];
  }
  onMount(() => { lire(); minuteur = setInterval(lire, 10000); });
  onDestroy(() => clearInterval(minuteur));

  const ETAT = (a: Appareil) => a.age_s >= 600 ? { t: 'Muet', c: 'rouge' } : a.info?.logged_in === false ? { t: 'Déconnecté du site', c: 'retard' } : { t: 'Actif', c: 'ok' };
  const duree = (s: number) => s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' j';
  const quand = (t: number) => t ? date(t) + ' ' + heure(t) : '—';
  const NOMS: Record<string, string> = { reload: 'Relancer', relogin: 'Reconnecter au site', sync: 'Relire les soldes' };

  async function commande(cmd: string, device: string) {
    msg = ''; envoi = cmd + device;
    if (live.mode !== 'pret') { msg = 'Démo : rien n’est envoyé.'; envoi = ''; return; }
    const r = await client().rpc('automob_command', { p_cmd: cmd, p_device: device });
    envoi = '';
    msg = r.error ? 'Commande refusée.' : `« ${NOMS[cmd]} » envoyé : AutoMob l’exécute dans les 30 secondes.`;
    lire();
  }

  // Nouvelle installation d'AutoMob : la clé payeur se copie ici (propriétaire seulement), jamais dans un fichier.
  let cle = $state('');
  async function copierCle() {
    cle = '';
    if (live.mode !== 'pret') { cle = 'Démo : pas de clé.'; return; }
    const r = await client().rpc('app_notif_key');
    if (r.error || !r.data) { cle = 'Clé indisponible.'; return; }
    try { await navigator.clipboard.writeText(String(r.data)); cle = 'Clé copiée : colle-la dans AutoMob (champ « Clé payeur »), puis Enregistrer.'; }
    catch (_) { cle = 'Copie impossible sur cet appareil.'; }
  }
</script>

{#if charge}<p class="discret">Lecture…</p>
{:else if !liste.length}
  <section class="carte bloc"><b>Aucun téléphone ne s’est encore signalé.</b>
    <p class="discret">Installe la dernière version d’AutoMob : elle envoie son état toutes les 30 secondes.</p></section>
{/if}

{#each liste as a (a.device)}
  {@const e = ETAT(a)}
  <section class="carte bloc app">
    <div class="tete"><span class="pastille {e.c}"></span><span class="g"><b>{a.device}</b><small class="discret">{e.t} · dernier signe il y a {duree(a.age_s)}</small></span></div>
    <dl>
      <dt>État</dt><dd>{a.info?.status || '—'}</dd>
      <dt>Site</dt><dd>{a.info?.logged_in === false ? 'déconnecté' + (a.info?.waiting_code ? ' (attend le code Reddy)' : '') : 'connecté'}</dd>
      {#if typeof a.info?.battery === 'number'}<dt>Batterie</dt><dd class:alerte={a.info.battery <= 15 && !a.info.charging}>{a.info.battery} %{a.info.charging ? ' · en charge' : ''}</dd>{/if}
      <dt>Dernier paiement</dt><dd>{a.info?.last_paid ? quand(a.info.last_paid) + (a.info.last_paid_text ? ' · ' + a.info.last_paid_text : '') : '—'}</dd>
      {#if a.info?.last_error}<dt>Dernière erreur</dt><dd class="err">{a.info.last_error}</dd>{/if}
      <dt>Version</dt><dd>{a.info?.version || '?'}{a.info?.old_key ? ' · ancienne clé (mise à jour en cours)' : ''}</dd>
      {#if a.cmd}<dt>Commande</dt><dd>{NOMS[a.cmd] || a.cmd} · {a.cmd_done_at ? 'reçue' : 'en attente'}</dd>{/if}
    </dl>
    <div class="actions">
      {#each ['reload', 'relogin', 'sync'] as c}
        <button class="btn {c === 'reload' ? 'principal' : 'secondaire'}" disabled={!!envoi} onclick={() => commande(c, a.device)}>{envoi === c + a.device ? 'Envoi…' : NOMS[c]}</button>
      {/each}
    </div>
  </section>
{/each}
{#if msg}<p class="note">{msg}</p>{/if}
{#if etat.role === 'proprietaire'}
  <section class="carte bloc">
    <b>Nouvelle installation d’AutoMob ?</b>
    <p class="discret">AutoMob garde sa clé et la change tout seul. Après une réinstallation seulement, copie la clé ici et colle-la dans AutoMob.</p>
    <button class="btn secondaire" onclick={copierCle}>Copier la clé payeur</button>
    {#if cle}<p class="note">{cle}</p>{/if}
  </section>
{/if}
<p class="discret aide">Si AutoMob ne donne plus signe de vie pendant 10 minutes (entre 8 h et 23 h), adem reçoit un message Telegram. Même chose pour une batterie sous 15 % ou un paiement validé qui attend plus de 5 minutes.</p>

<style>
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .tete { display: flex; align-items: center; gap: 12px; }
  .g { display: flex; flex-direction: column; min-width: 0; }
  .pastille { width: 14px; height: 14px; border-radius: 50%; flex: none; background: var(--action); }
  .pastille.rouge { background: var(--rouge); } .pastille.retard { background: var(--retard); }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 12px 0; font-size: 15px; }
  dt { color: var(--encre-2); } dd { margin: 0; overflow-wrap: anywhere; }
  .alerte, .err { color: var(--rouge); }
  .actions { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
  .actions .btn { min-height: 48px; font-size: 14px; padding: 6px; }
  .note { font-weight: 600; color: var(--action); }
  .aide { font-size: 13px; margin-top: 8px; }
</style>
