-- =====================================================================
-- Mobcash : fonctions ajoutées en décembre 2026 (à lancer APRÈS supabase-setup.sql)
-- Le script peut être relancé sans risque.
--
--   1. Journal d'audit : chaque changement de la table docs est gardé
--      (qui, quand, avant / après) dans audit_log. Lecture : administrateur.
--   2. merge_doc : l'opérateur peut donner un motif (xr) quand il annule,
--      il ne peut saisir que pour « ses » agents si l'administrateur l'a limité
--      (perms.ag = liste d'id d'agents), et plus rien sur une journée clôturée.
--   3. backup_snapshot() : toutes les données en un JSON (pour l'envoi
--      quotidien par le bot ; réservé au service role et à l'administrateur).
--   4. Photos de preuve : espace de stockage privé « proofs ».
--   5. Liens de relevé : relevé public en lecture seule pour un agent, par
--      jeton (fonction releve_public, appelée par l'edge function « releve »).
-- =====================================================================

-- ---------- 1. Journal d'audit ----------
create table if not exists public.audit_log (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default clock_timestamp(),
  uid      uuid,                 -- null = bot Telegram / service
  coll     text not null,
  doc_id   text not null,
  entry_id text,                 -- id de la ligne dans data.o (dépôt, paiement…), null = document entier
  action   text not null,        -- add | edit | cancel | restore | doc
  before   jsonb,
  after    jsonb
);
create index if not exists audit_log_at on public.audit_log (at desc);
create index if not exists audit_log_entry on public.audit_log (coll, entry_id);
alter table public.audit_log enable row level security;
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (public.my_role() = 'owner');
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

create or replace function public.audit_docs()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  k text; o_old jsonb; o_new jsonb; b jsonb; a jsonb; act text;
begin
  o_old := case when tg_op = 'UPDATE' then old.data -> 'o' else null end;
  o_new := new.data -> 'o';
  if jsonb_typeof(o_new) = 'object' then
    for k, a in select * from jsonb_each(o_new) loop
      b := case when jsonb_typeof(o_old) = 'object' then o_old -> k else null end;
      if b is distinct from a then
        act := case
          when b is null then 'add'
          when coalesce((a ->> 'x')::int, 0) = 1 and coalesce((b ->> 'x')::int, 0) = 0 then 'cancel'
          when coalesce((a ->> 'x')::int, 0) = 0 and coalesce((b ->> 'x')::int, 0) = 1 then 'restore'
          else 'edit' end;
        insert into public.audit_log (uid, coll, doc_id, entry_id, action, before, after)
        values (auth.uid(), new.coll, new.id, k, act, b, a);
      end if;
    end loop;
    -- autres clés du document (hors o) modifiées
    if tg_op = 'UPDATE' and (old.data - 'o') is distinct from (new.data - 'o') then
      insert into public.audit_log (uid, coll, doc_id, action, before, after)
      values (auth.uid(), new.coll, new.id, 'doc', old.data - 'o', new.data - 'o');
    end if;
  elsif tg_op = 'INSERT' or old.data is distinct from new.data then
    insert into public.audit_log (uid, coll, doc_id, action, before, after)
    values (auth.uid(), new.coll, new.id, 'doc', case when tg_op = 'UPDATE' then old.data else null end, new.data);
  end if;
  return new;
end $$;

drop trigger if exists docs_audit on public.docs;
create trigger docs_audit after insert or update on public.docs
  for each row execute function public.audit_docs();

-- Lecture du journal avec le nom de l'auteur (administrateur seulement)
create or replace function public.audit_feed(p_limit int default 200, p_before bigint default null, p_entry text default null)
returns table (id bigint, at timestamptz, who text, coll text, doc_id text, entry_id text, action text, before jsonb, after jsonb)
language sql stable security definer set search_path = '' as $$
  select l.id, l.at,
         coalesce(m.login, case when l.uid is null then 'Bot Telegram' else 'Compte supprimé' end),
         l.coll, l.doc_id, l.entry_id, l.action, l.before, l.after
  from public.audit_log l left join public.members m on m.uid = l.uid
  where public.my_role() = 'owner'
    and (p_before is null or l.id < p_before)
    and (p_entry is null or l.entry_id = p_entry)
  order by l.id desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

-- ---------- 2. merge_doc : motif d'annulation, agents permis, jours clôturés ----------
create or replace function public.merge_doc(p_coll text, p_id text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_role text := public.my_role();
  cur  jsonb;
  ver  jsonb;
  k    text;
  e    jsonb;
  old  jsonb;
  r    jsonb;
  ags  jsonb;
begin
  if v_role is null then
    raise exception 'no access' using errcode = '42501';
  end if;
  if p_coll not in ('agents', 'dep', 'pay', 'ver', 'own') or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'bad request' using errcode = '22023';
  end if;

  select data into cur from public.docs where coll = p_coll and id = p_id for update;

  if v_role = 'op' then
    if p_coll <> 'dep' or (select array_agg(x) from jsonb_object_keys(p_patch) x) <> array['o']
       or jsonb_typeof(p_patch -> 'o') <> 'object' then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    select data into ver from public.docs where coll = 'ver' and id = p_id;
    select perms -> 'ag' into ags from public.members where uid = auth.uid();
    for k, e in select * from jsonb_each(p_patch -> 'o') loop
      old := cur -> 'o' -> k;
      if jsonb_typeof(e) <> 'object' then
        raise exception 'not allowed' using errcode = '42501';
      elsif old is null then
        if e ->> 'by' is distinct from 's' or e ? 'imp' or e ? 'x' or e ? 'mg'
           or jsonb_typeof(e -> 'm') <> 'number' or (e ->> 'm')::numeric <= 0
           or coalesce(e ->> 'a', '') = '' then
          raise exception 'not allowed' using errcode = '42501';
        end if;
        if not exists (select 1 from public.docs where coll = 'agents' and id = e ->> 'a') then
          raise exception 'unknown agent' using errcode = '42501';
        end if;
        -- agents permis (vide ou absent = tous)
        if jsonb_typeof(ags) = 'array' and jsonb_array_length(ags) > 0 and not (ags ? (e ->> 'a')) then
          raise exception 'agent not allowed' using errcode = '42501';
        end if;
        -- journée clôturée par l'administrateur
        if exists (select 1 from public.docs where coll = 'own' and id = 'clos' and (data -> 'o') ? p_id) then
          raise exception 'day closed' using errcode = '42501';
        end if;
      else
        if not public.my_perm('ann')
           or old ->> 'by' is distinct from 's' or old ? 'imp' or old ? 'x'
           or (ver -> 'o') ? k
           or exists (select 1 from jsonb_object_keys(e) f where f not in ('x', 'xt', 'xb', 'xr'))
           or e ->> 'xb' is distinct from 's' then
          raise exception 'not allowed' using errcode = '42501';
        end if;
      end if;
    end loop;
  end if;

  insert into public.docs (coll, id, data, updated_at, updated_by)
  values (p_coll, p_id, public.jsonb_deep_merge('{}'::jsonb, p_patch), clock_timestamp(), auth.uid())
  on conflict (coll, id) do update
    set data = public.jsonb_deep_merge(public.docs.data, excluded.data),
        updated_at = excluded.updated_at, updated_by = excluded.updated_by
  returning data into r;
  return r;
end $$;
grant execute on function public.merge_doc(text, text, jsonb) to authenticated;


-- ---------- 2b. set_operator : garde aussi la liste des agents permis (perms.ag) ----------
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
    into clean from unnest(array['det', 'rel', 'ann', 'rep']) k;
  -- agents permis : tableau de textes (vide = tous)
  select coalesce(jsonb_agg(v), '[]'::jsonb) into ags
    from jsonb_array_elements(case when jsonb_typeof(p_perms -> 'ag') = 'array' then p_perms -> 'ag' else '[]'::jsonb end) v
   where jsonb_typeof(v) = 'string';
  clean := clean || jsonb_build_object('ag', ags);
  insert into public.members (uid, login, role, perms)
  values (p_uid, lower(coalesce(p_login, '')), 'op', clean)
  on conflict (uid) do update set login = excluded.login, perms = excluded.perms;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = p_uid;
end $$;
grant execute on function public.set_operator(uuid, text, jsonb) to authenticated;

-- ---------- 3. Sauvegarde complète ----------
create or replace function public.backup_snapshot()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' and public.my_role() is distinct from 'owner' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select jsonb_build_object('app', 'mobcash-agents', 'v', 1,
           'at', (extract(epoch from clock_timestamp()) * 1000)::bigint)
         || coalesce(jsonb_object_agg(c.coll, c.docs), '{}'::jsonb)
  into r
  from (select coll, jsonb_object_agg(id, data) docs from public.docs group by coll) c;
  return r;
end $$;
revoke execute on function public.backup_snapshot() from public, anon;
grant execute on function public.backup_snapshot() to authenticated, service_role;
grant execute on function public.audit_feed(int, bigint, text) to authenticated;

-- ---------- 4. Photos de preuve (stockage privé) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists proofs_insert on storage.objects;
create policy proofs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and public.my_role() in ('owner', 'op'));
drop policy if exists proofs_read on storage.objects;
create policy proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and public.my_role() in ('owner', 'op'));
drop policy if exists proofs_delete on storage.objects;
create policy proofs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'proofs' and public.my_role() = 'owner');

