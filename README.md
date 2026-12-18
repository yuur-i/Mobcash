# Mobcash

Registre des agents de recharge (PWA statique, GitHub Pages, données dans Supabase).

- `index.html` : redirige vers Moby (`v3/`). La toute première version est gardée dans `v1.html` + `core.js` (règles testées : `tests/core-v1.test.js`).
- `v2/` : nouvelle version, même base de données, publiée à côté sur `…/Mobcash/v2/`.

## Structure de la v2

```
v2/
  index.html          coquille de la page (menu, barre d'onglets, feuilles)
  manifest.json, sw.js  installation sur le téléphone, ouverture hors ligne
  css/app.css         système visuel (clair / sombre, jetons de couleurs)
  js/config.js        adresse et clé publique Supabase
  js/core.js          règles de calcul pures (testées : npm test)
  js/vendor/          client Supabase 2.49.4
  js/main.js          démarrage, navigation, rendu
  js/lib.js, state.js, store.js, ui.js, auth.js
  js/views/           Accueil, Agents, Caisse, Plus, Rapports
  js/sheets/          fiche agent, saisie, opérations, trésorerie, imports, réglages, rangement
```

Aucune étape de build : les fichiers sont servis tels quels. Les données (collections
`agents`, `dep`, `pay`, `ver`, `own` dans la table `docs`, comptes dans `members`) gardent
exactement le même format que la version actuelle : les deux versions peuvent tourner en même temps.

## Tests

```
npm test
```

## Mise en ligne (GitHub Pages)

1. Réglages du dépôt, **Settings → Pages** : source **Deploy from a branch**, branche `main`, dossier `/ (root)`.
2. Chaque push sur `main` republie le site en une à deux minutes : `https://yuur-i.github.io/Mobcash/` (version actuelle) et `…/Mobcash/v2/`.
3. Version actuelle : `index.html` et `core.js` vont toujours ensemble. Si vous modifiez `core.js`, augmentez aussi le numéro dans `<script src="core.js?v=N">` de `index.html`, pour que les téléphones rechargent le nouveau fichier.
4. Ne renvoyez pas un ancien `index.html` qui contient encore les règles de calcul en ligne : téléchargez d'abord la version du dépôt avant de la modifier.
5. Sur le téléphone : ouvrir l'adresse puis **Ajouter à l'écran d'accueil**.

La première installation de la base se fait avec le script `supabase-setup.sql` dans Supabase, SQL Editor (ce script n'est pas encore dans le dépôt).

Essai en local : `python3 -m http.server 8000`, puis http://localhost:8000/.
