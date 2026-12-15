<script lang="ts">
  import { mapsUrl } from '../lib/core';
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA } from '../lib/format';
  import { dayKey } from '../lib/core';
  import { live, ecrire, uid } from '../lib/live.svelte';
  const k = $derived(calcul());
  const lien = $derived(mapsUrl(k.route.stops, etat.reglages.tourStart));
  // Caissiers gérés par ce compte gérant, avec ce que chacun doit (les caissiers sans dette restent visibles).
  const caissiersDe = (a: any) => {
    const parts = a.c.byCash || {};
    const noms = [...new Set([...(a.cash || []), ...Object.keys(parts)])].filter(Boolean) as string[];
    return noms.map(n => ({ n, d: Math.max(0, Math.round(Number(parts[n]) || 0)) })).sort((x, y) => y.d - x.d || x.n.localeCompare(y.n, 'fr'));
  };
  // Encaissé aujourd'hui pour ce caissier (paiements « p » du jour).
  const jour = $derived(dayKey(Date.now()));
  const recuAuj = (a: string, c: string) => etat.paiements.filter(p => !p.x && p.k === 'p' && p.a === a && p.c === c && p.day === jour).reduce((s, p) => s + p.m, 0);
  // Les autres comptes actifs (hors itinéraire du jour) restent encaissables.
  const autres = $derived(k.actifs.filter(a => !k.route.stops.some((s: any) => s.id === a.id) && caissiersDe(a).length));

  // Ramassage par caissier : montant saisi ou proposé (sa dette), enregistré comme paiement du caissier.
  let ouvert = $state(''), montant = $state(''), envoi = $state(false), msg = $state(''), erreur = $state('');
  const cle = (a: string, c: string) => a + '|' + c;
  function ouvrir(a: string, c: string, d: number) { const x = cle(a, c); ouvert = ouvert === x ? '' : x; montant = d > 0 ? String(d) : ''; erreur = ''; }
  const propositions = (d: number) => [...new Set([d, Math.round(d / 2 / 1000) * 1000, 50000, 100000, 200000].filter(v => v > 0 && (v <= d || v === d)))].slice(0, 4);
  async function encaisser(ag: any, c: string) {
    const m = Math.round(Number(String(montant).replace(/\D/g, '')) || 0);
    if (m <= 0) { erreur = 'Montant ?'; return; }
    envoi = true; erreur = '';
    const t = Date.now(), id = uid(), j = dayKey(t), proprio = etat.role === 'proprietaire';
    const ligne: Record<string, any> = { k: 'p', a: ag.id, c, m, t, n: 'Tournée', ...(proprio ? {} : { by: 's', col: etat.reglages.colName }), ...(etat.clos[j] ? { lc: 1 } : {}) };
    if (live.mode === 'pret') erreur = await ecrire('pay', j, { o: { [id]: ligne } });
    else etat.paiements = [...etat.paiements, { ...ligne, id, day: j }];
    envoi = false;
    if (erreur) return;
    msg = DA(m) + ' encaissé chez ' + c + ' (' + ag.n + ').'; ouvert = ''; montant = '';
    setTimeout(() => (msg = ''), 5000);
  }
  const raison = (id: string) => k.plan.find(r => r.a.id === id)?.why.join(' · ') || '';
</script>

