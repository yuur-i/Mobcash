-- Mobcash : outils de l'opérateur (Salim) pour la tournée de ramassage et la validation des dépôts.
-- À exécuter une fois après supabase-setup.sql et supabase-features.sql (SQL Editor). Rejouable sans risque.
--
-- Nouvelles permissions de l'opérateur (cochées par l'administrateur dans Réglages) :
--   enc : encaisser en tournée. Paiements reçus (pay k:'p') au nom de l'encaisseur, dépenses véhicule
--         payées avec l'argent ramassé (own k:'e' cat:'veh'), ajouter ou retirer un agent de la tournée du jour.
--   val : valider les dépôts (ver).
-- L'opérateur ne lit toujours pas la collection own (caisse, commissions, bénéfice) : il reçoit seulement
-- ce dont la tournée a besoin par la fonction op_view().

-- Nom de l'encaisseur : own/cfg.colName, sinon own/cfg.opName.
create or replace function public.col_name()
returns text language sql stable security definer set search_path = '' as $$
  select nullif(trim(coalesce(data ->> 'colName', data ->> 'opName', '')), '')
  from public.docs where coll = 'own' and id = 'cfg'
$$;

create or replace function public.set_operator(p_uid uuid, p_login text, p_perms jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare clean jsonb; ags jsonb;
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'owner only' using errcode = '42501';
  end if;
  if exists (select 1 from public.members where uid = p_uid and role = 'owner') then
    raise exception 'cannot change owner' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users where id = p_uid) then
    raise exception 'unknown user' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(k, case when (p_perms ->> k) in ('1', 'true') then 1 else 0 end), '{}'::jsonb)
    into clean from unnest(array['det', 'rel', 'ann', 'rep', 'enc', 'val']) k;
  select coalesce(jsonb_agg(v), '[]'::jsonb) into ags
    from jsonb_array_elements(case when jsonb_typeof(p_perms -> 'ag') = 'array' then p_perms -> 'ag' else '[]'::jsonb end) v
   where jsonb_typeof(v) = 'string';
  clean := clean || jsonb_build_object('ag', ags);
  insert into public.members (uid, login, role, perms)
  values (p_uid, lower(coalesce(p_login, '')), 'op', clean)
  on conflict (uid) do update set login = excluded.login, perms = excluded.perms;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = p_uid;
end $$;

