/* Connexion : Supabase (e-mail + mot de passe) ou comptes locaux (version fichier). */
import { $, h, F, inp, val, readJson } from './lib.js';
import { X } from './state.js';
import { toast } from './ui.js';

const UK = 'mobcash-users';
export const loadUsers = () => { try { X.users = JSON.parse(localStorage.getItem(UK)) || {}; } catch (e) { X.users = {}; } };
export const saveUsers = () => { try { localStorage.setItem(UK, JSON.stringify(X.users)); } catch (e) {} };

/* Empreinte du mot de passe : un verrou d'écran, pas un coffre-fort. Identique à la version précédente. */
export function hash(id, pw) {
  let str = id.toLowerCase() + '\u0001' + pw, out = '';
  for (let r = 0; r < 600; r++) {
    let a = 0xdeadbeef ^ r, b = 0x41c6ce57 ^ r;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    out = (a >>> 0).toString(36) + (b >>> 0).toString(36); str = out + str.slice(0, 40);
  }
  return out;
}

const screen = (title, sub, ...body) => { $('#view').replaceChildren(h('div', { class: 'login' }, h('span', { class: 'logo lg', 'aria-hidden': 'true' }, 'M'), h('h2', null, title), sub ? h('p', { class: 'hint' }, sub) : null, ...body)); const i = $('#view input'); if (i) setTimeout(() => i.focus(), 50); };
const waitClick = (label, text, title) => new Promise(res => screen(title || 'Connexion', null, h('section', { class: 'card stack' }, h('p', null, text), h('button', { class: 'btn p', onclick: () => res() }, label))));

/* ---------- Comptes locaux ---------- */
export function localLogin(applyState, chainThen) {
  return new Promise(res => {
    let sess = null; try { sess = sessionStorage.getItem('mobcash-session'); } catch (e) {}
    const U = X.users;
    if (sess && ((sess === 'owner' && U.admin) || (sess === 'op' && U.op))) return res(sess);
    const done = r => { try { sessionStorage.setItem('mobcash-session', r); } catch (e) {} res(r); };
    const msg = h('p', { class: 'hint bad' });
    if (!U.admin && !U.op) return screen('Bienvenue sur Mobcash', 'Première ouverture sur ce téléphone.',
      h('section', { class: 'card form' }, h('div', { class: 'sec-h' }, h('h2', null, 'Créer le compte administrateur')),
        F('Identifiant', inp('lI', '', { autocapitalize: 'none' })), F('Mot de passe (6 caractères au moins)', inp('lP', '', { type: 'password' })), msg,
        h('button', { class: 'btn p', onclick: () => { const i = val('lI'), p = $('#lP').value; if (i.length < 3 || p.length < 6) { msg.textContent = 'Identifiant de 3 caractères et mot de passe de 6 caractères au minimum.'; return; } U.admin = { id: i, h: hash(i, p) }; saveUsers(); done('owner'); } }, 'Créer le compte administrateur')),
      h('section', { class: 'card form' }, h('div', { class: 'sec-h' }, h('h2', null, 'Je suis opérateur')), h('p', { class: 'hint' }, 'Chargez le fichier d’accès « mobcash-maj… » envoyé par l’administrateur. Il contient votre identifiant et les agents.'),
        h('label', { class: 'btn' }, 'Charger le fichier d’accès', h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: e => readJson(e, j => {
          if (j.app !== 'mobcash-agents' || j.kind !== 'state' || !j.users || !j.users.op) return toast('Ce fichier ne contient pas de compte opérateur.');
          applyState(j); chainThen(() => location.reload());
        }, toast) }))));
    screen('Connexion', null, h('section', { class: 'card form' },
      F('Identifiant', inp('lI', '', { autocapitalize: 'none', autocomplete: 'username' })), F('Mot de passe', inp('lP', '', { type: 'password', autocomplete: 'current-password' })), msg,
      h('button', { class: 'btn p', onclick: () => {
        const i = val('lI'), p = $('#lP').value, hh = hash(i, p);
        if (U.admin && U.admin.id.toLowerCase() === i.toLowerCase() && U.admin.h === hh) return done('owner');
        if (U.op && U.op.id.toLowerCase() === i.toLowerCase() && U.op.h === hh) return done('op');
        msg.textContent = 'Identifiant ou mot de passe incorrect.';
      } }, 'Se connecter')));
  });
}

/* ---------- Supabase ---------- */
export const authMsg = e => {
  const m = String((e && e.message) || '').toLowerCase();
  return m.indexOf('invalid login') >= 0 ? 'E-mail ou mot de passe incorrect.' : m.indexOf('already registered') >= 0 ? 'Un compte existe déjà avec cet e-mail.' : m.indexOf('not confirmed') >= 0 ? 'Compte pas encore validé. Demandez à l’administrateur de recréer votre accès.' : m.indexOf('rate limit') >= 0 ? 'Trop de créations de compte en peu de temps. Attendez une heure et réessayez.' : m.indexOf('password') >= 0 ? 'Mot de passe trop court ou refusé (6 caractères au moins).' : m.indexOf('fetch') >= 0 || m.indexOf('network') >= 0 ? 'Pas de connexion Internet.' : m.indexOf('invalid') >= 0 ? 'Adresse e-mail refusée. Utilisez une vraie adresse.' : 'Connexion impossible : ' + ((e && e.message) || 'erreur inconnue');
};

