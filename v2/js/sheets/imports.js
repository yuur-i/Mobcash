/* Imports : groupe Telegram (JSON), site management (Deposit history, Profit report), commissions. */
import { C, h, setKids, num, fmt, fDT, uid, range, sum, DAY, nk, card, kpi, F, val, readJson, readText, chipRow, filePick, icon } from '../lib.js';
import { S, active, findA, agentName, blankAgent } from '../state.js';
import { sheet, close, toast } from '../ui.js';
import { merge, put, done, after, mergeDays } from '../store.js';
import { sheetCommission } from './treasury.js';

const csvPick = (label, onTxt, cls) => filePick(label, '.csv,text/csv,text/plain', e => readText(e, onTxt), cls);

/* ---------- Telegram ---------- */
export function sheetImport() {
  S.sheetAgent = null;
  const st = { parsed: null, open: true, a: '', plan: null };
  const box = h('div', { class: 'form' });
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  function draw() {
    if (!st.parsed) return setKids(box,
      h('p', null, 'Dans Telegram Desktop : ouvrez le groupe de l’agent, menu ⋮, « Exporter l’historique », format JSON, sans médias. Choisissez ensuite le fichier result.json ici.'),
      filePick('Choisir le fichier result.json', '.json,application/json', e => readJson(e, j => {
        st.parsed = C.parseTelegram(j); if (!st.parsed.lines.length) { st.parsed = null; return toast('Aucune ligne de dépôt ou de versement reconnue.'); }
        const m = S.A.find(a => norm(a.n) === norm(st.parsed.name)); st.a = m ? m.id : ''; draw();
      }, toast), 'p'),
      h('p', { class: 'hint' }, 'Lignes reconnues : « 5m zr », « 3 Milano », « Verser 217000 », « Reste 233000 », « Milano rst 75000 ».'));
    st.plan = st.plan || C.planImport(st.parsed.lines, st.open);
    let bal = st.plan.open; const rows = st.plan.rows;
    rows.forEach(l => { if (l.kind === 'dep' && l.on) bal += l.m; if (l.kind === 'pay' && l.on) bal -= l.m; l.bal = bal; if (l.kind === 'reste') { l.calc = bal; l.ok = bal === l.m; } });
    const n = rows.filter(l => l.on).length, bad = rows.filter(l => l.kind === 'reste' && !l.ok).length;
    setKids(box,
      F('Agent concerné', h('select', { onchange: e => { st.a = e.target.value; } }, [h('option', { value: '', selected: !st.a }, 'Créer l’agent « ' + (st.parsed.name || 'Sans nom') + ' »')].concat(S.A.map(a => h('option', { value: a.id, selected: a.id === st.a }, a.n))))),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: st.open, onchange: e => { st.open = e.target.checked; st.plan = null; draw(); } }), 'Partir du premier « Reste » comme solde de départ'),
      h('p', { class: 'hint ' + (bad ? 'bad' : 'ok') }, n + ' lignes à importer · solde de départ ' + fmt(st.plan.open) + ' · reste calculé ' + fmt(bal) + (bad ? ' · ' + bad + ' contrôle(s) « Reste » en écart : décochez ou corrigez les lignes en cause.' : ' · tous les « Reste » du chat concordent.') + (st.parsed.skipped ? ' · ' + st.parsed.skipped + ' messages ignorés.' : '')),
      card(null, h('div', { class: 'rows' }, rows.slice(-300).map(l => {
        if (l.kind === 'reste') return h('div', { class: 'row' }, h('span', { class: 'stripe ' + (l.ok ? 'ok' : 'bad') }), h('div', { class: 'g' }, h('b', null, 'Contrôle « Reste »'), h('small', null, fDT(l.t) + ' · écrit ' + num(l.m) + ' · calculé ' + num(l.calc))), h('div', { class: 'v ' + (l.ok ? 'neg' : 'pos') }, l.ok ? 'OK' : num(l.calc - l.m)));
        if (l.kind === 'cst') return h('div', { class: 'row' }, h('div', { class: 'g' }, h('small', null, fDT(l.t) + ' · ' + l.raw + ' (reste du caissier, non importé)')));
        return h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: l.on, onchange: e => { l.on = e.target.checked; draw(); } }),
          h('div', { class: 'g' }, h('b', null, l.kind === 'dep' ? 'Dépôt' + (l.c ? ' · ' + l.c : '') : 'Paiement'), h('small', null, fDT(l.t) + ' · « ' + l.raw + ' »' + (l.assumed ? ' · lu en millions' : '') + (l.reacted === false ? ' · sans réaction' : ''))),
          h('div', { class: 'v ' + (l.kind === 'dep' ? 'pos' : 'neg') }, (l.kind === 'dep' ? '+' : '−') + num(l.m), h('small', null, 'reste ' + num(l.bal))));
      }))),
      h('button', { class: 'btn p', disabled: !n, onclick: run }, 'Importer ' + n + ' lignes'));
  }
  function run() {
    const rows = st.plan.rows.filter(l => l.on), id = st.a || uid(), ex = st.a ? S.agents[st.a] : null;
    const cash = (ex && ex.cash ? ex.cash.slice() : []), find = c => cash.find(x => norm(x) === norm(c));
    const dep = {}, pay = {};
    rows.forEach(l => {
      const day = C.dayKey(l.t), oid = uid();
      if (l.kind === 'dep') {
        let c = l.c; if (c && norm(c) === norm(st.parsed.name)) c = '';
        if (c) { const f = find(c); if (f) c = f; else { c = c[0].toUpperCase() + c.slice(1); cash.push(c); } }
        (dep[day] = dep[day] || {})[oid] = { a: id, c: c, m: l.m, t: l.t, by: 'o', imp: 1 };
      } else (pay[day] = pay[day] || {})[oid] = { k: 'p', a: id, m: l.m, t: l.t, imp: 1, n: 'Import Telegram' };
    });
    const doc = Object.assign({ n: st.parsed.name || 'Agent importé', lim: S.cfg.defLim || 500000, days: S.cfg.defDays || 3, rd: 5, rw: 2, mine: 20, mode: 'deduct' }, ex || {}, { cash: cash });
    if (st.plan.openT) { doc.open = st.plan.open; doc.openT = st.plan.openT; }
    put('agents', id, doc);
    mergeDays('dep', dep); mergeDays('pay', pay);
    done(rows.length + ' lignes importées');
    sheet('Import en cours', h('p', null, 'Les ' + rows.length + ' lignes sont en cours d’enregistrement. Vous pouvez fermer : la fiche de l’agent se met à jour toute seule.'), h('button', { class: 'btn p', onclick: close }, 'Fermer'));
  }
  sheet('Importer Telegram', box); draw();
}

