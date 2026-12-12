/* Agents : le mur de tuiles, par agent ou par caissier. */
import { h, num, fmt, sum, icon, chipRow, seg, MAIN, GEN } from '../lib.js';
import { S, owner, can, active, state, statusText, dueToday, cName, cLim, cOver, cOverList } from '../state.js';
import { render } from '../main.js';
import { sheetAgent, sheetAgentEdit } from '../sheets/agent.js';
import { debtHero } from './home.js';

export function rowAgent(a, sub) {
  const s = state(a);
  const info = [a.city, a.cash && a.cash.length ? a.cash.length + ' caissiers' : null].filter(Boolean).join(' · ');
  if (!can('det')) return h('button', { class: 'row', onclick: () => sheetAgent(a.id) }, h('div', { class: 'g' }, h('b', null, a.n), h('small', null, info)), h('div', { class: 'v' }, 'Dépôt ›'));
  return h('button', { class: 'row', onclick: () => sheetAgent(a.id) }, h('span', { class: 'stripe ' + s }),
    h('div', { class: 'g' }, h('b', null, a.n), h('small', { class: s === 'bad' ? 'bad' : '' }, sub || statusText(a) + (info ? ' · ' + info : '')),
      a.lim ? h('div', { class: 'bar ' + s }, h('i', { style: 'width:' + Math.max(0, Math.min(100, a.c.pct * 100)) + '%' })) : null),
    h('div', { class: 'v' + (a.c.debt < 0 ? ' owe' : '') }, (a.c.debt < 0 ? '−' : '') + fmt(Math.abs(a.c.debt)), h('small', null, a.lim ? 'limite ' + num(a.lim) : '')));
}

function tile(a) {
  const st = state(a), det = can('det');
  return h('button', { class: 'tile' + (a.off ? ' off' : ''), onclick: () => sheetAgent(a.id) },
    det && a.lim && a.c.debt > 0 ? h('span', { class: 'fill ' + st, 'aria-hidden': 'true', style: 'height:' + Math.max(4, Math.min(100, a.c.pct * 100)) + '%' }) : null,
    det && !a.off && st !== 'ok' ? h('span', { class: 'tag ' + st, 'aria-hidden': 'true' }) : null,
    h('b', null, a.n),
    h('small', { class: det && !a.off ? (a.c.debt < 0 ? 'owe' : st === 'ok' ? '' : st) : '' }, statusText(a)),
    h('span', { class: 'amt' + (det && a.c.debt < 0 ? ' owe' : '') }, det ? (a.c.debt < 0 ? '−' : '') + num(Math.abs(a.c.debt)) : 'Dépôt ›'));
}

function cashierTiles(act, q) {
  const rowsC = [];
  act.forEach(a => {
    const names = Array.from(new Set((a.cash || []).concat(Object.keys(a.c.byCash))));
    names.forEach(k => { if ((k === MAIN || k === GEN) && !a.c.byCash[k]) return; if (!(a.cash && a.cash.length) && k === MAIN) return; rowsC.push({ a: a, k: k, m: a.c.byCash[k] || 0 }); });
    if (!(a.cash && a.cash.length) && !a.c.byCash[GEN]) rowsC.push({ a: a, k: a.n, m: a.c.debt, solo: true });
  });
  const shown = rowsC.filter(r => !q || (r.k + ' ' + cName(r.a, r.k) + ' ' + r.a.n).toLowerCase().includes(q)).sort((x, y) => y.m - x.m);
  return h('section', { class: 'tiles', id: 'agList' }, shown.length ? shown.map(r => {
    const ov = !r.solo && cOver(r.a, r.k);
    return h('button', { class: 'tile', onclick: () => sheetAgent(r.a.id) },
      ov ? h('span', { class: 'tag bad', 'aria-hidden': 'true' }) : null,
      h('b', null, r.solo ? r.k : cName(r.a, r.k)),
      h('small', { class: ov ? 'bad' : r.m > 0 ? 'warn' : '' }, r.solo ? 'agent direct' : ov ? 'limite ' + num(cLim(r.a, r.k)) + ' dépassée' : 'chez ' + r.a.n),
      h('span', { class: 'amt' + (r.m < 0 ? ' owe' : '') }, (r.m < 0 ? '−' : '') + num(Math.abs(r.m))));
  }) : h('p', { class: 'empty' }, 'Aucun caissier.'));
}

export function vAgents() {
  if (!S.A.length) return h('section', { class: 'card stack' }, h('p', null, 'Aucun agent pour le moment.'),
    owner() ? h('button', { class: 'btn p', onclick: () => sheetAgentEdit() }, 'Ajouter un agent') : h('p', { class: 'hint' }, 'L’administrateur doit d’abord créer les agents.'));
  const det = can('det'), act = active(), q = S.q.trim().toLowerCase(), byCash = det && S.mode === 'cash';
  const FL = { all: () => true, bad: a => a.c.over || cOverList(a).length > 0, late: a => a.c.late && !a.c.over && !cOverList(a).length, due: dueToday, owe: a => a.c.debt < 0 };
  const f = FL[S.f] ? S.f : 'all';
  const list = S.A.filter(a => (S.showOff || !a.off) && FL[f](a) && (!q || (a.n + ' ' + (a.city || '') + ' ' + (a.cash || []).join(' ')).toLowerCase().includes(q)));
  const cnt = k => act.filter(FL[k]).length, nOff = S.A.filter(a => a.off).length;
  const lab = (l, n) => [l, h('b', null, String(n))];
  return [
    det ? debtHero() : null,
    h('div', { class: 'toolbar' },
      h('div', { class: 'search' }, icon('search'), h('input', { class: 'in', id: 'q', type: 'search', 'aria-label': 'Chercher un agent ou un caissier', placeholder: 'Chercher un agent ou un caissier', value: S.q, oninput: e => { S.q = e.target.value; render(); } })),
      det ? seg([['agents', 'Par agent'], ['cash', 'Par caissier']], S.mode || 'agents', k => { S.mode = k; render(); }, 'Affichage') : null),
    det && !byCash ? chipRow([['all', lab('Tous', act.length)], ['bad', lab('Dépassé', cnt('bad'))], ['late', lab('Retard', cnt('late'))], ['due', lab('À encaisser', cnt('due'))]].concat(cnt('owe') ? [['owe', lab('Je dois', cnt('owe'))]] : []), f, k => { S.f = k; render(); }, true) : null,
    byCash ? cashierTiles(act, q) : h('section', { class: 'tiles', id: 'agList' }, list.length ? list.map(tile) : h('p', { class: 'empty' }, 'Aucun agent dans cette vue.')),
    owner() ? h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => sheetAgentEdit() }, icon('plus'), 'Nouvel agent'),
      nOff ? h('button', { class: 'chip', 'aria-pressed': String(!!S.showOff), onclick: () => { S.showOff = !S.showOff; render(); } }, (S.showOff ? 'Masquer' : 'Afficher') + ' les ' + nOff + ' désactivés') : null) : null
  ];
}
