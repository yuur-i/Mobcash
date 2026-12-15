-- Ouverture du schéma v3 à l'app (rôle authenticated). À appliquer seulement quand l'app v3 est prête,
-- en même temps que l'ajout de « v3 » aux schémas exposés de l'API dans le tableau de bord Supabase.
grant usage on schema v3 to authenticated;
grant select on all tables in schema v3 to authenticated;
revoke select on v3.secret, v3.sauvegarde from authenticated;
grant select on v3.v_solde_agent to authenticated;
grant execute on function
  v3.moi(), v3.est_proprio(), v3.a_perm(text), v3.agent_permis(text), v3.jour_alger(timestamptz), v3.jour_clos(timestamptz),
  v3.saisir_operation(text, v3.type_operation, text, bigint, bigint, timestamptz, text, text, text, text, text, text),
  v3.valider_depots(text[]), v3.annuler_operation(text, text), v3.cloturer_jour(date), v3.rouvrir_jour(date),
  v3.enregistrer_tresorerie(text, v3.type_tresorerie, bigint, v3.categorie_depense, text, numeric, numeric, numeric, bigint, bigint, text, timestamptz),
  v3.annuler_tresorerie(text, text), v3.enregistrer_commission(text, text, text, bigint, bigint, bigint, bigint, bigint, text),
  v3.ajouter_promesse(text, text, bigint, date, text), v3.annuler_promesse(text),
  v3.enregistrer_agent(text, jsonb), v3.supprimer_agent(text), v3.enregistrer_caissier(text, text, bigint, boolean, bigint),
  v3.demander_paiement_site(text), v3.definir_reglage(text, jsonb), v3.enregistrer_appareil(text, text), v3.effet(v3.operation)
to authenticated;
