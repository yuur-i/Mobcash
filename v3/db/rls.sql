-- Mobcash v3 : règles de lecture par rôle. Aucune politique d'écriture : on écrit seulement par api.sql.
set search_path = v3, public;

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
