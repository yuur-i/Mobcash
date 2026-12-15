-- Mobcash v3 : schéma relationnel (PostgreSQL / Supabase)
-- Schéma séparé « v3 » : ne touche ni à public.docs ni à la v2.
-- Montants en dinars entiers (bigint). Soldes du site en numeric (centimes).
-- Lectures : vues et tables en lecture selon le rôle (RLS). Écritures : fonctions SQL uniquement.

create schema if not exists v3;
set search_path = v3, public;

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
