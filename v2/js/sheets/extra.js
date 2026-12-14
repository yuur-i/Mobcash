/* Promesses de paiement, « Qui appeler aujourd'hui », annulation avec motif, clôture de journée, journal d'audit. */
import { C, h, setKids, num, fmt, fD, fDT, uid, sum, KIND, card, cardAct, F, inp, val, chipRow } from '../lib.js';
import { S, X, owner, findA, agentName, closedDay, opName } from '../state.js';
import { sheet, close, toast, ask } from '../ui.js';
import { merge } from '../store.js';

/* ---------- Promesses ---------- */
const PST = { ok: ['ok', 'tenue'], ko: ['bad', 'non tenue'], today: ['warn', 'aujourd’hui'], wait: ['', 'à venir'], x: ['', 'annulée'] };
const tomorrow = () => C.dayKey(Date.now() + C.DAY);
export const promStatus = p => C.promiseStatus(p, S.P, Date.now());

export function sheetPromise(aid, back) {
  S.sheetAgent = null; const a = findA(aid); if (!a) return close();
  sheet('Promesse de ' + a.n, h('div', { class: 'form' },
    h('p', { class: 'hint' }, 'Reste actuel : ' + fmt(a.c.debt) + '. Le jour venu, la promesse apparaît dans « Qui appeler aujourd’hui » et le bot peut la rappeler dans le groupe.'),
    h('div', { class: 'two' }, F('Montant promis', inp('prM', '', { class: 'amt', inputmode: 'text', placeholder: 'ex. 30m' })), F('Pour le', inp('prD', tomorrow(), { type: 'date' }))),
    F('Note', inp('prN', '', { placeholder: 'ex. promis au téléphone' })),
    h('button', { class: 'btn p', onclick: () => {
      const m = C.parseAmt(val('prM')).v, d = val('prD');
      if (!(m > 0)) return toast('Montant invalide.'); if (!/^\d{4}-\d\d-\d\d$/.test(d)) return toast('Choisissez la date.');
      merge('own', 'prom', { o: { [uid()]: { a: aid, m: m, d: d, t: Date.now(), n: val('prN'), by: 'o' } } }, 'Promesse enregistrée');
      back ? back() : close();
    } }, 'Enregistrer la promesse'),
    back ? h('button', { class: 'btn', onclick: back }, 'Retour') : null));
}

export function promisesCard(a, back) {
  const list = S.PROM.filter(p => p.a === a.id).sort((x, y) => (y.d > x.d ? 1 : -1)).slice(0, 8);
  return cardAct('Promesses de paiement', 'Nouvelle', () => sheetPromise(a.id, back),
    list.length ? h('div', { class: 'rows' }, list.map(p => {
      const s = promStatus(p), [cls, lab] = PST[s.st];
      return h('div', { class: 'row' + (p.x ? ' x' : '') },
        h('div', { class: 'g' }, h('b', null, fmt(p.m) + ' pour le ' + fD(C.endOfDay(p.d))), h('small', null, 'versé depuis : ' + fmt(s.paid) + (p.n ? ' · ' + p.n : '') + (p.by === 'bot' ? ' · noté par le bot' : ''))),
        h('span', { class: 'pill ' + cls }, lab),
        !p.x && s.st !== 'ok' ? h('button', { class: 'btn s d', onclick: () => ask('Annuler cette promesse de ' + fmt(p.m) + ' ?', 'Annuler la promesse', () => merge('own', 'prom', { o: { [p.id]: { x: 1 } } }, 'Promesse annulée'), back) }, 'Annuler') : null);
    })) : h('p', { class: 'empty' }, 'Aucune promesse. Notez ici « paiera 300 000 jeudi » pour le suivre.'));
}

/* ---------- Qui appeler aujourd'hui ---------- */
export function callList(open, max) {
  const rk = C.riskRank(S.A, S.PROM, S.P, Date.now()).filter(r => r.score >= 20 || r.why.length);
  return cardAct('Qui appeler aujourd’hui (' + rk.length + ')', rk.length > (max || 6) ? 'Tout voir' : null, () => sheetCallList(open),
    rk.length ? h('div', { class: 'rows' }, rk.slice(0, max || 6).map(r => callRow(r, open))) : h('p', { class: 'empty' }, 'Personne à relancer aujourd’hui.'));
}
const callRow = (r, open) => h('button', { class: 'row menu', onclick: () => open(r.a.id) },
  h('span', { class: 'score ' + (r.score >= 60 ? 'bad' : r.score >= 35 ? 'warn' : 'ok') }, String(r.score)),
  h('div', { class: 'g' }, h('b', null, r.a.n + (r.a.tel ? ' · ' + r.a.tel : '')), h('small', null, r.why.join(' · ') || 'dette en cours')),
  h('div', { class: 'v' }, fmt(r.a.c.debt)));
