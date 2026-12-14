/* Trésorerie de l'administrateur : recharge USDT, dépenses, contrôle des soldes, commissions. */
import { C, $, h, setKids, fmt, uid, sum, prevMonth, F, inp, val, chipRow } from '../lib.js';
import { S, active, findA, opName } from '../state.js';
import { sheet, close, toast } from '../ui.js';
import { merge } from '../store.js';
import { proofFields, withProof } from './proofs.js';

export const ownOp = (op, ok) => merge('own', C.monthKey(op.t), { o: { [uid()]: op } }, ok);

export function sheetTopup() {
  const last = S.O.filter(o => o.k === 't' && !o.x).pop() || { buy: 270, cr: 280 }, pr = { pm: 'usdt', ref: '', file: null };
  const prev = () => { const u = +val('tU'), b = +val('tB'), c = +val('tC'); $('#tP').textContent = u > 0 ? 'Coût ' + fmt(u * b) + ' · crédité ' + fmt(u * c) + ' · gain ' + fmt(u * (c - b)) : 'Le coût sort de la caisse, le montant crédité entre sur le compte management.'; };
  sheet('Recharge USDT', h('div', { class: 'form' }, F('Montant en USDT', inp('tU', '', { type: 'number', class: 'amt', inputmode: 'decimal', oninput: prev })),
    h('div', { class: 'two' }, F('Prix d’achat (DA par USDT)', inp('tB', last.buy, { type: 'number', step: '0.01', oninput: prev })), F('Taux crédité par 1xbet', inp('tC', last.cr, { type: 'number', step: '0.01', oninput: prev }))),
    h('p', { class: 'hint', id: 'tP' }), F('Note', inp('tN')), proofFields(pr, false),
    h('button', { class: 'btn p', onclick: () => { const u = +val('tU'), b = +val('tB'), c = +val('tC'), now = Date.now(), n = val('tN'); if (!(u > 0 && b > 0 && c > 0)) return toast('Renseignez les trois montants.'); withProof(pr, C.dayKey(now), x => { delete x.pm; ownOp(Object.assign({ k: 't', usdt: u, buy: b, cr: c, t: now, n: n }, x), 'Recharge enregistrée'); }); close(); } }, 'Enregistrer')));
  prev();
}

export function sheetExpense() {
  let cat = 'sal';
  const box = h('div', { class: 'form' });
  const draw = () => setKids(box, chipRow([['sal', 'Salaire ' + opName()], ['frais', 'Frais'], ['perso', 'Retrait personnel']], cat, k => { cat = k; draw(); }),
    F('Montant', inp('eM', cat === 'sal' ? (S.cfg.salary || 100000) : '', { class: 'amt', inputmode: 'text' })), F('Note', inp('eN')),
    h('p', { class: 'hint' }, cat === 'perso' ? 'Un retrait personnel sort de la caisse sans réduire le bénéfice.' : 'Compté dans les charges du mois.'),
    h('button', { class: 'btn p', onclick: () => { const m = C.parseAmt(val('eM')).v; if (!(m > 0)) return toast('Montant invalide.'); ownOp({ k: 'e', cat: cat, m: m, t: Date.now(), n: val('eN') }, 'Dépense enregistrée'); if (cat === 'sal') merge('own', 'cfg', { salary: m }); close(); } }, 'Enregistrer'));
  sheet('Dépense ou salaire', box); draw();
}

export function sheetRecon() {
  const t = C.treasury(S.cfg, S.D, S.P, S.O);
  const prev = () => { const s = C.parseAmt(val('kS')).v, c = C.parseAmt(val('kC')).v; $('#kP').textContent = [isFinite(s) ? 'Écart management : ' + fmt(s - t.master) : null, isFinite(c) ? 'Écart caisse : ' + fmt(c - t.cash) : null].filter(Boolean).join(' · ') || 'Saisissez les montants réels constatés.'; };
  sheet('Contrôler les soldes', h('div', { class: 'form' },
    h('p', { class: 'hint' }, 'Comparez avec le « Solde » du compte maître sur le site management et avec les espèces comptées.'),
    F('Solde management réel — attendu ' + fmt(t.master), inp('kS', '', { class: 'amt', inputmode: 'decimal', oninput: prev })),
    F('Espèces comptées — attendu ' + fmt(t.cash), inp('kC', '', { class: 'amt', inputmode: 'decimal', oninput: prev })),
    h('p', { class: 'hint', id: 'kP' }),
    h('button', { class: 'btn p', onclick: () => {
      const rs = val('kS'), rc = val('kC'), now = Date.now(), patch = {};
      const s = rs ? Math.round(parseFloat(rs.replace(/\s/g, '').replace(',', '.'))) : NaN, c = rc ? Math.round(parseFloat(rc.replace(/\s/g, '').replace(',', '.'))) : NaN;
      if (!isFinite(s) && !isFinite(c)) return toast('Saisissez au moins un montant.');
      if (isFinite(s)) { patch.masterOpen = s; patch.masterT = now; ownOp({ k: 'k', solde: s, exp: Math.round(t.master), t: now }); }
      if (isFinite(c)) { patch.cashOpen = c; patch.cashT = now; }
      merge('own', 'cfg', patch, 'Soldes recalés sur le réel'); close();
    } }, 'Enregistrer et recaler')));
  prev();
}

