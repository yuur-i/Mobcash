/* Accueil : la situation du jour en un coup d'œil. */
import { C, h, num, fmt, fDT, range, inR, sum, icon, kpi, cardAct, prevMonth } from '../lib.js';
import { S, owner, can, pending, active, state, dueToday, cOverList, opName } from '../state.js';
import { go } from '../main.js';
import { opRow, sheetPending, sheetJournal, todayOps } from '../sheets/ops.js';
import { rowAgent } from './agents.js';
import { sheetOp } from '../sheets/entry.js';
import { sheetMgmt, sheetCommHub, sheetImport } from '../sheets/imports.js';
import { regroupPlan, sheetRegroup, dupPlan, sheetDup } from '../sheets/cleanup.js';
import { sheetAgentEdit, sheetAgent } from '../sheets/agent.js';
import { callList, sheetCloseDay } from '../sheets/extra.js';
import { tourSummary } from './tournee.js';
import { colName, canTour, canVal } from '../state.js';

const alert = (ic, cls, title, sub, fn) => h('button', { class: 'alert ' + (cls || ''), onclick: fn }, h('span', { class: 'ic' }, icon(ic)), h('div', { class: 'g' }, h('b', null, title), sub ? h('small', null, sub) : null), icon('chev', 'chev'));

export function debtHero() {
  const act = active(), owing = act.filter(a => a.c.debt > 0), debt = sum(owing, a => a.c.debt), top = owing.slice(0, 4), rest = debt - sum(top, a => a.c.debt);
  const oweL = act.filter(a => a.c.debt < 0);
  return h('section', { class: 'hero' },
    h('span', { class: 'eyebrow' }, 'Dû par ' + owing.length + ' agent(s)'),
    h('div', { class: 'big' }, num(debt), h('small', null, 'DA')),
    debt > 0 ? h('div', { class: 'split', role: 'img', 'aria-label': 'Répartition de la dette entre les agents' },
      top.map(a => h('span', { class: state(a), style: 'flex:' + Math.max(1, Math.round(a.c.debt / debt * 100)) })),
      rest > 0 ? h('span', { style: 'flex:' + Math.max(1, Math.round(rest / debt * 100)) }) : null) : null,
    debt > 0 ? h('p', { class: 'meta' }, top.slice(0, 3).map(a => a.n + ' ' + Math.round(a.c.debt / debt * 100) + ' %').join(' · ')) : null,
    oweL.length ? h('p', { class: 'meta owe' }, 'Je dois ' + fmt(-sum(oweL, a => a.c.debt)) + ' à ' + oweL.length + ' agent(s)') : null);
}

