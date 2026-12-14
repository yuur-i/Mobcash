/* Lien de relevé en lecture seule pour un agent (page releve.html + edge function « releve »). */
import { h } from '../lib.js';
import { S, findA, cName } from '../state.js';
import { sheet, ask, copy } from '../ui.js';
import { put } from '../store.js';

const newTok = () => { const b = new Uint8Array(24); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const urlOf = tok => location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '') + 'releve.html?k=' + tok;
const save = (id, patch, msg) => { const doc = Object.assign({}, S.agents[id], patch); for (const k in patch) if (patch[k] == null) delete doc[k]; put('agents', id, doc, msg); };

export function statementLink(id) {
  S.sheetAgent = null; const a = findA(id); if (!a) return;
  const tok = S.agents[id].tok;
  if (!tok) {
    return sheet('Lien de relevé · ' + a.n, h('p', null, 'Créez un lien secret que l’agent garde : il y voit à tout moment son reste et ses mouvements des 90 derniers jours, sans compte ni mot de passe, en lecture seule.'),
      h('button', { class: 'btn p', onclick: () => { save(id, { tok: newTok() }, 'Lien créé'); setTimeout(() => statementLink(id), 300); } }, 'Créer le lien'));
  }
  const url = urlOf(tok);
  sheet('Lien de relevé · ' + a.n,
    h('p', { class: 'hint' }, 'Envoyez ce lien à l’agent dans son groupe Telegram. Quiconque a le lien voit son relevé : changez-le en cas de doute.'),
    h('textarea', { class: 'in n', rows: 3, readonly: true }, url),
    h('div', { class: 'acts' },
      h('button', { class: 'btn p', onclick: () => copy('Votre relevé Mobcash, à jour à chaque ouverture : ' + url) }, 'Copier pour Telegram'),
      h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener' }, 'Ouvrir'),
      h('button', { class: 'btn', onclick: () => ask('Changer le lien ? L’ancien ne marchera plus.', 'Changer le lien', () => { save(id, { tok: newTok() }, 'Nouveau lien créé'); setTimeout(() => statementLink(id), 300); }) }, 'Changer le lien'),
      h('button', { class: 'btn d', onclick: () => ask('Retirer le lien ? L’agent ne pourra plus voir son relevé.', 'Retirer le lien', () => save(id, { tok: null }, 'Lien retiré')) }, 'Retirer')));
}

/* Lien de relevé d'un caissier : il ne voit que ses dépôts, ses versements et son reste (agents.<id>.ctok.<caissier>). */
export function cashierLink(id, name, back) {
  S.sheetAgent = null; const a = findA(id); if (!a) return;
  const ct = Object.assign({}, S.agents[id].ctok), tok = ct[name], label = cName(a, name);
  const setTok = (v, msg) => { const n = Object.assign({}, S.agents[id].ctok); if (v) n[name] = v; else delete n[name]; put('agents', id, Object.assign({}, S.agents[id], { ctok: n }), msg); setTimeout(() => cashierLink(id, name, back), 300); };
  const ret = back ? h('button', { class: 'btn', onclick: back }, 'Retour') : null;
  if (!tok) return sheet('Lien de relevé · ' + label, h('p', null, 'Créez un lien secret pour ' + label + ' : il y voit à tout moment son reste et ses mouvements des 90 derniers jours, sans voir ceux des autres caissiers de ' + a.n + '.'),
    h('div', { class: 'acts' }, h('button', { class: 'btn p', onclick: () => setTok(newTok(), 'Lien créé') }, 'Créer le lien'), ret));
  const url = urlOf(tok);
  sheet('Lien de relevé · ' + label,
    h('p', { class: 'hint' }, 'Caissier de ' + a.n + '. Quiconque a le lien voit ce relevé : changez-le en cas de doute.'),
    h('textarea', { class: 'in n', rows: 3, readonly: true }, url),
    h('div', { class: 'acts' },
      h('button', { class: 'btn p', onclick: () => copy('Votre relevé Mobcash (' + label + '), à jour à chaque ouverture : ' + url) }, 'Copier pour Telegram'),
      h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener' }, 'Ouvrir'),
      h('button', { class: 'btn', onclick: () => ask('Changer le lien de ' + label + ' ? L’ancien ne marchera plus.', 'Changer le lien', () => setTok(newTok(), 'Nouveau lien créé')) }, 'Changer le lien'),
      h('button', { class: 'btn d', onclick: () => ask('Retirer le lien de ' + label + ' ?', 'Retirer le lien', () => setTok(null, 'Lien retiré')) }, 'Retirer'), ret));
}

/* Tous les liens d'un agent : le sien et ceux de chaque caissier. */
export function allLinks(id) {
  S.sheetAgent = null; const a = findA(id); if (!a) return;
  const ag = S.agents[id], ct = ag.ctok || {}, back = () => allLinks(id);
  const keys = (a.nm ? [] : ['Compte principal']).concat(a.cash || []);
  sheet('Liens de relevé · ' + a.n, h('p', { class: 'hint' }, 'Un lien pour l’agent (tout son compte) et un lien par caissier (seulement ses propres lignes).'),
    h('div', { class: 'rows' },
      h('button', { class: 'row menu', onclick: () => statementLink(id) }, h('div', { class: 'g' }, h('b', null, a.n + ' (agent)'), h('small', null, ag.tok ? 'lien actif' : 'pas de lien')), h('span', { class: 'pill ' + (ag.tok ? 'ok' : '') }, ag.tok ? 'actif' : '—')),
      keys.map(k => h('button', { class: 'row menu', onclick: () => cashierLink(id, k, back) }, h('div', { class: 'g' }, h('b', null, cName(a, k)), h('small', null, ct[k] ? 'lien actif' : 'pas de lien')), h('span', { class: 'pill ' + (ct[k] ? 'ok' : '') }, ct[k] ? 'actif' : '—')))),
    h('button', { class: 'btn', onclick: () => import('./agent.js').then(m => m.sheetAgent(id)) }, 'Retour'));
}