function sheetCallList(open) {
  const rk = C.riskRank(S.A, S.PROM, S.P, Date.now());
  sheet('Qui appeler aujourd’hui', h('p', { class: 'hint' }, 'Score de 0 à 100 : part de la limite utilisée, jours sans paiement, dette qui monte, dette ancienne, promesses non tenues, jour de règlement.'),
    card(null, h('div', { class: 'rows' }, rk.map(r => callRow(r, open)))));
}

/* ---------- Annulation avec motif obligatoire ---------- */
export function cancelWithReason(l, back) {
  const coll = l.kind === 'dep' ? 'dep' : 'pay';
  const lbl = (l.kind === 'dep' ? 'Dépôt' : KIND[l.k] || 'Ligne') + ' de ' + fmt(l.m) + ' · ' + agentName(l.a) + ' · ' + fDT(l.t);
  sheet('Annuler une ligne', h('div', { class: 'form' }, h('p', null, lbl),
    closedDay(l.t) ? h('p', { class: 'hint bad' }, 'Cette journée est clôturée : l’annulation sera signalée dans le journal.') : null,
    chipRow([['Doublon', 'Doublon'], ['Erreur de montant', 'Erreur de montant'], ['Mauvais agent', 'Mauvais agent'], ['Refusé', 'Refusé']], '', k => { document.getElementById('xR').value = k; }),
    F('Motif (obligatoire)', inp('xR', '', { placeholder: 'Pourquoi annuler ?' })),
    h('button', { class: 'btn d', onclick: () => {
      const r = val('xR'); if (r.length < 3) return toast('Indiquez le motif de l’annulation.');
      merge(coll, l.day, { o: { [l.id]: Object.assign({ x: 1, xt: Date.now(), xb: owner() ? 'o' : 's', xr: r }, owner() && closedDay(l.t) ? { lc: 1 } : {}) } }, 'Ligne annulée');
      back ? back() : close();
    } }, 'Annuler la ligne'),
    h('button', { class: 'btn', onclick: () => back ? back() : close() }, 'Retour')));
}

/* ---------- Clôture de journée ---------- */
export function sheetCloseDay() {
  S.sheetAgent = null;
  const now = Date.now(), day = C.dayKey(now), t = C.treasury(S.cfg, S.D, S.P, S.O), done = S.CLOS[day];
  const r0 = new Date(now); r0.setHours(0, 0, 0, 0); const r = [r0.getTime(), r0.getTime() + C.DAY];
  const ds = S.D.filter(o => !o.x && o.t >= r[0] && o.t < r[1]), ps = S.P.filter(o => !o.x && o.k === 'p' && o.t >= r[0] && o.t < r[1]);
  const pend = ds.filter(d => d.by === 's' && !S.V.has(d.id)).length;
  const prev = () => { const c = C.parseAmt(val('zC')).v, m = C.parseAmt(val('zM')).v; document.getElementById('zP').textContent = [isFinite(c) ? 'Écart caisse : ' + fmt(c - t.cash) : null, isFinite(m) ? 'Écart management : ' + fmt(m - t.master) : null].filter(Boolean).join(' · ') || 'Comptez les espèces et relevez le solde du compte maître.'; };
  const past = Object.keys(S.CLOS).sort().reverse().slice(0, 10);
  sheet('Clôture de la journée', h('div', { class: 'form' },
    done ? h('p', { class: 'note on' }, 'Journée déjà clôturée à ' + fDT(done.t) + '. Une nouvelle clôture remplace la précédente.') : null,
    h('div', { class: 'kpis' }, h('div', { class: 'kpi' }, h('small', null, 'Dépôts du jour'), h('b', null, fmt(sum(ds)))), h('div', { class: 'kpi' }, h('small', null, 'Encaissé'), h('b', { class: 'neg' }, fmt(sum(ps))))),
    pend ? h('p', { class: 'hint bad' }, pend + ' dépôt(s) de ' + opName() + ' pas encore validé(s).') : null,
    F('Espèces comptées — attendu ' + fmt(t.cash), inp('zC', '', { class: 'amt', inputmode: 'text', oninput: prev })),
    F('Solde management réel — attendu ' + fmt(t.master), inp('zM', '', { class: 'amt', inputmode: 'text', oninput: prev })),
    h('p', { class: 'hint', id: 'zP' }), F('Explication de l’écart (si écart)', inp('zN')),
    h('p', { class: 'hint' }, 'Après la clôture, l’opérateur ne peut plus saisir sur cette journée, et toute modification ou annulation d’une ligne du jour vous demande un motif et reste signalée.'),
    h('button', { class: 'btn p', onclick: () => {
      const c = C.parseAmt(val('zC')).v, m = C.parseAmt(val('zM')).v;
      if (!isFinite(c)) return toast('Saisissez les espèces comptées.');
      const ec = c - Math.round(t.cash), em = isFinite(m) ? m - Math.round(t.master) : 0;
      if ((ec || em) && val('zN').length < 3) return toast('Il y a un écart : expliquez-le en une ligne.');
      merge('own', 'clos', { o: { [day]: { t: Date.now(), cash: c, cashExp: Math.round(t.cash), master: isFinite(m) ? m : null, masterExp: Math.round(t.master), dep: sum(ds), enc: sum(ps), n: val('zN') } } }, 'Journée clôturée');
      close();
    } }, done ? 'Clôturer à nouveau' : 'Clôturer la journée'),
    past.length ? h('h3', null, 'Dernières clôtures') : null,
    past.length ? h('div', { class: 'rows' }, past.map(d => { const z = S.CLOS[d]; return h('div', { class: 'row' }, h('div', { class: 'g' }, h('b', null, fD(C.endOfDay(d))), h('small', null, 'dépôts ' + num(z.dep || 0) + ' · encaissé ' + num(z.enc || 0) + (z.n ? ' · ' + z.n : ''))), h('div', { class: 'v ' + (z.cash - z.cashExp ? 'pos' : '') }, 'écart ' + num(z.cash - z.cashExp))); })) : null));
  prev();
}

