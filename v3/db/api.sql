-- Mobcash v3 : fonctions d'écriture (seul chemin pour modifier les données depuis l'app).
-- Chaque fonction vérifie : compte actif, rôle, permissions, agents permis, journée clôturée.
-- Les identifiants sont créés par le téléphone : renvoyer la même saisie ne crée jamais de doublon.

set search_path = v3, public;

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
