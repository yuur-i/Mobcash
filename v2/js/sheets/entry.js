/* Saisie rapide au clavier : dépôt, paiement, retrait, je lui dois, payé à l'agent, correction. */
import { C, $, h, setKids, num, fmt, uid, localISO, F, inp, chipRow } from '../lib.js';
import { S, X, owner, can, canTour, colName, active, findA, bal, mainName, noMain, cLim, closedDay } from '../state.js';
import { proofFields, withProof } from './proofs.js';
import { sheet, close, toast, copy } from '../ui.js';
import { merge, after as afterSave } from '../store.js';

/* État du payeur (PC ou téléphone connecté à managment.io), relu au plus toutes les 60 s. */
let siteSync = null, siteAt = 0;
async function readSite() {
  if (!X.cloud || !owner() || Date.now() - siteAt < 60000) return siteSync;
  siteAt = Date.now();
  try { const r = await X.sb.rpc('app_site_state', { p_day: C.dayKey(Date.now()) }); if (!r.error && r.data) siteSync = r.data.sync || {}; } catch (e) {}
  return siteSync;
}
const siteOk = () => !!(siteSync && siteSync.last_push && Date.now() - new Date(siteSync.last_push).getTime() < 15 * 60000 && siteSync.logged_in !== false);
const PAY_ERR = { annule: 'dépôt annulé', sans_caissier: 'pas de caissier', caissier_inconnu: 'caissier inconnu sur le site', montant: 'montant invalide', plafond: 'au-dessus du plafond : à payer à la main', introuvable: 'dépôt introuvable' };

const KL = { dep: 'Dépôt', p: 'Paiement reçu', w: 'Retrait payé par moi', r: 'Correction', d: 'Je lui dois', o: 'Payé à l’agent' };
const WITH_CASH = ['dep', 'p', 'd', 'o'];

