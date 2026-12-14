/* Réglages : comptes, valeurs par défaut, noms des comptes du site, échanges, sauvegarde, apparence. */
import { C, $, h, p2, fDT, F, inp, val, chk, readJson, filePick, chipRow } from '../lib.js';
import { S, X, PERMS, owner, opName, parseHints } from '../state.js';
import { sheet, close, ask, toast, copy, saveFile } from '../ui.js';
import { merge, put, done } from '../store.js';
import { hash, saveUsers, authMsg } from '../auth.js';
import { sheetMgmt, sheetImport } from './imports.js';

const pickJson = (label, fn, cls) => filePick(label, '.json,application/json', e => readJson(e, fn, toast), cls);

export function sheetSettings() {
  S.sheetAgent = null;
  const U = X.users;
  const sync = X.cloud ? [cloudSettings()] : X.standalone ? [h('h3', null, 'Échange avec ' + (owner() ? 'l’opérateur' : 'l’administrateur')),
    h('p', { class: 'hint' }, owner() ? 'Recevez d’abord les dépôts de l’opérateur, validez-les, puis envoyez-lui la mise à jour (dettes, paiements, limites). La caisse et le bénéfice ne sont jamais envoyés.' : 'Envoyez vos dépôts à l’administrateur en fin de journée, puis chargez la mise à jour qu’il vous renvoie.'),
    h('div', { class: 'acts' }, owner() ? [pickJson('Recevoir les dépôts de l’opérateur', recvOps, 'p'), h('button', { class: 'btn', onclick: sendState }, 'Envoyer la mise à jour à l’opérateur')] : [h('button', { class: 'btn p', onclick: sendOps }, 'Envoyer mes dépôts'), pickJson('Recevoir la mise à jour', recvState)]),
    h('button', { class: 'btn s', onclick: () => { try { sessionStorage.removeItem('mobcash-session'); } catch (e) {} location.reload(); } }, 'Se déconnecter')] : [];
  if (!owner()) return sheet('Mon compte', h('div', { class: 'form' }, sync));
  const op = U.op || { id: '', perms: { det: 1, rel: 1, ann: 1, rep: 0 } };
  const accounts = X.cloud ? [] : X.standalone ? [h('h3', null, 'Compte de l’opérateur'),
    h('div', { class: 'two' }, F('Identifiant', inp('uI', op.id, { autocapitalize: 'none' })), F(U.op ? 'Nouveau mot de passe (vide = inchangé)' : 'Mot de passe', inp('uP', '', { type: 'password' }))),
    PERMS.map(([k, l]) => chk('u_' + k, l, op.perms[k])),
    h('p', { class: 'hint' }, 'Toujours autorisé : saisir un dépôt. Jamais accessible : paiements, validation, caisse, commissions, bénéfice, fiches agents, réglages. Les changements arrivent chez l’opérateur avec la prochaine mise à jour envoyée.'),
    h('button', { class: 'btn', onclick: () => {
      const i = val('uI'), pw = $('#uP').value;
      if (i.length < 3 || (!U.op && pw.length < 6) || (pw && pw.length < 6)) return toast('Identifiant de 3 caractères et mot de passe de 6 caractères au minimum.');
      if (U.admin && i.toLowerCase() === U.admin.id.toLowerCase()) return toast('Choisissez un identifiant différent du vôtre.');
      if (U.op && !pw && i !== U.op.id) return toast('Changer l’identifiant demande de redonner un mot de passe.');
      const perms = {}; PERMS.forEach(([k]) => { perms[k] = $('#u_' + k).checked ? 1 : 0; });
      U.op = { id: i, h: pw ? hash(i, pw) : U.op.h, perms: perms }; saveUsers(); toast('Compte opérateur enregistré');
    } }, 'Enregistrer le compte opérateur'),
    h('h3', null, 'Mon mot de passe'), F('Nouveau mot de passe', inp('uA', '', { type: 'password' })),
    h('button', { class: 'btn', onclick: () => { const pw = $('#uA').value; if (pw.length < 6) return toast('6 caractères au minimum.'); U.admin.h = hash(U.admin.id, pw); saveUsers(); $('#uA').value = ''; toast('Mot de passe changé'); } }, 'Changer mon mot de passe')] : [];
  sheet('Réglages', h('div', { class: 'form' }, sync, accounts,
    h('h3', null, 'Valeurs par défaut des nouveaux agents'),
    h('div', { class: 'two' }, F('Limite (DA)', inp('sL', S.cfg.defLim || 500000, { type: 'number' })), F('Alerte (jours)', inp('sD', S.cfg.defDays || 3, { type: 'number' }))),
    h('button', { class: 'btn', onclick: () => merge('own', 'cfg', { defLim: +val('sL') || 500000, defDays: +val('sD') || 3 }, 'Réglages enregistrés') }, 'Enregistrer les valeurs par défaut'),
    h('h3', null, 'Noms et comptes du site'),
    F('Nom de l’opérateur', inp('sO', S.cfg.opName || '')),
    F('Répartition des comptes du site', h('textarea', { id: 'sH', class: 'in', rows: 8, autocapitalize: 'none', spellcheck: 'false', placeholder: 'compte = Agent / Caissier\ncompteprincipal = Agent' }, S.cfg.hintsTxt || '')),
    h('p', { class: 'hint' }, 'Une ligne par compte du site management : « compte = Agent / Caissier », ou « compte = Agent » pour le compte principal. Sert à proposer le bon agent à l’import et au regroupement. Ces noms restent dans vos données, pas dans le code de la page.'),
    h('button', { class: 'btn', onclick: () => { const t = $('#sH').value, n = Object.keys(parseHints(t)).length; merge('own', 'cfg', { opName: val('sO'), hintsTxt: t }, n + ' compte(s) enregistré(s)'); } }, 'Enregistrer les noms'),
    h('h3', null, 'Données'),
    h('div', { class: 'acts' }, h('button', { class: 'btn p', onclick: sheetMgmt }, 'Importer du site management'), h('button', { class: 'btn', onclick: sheetImport }, 'Importer un groupe Telegram'), h('button', { class: 'btn', onclick: backup }, 'Sauvegarde complète'), pickJson('Restaurer une sauvegarde', restore)),
    h('h3', null, 'Qui fait quoi'),
    h('p', { class: 'hint' }, 'Administrateur (vous) : tout voir, encaisser, valider les dépôts, caisse et bénéfice. Opérateur (' + opName() + ') : saisir les dépôts et voir les dettes. Il ne voit ni la caisse, ni les commissions, ni le bénéfice, et ne peut pas dépasser une limite sans votre accord.'),
    S.local ? h('p', { class: 'hint bad' }, 'Les données sont enregistrées dans le navigateur de ce téléphone. Faites une sauvegarde complète chaque soir.') : X.cloud ? h('p', { class: 'hint' }, 'Les données sont en ligne dans votre projet Supabase et se synchronisent entre les téléphones. Gardez quand même une sauvegarde complète chaque semaine.') : null));
}

