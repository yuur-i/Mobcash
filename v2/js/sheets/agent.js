/* Fiche agent : situation, caissiers, relevé, modification. */
import { C, $, h, setKids, num, fmt, fD, fDT, uid, range, inR, sum, DAY, JOURS, KIND, MAIN, GEN, nk, card, F, inp, val, icon, chipRow } from '../lib.js';
import { S, X, owner, can, verified, findA, state, mainName, cName, cLim, cOver, cOverList, canTour, colName } from '../state.js';
import { sheet, close, ask, toast, copy, saveFile } from '../ui.js';
import { write, merge, put, after, done, mergeDays } from '../store.js';
import { derive } from '../state.js';
import { cancelWithReason, promisesCard, sheetAudit } from './extra.js';
import { pmName, showProof } from './proofs.js';
import { allLinks, cashierLink } from './links.js';
import { sheetOp } from './entry.js';
import { applyRegroup } from './cleanup.js';
import { paySite } from './site.js';

const fixed = k => k === MAIN || k === GEN;

export function sheetAgent(id, refresh) {
  const a = findA(id); if (!a) return close();
  const sh = $('#sh'), st = sh.scrollTop; S.sheetAgent = id;
  const c = a.c, s = state(a), back = () => sheetAgent(id);

  /* Opérateur sans droit de voir les dettes : ses propres dépôts seulement. */
  if (!can('det')) {
    const mine = S.D.filter(d => d.a === id && d.by === 's').reverse().slice(0, 40);
    sheet(a.n, h('button', { class: 'btn p', onclick: () => sheetOp('dep', id) }, icon('plus'), 'Nouveau dépôt'),
      card('Mes dépôts pour cet agent', mine.length ? h('div', { class: 'rows' }, mine.map(l => h('div', { class: 'row' + (l.x ? ' x' : '') },
        h('div', { class: 'g' }, h('b', null, 'Dépôt' + (l.c ? ' · ' + l.c : '')), h('small', null, fDT(l.t) + (l.x ? ' · annulé' : verified(l) ? ' · validé' : ' · à vérifier'))), h('div', { class: 'v' }, num(l.m)),
        !l.x && !verified(l) && can('ann') ? h('button', { class: 'btn s d', onclick: () => cancelWithReason(Object.assign({ kind: 'dep' }, l), back) }, 'Annuler') : null))) : h('p', { class: 'empty' }, 'Aucun dépôt.')));
    if (refresh) sh.scrollTop = st; return;
  }

  const m0 = range('mois'), byC = {};
  S.D.filter(d => d.a === id && inR(d, m0)).forEach(d => { const k = d.c || MAIN; byC[k] = (byC[k] || 0) + d.m; });
  const lines = c.lines.slice().reverse().slice(0, 60);
  const hasCash = !!(a.cash && a.cash.length), cBal = {};
  if (hasCash) lines.forEach(l => {
    if (l.x || l.kind === 'open') return; const k = l.c || (l.kind === 'dep' ? MAIN : ''); if (!k) return;
    const i = c.lines.indexOf(l); cBal[l.id] = { k: k, v: C.cashSplit(c.lines.slice(0, i + 1))[k] || 0 };
  });
  const who = l => l.kind === 'dep' ? 'Dépôt' + (l.c ? ' · ' + l.c : hasCash && !a.nm ? ' · ' + mainName(a) : '')
    : l.k === 'p' ? 'Paiement · ' + (l.c ? 'payé par ' + l.c : hasCash ? 'payé par ' + a.n + ' (tout l’agent)' : 'payé par ' + a.n)
    : KIND[l.k || l.kind] + (l.c ? ' · ' + l.c : '');
  const sgn = l => { const e = l.kind === 'open' ? l.m : C.effect(Object.assign({}, l, { x: 0 })); return e >= 0 ? '+' : '−'; };
  const pillCls = c.debt < 0 ? 'gold' : s;
  const pillTxt = c.debt < 0 ? 'À payer à l’agent' : c.over ? 'Limite dépassée' : cOverList(a).length ? 'Caissier hors limite' : c.late ? 'Retard ' + c.since + ' j' : 'En règle';

  sheet(a.n,
    h('section', { class: 'hero' },
      h('div', { class: 'sec-h' }, h('span', { class: 'eyebrow' }, c.debt < 0 ? 'Je lui dois' : 'Reste à payer'), h('span', { class: 'pill ' + pillCls }, pillTxt)),
      h('div', { class: 'big' + (c.debt < 0 ? ' owe' : '') }, num(Math.abs(c.debt)), h('small', null, 'DA')),
      a.lim ? h('div', { class: 'split' }, h('span', { class: s, style: 'flex:' + Math.max(1, Math.min(100, Math.round(c.pct * 100))) }), c.pct < 1 ? h('span', { style: 'flex:' + Math.max(1, 100 - Math.round(c.pct * 100)) }) : null) : null,
      h('p', { class: 'meta' }, [a.lim ? 'Limite ' + fmt(a.lim) : 'Sans limite', c.lastPay ? 'dernier paiement le ' + fD(c.lastPay) : 'aucun paiement', a.jour != null && a.jour !== '' ? 'règlement le ' + JOURS[+a.jour] : null, a.ovr ? 'dépassement autorisé' : null].filter(Boolean).join(' · '))),
    h('div', { class: 'seg3', style: 'margin-top:0' },
      h('div', null, h('span', { class: 'lbl' }, '0 à 3 jours'), h('b', null, num(c.age.a))),
      h('div', null, h('span', { class: 'lbl' }, '4 à 7 jours'), h('b', { class: c.age.b ? 'pos' : '' }, num(c.age.b))),
      h('div', null, h('span', { class: 'lbl' }, 'Plus de 7 jours'), h('b', { class: c.age.c ? 'pos' : '' }, num(c.age.c)))),
    h('div', { class: 'acts grid' },
      h('button', { class: 'btn p', onclick: () => sheetOp('dep', id) }, 'Dépôt'),
      owner() || canTour() ? h('button', { class: 'btn p', onclick: () => sheetOp('p', id) }, 'Paiement reçu') : null,
      owner() && c.debt < 0 ? h('button', { class: 'btn', onclick: () => sheetOp('o', id) }, 'Payer l’agent') : null,
      owner() && c.debt >= 0 ? h('button', { class: 'btn', onclick: () => sheetOp('d', id) }, 'Je lui dois') : null,
      can('rel') ? h('button', { class: 'btn', onclick: () => sheetStatement(id) }, 'Relevé') : null,
      owner() && X.cloud ? h('button', { class: 'btn', onclick: () => allLinks(id) }, 'Liens de relevé') : null,
      owner() ? h('button', { class: 'btn', onclick: () => sheetAgentEdit(id) }, 'Modifier') : null),
    owner() ? targetRow(a) : null,
    cashiersCard(a, byC),
    owner() ? promisesCard(a, back) : null,
    card('Relevé', lines.length ? h('div', { class: 'rows' }, lines.map(l => {
      const okCancel = l.kind !== 'open' && !l.x && (owner() || (can('ann') && l.kind === 'dep' && l.by === 's' && !verified(l)) || (can('ann') && canTour() && l.kind !== 'dep' && l.k === 'p' && l.by === 's' && l.col === colName()));
      return h('div', { class: 'row' + (l.x ? ' x' : '') },
        h('div', { class: 'g' }, h('b', null, who(l)),
          h('small', null, fDT(l.t) + (l.kind === 'dep' && !l.x && !verified(l) ? ' · à vérifier' : '') + (l.col ? ' · encaissé par ' + l.col : '') + (l.pm ? ' · ' + pmName(l.pm) : '') + (l.ref ? ' · réf. ' + l.ref : '') + (l.n ? ' · ' + l.n : '') + (l.x ? ' · annulé' + (l.xr ? ' : ' + l.xr : '') : '') + (l.lc ? ' · après clôture' : '')),
          cBal[l.id] ? h('small', { class: 'cb' }, 'solde ' + cName(a, cBal[l.id].k) + ' : ' + (cBal[l.id].v < 0 ? '−' : '') + num(Math.abs(cBal[l.id].v))) : null),
        h('div', { class: 'v ' + (l.e > 0 ? 'pos' : l.e < 0 ? 'neg' : '') }, sgn(l) + num(Math.abs(l.m)), h('small', null, l.bal < 0 ? 'je dois ' + num(-l.bal) : 'reste ' + num(l.bal))),
        l.ph ? h('button', { class: 'btn s', onclick: () => showProof(l.ph) }, 'Preuve') : null,
        owner() && X.cloud && l.kind !== 'open' ? h('button', { class: 'btn s', 'aria-label': 'Historique de la ligne', onclick: () => sheetAudit(l.id) }, 'Historique') : null,
        owner() && X.cloud && l.kind === 'dep' && !l.x && l.c && Date.now() - l.t < 3 * DAY ? h('button', { class: 'btn s', onclick: () => paySite(l, back) }, 'Payer site') : null,
        okCancel ? h('button', { class: 'btn s d', onclick: () => cancelWithReason(l, back) }, 'Annuler') : null);
    })) : h('p', { class: 'empty' }, 'Aucune opération.')));
  if (refresh) $('#sh').scrollTop = st;
}

