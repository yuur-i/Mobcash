<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA, date } from '../lib/format';
  import * as C from '../lib/core';
  import { live, ecrire, uid } from '../lib/live.svelte';
  import { site } from '../lib/site.svelte';
  const k = $derived(calcul());
  const p = $derived(k.tresor.profit);
  const libelle: Record<string, string> = { t: 'Recharge USDT', e: 'Dépense', h: 'Remise', k: 'Contrôle du master', m: 'Commission' };

  // Saisies de la caisse, mêmes formats que la v2 : own/<AAAA-MM> { k:'t' usdt buy cr | k:'e' cat m | k:'k' solde exp }, recalage dans own/cfg.
  let form = $state<'' | 'usdt' | 'dep' | 'ctrl'>(''), msg = $state(''), envoi = $state(false);
  const dernier: any = $derived([...etat.tresorerie].filter((o: any) => o.k === 't' && !o.x).sort((a: any, b: any) => a.t - b.t).pop() || { buy: 270, cr: 280 });
  let usdt = $state(''), achat = $state(''), credit = $state(''), note = $state('');
  const u = $derived(Number(usdt.replace(',', '.')) || 0), b = $derived(Number((achat || String(dernier.buy)).replace(',', '.')) || 0), c = $derived(Number((credit || String(dernier.cr)).replace(',', '.')) || 0);
  let cat = $state('frais'), montant = $state('');
  let soldeReel = $state(''), especes = $state('');
  const n = (v: string) => Math.round(Number(String(v).replace(/\s/g, '').replace(',', '.')));
  async function ajouter(op: any, ok: string) {
    envoi = true;
    const id = uid(); let e = '';
    if (live.mode === 'pret') e = await ecrire('own', C.dayKey(op.t).slice(0, 7), { o: { [id]: op } });
    else etat.tresorerie = [...etat.tresorerie, { ...op, id }];
    msg = e || ok; envoi = false;
    if (!e) { form = ''; usdt = ''; achat = ''; credit = ''; note = ''; montant = ''; soldeReel = ''; especes = ''; }
    return !e;
  }
  const enregistrerUsdt = () => u > 0 && b > 0 && c > 0 && ajouter({ k: 't', usdt: u, buy: b, cr: c, t: Date.now(), n: note.trim() }, 'Recharge de ' + u + ' USDT enregistrée · gain ' + DA(Math.round(u * (c - b))));
  const enregistrerDepense = () => n(montant) > 0 && ajouter({ k: 'e', cat, m: n(montant), t: Date.now(), n: note.trim() }, 'Dépense enregistrée');
  async function controler() {
    const sr = soldeReel ? n(soldeReel) : NaN, ec = especes ? n(especes) : NaN, now = Date.now(), patch: any = {};
    if (!isFinite(sr) && !isFinite(ec)) return;
    if (isFinite(sr)) { patch.masterOpen = sr; patch.masterT = now; await ajouter({ k: 'k', solde: sr, exp: Math.round(k.tresor.master), t: now }, 'Soldes recalés sur le réel'); }
    if (isFinite(ec)) { patch.cashOpen = ec; patch.cashT = now; }
    const e = live.mode === 'pret' ? await ecrire('own', 'cfg', patch) : '';
    if (!e) Object.assign(etat.reglages, patch);
    msg = e || 'Soldes recalés sur le réel'; form = '';
  }
</script>

