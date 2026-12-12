# Mobcash

Registre des agents de recharge (PWA statique, GitHub Pages, données dans Supabase).

- `index.html` : version actuelle (fichier unique).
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
