<script lang="ts">
  import { calcul, etat } from '../lib/etat.svelte';
  import { DA, date, heure } from '../lib/format';
  import * as C from '../lib/core';
  import { live, ecrire, uid } from '../lib/live.svelte';
  import { site } from '../lib/site.svelte';
  const k = $derived(calcul());
  const p = $derived(k.tresor.profit);
  const libelle: Record<string, string> = { t: 'Recharge USDT', e: 'Dépense', h: 'Remise', k: 'Contrôle du master', m: 'Commission' };

  // Saisies de la caisse, mêmes formats que la v2 : own/<AAAA-MM> { k:'t' usdt buy cr | k:'e' cat m | k:'k' solde exp }, recalage dans own/cfg.
  // Recharges détectées sur le compte maître (supabase/master-usdt.sql) : k:'t' avec auto:1 et m = DA crédités ; ok:1 une fois vérifiée.
  let form = $state<'' | 'usdt' | 'dep' | 'ctrl' | 'prix' | 'auto'>(''), msg = $state(''), envoi = $state(false);
  const dernier: any = $derived([...etat.tresorerie].filter((o: any) => o.k === 't' && !o.x).sort((a: any, b: any) => a.t - b.t).pop() || { buy: 270, cr: 280 });
  // Prix USDT de la caisse (own/cfg usdtBuy, usdtCr) : servent aux recharges détectées et préremplissent la saisie.
  const prixAchat = $derived(Number(etat.reglages.usdtBuy) || Number(dernier.buy) || 270);
  const prixCredit = $derived(Number(etat.reglages.usdtCr) || Number(dernier.cr) || 280);
  let usdt = $state(''), achat = $state(''), credit = $state(''), note = $state(''), frais = $state(''), source = $state('');
  // Fournisseurs de recharge (choix d'adem 18/12/2026 : chaque recharge avec son taux et ses frais, pour la vraie marge).
  const SOURCES = ['LASLOBIT', 'MoneyGo', 'Autre'];
  const fr = $derived(Math.round(Number(String(frais).replace(/\s/g, '').replace(',', '.')) || 0));
  const marge = (o: any) => Math.round((o.auto ? o.m : o.usdt * o.cr) - o.usdt * o.buy - (+o.fee || 0));
  const recharges = $derived([...etat.tresorerie].filter((o: any) => o.k === 't' && !o.x).sort((a: any, b: any) => b.t - a.t));
  const moisCourant = $derived(C.dayKey(Date.now()).slice(0, 7));
  const margeMois = $derived(recharges.filter((o: any) => C.dayKey(o.t).slice(0, 7) === moisCourant).reduce((t: number, o: any) => t + marge(o), 0));
  const u = $derived(Number(usdt.replace(',', '.')) || 0), b = $derived(Number((achat || String(prixAchat)).replace(',', '.')) || 0), c = $derived(Number((credit || String(prixCredit)).replace(',', '.')) || 0);
  const nd = (v: string) => Number(String(v).replace(/\s/g, '').replace(',', '.')) || 0;
  // Recharges détectées des 3 derniers jours, pas encore vérifiées.
  const aVerifier = $derived(etat.tresorerie.filter((o: any) => o.k === 't' && o.auto && !o.ok && !o.x && Date.now() - o.t < 3 * 86400000).sort((a: any, b: any) => b.t - a.t));
  let sel = $state<any>(null), selUsdt = $state(''), selAchat = $state('');
  const su = $derived(nd(selUsdt)), sb2 = $derived(nd(selAchat));
  function ouvrirAuto(o: any) { sel = o; selUsdt = String(o.usdt); selAchat = String(o.buy); frais = o.fee ? String(o.fee) : ''; source = o.src || ''; form = 'auto'; msg = ''; }
  async function corriger(id: string, t: number, patch: any, ok: string) {
    envoi = true; let e = '';
    if (live.mode === 'pret') e = await ecrire('own', C.dayKey(t).slice(0, 7), { o: { [id]: patch } });
    else etat.tresorerie = etat.tresorerie.map((o: any) => (o.id === id ? { ...o, ...patch } : o));
    msg = e || ok; envoi = false;
    if (!e) { form = ''; sel = null; }
  }
  const validerAuto = () => sel && su > 0 && sb2 > 0 && corriger(sel.id, sel.t, { usdt: su, buy: sb2, cr: Math.round(sel.m / su * 100) / 100, ok: 1, fee: fr, ...(source ? { src: source } : {}) },
    'Recharge vérifiée : ' + su + ' USDT · marge ' + DA(Math.round(sel.m - su * sb2 - fr)));
  const pasUsdt = () => sel && corriger(sel.id, sel.t, { x: 1, xt: Date.now(), xb: 'o', xr: 'Pas une recharge USDT' }, 'Retirée de la caisse. Pense à « Contrôler » le solde du compte maître.');
  // Écart entre le solde réel du compte maître (synchro AutoMob, < 15 min) et le solde attendu par la caisse.
  const ECART_MAX = 20000;
  const ecart = $derived(site.connecte && site.maitre > 0 ? Math.round(site.maitre - k.tresor.master) : 0);
  function ouvrirControle() { form = 'ctrl'; msg = ''; soldeReel = String(Math.round(site.maitre)); especes = ''; }
  let pAchat = $state(''), pCredit = $state('');
  async function enregistrerPrix() {
    const patch = { usdtBuy: nd(pAchat) || prixAchat, usdtCr: nd(pCredit) || prixCredit };
    envoi = true;
    const e = live.mode === 'pret' ? await ecrire('own', 'cfg', patch) : '';
    if (!e) Object.assign(etat.reglages, patch);
    msg = e || 'Prix USDT enregistré'; envoi = false;
    if (!e) form = '';
  }
  let cat = $state('frais'), montant = $state('');
  let soldeReel = $state(''), especes = $state('');
  const n = (v: string) => Math.round(Number(String(v).replace(/\s/g, '').replace(',', '.')));
  async function ajouter(op: any, ok: string) {
    envoi = true;
    const id = uid(); let e = '';
    if (live.mode === 'pret') e = await ecrire('own', C.dayKey(op.t).slice(0, 7), { o: { [id]: op } });
    else etat.tresorerie = [...etat.tresorerie, { ...op, id }];
    msg = e || ok; envoi = false;
    if (!e) { form = ''; usdt = ''; achat = ''; credit = ''; note = ''; frais = ''; source = ''; montant = ''; soldeReel = ''; especes = ''; }
    return !e;
  }
  function enregistrerUsdt() {
    if (!(u > 0 && b > 0 && c > 0)) return;
    // Déjà détectée sur le compte maître (même montant à 2 % près, moins de 12 h) : on la complète au lieu de la compter deux fois.
    const det: any = etat.tresorerie.find((o: any) => o.k === 't' && o.auto && !o.ok && !o.x && Date.now() - o.t < 12 * 3600000 && Math.abs(o.m - u * c) <= 0.02 * o.m);
    if (det) return corriger(det.id, det.t, { usdt: u, buy: b, cr: Math.round(det.m / u * 100) / 100, ok: 1, fee: fr, ...(source ? { src: source } : {}), ...(note.trim() ? { n: note.trim() } : {}) },
      'Reliée à la recharge déjà détectée : ' + u + ' USDT · marge ' + DA(Math.round(det.m - u * b - fr)));
    return ajouter({ k: 't', usdt: u, buy: b, cr: c, fee: fr, ...(source ? { src: source } : {}), t: Date.now(), n: note.trim() }, 'Recharge de ' + u + ' USDT enregistrée · marge ' + DA(Math.round(u * (c - b) - fr)));
  }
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
  {#if Math.abs(ecart) > ECART_MAX && form !== 'ctrl'}
    <button class="carte ecart" onclick={ouvrirControle}>
      <b>⚠ Compte maître : écart de {ecart > 0 ? '+' : '−'}{DA(Math.abs(ecart))}</b>
      <span>Solde réel {DA(site.maitre)} · attendu {DA(k.tresor.master)}. {ecart > 0 ? 'Une recharge ou une commission n\'est peut-être pas enregistrée.' : 'Un paiement ou une dépense n\'est peut-être pas enregistré.'} Si un paiement vient de partir, attendez la prochaine synchro (5 min).</span>
      <small>Touchez pour contrôler et recaler</small>
    </button>
  {/if}
  {#each aVerifier as o (o.id)}
    <button class="carte detectee" onclick={() => ouvrirAuto(o)}>
      <b>₮ Recharge détectée : +{DA(o.m)}</b>
      <span>{date(o.t)} à {heure(o.t)} sur le compte maître. Comptée comme {o.usdt} USDT achetés {o.buy} DA, gain {DA(Math.round(o.m - o.usdt * o.buy))}.</span>
      <small>Touchez pour vérifier le nombre d'USDT et le prix</small>
    </button>
  {/each}
  <section class="carte bloc prix">
    <div><small class="discret">Prix USDT (recharges détectées)</small>
      <b>Achat {prixAchat} DA · crédité {prixCredit} DA</b></div>
    <button class="btn" onclick={() => { form = form === 'prix' ? '' : 'prix'; msg = ''; pAchat = String(prixAchat); pCredit = String(prixCredit); }}>Changer</button>
  </section>
  <div class="actions">
    <button class="btn" class:principal={form === 'usdt'} onclick={() => { form = form === 'usdt' ? '' : 'usdt'; msg = ''; }}><span class="ic">₮</span>Recharge USDT</button>
    <button class="btn" class:principal={form === 'dep'} onclick={() => { form = form === 'dep' ? '' : 'dep'; msg = ''; }}><span class="ic">−</span>Dépense</button>
    <button class="btn" class:principal={form === 'ctrl'} onclick={() => { form = form === 'ctrl' ? '' : 'ctrl'; msg = ''; soldeReel = site.maitre ? String(Math.round(site.maitre)) : ''; }}><span class="ic">✓</span>Contrôler</button>
  </div>

  {#if form === 'prix'}
    <section class="carte bloc form">
      <h2>Prix USDT</h2>
      <div class="deux"><label>Prix d'achat (DA pour 1 USDT)<input class="champ" inputmode="decimal" bind:value={pAchat} /></label>
        <label>Taux crédité habituel (DA pour 1 USDT)<input class="champ" inputmode="decimal" bind:value={pCredit} /></label></div>
      <p class="apercu">Quand le solde du compte maître augmente, Moby enregistre seul la recharge : nombre d'USDT = DA reçus ÷ taux crédité, coût = USDT × prix d'achat.</p>
      <button class="btn principal" disabled={envoi || !(nd(pAchat) > 0 && nd(pCredit) > 0)} onclick={enregistrerPrix}>Enregistrer le prix</button>
    </section>
  {:else if form === 'auto' && sel}
    <section class="carte bloc form">
      <h2>Recharge détectée : +{DA(sel.m)}</h2>
      <div class="deux"><label>Nombre d'USDT<input class="champ" inputmode="decimal" bind:value={selUsdt} /></label>
        <label>Prix d'achat (DA / USDT)<input class="champ" inputmode="decimal" bind:value={selAchat} /></label></div>
      <div class="puces">{#each SOURCES as v (v)}<button class="puce" aria-pressed={source === v} onclick={() => (source = source === v ? '' : v)}>{v}</button>{/each}</div>
      <label>Frais de la recharge (DA)<input class="champ" inputmode="numeric" bind:value={frais} placeholder="0" /></label>
      <p class="apercu">{su > 0 ? 'Taux crédité ' + (Math.round(sel.m / su * 100) / 100) + ' DA · coût ' + DA(Math.round(su * sb2 + fr)) + ' · marge ' + DA(Math.round(sel.m - su * sb2 - fr)) : 'Indiquez le nombre d\'USDT achetés.'}</p>
      <button class="btn principal" disabled={envoi || !(su > 0 && sb2 > 0)} onclick={validerAuto}>C'est juste, valider</button>
      <button class="btn" disabled={envoi} onclick={pasUsdt}>Ce n'était pas une recharge USDT</button>
    </section>
  {:else if form === 'usdt'}
    <section class="carte bloc form">
      <h2>Recharge USDT</h2>
      <label>Montant en USDT<input class="champ" inputmode="decimal" bind:value={usdt} placeholder="ex. 1000" /></label>
      <div class="deux"><label>Prix d'achat (DA / USDT)<input class="champ" inputmode="decimal" bind:value={achat} placeholder={String(prixAchat)} /></label>
        <label>Taux crédité (DA / USDT)<input class="champ" inputmode="decimal" bind:value={credit} placeholder={String(prixCredit)} /></label></div>
      <div class="puces">{#each SOURCES as v (v)}<button class="puce" aria-pressed={source === v} onclick={() => (source = source === v ? '' : v)}>{v}</button>{/each}</div>
      <label>Frais de la recharge (DA)<input class="champ" inputmode="numeric" bind:value={frais} placeholder="0" /></label>
      <label>Note<input class="champ" bind:value={note} /></label>
      <p class="apercu">{u > 0 ? 'Coût ' + DA(Math.round(u * b + fr)) + ' · crédité ' + DA(Math.round(u * c)) + ' · marge ' + DA(Math.round(u * (c - b) - fr)) : 'Le coût (achat + frais) sort de la caisse, le montant crédité entre sur le compte maître.'}</p>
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
    <div class="l"><span>Marge sur les recharges (après frais)</span><b class="chiffre" class:recu={p.fx >= 0} class:dette={p.fx < 0}>{DA(p.fx)}</b></div>
    <div class="l"><span>Salaires et frais</span><b class="chiffre" class:dette={p.sal + p.frais > 0}>{p.sal + p.frais > 0 ? "−" : ""}{DA(p.sal + p.frais)}</b></div>
    <div class="l"><span>Véhicule</span><b class="chiffre" class:dette={p.veh > 0}>{p.veh > 0 ? "−" : ""}{DA(p.veh)}</b></div>
    <div class="l total"><span>Net</span><b class="chiffre" class:recu={p.net >= 0} class:dette={p.net < 0}>{DA(p.net)}</b></div>
  </section>
  <section class="carte bloc">
    <div class="tete-rech"><h2>Recharges du compte</h2><small class="discret">Marge du mois <b class="chiffre" class:recu={margeMois >= 0} class:dette={margeMois < 0}>{DA(margeMois)}</b></small></div>
    {#each recharges.slice(0, 30) as o (o.id)}
      <div class="rech">
        <span class="g"><b>{o.src || (o.auto ? 'Détectée' : 'Recharge')} · {o.usdt} USDT</b>
          <small class="discret">{date(o.t)} à {heure(o.t)} · achat {o.buy} DA · crédité {o.cr} DA{o.fee ? ' · frais ' + DA(o.fee) : ''}{o.auto && !o.ok ? ' · à vérifier' : ''}</small></span>
        <b class="chiffre" class:recu={marge(o) >= 0} class:dette={marge(o) < 0}>{DA(marge(o))}</b>
      </div>
    {:else}<p class="discret">Aucune recharge.</p>{/each}
  </section>
  <section class="carte bloc">
    <h2>Mouvements</h2>
    {#each [...etat.tresorerie].reverse() as o (o.id)}
      {#if o.k === 't' && o.auto && !o.x}
        <button class="l lien" onclick={() => ouvrirAuto(o)}><span>{libelle[o.k]} · {o.ok ? 'détectée, vérifiée' : 'détectée'}<small class="discret"> · {date(o.t)}</small></span>
          <b class="chiffre">{o.usdt} USDT · +{DA(o.m)}</b></button>
      {:else}
        <div class="l" class:barre={o.x}><span>{libelle[o.k]}{o.col ? ' · ' + o.col : ''}{o.lk ? ' · vue sur le compte maître' : ''}<small class="discret"> · {date(o.t)}</small></span>
          <b class="chiffre">{o.k === 't' ? o.usdt + ' USDT' : DA(o.m)}</b></div>
      {/if}
    {/each}
  </section>
{/if}

<style>
  .tete-rech { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .rech { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--bord); }
  .rech:last-child { border-bottom: 0; } .rech .g { display: flex; flex-direction: column; min-width: 0; }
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
  .detectee { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%; text-align: left; padding: 14px 16px; margin-bottom: 12px; border: 2px solid var(--action); background: var(--action-doux); color: var(--encre); font: inherit; cursor: pointer; }
  .detectee b { font-size: 16px; } .detectee span { font-size: 14px; } .detectee small { color: var(--action); font-weight: 600; }
  .ecart { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%; text-align: left; padding: 14px 16px; margin-bottom: 12px; border: 2px solid var(--rouge); background: var(--rouge-doux); color: var(--encre); font: inherit; cursor: pointer; }
  .ecart b { font-size: 16px; } .ecart span { font-size: 14px; } .ecart small { font-weight: 600; }
  .prix { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .prix > div { display: flex; flex-direction: column; gap: 2px; }
  .lien { width: 100%; background: none; border: 0; border-bottom: 1px solid var(--bord); font: inherit; color: inherit; text-align: left; cursor: pointer; }
  .barre { opacity: .5; text-decoration: line-through; }
  .note-ok { background: var(--action-doux); color: var(--action); border-radius: 12px; padding: 10px 12px; font-size: 14px; font-weight: 600; }
</style>
