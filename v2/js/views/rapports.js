/* Rapports : activité de la période, 14 jours, détail par agent, bénéfice, conseils. */
import { C, h, num, fmt, fD, range, inR, sum, DAY, KIND, card, kpi, chipRow, icon } from '../lib.js';
import { S, owner, agentName, opName } from '../state.js';
import { go, render } from '../main.js';
import { saveFile, copy } from '../ui.js';
import { put } from '../store.js';
import { sheetAgent } from '../sheets/agent.js';
import { sheetAudit, sheetCloseDay } from '../sheets/extra.js';
import { monthlyReport } from './report.js';

export function vRapports() {
  const r = range(S.per), act = S.A;
  const deps = S.D.filter(o => inR(o, r)), pays = S.P.filter(o => inR(o, r));
  const dT = sum(deps), pT = sum(pays.filter(o => o.k === 'p'));
  const rows = act.map(a => ({ a: a, d: sum(deps.filter(o => o.a === a.id)), p: sum(pays.filter(o => o.a === a.id && o.k === 'p')) })).filter(x => x.d || x.p || x.a.c.debt).sort((x, y) => y.d - x.d);
  const out = [
    h('button', { class: 'back', onclick: () => go('plus') }, icon('back'), 'Plus'),
    chipRow([['jour', 'Aujourd’hui'], ['7j', '7 jours'], ['mois', 'Ce mois'], ['prec', 'Mois dernier']], S.per, k => { S.per = k; render(); }, true),
    h('div', { class: 'kpis k4' }, kpi('Dépôts', fmt(dT)), kpi('Encaissé', fmt(pT), 'neg'), kpi('Variation de la dette', (dT - pT >= 0 ? '+' : '−') + fmt(Math.abs(dT - pT)), dT - pT > 0 ? 'pos' : 'neg'), kpi('Opérations', String(deps.length + pays.length)))
  ];
  const left = [card('14 derniers jours', chart()),
    card('Par agent', rows.length ? h('div', { class: 'tw' }, h('table', null, h('thead', null, h('tr', null, ['Agent', 'Dépôts', 'Versé', 'Reste'].map(t => h('th', null, t)))),
      h('tbody', null, rows.map(x => h('tr', null, h('td', null, x.a.n), h('td', null, num(x.d)), h('td', null, num(x.p)), h('td', { class: x.a.c.over ? 'pos' : '' }, num(x.a.c.debt))))))) : h('p', { class: 'empty' }, 'Aucune activité sur la période.'))];
  const right = [];
  if (owner()) {
    const pr = C.treasury(S.cfg, S.D, S.P, S.O, r).profit;
    right.push(h('section', { class: 'card' }, h('div', { class: 'sec-h' }, h('h2', null, 'Bénéfice de la période')), h('div', { class: 'big ' + (pr.net < 0 ? 'pos' : 'neg') }, (pr.net < 0 ? '−' : '') + num(Math.abs(pr.net)), h('small', null, 'DA')),
      h('div', { class: 'rows', style: 'margin-top:8px' }, [['Ma part des commissions', pr.com], ['Gain de change USDT', pr.fx], ['Salaire ' + opName(), -pr.sal], ['Frais', -pr.frais]].concat(pr.veh ? [['Véhicule (tournée)', -pr.veh]] : []).map(([l, v]) => h('div', { class: 'row' }, h('div', { class: 'g' }, l), h('div', { class: 'v' }, (v < 0 ? '−' : '') + num(Math.abs(v)))))),
      pr.perso ? h('p', { class: 'hint' }, 'Retraits personnels (hors bénéfice) : ' + fmt(pr.perso)) : null));
    right.push(forecastCard(), anomaliesCard());
    left.push(profitCard(r), limitsCard(), targetsCard());
    right.push(h('div', { class: 'acts' },
      h('button', { class: 'btn', onclick: () => monthlyReport(S.per === 'prec' ? 'prec' : 'mois') }, icon('file'), 'Rapport mensuel (PDF)'),
      h('button', { class: 'btn', onclick: () => sheetAudit() }, icon('list'), 'Journal des modifications'),
      h('button', { class: 'btn', onclick: sheetCloseDay }, icon('clock'), 'Clôture de la journée')));
    right.push(card('Conseils de gestion', h('ul', { class: 'tips' }, tips().map(t => h('li', null, t)))));
    right.push(h('button', { class: 'btn', onclick: () => exportCsv(r) }, icon('save'), 'Exporter la période (CSV, Excel)'));
  }
  out.push(h('div', { class: 'grid2' }, h('div', { class: 'stack' }, left), right.length ? h('div', { class: 'stack' }, right) : null));
  return out;
}

