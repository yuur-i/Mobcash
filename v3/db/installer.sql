-- Mobcash v3 : schéma relationnel (PostgreSQL / Supabase)
-- Schéma séparé « v3 » : ne touche ni à public.docs ni à la v2.
-- Montants en dinars entiers (bigint). Soldes du site en numeric (centimes).
-- Lectures : vues et tables en lecture selon le rôle (RLS). Écritures : fonctions SQL uniquement.

create schema if not exists v3;

-- ---------- Types ----------
create type v3.role_utilisateur as enum ('proprietaire', 'operateur');
create type v3.type_operation as enum (
  'depot',        -- crédit envoyé à l'agent sur le site : la dette monte
  'paiement',     -- l'agent paie : la dette baisse
  'retrait',      -- retrait payé par moi pour l'agent : la dette baisse
  'je_dois',      -- somme que je dois à l'agent : la dette baisse
  'paye_agent',   -- somme payée à l'agent : la dette monte
  'correction',   -- ajustement signé
  'commission'    -- commission déduite : la dette baisse
);
create type v3.source_saisie as enum ('app', 'bot', 'import_telegram', 'import_site', 'migration');
create type v3.mode_commission as enum ('deduite', 'especes');
create type v3.type_tresorerie as enum ('recharge_usdt', 'depense', 'remise', 'controle_master');
create type v3.categorie_depense as enum ('salaire', 'frais', 'vehicule', 'perso');
create type v3.statut_ordre_site as enum ('en_attente', 'en_cours', 'paye', 'erreur');

-- ---------- Comptes ----------
create table v3.utilisateur (
  id          uuid primary key references auth.users(id),
  nom         text not null,
  role        v3.role_utilisateur not null,
  actif       boolean not null default true,
  cree_le     timestamptz not null default now()
);
create table v3.permission (
  utilisateur_id uuid references v3.utilisateur(id) on delete cascade,
  code           text check (code in ('voir_dettes', 'envoyer_releve', 'annuler_ses_depots', 'voir_rapports', 'encaisser', 'valider_depots')),
  primary key (utilisateur_id, code)
);

-- ---------- Agents et caissiers ----------
create table v3.agent (
  id                    text primary key,              -- identifiant v2 conservé
  nom                   text not null,
  ville                 text not null default '',
  telephone             text,
  adresse               text,
  geo_lat               double precision,
  geo_lng               double precision,
  geo_texte             text,                            -- saisie d'origine (lien Maps ou coordonnées)
  limite                bigint not null default 500000 check (limite >= 0),
  delai_jours           smallint not null default 3 check (delai_jours > 0),
  jour_reglement        smallint check (jour_reglement between 0 and 6),
  depassement_autorise  boolean not null default false,
  actif                 boolean not null default true,
  supprime_le           timestamptz,
  fusionne_dans         text references v3.agent(id),
  solde_depart          bigint not null default 0,
  solde_depart_le       timestamptz,
  taux_depot            numeric(5,2) not null default 5,
  taux_retrait          numeric(5,2) not null default 2,
  part_mienne           numeric(5,2) not null default 20,
  part_agent            numeric(5,2),
  mode_commission       v3.mode_commission not null default 'deduite',
  objectif_mensuel      bigint,
  nom_compte_principal  text,
  sans_compte_principal boolean not null default false,
  extra                 jsonb not null default '{}',     -- champs v2 non repris en colonnes (aucune perte)
  cree_le               timestamptz not null default now()
);
create table v3.utilisateur_agent (                       -- agents permis à un opérateur (aucune ligne = tous)
  utilisateur_id uuid references v3.utilisateur(id) on delete cascade,
  agent_id       text references v3.agent(id),
  primary key (utilisateur_id, agent_id)
);

create table v3.site_epos (                               -- comptes du site managment.io (synchro PC)
  cashdesk_id bigint primary key,
  nom         text not null,
  solde       numeric(14,2) not null default 0,
  est_master  boolean not null default false,
  supprime    boolean not null default false,
  maj_le      timestamptz not null default now()
);

create table v3.caissier (
  id          bigint generated always as identity primary key,
  agent_id    text not null references v3.agent(id),
  nom         text not null,
  limite      bigint check (limite >= 0),
  actif       boolean not null default true,             -- false = plus dans la liste de l'agent, gardé pour l'historique
  ordre       smallint,
  cashdesk_id bigint references v3.site_epos(cashdesk_id),
  cree_le     timestamptz not null default now()
);
create unique index caissier_nom_uq on v3.caissier (agent_id, nom);  -- nom exact, comme la v2

create table v3.alias_compte_site (                       -- intitulé de compte du site -> agent / caissier (ex-« ep »)
  agent_id    text not null references v3.agent(id),
  cle         text not null,                             -- eposKey normalisée
  caissier_id bigint references v3.caissier(id),         -- null = compte de l'agent lui-même
  primary key (agent_id, cle)
);

-- ---------- Opérations (grand livre) ----------
create table v3.commission_mensuelle (
  id             text primary key,
  agent_id       text not null references v3.agent(id),
  mois           text not null,                          -- AAAA-MM, ou période du rapport du site
  date_cm        timestamptz not null,
  depots         bigint,
  retraits       bigint,
  commission     bigint not null,
  ma_part        bigint not null,
  cote_agent     bigint not null,                        -- commission - ma part (déduite de la dette ou payée en espèces)
  part_agent     bigint,
  mode           v3.mode_commission not null,
  source         text,
  annule_le      timestamptz,
  extra          jsonb not null default '{}',
  cree_le        timestamptz not null default now()
);

create table v3.operation (
  id               text primary key,                     -- identifiant v2 conservé, sinon généré
  type             v3.type_operation not null,
  agent_id         text not null references v3.agent(id),
  caissier_id      bigint references v3.caissier(id),
  montant          bigint not null,
  date_op          timestamptz not null,
  note             text,
  source           v3.source_saisie not null default 'app',
  saisi_par        uuid references v3.utilisateur(id),   -- null = bot ou import
  encaisseur_nom   text,                                 -- espèces ramassées par (tournée)
  encaisseur_id    uuid references v3.utilisateur(id),
  mode_paiement    text,
  reference        text,
  justificatif     text,                                 -- chemin dans le stockage « proofs »
  apres_cloture    boolean not null default false,
  ref_import       text unique,                          -- ex-« mg » (dépôt importé du site)
  commission_id    text references v3.commission_mensuelle(id),
  valide_le        timestamptz,
  valide_par       uuid references v3.utilisateur(id),
  annule_le        timestamptz,
  annule_par       uuid references v3.utilisateur(id),
  annule_par_bot   boolean not null default false,
  motif_annulation text,
  extra            jsonb not null default '{}',
  cree_le          timestamptz not null default now(),
  check (type = 'correction' or montant >= 0)
);
create index operation_agent_date on v3.operation (agent_id, date_op);
create index operation_date on v3.operation (date_op);

-- Effet d'une ligne sur la dette (même règle que core.effect)
create function v3.effet(o v3.operation) returns bigint language sql immutable as $$
  select case when o.annule_le is not null then 0
    when o.type in ('depot', 'paye_agent', 'correction') then o.montant
    else -o.montant end
$$;

create table v3.promesse (
  id        text primary key,
  agent_id  text not null references v3.agent(id),
  montant   bigint not null check (montant > 0),
  echeance  date not null,
  note      text,
  source    v3.source_saisie not null default 'app',
  cree_par  uuid references v3.utilisateur(id),
  cree_le   timestamptz not null default now(),
  annulee_le timestamptz,
  extra     jsonb not null default '{}'
);

create table v3.cloture_jour (
  jour        date primary key,
  cloture_par uuid references v3.utilisateur(id),
  cloture_le  timestamptz not null default now()
);

-- ---------- Trésorerie ----------
create table v3.mouvement_tresorerie (
  id             text primary key,
  type           v3.type_tresorerie not null,
  date_mvt       timestamptz not null,
  montant        bigint,                                 -- dépense, remise
  categorie      v3.categorie_depense,                   -- dépense
  encaisseur_nom text,                                   -- dépense payée avec l'argent ramassé, remise
  encaisseur_id  uuid references v3.utilisateur(id),
  usdt           numeric(14,2),                          -- recharge
  prix_achat     numeric(10,2),
  taux_credit    numeric(10,2),
  solde_constate bigint,                                 -- contrôle du master
  solde_attendu  bigint,
  note           text,
  saisi_par      uuid references v3.utilisateur(id),
  annule_le      timestamptz,
  motif_annulation text,
  extra          jsonb not null default '{}',
  cree_le        timestamptz not null default now(),
  check (type <> 'depense' or categorie is not null),
  check (type <> 'remise' or encaisseur_nom is not null)
);

create table v3.reglage (
  cle    text primary key,                               -- caisse_depart, master_depart, limite_defaut...
  valeur jsonb not null,
  maj_le timestamptz not null default now()
);

-- ---------- Tournée ----------
create table v3.tournee (
  id            bigint generated always as identity primary key,
  jour          date not null,
  encaisseur_id uuid not null references v3.utilisateur(id),
  depart        text,
  demarree_le   timestamptz,
  terminee_le   timestamptz,
  unique (jour, encaisseur_id)
);
create table v3.tournee_arret (
  tournee_id bigint references v3.tournee(id) on delete cascade,
  agent_id   text references v3.agent(id),
  ordre      smallint,
  ajout_manuel boolean not null default false,
  retire     boolean not null default false,
  visite_le  timestamptz,
  primary key (tournee_id, agent_id)
);

create table v3.tournee_position (                        -- suivi GPS, seulement entre Démarrer et Terminer
  id         bigint generated always as identity primary key,
  tournee_id bigint not null references v3.tournee(id) on delete cascade,
  lat        double precision not null,
  lng        double precision not null,
  precision_m real,
  le         timestamptz not null
);
create index tournee_position_t on v3.tournee_position (tournee_id, le);

