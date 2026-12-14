/* Relevé public d'un agent (lecture seule) : releve.html?k=<jeton>. */
(function () {
  const C = window.Core, v = document.getElementById('view');
  const num = n => Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ');
  const p2 = n => String(n).padStart(2, '0');
  const fDT = t => { const d = new Date(t); return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  const KIND = { p: 'Versement', w: 'Retrait payé', c: 'Commission déduite', r: 'Correction', d: 'Crédit en votre faveur', o: 'Payé à vous' };
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const fail = msg => { v.replaceChildren(el('section', 'card', msg)); };
  const k = new URLSearchParams(location.search).get('k') || '';
  if (!k) return fail('Lien incomplet. Demandez un nouveau lien à votre fournisseur.');
  fetch(window.MOBCASH_SUPA.url + '/functions/v1/releve?k=' + encodeURIComponent(k))
    .then(r => r.json().then(j => ({ ok: r.ok, j })))
    .then(({ ok, j }) => {
      if (!ok || !j || j.error) return fail(j && j.error === 'lien inconnu ou retiré' ? 'Ce lien n’est plus valable. Demandez un nouveau lien.' : 'Relevé indisponible pour le moment. Réessayez plus tard.');
      const s = j.cashier ? { start: j.start, lines: j.lines, debt: j.debt } : C.publicStatement(j), debt = s.debt;
      const who = j.cashier ? j.cashier + ' (' + j.n + ')' : j.n;
      document.title = 'Relevé ' + who + ' · Mobcash';
      const hero = el('section', 'hero');
      hero.append(el('span', 'eyebrow', who + (debt < 0 ? ' · nous vous devons' : ' · reste à payer')));
      const big = el('div', 'big' + (debt < 0 ? ' owe' : ''), num(Math.abs(debt))); big.append(el('small', null, 'DA')); hero.append(big);
      hero.append(el('p', 'meta', 'À jour le ' + fDT(j.at) + ' · mouvements des 90 derniers jours'));
      const card = el('section', 'card'), rows = el('div', 'rows');
      card.append(el('div', 'sec-h'));
      card.firstChild.append(el('h2', null, 'Mouvements'));
      s.lines.slice().reverse().forEach(l => {
        const r = el('div', 'row' + (l.x ? ' x' : '')), g = el('div', 'g');
        g.append(el('b', null, l.kind === 'open' ? 'Solde de départ' : l.kind === 'dep' ? 'Dépôt' + (l.c ? ' · ' + l.c : '') : (KIND[l.k] || 'Opération') + (l.c ? ' · ' + l.c : '')));
        g.append(el('small', null, fDT(l.t) + (l.x ? ' · annulé' : '')));
        const val = el('div', 'v ' + (l.e > 0 ? 'pos' : l.e < 0 ? 'neg' : ''), (l.e > 0 ? '+' : l.e < 0 ? '−' : '') + num(Math.abs(l.m)));
        val.append(el('small', null, l.bal < 0 ? 'nous vous devons ' + num(-l.bal) : 'reste ' + num(l.bal)));
        r.append(g, val); rows.append(r);
      });
      if (!s.lines.length) rows.append(el('p', 'empty', 'Aucun mouvement sur 90 jours.'));
      card.append(rows);
      const foot = el('p', 'hint', 'Reste au début de la période : ' + num(s.start) + ' DA. Une question ? Écrivez dans votre groupe Telegram.');
      v.replaceChildren(hero, card, foot);
    }, () => fail('Pas de connexion Internet. Réessayez.'));
})();