/* Objectif mensuel de dépôts (fixé dans « Modifier »). */
function targetRow(a) {
  if (!a.obj) return null;
  const p = C.targetProgress(a, S.D, Date.now());
  return h('section', { class: 'card' }, h('div', { class: 'sec-h' }, h('h2', null, 'Objectif du mois'), h('span', { class: 'pill ' + (p.pct >= 1 ? 'ok' : p.pace >= 1 ? 'ok' : p.pace >= .8 ? 'warn' : 'bad') }, Math.round(p.pct * 100) + ' %')),
    h('div', { class: 'split' }, h('span', { class: p.pct >= 1 ? 'ok' : 'warn', style: 'flex:' + Math.max(1, Math.min(100, Math.round(p.pct * 100))) }), p.pct < 1 ? h('span', { style: 'flex:' + Math.max(1, 100 - Math.round(p.pct * 100)) }) : null),
    h('p', { class: 'meta' }, fmt(p.dep) + ' sur ' + fmt(p.obj) + (p.pct >= 1 ? ' · objectif atteint' + (a.bonus ? ', bonus ' + fmt(a.bonus) : '') : p.pace >= 1 ? ' · en avance sur le rythme' : ' · en retard sur le rythme')));
}

function cashiersCard(a, byC) {
  const c = a.c, id = a.id, mine = a.cash || [];
  const keys = Array.from(new Set(mine.concat(a.mn ? [MAIN] : []).concat(Object.keys(c.byCash)).concat(Object.keys(byC))))
    .filter(k => !(k === MAIN && a.nm && (!mine.length || !c.byCash[MAIN])))
    .sort((x, y) => (c.byCash[y] || 0) - (c.byCash[x] || 0) || (fixed(x) ? 1 : 0) - (fixed(y) ? 1 : 0));
  if (!keys.length && !owner()) return null;
  return card('Caissiers et reste à payer (' + mine.length + ')',
    keys.length ? h('div', { class: 'rows' }, keys.map(k => {
      const tap = (k === MAIN && !a.nm) || mine.includes(k), ov = cOver(a, k), lim = cLim(a, k), v = c.byCash[k] || 0, goDep = () => sheetOp('dep', id, k === MAIN ? '' : k);
      return h('div', Object.assign({ class: 'row' + (tap ? ' tap' : '') }, tap ? { role: 'button', tabindex: '0', 'aria-label': 'Saisir un dépôt pour ' + cName(a, k), onclick: goDep, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goDep(); } } } : {}),
        h('span', { class: 'stripe ' + (ov ? 'bad' : v > 0 ? 'warn' : 'ok') }),
        h('div', { class: 'g' }, h('b', null, cName(a, k)), h('small', { class: ov ? 'bad' : '' }, fixed(k) ? (k === GEN ? 'solde de départ ou correction' : a.mn ? 'compte principal de ' + a.n : 'dépôts sans caissier') : 'dépôts du mois ' + num(byC[k] || 0) + (lim ? ' · limite ' + num(lim) + (ov ? ' dépassée' : '') : ''))),
        h('div', { class: 'v' + (v < 0 ? ' owe' : '') }, (v < 0 ? '−' : '') + fmt(Math.abs(v))),
        owner() && k === MAIN ? h('button', { class: 'btn s', 'aria-label': 'Modifier le compte principal', onclick: e => { e.stopPropagation(); sheetMainName(id); }, onkeydown: e => e.stopPropagation() }, 'Modifier')
          : owner() && !fixed(k) && mine.includes(k) ? h('button', { class: 'btn s', 'aria-label': 'Modifier le caissier ' + k, onclick: e => { e.stopPropagation(); sheetCashier(id, k); }, onkeydown: e => e.stopPropagation() }, 'Modifier') : null);
    })) : h('p', { class: 'hint' }, 'Aucun caissier pour cet agent.'),
    owner() ? h('button', { class: 'btn', style: 'margin-top:10px', onclick: () => sheetCashierAdd(id) }, icon('plus'), 'Ajouter un caissier') : null,
    h('p', { class: 'hint', style: 'margin-top:10px' }, 'Touchez un caissier pour saisir son dépôt. Un paiement saisi pour un caissier solde ses dépôts ; s’il paie plus, le surplus reste à son crédit (solde négatif). Un paiement pour tout l’agent solde les dépôts les plus anciens.'));
}