/* ---------- Site management ---------- */
function mgmtFile(txt, want) {
  const rows = C.parseCsv(txt), kind = C.csvKind(rows);
  if (want === 'profit' && kind === 'history') return toast('Ce fichier est un Deposit history. Choisissez l’export « Profit report ».');
  if (kind === 'history') { const list = C.parseHistory(rows); if (!list.length) return toast('Aucun dépôt dans ce fichier.'); linkEpos(list.map(r => r.epos), map => mgmtHistory(list, map)); }
  else if (kind === 'profit') { const rep = C.parseProfit(rows); if (!rep.list.length) return toast('Aucun total par compte dans ce fichier.'); linkEpos(rep.list.map(r => r.epos), map => mgmtProfit(rep, map)); }
  else toast('Fichier non reconnu : il faut l’export CSV de Deposit history ou de Profit report.');
}

export function sheetCommHub() {
  S.sheetAgent = null;
  const list = S.O.filter(o => o.k === 'm' && !o.x).reverse().slice(0, 40);
  sheet('Commissions', h('p', { class: 'hint' }, 'Sur le site management, exportez « Profit report » en CSV pour le mois complet (du 1er au dernier jour), puis importez-le ici : la commission de chaque agent est enregistrée d’un coup.'),
    h('div', { class: 'acts' }, csvPick('Importer le Profit report', txt => mgmtFile(txt, 'profit'), 'p'), h('button', { class: 'btn', onclick: () => sheetCommission() }, 'Saisir à la main')),
    card('Déjà enregistrées', list.length ? h('div', { class: 'rows' }, list.map(o => h('div', { class: 'row' }, h('div', { class: 'g' }, h('b', null, agentName(o.a)), h('small', null, o.month + ' · total ' + num(o.com) + ' · côté agent ' + num(o.side) + (o.mode === 'cash' ? ' en espèces' : ' déduit'))), h('div', { class: 'v neg' }, '+' + num(o.mine), h('small', null, 'ma part'))))) : h('p', { class: 'empty' }, 'Aucune commission enregistrée pour le moment.')));
}