{#if msg}<p class="ok-msg" role="status">✓ {msg}</p>{/if}
<section class="kpis">
  <div class="carte kpi"><small class="discret">Encaissé aujourd'hui</small><b class="chiffre recu">{DA(k.encaisseur.got)}</b></div>
  <div class="carte kpi"><small class="discret">Carburant</small><b class="chiffre">{DA(k.encaisseur.exp)}</b></div>
  <div class="carte kpi"><small class="discret">Espèces chez {etat.reglages.colName}</small><b class="chiffre">{DA(k.tresor.held[etat.reglages.colName] || 0)}</b></div>
</section>

<section class="carte bloc">
  <div class="tete"><h2>À visiter · {k.route.stops.length} comptes · {k.route.km} km</h2>
    {#if lien}<a class="btn principal" href={lien} target="_blank" rel="noopener">Itinéraire</a>{/if}</div>
  {#each k.route.stops as a, i (a.id)}
    <div class="arret">
      <span class="num">{i + 1}</span>
      <span class="g"><b>{a.n}</b><small class="discret">Compte gérant</small><small class="discret">{a.city}{a.adr ? ' · ' + a.adr : ''} · {raison(a.id)}</small></span>
      <span class="chiffre dette">{DA(a.c.debt)}</span>
    </div>
    {@render liste(a)}
  {:else}<p class="discret">Personne à visiter aujourd'hui.</p>{/each}
</section>

{#if autres.length}
  <section class="carte bloc">
    <h2>Autres comptes</h2>
    {#each autres as a (a.id)}
      <div class="arret"><span class="g"><b>{a.n}</b><small class="discret">Compte gérant · {a.city || ''}</small></span><span class="chiffre" class:dette={a.c.debt > 0}>{DA(a.c.debt)}</span></div>
      {@render liste(a)}
    {/each}
  </section>
{/if}

{#snippet liste(a: any)}
  {#if caissiersDe(a).length}
    <ul class="caissiers">
      {#each caissiersDe(a) as c (c.n)}
        {@const recu = recuAuj(a.id, c.n)}
        <li>
          <div class="ligne">
            <span class="nom"><b>{c.n}</b><small class="discret">{c.d > 0 ? 'doit ' + DA(c.d) : 'à jour'}{recu ? ' · encaissé ' + DA(recu) + " aujourd'hui" : ''}</small></span>
            <button class="btn petit" class:secondaire={ouvert !== cle(a.id, c.n)} class:principal={ouvert === cle(a.id, c.n)} onclick={() => ouvrir(a.id, c.n, c.d)}>Encaisser</button>
          </div>
          {#if ouvert === cle(a.id, c.n)}
            <div class="form">
              <input inputmode="numeric" placeholder="Montant en DA" value={montant ? Number(montant).toLocaleString('fr-FR') : ''} oninput={e => (montant = e.currentTarget.value.replace(/\D/g, ''))} />
              {#if c.d > 0}<div class="props">{#each propositions(c.d) as v (v)}<button class="puce" aria-pressed={Number(montant) === v} onclick={() => (montant = String(v))}>{v === c.d ? 'Tout ' : ''}{DA(v)}</button>{/each}</div>{/if}
              {#if erreur}<p class="rouge petit-txt">{erreur}</p>{/if}
              <button class="btn principal plein" disabled={envoi || !Number(montant)} onclick={() => encaisser(a, c.n)}>{envoi ? 'Enregistrement…' : 'Encaissé ' + (Number(montant) ? DA(Number(montant)) : '')}</button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}
<p class="discret note">Dans l'app installée : bouton Démarrer / Terminer, suivi GPS pendant la tournée seulement, photo du reçu à chaque encaissement.</p>

<style>
  .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
  .kpi { padding: 12px; display: flex; flex-direction: column; gap: 4px; } .kpi b { font-size: 16px; } .kpi small { font-size: 12px; }
  .bloc { padding: 14px 16px; }
  .tete { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 6px; }
  .tete .btn { display: inline-flex; align-items: center; text-decoration: none; min-height: 40px; }
  .arret { display: flex; align-items: center; gap: 12px; padding: 14px 0 6px; border-top: 1px solid var(--bord); }
  .arret:first-of-type { border-top: 0; }
  .caissiers { list-style: none; margin: 0 0 8px 40px; padding: 0; border-left: 2px solid var(--action-doux); }
  .caissiers li { padding: 8px 0 8px 12px; font-size: 14px; border-bottom: 1px solid color-mix(in srgb, var(--bord) 60%, transparent); }
  .caissiers li:last-child { border-bottom: 0; }
  .ligne { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .nom { display: flex; flex-direction: column; min-width: 0; }
  .form { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
  .form input { min-height: 48px; border-radius: 12px; border: 1px solid var(--bord); background: var(--surface); color: var(--encre); padding: 0 12px; font-size: 20px; font-weight: 700; text-align: end; }
  .props { display: flex; flex-wrap: wrap; gap: 6px; }
  .plein { width: 100%; }
  .petit-txt { font-size: 13px; margin: 0; }
  .ok-msg { background: var(--action-doux); color: var(--action); border-radius: 12px; padding: 10px 14px; font-weight: 600; margin: 0 0 10px; }
  .chiffre.dette { color: var(--dette); font-weight: 600; }
  .num { width: 28px; height: 28px; border-radius: 50%; background: var(--action-doux); color: var(--action); display: grid; place-items: center; font-weight: 700; flex: none; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; } small { font-size: 13px; }
  .note { font-size: 13px; margin-top: 12px; }
</style>
