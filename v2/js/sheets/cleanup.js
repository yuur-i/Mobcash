/* Rangement des comptes : regrouper selon la liste des comptes du site, nettoyer les doublons. */
import { C, h, fmt, uid, sum, nk, card } from '../lib.js';
import { S, derive, blankAgent } from '../state.js';
import { sheet, close, toast } from '../ui.js';
import { merge, put, done, after, mergeDays } from '../store.js';

/* ---------- Regrouper des agents séparés sous un agent principal ---------- */
export function regroupPlan() {
  const plan = [], HINTS = S.HINTS;
  const nh = S.cfg.nh || {}, byCash = {}; for (const k in HINTS) if (HINTS[k][1]) byCash[nk(HINTS[k][1])] = HINTS[k];
  S.A.forEach(a => {
    if (a.off) return; const hnt = !nh[nk(a.n)] && HINTS[nk(a.n)]; if (hnt && nk(a.n) !== nk(hnt[0])) return plan.push({ src: a, to: hnt[0], c: hnt[1] });
    (a.cash || []).forEach(c => { const hc = !nh[nk(c)] && byCash[nk(c)]; if (hc && nk(hc[0]) !== nk(a.n)) plan.push({ src: a, to: hc[0], c: c, cashOnly: true }); });
  });
  return plan;
}

export function applyRegroup(plan) {
  const docs = {}, dep = {}, pay = {}, now = Date.now(), nh = {};
  plan.forEach(mv => { if (mv.manual) { nh[nk(mv.c)] = 1; if (!mv.cashOnly) nh[nk(mv.src.n)] = 1; } });
  plan.forEach(mv => {
    let id = mv.toId || Object.keys(docs).find(i => !docs[i].off && nk(docs[i].n) === nk(mv.to)) || (S.A.find(a => !a.off && a.id !== mv.src.id && nk(a.n) === nk(mv.to)) || {}).id, fresh = false;
    if (!id) { id = uid(); docs[id] = blankAgent(mv.to); fresh = true; }
    if (!docs[id]) { docs[id] = Object.assign({}, S.agents[id]); }
    if (mv.cashOnly) { /* un caissier change d'agent : ses dépôts suivent, les paiements restent sur l'ancien agent */
      const sd = docs[mv.src.id] = docs[mv.src.id] || Object.assign({}, S.agents[mv.src.id]), dd = docs[id];
      sd.cash = (sd.cash || []).filter(x => nk(x) !== nk(mv.c)); sd.ep = Object.assign({}, sd.ep); dd.ep = Object.assign({}, dd.ep); dd.cash = (dd.cash || []).slice();
      const nm = mv.as || dd.cash.find(x => nk(x) === nk(mv.c)) || mv.c;
      if (!dd.cash.includes(nm)) dd.cash.push(nm);
      sd.cl = Object.assign({}, sd.cl); dd.cl = Object.assign({}, dd.cl); for (const k in sd.cl) if (nk(k) === nk(mv.c)) { if (sd.cl[k]) dd.cl[nm] = sd.cl[k]; delete sd.cl[k]; }
      for (const k in sd.ep) if (nk(sd.ep[k]) === nk(mv.c)) { dd.ep[k] = nm; delete sd.ep[k]; }
      S.D.forEach(x => { if (x.a === mv.src.id && nk(x.c) === nk(mv.c)) (dep[x.day] = dep[x.day] || {})[x.id] = { a: id, c: nm }; });
      S.P.forEach(x => { if (x.a === mv.src.id && (x.k === 'p' || x.k === 'r') && x.c && nk(x.c) === nk(mv.c)) (pay[x.day] = pay[x.day] || {})[x.id] = { a: id, c: nm }; });
      return;
    }
    const d = docs[id], src = S.agents[mv.src.id]; d.ep = Object.assign({}, d.ep); d.cash = (d.cash || []).slice();
    let c = mv.c; if (c) { c = d.cash.find(x => nk(x) === nk(c)) || c; if (!d.cash.includes(c)) d.cash.push(c); }
    for (const k in (src.ep || {})) d.ep[k] = c;
    if (!c && (fresh || !d.city)) ['city', 'tel', 'lim', 'days', 'jour', 'rd', 'rw', 'mine', 'his', 'mode'].forEach(f => { if (src[f] != null && src[f] !== '') d[f] = src[f]; });
    if (src.open) (pay[C.dayKey(src.openT || now)] = pay[C.dayKey(src.openT || now)] || {})[uid()] = { k: 'r', a: id, m: +src.open, t: src.openT || now, n: 'Solde de départ de ' + src.n };
    S.D.forEach(x => { if (x.a === mv.src.id && (!src.openT || x.t >= src.openT)) (dep[x.day] = dep[x.day] || {})[x.id] = { a: id, c: x.c || c }; });
    S.P.forEach(x => { if (x.a === mv.src.id && (!src.openT || x.t >= src.openT)) (pay[x.day] = pay[x.day] || {})[x.id] = Object.assign({ a: id }, x.k === 'p' && c ? { c: c } : {}); });
    docs[mv.src.id] = Object.assign({}, src, { off: 1, ep: {}, moved: id });
  });
  Object.keys(docs).forEach(id => put('agents', id, docs[id]));
  mergeDays('dep', dep); mergeDays('pay', pay);
  if (Object.keys(nh).length) merge('own', 'cfg', { nh: nh });
  done(plan.length + ' compte(s) regroupé(s)');
}