/* Comptes existants qu'on peut rattacher (agents sans caissier, ou caissiers d'autres agents). */
function poolOf(exceptId) {
  const pool = [];
  S.A.forEach(x => { if (x.off || x.id === exceptId) return; if (!(x.cash && x.cash.length)) pool.push({ k: 'a:' + x.id, l: x.n, src: x }); else x.cash.forEach(c => pool.push({ k: 'c:' + x.id + ':' + c, l: c + ' (' + x.n + ')', src: x, c: c })); });
  return pool;
}
const poolChips = (pool, picks) => h('div', { class: 'chips' }, pool.map(pk => h('button', { class: 'chip', 'aria-pressed': 'false', onclick: e => { const on = !picks.has(pk.k); if (on) picks.add(pk.k); else picks.delete(pk.k); e.currentTarget.setAttribute('aria-pressed', String(on)); } }, pk.l)));
const poolMoves = (pool, picks, toId) => pool.filter(pk => picks.has(pk.k)).map(pk => pk.c ? { src: pk.src, toId: toId, to: '', c: pk.c, cashOnly: true, manual: true } : { src: pk.src, toId: toId, to: '', c: pk.src.n, manual: true });

export function sheetAgentEdit(id) {
  S.sheetAgent = null;
  const a = id ? S.agents[id] : { lim: S.cfg.defLim || 500000, days: S.cfg.defDays || 3, rd: 5, rw: 2, mine: 20, mode: 'deduct' };
  const sel = (i, v, opts) => h('select', { id: i }, opts.map(([k, l]) => h('option', { value: k, selected: String(v == null ? '' : v) === String(k) }, l)));
  const picks = new Set(), pool = poolOf(id);
  sheet(id ? 'Modifier ' + a.n : 'Nouvel agent', h('div', { class: 'form' },
    F('Nom de l’agent', inp('aN', a.n)),
    h('div', { class: 'two' }, F('Ville', inp('aCity', a.city)), F('Téléphone', inp('aTel', a.tel, { inputmode: 'tel' }))),
    h('div', { class: 'two' }, F('Adresse (tournée)', inp('aAdr', a.adr || '', { placeholder: 'ex. Cité 500 logts, Bab Ezzouar' })), F('Position GPS ou lien Google Maps', inp('aGeo', a.geo || '', { placeholder: 'ex. 36.72, 3.18' }))),
    h('div', { class: 'two' }, F('Compte principal', sel('aNm', a.nm ? 1 : 0, [[0, 'Actif'], [1, 'Supprimé']])), F('Son nom (facultatif)', inp('aMn', a.mn || '', { placeholder: 'ex. Samcash' }))),
    F('Caissiers : noms séparés par des virgules', inp('aCash', (a.cash || []).join(', '), { placeholder: 'zr, Majid, Milano' })),
    pool.length ? h('div', { class: 'form' }, h('span', { class: 'hint' }, 'Ou choisissez parmi les comptes existants. Ils seront rattachés à cet agent avec leurs dépôts.'), poolChips(pool, picks)) : null,
    h('h3', null, 'Crédit'),
    h('div', { class: 'two' }, F('Limite de dette', inp('aLim', a.lim, { inputmode: 'text' })), F('Alerte sans paiement (jours)', inp('aDays', a.days, { type: 'number', min: 1 }))),
    h('div', { class: 'two' }, F('Jour de règlement', sel('aJour', a.jour, [['', 'Aucun']].concat(JOURS.map((j, i) => [i, j])))), F('Dépassement de limite', sel('aOvr', a.ovr ? 1 : 0, [[0, 'Bloqué'], [1, 'Autorisé']]))),
    h('div', { class: 'two' }, F('Objectif de dépôts du mois (DA, facultatif)', inp('aObj', a.obj || '', { inputmode: 'text', placeholder: 'ex. 3000000' })), F('Bonus si atteint (DA)', inp('aBonus', a.bonus || '', { inputmode: 'text' }))),
    h('h3', null, 'Commission mensuelle'),
    h('div', { class: 'two' }, F('Taux sur dépôts (%)', inp('aRd', a.rd, { type: 'number', step: '0.1' })), F('Taux sur retraits (%)', inp('aRw', a.rw, { type: 'number', step: '0.1' }))),
    h('div', { class: 'two' }, F('Ma part (%)', inp('aMine', a.mine, { type: 'number' })), F('Part de l’agent (%)', inp('aHis', a.his, { type: 'number', placeholder: 'le reste' }))),
    F('Règlement de sa part', sel('aMode', a.mode, [['deduct', 'Déduite de sa dette'], ['cash', 'Payée en espèces']])),
    h('p', { class: 'hint' }, 'Exemple : ma part 10 %, sa part 20 %, le reste (70 %) revient à ses caissiers.'),
    h('h3', null, id ? 'Recaler la dette' : 'Solde de départ'),
    F(id ? 'Dette réelle à partir de maintenant (vide = ne rien changer ; −385000 si c’est vous qui lui devez)' : 'Dette actuelle (solde de départ)', inp('aOpen', '', { placeholder: id ? '' : '0', inputmode: 'text' })),
    id ? F('État', sel('aOff', a.off ? 1 : 0, [[0, 'Actif'], [1, 'Désactivé']])) : null,
    id && !a.off ? F('Rattacher comme caissier d’un autre agent', sel('aTo', '', [['', 'Non, garder séparé']].concat(S.A.filter(x => !x.off && x.id !== id).map(x => [x.id, x.n])))) : null,
    h('button', { class: 'btn p', onclick: () => {
      const n = val('aN'); if (!n) return toast('Indiquez le nom de l’agent.');
      const lim = C.parseAmt(val('aLim') || '0').v;
      const doc = Object.assign({}, a, { n: n, city: val('aCity'), tel: val('aTel'), adr: val('aAdr'), geo: val('aGeo'), cash: val('aCash').split(',').map(s => s.trim()).filter(Boolean),
        lim: isFinite(lim) ? lim : 0, days: +val('aDays') || 3, jour: val('aJour'), ovr: +val('aOvr') ? 1 : 0,
        rd: +val('aRd') || 0, rw: +val('aRw') || 0, mine: +val('aMine') || 0, mode: val('aMode') });
      if (val('aHis') !== '') doc.his = +val('aHis'); else delete doc.his;
      const obj = C.parseAmt(val('aObj') || '0').v, bonus = C.parseAmt(val('aBonus') || '0').v;
      if (obj > 0) doc.obj = obj; else delete doc.obj; if (bonus > 0) doc.bonus = bonus; else delete doc.bonus;
      doc.nm = +val('aNm') ? 1 : 0; doc.mn = doc.nm || val('aMn') === MAIN ? '' : val('aMn');
      if (id) doc.off = +val('aOff') ? 1 : 0;
      const oRaw0 = val('aOpen').trim(), oNeg = /^[-−]/.test(oRaw0), oRaw = oRaw0.replace(/^[-−]\s*/, ''), o = (oNeg ? -1 : 1) * C.parseAmt(oRaw || '0').v;
      if (id ? oRaw !== '' && isFinite(o) : o > 0) { doc.open = o; doc.openT = Date.now(); }
      delete doc.id; delete doc.c;
      const nid = id || uid();
      put('agents', nid, doc, 'Agent enregistré');
      const moves = poolMoves(pool, picks, nid);
      if (moves.length) after(() => { derive(); applyRegroup(moves); });
      const to = id ? val('aTo') : '';
      if (to) { after(() => { derive(); applyRegroup([{ src: findA(id), toId: to, to: '', c: n, manual: true }]); }); return close(); }
      id ? sheetAgent(id) : close();
    } }, 'Enregistrer'),
    id ? h('button', { class: 'btn d', onclick: () => {
      const ag = findA(id), nOps = S.D.filter(x => x.a === id).length + S.P.filter(x => x.a === id).length;
      ask('Supprimer l’agent « ' + a.n + ' » ? Sa dette de ' + fmt(ag ? ag.c.debt : 0) + ' et ses ' + nOps + ' opération(s) ne seront plus comptées nulle part. Cette action ne s’annule pas depuis l’application.', 'Supprimer l’agent',
        () => { const doc = Object.assign({}, S.agents[id], { del: 1, off: 1, ep: {} }); delete doc.id; delete doc.c; put('agents', id, doc, 'Agent supprimé'); }, () => sheetAgentEdit(id));
    } }, 'Supprimer cet agent') : null));
}

