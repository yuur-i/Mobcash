#!/bin/sh
# Règles de l'accès gérant (supabase-gerant.sql) sur une base Postgres locale.
# Usage : PGHOST=... PGUSER=postgres sh tests/db/gerant.sh
set -e
cd "$(dirname "$0")/../.."
psql -q -c "drop database if exists moby_gerant_test" -c "create database moby_gerant_test"
P="psql -q -o /dev/null -v ON_ERROR_STOP=1 -d moby_gerant_test"
$P -f tests/db/gerant_base.sql
# Vrais textes de merge_doc, op_view, set_operator et col_name.
$P -f supabase-operateur-tournee.sql > /dev/null
$P -f supabase-gerant.sql
$P -f supabase-gerant.sql # relançable
$P -f tests/db/gerant_test.sql
echo "OK : accès gérant"