export function sheetRegroup() {
  S.sheetAgent = null; const plan = regroupPlan();
  if (!plan.length) return toast('Rien à regrouper.');
  sheet('Regrouper selon votre liste', h('p', { class: 'hint' }, 'Chaque compte ci-dessous devient un caissier de son agent principal. Ses dépôts, ses paiements et sa dette passent sur l’agent principal ; l’ancienne fiche est désactivée. Rien n’est supprimé.'),
    card(null, h('div', { class: 'rows' }, plan.map(mv => h('div', { class: 'row' }, mv.cashOnly
      ? [h('div', { class: 'g' }, h('b', null, mv.c), h('small', null, 'caissier de ' + mv.src.n + ', passe à ' + mv.to + ' avec ses dépôts')), h('div', { class: 'v' }, fmt(sum(S.D.filter(x => !x.x && x.a === mv.src.id && nk(x.c) === nk(mv.c)))))]
      : [h('div', { class: 'g' }, h('b', null, mv.src.n), h('small', null, 'devient ' + (mv.c ? 'le caissier ' + mv.c + ' de ' + mv.to : 'le compte principal de ' + mv.to))), h('div', { class: 'v' }, fmt(mv.src.c.debt))])))),
    h('div', { class: 'acts' }, h('button', { class: 'btn p', onclick: () => { applyRegroup(plan); close(); } }, 'Regrouper ' + plan.length + ' compte(s)'), h('button', { class: 'btn', onclick: close }, 'Annuler')));
}