/* Relevé à envoyer à l'agent (texte Telegram ou image). */
export function sheetStatement(id) {
  S.sheetAgent = null;
  const a = findA(id); if (!a) return;
  let days = 7;
  const box = h('div', { class: 'form' });
  function data() {
    const from = Date.now() - days * DAY, ls = a.c.lines.filter(l => !l.x && l.t >= from && l.kind !== 'open');
    const before = a.c.lines.filter(l => l.t < from).pop();
    return { ls: ls, start: before ? before.bal : (a.c.lines[0] && a.c.lines[0].kind === 'open' && a.c.lines[0].t >= from ? a.c.lines[0].m : 0), dep: sum(ls.filter(l => l.kind === 'dep')), paid: sum(ls.filter(l => l.k === 'p')), from: from };
  }
  function text(d) {
    return ['Relevé ' + a.n, 'Du ' + fD(d.from) + ' au ' + fD(Date.now()), 'Reste au début : ' + fmt(d.start)]
      .concat(d.ls.map(l => fD(l.t) + ' ' + (l.kind === 'dep' ? 'Dépôt' + (l.c ? ' ' + l.c : '') : KIND[l.k] + (l.c ? ' ' + l.c : '')) + ' ' + (l.e > 0 ? '+' : '−') + num(Math.abs(l.m))))
      .concat(['Total dépôts : ' + fmt(d.dep), 'Total versé : ' + fmt(d.paid)])
      .concat(Object.keys(a.c.byCash).length > 1 || (a.cash && a.cash.length) ? Object.keys(a.c.byCash).sort((x, y) => a.c.byCash[y] - a.c.byCash[x]).map(k => k + ' rst ' + num(a.c.byCash[k])) : [])
      .concat([a.c.debt < 0 ? 'JE VOUS DOIS : ' + fmt(-a.c.debt) : 'RESTE : ' + fmt(a.c.debt)]).join('\n');
  }
  function draw() {
    const d = data();
    setKids(box, chipRow([[1, 'Aujourd’hui'], [7, '7 jours'], [30, '30 jours'], [90, '90 jours']], days, n => { days = n; draw(); }),
      h('textarea', { class: 'in n', rows: 12, readonly: true, style: 'font-size:13px' }, text(d)),
      h('div', { class: 'acts' }, h('button', { class: 'btn p', onclick: () => copy(text(d)) }, icon('copy'), 'Copier pour Telegram'), h('button', { class: 'btn', onclick: () => image(d) }, 'Image du relevé'), h('button', { class: 'btn', onclick: () => sheetAgent(id) }, 'Retour')));
  }
  function image(d) {
    const rows = d.ls.slice(-40), W = 720, H = 250 + rows.length * 34, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const grad = g.createLinearGradient(0, 0, W, 0); grad.addColorStop(0, '#3d63f5'); grad.addColorStop(1, '#7a4dff'); g.fillStyle = grad; g.fillRect(0, 0, W, 10);
    g.fillStyle = '#0d1530'; g.font = '700 30px Sora, sans-serif'; g.fillText('Relevé ' + a.n, 32, 62);
    g.font = '500 18px Manrope, sans-serif'; g.fillStyle = '#67708f'; g.fillText('Du ' + fD(d.from) + ' au ' + fD(Date.now()) + ' · reste au début ' + fmt(d.start), 32, 94);
    let y = 138; g.font = '500 17px Manrope, sans-serif';
    rows.forEach(l => {
      g.fillStyle = '#67708f'; g.textAlign = 'left'; g.fillText(fD(l.t), 32, y); g.fillStyle = '#0d1530'; g.fillText((l.kind === 'dep' ? 'Dépôt' + (l.c ? ' ' + l.c : '') : KIND[l.k]).slice(0, 26), 110, y);
      g.textAlign = 'right'; g.fillStyle = l.e > 0 ? '#e5484d' : '#0e9f6e'; g.fillText((l.e > 0 ? '+' : '−') + num(Math.abs(l.m)), 520, y); g.fillStyle = '#67708f'; g.fillText(num(l.bal), W - 32, y);
      g.strokeStyle = '#e1e6f2'; g.beginPath(); g.moveTo(32, y + 11); g.lineTo(W - 32, y + 11); g.stroke(); y += 34;
    });
    g.textAlign = 'left'; g.fillStyle = '#67708f'; g.font = '500 18px Manrope, sans-serif'; g.fillText('Dépôts ' + fmt(d.dep) + ' · Versé ' + fmt(d.paid), 32, y + 22);
    g.fillStyle = '#0d1530'; g.font = '700 32px Sora, sans-serif'; g.fillText(a.c.debt < 0 ? 'JE VOUS DOIS ' + fmt(-a.c.debt) : 'RESTE ' + fmt(a.c.debt), 32, y + 72);
    cv.toBlob(b => saveFile('releve-' + a.n.replace(/[^\w-]+/g, '_') + '.png', b, () => {
      sheet('Image du relevé', h('p', { class: 'hint' }, 'Appuyez longuement sur l’image pour l’enregistrer ou la partager.'), h('img', { src: cv.toDataURL('image/png'), style: 'max-width:100%;border:1px solid var(--line);border-radius:14px', alt: 'Relevé de ' + a.n }), h('button', { class: 'btn', onclick: () => sheetStatement(id) }, 'Retour'));
    }), 'image/png');
  }
  sheet('Relevé ' + a.n, box); draw();
}

