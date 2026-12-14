# Mobcash v3 : application (Svelte 5 + TypeScript + Vite)

Publiée sur GitHub Pages : https://yuur-i.github.io/Mobcash/v3/ (routes en `#/`).

- `npm ci` puis `npm run dev` : app en local.
- `npm run check` : vérification des types.
- `npm run test:core` : les tests de calcul de la v2 (`tests/core.test.js`, `tests/features.test.js`) lancés sur `src/lib/core.ts`.
- `npm run build` : écrit `index.html` et `assets/` dans `../v3` (à committer avec la PR ; `v3/db` n'est pas touché).

État : maquette des 5 écrans (Accueil, Agents, Saisie, Tournée, Caisse) sur données d'exemple (`src/lib/exemple.ts`).
Le branchement sur le schéma Supabase `v3` viendra quand `v3/db/ouvrir.sql` sera appliqué.
