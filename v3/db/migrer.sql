-- Mobcash v3 : migration depuis la v2 (public.docs et tables annexes) vers le schéma v3.
-- Lecture seule côté v2. Relançable : vide le schéma v3 puis le remplit.
-- Refuse de tourner une fois la bascule faite (réglage « bascule_faite »).

set search_path = v3, public;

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
