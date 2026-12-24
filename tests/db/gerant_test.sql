create function pg_temp.vu(quoi text, a text, b text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception 'ÉCHEC % : reçu %, attendu %', quoi, a, b; end if; end $$;
create function pg_temp.refuse(quoi text, q text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then return; end; raise exception 'ÉCHEC % : aurait dû être refusé', quoi; end $$;
set role authenticated;
-- Seul le propriétaire crée l'accès.
set test.uid = '00000000-0000-0000-0000-000000000002';
select pg_temp.refuse('set_gerant par opérateur', $q$select public.set_gerant('00000000-0000-0000-0000-000000000003','n@x.dz','{"a":"g1"}')$q$);
set test.uid = '00000000-0000-0000-0000-000000000001';
select pg_temp.refuse('opérateur transformé en gérant', $q$select public.set_gerant('00000000-0000-0000-0000-000000000002','n@x.dz','{"a":"g1"}')$q$);
select public.set_gerant('00000000-0000-0000-0000-000000000003', 'N@x.dz', '{"a":"g1","pay":1,"enc":1,"max":100000,"jour":250000}');
select pg_temp.refuse('gerant_vue par le propriétaire', 'select public.gerant_vue()');

set test.uid = '00000000-0000-0000-0000-000000000003';
-- Rien d'autre n'est ouvert au gérant.
select pg_temp.vu('lecture docs', (select count(*)::text from public.docs), '0');
select pg_temp.refuse('merge_doc', $q$select public.merge_doc('own','cfg','{"colName":"Pirate"}')$q$);
select pg_temp.refuse('op_view', 'select public.op_view()');
select pg_temp.refuse('_ger_soldes', $q$select * from public._ger_soldes('g2','x')$q$);
select pg_temp.refuse('set_gerant par gérant', $q$select public.set_gerant('00000000-0000-0000-0000-000000000003','n@x.dz','{"a":"g1","max":9999999}')$q$);
select pg_temp.vu('vue sans autre agent ni jeton ni maître', (public.gerant_vue()::text ~ '77777|Trois|secret|987654')::text, 'false');
select pg_temp.vu('dette', public.gerant_vue() ->> 'dette', '500000');

-- Dépôts.
select pg_temp.vu('caissier d''un autre', public.gerant_payer('aaaaaaaa1', 'Trois', 1000), 'caissier');
select pg_temp.vu('caissier absent du site', public.gerant_payer('aaaaaaaa1', 'SansSite', 1000), 'caissier_inconnu');
select pg_temp.vu('montant négatif', public.gerant_payer('aaaaaaaa1', 'Un', -5), 'montant');
select pg_temp.vu('plafond', public.gerant_payer('aaaaaaaa1', 'Un', 100001), 'plafond');
select pg_temp.vu('dépôt 1', public.gerant_payer('aaaaaaaa1', 'Un', 100000), 'ok');
select pg_temp.vu('même demande renvoyée', public.gerant_payer('aaaaaaaa1', 'Un', 100000), 'ok');
select pg_temp.vu('doublon', public.gerant_payer('aaaaaaaa2', 'Un', 100000), 'doublon');
select pg_temp.vu('doublon confirmé', public.gerant_payer('aaaaaaaa2', 'Un', 100000, true), 'ok');
select pg_temp.vu('plafond du jour', public.gerant_payer('aaaaaaaa3', 'Deux', 60000), 'plafond_jour');
select pg_temp.vu('utilisé', public.gerant_vue() ->> 'utilise', '200000');
reset role;
select pg_temp.vu('file du site', (select count(*) || ' ' || sum(amount) from public.tg_deposit_lines where site_status = 'pending'), '2 200000');
set role authenticated;

-- Ramassage : la dette baisse, les espèces restent chez lui, sa limite ne se libère pas.
select pg_temp.vu('ramassage autre', public.gerant_encaisser('bbbbbbbb1', 'Trois', 1000), 'caissier');
select pg_temp.vu('ramassage', public.gerant_encaisser('bbbbbbbb1', 'Un', 300000), 'ok');
select pg_temp.vu('ramassage renvoyé', public.gerant_encaisser('bbbbbbbb1', 'Un', 300000), 'ok');
select pg_temp.vu('ramassage doublon', public.gerant_encaisser('bbbbbbbb2', 'Un', 300000), 'doublon');
select pg_temp.vu('dette et espèces', (select (v ->> 'dette') || ' ' || (v ->> 'en_main') from public.gerant_vue() v), '400000 300000');
set test.uid = '00000000-0000-0000-0000-000000000001';
select public.set_gerant('00000000-0000-0000-0000-000000000003', 'n@x.dz', '{"a":"g1","pay":1,"enc":1,"max":500000,"jour":5000000}');
set test.uid = '00000000-0000-0000-0000-000000000003';
select pg_temp.vu('limite dette + espèces', public.gerant_payer('aaaaaaaa4', 'Un', 300001), 'limite');
-- Annulation : seulement son ramassage du jour, pas encore remis ; jamais un dépôt.
select pg_temp.vu('annuler un dépôt', public.gerant_annuler('aaaaaaaa1'), 'introuvable');
set test.uid = '00000000-0000-0000-0000-000000000001';
select public.merge_doc('own', '2026-01', '{"o":{"r1":{"k":"h","m":100000,"col":"Nadir","t":1}}}');
set test.uid = '00000000-0000-0000-0000-000000000003';
select pg_temp.vu('annuler déjà remis', public.gerant_annuler('bbbbbbbb1'), 'remis');
select pg_temp.vu('petit ramassage', public.gerant_encaisser('bbbbbbbb3', 'Deux', 5000, 'test'), 'ok');
select pg_temp.vu('annuler', public.gerant_annuler('bbbbbbbb3'), 'ok');
select pg_temp.vu('après annulation', public.gerant_vue() ->> 'en_main', '200000');
-- Droits coupés et accès retiré.
set test.uid = '00000000-0000-0000-0000-000000000001';
select public.set_gerant('00000000-0000-0000-0000-000000000003', 'n@x.dz', '{"a":"g1","pay":0,"enc":0,"max":500000,"jour":5000000}');
set test.uid = '00000000-0000-0000-0000-000000000003';
select pg_temp.vu('dépôt coupé', public.gerant_payer('aaaaaaaa5', 'Un', 10), 'interdit');
select pg_temp.vu('ramassage coupé', public.gerant_encaisser('bbbbbbbb5', 'Un', 10), 'interdit');
set test.uid = '00000000-0000-0000-0000-000000000001';
select public.remove_gerant('00000000-0000-0000-0000-000000000003');
set test.uid = '00000000-0000-0000-0000-000000000003';
select pg_temp.refuse('accès retiré', 'select public.gerant_vue()');
-- L'opérateur et le propriétaire gardent leurs droits.
set test.uid = '00000000-0000-0000-0000-000000000002';
select pg_temp.vu('opérateur op_view', (public.op_view() is not null)::text, 'true');
