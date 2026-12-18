/* Mobcash v3 — règles de calcul (fonctions pures).
   Portage TypeScript fidèle de v2/js/core.js : mêmes résultats, vérifiés par les mêmes tests
   (tests/core.test.js et tests/features.test.js lancés sur ce fichier, voir app-v3/scripts/test-core.mjs).
   Les objets gardent la forme v2 (a, c, m, t, k, x...) ; src/lib/donnees.ts convertit les lignes v3. */
/* eslint-disable */

export type Ligne = Record<string, any>;
export type Agent = Record<string, any>;

const DAY = 86400000;

/* "5m" = 5 millions de centimes = 50 000 DA. Nombre nu < 1000 = en m. */
function parseAmt(s: any) {
  if (typeof s === 'number') return { v: Math.round(s), assumed: false };
  s = String(s || '').trim().toLowerCase().replace(/ | /g, ' ');
  const m = s.match(/^(\d[\d\s.,]*)\s*(m|millions?|da|dzd|dinars?)?$/);
  if (!m) return { v: NaN, assumed: false };
  let raw = m[1].replace(/\s/g, '');
  const unit = (m[2] || '')[0] || '';
  let n;
  if (/^\d+[.,]\d{1,2}$/.test(raw)) n = parseFloat(raw.replace(',', '.'));
  else n = parseFloat(raw.replace(/[.,]/g, ''));
  if (!isFinite(n)) return { v: NaN, assumed: false };
  if (unit === 'm') return { v: Math.round(n * 10000), assumed: false };
  if (unit === 'd') return { v: Math.round(n), assumed: false };
  if (n < 1000) return { v: Math.round(n * 10000), assumed: true };
  return { v: Math.round(n), assumed: false };
}

