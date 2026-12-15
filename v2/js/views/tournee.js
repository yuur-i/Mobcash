/* Tournée de ramassage : qui visiter aujourd'hui, ordre de passage, espèces chez l'encaisseur, carburant, remises. */
import { C, h, num, fmt, fD, fTime, sum, icon, card, cardAct, kpi, F, inp, val, chipRow, setKids, DAY } from '../lib.js';
import { S, owner, can, active, agentName, colName, findA } from '../state.js';
import { cancelWithReason } from '../sheets/extra.js';
import { sheet, close, toast, copy } from '../ui.js';
import { merge } from '../store.js';
import { sheetOp } from '../sheets/entry.js';
import { sheetAgent } from '../sheets/agent.js';
import { sheetHandover, ownOp } from '../sheets/treasury.js';
import { proofFields, withProof } from '../sheets/proofs.js';

const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const sameCol = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/* Espèces que l'encaisseur a encore en main (toutes orthographes du nom confondues). */
export function heldBy(col) {
  const t = C.treasury(S.cfg, S.D, S.P, S.O);
  return sum(Object.keys(t.held).filter(k => sameCol(k, col)), k => t.held[k]);
}

/* Arrêts du jour : plan automatique, moins les agents retirés, plus les agents ajoutés à la main (own/cfg.tour). */
function stops(now) {
  const col = colName(), t0 = dayStart(now), tk = C.dayKey(now), tour = (S.cfg.tour && S.cfg.tour.d === tk) ? S.cfg.tour : { d: tk, add: [], rm: [] };
  const rk = C.riskRank(active(), S.PROM, S.P, now), byId = {}; rk.forEach(r => { byId[r.a.id] = r; });
  const plan = C.tourPlan(active(), S.PROM, S.P, now, S.cfg.tourMin).filter(r => !(tour.rm || []).includes(r.a.id));
  (tour.add || []).forEach(id => { if (!plan.some(r => r.a.id === id)) { const a = findA(id); if (a && !a.off) plan.push(byId[id] || { a: a, score: 0, why: ['ajouté à la main'], due: false }); } });
  const got = C.collectorDay(col, S.P, S.O, t0, t0 + DAY).lines;
  /* Un agent déjà visité aujourd'hui reste dans la liste (coché), même si son paiement l'a sorti du plan. */
  got.forEach(p => { if (!plan.some(r => r.a.id === p.a)) { const a = findA(p.a); if (a) plan.push(byId[p.a] || { a: a, score: 0, why: [], due: false }); } });
  const list = plan.map(r => ({ r: r, id: r.a.id, n: r.a.n, city: r.a.city, adr: r.a.adr, geo: r.a.geo, tel: r.a.tel, got: sum(got.filter(p => p.a === r.a.id)) }));
  const ord = C.routeOrder(list, S.cfg.tourStart);
  return { list: ord.stops, km: ord.km, located: ord.located, tour: tour };
}

function setTour(tour, patch) { merge('own', 'cfg', { tour: Object.assign({ d: tour.d, add: tour.add || [], rm: tour.rm || [] }, patch) }); }

function tourText(st, url) {
  const col = colName();
  const lines = st.list.map((s, i) => (i + 1) + '. ' + s.n + (s.city ? ' (' + s.city + ')' : '') + ' : reste ' + fmt(s.r.a.c.debt) + (s.tel ? ' · ' + s.tel : '') + (s.r.why.length ? ' · ' + s.r.why.slice(0, 2).join(', ') : ''));
  return 'Tournée du ' + fD(Date.now()) + ' pour ' + col + ' (' + st.list.length + ' agent(s), ' + fmt(sum(st.list, s => Math.max(0, s.r.a.c.debt))) + ' à ramasser)\n' + lines.join('\n') + (url ? '\n\nItinéraire : ' + url : '');
}

