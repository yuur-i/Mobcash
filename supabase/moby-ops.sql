-- Moby / AutoMob : sécurité et fiabilité (2026-12-17).
-- Appliqué sur le projet live par le connecteur Supabase. Rejouable (create or replace / if not exists).
--  1. Clé payeur : changement sans coupure (site_key_ok, site_key_refresh).
--  2. Santé d'AutoMob : battement toutes les 30 s, commandes à distance (automob_beat, automob_state, automob_command).
--  3. Journal des erreurs de Moby et d'AutoMob (app_errors, log_error, log_error_key, app_errors_recent).
--  4. Import automatique côté serveur : écriture dep/ver par la fonction moby-ops (srv_merge, service role seulement).
--  5. Tâches pg_cron de la fonction moby-ops (import, santé, résumé des erreurs).

-- ---------- 1. Clé payeur ----------
-- Clé valide = clé actuelle, ou ancienne clé tant que site_key_old_until n'est pas dépassé.
create or replace function public.site_key_ok(p_key text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select p_key is not null and (
    p_key = (select value from tg_settings where key = 'site_key')
    or (p_key = (select value from tg_settings where key = 'site_key_old')
        and now() < coalesce((select value::timestamptz from tg_settings where key = 'site_key_old_until'), '-infinity'::timestamptz)))
$$;
revoke all on function public.site_key_ok(text) from public, anon, authenticated;
grant execute on function public.site_key_ok(text) to service_role;

-- AutoMob (nouvelle version) et le script du PC échangent leur clé contre la clé actuelle.
-- Dès qu'un exécutant a pris la nouvelle clé, l'ancienne ne vit plus qu'une heure.
create or replace function public.site_key_refresh(p_key text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare cur text := (select value from tg_settings where key = 'site_key');
begin
  if not public.site_key_ok(p_key) then raise exception 'bad key'; end if;
  if p_key is distinct from cur then
    update tg_settings set value = least(value::timestamptz, now() + interval '1 hour')::text where key = 'site_key_old_until';
  end if;
  return cur;
end $$;
revoke all on function public.site_key_refresh(text) from public;
grant execute on function public.site_key_refresh(text) to anon, authenticated, service_role;

-- Toutes les fonctions de l'exécutant passent par site_key_ok (remplace la comparaison directe).
do $$
declare f record; d text;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('site_claim', 'site_claim_wd', 'site_done', 'site_push', 'site_req_claim', 'site_req_done') loop
    d := pg_get_functiondef(f.oid);
    d := replace(d, 'p_key is null or p_key is distinct from (select value from tg_settings where key=''site_key'')', 'not public.site_key_ok(p_key)');
    execute d;
  end loop;
end $$;

-- ---------- 2. Santé d'AutoMob ----------
create table if not exists public.automob_health (
  device text primary key,
  info jsonb not null default '{}'::jsonb,   -- {status, logged_in, battery, charging, version, last_paid, last_error, old_key}
  beat_at timestamptz not null default now(),
  cmd text, cmd_at timestamptz, cmd_by text, cmd_done_at timestamptz,
  alerted_at timestamptz                      -- dernière alerte Telegram « AutoMob coupé » (une par incident)
);
alter table public.automob_health enable row level security;

create or replace function public.automob_beat(p_key text, p_device text, p_info jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare c text; old boolean;
begin
  if not public.site_key_ok(p_key) then raise exception 'bad key'; end if;
  old := p_key is distinct from (select value from tg_settings where key = 'site_key');
  insert into automob_health as h (device, info, beat_at)
  values (left(coalesce(p_device, 'automob'), 60), coalesce(p_info, '{}'::jsonb) || jsonb_build_object('old_key', old), now())
  on conflict (device) do update set info = excluded.info, beat_at = now();
  -- Un AutoMob qui bat déjà avec la nouvelle clé (réinstallé) : l'ancienne clé ne vit plus qu'une heure.
  if not old then
    update tg_settings set value = (now() + interval '1 hour')::text
     where key = 'site_key_old_until' and value::timestamptz > now() + interval '1 hour';
  end if;
  update automob_health set cmd_done_at = now()
   where device = left(coalesce(p_device, 'automob'), 60) and cmd is not null and cmd_done_at is null
         and cmd_at > now() - interval '10 minutes'
  returning cmd into c;
  return jsonb_build_object('cmd', c, 'refresh_key', old);
end $$;
revoke all on function public.automob_beat(text, text, jsonb) from public;
grant execute on function public.automob_beat(text, text, jsonb) to anon, authenticated, service_role;

create or replace function public.automob_state()
returns table(device text, info jsonb, beat_at timestamptz, age_s integer, cmd text, cmd_at timestamptz, cmd_done_at timestamptz)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not coalesce(public.can_pay_site(), false) then raise exception 'not allowed'; end if;
  return query select h.device, h.info, h.beat_at, extract(epoch from now() - h.beat_at)::int, h.cmd, h.cmd_at, h.cmd_done_at
    from automob_health h where h.beat_at > now() - interval '30 days' order by h.beat_at desc;
end $$;
revoke all on function public.automob_state() from public, anon;
grant execute on function public.automob_state() to authenticated;

-- reload : recharge le site ; relogin : efface la session et se reconnecte ; sync : relit les soldes tout de suite.
create or replace function public.automob_command(p_cmd text, p_device text default null) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not coalesce(public.can_pay_site(), false) then raise exception 'not allowed'; end if;
  if p_cmd not in ('reload', 'relogin', 'sync') then raise exception 'bad command'; end if;
  update automob_health set cmd = p_cmd, cmd_at = now(), cmd_by = auth.uid()::text, cmd_done_at = null
   where (p_device is null and beat_at > now() - interval '30 days') or device = p_device;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.automob_command(text, text) from public, anon;
grant execute on function public.automob_command(text, text) to authenticated;

-- ---------- 3. Journal des erreurs ----------
create table if not exists public.app_errors (
  id bigserial primary key,
  day date not null default (now() at time zone 'Africa/Algiers')::date,
  sig text not null,
  src text not null,            -- moby, automob, bot…
  msg text not null,
  info jsonb,
  uid uuid,
  n integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (sig, day)
);
alter table public.app_errors enable row level security;

create or replace function public._log_error(p_src text, p_msg text, p_info jsonb, p_uid uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare s text := left(coalesce(p_src, '?'), 40); m text := left(coalesce(p_msg, '?'), 500);
begin
  if (select count(*) from app_errors where day = (now() at time zone 'Africa/Algiers')::date) >= 500 then return; end if;
  insert into app_errors as e (sig, src, msg, info, uid)
  values (md5(s || '|' || m), s, m, case when pg_column_size(p_info) < 4000 then p_info end, p_uid)
  on conflict (sig, day) do update set n = e.n + 1, last_at = now(), info = coalesce(excluded.info, e.info), uid = coalesce(excluded.uid, e.uid);
  delete from app_errors where day < (now() at time zone 'Africa/Algiers')::date - 30;
end $$;
revoke all on function public._log_error(text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public._log_error(text, text, jsonb, uuid) to service_role;

create or replace function public.log_error(p_src text, p_msg text, p_info jsonb default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or public.my_role() is null then return; end if;
  perform public._log_error(p_src, p_msg, p_info, auth.uid());
end $$;
revoke all on function public.log_error(text, text, jsonb) from public, anon;
grant execute on function public.log_error(text, text, jsonb) to authenticated;

create or replace function public.log_error_key(p_key text, p_src text, p_msg text, p_info jsonb default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.site_key_ok(p_key) then raise exception 'bad key'; end if;
  perform public._log_error(p_src, p_msg, p_info, null);
end $$;
revoke all on function public.log_error_key(text, text, text, jsonb) from public;
grant execute on function public.log_error_key(text, text, text, jsonb) to anon, authenticated, service_role;

create or replace function public.app_errors_recent(p_days integer default 3)
returns table(day date, src text, msg text, n integer, first_at timestamptz, last_at timestamptz, info jsonb)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if public.my_role() is distinct from 'owner' then raise exception 'owner only'; end if;
  return query select e.day, e.src, e.msg, e.n, e.first_at, e.last_at, e.info from app_errors e
    where e.day >= (now() at time zone 'Africa/Algiers')::date - greatest(0, least(p_days, 30)) order by e.last_at desc limit 200;
end $$;
revoke all on function public.app_errors_recent(integer) from public, anon;
grant execute on function public.app_errors_recent(integer) to authenticated;

-- ---------- 4. Import automatique (fonction moby-ops) ----------
-- Fusionne {o:{id: op}} dans un document dep ou ver (même fusion que merge_doc). Service role seulement.
create or replace function public.srv_merge(p_coll text, p_doc text, p_o jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if p_coll not in ('dep', 'ver') then raise exception 'bad coll'; end if;
  if p_doc !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(p_o) <> 'object' then raise exception 'bad doc'; end if;
  insert into public.docs as d (coll, id, data)
  values (p_coll, p_doc, jsonb_build_object('o', p_o))
  on conflict (coll, id) do update set data = public.jsonb_deep_merge(d.data, excluded.data), updated_at = now();
end $$;
revoke all on function public.srv_merge(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.srv_merge(text, text, jsonb) to service_role;

-- ---------- 5. Tâches planifiées ----------
do $$
declare base text := 'https://uaqevoulcbiphgdmwyev.supabase.co/functions/v1/moby-ops?cron=';
  cmd text := 'select net.http_post(url:=%L, headers:=jsonb_build_object(''x-cron-key'',(select value from public.tg_settings where key=''cron_key''),''content-type'',''application/json''), body:=''{}''::jsonb, timeout_milliseconds:=60000)';
begin
  perform cron.schedule('moby-ops-import', '*/10 * * * *', format(cmd, base || 'import'));
  perform cron.schedule('moby-ops-health', '*/5 * * * *', format(cmd, base || 'health'));
  perform cron.schedule('moby-ops-errors', '5 20 * * *', format(cmd, base || 'errors'));
  -- Profit de la veille par agent : 8 h 15 à Alger, nouvel essai à 9 h 15 et 11 h 15 si AutoMob n'a pas répondu.
  perform cron.schedule('moby-ops-profit', '15 7,8,10 * * *', format(cmd, base || 'profit'));
  -- Commission du mois précédent par caissier, le 3 à 8 h 30 (Alger), nouveaux essais 9 h 30 et 11 h 30.
  -- Rien ne part aux agents tant que tg_settings commission_send ≠ 'on' (adem reçoit l'aperçu).
  perform cron.schedule('moby-ops-commission', '30 7,8,10 3 * *', format(cmd, base || 'commission'));
end $$;

-- ---------- 6. Notifications instantanées (Moby, sans Firebase) ----------
-- Un signal vide (pas de données) sur un canal Realtime dont le nom dérive de la clé payeur :
-- Moby (NotifService/Direct.java) relit ?app=pending dès qu'il le reçoit, au lieu d'attendre 15 s.
create or replace function public.moby_ping() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare k text;
begin
  if TG_TABLE_NAME = 'tg_messages' and coalesce(new.chat_id, 0) >= 0 then return null; end if;
  select value into k from public.tg_settings where key = 'site_key';
  if k is null then return null; end if;
  perform realtime.send(jsonb_build_object('t', TG_TABLE_NAME), 'ping',
    'moby-' || left(encode(sha256(convert_to(k, 'UTF8')), 'hex'), 16), false);
  return null;
exception when others then
  return null; -- jamais bloquer l'enregistrement d'un message pour une notification
end $$;
revoke all on function public.moby_ping() from public, anon, authenticated;

drop trigger if exists moby_ping_msg on public.tg_messages;
create trigger moby_ping_msg after insert on public.tg_messages for each row execute function public.moby_ping();
drop trigger if exists moby_ping_dec on public.tg_decisions;
create trigger moby_ping_dec after insert on public.tg_decisions for each row execute function public.moby_ping();

-- ---------- 7. Changement de clé payeur (à lancer une fois, après le bot v27) ----------
-- L'ancienne clé reste valable 30 jours (site_key_old_until) ; dès qu'AutoMob a pris la nouvelle
-- (site_key_refresh avec l'ancienne), elle ne vaut plus qu'une heure. Rien à recopier à la main.
-- insert into public.tg_settings(key, value)
--   select 'site_key_old', value from public.tg_settings where key = 'site_key'
--   on conflict (key) do update set value = excluded.value;
-- insert into public.tg_settings(key, value) values ('site_key_old_until', (now() + interval '30 days')::text)
--   on conflict (key) do update set value = excluded.value;
-- update public.tg_settings set value = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where key = 'site_key';