-- ---------- 5. Relevé public par jeton ----------
-- Le jeton (agents.<id>.tok, 24 caractères ou plus) est créé dans la fiche agent.
-- Renvoie seulement ce qu'il faut pour le relevé : nom, solde de départ, dépôts
-- et paiements de CET agent sur les 90 derniers jours, plus les totaux antérieurs.
create or replace function public.releve_public(p_tok text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ag record; since bigint; lines jsonb; prior jsonb;
begin
  if p_tok is null or length(p_tok) < 24 then return null; end if;
  select id, data into ag from public.docs
   where coll = 'agents' and data ->> 'tok' = p_tok and coalesce((data ->> 'del')::int, 0) = 0 limit 1;
  if not found then return null; end if;
  since := (extract(epoch from clock_timestamp()) * 1000)::bigint - 90::bigint * 86400000;
  select coalesce(jsonb_agg(jsonb_build_object('kind', case when d.coll = 'dep' then 'dep' else 'pay' end,
            'k', e.v ->> 'k', 'm', (e.v ->> 'm')::numeric, 't', (e.v ->> 't')::bigint, 'c', e.v ->> 'c',
            'x', coalesce((e.v ->> 'x')::int, 0), 'id', e.k)), '[]'::jsonb)
    into lines
    from public.docs d, jsonb_each(d.data -> 'o') e(k, v)
   where d.coll in ('dep', 'pay') and e.v ->> 'a' = ag.id
     and (e.v ->> 't')::bigint >= greatest(since, coalesce((ag.data ->> 'openT')::bigint, 0));
  -- lignes plus anciennes : résumées en une ligne « report »
  select jsonb_build_object('n', count(*),
           'dep', coalesce(sum(case when d.coll = 'dep' then (e.v ->> 'm')::numeric end), 0),
           'pay', coalesce(sum(case when d.coll = 'pay' and e.v ->> 'k' in ('p','w','c','d') then (e.v ->> 'm')::numeric end), 0),
           'add', coalesce(sum(case when d.coll = 'pay' and e.v ->> 'k' in ('r','o') then (e.v ->> 'm')::numeric end), 0))
    into prior
    from public.docs d, jsonb_each(d.data -> 'o') e(k, v)
   where d.coll in ('dep', 'pay') and e.v ->> 'a' = ag.id and coalesce((e.v ->> 'x')::int, 0) = 0
     and (e.v ->> 't')::bigint >= coalesce((ag.data ->> 'openT')::bigint, 0)
     and (e.v ->> 't')::bigint < since;
  return jsonb_build_object('n', ag.data ->> 'n', 'open', coalesce((ag.data ->> 'open')::numeric, 0),
    'openT', coalesce((ag.data ->> 'openT')::bigint, 0), 'cash', coalesce(ag.data -> 'cash', '[]'::jsonb),
    'since', since, 'prior', prior, 'lines', lines,
    'at', (extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;
revoke execute on function public.releve_public(text) from public, anon, authenticated;
grant execute on function public.releve_public(text) to service_role;


-- ---------- 6. Relevé public d'un caissier (jeton agents.<id>.ctok.<caissier>) ----------
-- Renvoie toutes les lignes de l'agent à l'edge function « releve », qui calcule
-- le reste du caissier et ne transmet au navigateur que les lignes de ce caissier.
create or replace function public.releve_caissier(p_tok text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ag record; cname text; lines jsonb;
begin
  if p_tok is null or length(p_tok) < 24 then return null; end if;
  select d.id, d.data, t.key into ag
    from public.docs d, jsonb_each_text(case when jsonb_typeof(d.data -> 'ctok') = 'object' then d.data -> 'ctok' else '{}'::jsonb end) t
   where d.coll = 'agents' and t.value = p_tok and coalesce((d.data ->> 'del')::int, 0) = 0 limit 1;
  if not found then return null; end if;
  cname := ag.key;
  select coalesce(jsonb_agg(jsonb_build_object('kind', case when d.coll = 'dep' then 'dep' else 'pay' end,
            'k', e.v ->> 'k', 'm', (e.v ->> 'm')::numeric, 't', (e.v ->> 't')::bigint, 'c', e.v ->> 'c',
            'x', coalesce((e.v ->> 'x')::int, 0), 'id', e.k)), '[]'::jsonb)
    into lines
    from public.docs d, jsonb_each(d.data -> 'o') e(k, v)
   where d.coll in ('dep', 'pay') and e.v ->> 'a' = ag.id
     and (e.v ->> 't')::bigint >= coalesce((ag.data ->> 'openT')::bigint, 0);
  return jsonb_build_object('n', ag.data ->> 'n', 'cashier', cname, 'mn', ag.data ->> 'mn',
    'open', coalesce((ag.data ->> 'open')::numeric, 0), 'openT', coalesce((ag.data ->> 'openT')::bigint, 0),
    'lines', lines, 'at', (extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;
revoke execute on function public.releve_caissier(text) from public, anon, authenticated;
grant execute on function public.releve_caissier(text) to service_role;

select 'OK : fonctions Mobcash de décembre 2026 installées' as statut;