/* ---------- Caissiers : renommer, limite, solde de départ, déplacer, retirer, ajouter ---------- */
export function renameCash(id, from, to) {
  const src = S.agents[id], doc = Object.assign({}, src), dep = {}, pay = {};
  doc.cash = (doc.cash || []).map(x => x === from ? to : x).filter((x, i, arr) => x && arr.indexOf(x) === i);
  doc.ep = Object.assign({}, doc.ep); for (const k in doc.ep) if (doc.ep[k] === from) doc.ep[k] = to;
  doc.cl = Object.assign({}, doc.cl); if (from in doc.cl) { if (to && doc.cl[from]) doc.cl[to] = doc.cl[from]; delete doc.cl[from]; }
  doc.ctok = Object.assign({}, doc.ctok); if (from in doc.ctok) { if (to) doc.ctok[to] = doc.ctok[from]; delete doc.ctok[from]; }
  S.D.forEach(x => { if (x.a === id && x.c === from) (dep[x.day] = dep[x.day] || {})[x.id] = { c: to }; });
  S.P.forEach(x => { if (x.a === id && x.c === from) (pay[x.day] = pay[x.day] || {})[x.id] = { c: to }; });
  put('agents', id, doc);
  mergeDays('dep', dep); mergeDays('pay', pay);
  done(to ? 'Caissier renommé' : 'Caissier retiré');
}