function chart() {
  const d0 = range('jour')[0], days = []; let max = 1;
  for (let i = 13; i >= 0; i--) { const a = d0 - i * DAY, r = [a, a + DAY], d = sum(S.D.filter(o => inR(o, r))), p = sum(S.P.filter(o => inR(o, r) && o.k === 'p')); days.push({ t: a, d: d, p: p }); max = Math.max(max, d, p); }
  const NS = 'http://www.w3.org/2000/svg', W = 320, H = 120, bw = W / 14;
  const el = (n, at) => { const e = document.createElementNS(NS, n); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + (H + 30), class: 'chart', role: 'img', 'aria-label': 'Dépôts et encaissements des 14 derniers jours', style: 'width:100%;height:auto' });
  svg.append(el('line', { x1: 0, x2: W, y1: H, y2: H, stroke: 'var(--line)' }), el('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, stroke: 'var(--line)', 'stroke-dasharray': '2 3' }));
  days.forEach((x, i) => {
    const hd = x.d / max * (H - 14), hp = x.p / max * (H - 14);
    const r1 = el('rect', { x: i * bw + 3, y: H - hd, width: bw / 2 - 4, height: hd, rx: 3, fill: 'var(--acc)' }), r2 = el('rect', { x: i * bw + bw / 2, y: H - hp, width: bw / 2 - 4, height: hp, rx: 3, fill: 'var(--ok)' });
    const t1 = el('title', {}); t1.textContent = fD(x.t) + ' · dépôts ' + num(x.d) + ' · encaissé ' + num(x.p); r1.append(t1); r2.append(t1.cloneNode(true));
    svg.append(r1, r2);
    if (i % 2 === 1) { const t = el('text', { x: i * bw + bw / 2, y: H + 13, 'text-anchor': 'middle' }); t.textContent = fD(x.t); svg.append(t); }
  });
  const t1 = el('text', { x: 0, y: 9 }); t1.textContent = 'max ' + num(max) + ' DA'; svg.append(t1);
  return h('div', null, svg, h('div', { class: 'legend' }, h('span', null, h('i', { style: 'background:var(--acc)' }), 'Dépôts'), h('span', null, h('i', { style: 'background:var(--ok)' }), 'Encaissements')));
}

function tips() {
  const act = S.A.filter(a => !a.off && a.c.debt > 0), debt = sum(act, a => a.c.debt), out = [];
  const old = sum(act, a => a.c.age.c);
  if (debt > 0 && old / debt > .2) out.push(Math.round(old / debt * 100) + ' % de la dette a plus de 7 jours (' + fmt(old) + '). Bloquez les nouveaux dépôts de ces agents jusqu’au règlement.');
  const top = act[0];
  if (top && debt > 0 && top.c.debt / debt > .4) out.push(top.n + ' porte ' + Math.round(top.c.debt / debt * 100) + ' % de la dette totale. Répartissez le risque : baissez sa limite ou encaissez-le plus souvent.');
  const r7 = range('7j'), avg = sum(S.D.filter(o => inR(o, r7))) / 7, t = C.treasury(S.cfg, S.D, S.P, S.O);
  if (avg > 0 && S.cfg.masterT && t.master < 2 * avg) out.push('Le solde management couvre moins de 2 jours de dépôts (moyenne ' + fmt(avg) + ' par jour). Prévoyez une recharge.');
  const tops = S.O.filter(o => o.k === 't' && !o.x).slice(-5);
  if (tops.length) { const sp = sum(tops, o => (o.cr - o.buy) / o.buy) / tops.length * 100; out.push('Marge de change moyenne sur vos dernières recharges : ' + sp.toFixed(1).replace('.', ',') + ' %. Comparez plusieurs vendeurs USDT : 1 DA de mieux par USDT s’ajoute directement au bénéfice.'); }
  const noDay = S.A.filter(a => !a.off && (a.jour == null || a.jour === '')).length;
  if (noDay) out.push(noDay + ' agent(s) sans jour de règlement fixe. Un jour fixe par semaine réduit les retards.');
  out.push('Gardez une réserve d’espèces séparée du fonds de roulement, au moins égale à une semaine de charges (salaire, frais).');
  out.push('Limite de crédit : visez au plus 3 jours de dépôts moyens par agent, et ne la relevez qu’après un mois sans retard.');
  out.push('Contrôlez le solde management chaque soir : un écart trouvé le jour même se corrige facilement.');
  return out;
}

const csvCell = v => { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
function exportCsv(r) {
  const rows = [['Date', 'Agent', 'Caissier', 'Type', 'Montant DA', 'Effet sur la dette', 'Note', 'Annulé']];
  S.D.concat(S.P).filter(o => o.t >= r[0] && o.t < r[1]).sort((a, b) => a.t - b.t).forEach(o => rows.push([new Date(o.t).toLocaleString('fr-FR'), agentName(o.a), o.c || '', o.kind === 'dep' ? 'Dépôt' : KIND[o.k], o.m, C.effect(o), o.n || '', o.x ? 'oui' : '']));
  const txt = '﻿' + rows.map(x => x.map((v, i) => i === 4 || i === 5 ? v : csvCell(v)).join(';')).join('\r\n');
  saveFile('mobcash-' + C.dayKey(r[0]) + '.csv', txt, () => copy(txt));
}

/* ---------- Prévision du besoin en solde management ---------- */
function forecastCard() {
  const f = C.forecast(S.D, Date.now(), 3), t = C.treasury(S.cfg, S.D, S.P, S.O), J = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const cover = f.avg > 0 ? t.master / f.avg : 0;
  return card('Prévision (3 jours)', h('div', { class: 'rows' }, f.days.map(d => h('div', { class: 'row' }, h('div', { class: 'g' }, d.today ? 'Reste d’aujourd’hui' : J[new Date(d.t).getDay()] + ' ' + fD(d.t)), h('div', { class: 'v' }, fmt(d.need))))),
    h('p', { class: 'meta', style: 'margin-top:8px' }, 'Besoin total ' + fmt(f.total) + ' · solde management attendu ' + fmt(t.master) + (f.avg > 0 && t.master > 0 ? ' · couvre environ ' + cover.toFixed(1).replace('.', ',') + ' jour(s) de dépôts' : '')),
    S.cfg.masterT && t.master < f.total ? h('p', { class: 'hint bad' }, 'Il manquera environ ' + fmt(f.total - t.master) + ' : prévoyez une recharge USDT avant.') : null,
    h('p', { class: 'hint' }, 'Moyenne de chaque jour de la semaine sur les 4 dernières semaines.'));
}

/* ---------- Rentabilité par agent ---------- */
function profitCard(r) {
  const rr = S.per === 'jour' || S.per === '7j' ? range('mois') : r;
  const rows = S.A.filter(a => !a.off).map(a => Object.assign({ a: a }, C.agentProfit(a, S.O, rr, Date.now()))).filter(x => x.avgDebt > 0 || x.mine > 0).sort((x, y) => y.monthly - x.monthly);
  return card('Rentabilité par agent' + (rr !== r ? ' (ce mois)' : ''), rows.length ? h('div', { class: 'tw' }, h('table', null, h('thead', null, h('tr', null, ['Agent', 'Dette moy.', 'Ma comm.', 'Rend. / mois'].map(t => h('th', null, t)))),
    h('tbody', null, rows.map(x => h('tr', null, h('td', null, x.a.n), h('td', null, num(x.avgDebt)), h('td', null, num(x.mine)), h('td', { class: x.monthly >= .03 ? 'ok' : x.monthly > 0 ? 'warn' : 'pos' }, (x.monthly * 100).toFixed(1).replace('.', ',') + ' %')))))) : h('p', { class: 'empty' }, 'Pas encore de commission ni de dette sur la période.'),
    h('p', { class: 'hint' }, 'Rendement = ma part des commissions ÷ argent prêté en moyenne, ramené à 30 jours. Un agent qui garde beaucoup de dette pour peu de commission immobilise votre capital.'));
}

/* ---------- Limites suggérées ---------- */
function limitsCard() {
  const now = Date.now();
  const rows = S.A.filter(a => !a.off).map(a => ({ a: a, s: C.suggestLimit(a, S.D, S.P, now) })).filter(x => x.s.avgDay > 0 && Math.abs(x.s.lim - (x.a.lim || 0)) >= Math.max(20000, (x.a.lim || 0) * .15)).sort((x, y) => Math.abs(y.s.lim - (y.a.lim || 0)) - Math.abs(x.s.lim - (x.a.lim || 0)));
  return card('Limites suggérées', rows.length ? h('div', { class: 'rows' }, rows.slice(0, 12).map(x => h('div', { class: 'row' },
    h('div', { class: 'g' }, h('b', null, x.a.n), h('small', null, 'actuelle ' + (x.a.lim ? fmt(x.a.lim) : 'aucune') + ' · dépôts moyens ' + fmt(x.s.avgDay) + ' / j · ' + x.s.why)),
    h('div', { class: 'v ' + (x.s.lim < (x.a.lim || 0) ? 'pos' : 'neg') }, fmt(x.s.lim)),
    h('button', { class: 'btn s', onclick: () => { put('agents', x.a.id, Object.assign({}, S.agents[x.a.id], { lim: x.s.lim }), 'Limite de ' + x.a.n + ' : ' + fmt(x.s.lim)); } }, 'Appliquer')))) : h('p', { class: 'empty' }, 'Les limites actuelles correspondent à l’activité.'),
    h('p', { class: 'hint' }, '3 jours de dépôts moyens (30 derniers jours), +25 % pour qui paie tous les 2 jours ou moins, −20 % au-delà de 5 jours, −30 % en cas de retard.'));
}

/* ---------- Opérations à vérifier ---------- */
function anomaliesCard() {
  const l = C.anomalies(S.D, S.P, S.agents, Date.now(), 7);
  return card('Opérations à vérifier (7 jours)', l.length ? h('div', { class: 'rows' }, l.slice(0, 15).map(x => h(x.a ? 'button' : 'div', { class: 'row' + (x.a ? ' menu' : ''), onclick: x.a ? () => sheetAgent(x.a) : null },
    h('span', { class: 'score ' + x.lvl }, '!'), h('div', { class: 'g' }, h('b', null, x.txt), h('small', null, fD(x.t)))))) : h('p', { class: 'empty' }, 'Rien d’inhabituel.'),
    h('p', { class: 'hint' }, 'Règles : même montant deux fois en 10 min, 3 dépôts ou plus en 2 h, dépôt entre minuit et 6 h, plus de 3 fois le dépôt moyen de l’agent, 4 annulations ou plus par la même personne.'));
}

/* ---------- Objectifs du mois ---------- */
function targetsCard() {
  const now = Date.now(), rows = S.A.filter(a => !a.off && a.obj).map(a => ({ a: a, p: C.targetProgress(a, S.D, now) })).sort((x, y) => y.p.pct - x.p.pct);
  if (!rows.length) return card('Objectifs du mois', h('p', { class: 'empty' }, 'Aucun objectif. Fixez-en un dans la fiche d’un agent (Modifier).'));
  return card('Objectifs du mois', h('div', { class: 'rows' }, rows.map((x, i) => h('button', { class: 'row menu', onclick: () => sheetAgent(x.a.id) },
    h('span', { class: 'score ' + (x.p.pct >= 1 || x.p.pace >= 1 ? 'ok' : x.p.pace >= .8 ? 'warn' : 'bad') }, String(i + 1)),
    h('div', { class: 'g' }, h('b', null, x.a.n), h('small', null, fmt(x.p.dep) + ' sur ' + fmt(x.p.obj) + (x.p.pct >= 1 && x.a.bonus ? ' · bonus ' + fmt(x.a.bonus) + ' gagné' : ''))),
    h('div', { class: 'v' }, Math.round(x.p.pct * 100) + ' %')))));
}