export function sheetOp(kind, agentId, cash, opts) {
  opts = opts || {};
  S.sheetAgent = null;
  const opCol = !owner() && canTour();
  if (!owner() && !(opCol && kind === 'p')) kind = 'dep';
  if (opCol && kind === 'p') opts.col = colName();
  const act = active();
  if (!act.length) { toast('Ajoutez d’abord un agent.'); return; }
  const t0 = localISO(Date.now());
  const st = { kind: kind || 'dep', a: agentId || act[0].id, c: cash || '', force: false, amt: '', neg: false, more: !!opts.col, t: t0, note: '', col: opts.col || '', pr: { pm: 'cash', ref: '', file: null }, site: owner() && X.cloud };
  readSite().then(() => { if (box.isConnected) prev(); });
  const kinds = owner() ? [['dep', 'Dépôt'], ['p', 'Paiement'], ['w', 'Retrait payé'], ['d', 'Je lui dois'], ['o', 'Payé à l’agent'], ['r', 'Correction']] : opCol ? [['dep', 'Dépôt'], ['p', 'Paiement reçu']] : [['dep', 'Dépôt']];
  const box = h('div', { class: 'form' });
  const sign = k => k === 'dep' || k === 'r' || k === 'o' ? 1 : -1;

  function press(k) {
    if (k === 'del') st.amt = st.amt.slice(0, -1);
    else if (k === '±') st.neg = !st.neg;
    else if (k === '000' || k === '00') { if (/^[1-9]\d*$/.test(st.amt) && st.amt.length + k.length <= 10) st.amt += k; }
    else if (st.amt.length < 10 && !(k === '0' && st.amt === '')) st.amt += k;
    prev();
  }
  /* Montants suggérés : reste dû (paiement), montants habituels de cet agent / caissier, puis montants ronds. */
  function suggestions(a) {
    const out = [], add = v => { v = Math.round(v); if (v > 0 && !out.includes(v) && out.length < 6) out.push(v); };
    if (st.kind === 'p' && a.c.debt > 0) add(st.c ? (a.c.byCash[st.c] || 0) : a.c.debt);
    const src = st.kind === 'dep' ? S.D.filter(d => d.a === a.id && !d.x && (!st.c || d.c === st.c))
      : S.P.filter(d => d.a === a.id && !d.x && (d.k || 'p') === st.kind);
    const freq = {};
    src.sort((x, y) => y.t - x.t).slice(0, 40).forEach(d => { const m = Math.abs(d.m); if (m > 0) freq[m] = (freq[m] || 0) + 1; });
    Object.keys(freq).map(Number).sort((x, y) => freq[y] - freq[x] || y - x).slice(0, 3).forEach(add);
    [50000, 100000, 200000, 300000, 500000, 1000000].forEach(add);
    return out;
  }
  function draw() {
    const a = findA(st.a) || act[0];
    const key = (t, k, cls, lab) => h('button', { class: 'key' + (cls ? ' ' + cls : ''), 'aria-label': lab, onclick: () => press(k || t) }, t);
    setKids(box,
      kinds.length > 1 ? chipRow(kinds, st.kind, k => { st.kind = k; if (opCol) st.col = k === 'p' ? colName() : ''; if (k !== 'r') st.neg = false; if (!WITH_CASH.includes(k)) st.c = ''; draw(); }, true) : null,
      F('Agent', h('select', { id: 'oAg', onchange: e => { st.a = e.target.value; st.c = ''; draw(); } }, act.map(x => h('option', { value: x.id, selected: x.id === a.id }, x.n + (can('det') ? (x.c.debt < 0 ? ' — ' : ' — reste ') + bal(x.c.debt) : ''))))),
      WITH_CASH.includes(st.kind) && a.cash && a.cash.length ? chipRow((st.kind === 'dep' && noMain(a) ? [] : ['']).concat(a.cash).map(n => [n, n || (st.kind === 'dep' ? mainName(a) : 'Tout l’agent')]), st.c, n => { st.c = n; draw(); }, true) : null,
      st.kind === 'dep' && owner() && X.cloud ? chipRow([[true, 'Payer sur le site'], [false, 'Enregistrer seulement']], st.site, v => { st.site = v; draw(); }) : null,
      h('div', { class: 'disp' }, h('small', { id: 'oHead' }), h('b', { id: 'oDisp' }), h('p', { class: 'hint', id: 'oPrev' })),
      h('div', { class: 'chips scroll' }, suggestions(a).map(v => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(st.amt === String(v)), onclick: () => { st.amt = String(v); draw(); } }, num(v)))),
      h('div', { class: 'pad' }, key('7'), key('8'), key('9'), key('←', 'del', '', 'Effacer'), key('4'), key('5'), key('6'), key('00'), key('1'), key('2'), key('3'), key('000'),
        st.kind === 'r' ? key('±', '±', '', 'Changer le signe') : h('span'), key('0'), h('button', { class: 'key ok', id: 'oSave', onclick: save }, 'VALIDER')),
      h('button', { class: 'btn s', style: 'align-self:flex-start', onclick: () => { st.more = !st.more; draw(); } }, st.more ? 'Masquer les options' : 'Date, note' + (st.kind === 'p' ? ', encaisseur, mode, preuve' : owner() ? ', preuve' : '')),
      st.more && st.kind === 'p' ? F('Encaissé par' + (owner() ? ' (laisser vide si c’est vous)' : ''), h('input', { id: 'oCol', value: st.col, autocomplete: 'off', list: 'colList', placeholder: 'Moi', disabled: !owner(), oninput: e => { st.col = e.target.value.trim(); } })) : null,
      st.more && st.kind === 'p' ? h('datalist', { id: 'colList' }, Array.from(new Set(S.P.filter(x => x.col).map(x => x.col))).map(n => h('option', { value: n }))) : null,
      st.more ? F('Date et heure', inp('oT', st.t, { type: 'datetime-local', oninput: e => { st.t = e.target.value; prev(); } })) : null,
      st.more ? F('Note', inp('oNote', st.note, { oninput: e => { st.note = e.target.value.trim(); prev(); } })) : null,
      st.more && (owner() ? ['p', 'o', 'w', 'dep'].includes(st.kind) : opCol && st.kind === 'p') ? proofFields(st.pr, st.kind !== 'dep', draw) : null);
    box.querySelectorAll('.chips.scroll .chip[aria-pressed="true"]').forEach(e => { const row = e.parentNode; row.scrollLeft = Math.max(0, e.offsetLeft - (row.clientWidth - e.offsetWidth) / 2); });
    prev();
  }
  function read() { const v = /^\d+$/.test(st.amt) ? Number(st.amt) : NaN; return v > 0 ? (st.kind === 'r' && st.neg ? -v : v) : NaN; }  // montant tapé en DA, sans « m »
  function prev() {
    const a = findA(st.a), m = read(), el = $('#oPrev'), btn = $('#oSave'); if (!el) return;
    $('#oHead').textContent = KL[st.kind] + ' · ' + a.n + (st.c ? ' › ' + st.c : st.kind === 'dep' && a.mn ? ' › ' + a.mn : '') + '';
    $('#oDisp').textContent = isFinite(m) ? (m < 0 ? '−' : '') + num(Math.abs(m)) + ' DA' : '0';
    el.className = 'hint'; btn.disabled = false;
    const paySite = st.kind === 'dep' && st.site && owner() && X.cloud;
    btn.textContent = paySite ? 'PAYER' : 'VALIDER';
    if (!isFinite(m)) { el.textContent = can('det') ? (a.c.debt < 0 ? 'Actuellement : ' : 'Reste actuel : ') + bal(a.c.debt) + ' · tapez le montant en DA ou touchez une suggestion' : 'Tapez le montant en DA ou touchez une suggestion'; btn.disabled = true; return; }
    if (paySite && !st.c) { el.className = 'hint bad'; el.textContent = 'Choisissez le caissier à payer sur le site.'; btn.disabled = true; return; }
    if (st.kind === 'dep' && noMain(a) && !st.c) { el.className = 'hint bad'; el.textContent = 'Choisissez le caissier qui reçoit ce dépôt.'; btn.disabled = true; return; }
    const tSel = st.t && st.t !== t0 ? Date.parse(st.t) || Date.now() : Date.now();
    if (closedDay(tSel)) {
      if (!owner()) { el.className = 'hint bad'; el.textContent = 'Journée clôturée par l’administrateur : saisie impossible sur ce jour.'; btn.disabled = true; return; }
      if (st.note.length < 3) { el.className = 'hint bad'; el.textContent = 'Journée clôturée : indiquez le motif dans « Note » (Date, note) pour enregistrer.'; btn.disabled = true; return; }
    }
    const after = a.c.debt + sign(st.kind) * m;
    el.replaceChildren(...(can('det') ? [after < 0 ? 'après : ' : 'reste après : ', h('b', { class: 'n' }, bal(after))] : ['prêt à valider']));
    if (paySite) el.append(siteOk() ? ' · payé tout de suite sur le site' : siteSync ? ' · management pas connecté : le paiement partira dès sa reconnexion' : ' · sera payé sur le site');
    const cl = st.kind === 'dep' && st.c ? cLim(a, st.c) : 0, cAfter = (a.c.byCash[st.c] || 0) + m;
    const overA = st.kind === 'dep' && a.lim && after > a.lim, overC = cl > 0 && cAfter > cl;
    if ((overA || overC) && !a.ovr) {
      el.className = 'hint bad';
      const what = overC ? 'limite de ' + st.c + ' (' + fmt(cl) + ')' : 'limite de ' + fmt(a.lim);
      if (owner()) { el.append(' · dépasse la ' + what + '. ', h('button', { class: 'btn s', onclick: () => { st.force = !st.force; prev(); } }, st.force ? 'Dépassement accepté' : 'Accepter le dépassement')); btn.disabled = !st.force; }
      else { el.append(can('det') ? ' · ' + what + ' dépassée. Dépôt bloqué : demandez l’accord de l’administrateur.' : overC ? ' · limite de crédit de ce caissier atteinte. Dépôt bloqué : demandez l’accord de l’administrateur.' : ' · limite de crédit de cet agent atteinte. Dépôt bloqué : demandez l’accord de l’administrateur.'); btn.disabled = true; }
    }
  }
  function save() {
    const m = read(); if (!isFinite(m) || $('#oSave').disabled) return;
    const tv = st.t, t = !tv || tv === localISO(Date.now()) || tv === t0 ? Date.now() : (Date.parse(tv) || Date.now()), id = uid(), day = C.dayKey(t), n = st.note;
    const a = findA(st.a), after = a.c.debt + sign(st.kind) * m;
    const lc = closedDay(t) ? { lc: 1 } : {};
    withProof(owner() || (opCol && st.kind === 'p') ? st.pr : {}, day, extra => {
      if (st.kind === 'dep') merge('dep', day, { o: { [id]: Object.assign({ a: st.a, c: st.c, m: m, t: t, by: owner() ? 'o' : 's', n: n }, lc, extra) } });
      else merge('pay', day, { o: { [id]: Object.assign({ k: st.kind, a: st.a, m: m, t: t, n: n }, owner() ? {} : { by: 's' }, st.kind === 'p' && st.col ? { col: st.col } : {}, st.kind !== 'w' && st.kind !== 'r' && st.c ? { c: st.c } : {}, lc, extra) } });
    });
    const paySite = st.kind === 'dep' && st.site && owner() && X.cloud && st.c;
    const payLine = h('p', { class: 'hint' }, paySite ? 'Envoi au payeur du site…' : '');
    if (paySite) afterSave(async () => {
      let r; try { r = await X.sb.rpc('app_site_pay', { p_day: day, p_dep_id: id }); } catch (e) { r = { error: e }; }
      const s = r.error ? 'Envoi au payeur refusé : utilisez « Payer sur le site » dans Site en direct.' : PAY_ERR[r.data] ? 'Pas payé sur le site : ' + PAY_ERR[r.data] + '.' : r.data === 'paid' ? 'Déjà payé sur le site.' : siteOk() ? 'Envoyé au payeur : payé sur le site dans les 15 secondes.' : 'En attente : sera payé dès que management sera reconnecté.';
      payLine.textContent = s; if (r.error || PAY_ERR[r.data]) payLine.className = 'hint bad';
    });
    const msg = st.kind === 'o' ? 'Payé ' + fmt(m) + ' à ' + a.n + (after < 0 ? ' — Je vous dois encore ' + fmt(-after) : after > 0 ? ' — Reste ' + fmt(after) : ' — Nous sommes à jour')
      : st.kind === 'd' ? 'Je vous dois ' + fmt(m) + (after < 0 ? ' — Total dû : ' + fmt(-after) : ' — Reste ' + fmt(after))
      : st.kind === 'p' ? 'Versé ' + fmt(m) + (after < 0 ? ' — Je vous dois ' + fmt(-after) : ' — Reste ' + fmt(after))
      : st.kind === 'dep' ? 'Dépôt ' + fmt(m) + (st.c ? ' ' + st.c : '') + (can('det') ? ' — Reste ' + fmt(after) : ' enregistré') : null;
    const det = can('det');
    sheet('Enregistré',
      h('section', { class: 'hero' }, h('span', { class: 'eyebrow' }, a.n + (st.c ? ' › ' + st.c : '')),
        h('div', { class: 'big' + (det && after < 0 ? ' owe' : '') }, num(det ? Math.abs(after) : m), h('small', null, 'DA')),
        h('p', { class: 'meta' }, !det ? (st.kind === 'p' ? 'Paiement enregistré' : 'Dépôt enregistré') : after < 0 ? 'Je lui dois maintenant' : 'Nouveau reste à payer')),
      h('div', { class: 'acts grid' }, h('button', { class: 'btn p', onclick: () => sheetOp(st.kind, st.a, st.c, st.col ? { col: st.col } : {}) }, 'Nouvelle saisie'),
        msg ? h('button', { class: 'btn', onclick: () => copy(msg) }, 'Copier pour Telegram') : null, h('button', { class: 'btn', onclick: close }, 'Terminé')),
      paySite ? payLine : null,
      msg ? h('p', { class: 'hint n' }, msg) : null);
  }
  /* Clavier physique (ordinateur) : chiffres, m, retour arrière, Entrée. */
  const onKey = e => {
    if (!box.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'Enter' && e.target && e.target.tagName === 'BUTTON') return;
    if (/^[0-9]$/.test(e.key)) press(e.key); 
    else if (e.key === 'Backspace') press('del'); else if (e.key === 'Enter') save(); else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  sheet('Saisie', box); draw();
}
