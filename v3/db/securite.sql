-- Rien du schéma v3 n'est accessible depuis l'API tant que la construction n'est pas finie.
revoke all on schema v3 from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema v3 from anon, authenticated';
    execute 'revoke all on all tables in schema v3 from anon, authenticated';
    execute 'revoke all on all functions in schema v3 from anon, authenticated';
  end if;
end $$;
revoke execute on all functions in schema v3 from public;