{#if etat.role !== 'proprietaire'}
  <p class="discret">La caisse est réservée au propriétaire.</p>
{:else}
  <section class="kpis">
    <div class="carte kpi"><small class="discret">Espèces en caisse</small><b class="chiffre">{DA(k.tresor.cash)}</b></div>
    <div class="carte kpi"><small class="discret">Solde master attendu</small><b class="chiffre">{DA(k.tresor.master)}</b></div>
  </section>
  {#if msg}<p class="note-ok" role="status">{msg}</p>{/if}
  <div class="actions">
    <button class="btn" class:principal={form === 'usdt'} onclick={() => { form = form === 'usdt' ? '' : 'usdt'; msg = ''; }}><span class="ic">₮</span>Recharge USDT</button>
    <button class="btn" class:principal={form === 'dep'} onclick={() => { form = form === 'dep' ? '' : 'dep'; msg = ''; }}><span class="ic">−</span>Dépense</button>
    <button class="btn" class:principal={form === 'ctrl'} onclick={() => { form = form === 'ctrl' ? '' : 'ctrl'; msg = ''; soldeReel = site.maitre ? String(Math.round(site.maitre)) : ''; }}><span class="ic">✓</span>Contrôler</button>
  </div>

  {#if form === 'usdt'}
    <section class="carte bloc form">
      <h2>Recharge USDT</h2>
      <label>Montant en USDT<input class="champ" inputmode="decimal" bind:value={usdt} placeholder="ex. 1000" /></label>
      <div class="deux"><label>Prix d'achat (DA / USDT)<input class="champ" inputmode="decimal" bind:value={achat} placeholder={String(dernier.buy)} /></label>
        <label>Taux crédité (DA / USDT)<input class="champ" inputmode="decimal" bind:value={credit} placeholder={String(dernier.cr)} /></label></div>
      <label>Note<input class="champ" bind:value={note} /></label>
      <p class="apercu">{u > 0 ? 'Coût ' + DA(Math.round(u * b)) + ' · crédité ' + DA(Math.round(u * c)) + ' · gain ' + DA(Math.round(u * (c - b))) : 'Le coût sort de la caisse, le montant crédité entre sur le compte maître.'}</p>
      <button class="btn principal" disabled={envoi || !(u > 0 && b > 0 && c > 0)} onclick={enregistrerUsdt}>Enregistrer la recharge</button>
    </section>
  {:else if form === 'dep'}
    <section class="carte bloc form">
      <h2>Dépense</h2>
      <div class="puces">{#each [['frais', 'Frais'], ['sal', 'Salaire ' + (etat.reglages.colName || 'Salim')], ['veh', 'Véhicule'], ['perso', 'Retrait personnel']] as [v, t]}<button class="puce" aria-pressed={cat === v} onclick={() => (cat = v)}>{t}</button>{/each}</div>
      <label>Montant (DA)<input class="champ" inputmode="numeric" bind:value={montant} /></label>
      <label>Note<input class="champ" bind:value={note} /></label>
      <p class="apercu">{cat === 'perso' ? 'Un retrait personnel sort de la caisse sans réduire le bénéfice.' : 'Compté dans les charges du mois.'}</p>
      <button class="btn principal" disabled={envoi || !(n(montant) > 0)} onclick={enregistrerDepense}>Enregistrer la dépense</button>
    </section>
  {:else if form === 'ctrl'}
    <section class="carte bloc form">
      <h2>Contrôler les soldes</h2>
      <label>Solde réel du compte maître · attendu {DA(k.tresor.master)}<input class="champ" inputmode="numeric" bind:value={soldeReel} /></label>
      <label>Espèces comptées · attendu {DA(k.tresor.cash)}<input class="champ" inputmode="numeric" bind:value={especes} /></label>
      <p class="apercu">{[soldeReel ? 'Écart compte maître : ' + DA(n(soldeReel) - Math.round(k.tresor.master)) : '', especes ? 'Écart caisse : ' + DA(n(especes) - Math.round(k.tresor.cash)) : ''].filter(Boolean).join(' · ') || 'Le solde réel du site est prérempli quand AutoMob est connecté.'}</p>
      <button class="btn principal" disabled={envoi || !(soldeReel || especes)} onclick={controler}>Enregistrer et recaler</button>
    </section>
  {/if}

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
  .actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
  .actions .btn { flex-direction: column; gap: 4px; min-height: 76px; padding: 10px 6px; font-size: 13px; line-height: 1.2; text-align: center; }
  .actions .ic { width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center; background: var(--action-doux); color: var(--action); font-size: 17px; font-weight: 700; }
  .actions .btn.principal .ic { background: rgba(255,255,255,.2); color: #fff; }
  .form { display: flex; flex-direction: column; gap: 4px; }
  .form label { font-size: 13px; font-weight: 600; color: var(--encre-2); }
  .champ { width: 100%; min-height: 46px; border-radius: 12px; border: 1px solid var(--bord); background: var(--surface); padding: 0 12px; margin: 4px 0 8px; font-size: 16px; color: var(--encre); }
  .deux { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .puces { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
  .apercu { font-size: 13px; color: var(--encre-2); margin: 2px 0 10px; }
  .note-ok { background: var(--action-doux); color: var(--action); border-radius: 12px; padding: 10px 12px; font-size: 14px; font-weight: 600; }
</style>
