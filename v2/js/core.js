/* Mobcash — règles de calcul (fonctions pures, testées hors page) */
(function (root) {
  const DAY = 86400000;

  /* "5m" = 5 millions de centimes = 50 000 DA. Nombre nu < 1000 = en m. */
  function parseAmt(s) {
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

  function dayKey(t) {
    const d = new Date(t);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function monthKey(t) { return dayKey(t).slice(0, 7); }

  function flat(coll) {
    const out = [];
    for (const d in coll || {}) {
      const o = (coll[d] && coll[d].o) || {};
      for (const id in o) if (o[id] && typeof o[id] === 'object') out.push(Object.assign({}, o[id], { id: id, day: d }));
    }
    return out.sort((a, b) => (a.t || 0) - (b.t || 0));
  }

  /* Effet d'une ligne sur la dette de l'agent (positif = la dette monte). */
  function effect(op) {
    if (op.x) return 0;
    if (op.kind === 'dep') return +op.m;
    if (op.k === 'p' || op.k === 'w' || op.k === 'c' || op.k === 'd') return -op.m;   /* d : somme que je dois à l'agent */
    if (op.k === 'r' || op.k === 'o') return +op.m;   /* o : somme que j'ai payée à l'agent */
    return 0;
  }

  /* Reste par caissier à partir des lignes (triées par date) d'un relevé. */
  function cashSplit(lines) {
    const MAIN = 'Compte principal', GEN = 'Non réparti', deb = [], own = {}, owe = {}; let gen = 0;
    lines.forEach(l => { if (l.x) return;
      if (l.e > 0) deb.push({ m: l.e, b: l.kind === 'dep' ? (l.c || MAIN) : (l.c || GEN) });
      else if (l.e < 0) { if ((l.k === 'p' || l.k === 'r') && l.c) own[l.c] = (own[l.c] || 0) - l.e; else if (l.k === 'd' && l.c) owe[l.c] = (owe[l.c] || 0) - l.e; else gen -= l.e; } });
    for (const k in own) { let r = own[k]; deb.forEach(d => { if (r <= 0 || d.b !== k) return; const u = Math.min(r, d.m); d.m -= u; r -= u; }); gen += r; }
    /* « Je lui dois » saisi pour un caissier : solde ses dépôts, le surplus reste à son crédit (solde négatif). */
    for (const k in owe) { let r = owe[k]; deb.forEach(d => { if (r <= 0 || d.b !== k) return; const u = Math.min(r, d.m); d.m -= u; r -= u; }); owe[k] = r; }
    deb.forEach(d => { if (gen <= 0) return; const u = Math.min(gen, d.m); d.m -= u; gen -= u; });
    const byCash = {}; deb.forEach(d => { if (d.m > 0) byCash[d.b] = (byCash[d.b] || 0) + d.m; });
    for (const k in owe) if (owe[k] > 0) byCash[k] = (byCash[k] || 0) - owe[k];
    return byCash;
  }

  /* Relevé complet d'un agent : solde courant, retard, ancienneté de la dette. */
  function calcAgent(agent, deps, pays, now) {
    const from = agent.openT || 0;
    const lines = [];
    if (agent.open) lines.push({ kind: 'open', t: from, m: +agent.open, id: 'open' });
    deps.forEach(d => { if (d.a === agent.id && d.t >= from) lines.push(Object.assign({ kind: 'dep' }, d)); });
    pays.forEach(p => { if (p.a === agent.id && p.t >= from) lines.push(Object.assign({ kind: 'pay' }, p)); });
    lines.sort((a, b) => a.t - b.t || (a.kind === 'open' ? -1 : 0));
    let bal = 0, dep = 0, paid = 0, lastPay = 0, credits = 0;
    const debits = [];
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
  function commission(agent, dep, wd, override) {
    const rd = agent.rd == null ? 5 : +agent.rd, rw = agent.rw == null ? 2 : +agent.rw;
    const com = override != null && override !== '' ? +override : Math.round(dep * rd / 100 + wd * rw / 100);
    const minePct = agent.mine == null ? 20 : +agent.mine;
    const mine = Math.round(com * minePct / 100);
    const hisPct = agent.his == null ? 100 - minePct : +agent.his;
    const his = Math.round(com * hisPct / 100);
    return { com: com, mine: mine, side: com - mine, his: his, cashiers: com - mine - his };
  }

  /* Caisse (espèces), solde management attendu, bénéfice. */
  function treasury(cfg, deps, pays, own, range) {
    const cT = cfg.cashT || 0, mT = cfg.masterT || 0;
    let cash = +cfg.cashOpen || 0, master = +cfg.masterOpen || 0;
    const pr = { com: 0, fx: 0, sal: 0, frais: 0, perso: 0 }, held = {};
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
        const cost = o.usdt * o.buy, cr = o.usdt * o.cr;
        if (o.t >= cT) cash -= cost;
        if (o.t >= mT) master += cr;
        if (inR(o.t)) pr.fx += cr - cost;
      }
      if (o.k === 'e') {
        if (o.t >= cT) cash -= o.m;
        if (inR(o.t)) pr[o.cat === 'sal' ? 'sal' : o.cat === 'perso' ? 'perso' : 'frais'] += o.m;
      }
      if (o.k === 'm') {
        if (o.t >= mT) master += o.com;
        if (o.mode === 'cash' && o.t >= cT) cash -= o.side;
        if (inR(o.t)) pr.com += o.mine;
      }
    });
    pr.net = pr.com + pr.fx - pr.sal - pr.frais;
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
  function amt(n, u) { return parseAmt(n + (u || '')); }
  function parseLine(s) {
    s = String(s).trim().replace(/\s+/g, ' ');
    let m;
    if ((m = s.match(RX.pay))) { const a = amt(m[1], m[2]); return { kind: 'pay', m: a.v, assumed: a.assumed }; }
    if ((m = s.match(RX.reste))) { const a = amt(m[1], m[2]); return { kind: 'reste', m: a.v, assumed: a.assumed }; }
    if ((m = s.match(RX.cst))) { const a = amt(m[2], m[3]); return { kind: 'cst', m: a.v, c: m[1].trim(), assumed: a.assumed }; }
    if ((m = s.match(RX.dep))) { const a = amt(m[1], m[2]); if (m[3].length <= 30 && (!a.assumed || m[3].trim().split(' ').length <= 2)) return { kind: 'dep', m: a.v, c: m[3].trim(), assumed: a.assumed }; }
    if ((m = s.match(RX.depSolo))) { const a = amt(m[1], m[2]); return { kind: 'dep', m: a.v, c: '', assumed: false }; }
    return null;
  }
  function msgText(t) {
    if (typeof t === 'string') return t;
    if (Array.isArray(t)) return t.map(x => typeof x === 'string' ? x : (x && x.text) || '').join('');
    return '';
  }
  function parseTelegram(json) {
    const chat = json.messages ? json : (json.chats && json.chats.list && json.chats.list[0]) || {};
    const out = [];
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
  function planImport(lines, useOpening) {
    let start = 0, open = 0, openT = 0;
    if (useOpening) {
      const i = lines.findIndex(l => l.kind === 'reste');
      if (i >= 0) { start = i + 1; open = lines[i].m; openT = lines[i].t; }
    }
    let bal = open;
    const rows = [];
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
  function parseCsv(text) {
    text = String(text).replace(/^﻿/, '');
    const rows = []; let row = [], cur = '', q = false;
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
  function eposParts(s) { const n = eposName(s), i = n.indexOf(' - '); return i >= 0 ? { city: n.slice(0, i).trim(), short: n.slice(i + 3).trim() } : { city: '', short: n }; }
  function csvKind(rows) {
    const hd = (rows[0] || []).join(';').toLowerCase();
    if (hd.indexOf('epos to which') >= 0) return 'history';
    if (hd.indexOf('nom epos') >= 0 && hd.indexOf('total credited') >= 0) return 'profit';
    return null;
  }
  function parseHistory(rows) {
    return rows.slice(1).filter(r => r.length >= 3 && /^\d{4}-\d\d-\d\d/.test(r[0])).map(r => {
      const m = Math.round(dec(r[2])), key = eposKey(r[1]);
      return { t: Date.parse(r[0].trim().replace(' ', 'T')), epos: eposName(r[1]), key: key, m: m, mg: 'm' + r[0].replace(/\D/g, '') + key.slice(0, 14) + m };
    }).filter(r => isFinite(r.t) && r.m > 0).sort((a, b) => a.t - b.t);
  }
  function parseProfit(rows) {
    const hd = rows[0].map(x => x.trim().toLowerCase()), col = n => hd.indexOf(n);
    const cN = col('numéro epos'), cD = col('date'), cE = col('nom epos'), cDep = col('dépôts'), cW = col('retraits'), cT = col('au total'), cX = col('excluded'), cC = col('total credited');
    let from = '', to = ''; const list = [];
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
  function lev(a, b) { const d = []; for (let i = 0; i <= a.length; i++) { d[i] = [i]; } for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length]; }
  const nk = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
  /* Propose l'agent ou le caissier qui correspond à un compte du site. */
  function suggest(epos, agents) {
    const sh = nk(eposParts(epos).short); let best = null, bs = 0;
    const score = n => { n = nk(n); if (!n || !sh) return 0; if (n === sh) return 4; if (n.length >= 2 && (sh.indexOf(n) === 0 || (n.indexOf(sh) === 0 && sh.length >= 3))) return n.length >= 4 ? 3 : 2; if (Math.min(n.length, sh.length) >= 5 && lev(n, sh) <= 2) return 1; return 0; };
    agents.forEach(a => {
      if (a.off) return;
      (a.cash || []).forEach(c => { const sc = score(c); if (sc > bs) { bs = sc; best = { a: a.id, c: c }; } });
      const sa = score(a.n); if (sa > bs || (sa === bs && sa > 0 && best && best.c)) { bs = sa; best = { a: a.id, c: '' }; }
    });
    return best;
  }
  /* Rapproche les dépôts du site avec les saisies de l'application. */
  function reconcile(rows, deps, map, from) {
    const H12 = 12 * 3600000, linked = new Set(deps.filter(d => d.mg).map(d => d.mg));
    const cand = deps.filter(d => !d.x && !d.mg), used = new Set();
    const out = { skip: 0, ign: 0, match: [], miss: [], extra: [], n: 0 };
    let last = 0;
    rows.forEach(r => {
      if (r.t < from) return;
      out.n++; last = Math.max(last, r.t);
      if (linked.has(r.mg)) { out.skip++; return; }
      const tg = map[r.key];
      if (!tg) { out.ign++; return; }
      /* même dépôt déjà importé sous un autre intitulé de compte : même agent, même montant, même seconde */
      if (deps.some(d => !d.x && d.mg && d.a === tg.a && d.m === r.m && Math.abs(d.t - r.t) < 2000)) { out.skip++; return; }
      let best = null, bd = H12 + 1;
      cand.forEach(d => { if (used.has(d.id) || d.a !== tg.a || d.m !== r.m) return; if (d.c && tg.c && nk(d.c) !== nk(tg.c)) return; const dt = Math.abs(d.t - r.t); if (dt < bd) { bd = dt; best = d; } });
      if (best) { used.add(best.id); out.match.push({ row: r, dep: best, a: tg.a, c: tg.c }); }
      else out.miss.push({ row: r, a: tg.a, c: tg.c, on: true });
    });
    cand.forEach(d => { if (!used.has(d.id) && !d.imp && d.t >= from && d.t <= last) out.extra.push(d); });
    return out;
  }

  const api = { DAY, parseAmt, dayKey, monthKey, flat, effect, calcAgent, cashSplit, commission, treasury, parseLine, parseTelegram, planImport, parseCsv, csvKind, parseHistory, parseProfit, eposName, eposKey, eposParts, suggest, reconcile, lev };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);

