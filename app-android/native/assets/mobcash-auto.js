/* AutoMob : injecté par l'app Android dans chaque page de managment.io.
   1) Page de connexion : remplit identifiant + mot de passe, puis le code Reddy fourni par l'app.
   2) Connecté : payeur (même logique que le script Tampermonkey v2.0 du PC). */
(function () {
  'use strict';
  if (window.__mobcashAuto) return; window.__mobcashAuto = true;
  const N = window.MobcashNative;
  if (!N) return;
  const cfg = JSON.parse(N.config() || '{}');
  const say = (t) => { try { N.status(String(t)); } catch (_) {} console.log('[MobcashAuto]', t); };

  const visible = (el) => !!(el && el.offsetParent !== null && !el.disabled && el.type !== 'hidden');
  const fill = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    el.focus(); setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const submit = (el) => {
    const form = el.form;
    const btn = (form || document).querySelector('button[type=submit], input[type=submit], button:not([type])');
    if (btn && visible(btn)) btn.click(); else if (form && form.requestSubmit) form.requestSubmit();
    else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
  };
  const codeInput = () => {
    const ins = [...document.querySelectorAll('input')].filter(visible).filter((i) => !/password|checkbox|radio|submit|button/.test(i.type));
    return ins.find((i) => i.autocomplete === 'one-time-code' || /code|otp|2fa|token|pin/i.test((i.name || '') + (i.id || '') + (i.placeholder || ''))) ||
      (ins.length === 1 && !document.querySelector('input[type=password]') ? ins[0] : null);
  };

  /* ---------- Connexion ---------- */
  // Le site est une appli Vue : après le mot de passe, le champ du code apparaît SUR LA MÊME PAGE
  // (pas de rechargement). On surveille donc la page en continu au lieu de s'arrêter après le mot de passe.
  window.__mcFillCode = async (code) => {
    const el = codeInput();
    if (el) { fill(el, code); setTimeout(() => submit(el), 300); say('code envoyé au site'); return; }
    // Repli : même appel que le formulaire du site (POST /twoauth/), puis ouverture de l'admin.
    if (!cfg.user || !cfg.pass) return say('champ du code introuvable');
    try {
      const r = await fetch('/twoauth/', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, body: JSON.stringify({ code, login: cfg.user, password: cfg.pass }) });
      const j = JSON.parse((await r.text()) || '{}');
      if (j.success) { say('code accepté'); location.href = '/admin/'; } else say('code refusé : ' + (j.message || 'sans message'));
    } catch (e) { say('envoi du code impossible : ' + e.message); }
  };
  let pwSent = false, codeAsked = 0;
  function loginStep() {
    if (/\/admin\//.test(location.pathname) && !document.querySelector('input[type=password]')) return 'admin';
    const pw = [...document.querySelectorAll('input[type=password]')].find(visible);
    if (pw) {
      if (pwSent) return 'wait';
      if (!cfg.user || !cfg.pass) { say('page de connexion : identifiant non enregistré dans AutoMob'); return 'wait'; }
      const txt = [...document.querySelectorAll('input')].filter(visible).filter((i) => /^(text|email|tel|)$/.test(i.type));
      const user = txt.filter((i) => i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || txt[0];
      if (user) fill(user, cfg.user);
      fill(pw, cfg.pass);
      pwSent = true;
      say('identifiant et mot de passe remplis');
      setTimeout(() => { submit(pw); N.event('LOGIN_SENT'); }, 400);
      return 'wait';
    }
    if (codeInput() && !/\/admin\//.test(location.pathname)) {
      if (Date.now() - codeAsked > 120000) { codeAsked = Date.now(); N.event('NEED_CODE'); say('le site demande le code Reddy'); }
      return 'wait';
    }
    return /signin/.test(location.pathname) ? 'wait' : 'none';
  }
  let ticks = 0, started = false;
  const lt = setInterval(() => {
    const st = loginStep(); ticks++;
    if (st === 'admin' || (st === 'none' && ticks > 10)) { clearInterval(lt); if (!started) { started = true; startPayer(); } }
    else if (ticks > 600) clearInterval(lt); // 10 min sur la page de connexion : on arrête de surveiller
  }, 1000);

  /* ---------- Payeur ---------- */
  function startPayer() {
    if (!cfg.payer) { say('connecté au site'); return; }
    if (!cfg.key) { say('clé payeur manquante dans AutoMob'); return; }
    const SB_URL = cfg.sbUrl, SB_ANON = cfg.sbAnon;
    let SITE_KEY = cfg.key;
    const SUPERAGENT = 133463, MASTER = 173147, EVERY_MS = 3000; // file des paiements interrogée toutes les 3 s
    const rpc = async (fn, args) => {
      const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SB_ANON, Authorization: 'Bearer ' + SB_ANON, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
      const t = await r.text();
      if (!r.ok) throw new Error(fn + ' ' + r.status + ' ' + t);
      return JSON.parse(t || 'null');
    };
    /* Clé payeur : échangée contre la clé actuelle de la base (changement de clé sans rien retaper). */
    const keyRefresh = () => rpc('site_key_refresh', { p_key: SITE_KEY }).then((k) => {
      if (k && k !== SITE_KEY && /^[0-9a-f]{32,128}$/.test(k)) { SITE_KEY = k; try { N.setKey(k); } catch (_) {} say('clé payeur mise à jour'); }
    }).catch(() => {});
    keyRefresh();
    setInterval(keyRefresh, 10 * 60_000); /* l'ancienne clé ne vit qu'une heure après le premier échange */
    /* Journal des erreurs (app_errors), au plus une fois par minute pour le même message. */
    const reported = {};
    const report = (msg) => {
      try { N.error(String(msg)); } catch (_) {}
      const k = String(msg).slice(0, 80), now = Date.now();
      if (reported[k] && now - reported[k] < 60000) return;
      reported[k] = now;
      rpc('log_error_key', { p_key: SITE_KEY, p_src: 'automob', p_msg: String(msg).slice(0, 500), p_info: { page: location.pathname } }).catch(() => {});
    };
    const site = async (path, body) => {
      const r = await fetch(path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, body: JSON.stringify(body) });
      const t = await r.text();
      if (!t) throw new Error('réponse vide du site (HTTP ' + r.status + ')');
      let j; try { j = JSON.parse(t); } catch (_) { throw new Error('réponse non JSON du site (HTTP ' + r.status + ') : ' + t.slice(0, 60)); }
      if (j && j.is_guest) { N.event('DECONNECTE'); throw new Error('DECONNECTE'); }
      return j;
    };
    const norm = (s) => String(s || '').toLowerCase().replace(/^.*? - /, '').replace(/[^a-z0-9]/g, '');
    const amountText = (d) => (d && d.amount) + ' DA → ' + (d && d.cashier);
    let busy = false;
    async function tick() {
      if (busy) return; busy = true;
      try {
        const rows = await rpc('site_claim', { p_key: SITE_KEY });
        if (!rows.length) { if (!(await withdrawTick())) say('payeur actif, en attente (' + new Date().toLocaleTimeString() + ')'); return; }
        const d = rows[0];
        const done = (ok, ref, err) => rpc('site_done', { p_key: SITE_KEY, p_chat: d.chat_id, p_msg: d.message_id, p_line: d.line, p_ok: ok, p_ref: ref || null, p_err: err || null });
        try {
          const amount = Number(d.amount);
          if (!(amount > 0)) return await done(false, null, 'Montant invalide');
          if (d.max_amount && amount > Number(d.max_amount)) return await done(false, null, `Montant > plafond (${d.max_amount} DA) : à faire à la main`);
          const tree = await site('/admin/cashbox/getimperiumtree', { id: SUPERAGENT });
          const root = tree && tree.data && tree.data[String(MASTER)];
          if (!root) return await done(false, null, 'Structure introuvable sur le site');
          const active = (root.children || []).filter((c) => c.isCashdesk && !c.deleted);
          let epos = d.cashdesk_id ? active.find((c) => c.cashdeskId === Number(d.cashdesk_id)) : null;
          if (!epos) {
            const hits = active.filter((c) => norm(c.cashdeskName) === norm(d.cashier));
            if (hits.length !== 1) return await done(false, null, `Caissier « ${d.cashier} » ${hits.length ? 'ambigu' : 'introuvable'} sur le site`);
            epos = hits[0];
          }
          if (amount > Number(root.ostatok)) return await done(false, null, `Solde master insuffisant (${root.ostatok} DA)`);
          say(`dépôt ${amount} DA → ${epos.cashdeskName}…`);
          const res = await site('/admin/cashbox/imperiumreplenish', { agent_from: MASTER, kassa_to: epos.cashdeskId, fingroup_to: epos.finGroupId, summa: amount });
          if (res && res.success) { await done(true, `${epos.cashdeskName} #${epos.cashdeskId} (téléphone)`, null); say(`OK ${amount} DA → ${epos.cashdeskName}`); N.event('PAID:' + amount + ' DA → ' + epos.cashdeskName); setTimeout(() => sync(1), 3000); }
          else { await done(false, null, 'Refusé par le site [téléphone] : ' + ((res && res.message) || 'sans message')); say('refusé par le site'); }
        } catch (e) {
          // Statut incertain : erreur pour vérification manuelle, jamais de nouvel essai automatique.
          await done(false, null, (e.message === 'DECONNECTE' ? 'Site déconnecté' : 'Erreur : ' + e.message) + ' [téléphone] (vérifier Deposit history)');
          say('erreur : ' + e.message);
          report('paiement ' + amountText(d) + ' : ' + e.message);
        }
      } catch (e) { say('erreur file : ' + e.message); report('file des paiements : ' + e.message); } finally { busy = false; }
    }
    /* Retrait du pré-paiement d'un caissier (demandé par adem dans Moby) : imperiumreplenish avec summa négative.
       Lignes coll='wd' via site_claim_wd : le script du PC ne les prend jamais. Renvoie true si une ligne a été traitée. */
    async function withdrawTick() {
      const rows = await rpc('site_claim_wd', { p_key: SITE_KEY });
      if (!rows || !rows.length) return false;
      const d = rows[0];
      const done = (ok, ref, err) => rpc('site_done', { p_key: SITE_KEY, p_chat: d.chat_id, p_msg: d.message_id, p_line: d.line, p_ok: ok, p_ref: ref || null, p_err: err || null });
      try {
        const amount = Number(d.amount);
        if (!(amount > 0)) { await done(false, null, 'Montant invalide'); return true; }
        if (d.max_amount && amount > Number(d.max_amount)) { await done(false, null, `Retrait > plafond (${d.max_amount} DA)`); return true; }
        const tree = await site('/admin/cashbox/getimperiumtree', { id: SUPERAGENT });
        const root = tree && tree.data && tree.data[String(MASTER)];
        const epos = root && (root.children || []).find((c) => c.isCashdesk && !c.deleted && c.cashdeskId === Number(d.cashdesk_id));
        if (!epos) { await done(false, null, `Caissier « ${d.cashier} » introuvable sur le site`); return true; }
        if (amount > Number(epos.ostatok)) { await done(false, null, `Solde du caissier insuffisant (${epos.ostatok} DA)`); return true; }
        say(`retrait ${amount} DA ← ${epos.cashdeskName}…`);
        const res = await site('/admin/cashbox/imperiumreplenish', { agent_from: MASTER, kassa_to: epos.cashdeskId, fingroup_to: epos.finGroupId, summa: -amount });
        if (res && res.success) { await done(true, `Retrait ${epos.cashdeskName} #${epos.cashdeskId} (téléphone)`, null); N.event('PAID:retrait ' + amount + ' DA ← ' + epos.cashdeskName); setTimeout(() => sync(1), 3000); }
        else await done(false, null, 'Retrait refusé par le site : ' + ((res && res.message) || 'sans message'));
      } catch (e) {
        await done(false, null, 'Erreur retrait : ' + e.message + ' (vérifier le solde du caissier, pas de nouvel essai automatique)');
      }
      return true;
    }
    const fmt = (d) => String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
    async function sync(days) {
      try {
        const tree = await site('/admin/cashbox/getimperiumtree', { id: SUPERAGENT });
        const root = tree && tree.data && tree.data[String(MASTER)];
        const epos = [];
        if (root) {
          epos.push({ id: MASTER, name: root.finGroupName || root.label, balance: root.ostatok, master: true, deleted: false });
          for (const c of root.children || []) if (c.isCashdesk) epos.push({ id: c.cashdeskId, name: c.cashdeskName, balance: c.ostatok, master: false, deleted: !!c.deleted });
        }
        const from = new Date(Date.now() - days * 86400000);
        const hist = await site('/en/admin/report/imperiumhistory', { datefrom: '', dateFrom: fmt(from), dateTo: fmt(new Date()), agentId: null, fingroupIds: null, kassaIds: null });
        const seen = {};
        const deps = (hist && hist.data || []).filter((r) => String(r.agentFrom) === String(MASTER)).map((r) => {
          const base = `${r.date}|${r.kassaTo || r.agentTo}|${r.summa_sort}`;
          seen[base] = (seen[base] || 0) + 1;
          return { k: base + '|' + seen[base], date: r.date, kassa: r.kassaTo || null, name: r.kassaName || r.nameAgentTo, amount: r.summa_sort, admin: r.adminLogin };
        });
        await rpc('site_push', { p_key: SITE_KEY, p_epos: epos, p_deps: deps, p_logged_in: true, p_error: null });
        N.event('SYNC_OK');
      } catch (e) {
        if (e.message !== 'DECONNECTE') report('synchronisation : ' + e.message);
        try { await rpc('site_push', { p_key: SITE_KEY, p_epos: null, p_deps: null, p_logged_in: e.message !== 'DECONNECTE', p_error: e.message }); } catch (_) {}
      }
    }
    /* ---------- File de demandes en lecture seule (site_requests) ----------
       La base n'accepte que les actions en liste blanche (site_req_allowed) ; aucune ne déplace d'argent. */
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    function pageInfo(html, path) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const links = [...doc.querySelectorAll('a[href]')].map((a) => ({ t: clean(a.textContent).slice(0, 80), h: a.getAttribute('href') }))
        .filter((l) => l.t && /^\/(en\/)?admin\//.test(l.h || ''));
      const forms = [...doc.querySelectorAll('form')].map((f) => ({
        action: f.getAttribute('action'), method: f.getAttribute('method'),
        fields: [...f.querySelectorAll('input,select,textarea')].filter((i) => i.type !== 'password' && i.type !== 'hidden')
          .map((i) => ({ name: i.name || i.id, type: i.type || i.tagName.toLowerCase(), label: clean((i.labels && i.labels[0] && i.labels[0].textContent) || i.placeholder),
            options: i.tagName === 'SELECT' ? [...i.options].slice(0, 50).map((o) => [o.value, clean(o.textContent)]) : undefined }))
      }));
      const tables = [...doc.querySelectorAll('table')].slice(0, 5).map((t) => ({
        head: [...t.querySelectorAll('thead th, tr:first-child th')].map((h) => clean(h.textContent)),
        rows: [...t.querySelectorAll('tbody tr')].slice(0, 200).map((r) => [...r.cells].map((c) => clean(c.textContent).slice(0, 80)))
      }));
      const buttons = [...doc.querySelectorAll('button, input[type=button], input[type=submit]')].map((b) => clean(b.textContent || b.value)).filter(Boolean).slice(0, 60);
      const js = [...doc.querySelectorAll('script')].map((s) => s.src || s.textContent).join('\n');
      const endpoints = [...new Set((js.match(/["'`]\/(?:en\/)?admin\/[A-Za-z0-9_\/\-]+["'`]/g) || []).map((x) => x.slice(1, -1)))].slice(0, 200);
      const scripts = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')).slice(0, 40);
      return { path, title: clean(doc.title), h1: clean((doc.querySelector('h1,h2') || {}).textContent), links, forms, tables, buttons, endpoints, scripts };
    }
    async function getPage(path) {
      const r = await fetch(path, { credentials: 'include' });
      const html = await r.text();
      if (/\/signin/.test(r.url)) { N.event('DECONNECTE'); throw new Error('DECONNECTE'); }
      return pageInfo(html, path);
    }
    async function runRequest(q) {
      const p = q.params || {};
      if (q.action === 'tree') return await site('/admin/cashbox/getimperiumtree', { id: SUPERAGENT });
      if (q.action === 'history') return await site('/en/admin/report/imperiumhistory', { datefrom: '', dateFrom: p.dateFrom, dateTo: p.dateTo, agentId: null, fingroupIds: null, kassaIds: p.kassaIds || null });
      if (q.action === 'read') {
        // Les rapports du site répondent d'abord {is_polling:true} (avec parfois un guid) : on relance jusqu'au résultat.
        let j = await site(p.path, p.body || {});
        for (let i = 0; i < 15 && j && j.is_polling && !j.is_results; i++) {
          await new Promise((r) => setTimeout(r, 1500));
          j = await site(p.path, j.guid ? { guid: j.guid } : (p.body || {}));
        }
        if (j && typeof j.data === 'string') { try { j.data = JSON.parse(j.data); } catch (_) {} }
        if (j) delete j.columnsTooltips;
        return j;
      }
      if (q.action === 'get') return await getPage(p.path);
      if (q.action === 'discover') {
        const start = await getPage(p.path || '/en/admin/cashbox/imperiumbetstruct');
        const pages = [start];
        const todo = [...new Set(start.links.map((l) => l.h.split('#')[0]))].filter((h) => h && h !== start.path).slice(0, 40);
        for (const h of todo) { try { pages.push(await getPage(h)); } catch (e) { pages.push({ path: h, error: e.message }); } }
        return { menu: start.links, pages };
      }
      throw new Error('action inconnue');
    }
    let reqBusy = false;
    async function reqTick() {
      if (reqBusy) return; reqBusy = true;
      try {
        const rows = await rpc('site_req_claim', { p_key: SITE_KEY });
        if (!rows || !rows.length) return;
        const q = rows[0];
        try { await rpc('site_req_done', { p_key: SITE_KEY, p_id: q.id, p_ok: true, p_result: await runRequest(q), p_error: null }); }
        catch (e) { await rpc('site_req_done', { p_key: SITE_KEY, p_id: q.id, p_ok: false, p_result: null, p_error: e.message }); }
      } catch (_) {} finally { reqBusy = false; }
    }
    setInterval(reqTick, 4000);
    window.__mcSync = () => sync(1);

    setInterval(() => site('/admin/cashbox/getimperiumtree', { id: SUPERAGENT }).catch(() => {}), 4 * 60 * 1000);
    setInterval(() => sync(2), 5 * 60 * 1000);
    sync(3);
    setInterval(tick, EVERY_MS); tick();
    say('payeur démarré');
  }
})();