/* ---------- Journal d'audit (table audit_log, lecture administrateur) ---------- */
const ACT = { add: 'Ajout', edit: 'Modification', cancel: 'Annulation', restore: 'Rétablissement', doc: 'Document modifié' };
const COLL = { dep: 'dépôt', pay: 'paiement', agents: 'agent', own: 'trésorerie / réglages', ver: 'validation' };
function describe(e) {
  const v = e.after || e.before || {};
  if (e.coll === 'ver') return 'validation de ' + Object.keys((e.after && e.after) || {}).length + ' élément(s)';
  if (e.coll === 'agents') return 'fiche ' + ((e.after && e.after.n) || (e.before && e.before.n) || e.doc_id);
  if (e.coll === 'own') return e.doc_id === 'cfg' ? 'réglages' : e.doc_id === 'prom' ? 'promesse' + (v.a ? ' · ' + agentName(v.a) : '') : e.doc_id === 'clos' ? 'clôture du ' + (e.entry_id || '') : 'trésorerie' + (v.m ? ' · ' + num(v.m) : '');
  const parts = [(e.coll === 'dep' ? 'Dépôt' : KIND[v.k] || 'Ligne') + ' ' + num(v.m || 0), v.a ? agentName(v.a) : null, v.c || null];
  if (e.action === 'edit' && e.before && e.after) { const ch = Object.keys(e.after).filter(k => JSON.stringify(e.after[k]) !== JSON.stringify(e.before[k])); parts.push('changé : ' + ch.map(k => k + ' ' + (e.before[k] == null ? '∅' : e.before[k]) + ' → ' + e.after[k]).join(', ')); }
  if (e.action === 'cancel' && v.xr) parts.push('motif : ' + v.xr);
  return parts.filter(Boolean).join(' · ');
}
export function sheetAudit(entryId) {
  S.sheetAgent = null;
  if (!X.cloud || !X.sb) return toast('Le journal des modifications est disponible avec la base en ligne.');
  const box = h('div', { class: 'rows' }, h('p', { class: 'hint' }, 'Chargement…'));
  let filter = 'all', rows = [];
  const head = h('div');
  const draw = () => {
    setKids(head, chipRow([['all', 'Tout'], ['cancel', 'Annulations'], ['edit', 'Modifications'], ['add', 'Ajouts']], filter, k => { filter = k; draw(); }, true));
    const l = rows.filter(e => filter === 'all' || e.action === filter);
    setKids(box, l.length ? l.map(e => h('div', { class: 'row' }, h('div', { class: 'g' }, h('b', null, (ACT[e.action] || e.action) + ' · ' + (COLL[e.coll] || e.coll)), h('small', null, fDT(Date.parse(e.at)) + ' · ' + e.who), h('small', null, describe(e))))) : [h('p', { class: 'empty' }, 'Rien dans le journal.')]);
  };
  X.sb.rpc('audit_feed', { p_limit: 300, p_before: null, p_entry: entryId || null }).then(r => {
    if (r.error) return setKids(box, h('p', { class: 'hint bad' }, 'Journal indisponible. Lancez « supabase-features.sql » dans Supabase, SQL Editor.'));
    rows = r.data || []; draw();
  });
  sheet(entryId ? 'Historique de la ligne' : 'Journal des modifications', h('p', { class: 'hint' }, 'Chaque ajout, modification et annulation, avec son auteur. Le bot Telegram apparaît comme « Bot Telegram ».'), head, card(null, box));
  draw();
}
