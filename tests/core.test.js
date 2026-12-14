const test = require('node:test');
const assert = require('node:assert/strict');
const C = require(process.env.MOBCASH_CORE || '../v2/js/core.js');

const DAY = C.DAY;
const NOW = Date.UTC(2026, 11, 10, 12);

test('parseAmt: units, bare numbers and separators', () => {
  assert.deepEqual(C.parseAmt('5m'), { v: 50000, assumed: false });
  assert.deepEqual(C.parseAmt('2,5 m'), { v: 25000, assumed: false });
  assert.deepEqual(C.parseAmt('12 000 da'), { v: 12000, assumed: false });
  assert.deepEqual(C.parseAmt('1.500.000'), { v: 1500000, assumed: false });
  assert.deepEqual(C.parseAmt('7'), { v: 70000, assumed: true }); // bare < 1000 is read as millions of centimes
  assert.deepEqual(C.parseAmt(1234.6), { v: 1235, assumed: false });
  assert.ok(Number.isNaN(C.parseAmt('abc').v));
});

test('effect: sign of each line on the agent debt', () => {
  assert.equal(C.effect({ kind: 'dep', m: 100 }), 100);
  assert.equal(C.effect({ k: 'p', m: 100 }), -100);
  assert.equal(C.effect({ k: 'd', m: 100 }), -100);
  assert.equal(C.effect({ k: 'o', m: 100 }), 100);
  assert.equal(C.effect({ kind: 'dep', m: 100, x: 1 }), 0); // cancelled line
});

test('calcAgent: balance, ageing buckets, late and over-limit flags', () => {
  const agent = { id: 'A', lim: 50000, days: 3 };
  const deps = [
    { id: 'd1', a: 'A', t: NOW - 10 * DAY, m: 30000 },
    { id: 'd2', a: 'A', t: NOW - 5 * DAY, m: 20000 },
    { id: 'd3', a: 'A', t: NOW - 1 * DAY, m: 15000 },
    { id: 'dx', a: 'B', t: NOW - 1 * DAY, m: 99999 }
  ];
  const pays = [{ id: 'p1', a: 'A', t: NOW - 4 * DAY, k: 'p', m: 10000 }];
  const r = C.calcAgent(agent, deps, pays, NOW);
  assert.equal(r.debt, 55000);
  assert.equal(r.dep, 65000);
  assert.equal(r.paid, 10000);
  // the payment clears the oldest deposit first
  assert.deepEqual(r.age, { a: 15000, b: 20000, c: 20000 });
  assert.equal(r.oldest, NOW - 10 * DAY);
  assert.equal(r.since, 4);
  assert.equal(r.late, true);
  assert.equal(r.over, true);
  assert.equal(r.pct, 1.1);
});

test('calcAgent: opening balance and lines before openT are ignored', () => {
  const agent = { id: 'A', open: 5000, openT: NOW - 2 * DAY };
  const deps = [{ id: 'old', a: 'A', t: NOW - 3 * DAY, m: 1000 }, { id: 'n', a: 'A', t: NOW - DAY, m: 2000 }];
  const r = C.calcAgent(agent, deps, [], NOW);
  assert.equal(r.debt, 7000);
  assert.equal(r.lines[0].kind, 'open');
  assert.equal(r.late, false); // default 3 days, oldest is 2 days
});

test('cashSplit: a cashier payment clears that cashier first, the rest goes to the oldest', () => {
  const lines = [
    { kind: 'dep', e: 1000, c: 'Ali' },
    { kind: 'dep', e: 2000, c: 'Sam' },
    { kind: 'pay', k: 'p', e: -1500, c: 'Sam' },
    { kind: 'pay', k: 'p', e: -400 }
  ];
  assert.deepEqual(C.cashSplit(lines), { Ali: 600, Sam: 500 });
});

test('commission: default rates and splits', () => {
  const r = C.commission({}, 1000000, 500000);
  assert.deepEqual(r, { com: 60000, mine: 12000, side: 48000, his: 48000, cashiers: 0 });
  const o = C.commission({ mine: 30, his: 50 }, 0, 0, '10000');
  assert.deepEqual(o, { com: 10000, mine: 3000, side: 7000, his: 5000, cashiers: 2000 });
});

test('treasury: cash box, master balance and profit', () => {
  const cfg = { cashOpen: 100000, masterOpen: 500000 };
  const deps = [{ m: 50000, t: 1 }, { m: 999, t: 1, x: 1 }];
  const pays = [
    { k: 'p', m: 30000, t: 2 },
    { k: 'p', m: 7000, t: 2, col: 'Ali' },
    { k: 'w', m: 5000, t: 3 }
  ];
  const own = [
    { k: 'h', col: 'Ali', m: 4000, t: 4 },
    { k: 't', usdt: 100, buy: 250, cr: 260, t: 5 },
    { k: 'e', cat: 'sal', m: 1000, t: 6 },
    { k: 'm', com: 2000, side: 1500, mine: 500, mode: 'cash', t: 7 }
  ];
  const r = C.treasury(cfg, deps, pays, own);
  assert.equal(r.cash, 100000 + 30000 - 5000 + 4000 - 25000 - 1000 - 1500);
  assert.equal(r.master, 500000 - 50000 + 26000 + 2000);
  assert.deepEqual(r.held, { Ali: 3000 });
  assert.deepEqual(r.profit, { com: 500, fx: 1000, sal: 1000, frais: 0, perso: 0, veh: 0, net: 500 });
});

