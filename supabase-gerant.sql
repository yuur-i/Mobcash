-- Accès « gérant » (demande d'adem, 24/12/2026) : un gérant comme Sam envoie lui-même des dépôts à SES caissiers
-- et note lui-même les espèces qu'il ramasse chez eux.
--
-- Rôle « ger » dans members, perms = { a: id de l'agent, col: nom de l'encaisseur, pay, enc, max, jour }.
--   pay / enc : droit d'envoyer un dépôt / de ramasser (0 ou 1)
--   max       : plafond par dépôt (DA)          jour : plafond par jour (DA)
-- Un gérant ne lit AUCUNE table : tout passe par les fonctions ci-dessous, qui ne rendent que son compte.
-- Ramassage : même écriture que Salim (pay k:'p' avec col). La dette baisse, les espèces restent « chez Sam »
-- jusqu'à la remise à adem (own k:'h', même col). La limite de dette compte la dette + ces espèces.
-- Peut être relancé sans risque.

alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('owner', 'op', 'ger'));

-- merge_doc et op_view laissaient passer tout rôle autre que « op » : on les ferme aux rôles inconnus d'elles.
do $do$
declare f text; g text;
begin
  f := pg_get_functiondef('public.merge_doc(text,text,jsonb)'::regprocedure);
  if position('v_role not in (''owner'', ''op'')' in f) = 0 then
    g := replace(f, 'if v_role is null then', 'if v_role is null or v_role not in (''owner'', ''op'') then');
    if g = f then raise exception 'merge_doc : texte inattendu'; end if;
    execute g;
  end if;
  f := pg_get_functiondef('public.op_view()'::regprocedure);
  if position('not in (''owner'', ''op'')' in f) = 0 then
    g := replace(f, 'if public.my_role() is null then', 'if coalesce(public.my_role(), '''') not in (''owner'', ''op'') then');
    if g = f then raise exception 'op_view : texte inattendu'; end if;
    execute g;
  end if;
end $do$;

-- Droits du gérant connecté (exception si ce n'est pas un gérant).
create or replace function public._ger()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare p jsonb;
begin
  select perms into p from public.members where uid = auth.uid() and role = 'ger';
  if p is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return p;
end $$;

-- Dette de l'agent (mêmes règles que calcAgent) et espèces chez l'encaisseur.
create or replace function public._ger_soldes(p_a text, p_col text)
returns table(dette numeric, en_main numeric) language sql stable security definer set search_path to '' as $$
  with ag as (select data from public.docs where coll = 'agents' and id = p_a),
  l as (
    select d.coll, e.value v from public.docs d, jsonb_each(d.data -> 'o') e
     where d.coll in ('dep', 'pay') and jsonb_typeof(d.data -> 'o') = 'object' and jsonb_typeof(e.value) = 'object'
       and coalesce(e.value ->> 'x', '0') not in ('1', 'true')
  ), o as (
    select e.value v from public.docs d, jsonb_each(d.data -> 'o') e
     where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and jsonb_typeof(d.data -> 'o') = 'object'
       and coalesce(e.value ->> 'x', '0') not in ('1', 'true') and e.value ->> 'k' in ('h', 'e')
       and lower(trim(e.value ->> 'col')) = lower(trim(p_col))
  )
  select
    coalesce((select (data ->> 'open')::numeric from ag), 0)
    + coalesce((select sum(case when coll = 'dep' then (v ->> 'm')::numeric
                                when v ->> 'k' in ('p', 'w', 'c', 'd') then -(v ->> 'm')::numeric
                                when v ->> 'k' in ('r', 'o') then (v ->> 'm')::numeric else 0 end)
                  from l where v ->> 'a' = p_a and coalesce((v ->> 't')::numeric, 0) >= coalesce((select (data ->> 'openT')::numeric from ag), 0)), 0),
    coalesce((select sum((v ->> 'm')::numeric) from l where coll = 'pay' and v ->> 'k' = 'p' and lower(trim(v ->> 'col')) = lower(trim(p_col))
                and coalesce(v ->> 'imp', '0') not in ('1', 'true')), 0)
    - coalesce((select sum((v ->> 'm')::numeric) from o), 0)
$$;

-- Dépôts envoyés aujourd'hui par le gérant (non annulés).
create or replace function public._ger_jour(p_a text, p_day text)
returns numeric language sql stable security definer set search_path to '' as $$
  select coalesce(sum((e.value ->> 'm')::numeric), 0) from public.docs d, jsonb_each(d.data -> 'o') e
   where d.coll = 'dep' and d.id = p_day and e.value ->> 'a' = p_a and e.value ->> 'by' = 'g'
     and coalesce(e.value ->> 'x', '0') not in ('1', 'true')
$$;

create or replace function public._ger_clos(p_day text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.docs where coll = 'own' and id = 'clos' and coalesce((data -> 'o') ? p_day, false))
$$;

-- Tout ce que l'écran du gérant affiche : son compte, ses caissiers, ses lignes. Rien des autres agents ni du compte maître.
create or replace function public.gerant_vue()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare p jsonb := public._ger(); a text := p ->> 'a'; ag jsonb; s record; auj text := to_char(now() at time zone 'Africa/Algiers', 'YYYY-MM-DD');
begin
  select data into ag from public.docs where coll = 'agents' and id = a;
  if ag is null or coalesce(ag ->> 'del', '0') = '1' then raise exception 'unknown agent' using errcode = '42501'; end if;
  select * into s from public._ger_soldes(a, p ->> 'col');
  return jsonb_build_object(
    'agent', jsonb_strip_nulls(jsonb_build_object('id', a, 'n', ag -> 'n', 'cash', coalesce(ag -> 'cash', '[]'::jsonb), 'lim', ag -> 'lim', 'days', ag -> 'days',
               'cl', ag -> 'cl', 'open', ag -> 'open', 'openT', ag -> 'openT', 'off', ag -> 'off')),
    'droits', p, 'jour', auj, 'clos', public._ger_clos(auj),
    'utilise', public._ger_jour(a, auj), 'dette', s.dette, 'en_main', s.en_main,
    'connecte', coalesce((select logged_in is not false and last_push > now() - interval '15 minutes' from public.site_sync where id = 1), false),
    'soldes', coalesce((select jsonb_object_agg(c, (select balance from public.site_epos e where e.cashdesk_id = public.site_epos_for(c)))
                          from jsonb_array_elements_text(coalesce(ag -> 'cash', '[]'::jsonb)) c), '{}'::jsonb),
    'dep', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', e.key, 'day', d.id, 'a', a, 'c', e.value -> 'c', 'm', e.value -> 'm', 't', e.value -> 't',
                               'by', e.value -> 'by', 'x', e.value -> 'x', 'xr', e.value -> 'xr')))
                       from public.docs d, jsonb_each(d.data -> 'o') e where d.coll = 'dep' and e.value ->> 'a' = a), '[]'::jsonb),
    'pay', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', e.key, 'day', d.id, 'a', a, 'k', e.value -> 'k', 'c', e.value -> 'c', 'm', e.value -> 'm', 't', e.value -> 't',
                               'by', e.value -> 'by', 'n', e.value -> 'n', 'col', e.value -> 'col', 'x', e.value -> 'x', 'xr', e.value -> 'xr')))
                       from public.docs d, jsonb_each(d.data -> 'o') e where d.coll = 'pay' and e.value ->> 'a' = a), '[]'::jsonb),
    'remises', coalesce((select jsonb_agg(jsonb_build_object('id', e.key, 'm', e.value -> 'm', 't', e.value -> 't'))
                       from public.docs d, jsonb_each(d.data -> 'o') e where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and e.value ->> 'k' = 'h'
                        and lower(trim(e.value ->> 'col')) = lower(trim(p ->> 'col')) and coalesce(e.value ->> 'x', '0') not in ('1', 'true')), '[]'::jsonb),
    'site', coalesce((select jsonb_object_agg(dep_id, jsonb_build_object('s', site_status, 'at', created_at, 'e', site_error))
                       from public.tg_deposit_lines where coll = 'dep' and agent_id = a and site_status is not null and dep_id is not null
                        and created_at > now() - interval '30 days'), '{}'::jsonb));
end $$;

-- Dépôt : écrit dans les dettes ET mis en file pour le site, dans la même transaction.
-- p_id vient du téléphone : renvoyer deux fois la même demande ne paie qu'une fois.
create or replace function public.gerant_payer(p_id text, p_c text, p_m bigint, p_force boolean default false)
returns text language plpgsql security definer set search_path to '' as $$
declare p jsonb := public._ger(); a text := p ->> 'a'; ag jsonb; s record; tn timestamptz := clock_timestamp();
  auj text := to_char(tn at time zone 'Africa/Algiers', 'YYYY-MM-DD'); ms bigint := (extract(epoch from tn) * 1000)::bigint; mx bigint; lim numeric;
begin
  if coalesce(p ->> 'pay', '0') <> '1' then return 'interdit'; end if;
  if coalesce(p_id, '') !~ '^[a-z0-9]{8,30}$' then return 'demande'; end if;
  -- Une demande à la fois par compte : les plafonds ne peuvent pas être dépassés par deux envois simultanés.
  perform pg_advisory_xact_lock(hashtext('gerant:' || a));
  if exists (select 1 from public.docs where coll = 'dep' and id >= to_char((tn at time zone 'Africa/Algiers') - interval '2 days', 'YYYY-MM-DD') and (data -> 'o') ? p_id) then return 'ok'; end if;
  select data into ag from public.docs where coll = 'agents' and id = a;
  if ag is null or coalesce(ag ->> 'del', '0') = '1' or coalesce(ag ->> 'off', '0') = '1' then return 'desactive'; end if;
  if not coalesce((ag -> 'cash') ? p_c, false) then return 'caissier'; end if;
  if public.site_epos_for(p_c) is null then return 'caissier_inconnu'; end if;
  if p_m is null or p_m <= 0 then return 'montant'; end if;
  if public._ger_clos(auj) then return 'cloture'; end if;
  mx := (select value::bigint from public.tg_settings where key = 'site_max_amount');
  if p_m > coalesce((p ->> 'max')::numeric, 0) or p_m > coalesce(mx, p_m) then return 'plafond'; end if;
  if public._ger_jour(a, auj) + p_m > coalesce((p ->> 'jour')::numeric, 0) then return 'plafond_jour'; end if;
  select * into s from public._ger_soldes(a, p ->> 'col');
  lim := coalesce((ag ->> 'lim')::numeric, 0);
  if lim > 0 and s.dette + s.en_main + p_m > lim then return 'limite'; end if;
  if not coalesce(p_force, false) and exists (
    select 1 from public.docs d, jsonb_each(d.data -> 'o') e
     where d.coll = 'dep' and d.id >= to_char((tn at time zone 'Africa/Algiers') - interval '1 day', 'YYYY-MM-DD') and e.value ->> 'a' = a and e.value ->> 'c' = p_c
       and (e.value ->> 'm')::numeric = p_m and coalesce(e.value ->> 'x', '0') not in ('1', 'true') and (e.value ->> 't')::numeric > ms - 900000) then return 'doublon'; end if;

  insert into public.docs as d (coll, id, data, updated_at, updated_by)
  values ('dep', auj, jsonb_build_object('o', jsonb_build_object(p_id, jsonb_build_object('a', a, 'c', p_c, 'm', p_m, 't', ms, 'by', 'g', 'n', 'Envoyé par ' || (p ->> 'col')))), tn, auth.uid())
  on conflict (coll, id) do update set data = public.jsonb_deep_merge(d.data, excluded.data), updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  insert into public.tg_deposit_lines (chat_id, message_id, line, dep_day, dep_id, agent_id, cashier, amount, confirmed_by, coll, site_status)
  values (0, abs(hashtext(p_id)::bigint), 0, auj, p_id, a, p_c, p_m, null, 'dep', 'pending');
  return 'ok';
end $$;

-- Ramassage : espèces reçues d'un caissier du gérant.
create or replace function public.gerant_encaisser(p_id text, p_c text, p_m bigint, p_note text default null, p_force boolean default false)
returns text language plpgsql security definer set search_path to '' as $$
declare p jsonb := public._ger(); a text := p ->> 'a'; ag jsonb; tn timestamptz := clock_timestamp();
  auj text := to_char(tn at time zone 'Africa/Algiers', 'YYYY-MM-DD'); ms bigint := (extract(epoch from tn) * 1000)::bigint;
begin
  if coalesce(p ->> 'enc', '0') <> '1' then return 'interdit'; end if;
  if coalesce(p_id, '') !~ '^[a-z0-9]{8,30}$' then return 'demande'; end if;
  perform pg_advisory_xact_lock(hashtext('gerant:' || a));
  if exists (select 1 from public.docs where coll = 'pay' and id >= to_char((tn at time zone 'Africa/Algiers') - interval '2 days', 'YYYY-MM-DD') and (data -> 'o') ? p_id) then return 'ok'; end if;
  select data into ag from public.docs where coll = 'agents' and id = a;
  if ag is null or coalesce(ag ->> 'del', '0') = '1' then return 'desactive'; end if;
  if not coalesce((ag -> 'cash') ? p_c, false) then return 'caissier'; end if;
  if p_m is null or p_m <= 0 or p_m > 10000000 then return 'montant'; end if;
  if public._ger_clos(auj) then return 'cloture'; end if;
  if not coalesce(p_force, false) and exists (
    select 1 from public.docs d, jsonb_each(d.data -> 'o') e
     where d.coll = 'pay' and d.id >= to_char((tn at time zone 'Africa/Algiers') - interval '1 day', 'YYYY-MM-DD') and e.value ->> 'a' = a and e.value ->> 'c' = p_c and e.value ->> 'k' = 'p'
       and (e.value ->> 'm')::numeric = p_m and coalesce(e.value ->> 'x', '0') not in ('1', 'true') and (e.value ->> 't')::numeric > ms - 900000) then return 'doublon'; end if;
  insert into public.docs as d (coll, id, data, updated_at, updated_by)
  values ('pay', auj, jsonb_build_object('o', jsonb_build_object(p_id, jsonb_build_object('k', 'p', 'a', a, 'c', p_c, 'm', p_m, 't', ms, 'by', 'g', 'col', p ->> 'col',
            'n', coalesce(nullif(left(trim(coalesce(p_note, '')), 200), ''), 'Ramassage')))), tn, auth.uid())
  on conflict (coll, id) do update set data = public.jsonb_deep_merge(d.data, excluded.data), updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return 'ok';
end $$;

-- Erreur de saisie : le gérant annule son propre ramassage du jour, tant que l'argent n'a pas été remis. Jamais un dépôt (argent parti).
create or replace function public.gerant_annuler(p_id text)
returns text language plpgsql security definer set search_path to '' as $$
declare p jsonb := public._ger(); a text := p ->> 'a'; v jsonb; s record; auj text := to_char(now() at time zone 'Africa/Algiers', 'YYYY-MM-DD');
begin
  perform pg_advisory_xact_lock(hashtext('gerant:' || a));
  select data -> 'o' -> p_id into v from public.docs where coll = 'pay' and id = auj for update;
  if v is null or v ->> 'a' is distinct from a or v ->> 'by' is distinct from 'g' or v ->> 'col' is distinct from p ->> 'col' then return 'introuvable'; end if;
  if coalesce(v ->> 'x', '0') in ('1', 'true') then return 'ok'; end if;
  if public._ger_clos(auj) then return 'cloture'; end if;
  select * into s from public._ger_soldes(a, p ->> 'col');
  if s.en_main < (v ->> 'm')::numeric then return 'remis'; end if;
  update public.docs set data = public.jsonb_deep_merge(data, jsonb_build_object('o', jsonb_build_object(p_id,
      jsonb_build_object('x', 1, 'xt', (extract(epoch from clock_timestamp()) * 1000)::bigint, 'xb', 'g', 'xr', 'Erreur de saisie')))), updated_at = clock_timestamp(), updated_by = auth.uid()
   where coll = 'pay' and id = auj;
  return 'ok';
end $$;

-- Propriétaire : créer ou régler l'accès d'un gérant, ou le retirer.
create or replace function public.set_gerant(p_uid uuid, p_login text, p_perms jsonb)
returns void language plpgsql security definer set search_path to '' as $$
declare a text := p_perms ->> 'a'; ag jsonb; col text; clean jsonb;
begin
  if public.my_role() is distinct from 'owner' then raise exception 'owner only' using errcode = '42501'; end if;
  if exists (select 1 from public.members where uid = p_uid and role <> 'ger') then raise exception 'other role' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users where id = p_uid) then raise exception 'unknown user' using errcode = '22023'; end if;
  select data into ag from public.docs where coll = 'agents' and id = a;
  if ag is null or coalesce(ag ->> 'del', '0') = '1' then raise exception 'unknown agent' using errcode = '22023'; end if;
  -- Le nom d'encaisseur ne change plus après la création : c'est lui qui relie les ramassages aux remises.
  col := coalesce((select perms ->> 'col' from public.members where uid = p_uid and perms ->> 'a' = a), trim(ag ->> 'n'));
  if coalesce(col, '') = '' or lower(col) = lower(coalesce(public.col_name(), '')) then raise exception 'name taken' using errcode = '22023'; end if;
  clean := jsonb_build_object('a', a, 'col', col,
    'pay', case when p_perms ->> 'pay' in ('1', 'true') then 1 else 0 end, 'enc', case when p_perms ->> 'enc' in ('1', 'true') then 1 else 0 end,
    'max', greatest(0, coalesce((p_perms ->> 'max')::numeric, 0)), 'jour', greatest(0, coalesce((p_perms ->> 'jour')::numeric, 0)));
  insert into public.members (uid, login, role, perms) values (p_uid, lower(coalesce(p_login, '')), 'ger', clean)
  on conflict (uid) do update set login = excluded.login, perms = excluded.perms;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = p_uid;
end $$;

create or replace function public.remove_gerant(p_uid uuid)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if public.my_role() is distinct from 'owner' then raise exception 'owner only' using errcode = '42501'; end if;
  delete from public.members where uid = p_uid and role = 'ger';
end $$;

revoke all on function public._ger(), public._ger_soldes(text, text), public._ger_jour(text, text), public._ger_clos(text) from public, anon, authenticated;
revoke all on function public.gerant_vue(), public.gerant_payer(text, text, bigint, boolean), public.gerant_encaisser(text, text, bigint, text, boolean),
  public.gerant_annuler(text), public.set_gerant(uuid, text, jsonb), public.remove_gerant(uuid) from public, anon;
grant execute on function public.gerant_vue(), public.gerant_payer(text, text, bigint, boolean), public.gerant_encaisser(text, text, bigint, text, boolean),
  public.gerant_annuler(text), public.set_gerant(uuid, text, jsonb), public.remove_gerant(uuid) to authenticated;
