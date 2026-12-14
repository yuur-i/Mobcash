/* Site management en direct : soldes réels, état du PC, écarts site ↔ Mobcash, paiement sur le site.
   Les données viennent du programme « Mobcash Payeur » installé dans Chrome sur le PC du propriétaire
   (copie toutes les 5 min). Le paiement passe par la même file que le bot Telegram. */
import { C, h, num, fmt, fD, fTime, card, kpi, chipRow } from '../lib.js';
import { S, X, owner, agentName } from '../state.js';
import { sheet, toast, ask } from '../ui.js';

const ago = t => { const m = Math.round((Date.now() - new Date(t).getTime()) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? 'il y a ' + m + ' min' : 'il y a ' + Math.round(m / 60) + ' h'; };
const PAY_TXT = { pending: 'en attente du PC', paying: 'paiement en cours', paid: 'payé sur le site', error: 'échec' };
const PAY_ERR = {
  introuvable: 'Dépôt introuvable.', annule: 'Ce dépôt est annulé.', sans_caissier: 'Ce dépôt n’a pas de caissier : impossible de savoir qui payer.',
  caissier_inconnu: 'Ce caissier n’existe pas sur le site (ou porte un autre nom).'
};

let day = 'jour', last = null;

/* Demande au PC de payer ce dépôt sur le site (après confirmation). */
export function paySite(d, back) {
  if (!X.cloud || !owner()) return;
  ask('Payer ' + fmt(d.m) + ' à ' + (d.c || '?') + ' sur le site management ? L’argent part réellement du compte master.', 'Payer sur le site', async () => {
    let r; try { r = await X.sb.rpc('app_site_pay', { p_day: d.day, p_dep_id: d.id }); } catch (e) { r = { error: e }; }
    if (r.error) return toast('Demande refusée.');
    const s = r.data;
    if (PAY_ERR[s]) return toast(PAY_ERR[s]);
    toast(s === 'paid' ? 'Déjà payé sur le site.' : s === 'paying' ? 'Paiement déjà en cours.' : 'Envoyé au PC : paiement dans les 15 secondes si le site est ouvert.');
  }, back);
}

export async function sheetSite() {
  S.sheetAgent = null;
  if (!X.cloud || !owner()) return toast('Disponible pour le propriétaire, en mode en ligne.');
  sheet('Site management en direct', h('p', { class: 'hint' }, 'Chargement…'));
  const d0 = new Date(); if (day === 'hier') d0.setDate(d0.getDate() - 1);
  const iso = C.dayKey(d0.getTime());
  let r; try { r = await X.sb.rpc('app_site_state', { p_day: iso }); } catch (e) { r = { error: e }; }
  if (r.error || !r.data) return sheet('Site management en direct', h('p', { class: 'note on' }, 'Impossible de lire les données du site.'));
  last = r.data; render(iso);
}

function render(iso) {
  const st = last, sync = st.sync || {}, epos = st.epos || [], master = epos.find(e => e.master), cash = epos.filter(e => !e.master);
  const fresh = sync.last_push && Date.now() - new Date(sync.last_push).getTime() < 15 * 60000;
  const ok = fresh && sync.logged_in !== false;
  const expected = C.treasury(S.cfg, S.D, S.P, S.O).master;
  const pays = st.pays || [], payBy = {}; pays.forEach(p => { if (!payBy[p.dep_id]) payBy[p.dep_id] = p; });

  /* Dépôts Mobcash du jour, avec leur état de paiement sur le site. */
  const deps = S.D.filter(o => !o.x && o.day === iso).sort((a, b) => b.t - a.t);

  const recon = (st.recon || []).filter(x => x.diff);
  const back = () => render(iso);

  sheet('Site management en direct',
    h('p', { class: 'note on' + (ok ? ' good' : '') },
      ok ? 'PC connecté · dernière copie ' + ago(sync.last_push)
        : !sync.last_push ? 'Le programme « Mobcash Payeur » n’a encore rien envoyé.'
        : sync.logged_in === false ? 'Le site est déconnecté sur le PC : reconnectez-vous (code Reddy). Les paiements sont en pause.'
        : 'Pas de nouvelles du PC depuis ' + ago(sync.last_push).replace('il y a ', '') + ' : PC éteint ou onglet fermé. Les paiements sont en pause.'),
    h('div', { class: 'kpis' },
      kpi('Solde master (site)', master ? fmt(master.balance) : '—'),
      kpi('Solde attendu (Mobcash)', fmt(expected)),
      master ? kpi('Écart', (master.balance - expected >= 0 ? '+' : '−') + fmt(Math.abs(master.balance - expected)), Math.abs(master.balance - expected) > 1 ? 'pos' : '') : null),
    chipRow([['jour', 'Aujourd’hui'], ['hier', 'Hier']], day, k => { day = k; sheetSite(); }),
    card('Écarts site ↔ Mobcash · ' + fD(new Date(iso).getTime()),
      recon.length ? h('div', { class: 'rows' }, recon.map(x => h('div', { class: 'row' },
        h('div', { class: 'g' }, h('b', null, x.epos), h('small', null, x.diff > 0
          ? x.diff + ' paiement(s) de ' + num(x.amount) + ' sur le site, absents de Mobcash'
          : -x.diff + ' dépôt(s) de ' + num(x.amount) + ' dans Mobcash, pas encore payés sur le site')),
        h('div', { class: 'v ' + (x.diff > 0 ? 'pos' : 'neg') }, (x.diff > 0 ? '+' : '−') + num(Math.abs(x.diff) * x.amount)))))
        : h('p', { class: 'empty' }, 'Aucun écart : le site et Mobcash sont d’accord.')),
    card('Dépôts Mobcash du jour', deps.length ? h('div', { class: 'rows' }, deps.map(o => {
      const p = payBy[o.id];
      return h('div', { class: 'row' },
        h('div', { class: 'g' }, h('b', null, agentName(o.a) + (o.c ? ' · ' + o.c : '')),
          h('small', null, fTime(o.t) + (p ? ' · ' + PAY_TXT[p.status] + (p.status === 'error' && p.error ? ' : ' + p.error : '') : ''))),
        h('div', { class: 'v' }, num(o.m)),
        !p || p.status === 'error' ? h('button', { class: 'btn s p', onclick: () => paySite(o, back) }, p ? 'Re-payer' : 'Payer sur le site') : null);
    })) : h('p', { class: 'empty' }, 'Aucun dépôt ce jour-là.')),
    card('Soldes des caissiers sur le site', cash.length ? h('div', { class: 'rows' }, cash.map(e => h('div', { class: 'row' },
      h('div', { class: 'g' }, h('b', null, e.name), h('small', null, 'n° ' + e.id)), h('div', { class: 'v' }, num(e.balance)))))
      : h('p', { class: 'empty' }, 'Pas encore de données.')),
    h('p', { class: 'hint' }, 'Données copiées du site par le programme installé dans Chrome sur votre PC. Un « Re-payer » ne se fait qu’après avoir vérifié le « Deposit history » du site.'));
}
