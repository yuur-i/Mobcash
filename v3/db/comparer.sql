-- Mobcash v3 : export au format v2 et comparateur v2 / v3.
-- v3.vers_v2()  : reconstruit chaque ligne v2 (agents, dep, pay, own) depuis les tables v3 ; sert aussi au retour arrière.
-- v3.comparer() : compare champ par champ la forme canonique des données v2 réelles et de l'export ; zéro ligne = zéro écart.

set search_path = v3, public;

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