export function vTournee() {
  const now = Date.now(), col = colName(), t0 = dayStart(now);
  const st = stops(now), url = C.mapsUrl(st.list, S.cfg.tourStart);
  const today = C.collectorDay(col, S.P, S.O, t0, t0 + DAY), held = heldBy(col);
  const m0 = new Date(now); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  const month = C.collectorDay(col, S.P, S.O, m0.getTime(), now + 1);
  const toGet = sum(st.list, s => Math.max(0, s.r.a.c.debt)), done = st.list.filter(s => s.got > 0).length;

  const stopRow = (s, i) => h('div', { class: 'row', style: 'flex-wrap:wrap' },
    h('span', { class: 'score ' + (s.got > 0 ? 'ok' : s.r.score >= 60 ? 'bad' : s.r.score >= 35 ? 'warn' : 'ok') }, s.got > 0 ? '✓' : String(i + 1)),
    h('button', { class: 'g', style: 'background:none;border:0;text-align:left;padding:0;min-width:0', onclick: () => sheetAgent(s.id) },
      h('b', null, s.n + (s.city ? ' · ' + s.city : '')),
      h('small', null, [s.got > 0 ? 'ramassé ' + fmt(s.got) : null, s.adr || null, s.r.why.slice(0, 2).join(' · ') || null].filter(Boolean).join(' · ') || 'dette en cours')),
    h('div', { class: 'v' }, fmt(s.r.a.c.debt)),
    h('div', { class: 'acts', style: 'flex-basis:100%;justify-content:flex-end;gap:8px' },
    s.tel ? h('a', { class: 'btn s', href: 'tel:' + String(s.tel).replace(/\s/g, ''), 'aria-label': 'Appeler ' + s.n }, icon('phone')) : null,
    h('button', { class: 'btn s p', onclick: () => sheetOp('p', s.id, '', { col: col }) }, 'Encaissé'),
    h('button', { class: 'btn s', 'aria-label': 'Retirer de la tournée', onclick: () => setTour(st.tour, { rm: (st.tour.rm || []).concat(s.id) }) }, icon('x'))));

  const hist = [];
  for (let i = 1; i <= 7; i++) { const a = t0 - i * DAY, d = C.collectorDay(col, S.P, S.O, a, a + DAY); if (d.got || d.exp || d.rem) hist.push({ t: a, d: d }); }

  return [
    h('section', { class: 'hero' }, h('span', { class: 'eyebrow' }, 'Espèces chez ' + col),
      h('div', { class: 'big' }, num(held), h('small', null, 'DA')),
      h('p', { class: 'meta' }, owner() ? 'Ramassé et pas encore remis, carburant déjà déduit.' : 'Argent ramassé, carburant déduit, à remettre à l’administrateur.')),
    h('div', { class: 'kpis k4' },
      kpi('À ramasser aujourd’hui', fmt(toGet)),
      kpi('Ramassé aujourd’hui', fmt(today.got) + (today.agents ? ' · ' + today.agents + ' ag.' : ''), 'neg'),
      kpi('Visités', done + ' / ' + st.list.length),
      kpi('Véhicule ce mois', fmt(month.exp))),
    h('div', { class: 'acts grid' },
      owner() ? h('button', { class: 'btn p', onclick: () => held > 0 ? sheetHandover(col, held) : toast(col + ' n’a pas d’espèces à remettre.') }, icon('wallet'), 'Remise reçue') : null,
      h('button', { class: 'btn', onclick: () => sheetVehicle(col) }, icon('car'), 'Carburant / véhicule'),
      h('button', { class: 'btn', onclick: () => sheetOp('p', null, '', { col: col }) }, icon('plus'), 'Encaissement'),
      owner() ? h('button', { class: 'btn', onclick: sheetTourSettings }, icon('gear'), 'Réglages') : null),
    h('div', { class: 'grid2' },
      h('div', { class: 'stack' },
        cardAct('À visiter aujourd’hui (' + st.list.length + ')', 'Ajouter un agent', () => sheetAddStop(st),
          st.list.length ? h('div', { class: 'rows' }, st.list.map(stopRow)) : h('p', { class: 'empty' }, 'Personne à visiter aujourd’hui : aucun retard, aucune promesse ni jour de règlement.'),
          st.list.length ? h('div', { class: 'acts' },
            url ? h('a', { class: 'btn p', href: url, target: '_blank', rel: 'noopener' }, icon('pin'), 'Itinéraire Google Maps') : null,
            !owner() ? null : h('a', { class: 'btn', href: 'https://t.me/share/url?url=' + encodeURIComponent(url || ' ') + '&text=' + encodeURIComponent(tourText(st, '')), target: '_blank', rel: 'noopener' }, icon('telegram'), 'Envoyer à ' + col),
            h('button', { class: 'btn', onclick: () => copy(tourText(st, url)) }, icon('copy'), 'Copier')) : null,
          st.list.length ? h('p', { class: 'hint' }, (st.located ? st.located + ' agent(s) placés sur la carte, ordre calculé au plus court (' + st.km + ' km à vol d’oiseau). ' : '') +
            (st.located < st.list.length ? (st.list.length - st.located) + ' sans position GPS : ajoutez « Position GPS » dans leur fiche pour un meilleur ordre. ' : '') +
            (st.list.length > 9 ? 'Google Maps n’accepte que 9 à 10 arrêts par lien : les premiers sont dans l’itinéraire.' : '')) : null)),
      h('div', { class: 'stack' },
        card('Encaissé aujourd’hui par ' + col, today.lines.length ? h('div', { class: 'rows' }, today.lines.slice().sort((a, b) => b.t - a.t).map(p => h('div', { class: 'row' },
          h('div', { class: 'g' }, h('b', null, agentName(p.a) + (p.c ? ' · ' + p.c : '')), h('small', null, fTime(p.t) + (p.by === 's' ? ' · par Telegram' : '') + (p.n ? ' · ' + p.n : ''))),
          h('div', { class: 'v neg' }, '+' + num(p.m)),
          owner() || (can('ann') && p.by === 's') ? h('button', { class: 'btn s d', onclick: () => cancelWithReason(Object.assign({ kind: 'pay' }, p)) }, 'Annuler') : null))) : h('p', { class: 'empty' }, 'Aucun encaissement aujourd’hui.')),
        hist.length ? card('7 derniers jours', h('div', { class: 'rows' }, hist.map(x => h('div', { class: 'row' },
          h('div', { class: 'g' }, h('b', null, fD(x.t)), h('small', null, x.d.agents + ' agent(s) · véhicule ' + num(x.d.exp) + ' · remis ' + num(x.d.rem))),
          h('div', { class: 'v' }, num(x.d.got)))))) : null))
  ];
}

