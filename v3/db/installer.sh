#!/bin/sh
# Assemble le script d'installation du schéma v3 (schéma + migration + comparateur + verrouillage).
cd "$(dirname "$0")" && cat schema.sql migrer.sql comparer.sql api.sql rls.sql securite.sql | grep -v '^set search_path' > installer.sql
