-- =====================================================================
-- Mobcash Agents : schéma Supabase + règles d'accès (RLS)
-- DRAFT v1, reconstitué depuis index.html (le script d'origine n'est pas
-- dans le dépôt). Les lignes marquées "GUESS" sont des suppositions.
--
-- À coller dans Supabase > SQL Editor. Le script peut être relancé.
--
-- MISE EN PLACE DU COMPTE ADMINISTRATEUR (owner), dans cet ordre :
--   1. Supabase > Authentication > Users > "Add user" > "Create new user" :
--      votre e-mail + mot de passe, cochez "Auto Confirm User".
--   2. Remplacez l'adresse ci-dessous (OWNER_EMAIL) par cette même adresse.
--   3. Lancez ce script. Il inscrit ce compte comme administrateur.
--   4. Ouvrez l'application et touchez « Se connecter » (pas « Créer »).
--
-- Pourquoi : l'URL Supabase et la clé publique sont lisibles dans
-- index.html (site public). Avec l'ancien principe « le premier compte
-- créé devient administrateur », n'importe qui ouvrant le site avant vous
-- pouvait prendre la place. Ici l'administrateur est fixé dans le script,
-- et claim_owner / bootstrap_confirm ne donnent plus jamais ce rôle.
-- =====================================================================

-- ---------- 0. Configuration ----------
create table if not exists public.app_config (
  k text primary key,
  v text not null
);
alter table public.app_config enable row level security;   -- aucune policy : invisible depuis l'API
revoke all on public.app_config from anon, authenticated;

insert into public.app_config (k, v)
values ('owner_email', lower('CHANGE-ME@example.com'))     -- <<< OWNER_EMAIL : à remplacer
on conflict (k) do update set v = excluded.v;

-- ---------- 1. Tables ----------
create table if not exists public.members (
  uid        uuid primary key references auth.users (id) on delete cascade,
  login      text not null,
  role       text not null check (role in ('owner', 'op')),
  perms      jsonb not null default '{}'::jsonb,   -- clés : det, rel, ann, rep (0/1)
  created_at timestamptz not null default now()
);
-- un seul administrateur possible, même en cas d'appels simultanés
create unique index if not exists members_one_owner on public.members (role) where role = 'owner';

create table if not exists public.docs (
  coll       text not null,      -- agents | dep | pay | ver | own
  id         text not null,      -- id agent, ou jour / mois
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid default auth.uid(),
  primary key (coll, id)
);
-- une base créée par une ancienne version du script n'a pas ces colonnes
alter table public.docs add column if not exists updated_by uuid default auth.uid();
alter table public.members add column if not exists created_at timestamptz not null default now();
create index if not exists docs_updated_at on public.docs (updated_at);

alter table public.members enable row level security;
alter table public.docs    enable row level security;

-- ---------- 2. Fonctions utilitaires ----------
create or replace function public.my_role()
returns text language sql stable security definer set search_path = '' as $$
  select role from public.members where uid = auth.uid()
$$;

create or replace function public.my_perm(p text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((perms ->> p)::int = 1, false) from public.members where uid = auth.uid()
$$;

-- fusion profonde, même règle que deep() dans index.html :
-- les objets sont fusionnés, tout le reste (tableaux, nombres, null) remplace.
create or replace function public.jsonb_deep_merge(a jsonb, b jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(a) = 'object' and jsonb_typeof(b) = 'object' then
      coalesce((
        select jsonb_object_agg(k,
          case when jsonb_typeof(a -> k) = 'object' and jsonb_typeof(b -> k) = 'object'
               then public.jsonb_deep_merge(a -> k, b -> k)
               when b ? k then b -> k
               else a -> k end)
        from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) keys
      ), '{}'::jsonb)
    else b end
$$;

-- ---------- 3. Policies (lecture seule ; toute écriture passe par les RPC) ----------
drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated using (
  public.my_role() = 'owner'
  -- L'opérateur lit agents/dep/pay/ver (l'appli en a besoin pour calculer
  -- les limites avant un dépôt). Jamais 'own' (caisse, commissions, bénéfice).
  or (public.my_role() = 'op' and coll in ('agents', 'dep', 'pay', 'ver'))
);

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (
  public.my_role() = 'owner' or uid = auth.uid()
);

revoke insert, update, delete on public.docs, public.members from anon, authenticated;
grant select on public.docs, public.members to authenticated;
revoke all on public.docs, public.members from anon;

-- ---------- 4. RPC ----------
-- on supprime d'abord les versions existantes (l'ancien script pouvait
-- avoir d'autres types de retour, ce qui bloquerait "create or replace")
drop function if exists public.whoami(), public.has_owner(), public.claim_owner(),
  public.bootstrap_confirm(text), public.set_operator(uuid, text, jsonb),
  public.remove_operator(uuid), public.put_doc(text, text, jsonb), public.merge_doc(text, text, jsonb);
create or replace function public.whoami()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role', role, 'login', login, 'perms', perms)
  from public.members where uid = auth.uid()
$$;

create or replace function public.has_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where role = 'owner')
$$;

-- Ne donne plus JAMAIS le rôle d'administrateur depuis l'appli.
-- Même limité à OWNER_EMAIL ce serait risqué : si "Confirm email" est
-- désactivé, quelqu'un pourrait créer un compte avec votre adresse avant
-- vous et devenir administrateur. Seule la section 7 de ce script inscrit
-- l'administrateur. Gardé pour que l'appli reçoive un refus propre.
create or replace function public.claim_owner()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'owner is set by supabase-setup.sql only' using errcode = '42501';
end $$;

