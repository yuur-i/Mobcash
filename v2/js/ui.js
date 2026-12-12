/* Interface commune : feuilles (dialogues), confirmations, messages, copie, fichiers. */
import { $, h, icon, setKids } from './lib.js';
import { S, X } from './state.js';

export function note(t) { const n = $('#note'); n.textContent = t || ''; n.classList.toggle('on', !!t); }
let tT;
export function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => e.classList.remove('on'), 2800); }
export function setSync(state, label) { const e = $('#sync'); e.className = 'sync ' + (state || ''); e.lastChild.textContent = label || ''; }

/* Feuilles. Le bouton retour du téléphone ferme la feuille ouverte. */
let pushed = false, ignorePop = false, onClose = null;
export const sheetOpen = () => $('#ov').classList.contains('on');
export function sheet(title, ...body) {
  const sh = $('#sh');
  setKids(sh, h('div', { class: 'sh-h' }, h('h2', { id: 'shTitle' }, title), h('button', { class: 'ib', onclick: close, 'aria-label': 'Fermer' }, icon('x'))), ...body);
  if (!sheetOpen()) {
    $('#ov').classList.add('on'); document.body.style.overflow = 'hidden';
    if (!pushed) { try { history.pushState({ sheet: 1 }, ''); pushed = true; } catch (e) {} }
  }
  sh.scrollTop = 0; onClose = null;
  return sh;
}
export function onSheetClose(fn) { onClose = fn; }
function hide() { $('#ov').classList.remove('on'); document.body.style.overflow = ''; S.sheetAgent = null; const f = onClose; onClose = null; if (f) f(); }
export function close() { if (!sheetOpen()) return; hide(); if (pushed) { pushed = false; ignorePop = true; try { history.back(); } catch (e) { ignorePop = false; } } }
window.addEventListener('popstate', () => { if (ignorePop) { ignorePop = false; return; } if (pushed) { pushed = false; if (sheetOpen()) hide(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetOpen()) close(); });
$('#ov').addEventListener('click', e => { if (e.target.id === 'ov') close(); });

/* Confirmation avant une action lourde. back : feuille à rouvrir après. */
export function ask(text, yes, fn, back) {
  S.sheetAgent = null;
  sheet('Confirmer', h('p', null, text), h('div', { class: 'acts' },
    h('button', { class: 'btn d', onclick: () => { fn(); (back && !/^Supprimer l’agent/.test(yes)) ? back() : close(); } }, yes),
    h('button', { class: 'btn', onclick: () => back ? back() : close() }, 'Retour')));
}

export function copy(text) {
  const done = () => toast('Copié. Collez-le dans Telegram.');
  const fb = () => sheet('Copier', h('p', { class: 'hint' }, 'Sélectionnez le texte puis copiez-le.'), h('textarea', { class: 'in', rows: 10 }, text));
  try { navigator.clipboard.writeText(text).then(done, fb); } catch (e) { fb(); }
}
export function saveFile(name, data, fallback) {
  if (!X.downloads && X.standalone) {
    try {
      const b = data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' }), u = URL.createObjectURL(b), a = h('a', { href: u, download: name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 8000); toast('Fichier téléchargé : ' + name);
    } catch (e) { fallback(); }
    return;
  }
  if (!X.downloads) return fallback();
  X.downloads.save({ filename: name, data: data }).then(() => toast('Fichier enregistré'), e => { if (e && e.code === 'declined') return; fallback(); });
}
