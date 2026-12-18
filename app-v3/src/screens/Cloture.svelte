<script lang="ts">
  // Clôture du mois : photo figée le 1er par le serveur (moby-ops ?cron=monthclose, table month_close).
  // Salim (ou adem) la confirme ; le PDF se crée sur le téléphone et se partage (une copie part aussi dans le Drive d'adem).
  import { onMount } from 'svelte';
  import { live, client } from '../lib/live.svelte';
  import { DA, date, heure } from '../lib/format';
  import { Pdf, partagerFichier } from '../lib/pdf';
  import { bornes } from '../lib/releve';

  type Clo = { mois: string; created_at: string; tot: any; confirmed_by: string | null; confirmed_at: string | null; note: string | null; drive_file: string | null };
  let liste = $state<Clo[]>([]), charge = $state(true), msg = $state(''), ouvert = $state(''), note = $state(''), envoi = $state(false);
  async function lire() {
    charge = true; msg = '';
    if (live.mode !== 'pret') { liste = []; charge = false; return; }
    const r = await client().rpc('month_close_list');
    charge = false;
    if (r.error) { msg = 'Lecture impossible.'; return; }
    liste = (r.data || []) as Clo[];
    if (!ouvert && liste[0]) ouvert = liste[0].mois;
  }
  onMount(lire);
  async function confirmer(m: string) {
    envoi = true;
    const r = await client().rpc('month_close_confirm', { p_mois: m, p_note: note });
    envoi = false;
    msg = r.error ? 'Confirmation impossible : ' + r.error.message : r.data === 'deja' ? 'Déjà confirmée.' : 'Clôture confirmée.';
    note = ''; await lire();
  }
  const quand = (s: string) => { const d = Date.parse(s); return date(d) + ' ' + heure(d); };

  function pdf(c: Clo) {
    const p = new Pdf(), x0 = p.marge, xFin = p.marge + p.largeurUtile, t = c.tot, nom = bornes(c.mois).nom;
    const da = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/[\s\u202f\u00a0]/g, ' ') + ' DA';
    p.texte('Clôture du mois', x0, p.y, 20, true); p.droite(nom, xFin, p.y, 14, true); p.y -= 22;
    p.texte(c.confirmed_at ? `Confirmée par ${c.confirmed_by} le ${quand(c.confirmed_at)}${c.note ? ' · ' + c.note : ''}` : 'Pas encore confirmée', x0, p.y, 9, false, true); p.y -= 22;
    p.fond(p.y - 54, 64); p.y -= 12;
    for (const [k, v] of [['Dépôts du mois', da(t.dep)], ['Versements du mois', da(t.ver)], ['Reste total à la fin du mois', da(t.fin)]]) { p.texte(k, x0 + 10, p.y, 11); p.droite(v, xFin - 10, p.y, 11, true); p.y -= 17; }
    p.y -= 16;
    for (const a of t.agents || []) {
      p.place(70 + (a.cais?.length || 0) * 13);
      p.texte(a.n, x0, p.y, 12, true); p.droite('reste ' + da(a.fin), xFin, p.y, 11, true); p.y -= 15;
      p.texte(`Début ${da(a.debut)} · dépôts ${da(a.dep)} · versements ${da(a.ver)}${a.autres ? ' · autres ' + da(a.autres) : ''}`, x0, p.y, 9, false, true); p.y -= 14;
      for (const k of a.cais || []) { p.texte(k.c, x0 + 14, p.y, 9.5); p.droite('dépôts ' + da(k.dep), xFin - 120, p.y, 9.5); p.droite('versements ' + da(k.ver), xFin, p.y, 9.5); p.y -= 13; }
      p.y -= 4; p.trait(p.y); p.y -= 14;
    }
    return { octets: p.fin('Moby · clôture ' + nom), nom: 'cloture-' + c.mois + '.pdf', titre: 'Clôture ' + nom };
  }
  async function partager(c: Clo) { const r = pdf(c); msg = await partagerFichier(r.octets, r.nom, r.titre); }
</script>

{#if charge}<p class="discret">Lecture…</p>
{:else if !liste.length}<section class="carte bloc"><b>Aucune clôture pour l'instant</b><p class="discret">Le 1er de chaque mois à 6 h, Moby fige les chiffres du mois précédent. Ils apparaîtront ici pour confirmation.</p></section>
{:else}
  {#if msg}<p class="alerte">{msg}</p>{/if}
  <div class="filtres">{#each liste as c (c.mois)}<button class="puce" aria-pressed={ouvert === c.mois} onclick={() => (ouvert = c.mois)}>{bornes(c.mois).nom}{c.confirmed_at ? ' ✓' : ''}</button>{/each}</div>
  {#each liste.filter(c => c.mois === ouvert) as c (c.mois)}
    <section class="carte bloc">
      <h2>{bornes(c.mois).nom}</h2>
      <div class="l"><span>Dépôts</span><b class="chiffre">{DA(c.tot.dep)}</b></div>
      <div class="l"><span>Versements</span><b class="chiffre recu">{DA(c.tot.ver)}</b></div>
      <div class="l"><span>Reste à la fin du mois</span><b class="chiffre dette">{DA(c.tot.fin)}</b></div>
      {#each c.tot.agents || [] as a (a.id)}
        <div class="l"><span>{a.n}<small class="discret"> · dépôts {DA(a.dep)} · versements {DA(a.ver)}</small></span><b class="chiffre">{DA(a.fin)}</b></div>
      {/each}
    </section>
    <section class="carte bloc">
      {#if c.confirmed_at}
        <p>✓ Confirmée par <b>{c.confirmed_by}</b> le {quand(c.confirmed_at)}{c.note ? ' · ' + c.note : ''}</p>
      {:else}
        <p class="discret">Vérifie les chiffres, puis confirme. Une remarque est possible (écart, oubli…).</p>
        <input class="champ" placeholder="Remarque (facultatif)" bind:value={note} />
        <button class="btn principal" disabled={envoi} onclick={() => confirmer(c.mois)}>{envoi ? 'Envoi…' : 'Confirmer la clôture'}</button>
      {/if}
      <button class="btn" onclick={() => partager(c)}>PDF de la clôture</button>
      {#if c.drive_file}<a class="discret" href={c.drive_file} target="_blank" rel="noopener">Copie dans Drive</a>{/if}
    </section>
  {/each}
{/if}

<style>
  .filtres { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .l { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--bord); }
  .l:last-child { border-bottom: 0; }
  .bloc { display: flex; flex-direction: column; gap: 8px; }
  .champ { min-height: 44px; }
</style>