/* Remise d'espèces par un encaisseur. */
export function sheetHandover(k, amount) {
  sheet('Remise de ' + k, h('div', { class: 'form' }, F('Montant remis', inp('hM', Math.round(amount), { class: 'amt', inputmode: 'text' })),
    h('button', { class: 'btn p', onclick: () => { const m = C.parseAmt(val('hM')).v; if (!(m > 0)) return toast('Montant invalide.'); ownOp({ k: 'h', col: k, m: m, t: Date.now() }, 'Remise enregistrée'); close(); } }, 'Enregistrer la remise')));
}

export function sheetCommission(aid) {
  S.sheetAgent = null;
  const act = active(); if (!act.length) return toast('Ajoutez d’abord un agent.');
  const st = { a: typeof aid === 'string' && act.some(x => x.id === aid) ? aid : act[0].id, month: prevMonth() };
  const box = h('div', { class: 'form' });
  const depOf = () => sum(S.D.filter(o => !o.x && o.a === st.a && C.monthKey(o.t) === st.month));
  function calc() { const a = findA(st.a); return C.commission(a, C.parseAmt(val('cD') || '0').v || 0, C.parseAmt(val('cW') || '0').v || 0, val('cO')); }
  function prev() {
    const a = findA(st.a), r = calc();
    $('#cP').replaceChildren(...['Commission ', h('b', { class: 'n' }, fmt(r.com)), ' · ma part ', h('b', { class: 'n' }, fmt(r.mine)), ' · agent ', h('b', { class: 'n' }, fmt(r.his)), r.cashiers > 0 ? [' · caissiers ', h('b', { class: 'n' }, fmt(r.cashiers))] : null, ' · ', (a.mode === 'cash' ? 'payé en espèces : ' : 'déduit de sa dette : ') + fmt(r.side)].flat().filter(x => x != null));
  }
  function draw() {
    const a = findA(st.a), dup = S.O.some(o => o.k === 'm' && !o.x && o.a === st.a && o.month === st.month);
    setKids(box, F('Agent', h('select', { onchange: e => { st.a = e.target.value; draw(); } }, act.map(x => h('option', { value: x.id, selected: x.id === st.a }, x.n)))),
      F('Mois', h('input', { type: 'month', value: st.month, onchange: e => { st.month = e.target.value; draw(); } })),
      h('div', { class: 'two' }, F('Total dépôts du mois', inp('cD', Math.round(depOf()), { inputmode: 'text', oninput: prev })), F('Total retraits payés aux joueurs', inp('cW', '', { inputmode: 'text', placeholder: '0', oninput: prev }))),
      F('Commission réelle versée par 1xbet (facultatif)', inp('cO', '', { type: 'number', placeholder: 'calculée : ' + (a.rd == null ? 5 : a.rd) + ' % dépôts + ' + (a.rw == null ? 2 : a.rw) + ' % retraits', oninput: prev })),
      h('p', { class: 'hint', id: 'cP' }), dup ? h('p', { class: 'hint bad' }, 'Une commission est déjà enregistrée pour cet agent sur ce mois.') : null,
      h('button', { class: 'btn p', onclick: () => {
        const r = calc(); if (!(r.com > 0)) return toast('Commission nulle.');
        const now = Date.now(), op = { k: 'm', a: st.a, month: st.month, com: r.com, mine: r.mine, side: r.side, his: r.his, mode: a.mode === 'cash' ? 'cash' : 'deduct', t: now };
        if (op.mode === 'deduct' && r.side > 0) { op.payId = uid(); op.payDay = C.dayKey(now); merge('pay', op.payDay, { o: { [op.payId]: { k: 'c', a: st.a, m: r.side, t: now, n: 'Commission ' + st.month } } }); }
        ownOp(op, 'Commission enregistrée'); close();
      } }, 'Enregistrer'));
    prev();
  }
  sheet('Commission du mois', box); draw();
}