-- L'appli appelait ceci pour valider l'e-mail du premier compte sans
-- confirmation. C'est ce qui permettait à quiconque de créer un compte
-- avec VOTRE adresse et de le faire valider. Désormais : ne fait rien.
-- GUESS : l'ancienne version passait email_confirmed_at = now().
create or replace function public.bootstrap_confirm(p_email text)
returns boolean language sql security definer set search_path = '' as $$
  select false
$$;

create or replace function public.set_operator(p_uid uuid, p_login text, p_perms jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare clean jsonb;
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
  -- on ne garde que les 4 droits connus, en 0/1
  select coalesce(jsonb_object_agg(k, case when (p_perms ->> k) in ('1', 'true') then 1 else 0 end), '{}'::jsonb)
    into clean from unnest(array['det', 'rel', 'ann', 'rep']) k;
  insert into public.members (uid, login, role, perms)
  values (p_uid, lower(coalesce(p_login, '')), 'op', clean)
  on conflict (uid) do update set login = excluded.login, perms = excluded.perms;
  -- GUESS : l'appli crée l'opérateur par signUp puis lui donne son e-mail et
  -- son mot de passe. Si "Confirm email" est actif, il ne pourrait pas se
  -- connecter ; l'administrateur se porte garant, on valide donc le compte.
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = p_uid;
end $$;

create or replace function public.remove_operator(p_uid uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'owner only' using errcode = '42501';
  end if;
  delete from public.members where uid = p_uid and role = 'op';
  -- Le compte auth reste (il n'a plus aucun accès). À supprimer à la main
  -- dans Authentication > Users si besoin.
end $$;

-- Écriture complète d'un document : administrateur seulement.
create or replace function public.put_doc(p_coll text, p_id text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'owner only' using errcode = '42501';
  end if;
  if p_coll not in ('agents', 'dep', 'pay', 'ver', 'own') then
    raise exception 'bad collection' using errcode = '22023';
  end if;
  insert into public.docs (coll, id, data, updated_at, updated_by)
  values (p_coll, p_id, coalesce(p_data, '{}'::jsonb), clock_timestamp(), auth.uid())
  on conflict (coll, id) do update set data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by
  returning data into r;
  return r;
end $$;

-- Fusion d'un patch dans un document.
-- Administrateur : tout. Opérateur : uniquement dans 'dep', et seulement
--   a) ajouter un NOUVEAU dépôt marqué by = 's' ;
--   b) annuler (x, xt, xb = 's') un de SES dépôts non validé, s'il a le droit 'ann'.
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
begin
  if v_role is null then
    raise exception 'no access' using errcode = '42501';
  end if;
  if p_coll not in ('agents', 'dep', 'pay', 'ver', 'own') or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'bad request' using errcode = '22023';
  end if;

  -- verrouille la ligne pour éviter deux fusions en même temps
  select data into cur from public.docs where coll = p_coll and id = p_id for update;

  if v_role = 'op' then
    if p_coll <> 'dep' or (select array_agg(x) from jsonb_object_keys(p_patch) x) <> array['o']
       or jsonb_typeof(p_patch -> 'o') <> 'object' then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    select data into ver from public.docs where coll = 'ver' and id = p_id;
    for k, e in select * from jsonb_each(p_patch -> 'o') loop
      old := cur -> 'o' -> k;
      if jsonb_typeof(e) <> 'object' then
        raise exception 'not allowed' using errcode = '42501';
      elsif old is null then
        -- (a) nouveau dépôt : forcément le sien, jamais importé ni annulé
        if e ->> 'by' is distinct from 's' or e ? 'imp' or e ? 'x' or e ? 'mg'
           or jsonb_typeof(e -> 'm') <> 'number' or (e ->> 'm')::numeric <= 0
           or coalesce(e ->> 'a', '') = '' then
          raise exception 'not allowed' using errcode = '42501';
        end if;
        -- l'agent doit exister
        if not exists (select 1 from public.docs where coll = 'agents' and id = e ->> 'a') then
          raise exception 'unknown agent' using errcode = '42501';
        end if;
      else
        -- (b) annulation d'un de ses dépôts, non validé
        if not public.my_perm('ann')
           or old ->> 'by' is distinct from 's' or old ? 'imp' or old ? 'x'
           or (ver -> 'o') ? k
           or exists (select 1 from jsonb_object_keys(e) f where f not in ('x', 'xt', 'xb'))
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

-- ---------- 5. Droits d'exécution ----------
revoke execute on all functions in schema public from public, anon;
grant execute on function public.has_owner() to anon, authenticated;   -- appelé avant connexion
grant execute on function public.whoami(), public.claim_owner(), public.bootstrap_confirm(text),
  public.set_operator(uuid, text, jsonb), public.remove_operator(uuid),
  public.put_doc(text, text, jsonb), public.merge_doc(text, text, jsonb)
  to authenticated;
-- les policies appellent my_role()/my_perm() avec les droits de l'utilisateur
grant execute on function public.my_role(), public.my_perm(text) to authenticated;

-- ---------- 6. Temps réel (l'appli écoute les changements de 'docs') ----------
do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;

-- ---------- 7. Inscription de l'administrateur ----------
-- Si le compte OWNER_EMAIL existe déjà (étape 1) et qu'aucun administrateur
-- n'est encore inscrit, il le devient maintenant.
insert into public.members (uid, login, role)
select u.id, lower(u.email), 'owner'
from auth.users u
join public.app_config c on c.k = 'owner_email' and lower(u.email) = c.v
where not exists (select 1 from public.members where role = 'owner')
on conflict do nothing;

select case when public.has_owner() then 'OK : administrateur inscrit'
            else 'ATTENTION : aucun administrateur. Créez le compte (étape 1), corrigez OWNER_EMAIL, relancez.' end as statut;