export function sheetCashier(id, name) {
  S.sheetAgent = null; const a = findA(id); if (!a) return close();
  const back = () => sheetAgent(id), n = S.D.filter(d => !d.x && d.a === id && d.c === name).length, others = S.A.filter(x => !x.off && x.id !== id);
  const setLim = all => {
    const raw = val('cLim'), v = raw === '' ? 0 : C.parseAmt(raw).v; if (!isFinite(v) || v < 0) return toast('Montant invalide.');
    const doc = Object.assign({}, S.agents[id]); doc.cl = Object.assign({}, doc.cl); (all ? (a.cash || []) : [name]).forEach(k => { if (v) doc.cl[k] = v; else delete doc.cl[k]; });
    put('agents', id, doc, v ? 'Limite fixée à ' + fmt(v) + (all ? ' pour tous les caissiers de ' + a.n : ' pour ' + name) : 'Limite retirée'); back();
  };
  sheet('Caissier ' + name, h('p', { class: 'hint' }, 'Caissier de ' + a.n + ' · ' + n + ' dépôt(s) · reste ' + fmt(a.c.byCash[name] || 0)),
    h('div', { class: 'form' }, F('Nom du caissier', inp('cN', name)),
      h('button', { class: 'btn p', onclick: () => {
        const nn = val('cN'); if (!nn) return toast('Indiquez un nom.'); if (nn === name) return back();
        if ((a.cash || []).some(x => x !== name && nk(x) === nk(nn))) return toast('Ce caissier existe déjà chez ' + a.n + '.'); renameCash(id, name, nn); back();
      } }, 'Enregistrer le nom'),
      h('h3', null, 'Limite de crédit'),
      F('Limite de ce caissier' + (cLim(a, name) ? '' : ' (aucune pour l’instant)'), inp('cLim', cLim(a, name) || '', { inputmode: 'text', placeholder: 'ex. 20m ou 200000 · 0 = sans limite' })),
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => setLim(false) }, 'Enregistrer sa limite'), (a.cash || []).length > 1 ? h('button', { class: 'btn', onclick: () => setLim(true) }, 'Appliquer à tous les caissiers de ' + a.n) : null),
      h('h3', null, 'Solde de départ'),
      F('Reste réel de ce caissier aujourd’hui (actuellement ' + num(a.c.byCash[name] || 0) + ')', inp('cOpen', '', { inputmode: 'text', placeholder: 'ex. 9m ou 90000' })),
      h('button', { class: 'btn', onclick: () => {
        const raw = val('cOpen'); if (raw === '') return toast('Indiquez le montant.'); const v = C.parseAmt(raw).v; if (!isFinite(v) || v < 0) return toast('Montant invalide.');
        const diff = v - (a.c.byCash[name] || 0); if (!diff) { toast('Le reste est déjà à ce montant.'); return back(); }
        const now = Date.now(); merge('pay', C.dayKey(now), { o: { [uid()]: { k: 'r', a: id, c: name, m: diff, t: now, n: 'Solde de départ de ' + name + ' fixé à ' + num(v) } } }, 'Solde de ' + name + ' fixé à ' + fmt(v)); back();
      } }, 'Fixer son solde de départ'),
      h('h3', null, 'Lien de relevé'),
      X.cloud ? h('button', { class: 'btn', onclick: () => cashierLink(id, name, () => sheetCashier(id, name)) }, (S.agents[id].ctok || {})[name] ? 'Voir son lien de relevé' : 'Créer son lien de relevé') : h('p', { class: 'hint' }, 'Disponible avec la base en ligne.'),
      h('h3', null, 'Autres actions'),
      others.length ? F('Déplacer vers un autre agent', h('select', { id: 'cTo' }, [h('option', { value: '' }, 'Garder chez ' + a.n)].concat(others.map(x => h('option', { value: x.id }, x.n))))) : null,
      others.length ? h('button', { class: 'btn', onclick: () => { const to = val('cTo'); if (!to) return toast('Choisissez l’agent de destination.'); applyRegroup([{ src: a, toId: to, to: '', c: name, cashOnly: true, manual: true }]); back(); } }, 'Déplacer avec ses dépôts') : null,
      h('button', { class: 'btn d', onclick: () => ask('Retirer « ' + name + ' » de ' + a.n + ' ?' + (n ? ' Ses ' + n + ' dépôt(s) restent dans la dette de ' + a.n + ', sans caissier.' : ''), 'Retirer le caissier', () => renameCash(id, name, ''), back) }, 'Retirer ce caissier'),
      h('button', { class: 'btn', onclick: back }, 'Retour')));
}