test('parseLine: Telegram message formats', () => {
  assert.deepEqual(C.parseLine('versé 5m'), { kind: 'pay', m: 50000, assumed: false });
  assert.deepEqual(C.parseLine('Reste: 12m'), { kind: 'reste', m: 120000, assumed: false });
  assert.deepEqual(C.parseLine('Karim rst 3m'), { kind: 'cst', m: 30000, c: 'Karim', assumed: false });
  assert.deepEqual(C.parseLine('2m Karim'), { kind: 'dep', m: 20000, c: 'Karim', assumed: false });
  assert.deepEqual(C.parseLine('4m'), { kind: 'dep', m: 40000, c: '', assumed: false });
  assert.equal(C.parseLine('bonjour'), null);
});

test('parseTelegram + planImport: opening from first Reste, then checks', () => {
  const json = { name: 'Agent X', messages: [
    { type: 'message', date_unixtime: '1000', from: 'X', text: 'reste 10m' },
    { type: 'message', date_unixtime: '1001', from: 'X', text: [{ text: '2m Karim' }, '\nversé 5m'] },
    { type: 'message', date_unixtime: '1002', from: 'X', text: 'reste 7m', reactions: [] },
    { type: 'message', date_unixtime: '1003', from: 'X', text: 'salut' },
    { type: 'service', date_unixtime: '1004' }
  ] };
  const p = C.parseTelegram(json);
  assert.equal(p.name, 'Agent X');
  assert.equal(p.lines.length, 4);
  assert.equal(p.skipped, 1);
  const plan = C.planImport(p.lines, true);
  assert.equal(plan.open, 100000);
  assert.equal(plan.end, 70000);
  assert.equal(plan.rows[2].ok, true);
});

test('parseCsv: semicolons, quotes, BOM and CRLF', () => {
  const rows = C.parseCsv('﻿a;"b;c";"say ""hi"""\r\n1;2;3\r\n');
  assert.deepEqual(rows, [['a', 'b;c', 'say "hi"'], ['1', '2', '3']]);
});

test('management CSV: kind detection, history and profit parsing', () => {
  const hist = C.parseCsv('Date;EPOS to which;Amount\n2026-12-01 10:00:00;Oran - Karim (DZD);1 500,00\n2026-12-01 11:00:00;Oran - Karim (DZD);0\n');
  assert.equal(C.csvKind(hist), 'history');
  const h = C.parseHistory(hist);
  assert.equal(h.length, 1);
  assert.equal(h[0].m, 1500);
  assert.equal(h[0].epos, 'Oran - Karim');
  assert.equal(h[0].key, 'orankarim');

  const prof = C.parseCsv('Numéro EPOS;Date;Nom EPOS;Dépôts;Retraits;Au total;Excluded;Total credited\n' +
    '1;2026-11-01;Oran - Karim;;;;;\n1;2026-11-30;Oran - Karim;;;;;\n' +
    '1;Total by cashdesk;Oran - Karim (DZD);1000;200;800;50;\n');
  assert.equal(C.csvKind(prof), 'profit');
  const p = C.parseProfit(prof);
  assert.equal(p.label, '2026-11');
  assert.equal(p.full, true);
  assert.deepEqual(p.list[0], { num: '1', epos: 'Oran - Karim', key: 'orankarim', dep: 1000, wd: 200, total: 800, excl: 50, credited: 850 });
});

test('suggest + reconcile: match site deposits to app entries', () => {
  const agents = [{ id: 'A', n: 'Karim', cash: [] }, { id: 'B', n: 'Nadia', cash: ['Samir'] }];
  assert.deepEqual(C.suggest('Oran - Karim', agents), { a: 'A', c: '' });
  assert.deepEqual(C.suggest('Oran - Samir', agents), { a: 'B', c: 'Samir' });
  assert.equal(C.suggest('Oran - Zzz', agents), null);

  const T = NOW;
  const rows = [
    { t: T, key: 'k', m: 1000, mg: 'm1' },
    { t: T + 1000, key: 'k', m: 2000, mg: 'm2' },
    { t: T + 2000, key: 'unknown', m: 3000, mg: 'm3' }
  ];
  const deps = [{ id: 'd1', a: 'A', t: T + 3600000, m: 1000 }, { id: 'd2', a: 'A', t: T + 500, m: 500 }];
  const r = C.reconcile(rows, deps, { k: { a: 'A', c: '' } }, 0);
  assert.equal(r.match.length, 1);
  assert.equal(r.match[0].dep.id, 'd1');
  assert.equal(r.miss.length, 1);
  assert.equal(r.ign, 1);
  assert.deepEqual(r.extra.map(d => d.id), ['d2']);
});

test('cashSplit: « Je lui dois » for a cashier settles that cashier first, surplus stays negative', () => {
  const t = NOW - 5 * DAY;
  const lines = [
    { kind: 'dep', c: 'Kamel', m: 230000, e: 230000, t: t },
    { kind: 'dep', c: 'Zr', m: 50000, e: 50000, t: t + 1 },
    { k: 'd', c: 'Kamel', m: 250000, e: -250000, t: t + 2 }
  ];
  const by = C.cashSplit(lines);
  assert.equal(by.Kamel, -20000);
  assert.equal(by.Zr, 50000);
});

test('cashSplit: a cashier who pays more than his deposits keeps a negative balance', () => {
  const lines = [
    { kind: 'dep', e: 300000, c: 'fawzi' },
    { kind: 'pay', k: 'p', e: -300000, c: 'flashbet' },
    { kind: 'pay', k: 'p', e: -50000, c: 'fawzi' }
  ];
  assert.deepEqual(C.cashSplit(lines), { fawzi: 250000, flashbet: -300000 });
});
