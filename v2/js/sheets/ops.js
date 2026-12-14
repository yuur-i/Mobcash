/* Opérations du jour : lignes, validation des dépôts, journal, annulation. */
import { C, h, num, fmt, fDT, fTime, range, sum, KIND, card, kpi } from '../lib.js';
import { S, owner, can, verified, pending, agentName, opName } from '../state.js';
import { sheet, close, toast, ask } from '../ui.js';
import { merge } from '../store.js';
import { cancelWithReason } from './extra.js';
import { pmName, showProof } from './proofs.js';

export function opRow(o, withTime) {
  const dep = o.kind === 'dep', e = C.effect(o) || (dep ? o.m : -o.m);
  return h('div', { class: 'row' + (o.x ? ' x' : '') },
    h('div', { class: 'g' }, h('b', null, agentName(o.a) + (o.c ? ' · ' + o.c : '')),
      h('small', null, (withTime ? fTime(o.t) : fDT(o.t)) + ' · ' + (dep ? 'Dépôt' : KIND[o.k]) + (dep && !o.x && !verified(o) ? ' · à vérifier' : '') + (o.col ? ' · encaissé par ' + o.col : '') + (o.pm ? ' · ' + pmName(o.pm) : '') + (o.ref ? ' · réf. ' + o.ref : '') + (o.n ? ' · ' + o.n : '') + (o.x && o.xr ? ' · annulé : ' + o.xr : '') + (o.lc ? ' · après clôture' : ''))),
    o.ph ? h('button', { class: 'btn s', onclick: e => { e.stopPropagation(); showProof(o.ph); } }, 'Preuve') : null,
    h('div', { class: 'v ' + (e > 0 ? 'pos' : 'neg') }, (e > 0 ? '+' : '−') + num(Math.abs(o.m))));
}

export function verify(list) {
  const by = {}; list.forEach(d => { (by[d.day] = by[d.day] || {})[d.id] = 1; });
  Object.keys(by).forEach(day => merge('ver', day, { o: by[day] }));
  toast(list.length + ' dépôt(s) validé(s)');
}

export function cancelOp(l) {
  merge(l.kind === 'dep' ? 'dep' : 'pay', l.day, { o: { [l.id]: { x: 1, xt: Date.now(), xb: owner() ? 'o' : 's' } } }, 'Ligne annulée');
}

export function sheetPending() {
  S.sheetAgent = null; const pend = pending();
  if (!pend.length) return toast('Aucun dépôt à valider.');
  sheet('Dépôts à valider',
    h('p', { class: 'hint' }, pend.length + ' dépôt(s) saisis par ' + opName() + ' pour ' + fmt(sum(pend)) + '. Vérifiez-les sur le site management, puis validez ou refusez.'),
    h('button', { class: 'btn p', onclick: () => { verify(pend); close(); } }, 'Tout valider (' + pend.length + ')'),
    h('section', { class: 'card flush' }, h('div', { class: 'rows' }, pend.slice().reverse().slice(0, 100).map(d =>
      h('div', { class: 'row' }, h('div', { class: 'g' }, h('b', null, agentName(d.a) + (d.c ? ' · ' + d.c : '')), h('small', null, fDT(d.t) + ' · saisi par ' + opName())),
        h('div', { class: 'v' }, fmt(d.m)),
        owner() || can('ann') ? h('button', { class: 'btn s d', onclick: () => cancelWithReason(Object.assign({ kind: 'dep' }, d), sheetPending) }, 'Refuser') : null,
        h('button', { class: 'btn s p', onclick: e => { verify([d]); e.target.closest('.row').remove(); } }, 'Valider'))))));
}

/* Opérations du jour visibles par le compte connecté. */
export function todayOps() {
  const r = range('jour'), full = owner() || can('det');
  return S.D.concat(full ? S.P : []).filter(o => o.t >= r[0] && o.t < r[1] && (full || o.by === 's')).sort((a, b) => b.t - a.t);
}

export function sheetJournal() {
  S.sheetAgent = null; const full = owner() || can('det'), ops = todayOps();
  sheet(full ? 'Journal du jour' : 'Mon journal du jour',
    h('div', { class: 'kpis' }, kpi('Dépôts', fmt(sum(ops.filter(o => o.kind === 'dep' && !o.x)))), kpi(full ? 'Encaissé' : 'Nombre', full ? fmt(sum(ops.filter(o => o.k === 'p' && !o.x))) : String(ops.filter(o => !o.x).length))),
    card(null, ops.length ? h('div', { class: 'rows' }, ops.map(o => opRow(o, true))) : h('p', { class: 'empty' }, 'Aucune opération aujourd’hui.')));
}
