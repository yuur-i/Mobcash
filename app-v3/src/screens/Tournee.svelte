<script lang="ts">
  import { mapsUrl } from '../lib/core';
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA } from '../lib/format';
  const k = $derived(calcul());
  const lien = $derived(mapsUrl(k.route.stops, etat.reglages.tourStart));
  // Caissiers gérés par ce compte gérant, avec ce que chacun doit (les caissiers sans dette restent visibles).
  const caissiersDe = (a: any) => {
    const parts = a.c.byCash || {};
    const noms = [...new Set([...(a.cash || []), ...Object.keys(parts)])].filter(Boolean) as string[];
    return noms.map(n => ({ n, d: Math.max(0, Math.round(Number(parts[n]) || 0)) })).sort((x, y) => y.d - x.d || x.n.localeCompare(y.n, 'fr'));
  };
  const raison = (id: string) => k.plan.find(r => r.a.id === id)?.why.join(' · ') || '';
</script>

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
    {#if caissiersDe(a).length}
      <ul class="caissiers">
        {#each caissiersDe(a) as c (c.n)}
          <li><span>{c.n}</span><span class="chiffre" class:dette={c.d > 0}>{c.d > 0 ? DA(c.d) : 'à jour'}</span></li>
        {/each}
      </ul>
    {/if}
  {:else}<p class="discret">Personne à visiter aujourd'hui.</p>{/each}
</section>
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
  .caissiers li { display: flex; justify-content: space-between; gap: 10px; padding: 6px 0 6px 12px; font-size: 14px; }
  .caissiers li span:last-child { color: var(--encre-2); } .caissiers li span.dette { color: var(--dette); font-weight: 600; }
  .num { width: 28px; height: 28px; border-radius: 50%; background: var(--action-doux); color: var(--action); display: grid; place-items: center; font-weight: 700; flex: none; }
  .g { flex: 1; display: flex; flex-direction: column; min-width: 0; } small { font-size: 13px; }
  .note { font-size: 13px; margin-top: 12px; }
</style>