-- ---------- Téléphones (APK Android, PWA) ----------
create table v3.appareil (
  id             bigint generated always as identity primary key,
  utilisateur_id uuid not null references v3.utilisateur(id) on delete cascade,
  jeton_push     text not null unique,                   -- FCM (Android) ou Web Push
  plateforme     text not null check (plateforme in ('android', 'web')),
  vu_le          timestamptz not null default now()
);

-- ---------- Relevés publics ----------
create table v3.lien_releve (
  jeton       text primary key,
  agent_id    text not null references v3.agent(id),
  caissier_id bigint references v3.caissier(id),         -- null = relevé de l'agent entier
  cree_le     timestamptz not null default now(),
  revoque_le  timestamptz
);

-- ---------- Bot Telegram ----------
create table v3.tg_groupe (
  chat_id     bigint primary key,
  titre       text,
  agent_id    text references v3.agent(id),
  caissier_id bigint references v3.caissier(id),         -- caissier par défaut
  actif       boolean not null default true,
  rappels     boolean not null default false
);
create table v3.tg_confirmateur (
  id             bigint generated always as identity primary key,
  tg_user_id     bigint unique,                          -- rempli à son premier passage
  tg_username    text unique,
  utilisateur_id uuid references v3.utilisateur(id),
  libelle        text not null
);
create table v3.tg_message (
  chat_id    bigint,
  message_id bigint,
  de_id      bigint,
  de_nom     text,
  texte      text,
  envoye_le  timestamptz,
  brut       jsonb,
  primary key (chat_id, message_id)
);
create table v3.tg_demande (                              -- une ligne reconnue dans un message
  chat_id      bigint,
  message_id   bigint,
  ligne        int,
  operation_id text references v3.operation(id),
  confirme_par bigint,
  cree_le      timestamptz not null default now(),
  annule_le    timestamptz,
  primary key (chat_id, message_id, ligne)
);
create table v3.tg_carte (
  chat_id    bigint,
  message_id bigint,
  pour_user  bigint,
  carte_id   bigint not null,
  texte      text,
  cree_le    timestamptz not null default now(),
  primary key (chat_id, message_id, pour_user)
);
create table v3.tg_drapeau (                              -- idempotence (décision, tournée, remise...)
  type       text,
  chat_id    bigint,
  message_id bigint,
  cree_le    timestamptz not null default now(),
  primary key (type, chat_id, message_id)
);
create table v3.tg_evenement (
  id      bigint generated always as identity primary key,
  type    text,
  chat_id bigint,
  brut    jsonb,
  cree_le timestamptz not null default now()
);

-- ---------- Site management ----------
create table v3.ordre_paiement_site (
  id           bigint generated always as identity primary key,
  operation_id text not null unique references v3.operation(id),
  cashdesk_id  bigint references v3.site_epos(cashdesk_id),
  montant      bigint not null check (montant > 0),
  statut       v3.statut_ordre_site not null default 'en_attente',
  demande_par  text,                                     -- 'bot' ou 'app'
  demande_le   timestamptz not null default now(),
  pris_le      timestamptz,
  paye_le      timestamptz,
  reference    text,
  erreur       text
);
create table v3.site_depot (
  cle         text primary key,
  date_locale timestamp not null,
  jour        date generated always as (date_locale::date) stored,
  cashdesk_id bigint,
  nom_epos    text,
  montant     numeric(14,2) not null,
  admin       text,
  importe_le  timestamptz not null default now()
);
create table v3.site_sync (
  id          int primary key default 1 check (id = 1),
  dernier_envoi timestamptz,
  connecte    boolean,
  derniere_erreur text
);

-- ---------- Sûreté ----------
create table v3.journal_audit (
  id         bigint generated always as identity primary key,
  le         timestamptz not null default clock_timestamp(),
  uid        uuid,                                       -- null = bot ou système
  table_nom  text not null,
  ligne_id   text not null,
  action     text not null,
  avant      jsonb,
  apres      jsonb
);
create table v3.sauvegarde (
  id      bigint generated always as identity primary key,
  faite_le timestamptz not null default now(),
  octets  int,
  contenu jsonb not null
);
create table v3.secret (                                  -- jamais exposé à l'API (clés bot, cron, PC)
  cle    text primary key,
  valeur text not null
);

