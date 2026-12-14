-- Tests des fonctions d'écriture et des règles de lecture (après migration de la fixture).
-- auth.uid() lit le réglage de session test.uid.
\set ON_ERROR_STOP 1
create or replace function pg_temp.doit_echouer(sql text, attendu text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(attendu in sqlerrm) = 0 then raise exception 'Erreur inattendue pour [%] : %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'Aurait dû échouer : %', sql;
end $$;
create or replace function pg_temp.verifier(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'ÉCHEC : %', msg; end if; end $$;

-- Propriétaire
set test.uid = '00000000-0000-0000-0000-00000000000a';
select v3.enregistrer_agent('agD', '{"nom":"Agent D","ville":"Akbou","limite":200000}');
select pg_temp.verifier((select limite from v3.agent where id = 'agD') = 200000, 'agent créé');
select v3.enregistrer_caissier('agA', 'Kaissa1', 250000);
select pg_temp.verifier((select limite from v3.caissier where agent_id = 'agA' and nom = 'Kaissa1') = 250000, 'limite caissier');

-- Opérateur (agents permis : agA)
set test.uid = '00000000-0000-0000-0000-00000000000b';
select v3.saisir_operation('t1', 'depot', 'agA', 30000, (select id from v3.caissier where agent_id = 'agA' and nom = 'Kaissa1'));
select pg_temp.verifier((select valide_le is null and saisi_par = '00000000-0000-0000-0000-00000000000b' from v3.operation where id = 't1'), 'dépôt opérateur à valider');
select v3.saisir_operation('t1', 'depot', 'agA', 30000);
select pg_temp.verifier((select count(*) from v3.operation where id = 't1') = 1, 'pas de doublon au renvoi');
select pg_temp.doit_echouer($$select v3.saisir_operation('t1', 'depot', 'agA', 99999)$$, 'déjà utilisé');
select v3.saisir_operation('t2', 'paiement', 'agA', 10000, null, null, null, 'Salim');
select pg_temp.verifier((select encaisseur_id = '00000000-0000-0000-0000-00000000000b' from v3.operation where id = 't2'), 'encaisseur reconnu');
select pg_temp.doit_echouer($$select v3.saisir_operation('t3', 'correction', 'agA', 500)$$, 'réservé au propriétaire');
select pg_temp.doit_echouer($$select v3.saisir_operation('t4', 'depot', 'agD', 500)$$, 'pas permis');
select pg_temp.doit_echouer($$select v3.saisir_operation('t5', 'depot', 'agA', 0)$$, 'Montant invalide');
select pg_temp.doit_echouer($$select v3.saisir_operation('t6', 'depot', 'agA', 500, (select id from v3.caissier where agent_id = 'agC' limit 1))$$, 'appartient pas');
select pg_temp.doit_echouer($$select v3.saisir_operation('t7', 'depot', 'agB', 500)$$, 'désactivé');
select pg_temp.doit_echouer($$select v3.annuler_operation('t1', '  ')$$, 'Motif');
select pg_temp.doit_echouer($$select v3.annuler_operation('d1', 'test')$$, 'propres dépôts');
select v3.annuler_operation('t1', 'erreur de saisie');
select pg_temp.verifier((select annule_le is not null and motif_annulation = 'erreur de saisie' from v3.operation where id = 't1'), 'annulation opérateur');
select v3.enregistrer_tresorerie('c1', 'depense', 2000, 'vehicule', 'Salim');
select pg_temp.doit_echouer($$select v3.enregistrer_tresorerie('c2', 'remise', 2000, null, 'Salim')$$, 'Réservé');
select pg_temp.doit_echouer($$select v3.cloturer_jour(current_date)$$, 'Réservé');

-- Journée clôturée
set test.uid = '00000000-0000-0000-0000-00000000000a';
select v3.cloturer_jour(v3.jour_alger(now()));
set test.uid = '00000000-0000-0000-0000-00000000000b';
select pg_temp.doit_echouer($$select v3.saisir_operation('t8', 'depot', 'agA', 500)$$, 'clôturée');
set test.uid = '00000000-0000-0000-0000-00000000000a';
select pg_temp.doit_echouer($$select v3.saisir_operation('t9', 'depot', 'agA', 500)$$, 'motif obligatoire');
select v3.saisir_operation('t9', 'depot', 'agA', 500, null, null, null, null, null, null, null, 'oubli d''hier');
select pg_temp.verifier((select apres_cloture and valide_le is not null from v3.operation where id = 't9'), 'saisie après clôture par le propriétaire');
select v3.rouvrir_jour(v3.jour_alger(now()));

-- Propriétaire : validation, commission, paiement site
select v3.saisir_operation('t10', 'depot', 'agA', 40000, (select id from v3.caissier where agent_id = 'agA' and nom = 'Kaissa1'));
select pg_temp.verifier(v3.valider_depots(array['d2']) = 0, 'd2 déjà validé');
select v3.demander_paiement_site('t10');
select pg_temp.verifier((select statut = 'en_attente' and cashdesk_id = 101 from v3.ordre_paiement_site where operation_id = 't10'), 'ordre site créé');
select v3.enregistrer_commission('cm2', 'agA', '2026-12', 6000, 1200);
select pg_temp.verifier((select montant = 4800 and type = 'commission' from v3.operation where commission_id = 'cm2'), 'commission déduite de la dette');
select pg_temp.doit_echouer($$select v3.enregistrer_commission('cm3', 'agA', '2026-12', 6000, 1200)$$, 'déjà enregistrée');

-- Lecture avec le rôle de l'app
set test.uid = '00000000-0000-0000-0000-00000000000b';
set role authenticated;
select pg_temp.verifier((select count(*) from v3.agent) = 1, 'opérateur : un seul agent permis visible');
select pg_temp.verifier((select count(*) from v3.operation where agent_id <> 'agA') = 0, 'opérateur : opérations des autres agents invisibles');
select pg_temp.verifier((select count(*) from v3.journal_audit) = 0, 'opérateur : journal invisible');
select pg_temp.verifier((select count(*) from v3.mouvement_tresorerie where encaisseur_id is distinct from '00000000-0000-0000-0000-00000000000b') = 0, 'opérateur : seulement ses propres lignes de caisse');
select pg_temp.verifier((select count(*) from v3.reglage where cle like 'bot\_%') = 0, 'opérateur : réglages du bot invisibles');
select pg_temp.doit_echouer($$select * from v3.secret$$, 'permission denied');
select pg_temp.doit_echouer($$update v3.operation set montant = 1 where id = 'd1'$$, 'permission denied');
reset role;
set test.uid = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select pg_temp.verifier((select count(*) from v3.agent) = 4, 'propriétaire : tous les agents');
select pg_temp.verifier((select count(*) from v3.journal_audit where uid is not null) > 0, 'propriétaire : journal avec auteur');
reset role;
select 'OK : tests des fonctions et des règles d''accès';