/* Apparence : automatique (suit le téléphone), clair ou sombre. */
export function sheetTheme() {
  const cur = (() => { try { return localStorage.getItem('mobcash-theme') || 'auto'; } catch (e) { return 'auto'; } })();
  const set = k => {
    try { if (k === 'auto') localStorage.removeItem('mobcash-theme'); else localStorage.setItem('mobcash-theme', k); } catch (e) {}
    if (k === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = k;
    sheetTheme();
  };
  sheet('Apparence', chipRow([['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']], cur, set), h('p', { class: 'hint' }, 'Automatique suit le réglage du téléphone.'));
}

const stamp = () => C.dayKey(Date.now()) + '-' + p2(new Date().getHours()) + 'h' + p2(new Date().getMinutes());
function sendOps() {
  const dep = {}; let n = 0;
  for (const d in S.dep) for (const id in (S.dep[d].o || {})) if (S.dep[d].o[id].by === 's') { (dep[d] = dep[d] || {})[id] = S.dep[d].o[id]; n++; }
  if (!n) return toast('Aucun dépôt à envoyer.');
  saveFile('mobcash-depots-' + stamp() + '.json', JSON.stringify({ app: 'mobcash-agents', kind: 'ops', at: Date.now(), dep: dep }), () => toast('Téléchargement impossible sur ce navigateur.'));
}
function recvOps(j) {
  if (j.app !== 'mobcash-agents' || j.kind !== 'ops') return toast('Ce n’est pas un fichier de dépôts de l’opérateur.');
  let n = 0;
  Object.keys(j.dep || {}).forEach(d => { const o = {}; for (const id in j.dep[d]) { const op = j.dep[d][id]; if (!op || op.by !== 's' || !(op.m > 0)) continue; if (!(S.dep[d] && S.dep[d].o && S.dep[d].o[id])) n++; o[id] = op; } if (Object.keys(o).length) merge('dep', d, { o: o }); });
  done(n + ' nouveau(x) dépôt(s) reçu(s), à valider sur l’accueil'); close();
}
function sendState() {
  if (!X.users.op) return toast('Créez d’abord le compte de l’opérateur, plus bas.');
  saveFile('mobcash-maj-' + stamp() + '.json', JSON.stringify({ app: 'mobcash-agents', kind: 'state', at: Date.now(), users: { op: X.users.op }, agents: S.agents, dep: S.dep, pay: S.pay, ver: S.ver }), () => toast('Téléchargement impossible sur ce navigateur.'));
}
function recvState(j) {
  if (j.app !== 'mobcash-agents' || j.kind !== 'state') return toast('Ce n’est pas un fichier de mise à jour de l’administrateur.');
  applyState(j); done('Mise à jour du ' + fDT(j.at) + ' chargée'); close();
}
export function applyState(j) {
  if (j.users && j.users.op) { X.users.op = j.users.op; saveUsers(); }
  ['agents', 'pay', 'ver'].forEach(c => Object.keys(j[c] || {}).forEach(id => put(c, id, j[c][id])));
  Object.keys(j.dep || {}).forEach(d => merge('dep', d, j.dep[d]));
}
export function backup() {
  const data = JSON.stringify({ app: 'mobcash-agents', v: 1, at: Date.now(), agents: S.agents, dep: S.dep, pay: S.pay, ver: S.ver, own: S.own });
  saveFile('mobcash-sauvegarde-' + C.dayKey(Date.now()) + '.json', data, () => copy(data));
}
function restore(j) {
  if (j.app !== 'mobcash-agents' || j.kind) return toast('Ce fichier n’est pas une sauvegarde de cette application.');
  ask('Restaurer la sauvegarde du ' + fDT(j.at) + ' ? Les documents du même jour seront remplacés.', 'Restaurer', () => {
    ['agents', 'dep', 'pay', 'ver', 'own'].forEach(c => Object.keys(j[c] || {}).forEach(id => put(c, id, j[c][id])));
    done('Sauvegarde restaurée');
  });
}

/* Réglages en ligne : comptes opérateurs (table members, fonctions set_operator / remove_operator), mot de passe, déconnexion. */
function cloudSettings() {
  const sb = X.sb, box = h('div', { class: 'form' }), ops = h('div', { class: 'form' }, h('p', { class: 'hint' }, 'Chargement des comptes…'));
  const agSel = {};
  const permBoxes = (pre, perms) => {
    const sel = agSel[pre] = new Set((perms && Array.isArray(perms.ag)) ? perms.ag : []);
    return PERMS.map(([k, l]) => chk(pre + k, l, perms && perms[k])).concat([h('span', { class: 'hint' }, 'Agents pour lesquels il peut saisir (aucun choisi = tous) :'),
      h('div', { class: 'chips' }, S.A.filter(a => !a.off).map(a => h('button', { class: 'chip', 'aria-pressed': String(sel.has(a.id)), onclick: e => { if (sel.has(a.id)) sel.delete(a.id); else sel.add(a.id); e.currentTarget.setAttribute('aria-pressed', String(sel.has(a.id))); } }, a.n)))]);
  };
  const readPerms = pre => { const o = {}; PERMS.forEach(([k]) => { o[k] = $('#' + pre + k).checked ? 1 : 0; }); o.ag = Array.from(agSel[pre] || []); return o; };
  async function load() {
    const r = await sb.from('members').select('uid,login,perms,role');
    if (r.error) return ops.replaceChildren(h('p', { class: 'hint bad' }, 'Liste des comptes indisponible.'));
    const list = (r.data || []).filter(m => m.role === 'op');
    ops.replaceChildren(...(list.length ? list.map((m, i) => h('section', { class: 'card form' }, h('div', { class: 'sec-h' }, h('h2', null, m.login || 'Opérateur')), permBoxes('p' + i + '_', m.perms),
      h('div', { class: 'acts' },
        h('button', { class: 'btn s', onclick: async () => { const e = (await sb.rpc('set_operator', { p_uid: m.uid, p_login: m.login, p_perms: readPerms('p' + i + '_') })).error; toast(e ? 'Modification refusée.' : 'Droits enregistrés. Ils s’appliquent à sa prochaine ouverture.'); } }, 'Enregistrer ses droits'),
        h('button', { class: 'btn s d', onclick: () => ask('Retirer l’accès de ' + (m.login || 'cet opérateur') + ' ?', 'Retirer son accès', async () => { const e = (await sb.rpc('remove_operator', { p_uid: m.uid })).error; toast(e ? 'Suppression refusée.' : 'Accès retiré.'); }, sheetSettings) }, 'Retirer son accès')))) : [h('p', { class: 'hint' }, 'Aucun opérateur pour le moment.')]));
  }
  if (owner()) {
    box.append(h('h3', null, 'Opérateurs'), ops, h('h3', null, 'Ajouter un opérateur'),
      h('div', { class: 'two' }, F('Son e-mail', inp('nE', '', { type: 'email', autocapitalize: 'none' })), F('Son mot de passe', inp('nP', '', { type: 'password', autocomplete: 'new-password' }))),
      ...permBoxes('n_', { det: 1, rel: 1, ann: 1, rep: 0 }),
      h('p', { class: 'hint' }, 'Toujours autorisé : saisir un dépôt. Jamais accessible : paiements, validation, caisse, commissions, bénéfice, fiches agents, réglages. Donnez-lui ensuite le lien de l’application, son e-mail et ce mot de passe.'),
      h('button', { class: 'btn p', onclick: async () => {
        const email = val('nE').toLowerCase(), pw = $('#nP').value;
        if (!/^\S+@\S+\.\S+$/.test(email) || pw.length < 6) return toast('E-mail valide et mot de passe de 6 caractères au moins.');
        const cf = window.MOBCASH_SUPA, tmp = window.supabase.createClient(cf.url, cf.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'mobcash-tmp' } });
        const r = await tmp.auth.signUp({ email: email, password: pw });
        if (r.error || !r.data || !r.data.user) return toast(authMsg(r.error));
        if (r.data.user.identities && r.data.user.identities.length === 0) return toast('Un compte existe déjà avec cet e-mail.');
        const e = (await sb.rpc('set_operator', { p_uid: r.data.user.id, p_login: email, p_perms: readPerms('n_') })).error;
        if (e) return toast('Compte créé mais accès non enregistré. Réessayez.');
        $('#nE').value = ''; $('#nP').value = '';
        toast('Opérateur créé. Il peut se connecter.'); load();
      } }, 'Créer le compte opérateur'));
    load();
  }
  box.append(mfaBox());
  box.append(h('h3', null, 'Mon compte'), F('Nouveau mot de passe', inp('uA', '', { type: 'password', autocomplete: 'new-password' })),
    h('div', { class: 'acts' },
      h('button', { class: 'btn', onclick: async () => { const pw = $('#uA').value; if (pw.length < 6) return toast('6 caractères au minimum.'); const e = (await sb.auth.updateUser({ password: pw })).error; if (!e) $('#uA').value = ''; toast(e ? authMsg(e) : 'Mot de passe changé'); } }, 'Changer mon mot de passe'),
      h('button', { class: 'btn', onclick: async () => { try { await sb.auth.signOut(); } catch (e) {} location.reload(); } }, 'Se déconnecter')));
  return box;
}

