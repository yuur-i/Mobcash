<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA, date } from '../lib/format';
  const k = $derived(calcul());
  const p = $derived(k.tresor.profit);
  const libelle: Record<string, string> = { t: 'Recharge USDT', e: 'Dépense', h: 'Remise', k: 'Contrôle du master', m: 'Commission' };
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">La caisse est réservée au propriétaire.</p>
{:else}
  <section class="kpis">
    <div class="carte kpi"><small class="discret">Espèces en caisse</small><b class="chiffre">{DA(k.tresor.cash)}</b></div>
    <div class="carte kpi"><small class="discret">Solde master attendu</small><b class="chiffre">{DA(k.tresor.master)}</b></div>
  </section>
  <section class="carte bloc">
    <h2>Bénéfice du mois</h2>
    <div class="l"><span>Commissions (ma part)</span><b class="chiffre recu">{DA(p.com)}</b></div>
    <div class="l"><span>Gain sur les recharges USDT</span><b class="chiffre recu">{DA(p.fx)}</b></div>
    <div class="l"><span>Salaires et frais</span><b class="chiffre" class:dette={p.sal + p.frais > 0}>{p.sal + p.frais > 0 ? "−" : ""}{DA(p.sal + p.frais)}</b></div>
    <div class="l"><span>Véhicule</span><b class="chiffre" class:dette={p.veh > 0}>{p.veh > 0 ? "−" : ""}{DA(p.veh)}</b></div>
    <div class="l total"><span>Net</span><b class="chiffre" class:recu={p.net >= 0} class:dette={p.net < 0}>{DA(p.net)}</b></div>
  </section>
  <section class="carte bloc">
    <h2>Mouvements</h2>
    {#each [...etat.tresorerie].reverse() as o (o.id)}
      <div class="l"><span>{libelle[o.k]}{o.col ? ' · ' + o.col : ''}<small class="discret"> · {date(o.t)}</small></span>
        <b class="chiffre">{o.k === 't' ? o.usdt + ' USDT' : DA(o.m)}</b></div>
    {/each}
  </section>
{/if}

<style>
  .kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
  .kpi { padding: 14px; display: flex; flex-direction: column; gap: 4px; } .kpi b { font-size: 22px; }
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .l { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .l:last-child { border-bottom: 0; }
  .total { font-weight: 800; font-size: 18px; }
</style>