export function sheetMgmt() {
  S.sheetAgent = null;
  sheet('Site management', h('div', { class: 'form' },
    h('p', null, 'Sur le site management, exportez « Deposit history » ou « Profit report » en CSV, puis choisissez le fichier ici.'),
    csvPick('Choisir le fichier exporté', txt => mgmtFile(txt), 'p'),
    h('ul', { class: 'tips' }, h('li', null, 'Deposit history : compare chaque dépôt du site avec les saisies, valide celles qui correspondent et ajoute celles qui manquent.'), h('li', null, 'Profit report : enregistre la commission créditée pour chaque agent, sans la taper.'), h('li', null, 'Importer deux fois le même fichier ne crée aucun doublon.'))));
}

/* Associe chaque compte du site (EPOS) à un agent ou à un caissier. Retenu pour les fois suivantes. */
function linkEpos(names, then) {
  const HINTS = S.HINTS, nh = S.cfg.nh || {}, map = {}, ign = S.cfg.ign || {}, unknown = [], seen = {};
  S.A.forEach(a => { for (const k in (a.ep || {})) map[k] = { a: a.id, c: a.ep[k] || '' }; });
  const byShort = {};
  S.A.forEach(a => {
    for (const k in (a.ep || {})) byShort[k.slice(-12)] = byShort[k.slice(-12)] || { a: a.id, c: a.ep[k] || '' };
    if (!a.off) { const t = { a: a.id, c: '' }; byShort['n:' + nk(a.n)] = byShort['n:' + nk(a.n)] || t; (a.cash || []).forEach(c => { byShort['n:' + nk(c)] = byShort['n:' + nk(c)] || { a: a.id, c: c }; }); }
  });
  names.forEach(n => {
    const k = C.eposKey(n); if (seen[k]) return; seen[k] = 1; if (map[k]) return; if (ign[k]) { map[k] = null; return; }
    const sh = nk(C.eposParts(n).short), hn = !nh[sh] && HINTS[sh], known = byShort['n:' + sh] || (hn && (hn[1] ? byShort['n:' + nk(hn[1])] : byShort['n:' + nk(hn[0])]));
    if (known) { map[k] = known; return; }
    unknown.push({ k: k, n: C.eposName(n) });
  });
  if (!unknown.length) return then(map);
  const act = active();
  sheet('Relier les comptes du site', h('p', { class: 'hint' }, unknown.length + ' compte(s) du site ne sont pas encore reliés. Vérifiez chaque proposition : ce choix est retenu pour les prochains imports.'),
    h('div', { class: 'form' }, unknown.map((u, i) => {
      const hint = !nh[nk(C.eposParts(u.n).short)] && HINTS[nk(C.eposParts(u.n).short)], sg = C.suggest(u.n, act), pick = hint ? 'h' : sg ? sg.a + '|' + (sg.c ? 'c:' + sg.c : '') : 'new';
      const opts = (hint ? [['h', hint[0] + (hint[1] ? ' — caissier ' + hint[1] : ' — compte principal') + ' (votre liste)']] : []).concat([['new', 'Nouvel agent direct « ' + C.eposParts(u.n).short + ' »']]);
      act.forEach(a => { opts.push([a.id + '|', a.n + ' — compte principal']); (a.cash || []).forEach(c => opts.push([a.id + '|c:' + c, a.n + ' — caissier ' + c])); opts.push([a.id + '|+', a.n + ' — nouveau caissier']); });
      opts.push(['skip', 'Ignorer ce compte']);
      return F(u.n, h('select', { id: 'mp' + i }, opts.map(([v, l]) => h('option', { value: v, selected: v === pick }, l))));
    }),
    h('button', { class: 'btn p', onclick: e => {
      if (e.currentTarget.disabled) return; e.currentTarget.disabled = true;
      const docs = {}, ignP = {};
      unknown.forEach((u, i) => {
        const v = val('mp' + i), pt = C.eposParts(u.n);
        if (v === 'skip') { ignP[u.k] = 1; map[u.k] = null; return; }
        let id, c = '';
        if (v === 'h') {
          const hint = HINTS[nk(pt.short)];
          id = Object.keys(docs).find(i => nk(docs[i].n) === nk(hint[0])) || (S.A.find(a => !a.off && nk(a.n) === nk(hint[0])) || {}).id;
          if (!id) { id = uid(); docs[id] = blankAgent(hint[0], ''); }
          docs[id] = docs[id] || Object.assign({}, S.agents[id]); docs[id].ep = Object.assign({}, docs[id].ep); docs[id].cash = (docs[id].cash || []).slice();
          if (hint[1]) { c = docs[id].cash.find(x => nk(x) === nk(hint[1])) || hint[1]; if (!docs[id].cash.includes(c)) docs[id].cash.push(c); }
        } else if (v === 'new') { id = uid(); docs[id] = blankAgent(pt.short, pt.city); }
        else {
          id = v.split('|')[0]; const r = v.slice(id.length + 1); docs[id] = docs[id] || Object.assign({}, S.agents[id]); docs[id].ep = Object.assign({}, docs[id].ep); docs[id].cash = (docs[id].cash || []).slice();
          if (r === '+') { c = pt.short; if (!docs[id].cash.includes(c)) docs[id].cash.push(c); } else if (r.slice(0, 2) === 'c:') c = r.slice(2);
        }
        docs[id].ep[u.k] = c; map[u.k] = { a: id, c: c };
      });
      Object.keys(docs).forEach(id => put('agents', id, docs[id]));
      if (Object.keys(ignP).length) merge('own', 'cfg', { ign: ignP });
      after(() => then(map));
    } }, 'Enregistrer les liaisons et continuer')));
}