/* ---------- Doublons de caissiers ---------- */
const cKey = n => { const k = nk(n), hn = S.HINTS[k]; return hn && hn[1] ? nk(hn[1]) : k; };
function sameCash(x, y) {
  const a = cKey(x), b = cKey(y); if (!a || !b) return false; if (a === b) return true; const m = Math.min(a.length, b.length);
  return (m >= 4 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)) || (m >= 5 && C.lev(a, b) <= 1);
}
export function dupPlan() {
  const HINTS = S.HINTS, act = S.A.filter(a => !a.off), plan = [], nh = S.cfg.nh || {};
  const byName = {}; act.forEach(a => { (byName[nk(a.n)] = byName[nk(a.n)] || []).push(a); });
  const nDep = a => S.D.filter(d => d.a === a.id).length;
  for (const k in byName) if (k && byName[k].length > 1) { const l = byName[k].slice().sort((x, y) => nDep(y) - nDep(x) || Object.keys(y.ep || {}).length - Object.keys(x.ep || {}).length); l.slice(1).forEach(o => plan.push({ t: 'same', src: o, keep: l[0] })); }
  const tw = {}; let twins = 0; S.D.forEach(d => { if (d.x) return; const k = d.a + '|' + (d.c || '') + '|' + d.m + '|' + Math.round(d.t / 1000); if (tw[k]) twins++; else tw[k] = 1; });
  if (twins) plan.push({ t: 'twin', n: twins });
  const canon = {}; for (const k in HINTS) if (HINTS[k][1]) canon[nk(HINTS[k][1])] = HINTS[k][1];
  act.forEach(a => {
    const seen = []; (a.cash || []).forEach(c => {
      const k = seen.find(x => sameCash(x, c)); if (!k) return seen.push(c);
      const good = canon[cKey(c)], keep = [k, c].find(x => good && nk(x) === nk(good)) || (c.length > k.length ? c : k);
      plan.push({ t: 'in', a: a, keep: keep, drop: keep === k ? c : k }); seen[seen.indexOf(k)] = keep;
    });
  });
  act.forEach(x => { if (x.cash && x.cash.length) return; const host = act.find(y => y.id !== x.id && (y.cash || []).some(c => sameCash(c, x.n))); if (host) plan.push({ t: 'agent', src: x, host: host, c: host.cash.find(c => sameCash(c, x.n)) }); });
  const seen = [];
  act.forEach(a => (a.cash || []).forEach(c => {
    const o = seen.find(x => x.a.id !== a.id && sameCash(x.c, c)); if (!o) return seen.push({ a: a, c: c });
    const hk = Object.keys(HINTS).find(k => HINTS[k][1] && nk(HINTS[k][1]) === cKey(c)), own = hk && !nh[cKey(c)] ? nk(HINTS[hk][0]) : '';
    const vol = (ag, cn) => sum(S.D.filter(d => !d.x && d.a === ag.id && nk(d.c) === nk(cn)));
    const keepO = own ? nk(o.a.n) === own || nk(a.n) !== own : vol(o.a, o.c) >= vol(a, c);
    plan.push(keepO ? { t: 'two', from: a, c: c, to: o.a, as: o.c } : { t: 'two', from: o.a, c: o.c, to: a, as: c });
  }));
  return plan;
}

export function sheetDup() {
  S.sheetAgent = null; const plan = dupPlan();
  if (!plan.length) return toast('Aucun doublon.');
  const line = d => d.t === 'same' ? [d.src.n, 'fiche en double : réunie avec l’autre fiche ' + d.keep.n + ', les dépôts importés deux fois sont annulés']
    : d.t === 'twin' ? ['Dépôts en double', d.n + ' dépôt(s) identiques (même agent, même montant, même seconde) seront annulés']
    : d.t === 'in' ? [d.a.n, '« ' + d.drop + ' » est fusionné dans « ' + d.keep + ' »']
    : d.t === 'agent' ? [d.src.n, 'fiche séparée, fusionnée dans le caissier ' + d.c + ' de ' + d.host.n]
    : [d.c, 'présent chez ' + d.from.n + ' et ' + d.to.n + ' : gardé chez ' + d.to.n];
  sheet('Doublons', h('p', { class: 'hint' }, 'Le même agent ou le même caissier apparaît plusieurs fois. Le nettoyage garde une seule fiche et y réunit les dépôts. Un dépôt importé deux fois est annulé, donc la dette en double disparaît. Rien n’est effacé : les lignes annulées restent visibles, barrées.'),
    card(null, h('div', { class: 'rows' }, plan.map(d => { const l = line(d); return h('div', { class: 'row' }, h('div', { class: 'g' }, h('b', null, l[0]), h('small', null, l[1]))); }))),
    h('div', { class: 'acts' }, h('button', { class: 'btn p', onclick: () => { cleanDup(0); close(); } }, 'Nettoyer ' + plan.length + ' doublon(s)'), h('button', { class: 'btn', onclick: close }, 'Annuler')));
}

