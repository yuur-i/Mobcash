'use strict';
/* Import automatique (supabase/functions/moby-ops) : un dépôt du site n'est enregistré et annoncé qu'une fois.
   La fonction est chargée telle quelle, avec une fausse base et un faux Telegram. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const C = require('../v2/js/core.js');

const SRC = fs.readFileSync(path.join(__dirname, '../supabase/functions/moby-ops/index.ts'), 'utf8');

function charger(docs, site) {
  const envois = [];
  const tables = {
    site_deposits: () => site, site_epos: () => [{ cashdesk_id: 7, name: 'El Kseur - KMS-PetitCoin', is_master: false }],
    tg_site_map: () => [], tg_deposit_lines: () => [], tg_confirmers: () => [{ tg_user_id: 1 }],
    docs: () => Object.entries(docs).flatMap(([coll, d]) => Object.entries(d).map(([id, data]) => ({ coll, id, data: structuredClone(data) }))),
  };
  const requete = (t) => new Proxy({}, { get: (_, p) => p === 'then' ? (ok) => ok({ data: tables[t](), error: null }) : () => requete(t) });
  const sb = {
    from: requete,
    rpc: async (n, a) => {
      assert.strictEqual(n, 'srv_merge');
      const d = ((docs[a.p_coll] = docs[a.p_coll] || {})[a.p_doc] = docs[a.p_coll][a.p_doc] || { o: {} });
      for (const k in a.p_o) d.o[k] = typeof a.p_o[k] === 'object' ? { ...(d.o[k] || {}), ...a.p_o[k] } : a.p_o[k];
      return { error: null };
    },
  };
  const js = stripTypeScriptTypes(SRC).replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const Deno = { env: { get: () => 'x' }, serve() {} };
  const fetch = async (_, o) => { envois.push(JSON.parse(o.body).text); return { json: async () => ({}) }; };
  const f = new Function('createClient', 'Deno', 'fetch', 'globalThis', js + '\nreturn autoImport;')(() => sb, Deno, fetch, { Core: C });
  return { importer: () => f(false), envois };
}

const KEY = C.eposKey('El Kseur - KMS-PetitCoin');
const t0 = Date.now() - 3600000;
const alger = (t) => new Date(t + 3600000).toISOString().slice(0, 19).replace('T', ' ');
const jour = alger(t0).slice(0, 10);
const T = Date.parse(alger(t0).replace(' ', 'T') + '+01:00');
const site = [{ k: 'a', at_local: alger(t0), cashdesk_id: 7, epos_name: 'El Kseur - KMS-PetitCoin', amount: 50 }];
const vrai = { n: 'Yury', cash: ['KMS-PetitCoin'], ep: { [KEY]: 'KMS-PetitCoin' } };
const supprimee = { n: 'KMS-PetitCoin', del: 1, cash: [], ep: { [KEY]: '' } };
const lignes = (docs) => Object.values(docs.dep || {}).flatMap((d) => Object.values(d.o));

test("une fiche supprimée ne prend pas le dépôt : la saisie du vrai agent est validée, rien n'est ajouté", async () => {
  const docs = { agents: { v: vrai, s: supprimee }, own: { cfg: { autoImp: 1 } }, dep: { [jour]: { o: { d1: { a: 'v', c: 'KMS-PetitCoin', m: 50, t: T - 2000, by: 'o' } } } } };
  const f = charger(docs, site);
  for (let i = 0; i < 3; i++) await f.importer();
  assert.strictEqual(lignes(docs).length, 1);
  assert.ok(docs.dep[jour].o.d1.mg);
  assert.strictEqual(docs.ver[jour].o.d1, 1);
  assert.deepStrictEqual(f.envois, []);
});

test('sans saisie : ajouté et annoncé une seule fois, sur le vrai agent', async () => {
  const docs = { agents: { v: vrai, s: supprimee }, own: { cfg: { autoImp: 1 } }, dep: {} };
  const f = charger(docs, site);
  for (let i = 0; i < 3; i++) await f.importer();
  assert.deepStrictEqual(lignes(docs).map((d) => [d.a, d.m]), [['v', 50]]);
  assert.strictEqual(f.envois.length, 1);
  assert.match(f.envois[0], /KMS-PetitCoin \(Yury\)/);
});

test("une ligne déjà importée puis annulée, ou rangée sur une fiche supprimée, n'est pas rajoutée", async () => {
  const mg = 'm' + alger(t0).replace(/\D/g, '') + KEY.slice(0, 14) + 50;
  for (const l of [{ a: 'v', x: 1 }, { a: 's' }]) {
    const docs = { agents: { v: vrai, s: supprimee }, own: { cfg: { autoImp: 1 } }, dep: { [jour]: { o: { d1: { c: '', m: 50, t: T, by: 'o', mg, ...l } } } } };
    const f = charger(docs, site);
    await f.importer();
    assert.strictEqual(lignes(docs).length, 1);
    assert.deepStrictEqual(f.envois, []);
  }
});
