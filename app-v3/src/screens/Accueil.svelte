<script lang="ts">
  import { calcul, etat, peutPayer } from '../lib/etat.svelte';
  import { site, STATUTS } from '../lib/site.svelte';
  import { DA, heure } from '../lib/format';
  import { aller } from '../lib/route.svelte';
  const k = $derived(calcul());
  const proprio = $derived(etat.role === 'proprietaire');
  const t0 = new Date().setHours(0, 0, 0, 0);
  const payeJour = $derived(site.historique.filter(h => h.t >= t0).reduce((s, h) => s + h.m, 0));
  const bas = $derived(site.epos.filter(e => !e.del && (site.soldes[e.n] || 0) < 10000));
  const erreurs = $derived(site.paiements.filter(p => p.statut === 'erreur'));
  const recents = $derived(site.paiements.slice(0, 4));
  const ouvrir = (n: string) => { etat.ficheEpos = n; aller('site'); };
</script>

<section class="heros">
  <div class="etat"><span class="point" class:off={!site.connecte}></span>
    {site.connecte ? 'managment.io fonctionne sur Moby' : 'managment.io déconnecté'}</div>
  {#if proprio}
    <small>Solde du compte maître</small>
    <b class="chiffre gros">{DA(site.maitre)}</b>
  {:else}
    <small>Encaissé aujourd'hui</small>
    <b class="chiffre gros">{DA(k.encaisseur.got)}</b>
  {/if}
  <div class="ligne-h"><span>Payé sur le site aujourd'hui</span><b class="chiffre">{DA(payeJour)}</b></div>
</section>

<div class="actions">
  {#if peutPayer()}<button class="action" onclick={() => aller('payer')}><span class="ic">＋</span>Payer</button>{/if}
  <button class="action" onclick={() => aller('site')}><span class="ic">▦</span>Caissiers</button>
  <button class="action" onclick={() => { etat.ficheEpos = ''; aller('site/historique'); }}><span class="ic">↺</span>Historique</button>
  {#if proprio}<button class="action" onclick={() => aller('site/profit')}><span class="ic">%</span>Profit</button>{/if}
</div>

{#if erreurs.length || bas.length || k.retards}
  <section class="carte bloc">
    <h2>À regarder</h2>
    {#each erreurs as p (p.id)}<button class="alerte rouge" onclick={() => aller('payer')}>Paiement en erreur : {p.caissier} · {DA(p.m)}</button>{/each}
    {#each bas as e (e.n)}<button class="alerte" onclick={() => ouvrir(e.n)}>Solde bas sur le site : <b>{e.n}</b> · {DA(site.soldes[e.n] || 0)}</button>{/each}
    {#if k.retards}<button class="alerte retard" onclick={() => aller('dettes')}>{k.retards} agent(s) en retard de paiement</button>{/if}
  </section>
{/if}

{#if recents.length}
  <section class="carte bloc">
    <h2>Derniers paiements</h2>
    {#each recents as p (p.id)}
      <div class="rec"><span class="g"><b>{p.caissier}</b><small class="discret">{heure(p.t)}</small></span>
        <span class="chiffre">{DA(p.m)}</span><span class="badge {STATUTS[p.statut][1]}">{STATUTS[p.statut][0]}</span></div>
    {/each}
  </section>
{/if}

<style>
  .heros { background: var(--heros); color: #fff; border-radius: 20px; padding: 18px 18px 14px; display: flex; flex-direction: column; gap: 4px; margin-bottom: 14px; }
  .etat { display: inline-flex; align-items: center; gap: 8px; align-self: flex-start; background: rgba(255,255,255,.16); border-radius: 999px; padding: 5px 12px; font-size: 13px; font-weight: 600; margin-bottom: 10px; }
  .point { width: 8px; height: 8px; border-radius: 50%; background: #4ADE80; box-shadow: 0 0 0 3px rgba(74,222,128,.3); }
  .point.off { background: #F87171; box-shadow: 0 0 0 3px rgba(248,113,113,.3); }
  .heros small { opacity: .85; font-size: 13px; }
  .gros { font-size: 34px; font-weight: 800; letter-spacing: -.01em; }
  .ligne-h { display: flex; justify-content: space-between; border-top: 1px solid rgba(255,255,255,.2); margin-top: 10px; padding-top: 10px; font-size: 14px; }
  .actions { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .action { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 4px; background: var(--surface); border: 1px solid var(--bord); border-radius: 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
  .ic { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: var(--action-doux); color: var(--action); font-size: 20px; font-weight: 700; }
  .bloc { padding: 14px 16px; margin-bottom: 12px; }
  .alerte { display: block; width: 100%; text-align: start; background: var(--retard-doux); color: var(--encre); border: 0; border-radius: 12px; padding: 12px; margin-bottom: 8px; font-size: 14px; cursor: pointer; }
  .alerte.rouge { background: var(--rouge-doux); color: var(--rouge); font-weight: 600; }
  .alerte.retard { background: var(--dette-doux); }
  .rec { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .rec:last-child { border-bottom: 0; }
  .g { flex: 1; display: flex; flex-direction: column; } small { font-size: 13px; }
</style>