export function sheetMainName(id) {
  S.sheetAgent = null; const a = findA(id); if (!a) return close(); const back = () => sheetAgent(id);
  const saveN = v => {
    if (v && (a.cash || []).some(x => nk(x) === nk(v))) return toast('Un caissier de ' + a.n + ' porte déjà ce nom.');
    put('agents', id, Object.assign({}, S.agents[id], { mn: v === MAIN ? '' : v }), v ? 'Compte principal renommé' : 'Nom d’origine rétabli'); back();
  };
  const deps = S.D.filter(d => !d.x && d.a === id && !d.c), cash = a.cash || [], need = cash.length && deps.length;
  sheet('Compte principal de ' + a.n, h('p', { class: 'hint' }, 'Ce compte reçoit les dépôts faits à ' + a.n + ' sans caissier. Son nom s’affiche dans la fiche, la saisie et la vue « Par caissier ».'),
    h('div', { class: 'form' }, F('Nom du compte principal', inp('mN', a.mn || '', { placeholder: 'ex. Samcash' })),
      h('button', { class: 'btn p', onclick: () => saveN(val('mN')) }, 'Enregistrer le nom'),
      a.mn ? h('button', { class: 'btn', onclick: () => saveN('') }, 'Remettre « Compte principal »') : null,
      X.cloud && !a.nm ? h('button', { class: 'btn', onclick: () => cashierLink(id, MAIN, () => sheetMainName(id)) }, (S.agents[id].ctok || {})[MAIN] ? 'Voir le lien de relevé de ce compte' : 'Créer un lien de relevé pour ce compte') : null,
      h('h3', null, 'Supprimer le compte principal'),
      h('p', { class: 'hint' }, !cash.length ? 'La ligne « Compte principal » disparaît de la fiche. La dette de ' + a.n + ' ne change pas.' : need ? deps.length + ' dépôt(s) pour ' + fmt(sum(deps)) + ' sont sur ce compte. Choisissez le caissier qui les reprend : la dette totale de ' + a.n + ' ne change pas.' : 'Chaque dépôt devra ensuite être saisi pour un caissier.'),
      need ? F('Caissier qui reprend ses dépôts', h('select', { id: 'mTo' }, [h('option', { value: '' }, 'Choisir…')].concat(cash.map(x => h('option', { value: x }, x))))) : null,
      h('button', { class: 'btn d', onclick: () => {
        const to = need ? val('mTo') : ''; if (need && !to) return toast('Choisissez le caissier.');
        ask('Supprimer le compte principal de ' + a.n + ' ?' + (need ? ' Ses ' + deps.length + ' dépôt(s) passent à ' + to + '.' : ''), 'Supprimer le compte principal', () => {
          if (need) { const by = {}; deps.forEach(d => { (by[d.day] = by[d.day] || {})[d.id] = { c: to }; }); mergeDays('dep', by); }
          put('agents', id, Object.assign({}, S.agents[id], { nm: 1, mn: '' }), 'Compte principal supprimé');
        }, back);
      } }, 'Supprimer le compte principal'),
      h('button', { class: 'btn', onclick: back }, 'Retour')));
}