function dayKey(t: any) {
  const d = new Date(t);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function monthKey(t: any) { return dayKey(t).slice(0, 7); }

function flat(coll: any) {
  const out: any[] = [];
  for (const d in coll || {}) {
    const o = (coll[d] && coll[d].o) || {};
    for (const id in o) if (o[id] && typeof o[id] === 'object') out.push(Object.assign({}, o[id], { id: id, day: d }));
  }
  return out.sort((a, b) => (a.t || 0) - (b.t || 0));
}

/* Effet d'une ligne sur la dette de l'agent (positif = la dette monte). */
function effect(op: any) {
  if (op.x) return 0;
  if (op.kind === 'dep') return +op.m;
  if (op.k === 'p' || op.k === 'w' || op.k === 'c' || op.k === 'd') return -op.m;   /* d : somme que je dois à l'agent */
  if (op.k === 'r' || op.k === 'o') return +op.m;   /* o : somme que j'ai payée à l'agent */
  return 0;
}

/* Reste par caissier à partir des lignes (triées par date) d'un relevé. */
function cashSplit(lines: any) {
  const MAIN = 'Compte principal', GEN = 'Non réparti', deb: any[] = [], own: any = {}, owe: any = {}; let gen = 0;
  lines.forEach(l => { if (l.x) return;
    if (l.e > 0) deb.push({ m: l.e, b: l.kind === 'dep' ? (l.c || MAIN) : (l.c || GEN) });
    else if (l.e < 0) { if ((l.k === 'p' || l.k === 'r') && l.c) own[l.c] = (own[l.c] || 0) - l.e; else if (l.k === 'd' && l.c) owe[l.c] = (owe[l.c] || 0) - l.e; else gen -= l.e; } });
  /* Paiement, correction ou « Je lui dois » saisi pour un caissier : solde d'abord ses dépôts,
     le surplus reste à son crédit (solde négatif) et ne touche pas les autres caissiers. */
  for (const k in own) owe[k] = (owe[k] || 0) + own[k];
  for (const k in owe) { let r = owe[k]; deb.forEach(d => { if (r <= 0 || d.b !== k) return; const u = Math.min(r, d.m); d.m -= u; r -= u; }); owe[k] = r; }
  deb.forEach(d => { if (gen <= 0) return; const u = Math.min(gen, d.m); d.m -= u; gen -= u; });
  const byCash: any = {}; deb.forEach(d => { if (d.m > 0) byCash[d.b] = (byCash[d.b] || 0) + d.m; });
  for (const k in owe) if (owe[k] > 0) byCash[k] = (byCash[k] || 0) - owe[k];
  return byCash;
}

/* Relevé complet d'un agent : solde courant, retard, ancienneté de la dette. */
function calcAgent(agent: any, deps: any, pays: any, now: any) {
  const from = agent.openT || 0;
  const lines: any[] = [];
  if (agent.open) lines.push({ kind: 'open', t: from, m: +agent.open, id: 'open' });
  deps.forEach(d => { if (d.a === agent.id && d.t >= from) lines.push(Object.assign({ kind: 'dep' }, d)); });
  pays.forEach(p => { if (p.a === agent.id && p.t >= from) lines.push(Object.assign({ kind: 'pay' }, p)); });
  lines.sort((a, b) => a.t - b.t || (a.kind === 'open' ? -1 : 0));
  let bal = 0, dep = 0, paid = 0, lastPay = 0, credits = 0;
  const debits: any[] = [];
  lines.forEach(l => {
    const e = l.kind === 'open' ? l.m : effect(l);
    bal += e; l.bal = bal; l.e = e;
    if (l.x) return;
    if (l.kind === 'dep') dep += l.m;
    if (l.k === 'p') { paid += l.m; lastPay = Math.max(lastPay, l.t); }
    if (e > 0) debits.push({ t: l.t, m: e }); else credits += -e;
  });
  const b = { a: 0, b: 0, c: 0 };
  let oldest = 0;
  debits.forEach(d => {
    const use = Math.min(credits, d.m); credits -= use;
    const rest = d.m - use;
    if (rest <= 0) return;
    if (!oldest) oldest = d.t;
    const age = (now - d.t) / DAY;
    if (age <= 3) b.a += rest; else if (age <= 7) b.b += rest; else b.c += rest;
  });
  /* Reste par caissier : un paiement attribué à un caissier solde d'abord ses dépôts ;
     les paiements non attribués soldent les lignes les plus anciennes, tous caissiers confondus. */
  const byCash = cashSplit(lines);
  const lim = +agent.lim || 0, days = +agent.days || 3;
  const since = bal > 0 ? Math.floor((now - (lastPay || oldest || now)) / DAY) : 0;
  return {
    debt: bal, dep: dep, paid: paid, lastPay: lastPay, oldest: oldest, age: b, lines: lines,
    byCash: byCash, since: since, late: bal > 0 && since >= days, over: lim > 0 && bal > lim,
    pct: lim > 0 ? bal / lim : 0
  };
}

/* Commission mensuelle d'un agent. */
function commission(agent: any, dep: any, wd: any, override: any) {
  const rd = agent.rd == null ? 5 : +agent.rd, rw = agent.rw == null ? 2 : +agent.rw;
  const com = override != null && override !== '' ? +override : Math.round(dep * rd / 100 + wd * rw / 100);
  const minePct = agent.mine == null ? 20 : +agent.mine;
  const mine = Math.round(com * minePct / 100);
  const hisPct = agent.his == null ? 100 - minePct : +agent.his;
  const his = Math.round(com * hisPct / 100);
  return { com: com, mine: mine, side: com - mine, his: his, cashiers: com - mine - his };
}

/* Caisse (espèces), solde management attendu, bénéfice. */
function treasury(cfg: any, deps: any, pays: any, own: any, range: any) {
  const cT = cfg.cashT || 0, mT = cfg.masterT || 0;
  let cash = +cfg.cashOpen || 0, master = +cfg.masterOpen || 0;
  const pr: any = { com: 0, fx: 0, sal: 0, frais: 0, veh: 0, perso: 0 }, held: any = {};
  const inR = t => !range || (t >= range[0] && t < range[1]);
  deps.forEach(d => { if (!d.x && !d.imp && d.t >= mT) master -= d.m; });
  pays.forEach(p => {
    if (p.x || p.imp) return;
    if (p.k === 'p' && p.col) { held[p.col] = (held[p.col] || 0) + p.m; return; }
    if (p.t < cT) return;
    if (p.k === 'p') cash += p.m;
    if (p.k === 'w' || p.k === 'o') cash -= p.m;
  });
  own.forEach(o => {
    if (o.x) return;
    if (o.k === 'h') { held[o.col] = (held[o.col] || 0) - o.m; if (o.t >= cT) cash += o.m; }
    if (o.k === 't') {
      /* fee : frais de la recharge (LASLOBIT, MoneyGo…) payés en plus de l'achat des USDT. */
      const cost = o.usdt * o.buy + (+o.fee || 0), cr = o.usdt * o.cr;
      if (o.t >= cT) cash -= cost;
      if (o.t >= mT) master += cr;
      if (inR(o.t)) pr.fx += cr - cost;
    }
    if (o.k === 'e') {
      /* Dépense payée par un encaisseur avec l'argent ramassé (ex. carburant) : sort de ses espèces, pas de la caisse. */
      if (o.col) held[o.col] = (held[o.col] || 0) - o.m;
      else if (o.t >= cT) cash -= o.m;
      if (inR(o.t)) pr[o.cat === 'sal' ? 'sal' : o.cat === 'perso' ? 'perso' : o.cat === 'veh' ? 'veh' : 'frais'] += o.m;
    }
    if (o.k === 'm') {
      if (o.t >= mT) master += o.com;
      if (o.mode === 'cash' && o.t >= cT) cash -= o.side;
      if (inR(o.t)) pr.com += o.mine;
    }
  });
  pr.net = pr.com + pr.fx - pr.sal - pr.frais - pr.veh;
  return { cash: cash, master: master, profit: pr, held: held };
}

/* ---------- Import Telegram (export JSON de Telegram Desktop) ---------- */
const NUM = '(\\d[\\d\\s.,]*?)\\s*(m|da|dzd)?';
const RX = {
  pay: new RegExp('^(?:vers[eé]r?|versement|pay[eé]r?|re[cç]u)\\s*:?\\s*' + NUM + '$', 'i'),
  reste: new RegExp('^(?:reste|rst)\\s*:?\\s*' + NUM + '$', 'i'),
  cst: new RegExp('^(.+?)\\s+(?:rst|reste)\\s*:?\\s*' + NUM + '$', 'i'),
  dep: new RegExp('^' + NUM + '\\s+([^\\d].*)$', 'i'),
  depSolo: new RegExp('^(\\d[\\d\\s.,]*?)\\s*(m)$', 'i')
};
function amt(n: any, u: any) { return parseAmt(n + (u || '')); }
function parseLine(s: any) {
  s = String(s).trim().replace(/\s+/g, ' ');
  let m;
  if ((m = s.match(RX.pay))) { const a = amt(m[1], m[2]); return { kind: 'pay', m: a.v, assumed: a.assumed }; }
  if ((m = s.match(RX.reste))) { const a = amt(m[1], m[2]); return { kind: 'reste', m: a.v, assumed: a.assumed }; }
  if ((m = s.match(RX.cst))) { const a = amt(m[2], m[3]); return { kind: 'cst', m: a.v, c: m[1].trim(), assumed: a.assumed }; }
  if ((m = s.match(RX.dep))) { const a = amt(m[1], m[2]); if (m[3].length <= 30 && (!a.assumed || m[3].trim().split(' ').length <= 2)) return { kind: 'dep', m: a.v, c: m[3].trim(), assumed: a.assumed }; }
  if ((m = s.match(RX.depSolo))) { const a = amt(m[1], m[2]); return { kind: 'dep', m: a.v, c: '', assumed: false }; }
  return null;
}
function msgText(t: any) {
  if (typeof t === 'string') return t;
  if (Array.isArray(t)) return t.map(x => typeof x === 'string' ? x : (x && x.text) || '').join('');
  return '';
}
function parseTelegram(json: any) {
  const chat = json.messages ? json : (json.chats && json.chats.list && json.chats.list[0]) || {};
  const out: any[] = [];
  let skipped = 0;
  (chat.messages || []).forEach(msg => {
    if (msg.type !== 'message') return;
    const t = msg.date_unixtime ? +msg.date_unixtime * 1000 : Date.parse(msg.date);
    const hasReact = 'reactions' in msg;
    msgText(msg.text).split(/\n+/).forEach((line, i) => {
      if (!line.trim()) return;
      const p = parseLine(line);
      if (!p || !isFinite(p.m)) { skipped++; return; }
      out.push(Object.assign(p, { t: t + i, from: msg.from || '', raw: line.trim(), reacted: hasReact ? (msg.reactions || []).length > 0 : null }));
    });
  });
  out.sort((a, b) => a.t - b.t);
  return { name: chat.name || '', lines: out, skipped: skipped };
}
/* Prépare l'import : solde de départ = premier « Reste », puis contrôle des suivants. */
function planImport(lines: any, useOpening: any) {
  let start = 0, open = 0, openT = 0;
  if (useOpening) {
    const i = lines.findIndex(l => l.kind === 'reste');
    if (i >= 0) { start = i + 1; open = lines[i].m; openT = lines[i].t; }
  }
  let bal = open;
  const rows: any[] = [];
  for (let i = start; i < lines.length; i++) {
    const l = Object.assign({}, lines[i]);
    if (l.kind === 'dep') { l.on = l.reacted !== false; if (l.on) bal += l.m; }
    else if (l.kind === 'pay') { l.on = true; bal -= l.m; }
    else if (l.kind === 'reste') { l.calc = bal; l.ok = bal === l.m; }
    l.bal = bal;
    rows.push(l);
  }
  return { open: open, openT: openT, rows: rows, end: bal };
}


/* ---------- Import du site management (exports CSV) ---------- */
function parseCsv(text: any) {
  text = String(text).replace(/^﻿/, '');
  const rows: any[] = []; let row: any[] = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ';') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
const dec = s => parseFloat(String(s == null ? '' : s).replace(/\s/g, '').replace(',', '.')) || 0;
const eposName = s => String(s || '').replace(/\s*\([A-Z]{3,5}\)\s*$/, '').trim();
const eposKey = s => eposName(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
function eposParts(s: any) { const n = eposName(s), i = n.indexOf(' - '); return i >= 0 ? { city: n.slice(0, i).trim(), short: n.slice(i + 3).trim() } : { city: '', short: n }; }
function csvKind(rows: any) {
  const hd = (rows[0] || []).join(';').toLowerCase();
  if (hd.indexOf('epos to which') >= 0) return 'history';
  if (hd.indexOf('nom epos') >= 0 && hd.indexOf('total credited') >= 0) return 'profit';
  return null;
}
function parseHistory(rows: any) {
  return rows.slice(1).filter(r => r.length >= 3 && /^\d{4}-\d\d-\d\d/.test(r[0])).map(r => {
    const m = Math.round(dec(r[2])), key = eposKey(r[1]);
    return { t: Date.parse(r[0].trim().replace(' ', 'T')), epos: eposName(r[1]), key: key, m: m, mg: 'm' + r[0].replace(/\D/g, '') + key.slice(0, 14) + m };
  }).filter(r => isFinite(r.t) && r.m > 0).sort((a, b) => a.t - b.t);
}
function parseProfit(rows: any) {
  const hd = rows[0].map(x => x.trim().toLowerCase()), col = n => hd.indexOf(n);
  const cN = col('numéro epos'), cD = col('date'), cE = col('nom epos'), cDep = col('dépôts'), cW = col('retraits'), cT = col('au total'), cX = col('excluded'), cC = col('total credited');
  let from = '', to = ''; const list: any[] = [];
  rows.slice(1).forEach(r => {
    const d = (r[cD] || '').trim();
    if (/^\d{4}-\d\d-\d\d$/.test(d)) { if (!from || d < from) from = d; if (!to || d > to) to = d; return; }
    if (d !== 'Total by cashdesk') return;
    const total = dec(r[cT]), excl = dec(r[cX]);
    list.push({ num: (r[cN] || '').trim(), epos: eposName(r[cE]), key: eposKey(r[cE]), dep: dec(r[cDep]), wd: dec(r[cW]), total: total, excl: excl, credited: r[cC] !== '' && r[cC] != null ? dec(r[cC]) : total + excl });
  });
  let label = from + '→' + to;
  if (from && to && from.slice(0, 7) === to.slice(0, 7) && from.slice(8) === '01') { const d = new Date(+to.slice(0, 4), +to.slice(5, 7), 0).getDate(); if (+to.slice(8) === d) label = from.slice(0, 7); }
  return { from: from, to: to, label: label, full: label.length === 7, list: list };
}
function lev(a: any, b: any) { const d: any[] = []; for (let i = 0; i <= a.length; i++) { d[i] = [i]; } for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length]; }
const nk = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
/* Propose l'agent ou le caissier qui correspond à un compte du site. */
function suggest(epos: any, agents: any) {
  const sh = nk(eposParts(epos).short); let best: any = null, bs = 0;
  const score = n => { n = nk(n); if (!n || !sh) return 0; if (n === sh) return 4; if (n.length >= 2 && (sh.indexOf(n) === 0 || (n.indexOf(sh) === 0 && sh.length >= 3))) return n.length >= 4 ? 3 : 2; if (Math.min(n.length, sh.length) >= 5 && lev(n, sh) <= 2) return 1; return 0; };
  agents.forEach(a => {
    if (a.off) return;
    (a.cash || []).forEach(c => { const sc = score(c); if (sc > bs) { bs = sc; best = { a: a.id, c: c }; } });
    const sa = score(a.n); if (sa > bs || (sa === bs && sa > 0 && best && best.c)) { bs = sa; best = { a: a.id, c: '' }; }
  });
  return best;
}
/* Rapproche les dépôts du site avec les saisies de l'application. */
function reconcile(rows: any, deps: any, map: any, from: any) {
  const H12 = 12 * 3600000, linked = new Set(deps.filter(d => d.mg).map(d => d.mg));
  const cand = deps.filter(d => !d.x && !d.mg), used = new Set();
  const out: any = { skip: 0, ign: 0, match: [], miss: [], extra: [], n: 0 };
  let last = 0;
  rows.forEach(r => {
    if (r.t < from) return;
    out.n++; last = Math.max(last, r.t);
    if (linked.has(r.mg)) { out.skip++; return; }
    const tg = map[r.key];
    if (!tg) { out.ign++; return; }
    /* même dépôt déjà importé sous un autre intitulé de compte : même agent, même montant, même seconde */
    if (deps.some(d => !d.x && d.mg && d.a === tg.a && d.m === r.m && Math.abs(d.t - r.t) < 2000)) { out.skip++; return; }
    let best: any = null, bd = H12 + 1;
    cand.forEach(d => { if (used.has(d.id) || d.a !== tg.a || d.m !== r.m) return; if (d.c && tg.c && nk(d.c) !== nk(tg.c)) return; const dt = Math.abs(d.t - r.t); if (dt < bd) { bd = dt; best = d; } });
    if (best) { used.add(best.id); out.match.push({ row: r, dep: best, a: tg.a, c: tg.c }); }
    else out.miss.push({ row: r, a: tg.a, c: tg.c, on: true });
  });
  cand.forEach(d => { if (!used.has(d.id) && !d.imp && d.t >= from && d.t <= last) out.extra.push(d); });
  return out;
}


/* ---------- Promesses de paiement ---------- */
/* p : { a, m, d: 'AAAA-MM-JJ', t: créée le, x }. Tenue si l'agent a versé au moins m entre t et la fin du jour d. */
function endOfDay(d: any) { const [y, m, j] = String(d).split('-').map(Number); return new Date(y, m - 1, j, 23, 59, 59, 999).getTime(); }
function promiseStatus(p: any, pays: any, now: any) {
  if (p.x) return { st: 'x', paid: 0 };
  const end = endOfDay(p.d);
  const paid = pays.reduce((s, o) => s + (!o.x && o.k === 'p' && o.a === p.a && o.t >= (p.t || 0) && o.t <= end ? +o.m : 0), 0);
  if (paid >= p.m) return { st: 'ok', paid: paid };
  if (now > end) return { st: 'ko', paid: paid };
  return { st: dayKey(now) === p.d ? 'today' : 'wait', paid: paid };
}

/* Solde d'un agent à une date (d'après ses lignes de relevé). */
function balAt(c: any, t: any) { let b = 0; for (const l of c.lines) { if (l.t > t) break; b = l.bal; } return b; }

/* ---------- Qui appeler aujourd'hui : score de risque 0 à 100 ---------- */
function riskRank(agents: any, promises: any, pays: any, now: any) {
  const out: any[] = [];
  agents.forEach(a => {
    const c = a.c; if (a.off || !c || c.debt <= 0) return;
    const why: any[] = []; let sc = 0;
    if (a.lim > 0) { const p = c.debt / a.lim; sc += 35 * Math.min(p, 1.5) / 1.5; if (p > 1) why.push(Math.round(p * 100) + ' % de la limite'); else if (p >= .8) why.push('proche de la limite (' + Math.round(p * 100) + ' %)'); }
    else sc += 10;
    const days = +a.days || 3;
    sc += 30 * Math.min(c.since / (days * 2), 1);
    if (c.since >= days) why.push(c.since + ' j sans paiement');
    const wk = balAt(c, now - 7 * DAY);
    if (c.debt > wk * 1.2 && c.debt - wk > 0) { sc += 10; why.push('dette en hausse sur 7 j (+' + Math.round(c.debt - wk).toLocaleString('fr-FR').replace(/\s/g, ' ') + ')'); }
    if (c.age && c.debt > 0 && c.age.c / c.debt > .3) { sc += 10; why.push(Math.round(c.age.c / c.debt * 100) + ' % de la dette a plus de 7 j'); }
    const mine = (promises || []).filter(p => p.a === a.id && !p.x).map(p => promiseStatus(p, pays, now).st);
    const ko = mine.filter(s => s === 'ko').length, today = mine.filter(s => s === 'today').length;
    if (ko) { sc += Math.min(ko, 2) * 7.5; why.push(ko + ' promesse(s) non tenue(s)'); }
    if (today) { sc += 5; why.push('a promis de payer aujourd’hui'); }
    const jr = a.jour != null && a.jour !== '' && +a.jour === new Date(now).getDay();
    if (jr) { sc += 5; why.push('jour de règlement'); }
    out.push({ a: a, score: Math.round(Math.min(sc, 100)), why: why, due: jr || today > 0 });
  });
  return out.sort((x, y) => y.score - x.score || y.a.c.debt - x.a.c.debt);
}

/* ---------- Tournée de ramassage ---------- */
/* Agents à visiter : dette > 0 et (jour de règlement, promesse du jour, retard, hors limite ou score >= min). */
function tourPlan(agents: any, promises: any, pays: any, now: any, min: any) {
  min = min == null ? 35 : +min;
  return riskRank(agents, promises, pays, now).filter(r => r.due || r.score >= min || r.a.c.late || r.a.c.over);
}
/* Coordonnées « 36.75, 3.06 » ou lien Google Maps (@lat,lng / q=lat,lng / ll=). */
function parseGeo(s: any) {
  s = String(s || '');
  const m = s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/[?&](?:q|ll|query|destination)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i) || s.match(/^\s*(-?\d{1,2}\.\d+)\s*[,;]\s*(-?\d{1,3}\.\d+)\s*$/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat: lat, lng: lng } : null;
}
function geoDist(p: any, q: any) {
  const R = 6371, r = Math.PI / 180, dLa = (q.lat - p.lat) * r, dLo = (q.lng - p.lng) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(p.lat * r) * Math.cos(q.lat * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
/* Ordre de passage : plus proche voisin depuis le départ pour les arrêts localisés, puis les autres groupés par ville. */
function routeOrder(stops: any, start: any) {
  const geo: any[] = [], rest: any[] = [];
  stops.forEach(s => { const g = parseGeo(s.geo); if (g) geo.push({ s: s, g: g }); else rest.push(s); });
  const out: any[] = []; let cur = parseGeo(start) || (geo[0] && geo[0].g), km = 0;
  while (geo.length) {
    let bi = 0, bd = Infinity;
    geo.forEach((x, i) => { const d = geoDist(cur, x.g); if (d < bd) { bd = d; bi = i; } });
    const x = geo.splice(bi, 1)[0]; km += bd; cur = x.g; out.push(x.s);
  }
  rest.sort((x, y) => String(x.city || '').localeCompare(String(y.city || '')));
  return { stops: out.concat(rest), km: Math.round(km), located: out.length };
}
/* Lien d'itinéraire Google Maps (10 points au plus : départ + étapes + arrivée). */
function mapsUrl(stops: any, start: any) {
  const loc = s => { const g = parseGeo(s.geo); return g ? g.lat + ',' + g.lng : [s.adr, s.city].filter(Boolean).join(', '); };
  const pts = stops.map(loc).filter(Boolean).slice(0, start ? 9 : 10);
  if (!pts.length) return '';
  const sg = parseGeo(start), st = sg ? sg.lat + ',' + sg.lng : String(start || '').trim();
  const dest = pts[pts.length - 1], way = pts.slice(0, -1);
  return 'https://www.google.com/maps/dir/?api=1' + (st ? '&origin=' + encodeURIComponent(st) : '') + '&destination=' + encodeURIComponent(dest) + (way.length ? '&waypoints=' + encodeURIComponent(way.join('|')) : '') + '&travelmode=driving';
}
/* Bilan d'un encaisseur sur [t0, t1) : ramassé, dépenses payées avec cet argent (carburant…), remis. */
function collectorDay(col: any, pays: any, own: any, t0: any, t1: any) {
  const k = String(col || '').trim().toLowerCase(), isC = x => String(x || '').trim().toLowerCase() === k, inT = t => t >= t0 && t < t1;
  const got = pays.filter(p => !p.x && !p.imp && p.k === 'p' && isC(p.col) && inT(p.t));
  const exp = own.filter(o => !o.x && o.k === 'e' && isC(o.col) && inT(o.t));
  const rem = own.filter(o => !o.x && o.k === 'h' && isC(o.col) && inT(o.t));
  const s = l => l.reduce((a, o) => a + +o.m, 0);
  return { got: s(got), n: got.length, agents: new Set(got.map(p => p.a)).size, exp: s(exp), rem: s(rem), lines: got };
}

/* ---------- Prévision des dépôts (besoin en solde management) ---------- */
/* Moyenne par jour de semaine sur les 4 dernières semaines complètes. */
function forecast(deps: any, now: any, horizon: any) {
  horizon = horizon || 3;
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0); const t0 = d0.getTime();
  const tot = [0, 0, 0, 0, 0, 0, 0];
  deps.forEach(d => { if (d.x || d.t >= t0 || d.t < t0 - 28 * DAY) return; tot[new Date(d.t).getDay()] += +d.m; });
  const avgW = tot.map(v => v / 4), avg = tot.reduce((s, v) => s + v, 0) / 28;
  const today = deps.reduce((s, d) => s + (!d.x && d.t >= t0 && d.t < t0 + DAY ? +d.m : 0), 0);
  const days: any[] = [];
  const restToday = Math.max(0, avgW[d0.getDay()] - today);
  days.push({ t: t0, need: restToday, today: true });
  for (let i = 1; i <= horizon; i++) { const t = t0 + i * DAY; days.push({ t: t, need: avgW[new Date(t).getDay()] }); }
  return { avg: avg, byWeekday: avgW, days: days, total: days.reduce((s, x) => s + x.need, 0) };
}

/* ---------- Rentabilité d'un agent ---------- */
/* Dette moyenne sur la période (intégrale du solde), commission « ma part » encaissée sur la période. */
function agentProfit(a: any, own: any, range: any, now: any) {
  const c = a.c, from = range[0], to = Math.min(range[1], now), span = Math.max(to - from, DAY);
  let area = 0, t = from, b = balAt(c, from);
  c.lines.forEach(l => { if (l.t <= from || l.t > to) return; area += Math.max(0, b) * (l.t - t); t = l.t; b = l.bal; });
  area += Math.max(0, b) * (to - t);
  const avgDebt = area / span;
  const mine = own.reduce((s, o) => s + (!o.x && o.k === 'm' && o.a === a.id && o.t >= range[0] && o.t < range[1] ? +o.mine : 0), 0);
  const monthly = avgDebt > 0 ? mine / avgDebt * (30 * DAY / span) : 0;
  return { avgDebt: avgDebt, mine: mine, monthly: monthly };
}

/* ---------- Limite suggérée ---------- */
/* 3 jours de dépôts moyens (30 derniers jours), ajustés selon la régularité des paiements. */
function suggestLimit(a: any, deps: any, pays: any, now: any) {
  const from = now - 30 * DAY;
  const dep = deps.reduce((s, d) => s + (!d.x && d.a === a.id && d.t >= from && d.t <= now ? +d.m : 0), 0);
  const pts = pays.filter(p => !p.x && p.k === 'p' && p.a === a.id && p.t >= from).map(p => p.t).sort((x, y) => x - y);
  let gap = 30; if (pts.length >= 2) gap = (pts[pts.length - 1] - pts[0]) / DAY / (pts.length - 1); else if (pts.length === 1) gap = 15;
  let f = 1, why = 'paiements réguliers';
  if (a.c && a.c.late) { f = .7; why = 'en retard en ce moment'; }
  else if (gap <= 2) { f = 1.25; why = 'paie en moyenne tous les ' + Math.max(1, Math.round(gap)) + ' j'; }
  else if (gap > 5) { f = .8; why = 'paie en moyenne tous les ' + Math.round(gap) + ' j'; }
  const base = dep / 30 * 3, lim = Math.round(base * f / 10000) * 10000;
  return { lim: lim, base: base, avgDay: dep / 30, gap: gap, why: why };
}

/* ---------- Opérations à vérifier (règles simples) ---------- */
function anomalies(deps: any, pays: any, agents: any, now: any, days: any) {
  days = days || 7; const from = now - days * DAY, out: any[] = [], name = id => (agents[id] && agents[id].n) || '?';
  const rec = deps.filter(d => !d.x && d.t >= from).sort((x, y) => x.t - y.t);
  /* même agent, même montant, moins de 10 minutes d'écart */
  for (let i = 1; i < rec.length; i++) for (let j = i - 1; j >= 0 && rec[i].t - rec[j].t < 600000; j--)
    if (rec[j].a === rec[i].a && rec[j].m === rec[i].m && (rec[j].c || '') === (rec[i].c || '')) { out.push({ lvl: 'bad', a: rec[i].a, t: rec[i].t, id: rec[i].id, txt: 'Doublon possible : ' + name(rec[i].a) + ', deux dépôts de ' + rec[i].m.toLocaleString('fr-FR').replace(/\s/g, ' ') + ' DA à moins de 10 min' }); break; }
  /* dépôts fractionnés : 3 dépôts ou plus en 2 heures pour un même agent */
  const seen: any = {};
  rec.forEach((d, i) => { const win = rec.filter(x => x.a === d.a && x.t >= d.t && x.t - d.t <= 7200000); const k = d.a + C0(d.t); if (win.length >= 3 && !seen[k]) { seen[k] = 1; out.push({ lvl: 'warn', a: d.a, t: d.t, txt: 'Dépôts fractionnés : ' + name(d.a) + ', ' + win.length + ' dépôts en 2 h (' + win.reduce((s, x) => s + x.m, 0).toLocaleString('fr-FR').replace(/\s/g, ' ') + ' DA)' }); } });
  /* heure inhabituelle (minuit à 6 h) */
  rec.forEach(d => { const h = new Date(d.t).getHours(); if (h < 6) out.push({ lvl: 'warn', a: d.a, t: d.t, id: d.id, txt: 'Dépôt à ' + h + ' h : ' + name(d.a) + ', ' + d.m.toLocaleString('fr-FR').replace(/\s/g, ' ') + ' DA' }); });
  /* annulations nombreuses par une même personne */
  const cx: any = {}; deps.concat(pays).forEach(o => { if (o.x && (o.xt || o.t) >= from) { const k = o.xb || '?'; cx[k] = (cx[k] || 0) + 1; } });
  Object.keys(cx).forEach(k => { if (cx[k] >= 4) out.push({ lvl: 'warn', t: now, txt: cx[k] + ' annulations en ' + days + ' j par ' + (k === 'o' ? 'l’administrateur' : k === 's' ? 'l’opérateur' : 'inconnu') }); });
  /* gros dépôt : plus de 3 fois le dépôt moyen de l'agent */
  const avg: any = {}, n: any = {}; deps.forEach(d => { if (d.x || d.t < now - 60 * DAY || d.t >= from) return; avg[d.a] = (avg[d.a] || 0) + d.m; n[d.a] = (n[d.a] || 0) + 1; });
  rec.forEach(d => { if (n[d.a] >= 5 && d.m > 3 * avg[d.a] / n[d.a]) out.push({ lvl: 'warn', a: d.a, t: d.t, id: d.id, txt: 'Dépôt inhabituel : ' + name(d.a) + ', ' + d.m.toLocaleString('fr-FR').replace(/\s/g, ' ') + ' DA (plus de 3 fois sa moyenne)' }); });
  return out.sort((x, y) => y.t - x.t);
}
const C0 = t => String(Math.floor(t / 7200000));

/* ---------- Objectif mensuel ---------- */
function targetProgress(a: any, deps: any, now: any) {
  const mk = monthKey(now), dep = deps.reduce((s, d) => s + (!d.x && d.a === a.id && monthKey(d.t) === mk ? +d.m : 0), 0);
  const obj = +a.obj || 0, d = new Date(now), dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return { obj: obj, dep: dep, pct: obj ? dep / obj : 0, pace: obj ? dep / obj / (d.getDate() / dim) : 0 };
}

/* ---------- Relevé public : reconstitue le solde à partir de la réponse de releve_public ---------- */
function publicStatement(r: any) {
  const add = r.openT >= r.since ? 0 : (+r.open || 0);
  let bal = add + (+r.prior.dep || 0) - (+r.prior.pay || 0) + (+r.prior.add || 0);
  const start = bal, lines: any[] = [];
  if (r.openT >= r.since && r.open) lines.push({ kind: 'open', t: r.openT, m: +r.open });
  (r.lines || []).forEach(l => lines.push(Object.assign({}, l)));
  lines.sort((a, b) => a.t - b.t);
  lines.forEach(l => { const e = l.kind === 'open' ? l.m : effect(l); l.e = e; bal += e; l.bal = bal; });
  return { start: start, lines: lines, debt: bal };
}

export { DAY, parseAmt, dayKey, monthKey, flat, effect, calcAgent, cashSplit, commission, treasury, parseLine, parseTelegram, planImport, parseCsv, csvKind, parseHistory, parseProfit, eposName, eposKey, eposParts, suggest, reconcile, lev, promiseStatus, endOfDay, balAt, riskRank, tourPlan, parseGeo, geoDist, routeOrder, mapsUrl, collectorDay, forecast, agentProfit, suggestLimit, anomalies, targetProgress, publicStatement };