export function vAccueil() {
  const r = range('jour'), full = owner() || can('det');
  if (!S.A.length) return welcome();
  const deps = S.D.filter(o => inR(o, r) && (full || o.by === 's'));
  const ops = todayOps();
  const journal = cardAct(full ? 'Journal du jour' : 'Mes dépôts du jour', ops.length > 8 ? 'Tout voir (' + ops.length + ')' : null, sheetJournal,
    ops.length ? h('div', { class: 'rows' }, ops.slice(0, 8).map(o => opRow(o, true))) : h('p', { class: 'empty' }, 'Aucune opération aujourd’hui.'));

  if (!owner()) {
    const pendN = canVal() ? pending().length : 0, tr = canTour() ? tourSummary() : null;
    const opAlerts = [
      pendN ? alert('check', 'warn', pendN + ' dépôt(s) à valider', 'Vérifiez sur le site management puis validez', sheetPending) : null,
      tr && (tr.n || Math.round(tr.held) > 0) ? alert('car', '', 'Ma tournée' + (tr.n ? ' : ' + (tr.n - tr.left) + ' / ' + tr.n + ' agent(s) visités' : ''), Math.round(tr.held) > 0 ? fmt(tr.held) + ' en main, à remettre' : tr.left + ' agent(s) à visiter aujourd’hui', () => go('tournee')) : null
    ].filter(Boolean);
    return [
      h('div', { class: 'kpis' }, kpi('Mes dépôts aujourd’hui', fmt(sum(deps))), kpi('Nombre', String(deps.length))),
      opAlerts.length ? h('div', { class: 'alerts' }, opAlerts) : null,
      h('div', { class: 'acts grid' }, h('button', { class: 'btn p', onclick: () => sheetOp('dep') }, icon('plus'), 'Nouveau dépôt'),
        canTour() ? h('button', { class: 'btn', onclick: () => sheetOp('p') }, icon('coin'), 'Paiement reçu') : null),
      canTour() && full ? callList(id => sheetAgent(id)) : null,
      full ? debtHero() : null,
      journal
    ];
  }

  const t = C.treasury(S.cfg, S.D, S.P, S.O), pend = pending().length, lm = S.D.reduce((m, d) => d.mg && d.t > m ? d.t : m, 0);
  const pm = prevMonth(), n0 = new Date();
  const miss = n0.getDate() >= 3 ? active().filter(a => S.D.some(o => !o.x && o.a === a.id && C.monthKey(o.t) === pm) && !S.O.some(o => o.k === 'm' && !o.x && o.a === a.id && o.month === pm)).length : 0;
  const plan = regroupPlan(), dups = dupPlan().length, tour = tourSummary();
  const anom = C.anomalies(S.D, S.P, S.agents, Date.now(), 7).filter(x => x.lvl === 'bad' || x.a).length, fc0 = C.forecast(S.D, Date.now(), 3), fc = { need: fc0.total };
  const alerts = [
    pend ? alert('check', 'warn', pend + ' dépôt(s) à valider', 'Saisis par ' + opName(), sheetPending) : null,
    tour.left || Math.round(tour.held) > 0 ? alert('car', '', 'Tournée de ' + colName() + (tour.n ? ' : ' + (tour.n - tour.left) + ' / ' + tour.n + ' agent(s) visités' : ''), Math.round(tour.held) > 0 ? fmt(tour.held) + ' en main, pas encore remis' : tour.left + ' agent(s) à visiter aujourd’hui', () => go('tournee')) : null,
    !lm || Date.now() - lm > 36 * 3600000 ? alert('upload', '', 'Importer du site management', lm ? 'Dernier dépôt importé : ' + fDT(lm) : 'Deposit history ou Profit report', sheetMgmt) : null,
    miss ? alert('percent', '', 'Commissions de ' + pm, miss + ' agent(s) à saisir', sheetCommHub) : null,
    plan.length ? alert('merge', '', plan.length + ' compte(s) à regrouper', 'Ils appartiennent à ' + Array.from(new Set(plan.map(m => m.to))).join(', '), sheetRegroup) : null,
    dups ? alert('alert', 'bad', dups + ' doublon(s) à nettoyer', 'Même agent ou caissier en double', sheetDup) : null,
    n0.getHours() >= 18 && !S.CLOS[C.dayKey(Date.now())] ? alert('clock', '', 'Clôturer la journée', 'Compter les espèces et figer le jour', sheetCloseDay) : null,
    anom ? alert('alert', 'warn', anom + ' opération(s) à vérifier', 'Doublons possibles, dépôts fractionnés ou inhabituels (7 jours)', () => go('rapports')) : null,
    fc.need > 0 && S.cfg.masterT && t.master < fc.need ? alert('coin', 'bad', 'Solde management bas', 'Besoin estimé ' + fmt(fc.need) + ' d’ici 3 jours, attendu ' + fmt(t.master) + '. Prévoyez une recharge USDT.', () => go('caisse')) : null
  ].filter(Boolean);

  const act = active(), due = act.filter(dueToday), risk = act.filter(a => a.c.over || cOverList(a).length || a.c.late);
  return [
    debtHero(),
    h('div', { class: 'kpis k4' },
      kpi('Dépôts aujourd’hui', fmt(sum(deps))),
      kpi('Encaissé aujourd’hui', fmt(sum(S.P.filter(o => inR(o, r) && o.k === 'p'))), 'neg'),
      kpi('Caisse (espèces)', fmt(t.cash), null, () => go('caisse')),
      kpi('Solde management', fmt(t.master), null, () => go('caisse'))),
    alerts.length ? h('div', { class: 'alerts' }, alerts) : null,
    h('div', { class: 'grid2' },
      h('div', { class: 'stack' },
        callList(id => sheetAgent(id)),
        cardAct('À surveiller (' + risk.length + ')', 'Tous les agents', () => go('agents'),
          risk.length ? h('div', { class: 'rows' }, risk.slice(0, 8).map(a => rowAgent(a))) : h('p', { class: 'empty' }, 'Aucun agent en retard ni hors limite.')),
        due.length ? cardAct('À encaisser aujourd’hui (' + due.length + ')', null, null, h('div', { class: 'rows' }, due.map(a => rowAgent(a)))) : null),
      journal)
  ];
}

function welcome() {
  return h('section', { class: 'card stack' }, h('div', { class: 'sec-h' }, h('h2', null, 'Bienvenue')),
    h('p', null, 'Aucun agent pour le moment. Importez le Deposit history du site management : les agents et leurs caissiers sont créés d’un coup. Vous pouvez aussi en ajouter un à la main.'),
    owner() ? h('div', { class: 'acts' }, h('button', { class: 'btn p', onclick: sheetMgmt }, 'Importer du site management'), h('button', { class: 'btn', onclick: () => sheetAgentEdit() }, 'Ajouter un agent'), h('button', { class: 'btn', onclick: sheetImport }, 'Importer Telegram'))
      : h('p', { class: 'hint' }, 'L’administrateur doit d’abord créer les agents.'));
}
