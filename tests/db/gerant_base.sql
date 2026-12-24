-- Copie réduite de la base live (tables et petites fonctions dont supabase-gerant.sql a besoin). Noms inventés.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
end $$;
create schema auth; grant usage on schema auth to authenticated;
create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.members (uid uuid primary key references auth.users(id), login text, role text not null, perms jsonb not null default '{}', constraint members_role_check check (role in ('owner', 'op')));
create table public.docs (coll text, id text, data jsonb not null, updated_at timestamptz default now(), updated_by uuid, primary key (coll, id));
create table public.tg_settings (key text primary key, value text);
create table public.site_sync (id int primary key, last_push timestamptz, logged_in boolean);
create table public.site_epos (cashdesk_id bigint primary key, name text, balance numeric, is_master boolean default false, deleted boolean default false);
create table public.tg_deposit_lines (chat_id bigint, message_id bigint, line int, dep_day text, dep_id text, agent_id text, cashier text, amount bigint, confirmed_by bigint, created_at timestamptz default now(),
  coll text default 'dep', site_status text, site_error text, primary key (chat_id, message_id, line));
create function public.my_role() returns text language sql stable security definer as $$ select role from public.members where uid = auth.uid() $$;
create function public.my_perm(p text) returns boolean language sql stable security definer as $$ select coalesce((perms ->> p)::int = 1, false) from public.members where uid = auth.uid() $$;
create function public.site_epos_for(c text) returns bigint language sql stable security definer as $$ select cashdesk_id from public.site_epos where name = c and not is_master and not deleted $$;
create function public.jsonb_deep_merge(a jsonb, b jsonb) returns jsonb language sql immutable as $$
  select case when jsonb_typeof(a) = 'object' and jsonb_typeof(b) = 'object' then coalesce((select jsonb_object_agg(k,
    case when jsonb_typeof(a -> k) = 'object' and jsonb_typeof(b -> k) = 'object' then public.jsonb_deep_merge(a -> k, b -> k) when b ? k then b -> k else a -> k end)
    from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) x), '{}'::jsonb) else b end $$;
alter table public.docs enable row level security;
create policy docs_read on public.docs for select to authenticated using (public.my_role() = 'owner' or (public.my_role() = 'op' and coll in ('agents', 'dep', 'pay', 'ver')));
grant select on public.docs to authenticated;

insert into auth.users (id) values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000003');
insert into public.members values ('00000000-0000-0000-0000-000000000001', 'chef@x.dz', 'owner', '{}'), ('00000000-0000-0000-0000-000000000002', 'enc@x.dz', 'op', '{"enc":1}');
insert into public.docs (coll, id, data) values
  ('own', 'cfg', '{"colName":"Karim"}'),
  ('agents', 'g1', '{"n":"Nadir","cash":["Un","Deux","SansSite"],"lim":1000000,"tok":"secret"}'),
  ('agents', 'g2', '{"n":"Autre","cash":["Trois"]}'),
  ('dep', '2026-01-01', '{"o":{"vieux1":{"a":"g1","c":"Un","m":500000,"t":1767265200000,"by":"o"},"autre1":{"a":"g2","c":"Trois","m":77777,"t":1767265200000,"by":"o"}}}');
insert into public.tg_settings values ('site_max_amount', '500000');
insert into public.site_sync values (1, now(), true);
insert into public.site_epos values (1, 'Maitre', 987654, true), (11, 'Un', 1000, false), (12, 'Deux', 2000, false), (13, 'Trois', 3000, false);
