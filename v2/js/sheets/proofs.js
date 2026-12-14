/* Mode de paiement, référence et photo de preuve (stockage Supabase « proofs »). */
import { h, chipRow, F, inp, uid } from '../lib.js';
import { X } from '../state.js';
import { sheet, toast } from '../ui.js';

export const PM = [['cash', 'Espèces'], ['baridi', 'BaridiMob / CCP'], ['usdt', 'USDT'], ['comp', 'Compensation']];
export const pmName = k => (PM.find(x => x[0] === k) || [0, ''])[1];
export const canPhoto = () => !!(X.cloud && X.sb);

/* Réduit la photo (1280 px, JPEG) avant l'envoi : une capture fait ~150 Ko au lieu de 3 Mo. */
function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u);
      cv.toBlob(b => b ? res(b) : rej(new Error('image')), 'image/jpeg', 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('image')); };
    img.src = u;
  });
}
export async function uploadProof(file, day) {
  const blob = await shrink(file), path = day + '/' + uid() + '.jpg';
  const r = await X.sb.storage.from('proofs').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (r.error) throw r.error;
  return path;
}

/* Bloc à placer dans un formulaire : chips du mode, référence, photo. st = { pm, ref, file } modifié en place. */
export function proofFields(st, withPm, onchange) {
  const lab = h('span', { class: 'hint' }, st.file ? 'Photo prête : ' + st.file.name : 'Aucune photo');
  return h('div', { class: 'form' },
    withPm ? chipRow(PM, st.pm || 'cash', k => { st.pm = k; onchange && onchange(); }, true) : null,
    F(st.pm === 'usdt' ? 'Référence (hash de transaction)' : st.pm === 'baridi' ? 'Référence du virement' : 'Référence (facultatif)', inp('pfRef', st.ref || '', { oninput: e => { st.ref = e.target.value.trim(); } })),
    canPhoto() ? h('div', { class: 'acts' }, h('label', { class: 'btn s' }, 'Photo de preuve (reçu, capture)',
      h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: e => { st.file = e.target.files && e.target.files[0]; lab.textContent = st.file ? 'Photo prête : ' + st.file.name : 'Aucune photo'; } })), lab) : null);
}

/* Enregistre la photo puis appelle save(patch) avec { ph } ; sans photo, appelle save({}) tout de suite. */
export function withProof(st, day, save) {
  const base = Object.assign({}, st.pm && st.pm !== 'cash' ? { pm: st.pm } : {}, st.ref ? { ref: st.ref } : {});
  if (!st.file) return save(base);
  toast('Envoi de la photo…');
  uploadProof(st.file, day).then(path => save(Object.assign(base, { ph: path })), () => { toast('Photo non envoyée : ligne enregistrée sans photo.'); save(base); });
}

export async function showProof(path) {
  if (!canPhoto()) return;
  const r = await X.sb.storage.from('proofs').createSignedUrl(path, 300);
  if (r.error || !r.data) return toast('Photo indisponible.');
  sheet('Preuve', h('img', { src: r.data.signedUrl, alt: 'Photo de preuve', style: 'max-width:100%;border-radius:14px;border:1px solid var(--line)' }));
}