-- Audit générique sur les tables métier
create function v3.audit() returns trigger language plpgsql security definer set search_path = v3 as $$
declare k text;
begin
  if current_setting('v3.migration', true) = '1' then return coalesce(new, old); end if;
  k := coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id', to_jsonb(new)->>'jour', to_jsonb(old)->>'jour', to_jsonb(new)->>'cle', to_jsonb(old)->>'cle', '?');
  insert into v3.journal_audit (uid, table_nom, ligne_id, action, avant, apres)
  values (auth.uid(), tg_table_name, k,
          case tg_op when 'INSERT' then 'ajout' when 'UPDATE' then 'modif' else 'suppression' end,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['agent','caissier','operation','promesse','cloture_jour','mouvement_tresorerie',
                           'commission_mensuelle','reglage','lien_releve','ordre_paiement_site','utilisateur','permission'] loop
    execute format('create trigger audit after insert or update or delete on v3.%I for each row execute function v3.audit()', t);
  end loop;
end $$;

-- Solde simple par agent (le détail par caissier et l'ancienneté restent dans core)
create view v3.v_solde_agent with (security_invoker = true) as
  select a.id as agent_id, a.nom,
         a.solde_depart + coalesce(sum(v3.effet(o)) filter (where o.date_op >= coalesce(a.solde_depart_le, '-infinity')), 0) as solde,
         max(o.date_op) filter (where o.type = 'paiement' and o.annule_le is null) as dernier_paiement
  from v3.agent a left join v3.operation o on o.agent_id = a.id
  where a.supprime_le is null
  group by a.id;

-- RLS : tout est fermé par défaut ; les politiques et les fonctions d'écriture sont dans rls.sql et api.sql.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'v3' loop
    execute format('alter table v3.%I enable row level security', t);
  end loop;
end $$;
-- Mobcash v3 : migration depuis la v2 (public.docs et tables annexes) vers le schéma v3.
-- Lecture seule côté v2. Relançable : vide le schéma v3 puis le remplit.
-- Refuse de tourner une fois la bascule faite (réglage « bascule_faite »).


-- Valeur « vraie » au sens JavaScript (1, true, "1", texte non vide...).
create or replace function v3._vrai(j jsonb) returns boolean language sql immutable as $$
  select j is not null and j <> 'null'::jsonb and j <> 'false'::jsonb and j <> '0'::jsonb and j <> '""'::jsonb and j <> '"0"'::jsonb
$$;
-- Nombre JS (+x) ; texte vide ou absent -> null.
create or replace function v3._num(j jsonb) returns numeric language sql immutable as $$
  select case when j is null or jsonb_typeof(j) = 'null' then null
              when jsonb_typeof(j) = 'number' then (j #>> '{}')::numeric
              when jsonb_typeof(j) = 'string' and btrim(j #>> '{}') ~ '^-?\d+(\.\d+)?$' then btrim(j #>> '{}')::numeric
              when jsonb_typeof(j) = 'boolean' then case when j = 'true'::jsonb then 1 else 0 end
              else null end
$$;
-- Horodatage en millisecondes -> timestamptz
create or replace function v3._ts(j jsonb) returns timestamptz language sql immutable as $$
  select case when v3._num(j) is null then null else to_timestamp(v3._num(j) / 1000.0) end
$$;
create or replace function v3._ms(t timestamptz) returns bigint language sql immutable as $$
  select round(extract(epoch from t) * 1000)::bigint
$$;

create or replace function v3.migrer() returns jsonb language plpgsql security definer set search_path = v3, public as $$
declare
  owner_uid uuid; op_uid uuid; op_nom text; cfg jsonb; r record; pk text; pv jsonb;
  cid bigint; rapport jsonb := '{}'; avert text[] := '{}';
  map_k constant jsonb := '{"p":"paiement","w":"retrait","d":"je_dois","o":"paye_agent","r":"correction","c":"commission"}';
  map_perm constant jsonb := '{"det":"voir_dettes","rel":"envoyer_releve","ann":"annuler_ses_depots","rep":"voir_rapports","enc":"encaisser","val":"valider_depots"}';
  dep_cles constant text[] := array['a','c','m','t','n','by','x','xt','xb','xr','imp','mg','col','pm','ref','ph','lc'];
  own_cles constant text[] := array['k','t','m','n','x','xt','xr','usdt','buy','cr','cat','col','solde','exp','by'];
begin
  if exists (select 1 from v3.reglage where cle = 'bascule_faite') then
    raise exception 'La bascule vers la v3 est faite : la migration depuis la v2 est interdite.';
  end if;
  perform set_config('v3.migration', '1', true);

  truncate v3.tg_demande, v3.tg_carte, v3.tg_drapeau, v3.tg_evenement, v3.tg_message, v3.tg_confirmateur, v3.tg_groupe,
           v3.ordre_paiement_site, v3.site_depot, v3.site_sync, v3.lien_releve, v3.tournee_position, v3.tournee_arret, v3.tournee,
           v3.operation, v3.commission_mensuelle, v3.promesse, v3.cloture_jour, v3.mouvement_tresorerie, v3.reglage,
           v3.alias_compte_site, v3.caissier, v3.site_epos, v3.utilisateur_agent, v3.agent, v3.appareil, v3.permission,
           v3.utilisateur, v3.journal_audit, v3.secret restart identity cascade;

  select data into cfg from public.docs where coll = 'own' and id = 'cfg';
  cfg := coalesce(cfg, '{}');

  -- 1. Comptes
  select uid into owner_uid from public.members where role = 'owner' limit 1;
  select uid into op_uid from public.members where role = 'op' limit 1;
  op_nom := coalesce(nullif(cfg->>'opName', ''), nullif(cfg->>'colName', ''), 'Opérateur');
  insert into v3.utilisateur (id, nom, role, cree_le)
    select uid, case when role = 'owner' then 'adem' else op_nom end,
           case when role = 'owner' then 'proprietaire'::v3.role_utilisateur else 'operateur' end, created_at
    from public.members;
  for r in select uid, perms from public.members where role = 'op' loop
    for pk, pv in select * from jsonb_each(coalesce(r.perms, '{}')) loop
      if pk = 'ag' then null;  -- agents permis : après les agents
      elsif map_perm ? pk then
        if v3._vrai(pv) then insert into v3.permission values (r.uid, map_perm->>pk); end if;
      else avert := avert || ('permission inconnue ignorée : ' || pk);
      end if;
    end loop;
  end loop;

  -- 2. Comptes du site
  insert into v3.site_epos (cashdesk_id, nom, solde, est_master, supprime, maj_le)
    select cashdesk_id, name, balance, is_master, deleted, updated_at from public.site_epos;

  -- 3. Agents
  insert into v3.agent (id, nom, ville, telephone, adresse, geo_texte, geo_lat, geo_lng, limite, delai_jours, jour_reglement,
                        depassement_autorise, actif, supprime_le, solde_depart, solde_depart_le, taux_depot, taux_retrait,
                        part_mienne, part_agent, mode_commission, objectif_mensuel, nom_compte_principal, sans_compte_principal, extra)
  select d.id, coalesce(d.data->>'n', '?'), coalesce(d.data->>'city', ''), nullif(d.data->>'tel', ''), nullif(d.data->>'adr', ''),
         nullif(d.data->>'geo', ''),
         (regexp_match(d.data->>'geo', '(-?\d{1,2}\.\d+)\s*[,;]\s*(-?\d{1,3}\.\d+)'))[1]::float8,
         (regexp_match(d.data->>'geo', '(-?\d{1,2}\.\d+)\s*[,;]\s*(-?\d{1,3}\.\d+)'))[2]::float8,
         coalesce(v3._num(d.data->'lim'), 0), coalesce(nullif(v3._num(d.data->'days'), 0), 3),
         v3._num(d.data->'jour')::smallint,
         v3._vrai(d.data->'ovr'), not v3._vrai(d.data->'off'),
         case when v3._vrai(d.data->'del') then coalesce(v3._ts(case when v3._num(d.data->'del') > 1e12 then d.data->'del' end), d.updated_at) end,
         coalesce(v3._num(d.data->'open'), 0), v3._ts(d.data->'openT'),
         coalesce(v3._num(d.data->'rd'), 5), coalesce(v3._num(d.data->'rw'), 2), coalesce(v3._num(d.data->'mine'), 20), v3._num(d.data->'his'),
         case when d.data->>'mode' = 'cash' then 'especes'::v3.mode_commission else 'deduite' end,
         v3._num(d.data->'obj'), nullif(d.data->>'mn', ''), v3._vrai(d.data->'nm'),
         d.data - array['n','city','tel','adr','geo','lim','days','jour','ovr','off','del','moved','open','openT','rd','rw','mine','his',
                        'mode','obj','mn','nm','cash','cl','ep','tok','ctok']
  from public.docs d where d.coll = 'agents';
  update v3.agent a set fusionne_dans = d.data->>'moved'
    from public.docs d where d.coll = 'agents' and d.id = a.id and d.data ? 'moved'
     and exists (select 1 from v3.agent b where b.id = d.data->>'moved');

  insert into v3.utilisateur_agent
    select m.uid, x from public.members m, jsonb_array_elements_text(case when jsonb_typeof(m.perms->'ag') = 'array' then m.perms->'ag' else '[]' end) x
    where exists (select 1 from v3.agent where id = x);

  -- 4. Caissiers de la liste de chaque agent (actifs), avec limite
  insert into v3.caissier (agent_id, nom, limite, actif, ordre)
    select d.id, c.nom, v3._num(d.data->'cl'->c.nom), true, c.i - 1
    from public.docs d, jsonb_array_elements_text(case when jsonb_typeof(d.data->'cash') = 'array' then d.data->'cash' else '[]' end) with ordinality c(nom, i)
    where d.coll = 'agents'
    on conflict do nothing;
  -- Caissiers vus dans les lignes ou les limites mais absents de la liste : gardés inactifs pour l'historique
  insert into v3.caissier (agent_id, nom, actif)
    select distinct x.a, x.c, false from (
      select o.value->>'a' a, o.value->>'c' c from public.docs d, jsonb_each(d.data->'o') o
        where d.coll in ('dep', 'pay') and jsonb_typeof(d.data->'o') = 'object' and coalesce(o.value->>'c', '') <> ''
      union select d.id, k2 from public.docs d, jsonb_object_keys(case when jsonb_typeof(d.data->'cl') = 'object' then d.data->'cl' else '{}' end) k2
        where d.coll = 'agents'
      union select d.id, c2.key from public.docs d, jsonb_each_text(case when jsonb_typeof(d.data->'ctok') = 'object' then d.data->'ctok' else '{}' end) c2
        where d.coll = 'agents'
      union select d.id, ep2.value from public.docs d, jsonb_each_text(case when jsonb_typeof(d.data->'ep') = 'object' then d.data->'ep' else '{}' end) ep2
        where d.coll = 'agents' and ep2.value <> ''
    ) x where exists (select 1 from v3.agent where id = x.a)
    on conflict do nothing;
  update v3.caissier c set limite = v3._num(d.data->'cl'->c.nom)
    from public.docs d where d.coll = 'agents' and d.id = c.agent_id and c.limite is null and v3._num(d.data->'cl'->c.nom) is not null;
  -- Numéro de compte du site (tg_site_map, nom exact sans casse)
  update v3.caissier c set cashdesk_id = m.cashdesk_id
    from public.tg_site_map m where lower(m.cashier) = lower(c.nom) and exists (select 1 from v3.site_epos s where s.cashdesk_id = m.cashdesk_id);

  -- 5. Alias des comptes du site (ep)
  insert into v3.alias_compte_site (agent_id, cle, caissier_id)
    select d.id, ep.key, (select id from v3.caissier c where c.agent_id = d.id and c.nom = ep.value)
    from public.docs d, jsonb_each_text(case when jsonb_typeof(d.data->'ep') = 'object' then d.data->'ep' else '{}' end) ep
    where d.coll = 'agents';
  for r in select ep.key, ep.value from public.docs d, jsonb_each_text(case when jsonb_typeof(d.data->'ep') = 'object' then d.data->'ep' else '{}' end) ep
           where d.coll = 'agents' and ep.value <> '' and not exists (select 1 from v3.caissier c where c.agent_id = d.id and c.nom = ep.value) loop
    avert := avert || ('alias ' || r.key || ' -> caissier inconnu ' || r.value);
  end loop;

  -- 6. Liens de relevé
  insert into v3.lien_releve (jeton, agent_id)
    select d.data->>'tok', d.id from public.docs d where d.coll = 'agents' and coalesce(d.data->>'tok', '') <> '';
  insert into v3.lien_releve (jeton, agent_id, caissier_id)
    select ct.value, d.id, (select id from v3.caissier c where c.agent_id = d.id and c.nom = ct.key)
    from public.docs d, jsonb_each_text(case when jsonb_typeof(d.data->'ctok') = 'object' then d.data->'ctok' else '{}' end) ct
    where d.coll = 'agents' and ct.value <> '';

  -- 7. Commissions mensuelles (own, k = m)
  insert into v3.commission_mensuelle (id, agent_id, mois, date_cm, depots, retraits, commission, ma_part, cote_agent, part_agent, mode, source, annule_le, extra)
    select o.key, o.value->>'a', coalesce(o.value->>'month', d.id), v3._ts(o.value->'t'), v3._num(o.value->'dep'), v3._num(o.value->'wd'),
           coalesce(v3._num(o.value->'com'), 0), coalesce(v3._num(o.value->'mine'), 0), coalesce(v3._num(o.value->'side'), 0), v3._num(o.value->'his'),
           case when o.value->>'mode' = 'cash' then 'especes'::v3.mode_commission else 'deduite' end, o.value->>'src',
           case when v3._vrai(o.value->'x') then coalesce(v3._ts(o.value->'xt'), v3._ts(o.value->'t')) end,
           o.value - array['k','a','month','t','dep','wd','com','mine','side','his','mode','src','x','xt'] || jsonb_build_object('_jour', d.id)
    from public.docs d, jsonb_each(d.data->'o') o
    where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and o.value->>'k' = 'm';

  -- 8. Opérations : dépôts
  insert into v3.operation (id, type, agent_id, caissier_id, montant, date_op, note, source, saisi_par, encaisseur_nom, encaisseur_id,
                            mode_paiement, reference, justificatif, apres_cloture, ref_import, valide_le, valide_par,
                            annule_le, annule_par, annule_par_bot, motif_annulation, extra)
  select o.key, 'depot', o.value->>'a',
         (select id from v3.caissier c where c.agent_id = o.value->>'a' and c.nom = o.value->>'c'),
         v3._num(o.value->'m'), v3._ts(o.value->'t'), o.value->>'n',
         case when v3._vrai(o.value->'imp') then (case when coalesce(o.value->>'mg', '') <> '' then 'import_site' else 'import_telegram' end)::v3.source_saisie
              when o.value->>'n' ilike 'telegram (bot)%' or o.value->>'by' = 'bot' then 'bot' else 'app' end,
         case o.value->>'by' when 'o' then owner_uid when 's' then (case when o.value->>'n' ilike 'telegram (bot)%' then null else op_uid end) end,
         nullif(o.value->>'col', ''), (select id from v3.utilisateur u where lower(u.nom) = lower(o.value->>'col')),
         o.value->>'pm', o.value->>'ref', o.value->>'ph', v3._vrai(o.value->'lc'), nullif(o.value->>'mg', ''),
         case when v3._vrai(o.value->'imp') or o.value->>'by' = 'o' then v3._ts(o.value->'t')
              when exists (select 1 from public.docs vd where vd.coll = 'ver' and vd.data->'o' ? o.key)
                then (select min(vd.updated_at) from public.docs vd where vd.coll = 'ver' and vd.data->'o' ? o.key) end,
         case when v3._vrai(o.value->'imp') or o.value->>'by' = 'o'
                or exists (select 1 from public.docs vd where vd.coll = 'ver' and vd.data->'o' ? o.key) then owner_uid end,
         case when v3._vrai(o.value->'x') then coalesce(v3._ts(o.value->'xt'), v3._ts(o.value->'t')) end,
         case when v3._vrai(o.value->'x') then case o.value->>'xb' when 'o' then owner_uid when 's' then op_uid end end,
         v3._vrai(o.value->'x') and coalesce(o.value->>'xb', '') not in ('o', 's'),
         o.value->>'xr',
         (o.value - dep_cles) || jsonb_build_object('_jour', d.id) || case when o.value ? 'xb' then jsonb_build_object('_xb', o.value->'xb') else '{}' end
                                || case when o.value ? 'by' then jsonb_build_object('_by', o.value->'by') else '{}' end
  from public.docs d, jsonb_each(d.data->'o') o
  where d.coll = 'dep' and jsonb_typeof(d.data->'o') = 'object' and jsonb_typeof(o.value) = 'object';

  -- 9. Opérations : autres lignes (pay)
  for r in select d.id jour, o.key, o.value from public.docs d, jsonb_each(d.data->'o') o
           where d.coll = 'pay' and jsonb_typeof(d.data->'o') = 'object' and jsonb_typeof(o.value) = 'object'
             and not (map_k ? (o.value->>'k')) loop
    raise exception 'Ligne pay %/% de type inconnu : %', r.jour, r.key, r.value->>'k';
  end loop;
  insert into v3.operation (id, type, agent_id, caissier_id, montant, date_op, note, source, saisi_par, encaisseur_nom, encaisseur_id,
                            mode_paiement, reference, justificatif, apres_cloture, ref_import, commission_id, valide_le, valide_par,
                            annule_le, annule_par, annule_par_bot, motif_annulation, extra)
  select o.key, (map_k->>(o.value->>'k'))::v3.type_operation, o.value->>'a',
         (select id from v3.caissier c where c.agent_id = o.value->>'a' and c.nom = o.value->>'c'),
         v3._num(o.value->'m'), v3._ts(o.value->'t'), o.value->>'n',
         case when v3._vrai(o.value->'imp') then (case when coalesce(o.value->>'mg', '') <> '' then 'import_site' else 'import_telegram' end)::v3.source_saisie
              when o.value->>'n' ilike 'telegram (bot)%' or o.value->>'by' = 'bot' then 'bot' else 'app' end,
         case o.value->>'by' when 'o' then owner_uid when 's' then op_uid end,
         nullif(o.value->>'col', ''), (select id from v3.utilisateur u where lower(u.nom) = lower(o.value->>'col')),
         o.value->>'pm', o.value->>'ref', o.value->>'ph', v3._vrai(o.value->'lc'), nullif(o.value->>'mg', ''),
         (select cm.id from v3.commission_mensuelle cm where cm.extra->>'payId' = o.key),
         v3._ts(o.value->'t'), null,
         case when v3._vrai(o.value->'x') then coalesce(v3._ts(o.value->'xt'), v3._ts(o.value->'t')) end,
         case when v3._vrai(o.value->'x') then case o.value->>'xb' when 'o' then owner_uid when 's' then op_uid end end,
         v3._vrai(o.value->'x') and coalesce(o.value->>'xb', '') not in ('o', 's'),
         o.value->>'xr',
         (o.value - dep_cles - 'k') || jsonb_build_object('_jour', d.id) || case when o.value ? 'xb' then jsonb_build_object('_xb', o.value->'xb') else '{}' end
                                      || case when o.value ? 'by' then jsonb_build_object('_by', o.value->'by') else '{}' end
  from public.docs d, jsonb_each(d.data->'o') o
  where d.coll = 'pay' and jsonb_typeof(d.data->'o') = 'object' and jsonb_typeof(o.value) = 'object';

  -- 10. Trésorerie (own mensuels, k = t, e, h, k)
  for r in select d.id jour, o.key, o.value from public.docs d, jsonb_each(d.data->'o') o
           where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and coalesce(o.value->>'k', '') not in ('t', 'e', 'h', 'k', 'm') loop
    raise exception 'Ligne own %/% de type inconnu : %', r.jour, r.key, r.value->>'k';
  end loop;
  insert into v3.mouvement_tresorerie (id, type, date_mvt, montant, categorie, encaisseur_nom, encaisseur_id, usdt, prix_achat, taux_credit,
                                       solde_constate, solde_attendu, note, annule_le, motif_annulation, extra)
  select o.key,
         (case o.value->>'k' when 't' then 'recharge_usdt' when 'e' then 'depense' when 'h' then 'remise' else 'controle_master' end)::v3.type_tresorerie,
         v3._ts(o.value->'t'), v3._num(o.value->'m'),
         case when o.value->>'k' = 'e' then (case o.value->>'cat' when 'sal' then 'salaire' when 'perso' then 'perso' when 'veh' then 'vehicule' else 'frais' end)::v3.categorie_depense end,
         nullif(o.value->>'col', ''), (select id from v3.utilisateur u where lower(u.nom) = lower(o.value->>'col')),
         v3._num(o.value->'usdt'), v3._num(o.value->'buy'), v3._num(o.value->'cr'), v3._num(o.value->'solde'), v3._num(o.value->'exp'),
         o.value->>'n',
         case when v3._vrai(o.value->'x') then coalesce(v3._ts(o.value->'xt'), v3._ts(o.value->'t')) end, o.value->>'xr',
         (o.value - own_cles) || jsonb_build_object('_jour', d.id)
                             || case when o.value->>'k' = 'e' then jsonb_build_object('_cat', o.value->'cat') else '{}' end
  from public.docs d, jsonb_each(d.data->'o') o
  where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and o.value->>'k' in ('t', 'e', 'h', 'k');

  -- 11. Promesses et clôtures
  insert into v3.promesse (id, agent_id, montant, echeance, note, source, cree_par, cree_le, annulee_le, extra)
    select o.key, o.value->>'a', v3._num(o.value->'m'), (o.value->>'d')::date, o.value->>'n',
           case when o.value->>'by' = 'bot' then 'bot'::v3.source_saisie else 'app' end,
           case when o.value->>'by' = 'o' then owner_uid end, coalesce(v3._ts(o.value->'t'), now()),
           case when v3._vrai(o.value->'x') then coalesce(v3._ts(o.value->'xt'), now()) end,
           (o.value - array['a','m','d','n','by','t','x','xt']) || case when o.value ? 'by' then jsonb_build_object('_by', o.value->'by') else '{}' end
    from public.docs d, jsonb_each(d.data->'o') o where d.coll = 'own' and d.id = 'prom' and jsonb_typeof(d.data->'o') = 'object';
  insert into v3.cloture_jour (jour, cloture_par, cloture_le)
    select o.key::date, case when o.value->>'by' = 's' then op_uid else owner_uid end,
           coalesce(v3._ts(case when jsonb_typeof(o.value) = 'object' then o.value->'t' end), d.updated_at)
    from public.docs d, jsonb_each(d.data->'o') o where d.coll = 'own' and d.id = 'clos' and jsonb_typeof(d.data->'o') = 'object' and v3._vrai(o.value);

  -- 12. Réglages et secrets
  insert into v3.reglage (cle, valeur) select key, value from jsonb_each(cfg);
  insert into v3.reglage (cle, valeur) select 'bot_' || key, to_jsonb(value) from public.tg_settings where key not in ('cron_key', 'site_key');
  insert into v3.reglage (cle, valeur) select 'app_' || ac.k, to_jsonb(ac.v) from public.app_config ac;
  insert into v3.secret (cle, valeur) select key, value from public.tg_settings where key in ('cron_key', 'site_key') and value is not null;
  for r in select m.cashier, m.cashdesk_id from public.tg_site_map m where not exists (select 1 from v3.caissier c where lower(c.nom) = lower(m.cashier)) loop
    avert := avert || ('tg_site_map sans caissier : ' || r.cashier);
  end loop;
  insert into v3.reglage (cle, valeur)
    select 'tg_site_map', coalesce(jsonb_object_agg(cashier, jsonb_build_object('id', cashdesk_id, 'note', note)), '{}') from public.tg_site_map;

  -- 13. Telegram
  for r in select * from public.tg_groups loop
    cid := null;
    if r.agent_id is not null and coalesce(r.cashier, '') <> '' and exists (select 1 from v3.agent where id = r.agent_id) then
      insert into v3.caissier (agent_id, nom, actif) values (r.agent_id, r.cashier, false) on conflict do nothing;
      select id into cid from v3.caissier where agent_id = r.agent_id and nom = r.cashier;
    end if;
    insert into v3.tg_groupe values (r.chat_id, r.title, case when exists (select 1 from v3.agent where id = r.agent_id) then r.agent_id end, cid, r.active, r.remind);
  end loop;
  insert into v3.tg_confirmateur (tg_user_id, tg_username, utilisateur_id, libelle)
    select tg_user_id, tg_username, case when label ilike '%adem%' then owner_uid when label ilike 'salim%' then op_uid end, coalesce(label, tg_username) from public.tg_confirmers;
  insert into v3.tg_message select chat_id, message_id, from_id, from_name, text, sent_at, raw || jsonb_build_object('_titre', chat_title, '_username', from_username) from public.tg_messages;
  insert into v3.tg_carte select chat_id, message_id, to_user, card_id, text, created_at from public.tg_cards;
  insert into v3.tg_drapeau select kind, chat_id, message_id, created_at from public.tg_flags;
  insert into v3.tg_evenement (type, chat_id, brut, cree_le) select kind, chat_id, raw, created_at from public.tg_events order by id;
  insert into v3.tg_demande (chat_id, message_id, ligne, operation_id, confirme_par, cree_le, annule_le)
    select chat_id, message_id, line, case when exists (select 1 from v3.operation where id = dep_id) then dep_id end, confirmed_by, created_at, cancelled_at
    from public.tg_deposit_lines;
  insert into v3.ordre_paiement_site (operation_id, cashdesk_id, montant, statut, demande_par, demande_le, pris_le, paye_le, reference, erreur)
    select distinct on (dep_id) dep_id,
           (select c.cashdesk_id from v3.operation o join v3.caissier c on c.id = o.caissier_id where o.id = l.dep_id),
           amount,
           (case site_status when 'pending' then 'en_attente' when 'paying' then 'en_cours' when 'paid' then 'paye' else 'erreur' end)::v3.statut_ordre_site,
           case when chat_id = 0 then 'app' else 'bot' end, created_at, site_claimed_at, site_paid_at, site_ref, site_error
    from public.tg_deposit_lines l
    where site_status is not null and exists (select 1 from v3.operation where id = l.dep_id)
    order by dep_id, created_at;

  -- 14. Site management
  insert into v3.site_depot (cle, date_locale, cashdesk_id, nom_epos, montant, admin, importe_le)
    select k, at_local, cashdesk_id, epos_name, amount, admin_login, imported_at from public.site_deposits;
  insert into v3.site_sync (id, dernier_envoi, connecte, derniere_erreur) select 1, last_push, logged_in, last_error from public.site_sync;

  -- 15. Journal d'audit v2 (gardé tel quel)
  insert into v3.journal_audit (le, uid, table_nom, ligne_id, action, avant, apres)
    select at, uid, 'v2:' || coll, doc_id || coalesce('/' || entry_id, ''), action, before, after from public.audit_log order by id;

  -- Rapport
  select jsonb_build_object(
    'utilisateurs', (select count(*) from v3.utilisateur), 'agents', (select count(*) from v3.agent),
    'caissiers', (select count(*) from v3.caissier), 'caissiers_inactifs', (select count(*) from v3.caissier where not actif),
    'operations', (select jsonb_object_agg(type, n) from (select type, count(*) n from v3.operation group by type) s),
    'tresorerie', (select count(*) from v3.mouvement_tresorerie), 'commissions', (select count(*) from v3.commission_mensuelle),
    'promesses', (select count(*) from v3.promesse), 'clotures', (select count(*) from v3.cloture_jour),
    'liens_releve', (select count(*) from v3.lien_releve), 'tg_demandes', (select count(*) from v3.tg_demande),
    'ordres_site', (select count(*) from v3.ordre_paiement_site), 'avertissements', to_jsonb(avert)) into rapport;
  return rapport;
end $$;
-- Mobcash v3 : export au format v2 et comparateur v2 / v3.
-- v3.vers_v2()  : reconstruit chaque ligne v2 (agents, dep, pay, own) depuis les tables v3 ; sert aussi au retour arrière.
-- v3.comparer() : compare champ par champ la forme canonique des données v2 réelles et de l'export ; zéro ligne = zéro écart.


-- Forme canonique d'un objet v2 : vides retirés, drapeaux à 1, nombres normalisés.
create or replace function v3._canon(j jsonb, flags text[], nums text[]) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(key, case when key = any(flags) then '1'::jsonb
                                             when key = any(nums) then to_jsonb(trim_scale(v3._num(value)))
                                             else value end), '{}')
  from jsonb_each(coalesce(j, '{}'))
  where value is not null and value <> 'null'::jsonb and value <> '""'::jsonb
    and (not key = any(flags) or v3._vrai(value))
    and (not key = any(nums) or v3._num(value) is not null)
$$;

create or replace function v3._canon_ligne(coll text, j jsonb) returns jsonb language sql immutable as $$
  select case coll
    when 'agents' then
      v3._canon(j - array['lim','days','rd','rw','mine','open','mode','city','cl','cash','ep','ctok','geo'], array['ovr','off','del','nm'], array['jour','openT','his','obj'])
      || jsonb_build_object('lim', trim_scale(coalesce(v3._num(j->'lim'), 0)), 'days', trim_scale(coalesce(nullif(v3._num(j->'days'), 0), 3)),
                            'rd', trim_scale(coalesce(v3._num(j->'rd'), 5)), 'rw', trim_scale(coalesce(v3._num(j->'rw'), 2)),
                            'mine', trim_scale(coalesce(v3._num(j->'mine'), 20)), 'open', trim_scale(coalesce(v3._num(j->'open'), 0)),
                            'mode', case when j->>'mode' = 'cash' then 'cash' else 'deduct' end, 'city', coalesce(j->>'city', ''),
                            'cash', case when jsonb_typeof(j->'cash') = 'array' then j->'cash' else '[]' end,
                            'cl', (select coalesce(jsonb_object_agg(key, trim_scale(v3._num(value))), '{}') from jsonb_each(case when jsonb_typeof(j->'cl') = 'object' then j->'cl' else '{}' end) where coalesce(v3._num(value), 0) <> 0),
                            'ep', case when jsonb_typeof(j->'ep') = 'object' then j->'ep' else '{}' end,
                            'ctok', (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(case when jsonb_typeof(j->'ctok') = 'object' then j->'ctok' else '{}' end) where value <> '""'))
      || case when coalesce(j->>'geo', '') <> '' then jsonb_build_object('geo', j->'geo') else '{}' end
    else
      -- lignes : une annulation sans date prend la date de la ligne (même résultat dans les calculs)
      v3._canon(j || case when v3._vrai(j->'x') and v3._num(j->'xt') is null then jsonb_build_object('xt', j->'t') else '{}' end,
                array['x','imp','lc'], array['m','t','xt','usdt','buy','cr','solde','exp','com','mine','side','his','dep','wd'])
  end
$$;

-- Export v3 -> v2 : (coll, doc, id de ligne, données)
create or replace function v3.vers_v2() returns table (coll text, doc text, ligne text, data jsonb) language sql stable security definer set search_path = v3, public as $$
  -- agents
  select 'agents', a.id, null::text,
    (a.extra - '_jour') || jsonb_strip_nulls(jsonb_build_object(
      'n', a.nom, 'city', a.ville, 'tel', a.telephone, 'adr', a.adresse, 'geo', a.geo_texte,
      'lim', a.limite, 'days', a.delai_jours, 'jour', a.jour_reglement,
      'ovr', case when a.depassement_autorise then 1 end, 'off', case when not a.actif then 1 end,
      'del', case when a.supprime_le is not null then 1 end, 'moved', a.fusionne_dans,
      'open', a.solde_depart, 'openT', v3._ms(a.solde_depart_le),
      'rd', trim_scale(a.taux_depot), 'rw', trim_scale(a.taux_retrait), 'mine', trim_scale(a.part_mienne), 'his', trim_scale(a.part_agent),
      'mode', case when a.mode_commission = 'especes' then 'cash' else 'deduct' end, 'obj', a.objectif_mensuel,
      'mn', a.nom_compte_principal, 'nm', case when a.sans_compte_principal then 1 end,
      'cash', (select coalesce(jsonb_agg(c.nom order by c.ordre), '[]') from v3.caissier c where c.agent_id = a.id and c.actif),
      'cl', (select coalesce(jsonb_object_agg(c.nom, c.limite), '{}') from v3.caissier c where c.agent_id = a.id and coalesce(c.limite, 0) <> 0),
      'ep', (select coalesce(jsonb_object_agg(s.cle, coalesce(c.nom, '')), '{}') from v3.alias_compte_site s left join v3.caissier c on c.id = s.caissier_id where s.agent_id = a.id),
      'tok', (select min(l.jeton) from v3.lien_releve l where l.agent_id = a.id and l.caissier_id is null and l.revoque_le is null),
      'ctok', (select coalesce(jsonb_object_agg(c.nom, l.jeton), '{}') from v3.lien_releve l join v3.caissier c on c.id = l.caissier_id where l.agent_id = a.id and l.revoque_le is null)))
  from v3.agent a
  union all
  -- dépôts et autres lignes
  select case when o.type = 'depot' then 'dep' else 'pay' end, coalesce(o.extra->>'_jour', to_char(o.date_op at time zone 'Africa/Algiers', 'YYYY-MM-DD')), o.id,
    (o.extra - array['_jour','_by','_xb']) || jsonb_strip_nulls(jsonb_build_object(
      'k', case o.type when 'paiement' then 'p' when 'retrait' then 'w' when 'je_dois' then 'd' when 'paye_agent' then 'o' when 'correction' then 'r' when 'commission' then 'c' end,
      'a', o.agent_id, 'c', c.nom, 'm', o.montant, 't', v3._ms(o.date_op), 'n', o.note, 'by', o.extra->'_by',
      'x', case when o.annule_le is not null then 1 end, 'xt', v3._ms(o.annule_le), 'xb', o.extra->'_xb', 'xr', o.motif_annulation,
      'imp', case when o.source in ('import_site', 'import_telegram') then 1 end, 'mg', o.ref_import,
      'col', o.encaisseur_nom, 'pm', o.mode_paiement, 'ref', o.reference, 'ph', o.justificatif, 'lc', case when o.apres_cloture then 1 end))
  from v3.operation o left join v3.caissier c on c.id = o.caissier_id
  union all
  -- trésorerie
  select 'own', coalesce(t.extra->>'_jour', to_char(t.date_mvt at time zone 'Africa/Algiers', 'YYYY-MM')), t.id,
    (t.extra - array['_jour','_cat']) || jsonb_strip_nulls(jsonb_build_object(
      'k', case t.type when 'recharge_usdt' then 't' when 'depense' then 'e' when 'remise' then 'h' else 'k' end,
      't', v3._ms(t.date_mvt), 'm', t.montant,
      'cat', case when t.type = 'depense' then coalesce(t.extra->'_cat', to_jsonb(case t.categorie when 'salaire' then 'sal' when 'vehicule' then 'veh' else t.categorie::text end)) end,
      'col', t.encaisseur_nom, 'usdt', trim_scale(t.usdt), 'buy', trim_scale(t.prix_achat), 'cr', trim_scale(t.taux_credit),
      'solde', t.solde_constate, 'exp', t.solde_attendu, 'n', t.note,
      'x', case when t.annule_le is not null then 1 end, 'xt', v3._ms(t.annule_le), 'xr', t.motif_annulation))
  from v3.mouvement_tresorerie t
  union all
  select 'own', coalesce(cm.extra->>'_jour', to_char(cm.date_cm at time zone 'Africa/Algiers', 'YYYY-MM')), cm.id,
    (cm.extra - '_jour') || jsonb_strip_nulls(jsonb_build_object('k', 'm', 'a', cm.agent_id, 'month', cm.mois, 't', v3._ms(cm.date_cm),
      'dep', cm.depots, 'wd', cm.retraits, 'com', cm.commission, 'mine', cm.ma_part, 'side', cm.cote_agent, 'his', cm.part_agent,
      'mode', case when cm.mode = 'especes' then 'cash' else 'deduct' end, 'src', cm.source,
      'x', case when cm.annule_le is not null then 1 end, 'xt', v3._ms(cm.annule_le)))
  from v3.commission_mensuelle cm
$$;

create or replace function v3.comparer() returns table (objet text, cle text, champ text, v2 text, v3 text) language sql stable security definer set search_path = v3, public as $$
  with src as (
    select d.coll, d.id doc, null::text ligne, v3._canon_ligne('agents', d.data) data from public.docs d where d.coll = 'agents'
    union all
    select d.coll, d.id, o.key, v3._canon_ligne(d.coll, o.value) from public.docs d, jsonb_each(d.data->'o') o
      where (d.coll in ('dep', 'pay') or (d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$')) and jsonb_typeof(d.data->'o') = 'object' and jsonb_typeof(o.value) = 'object'
  ), dst as (
    select e.coll, e.doc, e.ligne, v3._canon_ligne(e.coll, e.data) data from v3.vers_v2() e
  ), j as (
    select coalesce(s.coll, d.coll) coll, coalesce(s.doc, d.doc) doc, coalesce(s.ligne, d.ligne) ligne, s.data sd, d.data dd
    from src s full join dst d on s.coll = d.coll and coalesce(s.ligne, s.doc) = coalesce(d.ligne, d.doc)
  )
  -- ligne absente d'un côté
  select coll, doc || coalesce('/' || ligne, ''), '(ligne)', case when sd is null then 'absente' else 'présente' end, case when dd is null then 'absente' else 'présente' end
    from j where sd is null or dd is null
  union all
  -- champ différent
  select coll, doc || coalesce('/' || ligne, ''), k, sd->>k, dd->>k
    from j, lateral (select key k from jsonb_object_keys(sd) key union select key from jsonb_object_keys(dd) key) ks
    where sd is not null and dd is not null and (sd->k) is distinct from (dd->k)
      and not (coll <> 'agents' and k = 'by' and sd->>k is null)
  union all
  -- même jour d'origine (document)
  select coll, doc || '/' || ligne, '(document)', doc, (select e.doc from v3.vers_v2() e where e.ligne = j.ligne)
    from j where ligne is not null and sd is not null and dd is not null and doc <> (select e.doc from v3.vers_v2() e where e.ligne = j.ligne limit 1)
  union all
  -- dépôt validé ou non
  select 'dep', o.key, '(validé)', (v3._vrai(o.value->'imp') or o.value->>'by' = 'o' or exists (select 1 from public.docs vd where vd.coll = 'ver' and vd.data->'o' ? o.key))::text,
         (op.valide_le is not null)::text
    from public.docs d, jsonb_each(d.data->'o') o join v3.operation op on op.id = o.key
    where d.coll = 'dep' and (v3._vrai(o.value->'imp') or o.value->>'by' = 'o' or exists (select 1 from public.docs vd where vd.coll = 'ver' and vd.data->'o' ? o.key)) <> (op.valide_le is not null)
  union all
  -- promesses, clôtures, réglages : nombre de lignes
  select 'own', 'prom', '(nombre)', (select count(*) from public.docs d, jsonb_object_keys(coalesce(d.data->'o', '{}')) where d.coll = 'own' and d.id = 'prom')::text, (select count(*) from v3.promesse)::text
    where (select count(*) from public.docs d, jsonb_object_keys(coalesce(d.data->'o', '{}')) where d.coll = 'own' and d.id = 'prom') <> (select count(*) from v3.promesse)
  union all
  select 'own', 'cfg', key, value::text, (select r.valeur::text from v3.reglage r where r.cle = key)
    from public.docs d, jsonb_each(d.data) where d.coll = 'own' and d.id = 'cfg' and value is distinct from (select r.valeur from v3.reglage r where r.cle = key)
  union all
  -- solde simple par agent : somme des effets depuis le solde de départ
  select 'solde', a.id, 'dette', v2s::text, v3s::text from (
    select a.id,
      coalesce(v3._num(a.data->'open'), 0) + coalesce((select sum(case when v3._vrai(o.value->'x') then 0
               when d.coll = 'dep' or o.value->>'k' in ('r', 'o') then v3._num(o.value->'m') else -v3._num(o.value->'m') end)
        from public.docs d, jsonb_each(d.data->'o') o where d.coll in ('dep', 'pay') and o.value->>'a' = a.id
          and v3._num(o.value->'t') >= coalesce(v3._num(a.data->'openT'), 0)), 0) v2s,
      (select s.solde from v3.v_solde_agent s where s.agent_id = a.id) v3s
    from public.docs a where a.coll = 'agents' and not v3._vrai(a.data->'del')) a
  where v2s is distinct from v3s
$$;
-- Mobcash v3 : fonctions d'écriture (seul chemin pour modifier les données depuis l'app).
-- Chaque fonction vérifie : compte actif, rôle, permissions, agents permis, journée clôturée.
-- Les identifiants sont créés par le téléphone : renvoyer la même saisie ne crée jamais de doublon.


-- ---------- Contexte de l'utilisateur ----------
create or replace function v3.moi() returns v3.utilisateur language sql stable security definer set search_path = v3, public as $$
  select * from v3.utilisateur where id = auth.uid() and actif
$$;
create or replace function v3.est_proprio() returns boolean language sql stable security definer set search_path = v3, public as $$
  select exists (select 1 from v3.utilisateur where id = auth.uid() and actif and role = 'proprietaire')
$$;
create or replace function v3.a_perm(p_code text) returns boolean language sql stable security definer set search_path = v3, public as $$
  select v3.est_proprio() or exists (select 1 from v3.permission p join v3.utilisateur u on u.id = p.utilisateur_id
                                      where p.utilisateur_id = auth.uid() and u.actif and p.code = p_code)
$$;
-- Agent permis : propriétaire, ou opérateur sans liste (tous), ou agent dans sa liste.
create or replace function v3.agent_permis(p_agent text) returns boolean language sql stable security definer set search_path = v3, public as $$
  select v3.est_proprio()
      or (exists (select 1 from v3.utilisateur where id = auth.uid() and actif)
          and (not exists (select 1 from v3.utilisateur_agent where utilisateur_id = auth.uid())
               or exists (select 1 from v3.utilisateur_agent where utilisateur_id = auth.uid() and agent_id = p_agent)))
$$;
create or replace function v3.jour_alger(t timestamptz) returns date language sql immutable as $$
  select (t at time zone 'Africa/Algiers')::date
$$;
create or replace function v3.jour_clos(t timestamptz) returns boolean language sql stable security definer set search_path = v3, public as $$
  select exists (select 1 from v3.cloture_jour where jour = v3.jour_alger(t))
$$;
create or replace function v3._exiger(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception '%', msg using errcode = '42501'; end if; end $$;

-- ---------- Opérations ----------
create or replace function v3.saisir_operation(
  p_id text, p_type v3.type_operation, p_agent text, p_montant bigint,
  p_caissier bigint default null, p_date timestamptz default null, p_note text default null,
  p_encaisseur_nom text default null, p_mode_paiement text default null, p_reference text default null,
  p_justificatif text default null, p_motif_cloture text default null
) returns v3.operation language plpgsql security definer set search_path = v3, public as $$
declare u v3.utilisateur; o v3.operation; a v3.agent; d timestamptz := coalesce(p_date, now()); proprio boolean;
begin
  u := v3.moi(); perform v3._exiger(u.id is not null, 'Compte inconnu ou désactivé.');
  proprio := u.role = 'proprietaire';
  perform v3._exiger(coalesce(btrim(p_id), '') <> '' and length(p_id) <= 80, 'Identifiant de saisie manquant.');
  -- Idempotence : même identifiant = même saisie, renvoyée telle quelle.
  select * into o from v3.operation where id = p_id;
  if found then
    perform v3._exiger(o.agent_id = p_agent and o.montant = p_montant and o.type = p_type, 'Identifiant déjà utilisé pour une autre saisie.');
    return o;
  end if;
  select * into a from v3.agent where id = p_agent;
  perform v3._exiger(a.id is not null and a.actif and a.supprime_le is null, 'Agent inconnu ou désactivé.');
  perform v3._exiger(v3.agent_permis(p_agent), 'Cet agent ne vous est pas permis.');
  perform v3._exiger(proprio or p_type = 'depot' or (p_type = 'paiement' and v3.a_perm('encaisser')), 'Ce type de saisie est réservé au propriétaire.');
  perform v3._exiger(case when p_type = 'correction' then p_montant <> 0 else p_montant > 0 end, 'Montant invalide.');
  perform v3._exiger(p_montant between -1000000000 and 1000000000, 'Montant trop grand.');
  perform v3._exiger(d <= now() + interval '5 minutes', 'Date dans le futur.');
  if p_caissier is not null then
    perform v3._exiger(exists (select 1 from v3.caissier where id = p_caissier and agent_id = p_agent), 'Ce caissier n''appartient pas à cet agent.');
  end if;
  if v3.jour_clos(d) then
    perform v3._exiger(proprio, 'Journée clôturée : seul le propriétaire peut saisir sur ce jour.');
    perform v3._exiger(coalesce(btrim(p_motif_cloture), '') <> '', 'Journée clôturée : motif obligatoire.');
  end if;
  insert into v3.operation (id, type, agent_id, caissier_id, montant, date_op, note, source, saisi_par, encaisseur_nom, encaisseur_id,
                            mode_paiement, reference, justificatif, apres_cloture, valide_le, valide_par, extra)
  values (p_id, p_type, p_agent, p_caissier, p_montant, d, nullif(btrim(p_note), ''), 'app', u.id,
          nullif(btrim(p_encaisseur_nom), ''), (select id from v3.utilisateur where lower(nom) = lower(btrim(p_encaisseur_nom))),
          nullif(p_mode_paiement, ''), nullif(btrim(p_reference), ''), nullif(p_justificatif, ''), v3.jour_clos(d),
          case when proprio or p_type <> 'depot' then now() end, case when proprio or p_type <> 'depot' then u.id end,
          case when v3.jour_clos(d) then jsonb_build_object('motif_cloture', p_motif_cloture) else '{}' end)
  returning * into o;
  return o;
end $$;

create or replace function v3.valider_depots(p_ids text[]) returns int language plpgsql security definer set search_path = v3, public as $$
declare n int;
begin
  perform v3._exiger(v3.est_proprio() or v3.a_perm('valider_depots'), 'Validation réservée.');
  update v3.operation set valide_le = now(), valide_par = auth.uid()
    where id = any(p_ids) and type = 'depot' and valide_le is null and annule_le is null and v3.agent_permis(agent_id);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function v3.annuler_operation(p_id text, p_motif text) returns v3.operation language plpgsql security definer set search_path = v3, public as $$
declare u v3.utilisateur; o v3.operation;
begin
  u := v3.moi(); perform v3._exiger(u.id is not null, 'Compte inconnu ou désactivé.');
  perform v3._exiger(coalesce(btrim(p_motif), '') <> '', 'Motif d''annulation obligatoire.');
  select * into o from v3.operation where id = p_id for update;
  perform v3._exiger(o.id is not null, 'Ligne introuvable.');
  if o.annule_le is not null then return o; end if;
  if u.role <> 'proprietaire' then
    perform v3._exiger(v3.a_perm('annuler_ses_depots') and o.type = 'depot' and o.saisi_par = u.id and o.valide_le is null,
                       'Vous ne pouvez annuler que vos propres dépôts non validés.');
    perform v3._exiger(not v3.jour_clos(o.date_op), 'Journée clôturée.');
  end if;
  update v3.operation set annule_le = now(), annule_par = u.id, motif_annulation = btrim(p_motif) where id = p_id returning * into o;
  update v3.ordre_paiement_site set statut = 'erreur', erreur = 'Opération annulée' where operation_id = p_id and statut = 'en_attente';
  return o;
end $$;

-- ---------- Journées ----------
create or replace function v3.cloturer_jour(p_jour date) returns void language plpgsql security definer set search_path = v3, public as $$
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  insert into v3.cloture_jour (jour, cloture_par) values (p_jour, auth.uid()) on conflict (jour) do nothing;
end $$;
create or replace function v3.rouvrir_jour(p_jour date) returns void language plpgsql security definer set search_path = v3, public as $$
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  delete from v3.cloture_jour where jour = p_jour;
end $$;

-- ---------- Trésorerie ----------
create or replace function v3.enregistrer_tresorerie(
  p_id text, p_type v3.type_tresorerie, p_montant bigint default null, p_categorie v3.categorie_depense default null,
  p_encaisseur_nom text default null, p_usdt numeric default null, p_prix_achat numeric default null, p_taux_credit numeric default null,
  p_solde_constate bigint default null, p_solde_attendu bigint default null, p_note text default null, p_date timestamptz default null
) returns v3.mouvement_tresorerie language plpgsql security definer set search_path = v3, public as $$
declare u v3.utilisateur; t v3.mouvement_tresorerie;
begin
  u := v3.moi(); perform v3._exiger(u.id is not null, 'Compte inconnu ou désactivé.');
  select * into t from v3.mouvement_tresorerie where id = p_id;
  if found then return t; end if;
  -- L'opérateur ne peut saisir que le carburant payé avec l'argent qu'il a ramassé.
  perform v3._exiger(u.role = 'proprietaire'
    or (p_type = 'depense' and p_categorie = 'vehicule' and v3.a_perm('encaisser') and lower(btrim(p_encaisseur_nom)) = lower(u.nom)),
    'Réservé au propriétaire.');
  perform v3._exiger(case p_type
      when 'recharge_usdt' then p_usdt > 0 and p_prix_achat > 0 and p_taux_credit > 0
      when 'depense' then p_montant > 0 and p_categorie is not null
      when 'remise' then p_montant > 0 and coalesce(btrim(p_encaisseur_nom), '') <> ''
      else p_solde_constate is not null end, 'Champs manquants ou invalides.');
  insert into v3.mouvement_tresorerie (id, type, date_mvt, montant, categorie, encaisseur_nom, encaisseur_id, usdt, prix_achat, taux_credit,
                                       solde_constate, solde_attendu, note, saisi_par)
  values (p_id, p_type, coalesce(p_date, now()), p_montant, p_categorie, nullif(btrim(p_encaisseur_nom), ''),
          (select id from v3.utilisateur where lower(nom) = lower(btrim(p_encaisseur_nom))), p_usdt, p_prix_achat, p_taux_credit,
          p_solde_constate, p_solde_attendu, nullif(btrim(p_note), ''), u.id)
  returning * into t;
  return t;
end $$;

create or replace function v3.annuler_tresorerie(p_id text, p_motif text) returns void language plpgsql security definer set search_path = v3, public as $$
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  perform v3._exiger(coalesce(btrim(p_motif), '') <> '', 'Motif d''annulation obligatoire.');
  update v3.mouvement_tresorerie set annule_le = now(), motif_annulation = btrim(p_motif) where id = p_id and annule_le is null;
end $$;

-- ---------- Commissions ----------
create or replace function v3.enregistrer_commission(
  p_id text, p_agent text, p_mois text, p_commission bigint, p_ma_part bigint, p_part_agent bigint default null,
  p_depots bigint default null, p_retraits bigint default null, p_id_operation text default null
) returns v3.commission_mensuelle language plpgsql security definer set search_path = v3, public as $$
declare c v3.commission_mensuelle; a v3.agent;
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  select * into c from v3.commission_mensuelle where id = p_id;
  if found then return c; end if;
  select * into a from v3.agent where id = p_agent;
  perform v3._exiger(a.id is not null, 'Agent inconnu.');
  perform v3._exiger(p_commission > 0 and p_ma_part between 0 and p_commission, 'Montants invalides.');
  perform v3._exiger(not exists (select 1 from v3.commission_mensuelle where agent_id = p_agent and mois = p_mois and annule_le is null),
                     'Une commission est déjà enregistrée pour cet agent sur ce mois.');
  insert into v3.commission_mensuelle (id, agent_id, mois, date_cm, depots, retraits, commission, ma_part, cote_agent, part_agent, mode, source)
  values (p_id, p_agent, p_mois, now(), p_depots, p_retraits, p_commission, p_ma_part, p_commission - p_ma_part, p_part_agent, a.mode_commission, 'app')
  returning * into c;
  -- Mode « déduite » : la part côté agent baisse sa dette.
  if a.mode_commission = 'deduite' and c.cote_agent > 0 then
    insert into v3.operation (id, type, agent_id, montant, date_op, note, source, saisi_par, commission_id, valide_le, valide_par)
    values (coalesce(p_id_operation, p_id || '-c'), 'commission', p_agent, c.cote_agent, now(), 'Commission ' || p_mois, 'app', auth.uid(), c.id, now(), auth.uid());
  end if;
  return c;
end $$;

-- ---------- Promesses ----------
create or replace function v3.ajouter_promesse(p_id text, p_agent text, p_montant bigint, p_echeance date, p_note text default null)
returns v3.promesse language plpgsql security definer set search_path = v3, public as $$
declare p v3.promesse;
begin
  perform v3._exiger(v3.moi() is not null and (v3.moi()).id is not null, 'Compte inconnu ou désactivé.');
  perform v3._exiger(v3.agent_permis(p_agent), 'Cet agent ne vous est pas permis.');
  perform v3._exiger(p_montant > 0 and p_echeance >= v3.jour_alger(now()) - 1, 'Promesse invalide.');
  select * into p from v3.promesse where id = p_id;
  if found then return p; end if;
  insert into v3.promesse (id, agent_id, montant, echeance, note, source, cree_par)
  values (p_id, p_agent, p_montant, p_echeance, nullif(btrim(p_note), ''), 'app', auth.uid()) returning * into p;
  return p;
end $$;
create or replace function v3.annuler_promesse(p_id text) returns void language plpgsql security definer set search_path = v3, public as $$
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  update v3.promesse set annulee_le = now() where id = p_id and annulee_le is null;
end $$;

-- ---------- Agents et caissiers ----------
create or replace function v3.enregistrer_agent(p_id text, p jsonb) returns v3.agent language plpgsql security definer set search_path = v3, public as $$
declare a v3.agent;
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  perform v3._exiger(coalesce(btrim(p->>'nom'), '') <> '' or exists (select 1 from v3.agent where id = p_id), 'Nom obligatoire.');
  insert into v3.agent (id, nom) values (p_id, btrim(p->>'nom')) on conflict (id) do nothing;
  update v3.agent set
    nom = coalesce(nullif(btrim(p->>'nom'), ''), nom),
    ville = coalesce(p->>'ville', ville), telephone = case when p ? 'telephone' then nullif(p->>'telephone', '') else telephone end,
    adresse = case when p ? 'adresse' then nullif(p->>'adresse', '') else adresse end,
    geo_texte = case when p ? 'geo_texte' then nullif(p->>'geo_texte', '') else geo_texte end,
    geo_lat = case when p ? 'geo_lat' then (p->>'geo_lat')::float8 else geo_lat end,
    geo_lng = case when p ? 'geo_lng' then (p->>'geo_lng')::float8 else geo_lng end,
    limite = coalesce((p->>'limite')::bigint, limite), delai_jours = coalesce((p->>'delai_jours')::smallint, delai_jours),
    jour_reglement = case when p ? 'jour_reglement' then (p->>'jour_reglement')::smallint else jour_reglement end,
    depassement_autorise = coalesce((p->>'depassement_autorise')::boolean, depassement_autorise),
    actif = coalesce((p->>'actif')::boolean, actif),
    taux_depot = coalesce((p->>'taux_depot')::numeric, taux_depot), taux_retrait = coalesce((p->>'taux_retrait')::numeric, taux_retrait),
    part_mienne = coalesce((p->>'part_mienne')::numeric, part_mienne),
    part_agent = case when p ? 'part_agent' then (p->>'part_agent')::numeric else part_agent end,
    mode_commission = coalesce((p->>'mode_commission')::v3.mode_commission, mode_commission),
    objectif_mensuel = case when p ? 'objectif_mensuel' then (p->>'objectif_mensuel')::bigint else objectif_mensuel end,
    nom_compte_principal = case when p ? 'nom_compte_principal' then nullif(p->>'nom_compte_principal', '') else nom_compte_principal end,
    sans_compte_principal = coalesce((p->>'sans_compte_principal')::boolean, sans_compte_principal)
  where id = p_id returning * into a;
  return a;
end $$;

create or replace function v3.supprimer_agent(p_id text) returns void language plpgsql security definer set search_path = v3, public as $$
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  update v3.agent set supprime_le = now(), actif = false where id = p_id and supprime_le is null;  -- l'historique est gardé
end $$;

create or replace function v3.enregistrer_caissier(p_agent text, p_nom text, p_limite bigint default null, p_actif boolean default true, p_id bigint default null)
returns v3.caissier language plpgsql security definer set search_path = v3, public as $$
declare c v3.caissier;
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  perform v3._exiger(coalesce(btrim(p_nom), '') <> '', 'Nom obligatoire.');
  if p_id is not null then
    -- Renommer ou déplacer : l'identifiant reste, donc l'historique suit.
    update v3.caissier set agent_id = p_agent, nom = btrim(p_nom), limite = p_limite, actif = p_actif where id = p_id returning * into c;
    perform v3._exiger(c.id is not null, 'Caissier introuvable.');
  else
    insert into v3.caissier (agent_id, nom, limite, actif, ordre)
    values (p_agent, btrim(p_nom), p_limite, p_actif, (select coalesce(max(ordre), -1) + 1 from v3.caissier where agent_id = p_agent))
    on conflict (agent_id, nom) do update set limite = excluded.limite, actif = excluded.actif
    returning * into c;
  end if;
  return c;
end $$;

-- ---------- Paiement sur le site ----------
create or replace function v3.demander_paiement_site(p_operation text) returns v3.ordre_paiement_site language plpgsql security definer set search_path = v3, public as $$
declare o v3.operation; c v3.caissier; r v3.ordre_paiement_site; plafond bigint;
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  select * into r from v3.ordre_paiement_site where operation_id = p_operation;
  if found then return r; end if;
  select * into o from v3.operation where id = p_operation;
  perform v3._exiger(o.type = 'depot' and o.annule_le is null, 'Seul un dépôt actif peut être payé sur le site.');
  select * into c from v3.caissier where id = o.caissier_id;
  perform v3._exiger(c.cashdesk_id is not null, 'Ce caissier n''est relié à aucun compte du site.');
  plafond := coalesce((select (valeur #>> '{}')::bigint from v3.reglage where cle = 'bot_site_max_amount'), 500000);
  perform v3._exiger(o.montant <= plafond, 'Montant au-dessus du plafond de paiement sur le site.');
  insert into v3.ordre_paiement_site (operation_id, cashdesk_id, montant, demande_par) values (o.id, c.cashdesk_id, o.montant, 'app') returning * into r;
  return r;
end $$;

-- ---------- Réglages, téléphones ----------
create or replace function v3.definir_reglage(p_cle text, p_valeur jsonb) returns void language plpgsql security definer set search_path = v3, public as $$
begin
  perform v3._exiger(v3.est_proprio(), 'Réservé au propriétaire.');
  perform v3._exiger(p_cle <> 'bascule_faite', 'Réglage protégé.');
  insert into v3.reglage (cle, valeur) values (p_cle, p_valeur) on conflict (cle) do update set valeur = excluded.valeur, maj_le = now();
end $$;

create or replace function v3.enregistrer_appareil(p_jeton text, p_plateforme text) returns void language plpgsql security definer set search_path = v3, public as $$
begin
  perform v3._exiger((v3.moi()).id is not null, 'Compte inconnu ou désactivé.');
  insert into v3.appareil (utilisateur_id, jeton_push, plateforme) values (auth.uid(), p_jeton, p_plateforme)
  on conflict (jeton_push) do update set utilisateur_id = excluded.utilisateur_id, plateforme = excluded.plateforme, vu_le = now();
end $$;

-- Aucune fonction n'est exécutable par défaut ; l'ouverture à l'app (rôle authenticated) se fait dans ouvrir.sql.
revoke execute on all functions in schema v3 from public;
-- Mobcash v3 : règles de lecture par rôle. Aucune politique d'écriture : on écrit seulement par api.sql.

create policy lire on v3.utilisateur for select using (id = auth.uid() or v3.est_proprio());
create policy lire on v3.permission for select using (utilisateur_id = auth.uid() or v3.est_proprio());
create policy lire on v3.utilisateur_agent for select using (utilisateur_id = auth.uid() or v3.est_proprio());
create policy lire on v3.appareil for select using (utilisateur_id = auth.uid() or v3.est_proprio());

create policy lire on v3.agent for select using (v3.agent_permis(id));
create policy lire on v3.caissier for select using (v3.agent_permis(agent_id));
create policy lire on v3.alias_compte_site for select using (v3.est_proprio());
create policy lire on v3.site_epos for select using (v3.est_proprio());

-- Opérations : agents permis ; le détail des dettes reste filtré à l'écran selon la permission « voir_dettes ».
create policy lire on v3.operation for select using (v3.agent_permis(agent_id));
create policy lire on v3.promesse for select using (v3.agent_permis(agent_id));
create policy lire on v3.cloture_jour for select using ((v3.moi()).id is not null);
create policy lire on v3.commission_mensuelle for select using (v3.est_proprio() or (v3.a_perm('voir_rapports') and v3.agent_permis(agent_id)));
create policy lire on v3.mouvement_tresorerie for select using (v3.est_proprio() or encaisseur_id = auth.uid());
create policy lire on v3.reglage for select using (v3.est_proprio() or ((v3.moi()).id is not null and cle not like 'app\_%' and cle not like 'bot\_%'));

create policy lire on v3.tournee for select using (v3.est_proprio() or encaisseur_id = auth.uid());
create policy lire on v3.tournee_arret for select using (v3.est_proprio() or exists (select 1 from v3.tournee t where t.id = tournee_id and t.encaisseur_id = auth.uid()));
create policy lire on v3.tournee_position for select using (v3.est_proprio() or exists (select 1 from v3.tournee t where t.id = tournee_id and t.encaisseur_id = auth.uid()));

create policy lire on v3.lien_releve for select using (v3.est_proprio() or (v3.a_perm('envoyer_releve') and v3.agent_permis(agent_id)));
create policy lire on v3.ordre_paiement_site for select using (v3.est_proprio());
create policy lire on v3.site_depot for select using (v3.est_proprio());
create policy lire on v3.site_sync for select using (v3.est_proprio());
create policy lire on v3.journal_audit for select using (v3.est_proprio());
create policy lire on v3.tg_groupe for select using (v3.est_proprio());
create policy lire on v3.tg_confirmateur for select using (v3.est_proprio());
create policy lire on v3.tg_demande for select using (v3.est_proprio());
-- tg_message, tg_carte, tg_drapeau, tg_evenement, sauvegarde, secret : aucune politique = invisibles depuis l'app.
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