function sheetAddStop(st) {
  const ids = new Set(st.list.map(s => s.id)), cand = active().filter(a => !ids.has(a.id) && a.c.debt > 0);
  sheet('Ajouter à la tournée', cand.length ? card(null, h('div', { class: 'rows' }, cand.map(a => h('button', { class: 'row menu', onclick: () => { setTour(st.tour, { add: (st.tour.add || []).concat(a.id), rm: (st.tour.rm || []).filter(x => x !== a.id) }); close(); } },
    h('div', { class: 'g' }, h('b', null, a.n), h('small', null, a.city || '')), h('div', { class: 'v' }, fmt(a.c.debt)))))) : h('p', { class: 'empty' }, 'Tous les agents qui doivent de l’argent sont déjà dans la tournée.'));
}

/* Carburant ou entretien : payé avec l'argent ramassé (déduit des espèces de l'encaisseur) ou depuis la caisse. */
export function sheetVehicle(col) {
  const st = { what: 'Carburant', fromCol: true, pr: { pm: 'cash', ref: '', file: null } }, own = owner();
  const box = h('div', { class: 'form' });
  const draw = () => setKids(box,
    chipRow([['Carburant', 'Carburant'], ['Entretien', 'Entretien'], ['Péage / parking', 'Péage / parking'], ['Autre', 'Autre']], st.what, k => { st.what = k; draw(); }),
    F('Montant', inp('vM', '', { class: 'amt', inputmode: 'text' })), F('Note (km, station…)', inp('vN')),
    own ? chipRow([[true, 'Payé par ' + col + ' avec l’argent ramassé'], [false, 'Payé depuis ma caisse']], st.fromCol, k => { st.fromCol = k; draw(); }, true)
      : h('p', { class: 'hint' }, 'Payé avec l’argent ramassé : le montant est déduit de ce que vous remettez.'),
    proofFields(st.pr, false),
    h('button', { class: 'btn p', onclick: () => {
      const m = C.parseAmt(val('vM')).v; if (!(m > 0)) return toast('Montant invalide.');
      const now = Date.now(), n = [st.what, val('vN')].filter(Boolean).join(' · ');
      withProof(st.pr, C.dayKey(now), x => { delete x.pm; if (!own) delete x.ref; ownOp(Object.assign({ k: 'e', cat: 'veh', m: m, t: now, n: n }, st.fromCol ? { col: col } : {}, x), 'Dépense véhicule enregistrée'); });
      close();
    } }, 'Enregistrer'));
  sheet('Carburant / véhicule', box); draw();
}

function sheetTourSettings() {
  sheet('Réglages de la tournée', h('div', { class: 'form' },
    F('Nom de l’encaisseur (comme dans « Encaissé par »)', inp('tcN', colName())),
    F('Point de départ : adresse, position GPS ou lien Google Maps', inp('tcS', S.cfg.tourStart || '', { placeholder: 'ex. 36.7525, 3.0420' })),
    F('Score minimum pour être visité (0 à 100)', inp('tcM', S.cfg.tourMin == null ? 35 : S.cfg.tourMin, { type: 'number', min: 0, max: 100 })),
    h('p', { class: 'hint' }, 'Sont toujours visités : jour de règlement, promesse du jour, retard de paiement, limite dépassée. Le score vient de « Qui appeler aujourd’hui ».'),
    h('button', { class: 'btn p', onclick: () => { const mn = +val('tcM'); merge('own', 'cfg', { colName: val('tcN'), tourStart: val('tcS'), tourMin: isFinite(mn) ? Math.max(0, Math.min(100, mn)) : 35 }, 'Réglages enregistrés'); close(); } }, 'Enregistrer')));
}

export const tourSummary = () => { const s = stops(Date.now()); return { n: s.list.length, left: s.list.filter(x => !x.got).length, held: heldBy(colName()) }; };