function mgmtHistory(list, map) {
  const lastT = S.D.reduce((m, d) => d.mg && d.t > m ? d.t : m, 0), d0 = range('jour')[0];
  const st = { per: lastT ? 'last' : 'jour', rec: null };
  const box = h('div', { class: 'form' });
  const from = () => st.per === 'last' ? lastT + 1 : st.per === 'jour' ? d0 : st.per === '7j' ? d0 - 6 * DAY : 0;
  function draw() {
    st.rec = st.rec || C.reconcile(list, S.D, map, from());
    const r = st.rec, n = r.miss.filter(x => x.on).length, nm = id => (S.agents[id] && S.agents[id].n) || 'Nouvel agent';
    setKids(box,
      chipRow((lastT ? [['last', 'Depuis le dernier import']] : []).concat([['jour', 'Aujourd’hui'], ['7j', '7 jours'], ['tout', 'Tout le fichier']]), st.per, k => { st.per = k; st.rec = null; draw(); }),
      h('div', { class: 'kpis' }, kpi('Dépôts du site sur la période', String(r.n)), kpi('Déjà importés', String(r.skip)), kpi('Correspondent à une saisie', String(r.match.length), 'neg'), kpi('Manquent dans l’application', String(r.miss.length), r.miss.length ? 'pos' : '')),
      r.ign ? h('p', { class: 'hint' }, r.ign + ' dépôt(s) sur des comptes ignorés.') : null,
      h('p', { class: 'hint' }, 'Un dépôt daté avant le solde de départ d’un agent est gardé dans l’historique sans changer sa dette.'),
      r.miss.length ? card('À ajouter (' + n + ' cochés · ' + fmt(sum(r.miss.filter(x => x.on), x => x.row.m)) + ')', h('div', { class: 'rows' }, r.miss.slice(-400).map(x => h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: x.on, onchange: e => { x.on = e.target.checked; draw(); } }),
        h('div', { class: 'g' }, h('b', null, nm(x.a) + (x.c ? ' · ' + x.c : '')), h('small', null, fDT(x.row.t) + ' · ' + x.row.epos)), h('div', { class: 'v pos' }, '+' + num(x.row.m)))))) : null,
      r.extra.length ? card('Saisies sans dépôt sur le site (' + r.extra.length + ')', h('p', { class: 'hint bad' }, 'Ces lignes sont dans l’application mais pas dans le fichier. Vérifiez puis annulez celles qui sont fausses, depuis la fiche de l’agent.'),
        h('div', { class: 'rows' }, r.extra.map(d => h('div', { class: 'row' }, h('div', { class: 'g' }, h('b', null, agentName(d.a) + (d.c ? ' · ' + d.c : '')), h('small', null, fDT(d.t))), h('div', { class: 'v' }, num(d.m)))))) : null,
      h('button', { class: 'btn p', disabled: !(n || r.match.length), onclick: apply }, 'Valider ' + r.match.length + ' saisie(s) et ajouter ' + n + ' dépôt(s)'));
  }
  let applied = false;
  function apply() {
    if (applied) return; applied = true;
    const r = st.rec, dep = {}, ver = {};
    r.match.forEach(x => { (dep[x.dep.day] = dep[x.dep.day] || {})[x.dep.id] = { mg: x.row.mg }; (ver[x.dep.day] = ver[x.dep.day] || {})[x.dep.id] = 1; });
    const add = r.miss.filter(x => x.on);
    add.forEach(x => { const day = C.dayKey(x.row.t); (dep[day] = dep[day] || {})[uid()] = { a: x.a, c: x.c, m: x.row.m, t: x.row.t, by: 'o', mg: x.row.mg, n: 'Site management' }; });
    mergeDays('dep', dep); mergeDays('ver', ver);
    done(r.match.length + ' validé(s), ' + add.length + ' ajouté(s)');
    sheet('Import terminé', h('p', null, r.match.length + ' saisie(s) validée(s) et ' + add.length + ' dépôt(s) ajouté(s) depuis le site management.'),
      r.extra.length ? h('p', { class: 'hint bad' }, r.extra.length + ' saisie(s) sans dépôt sur le site restent à vérifier.') : null, h('button', { class: 'btn p', onclick: close }, 'Fermer'));
  }
  sheet('Deposit history', box); draw();
}

