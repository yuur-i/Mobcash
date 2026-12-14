-- Tables v2 (copie de structure du projet live) pour tester la migration hors ligne.
create table public.members (uid uuid primary key references auth.users(id), role text, login text, perms jsonb default '{}', created_at timestamptz default now());
create table public.docs (coll text, id text, data jsonb default '{}', updated_at timestamptz default now(), updated_by uuid, primary key (coll, id));
create table public.tg_messages (chat_id bigint, message_id bigint, chat_title text, from_id bigint, from_name text, from_username text, text text, sent_at timestamptz, raw jsonb, created_at timestamptz default now(), primary key (chat_id, message_id));
create table public.tg_events (id bigserial primary key, kind text, chat_id bigint, raw jsonb, created_at timestamptz default now());
create table public.tg_groups (chat_id bigint primary key, title text, agent_id text, cashier text, active boolean default true, remind boolean default true);
create table public.tg_confirmers (tg_user_id bigint, tg_username text, label text);
create table public.tg_deposit_lines (chat_id bigint, message_id bigint, line int, dep_day text, dep_id text, agent_id text, cashier text, amount bigint, confirmed_by bigint, created_at timestamptz default now(), cancelled_at timestamptz, coll text default 'dep', site_paid_at timestamptz, site_ref text, site_status text, site_error text, site_claimed_at timestamptz, primary key (chat_id, message_id, line));
create table public.tg_settings (key text primary key, value text);
create table public.app_config (k text primary key, v text);
create table public.tg_flags (kind text, chat_id bigint, message_id bigint, created_at timestamptz default now(), primary key (kind, chat_id, message_id));
create table public.audit_log (id bigint generated always as identity primary key, at timestamptz default clock_timestamp(), uid uuid, coll text, doc_id text, entry_id text, action text, before jsonb, after jsonb);
create table public.tg_site_map (cashier text primary key, cashdesk_id bigint, note text);
create table public.tg_cards (chat_id bigint, message_id bigint, to_user bigint, card_id bigint, text text, created_at timestamptz default now(), primary key (chat_id, message_id, to_user));
create table public.site_epos (cashdesk_id bigint primary key, name text, balance numeric, is_master boolean default false, deleted boolean default false, updated_at timestamptz default now());
create table public.site_deposits (k text primary key, at_local timestamp, day date generated always as (at_local::date) stored, cashdesk_id bigint, epos_name text, amount numeric, admin_login text, imported_at timestamptz default now());
create table public.site_sync (id int primary key default 1, last_push timestamptz, last_error text, logged_in boolean);
