/* Rapport mensuel imprimable (Imprimer → Enregistrer en PDF). */
import { C, h, num, fmt, range, inR, sum } from '../lib.js';
import { S, opName } from '../state.js';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function monthlyReport(per) {
  const r = range(per), d0 = new Date(r[0]), label = MOIS[d0.getMonth()] + ' ' + d0.getFullYear();
  const pr0 = range('prec'), prevR = per === 'prec' ? [new Date(d0.getFullYear(), d0.getMonth() - 1, 1).getTime(), r[0]] : pr0;
  const tot = rr => { const ds = S.D.filter(o => inR(o, rr)), ps = S.P.filter(o => inR(o, rr) && o.k === 'p'); return { dep: sum(ds), enc: sum(ps), n: ds.length, pr: C.treasury(S.cfg, S.D, S.P, S.O, rr).profit }; };
  const cur = tot(r), prv = tot(prevR);
  const delta = (a, b) => b ? ((a - b) / Math.abs(b) * 100 >= 0 ? '+' : '') + Math.round((a - b) / Math.abs(b) * 100) + ' %' : '';
  const t = C.treasury(S.cfg, S.D, S.P, S.O), act = S.A.filter(a => !a.off), debt = sum(act.filter(a => a.c.debt > 0), a => a.c.debt);
  const rows = act.map(a => {
    const ds = S.D.filter(o => inR(o, r) && o.a === a.id), ps = S.P.filter(o => inR(o, r) && o.a === a.id && o.k === 'p');
    const com = S.O.filter(o => o.k === 'm' && !o.x && o.a === a.id && o.t >= r[0] && o.t < r[1]);
    return { a: a, dep: sum(ds), enc: sum(ps), mine: sum(com, o => o.mine), end: C.balAt(a.c, r[1] - 1) };
  }).filter(x => x.dep || x.enc || x.end).sort((x, y) => y.dep - x.dep);
  const line = (l, a, b) => h('tr', null, h('td', null, l), h('td', null, num(a)), h('td', null, b == null ? '' : num(b)), h('td', null, b == null ? '' : delta(a, b)));
  const rep = h('div', { class: 'report' },
    h('h1', null, 'Mobcash · rapport de ' + label),
    h('p', { class: 'muted' }, 'Édité le ' + new Date().toLocaleString('fr-FR')),
    h('h2', null, 'Résumé'),
    h('table', null, h('thead', null, h('tr', null, ['', label, 'Mois précédent', 'Évolution'].map(x => h('th', null, x)))), h('tbody', null,
      line('Dépôts (DA)', cur.dep, prv.dep), line('Encaissé (DA)', cur.enc, prv.enc), line('Nombre de dépôts', cur.n, prv.n),
      line('Ma part des commissions', cur.pr.com, prv.pr.com), line('Gain de change USDT', cur.pr.fx, prv.pr.fx),
      line('Salaire ' + opName(), cur.pr.sal, prv.pr.sal), line('Frais', cur.pr.frais, prv.pr.frais), line('Bénéfice net', cur.pr.net, prv.pr.net))),
    h('h2', null, 'Situation aujourd’hui'),
    h('table', null, h('tbody', null, line('Dû par les agents', debt), line('Caisse (espèces)', t.cash), line('Solde management attendu', t.master), line('Capital en circulation', t.cash + t.master + debt))),
    h('h2', null, 'Par agent'),
    h('table', null, h('thead', null, h('tr', null, ['Agent', 'Dépôts', 'Encaissé', 'Ma commission', 'Reste en fin de mois'].map(x => h('th', null, x)))),
      h('tbody', null, rows.map(x => h('tr', null, h('td', null, x.a.n), h('td', null, num(x.dep)), h('td', null, num(x.enc)), h('td', null, num(x.mine)), h('td', null, num(x.end)))))),
    cur.pr.perso ? h('p', { class: 'muted' }, 'Retraits personnels (hors bénéfice) : ' + fmt(cur.pr.perso)) : null);
  document.querySelectorAll('.report').forEach(e => e.remove());
  document.body.append(rep); document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); rep.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}