export async function cloudLogin() {
  const sb = X.sb;
  for (;;) {
    let sess = null; try { sess = (await sb.auth.getSession()).data.session; } catch (e) {}
    if (!sess) { await cloudForm(); continue; }
    if (!(await mfaGate())) continue;
    const w = await sb.rpc('whoami');
    if (w.error) { await waitClick('Réessayer', 'La base n’est pas encore prête ou Internet est coupé. Si c’est la première installation, collez le script « supabase-setup.sql » dans Supabase, SQL Editor, puis touchez Réessayer.', 'Base non prête'); continue; }
    if (w.data) return w.data;
    const ho = await sb.rpc('has_owner');
    if (!ho.error && ho.data === false) { const c = await sb.rpc('claim_owner'); if (!c.error) continue; }
    await waitClick('Se déconnecter', 'Ce compte n’a pas d’accès à l’application. Demandez à l’administrateur de créer votre accès depuis ses Réglages.', 'Accès refusé');
    try { await sb.auth.signOut(); } catch (e) {}
  }
}

function cloudForm() {
  const sb = X.sb;
  return new Promise(async res => {
    const ho = await sb.rpc('has_owner');
    if (ho.error) { await waitClick('Réessayer', 'Impossible de joindre la base. Vérifiez Internet. Si c’est la première installation, collez d’abord le script « supabase-setup.sql » dans Supabase, SQL Editor.', 'Base non prête'); return res(); }
    const first = ho.data === false;
    const msg = h('p', { class: 'hint bad' }), busy = on => { document.querySelectorAll('#view button').forEach(b => { b.disabled = on; }); };
    const go = async create => {
      const email = val('lI').toLowerCase(), pw = $('#lP').value; msg.textContent = '';
      if (!/^\S+@\S+\.\S+$/.test(email) || pw.length < (create ? 6 : 1)) { msg.textContent = create ? 'Saisissez un e-mail valide et un mot de passe de 6 caractères au moins.' : 'Saisissez votre e-mail et votre mot de passe.'; return; }
      busy(true);
      let r = create ? await sb.auth.signUp({ email: email, password: pw }) : await sb.auth.signInWithPassword({ email: email, password: pw });
      if (first && ((r.error && /not confirmed/i.test(r.error.message || '')) || (!r.error && !(r.data && r.data.session)))) {
        await sb.rpc('bootstrap_confirm', { p_email: email }); r = await sb.auth.signInWithPassword({ email: email, password: pw });
      }
      busy(false);
      if (r.error) { msg.textContent = authMsg(r.error); return; }
      if (!r.data || !r.data.session) { msg.textContent = 'Compte créé, mais pas encore validé. Relancez le script « supabase-setup.sql » dans Supabase, SQL Editor, puis touchez « Se connecter ».'; return; }
      res();
    };
    screen(first ? 'Compte administrateur' : 'Connexion', first ? 'Le premier compte créé ici devient l’administrateur. Utilisez votre vraie adresse e-mail.' : 'Connectez-vous avec l’e-mail et le mot de passe de votre accès.',
      h('section', { class: 'card form', onkeydown: e => { if (e.key === 'Enter') go(false); } },
        F('E-mail', inp('lI', '', { type: 'email', autocapitalize: 'none', autocomplete: 'username' })),
        F('Mot de passe', inp('lP', '', { type: 'password', autocomplete: first ? 'new-password' : 'current-password' })), msg,
        first ? h('button', { class: 'btn p', onclick: () => go(true) }, 'Créer le compte administrateur') : null,
        h('button', { class: first ? 'btn' : 'btn p', onclick: () => go(false) }, 'Se connecter')));
  });
}

/* Si la double authentification est activée, demande le code avant d'ouvrir l'application. */
async function mfaGate() {
  const sb = X.sb;
  let a; try { a = (await sb.auth.mfa.getAuthenticatorAssuranceLevel()).data; } catch (e) { return true; }
  if (!a || a.nextLevel !== 'aal2' || a.currentLevel === 'aal2') return true;
  const f = await sb.auth.mfa.listFactors(), tot = ((f.data && f.data.totp) || []).filter(x => x.status === 'verified')[0];
  if (!tot) return true;
  return new Promise(res => {
    const msg = h('p', { class: 'hint bad' });
    const go = async () => {
      const c = await sb.auth.mfa.challenge({ factorId: tot.id }); if (c.error) { msg.textContent = c.error.message; return; }
      const v = await sb.auth.mfa.verify({ factorId: tot.id, challengeId: c.data.id, code: val('lC') });
      if (v.error) { msg.textContent = 'Code refusé. Réessayez avec le code affiché maintenant.'; return; }
      res(true);
    };
    screen('Code de vérification', 'Ouvrez votre appli d’authentification et tapez le code Mobcash.', h('section', { class: 'card form', onkeydown: e => { if (e.key === 'Enter') go(); } },
      F('Code de vérification', inp('lC', '', { inputmode: 'numeric', autocomplete: 'one-time-code' })), msg,
      h('button', { class: 'btn p', onclick: go }, 'Vérifier'),
      h('button', { class: 'btn', onclick: async () => { try { await sb.auth.signOut(); } catch (e) {} res(false); } }, 'Se déconnecter')));
  });
}