create or replace function public.merge_doc(p_coll text, p_id text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_role text := public.my_role();
  cur  jsonb;
  ver  jsonb;
  dep  jsonb;
  k    text;
  e    jsonb;
  old  jsonb;
  r    jsonb;
  ags  jsonb;
  col  text;
begin
  if v_role is null then
    raise exception 'no access' using errcode = '42501';
  end if;
  if p_coll not in ('agents', 'dep', 'pay', 'ver', 'own') or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'bad request' using errcode = '22023';
  end if;

  select data into cur from public.docs where coll = p_coll and id = p_id for update;

  if v_role = 'op' then
    select perms -> 'ag' into ags from public.members where uid = auth.uid();
    col := public.col_name();

    -- own/cfg : seulement la tournée du jour { tour: { d, add[], rm[] } }, avec la permission enc.
    if p_coll = 'own' and p_id = 'cfg' then
      if not public.my_perm('enc') or (select array_agg(x) from jsonb_object_keys(p_patch) x) <> array['tour']
         or jsonb_typeof(p_patch -> 'tour') <> 'object'
         or exists (select 1 from jsonb_object_keys(p_patch -> 'tour') f where f not in ('d', 'add', 'rm'))
         or jsonb_typeof(p_patch -> 'tour' -> 'd') <> 'string'
         or coalesce(jsonb_typeof(p_patch -> 'tour' -> 'add'), 'array') <> 'array'
         or coalesce(jsonb_typeof(p_patch -> 'tour' -> 'rm'), 'array') <> 'array' then
        raise exception 'not allowed' using errcode = '42501';
      end if;
    else
      if (select array_agg(x) from jsonb_object_keys(p_patch) x) <> array['o'] or jsonb_typeof(p_patch -> 'o') <> 'object' then
        raise exception 'not allowed' using errcode = '42501';
      end if;
      if p_coll = 'agents' or (p_coll = 'own' and p_id !~ '^\d{4}-\d{2}$') then
        raise exception 'not allowed' using errcode = '42501';
      end if;
      if p_coll in ('pay', 'own') and (not public.my_perm('enc') or col is null) then
        raise exception 'not allowed' using errcode = '42501';
      end if;
      if p_coll = 'ver' and not public.my_perm('val') then
        raise exception 'not allowed' using errcode = '42501';
      end if;
      select data into ver from public.docs where coll = 'ver' and id = p_id;
      select data into dep from public.docs where coll = 'dep' and id = p_id;

      for k, e in select * from jsonb_each(p_patch -> 'o') loop
        old := cur -> 'o' -> k;

        if p_coll = 'ver' then
          -- Valider : { o: { <id du dépôt du même jour>: 1 } }
          if e <> '1'::jsonb or dep -> 'o' -> k is null or (dep -> 'o' -> k ->> 'x') in ('1', 'true') then
            raise exception 'not allowed' using errcode = '42501';
          end if;
          continue;
        end if;

        if jsonb_typeof(e) <> 'object' then
          raise exception 'not allowed' using errcode = '42501';
        end if;

        if old is null then
          if p_coll = 'own' then
            -- Dépense véhicule payée avec l'argent ramassé.
            if e ->> 'k' is distinct from 'e' or e ->> 'cat' is distinct from 'veh' or e ->> 'col' is distinct from col
               or jsonb_typeof(e -> 'm') <> 'number' or (e ->> 'm')::numeric <= 0
               or exists (select 1 from jsonb_object_keys(e) f where f not in ('k', 'cat', 'm', 't', 'n', 'col', 'ph')) then
              raise exception 'not allowed' using errcode = '42501';
            end if;
            continue;
          end if;
          if p_coll = 'pay' then
            -- Paiement reçu pendant la tournée.
            if e ->> 'k' is distinct from 'p' or e ->> 'col' is distinct from col
               or exists (select 1 from jsonb_object_keys(e) f where f not in ('k', 'a', 'm', 't', 'n', 'c', 'col', 'by', 'pm', 'ref', 'ph')) then
              raise exception 'not allowed' using errcode = '42501';
            end if;
          end if;
          if e ->> 'by' is distinct from 's' or e ? 'imp' or e ? 'x' or e ? 'mg'
             or jsonb_typeof(e -> 'm') <> 'number' or (e ->> 'm')::numeric <= 0
             or coalesce(e ->> 'a', '') = '' then
            raise exception 'not allowed' using errcode = '42501';
          end if;
          if not exists (select 1 from public.docs where coll = 'agents' and id = e ->> 'a') then
            raise exception 'unknown agent' using errcode = '42501';
          end if;
          if jsonb_typeof(ags) = 'array' and jsonb_array_length(ags) > 0 and not (ags ? (e ->> 'a')) then
            raise exception 'agent not allowed' using errcode = '42501';
          end if;
          if exists (select 1 from public.docs where coll = 'own' and id = 'clos' and (data -> 'o') ? p_id) then
            raise exception 'day closed' using errcode = '42501';
          end if;
        else
          -- Annuler une de ses propres lignes (dépôt non validé, ou encaissement à son nom), avec la permission ann.
          if p_coll = 'own' or not public.my_perm('ann')
             or old ->> 'by' is distinct from 's' or old ? 'imp' or old ? 'x'
             or (p_coll = 'dep' and (ver -> 'o') ? k)
             or (p_coll = 'pay' and old ->> 'col' is distinct from col)
             or exists (select 1 from jsonb_object_keys(e) f where f not in ('x', 'xt', 'xb', 'xr'))
             or e ->> 'xb' is distinct from 's' then
            raise exception 'not allowed' using errcode = '42501';
          end if;
        end if;
      end loop;
    end if;
  end if;

  insert into public.docs (coll, id, data, updated_at, updated_by)
  values (p_coll, p_id, public.jsonb_deep_merge('{}'::jsonb, p_patch), clock_timestamp(), auth.uid())
  on conflict (coll, id) do update
    set data = public.jsonb_deep_merge(public.docs.data, excluded.data),
        updated_at = excluded.updated_at, updated_by = excluded.updated_by
  returning data into r;
  return r;
end $$;

-- Ce que l'opérateur voit de la collection own : réglages utiles, promesses, journées clôturées,
-- et ses propres lignes d'encaisseur (dépenses véhicule et remises) des 3 derniers mois.
create or replace function public.op_view()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare col text := public.col_name(); cfg jsonb; mine jsonb;
begin
  if public.my_role() is null then
    raise exception 'no access' using errcode = '42501';
  end if;
  select data into cfg from public.docs where coll = 'own' and id = 'cfg';
  select coalesce(jsonb_object_agg(d.id, jsonb_build_object('o', coalesce((
           select jsonb_object_agg(l.key, l.value) from jsonb_each(d.data -> 'o') l
            where l.value ->> 'k' in ('e', 'h') and lower(trim(coalesce(l.value ->> 'col', ''))) = lower(coalesce(col, '-'))), '{}'::jsonb))), '{}'::jsonb)
    into mine
    from public.docs d
   where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and d.id >= to_char(now() - interval '3 months', 'YYYY-MM');
  return jsonb_build_object(
    'cfg', jsonb_strip_nulls(jsonb_build_object('colName', cfg -> 'colName', 'opName', cfg -> 'opName', 'tourStart', cfg -> 'tourStart',
                                                'tourMin', cfg -> 'tourMin', 'tour', cfg -> 'tour', 'hintsTxt', cfg -> 'hintsTxt')),
    'prom', coalesce((select data from public.docs where coll = 'own' and id = 'prom'), '{}'::jsonb),
    'clos', coalesce((select data from public.docs where coll = 'own' and id = 'clos'), '{}'::jsonb),
    'mine', case when public.my_perm('enc') or public.my_role() = 'owner' then mine else '{}'::jsonb end);
end $$;

revoke all on function public.op_view() from public, anon;
grant execute on function public.op_view() to authenticated;
revoke all on function public.col_name() from public, anon;
