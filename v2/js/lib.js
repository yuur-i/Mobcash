/* Outils partagés : construction du DOM, formats, petits composants. */
export const C = window.Core;
export const DAY = C.DAY;
export const $ = s => document.querySelector(s);

/* h('div', { class: 'x', onclick }, enfants…) — les enfants null/false sont ignorés. */
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  kids.flat(9).forEach(c => { if (c == null || c === false) return; e.append(c.nodeType ? c : document.createTextNode(String(c))); });
  return e;
}
export function setKids(node, ...kids) { node.replaceChildren(...kids.flat(9).filter(x => x != null && x !== false)); }
export const frag = (...k) => { const f = document.createDocumentFragment(); setKids(f, ...k); return f; };

/* Formats */
export const num = n => Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ');
export const fmt = n => num(n) + ' DA';
export const sgnFmt = n => (n < 0 ? '−' : '') + fmt(Math.abs(n));
export const p2 = n => String(n).padStart(2, '0');
export const fD = t => { const d = new Date(t); return p2(d.getDate()) + '/' + p2(d.getMonth() + 1); };
export const fDT = t => { const d = new Date(t); return fD(t) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
export const fTime = t => { const d = new Date(t); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const localISO = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const sum = (l, f) => l.reduce((s, o) => s + (f ? f(o) : o.m), 0);
export const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const KIND = { dep: 'Dépôt', p: 'Paiement', w: 'Retrait payé par moi', c: 'Commission déduite', r: 'Correction', d: 'Je lui dois', o: 'Payé à l’agent', open: 'Solde de départ' };
export const MAIN = 'Compte principal', GEN = 'Non réparti';
export const nk = x => C.eposKey(x);

/* Périodes : jour, 7j, mois, prec (mois précédent) */
export function range(per) {
  const d = new Date(); d.setHours(0, 0, 0, 0); const t0 = d.getTime();
  if (per === 'jour') return [t0, t0 + DAY];
  if (per === '7j') return [t0 - 6 * DAY, t0 + DAY];
  const m0 = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  if (per === 'mois') return [m0, t0 + DAY];
  return [new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), m0];
}
export const inR = (o, r) => !o.x && o.t >= r[0] && o.t < r[1];
export const prevMonth = () => { const d = new Date(), pm = new Date(d.getFullYear(), d.getMonth() - 1, 1); return pm.getFullYear() + '-' + p2(pm.getMonth() + 1); };

/* Icônes (traits 1.8, 24×24) */
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  users: 'M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M10 10.5a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5M20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.2a3.25 3.25 0 0 1 0 6.1',
  plus: 'M12 5v14M5 12h14',
  wallet: 'M4 7.5A2.5 2.5 0 0 1 6.5 5H18a1 1 0 0 1 1 1v2M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-3M4 7.5A1.5 1.5 0 0 0 5.5 9H20v6h-4a2 2 0 0 1 0-4h4',
  grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  check: 'M4 12.5 9 17.5 20 6.5',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  percent: 'M19 5 5 19M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M16.5 18a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0',
  merge: 'M6 3v6a6 6 0 0 0 6 6h6M15 12l3 3-3 3M6 21v-6',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  x: 'M6 6l12 12M18 6 6 18',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4',
  back: 'M15 18l-6-6 6-6',
  chev: 'M9 6l6 6-6 6',
  save: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8',
  user: 'M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .9-3 2s1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2',
  car: 'M5 17h14M5 17a2 2 0 1 0 4 0M15 17a2 2 0 1 0 4 0M3 17v-5l2-5h14l2 5v5M3 12h18',
  pin: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  phone: 'M21 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.1 4.2 2 2 0 0 1 3.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L7 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z',
  telegram: 'M21 4 3 11l6 2 2 6 3-4 5 4z',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5'
};
export function icon(name, cls) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', P[name] || P.grid); s.append(p);
  return s;
}

/* Petits composants */
export const card = (title, ...k) => h('section', { class: 'card' }, title ? h('div', { class: 'sec-h' }, h('h2', null, title)) : null, ...k);
export const cardAct = (title, link, fn, ...k) => h('section', { class: 'card' }, h('div', { class: 'sec-h' }, h('h2', null, title), link ? h('button', { class: 'link', onclick: fn }, link) : null), ...k);
export const kpi = (l, v, cls, fn) => h(fn ? 'button' : 'div', { class: 'kpi' + (fn ? ' tap' : ''), onclick: fn }, h('small', null, l), h('b', { class: cls }, v));
export const F = (label, input) => h('label', { class: 'f' }, label, input);
export const inp = (id, v, extra) => h('input', Object.assign({ id: id, value: v == null ? '' : v, autocomplete: 'off' }, extra || {}));
/* Montant saisi dans un formulaire : en DA uniquement (plus de « m »). Espaces et points ignorés. */
export const da = s => { const t = String(s == null ? '' : s).replace(/[\s.  ]/g, '').replace(/(da|dzd)$/i, ''); return /^\d+$/.test(t) ? Number(t) : NaN; };
export const val = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
export const chk = (id, label, checked, onchange) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: id, checked: !!checked, onchange: onchange }), label);
export const chipRow = (opts, cur, onpick, scroll) => h('div', { class: 'chips' + (scroll ? ' scroll' : '') }, opts.map(([k, l]) => h('button', { class: 'chip', 'aria-pressed': String(cur === k), onclick: () => onpick(k) }, l)));
export const seg = (opts, cur, onpick, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, opts.map(([k, l]) => h('button', { 'aria-pressed': String(cur === k), onclick: () => onpick(k) }, l)));
export const menuRow = (ic, label, sub, fn, badge, badgeCls) => h('button', { class: 'row menu', onclick: fn },
  h('span', { class: 'ic' }, icon(ic)), h('div', { class: 'g' }, h('b', null, label), sub ? h('small', null, sub) : null),
  badge ? h('span', { class: 'badge' + (badgeCls ? ' ' + badgeCls : '') }, String(badge)) : null, icon('chev', 'chev'));
export const filePick = (label, accept, onfile, cls) => h('label', { class: 'btn ' + (cls || '') }, label, h('input', { type: 'file', accept: accept, hidden: true, onchange: onfile }));
export function readJson(e, fn, toast) { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { try { fn(JSON.parse(r.result)); } catch (err) { toast('Fichier illisible : ce n’est pas un JSON valide.'); } }; r.readAsText(f); e.target.value = ''; }
export function readText(e, fn) { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => fn(String(r.result)); r.readAsText(f); e.target.value = ''; }