export function sheetCashierAdd(id) {
  S.sheetAgent = null; const a = findA(id); if (!a) return close();
  const back = () => sheetAgent(id), picks = new Set(), pool = poolOf(id);
  sheet('Ajouter un caissier à ' + a.n, h('div', { class: 'form' }, F('Nouveau caissier : tapez son nom', inp('cNew', '', { placeholder: 'Nom du caissier' })),
    pool.length ? h('span', { class: 'hint' }, 'Ou choisissez des comptes existants. Ils seront rattachés à ' + a.n + ' avec leurs dépôts.') : null,
    pool.length ? poolChips(pool, picks) : null,
    h('button', { class: 'btn p', onclick: () => {
      const nn = val('cNew'), moves = poolMoves(pool, picks, id);
      if (!nn && !moves.length) return toast('Tapez un nom ou choisissez un compte.');
      if (nn) {
        if ((a.cash || []).some(x => nk(x) === nk(nn))) return toast('Ce caissier existe déjà chez ' + a.n + '.');
        const doc = Object.assign({}, S.agents[id]); doc.cash = (doc.cash || []).concat([nn]); put('agents', id, doc, 'Caissier ajouté');
      }
      if (moves.length) after(() => { derive(); applyRegroup(moves); });
      back();
    } }, 'Ajouter'), h('button', { class: 'btn', onclick: back }, 'Retour')));
}
