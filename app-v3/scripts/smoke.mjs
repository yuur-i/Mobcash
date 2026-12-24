// Test automatique de Moby avant mise en ligne : ouvre la version construite (../v3) en mode démo dans Chromium,
// visite chaque écran avec les deux rôles (adem et Salim) et échoue à la moindre erreur JavaScript.
// Lancer après `npm run build` :  node scripts/smoke.mjs
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); // dossier du dépôt
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

// Petit serveur statique : /Mobcash/... -> fichiers du dépôt (comme GitHub Pages).
const serveur = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!u.startsWith('/Mobcash/')) { res.writeHead(404); return res.end(); }
  let f = path.join(racine, u.slice('/Mobcash/'.length));
  if (!f.startsWith(racine)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok) => serveur.listen(0, ok));
const BASE = `http://127.0.0.1:${serveur.address().port}/Mobcash/v3/`;

const PAGES = {
  proprietaire: ['accueil', 'payer', 'site', 'dettes', 'plus', 'journal', 'caisse', 'rapports', 'reglages', 'import', 'automob', 'erreurs', 'saisie', 'tournee', 'salim', 'jour', 'audit', 'agent/nouveau', 'agent/a1', 'dettes/a1'],
  operateur: ['accueil', 'tournee', 'payer', 'dettes', 'plus', 'journal', 'saisie', 'automob']
};

const nav = await chromium.launch();
const page = await nav.newPage({ viewport: { width: 400, height: 860 } });
const erreurs = [];
page.on('pageerror', (e) => erreurs.push('pageerror ' + page.url() + ' : ' + e.message));
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const t = m.text();
  if (/Failed to load resource|net::ERR_/i.test(t)) return; // réseau (polices, Supabase) : pas une erreur de Moby
  erreurs.push('console ' + page.url() + ' : ' + t);
});
await page.addInitScript(() => localStorage.setItem('moby-demo', '1'));

let vus = 0;
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForSelector('h1', { timeout: 15000 });
for (const role of ['proprietaire', 'operateur']) {
  if (role === 'operateur') {
    await page.evaluate(() => { location.hash = '#/accueil'; });
    await page.getByRole('button', { name: /Changer de rôle/ }).click();
  }
  for (const p of PAGES[role]) {
    await page.evaluate((h) => { location.hash = '#/' + h; }, p);
    await page.waitForTimeout(350);
    const titre = (await page.locator('header h1').textContent())?.trim();
    if (!titre) erreurs.push(`${role} ${p} : pas de titre`);
    const texte = (await page.locator('main').innerText()).trim();
    if (texte.length < 10) erreurs.push(`${role} ${p} : écran vide`);
    vus++;
  }
}
// Écran du gérant (Sam) : envoyer un dépôt, ramasser, historique, compte.
await page.evaluate(() => { location.hash = '#/accueil'; });
await page.getByRole('button', { name: /Changer de rôle/ }).click();
await page.getByRole('button', { name: /Nadir06/ }).click();
await page.getByRole('button', { name: '50 000 DA', exact: true }).click();
await page.getByRole('button', { name: /^Envoyer 50/ }).click();
await page.getByRole('button', { name: /^Confirmer/ }).click();
await page.getByText(/envoyés à Nadir06/).waitFor({ timeout: 5000 });
await page.getByRole('button', { name: /Lina Bet/ }).first().click();
await page.getByRole('tab', { name: 'Ramasser' }).click();
await page.getByRole('button', { name: /^Ramassé/ }).click();
await page.getByText(/ramassés chez Lina Bet/).waitFor({ timeout: 5000 });
for (const n of ['Historique', 'Compte']) {
  await page.getByRole('button', { name: n, exact: true }).click();
  await page.waitForTimeout(200);
  if ((await page.locator('main').innerText()).trim().length < 10) erreurs.push('gérant ' + n + ' : écran vide');
  vus++;
}
await nav.close();
serveur.close();
if (erreurs.length) {
  console.error(`✘ ${erreurs.length} erreur(s) sur ${vus} écrans :\n` + erreurs.join('\n'));
  process.exit(1);
}
console.log(`✓ ${vus} écrans ouverts sans erreur (adem, Salim et un gérant, mode démo)`);