/* Par passes : d'abord les fiches et caissiers en double entre agents, puis les noms en double dans un même agent. */
function cleanDup(round) {
  derive(); const plan = dupPlan(); if (!plan.length || round > 8) return;
  const same = plan.filter(d => d.t === 'same'), now = Date.now();
  if (same.length) {
    const docs = {}, dep = {}, pay = {};
    same.forEach(d => {
      const id = d.keep.id, kd = docs[id] = docs[id] || Object.assign({}, S.agents[id]), src = S.agents[d.src.id];
      kd.ep = Object.assign({}, src.ep, kd.ep); kd.cash = Array.from(new Set((kd.cash || []).concat(src.cash || [])));
      S.D.forEach(x => { if (x.a === d.src.id) (dep[x.day] = dep[x.day] || {})[x.id] = { a: id }; });
      S.P.forEach(x => { if (x.a === d.src.id) (pay[x.day] = pay[x.day] || {})[x.id] = { a: id }; });
      docs[d.src.id] = Object.assign({}, src, { off: 1, ep: {}, moved: id });
    });
    Object.keys(docs).forEach(id => put('agents', id, docs[id]));
    mergeDays('dep', dep); mergeDays('pay', pay);
    return after(() => cleanDup(round + 1));
  }
  if (plan.length === 1 && plan[0].t === 'twin') {
    const seen = {}, dep = {}; let n = 0;
    S.D.slice().sort((x, y) => (y.mg ? 1 : 0) - (x.mg ? 1 : 0) || x.t - y.t).forEach(d => {
      if (d.x) return; const k = d.a + '|' + (d.c || '') + '|' + d.m + '|' + Math.round(d.t / 1000);
      if (seen[k]) { (dep[d.day] = dep[d.day] || {})[d.id] = { x: 1, xt: now, xb: 'o', n: 'Doublon annulé' }; n++; } else seen[k] = 1;
    });
    mergeDays('dep', dep);
    return done(n + ' dépôt(s) en double annulé(s)');
  }
  const moves = plan.filter(d => d.t === 'agent' || d.t === 'two').map(d => d.t === 'agent' ? { src: d.src, toId: d.host.id, to: '', c: d.c } : { src: d.from, toId: d.to.id, to: '', c: d.c, as: d.as, cashOnly: true });
  if (moves.length) { const used = {}, one = moves.filter(m => { const k = m.src.id + '>' + m.toId; if (used[m.src.id] && used[m.src.id] !== k) return false; used[m.src.id] = k; return true; }); applyRegroup(one); }
  else {
    const docs = {}, dep = {}, pay = {};
    plan.filter(d => d.t === 'in').forEach(d => {
      const id = d.a.id, doc = docs[id] = docs[id] || Object.assign({}, S.agents[id]);
      doc.cash = (doc.cash || []).filter(x => x !== d.drop); doc.ep = Object.assign({}, doc.ep); for (const k in doc.ep) if (doc.ep[k] === d.drop) doc.ep[k] = d.keep;
      S.D.forEach(x => { if (x.a === id && x.c === d.drop) (dep[x.day] = dep[x.day] || {})[x.id] = { c: d.keep }; });
      S.P.forEach(x => { if (x.a === id && x.c === d.drop) (pay[x.day] = pay[x.day] || {})[x.id] = { c: d.keep }; });
    });
    Object.keys(docs).forEach(id => put('agents', id, docs[id]));
    mergeDays('dep', dep); mergeDays('pay', pay);
    done('Doublons nettoyés');
  }
  after(() => cleanDup(round + 1));
}
