#!/bin/sh
# Test hors ligne : base Postgres locale, tables v2 fictives, installation v3, migration, comparateur (doit rendre 0 ligne).
# Usage : PGHOST=/tmp PGUSER=postgres sh v3/db/test/run.sh
set -e
cd "$(dirname "$0")/.."
./installer.sh
psql -q -c "drop database if exists mobcash_v3_test" -c "create database mobcash_v3_test"
psql -q -v ON_ERROR_STOP=1 -d mobcash_v3_test -c "create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('test.uid', true), '')::uuid \$\$; do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if; end \$\$;"
psql -q -v ON_ERROR_STOP=1 -d mobcash_v3_test -f test/v2_stub.sql -f test/fixture.sql -f installer.sql
psql -At -v ON_ERROR_STOP=1 -d mobcash_v3_test -c "select v3.migrer()"
n=$(psql -At -d mobcash_v3_test -c "select count(*) from v3.comparer()")
psql -d mobcash_v3_test -c "select * from v3.comparer()"
[ "$n" = 0 ] && echo "OK : zéro écart" || { echo "ÉCHEC : $n écart(s)"; exit 1; }
psql -q -v ON_ERROR_STOP=1 -d mobcash_v3_test -f ouvrir.sql
psql -At -v ON_ERROR_STOP=1 -d mobcash_v3_test -f test/api_test.sql | tail -1