/* Double authentification (code à 6 chiffres d'une appli comme Google Authenticator), Supabase Auth MFA. */
function mfaBox() {
  const sb = X.sb, box = h('div', { class: 'form' }, h('h3', null, 'Double authentification'), h('p', { class: 'hint' }, 'Chargement…'));
  const head = h('h3', null, 'Double authentification');
  async function draw() {
    const f = await sb.auth.mfa.listFactors();
    const tot = ((f.data && f.data.totp) || []).filter(x => x.status === 'verified');
    if (tot.length) {
      box.replaceChildren(head, h('p', { class: 'hint' }, 'Activée : un code de votre appli d’authentification est demandé à chaque connexion.'),
        h('button', { class: 'btn s d', onclick: () => ask('Désactiver la double authentification ?', 'Désactiver', async () => { const e = (await sb.auth.mfa.unenroll({ factorId: tot[0].id })).error; toast(e ? 'Désactivation refusée : reconnectez-vous avec le code puis réessayez.' : 'Double authentification désactivée'); }, sheetSettings) }, 'Désactiver'));
      return;
    }
    box.replaceChildren(head, h('p', { class: 'hint' }, 'Recommandé pour l’administrateur : même avec votre mot de passe, personne ne peut se connecter sans le code de votre téléphone.'),
      h('button', { class: 'btn', onclick: enroll }, 'Activer'));
  }
  async function enroll() {
    const old = await sb.auth.mfa.listFactors();
    for (const x of ((old.data && old.data.all) || []).filter(x => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id });
    const r = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Mobcash ' + Date.now().toString(36) });
    if (r.error) return toast('Activation impossible : ' + r.error.message);
    const id = r.data.id, msg = h('p', { class: 'hint bad' });
    box.replaceChildren(head, h('p', { class: 'hint' }, '1. Dans Google Authenticator (ou équivalent), ajoutez un compte en scannant ce code, ou tapez la clé.'),
      h('img', { src: r.data.totp.qr_code, alt: 'QR code', style: 'width:180px;height:180px;background:#fff;border-radius:12px;padding:8px' }),
      h('p', { class: 'hint n' }, 'Clé : ' + r.data.totp.secret), F('2. Code à 6 chiffres affiché par l’appli', inp('mfC', '', { inputmode: 'numeric', autocomplete: 'one-time-code' })), msg,
      h('button', { class: 'btn p', onclick: async () => {
        const c = await sb.auth.mfa.challenge({ factorId: id }); if (c.error) { msg.textContent = c.error.message; return; }
        const v = await sb.auth.mfa.verify({ factorId: id, challengeId: c.data.id, code: val('mfC') });
        if (v.error) { msg.textContent = 'Code refusé. Vérifiez l’heure du téléphone et réessayez.'; return; }
        toast('Double authentification activée'); draw();
      } }, 'Vérifier et activer'));
  }
  draw().catch(() => box.replaceChildren(head, h('p', { class: 'hint' }, 'Indisponible pour le moment.')));
  return box;
}
