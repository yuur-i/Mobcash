/* Lien de relevé en lecture seule pour un agent (page releve.html + edge function « releve »). */
import { h } from '../lib.js';
import { S, findA } from '../state.js';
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
