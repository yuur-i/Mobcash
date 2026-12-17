# Statut du schéma `v3` (décision du 17/12/2026)

**Gelé.** Le schéma relationnel `v3` reste installé sur la base live mais fermé (aucun droit pour `anon` / `authenticated`).
L'app Moby (dossier `app-v3/`, servie sur `/Mobcash/v3/`) lit et écrit les documents v2 (`public.docs` via `merge_doc`),
comme le bot Telegram et la fonction `moby-ops`.

Pourquoi : tout le reste (bot, AutoMob, import automatique, rapprochement) parle le format v2 ; deux bases à garder
synchronisées seraient une source d'écarts. Le schéma `v3` n'est plus mis à jour par `v3.migrer()` et ne doit pas
servir de référence.

Pour le reprendre un jour : relancer `v3.migrer()` puis `v3.comparer()` (0 ligne = 0 écart), appliquer `ouvrir.sql`,
exposer le schéma dans le tableau de bord, puis basculer l'app et le bot ensemble, après la sauvegarde de 23 h 30.
Pour le retirer : `drop schema v3 cascade` (après accord d'adem), rien d'autre n'en dépend.