function mgmtProfit(rep, map) {
  const by = {}; let ign = 0;
  rep.list.forEach(r => { const tg = map[r.key]; if (!tg) { ign += r.credited; return; } const g = by[tg.a] = by[tg.a] || { dep: 0, wd: 0, com: 0 }; g.dep += r.dep; g.wd += r.wd; g.com += r.credited; });
  const rows = Object.keys(by).map(id => {
    const a = findA(id) || Object.assign({ id: id }, S.agents[id] || { n: 'Nouvel agent' }); const g = by[id], c = C.commission(a, 0, 0, Math.round(g.com));
    return { a: a, g: g, c: c, done: S.O.some(o => o.k === 'm' && !o.x && o.a === id && o.month === rep.label) };
  }).sort((x, y) => y.c.com - x.c.com);
  const todo = rows.filter(x => !x.done && x.c.com > 0);
  sheet('Profit report', h('p', null, 'Période du ' + rep.from + ' au ' + rep.to + ' · commission créditée ' + fmt(sum(rows, x => x.c.com)) + ' · ma part ' + fmt(sum(rows, x => x.c.mine))),
    !rep.full ? h('p', { class: 'hint bad' }, 'Ce fichier ne couvre pas un mois complet. Pour la commission versée le 3, exportez le rapport du 1er au dernier jour du mois, sinon elle sera comptée en plusieurs morceaux.') : null,
    ign ? h('p', { class: 'hint' }, 'Comptes ignorés : ' + fmt(ign) + ' de commission non répartie.') : null,
    card(null, h('div', { class: 'tw' }, h('table', null, h('thead', null, h('tr', null, ['Agent', 'Commission', 'Ma part', 'Côté agent', ''].map(t => h('th', null, t)))),
      h('tbody', null, rows.map(x => h('tr', null, h('td', null, x.a.n), h('td', null, num(x.c.com)), h('td', null, num(x.c.mine) + ' (' + (x.a.mine == null ? 20 : x.a.mine) + ' %)'), h('td', null, num(x.c.side)), h('td', null, x.done ? 'déjà saisi' : ''))))))),
    h('p', { class: 'hint' }, 'Vérifiez « ma part » de chaque agent avant d’enregistrer : elle vient de sa fiche. La part côté agent est déduite de sa dette, ou payée en espèces selon sa fiche.'),
    h('div', { class: 'acts' }, h('button', { class: 'btn p', disabled: !todo.length, onclick: () => {
      const now = Date.now(), pay = {}, own = {}, day = C.dayKey(now);
      todo.forEach((x, i) => {
        const op = { k: 'm', a: x.a.id, month: rep.label, dep: Math.round(x.g.dep), wd: Math.round(x.g.wd), com: x.c.com, mine: x.c.mine, side: x.c.side, his: x.c.his, mode: x.a.mode === 'cash' ? 'cash' : 'deduct', t: now + i, src: 'site' };
        if (op.mode === 'deduct' && op.side > 0) { op.payId = uid(); op.payDay = day; pay[op.payId] = { k: 'c', a: x.a.id, m: op.side, t: now + i, n: 'Commission ' + rep.label }; }
        own[uid()] = op;
      });
      if (Object.keys(pay).length) merge('pay', day, { o: pay });
      merge('own', C.monthKey(now), { o: own }, todo.length + ' commission(s) enregistrée(s)'); close();
    } }, 'Enregistrer ' + todo.length + ' commission(s)'), h('button', { class: 'btn', onclick: close }, 'Fermer sans enregistrer')));
}
