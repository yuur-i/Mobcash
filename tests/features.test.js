const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../v2/js/core.js');

process.env.TZ = process.env.TZ || 'UTC';
const DAY = C.DAY;
const NOW = new Date(2026, 11, 10, 12).getTime(); // jeudi 10/12/2026 12:00, heure locale
const dep = (a, m, t, extra) => Object.assign({ kind: 'dep', a, m, t, id: 'd' + t + a }, extra || {});
const pay = (a, m, t, extra) => Object.assign({ k: 'p', a, m, t, id: 'p' + t + a }, extra || {});
const agent = (id, extra, deps, pays) => { const a = Object.assign({ id, n: id, lim: 100000, days: 3 }, extra || {}); a.c = C.calcAgent(a, deps || [], pays || [], NOW); return a; };

test('promiseStatus: kept, broken, due today, waiting, cancelled', () => {
  const p = { a: 'A', m: 50000, d: '2026-12-10', t: NOW - DAY };
  assert.equal(C.promiseStatus(p, [pay('A', 50000, NOW - 3600000)], NOW).st, 'ok');
  assert.equal(C.promiseStatus(p, [pay('A', 20000, NOW - 3600000)], NOW).st, 'today');
  assert.equal(C.promiseStatus(p, [pay('A', 20000, NOW - 3600000)], NOW + DAY).st, 'ko');
  assert.equal(C.promiseStatus(Object.assign({}, p, { d: '2026-12-12' }), [], NOW).st, 'wait');
  assert.equal(C.promiseStatus(Object.assign({}, p, { x: 1 }), [], NOW).st, 'x');
  // un paiement d'avant la promesse, d'un autre agent ou annulé ne compte pas
  assert.equal(C.promiseStatus(p, [pay('A', 50000, NOW - 2 * DAY), pay('B', 50000, NOW), pay('A', 50000, NOW, { x: 1 })], NOW).paid, 0);
});

test('riskRank: over limit and late agents come first, with reasons', () => {
  const a = agent('A', {}, [dep('A', 150000, NOW - 10 * DAY)]);
  const b = agent('B', {}, [dep('B', 20000, NOW - DAY)]);
  const z = agent('Z', {}, []);
  const r = C.riskRank([b, a, z], [{ a: 'A', m: 1, d: '2026-12-08', t: NOW - 4 * DAY }], [], NOW);
  assert.equal(r.length, 2); // pas de dette = pas dans la liste
  assert.equal(r[0].a.id, 'A');
  assert.ok(r[0].score > r[1].score);
  assert.ok(r[0].why.some(w => /limite/.test(w)));
  assert.ok(r[0].why.some(w => /sans paiement/.test(w)));
  assert.ok(r[0].why.some(w => /promesse/.test(w)));
});

test('forecast: weekday average of the last 4 weeks, minus what is already deposited today', () => {
  const deps = [];
  for (let w = 1; w <= 4; w++) deps.push(dep('A', 40000, NOW - w * 7 * DAY)); // 4 jeudis
  deps.push(dep('A', 10000, NOW - 3600000)); // aujourd'hui
  const f = C.forecast(deps, NOW, 2);
  assert.equal(f.days.length, 3);
  assert.equal(f.days[0].need, 30000);
  assert.equal(f.days[1].need, 0);
  assert.equal(Math.round(f.avg), Math.round(160000 / 28));
});

test('agentProfit: average debt over the period and monthly return', () => {
  const r0 = NOW - 10 * DAY;
  const a = agent('A', {}, [dep('A', 100000, r0)], [pay('A', 100000, r0 + 5 * DAY)]);
  const p = C.agentProfit(a, [{ k: 'm', a: 'A', mine: 3000, t: NOW - DAY }], [r0, NOW], NOW);
  assert.equal(Math.round(p.avgDebt), 50000);
  assert.equal(p.mine, 3000);
  assert.equal(Math.round(p.monthly * 1000), 180); // 3000/50000 sur 10 j = 18 % par mois
});

test('suggestLimit: 3 days of average deposits, adjusted by payment habits', () => {
  const deps = [], pays = [];
  for (let i = 1; i <= 30; i++) deps.push(dep('A', 10000, NOW - i * DAY + 1));
  for (let i = 1; i <= 15; i++) pays.push(pay('A', 20000, NOW - i * 2 * DAY + 2));
  const a = agent('A', { lim: 0 }, deps, pays);
  const s = C.suggestLimit(a, deps, pays, NOW);
  assert.equal(Math.round(s.base), 30000);
  assert.equal(s.lim, 40000); // tous les 2 j : ×1,25 puis arrondi à 10 000
});

test('anomalies: duplicates, split deposits, night deposits, many cancellations', () => {
  const t = NOW - DAY;
  const deps = [dep('A', 5000, t), dep('A', 5000, t + 60000), dep('A', 7000, t + 120000),
    dep('B', 9000, new Date(2026, 11, 9, 3).getTime()),
    ...[1, 2, 3, 4].map(i => dep('C', 1000, t - i * 3600000, { x: 1, xb: 's', xt: t }))];
  const out = C.anomalies(deps, [], { A: { n: 'Ali' }, B: { n: 'Bob' } }, NOW);
  assert.ok(out.some(o => /Doublon possible : Ali/.test(o.txt)));
  assert.ok(out.some(o => /fractionnés : Ali, 3 dépôts/.test(o.txt)));
  assert.ok(out.some(o => /Dépôt à 3 h : Bob/.test(o.txt)));
  assert.ok(out.some(o => /4 annulations/.test(o.txt)));
});

test('targetProgress: share of the monthly target reached', () => {
  const a = { id: 'A', obj: 100000 };
  const p = C.targetProgress(a, [dep('A', 40000, NOW - DAY), dep('A', 99999, NOW - 20 * DAY)], NOW);
  assert.equal(p.dep, 40000);
  assert.equal(p.pct, 0.4);
});

test('publicStatement: rebuilds the balance from the public statement payload', () => {
  const since = NOW - 90 * DAY;
  const r = { n: 'A', open: 10000, openT: since - DAY, since, prior: { dep: 5000, pay: 3000, add: 0 },
    lines: [{ kind: 'dep', m: 20000, t: NOW - DAY }, { kind: 'pay', k: 'p', m: 7000, t: NOW }, { kind: 'pay', k: 'p', m: 999, t: NOW, x: 1 }] };
  const s = C.publicStatement(r);
  assert.equal(s.start, 12000);
  assert.equal(s.debt, 25000);
});
