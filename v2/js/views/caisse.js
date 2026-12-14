/* Caisse (administrateur) : capital, espèces, compte management, mouvements. */
import { C, h, num, fmt, fD, fDT, sum, icon, card, kpi } from '../lib.js';
import { S, X, active, agentName, opName } from '../state.js';
import { ask } from '../ui.js';
import { merge } from '../store.js';
import { showProof } from '../sheets/proofs.js';
import { sheetTopup, sheetExpense, sheetRecon, sheetHandover } from '../sheets/treasury.js';
import { sheetMgmt, sheetCommHub } from '../sheets/imports.js';
import { sheetSite } from '../sheets/site.js';

export function vCaisse() {
  const t = C.treasury(S.cfg, S.D, S.P, S.O), act = active(), debt = sum(act, a => Math.max(0, a.c.debt));
  const heldL = Object.keys(t.held).filter(k => Math.round(t.held[k]) !== 0), heldT = sum(heldL, k => t.held[k]);
  const ops = S.O.slice().reverse().slice(0, 40);
  const lastK = S.O.filter(o => o.k === 'k' && !o.x).pop();
  const oweAg = act.filter(a => a.c.debt < 0);
  const action = (ic, l, fn, p) => h('button', { class: 'btn' + (p ? ' p' : ''), onclick: fn }, icon(ic), l);

  const moves = card('Mouvements', ops.length ? h('div', { class: 'rows' }, ops.map(o => {
    let l, v, sub = fDT(o.t) + (o.n ? ' · ' + o.n : '');
    if (o.k === 't') { l = 'Recharge ' + num(o.usdt) + ' USDT'; v = '+' + num(o.usdt * o.cr); sub += ' · achat ' + o.buy + ', crédité ' + o.cr + ' · gain ' + fmt(o.usdt * (o.cr - o.buy)) + (o.ref ? ' · réf. ' + o.ref : ''); }
    else if (o.k === 'h') { l = 'Remise de ' + o.col; v = '+' + num(o.m); }
    else if (o.k === 'e') { l = ({ sal: 'Salaire ' + opName(), perso: 'Retrait personnel', veh: 'Véhicule' }[o.cat] || 'Frais') + (o.col ? ' (payé par ' + o.col + ')' : ''); v = '−' + num(o.m); }
    else if (o.k === 'm') { l = 'Commission ' + o.month + ' · ' + agentName(o.a); v = '+' + num(o.mine); sub += ' · total ' + fmt(o.com) + ' · côté agent ' + fmt(o.side) + (o.mode === 'cash' ? ' en espèces' : ' déduit de sa dette'); }
    else { l = 'Contrôle des soldes'; v = num(o.solde - o.exp); sub += ' · management relevé ' + fmt(o.solde) + ', attendu ' + fmt(o.exp); }
    return h('div', { class: 'row' + (o.x ? ' x' : '') }, h('div', { class: 'g' }, h('b', null, l), h('small', null, sub)), h('div', { class: 'v ' + (v[0] === '−' ? 'pos' : v[0] === '+' ? 'neg' : '') }, v),
      o.ph ? h('button', { class: 'btn s', onclick: () => showProof(o.ph) }, 'Preuve') : null,
      !o.x && o.k !== 'k' ? h('button', { class: 'btn s d', onclick: () => ask('Annuler « ' + l + ' » ?', 'Annuler la ligne', () => { merge('own', o.day, { o: { [o.id]: { x: 1 } } }); if (o.payId) merge('pay', o.payDay, { o: { [o.payId]: { x: 1 } } }); }) }, 'Annuler') : null);
  })) : h('p', { class: 'empty' }, 'Aucun mouvement de trésorerie.'));

  return [
    h('section', { class: 'hero' }, h('span', { class: 'eyebrow' }, 'Capital en circulation'),
      h('div', { class: 'big' }, num(t.cash + t.master + debt + heldT), h('small', null, 'DA')),
      h('p', { class: 'meta' }, 'Espèces + solde management + dettes des agents' + (heldT ? ' + espèces chez les encaisseurs' : ''))),
    h('div', { class: 'kpis k4' }, kpi('Caisse (espèces)', fmt(t.cash)), kpi('Solde management attendu', fmt(t.master)), kpi('Dû par les agents', fmt(debt), 'pos'),
      oweAg.length ? kpi('Je dois aux agents', fmt(-sum(oweAg, a => a.c.debt)), 'owe') : null,
      kpi('Dernier contrôle', lastK ? fD(lastK.t) + ' · écart ' + num(lastK.solde - lastK.exp) : 'jamais')),
    !S.cfg.masterT ? h('p', { class: 'note on' }, 'Premier pas : « Contrôler les soldes » pour indiquer le solde actuel du compte management et les espèces en caisse.') : null,
    h('div', { class: 'acts grid' }, action('coin', 'Recharge USDT', sheetTopup, true), action('check', 'Contrôler les soldes', sheetRecon, true),
      X.cloud ? action('wallet', 'Site en direct', sheetSite, true) : null, action('upload', 'Importer du site', sheetMgmt), action('percent', 'Commissions', sheetCommHub), action('wallet', 'Dépense ou salaire', sheetExpense)),
    h('div', { class: 'grid2' },
      moves,
      heldL.length ? card('Espèces chez les encaisseurs', h('div', { class: 'rows' }, heldL.map(k => h('div', { class: 'row' },
        h('div', { class: 'g' }, h('b', null, k), h('small', null, 'A encaissé pour vous, pas encore remis')), h('div', { class: 'v' }, fmt(t.held[k])),
        h('button', { class: 'btn s p', onclick: () => sheetHandover(k, t.held[k]) }, 'Remise reçue'))))) : null)
  ];
}
