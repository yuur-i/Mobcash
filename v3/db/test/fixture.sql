-- Données fictives couvrant tous les cas de la v2.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
insert into public.members values ('00000000-0000-0000-0000-00000000000a', 'owner', 'proprio@example.com', '{}'),
  ('00000000-0000-0000-0000-00000000000b', 'op', 'op@example.com', '{"ag": ["agA"], "ann": 1, "det": 1, "enc": 1, "rel": 1, "rep": 0, "val": 1}');
insert into public.site_epos values (101, 'Ville - Kaissa1', 1500.50, false, false, now()), (102, 'Ville - Kaissa2', 0, false, false, now()), (1, 'Master', 516400, true, false, now());
insert into public.tg_site_map values ('Kaissa1', 101, null), ('Fantome', 999, 'inconnu');
insert into public.docs (coll, id, data) values
 ('agents', 'agA', '{"n":"Agent A","city":"Béjaïa","tel":"0550","lim":"800000","days":3,"jour":"2","ovr":1,"off":0,"rd":5,"rw":2,"mine":20,"mode":"deduct","cash":["Kaissa1","Kaissa2"],"cl":{"Kaissa1":300000,"Kaissa2":""},"ep":{"villekaissa1":"Kaissa1","villeagenta":""},"tok":"tokA","ctok":{"Kaissa1":"ctk1"},"open":20000,"openT":1765000000000,"geo":"https://maps.google.com/?q=36.75,5.06","adr":"rue 1","obj":1000000,"x_inconnu":"garde"}'),
 ('agents', 'agB', '{"n":"Agent B","city":"","lim":500000,"days":"","cash":[],"ep":{},"off":1,"moved":"agA","mode":"cash","his":70,"mine":30}'),
 ('agents', 'agC', '{"n":"Agent C","lim":0,"days":4,"cash":["Solo"],"del":1,"nm":1,"mn":"Principal C"}'),
 ('dep', '2026-12-10', '{"o":{"d1":{"a":"agA","c":"Kaissa1","m":100000,"t":1765360000000,"by":"o","n":""},"d2":{"a":"agA","c":"","m":50000,"t":1765361000000,"by":"s","n":"Telegram (bot) · groupe"},"d3":{"a":"agA","c":"Kaissa2","m":20000,"t":1765362000000,"by":"s","x":1,"xb":"s","xt":1765362500000,"xr":"erreur"},"d4":{"a":"agA","c":"Ancien","m":10000,"t":1765363000000,"imp":1,"mg":"m20261210abc10000","n":"Import site"}}}'),
 ('dep', '2026-12-23', '{"o":{"d5":{"a":"agA","m":50000,"t":1766526540000,"by":"o","n":"","x":1}}}'),
 ('dep', '2026-12-11', '{"o":{"d6":{"a":"agC","c":"Solo","m":7000,"t":1765450000000,"by":"s","pm":"baridi","ref":"R1","ph":"2026-12-11/d6.jpg","lc":1,"col":"Salim"}}}'),
 ('ver', '2026-12-10', '{"o":{"d2":1}}'),
 ('pay', '2026-12-10', '{"o":{"p1":{"k":"p","a":"agA","c":"Kaissa1","m":60000,"t":1765370000000,"n":"Paiement","col":"Salim"},"p2":{"k":"w","a":"agA","m":5000,"t":1765371000000,"n":""},"p3":{"k":"d","a":"agA","c":"Kaissa2","m":1000,"t":1765372000000},"p4":{"k":"o","a":"agA","m":2000,"t":1765373000000},"p5":{"k":"r","a":"agA","m":-1500,"t":1765374000000,"n":"Correction"},"p6":{"k":"c","a":"agA","m":4000,"t":1765375000000,"n":"Commission 2026-11"},"p7":{"k":"p","a":"agA","m":3000,"t":1765376000000,"x":1,"xb":"o"}}}'),
 ('own', '2026-12', '{"o":{"t1":{"k":"t","usdt":1000,"buy":250.5,"cr":262,"t":1765380000000,"n":"USDT"},"e1":{"k":"e","cat":"veh","m":2000,"t":1765381000000,"n":"carburant","col":"Salim"},"e2":{"k":"e","m":500,"t":1765382000000,"n":"divers"},"h1":{"k":"h","col":"Salim","m":40000,"t":1765383000000},"k1":{"k":"k","solde":516400,"exp":510000,"t":1765384000000},"m1":{"k":"m","a":"agA","month":"2026-11","dep":100000,"wd":0,"com":5000,"mine":1000,"side":4000,"his":4000,"mode":"deduct","t":1765375000000,"payId":"p6","payDay":"2026-12-10"}}}'),
 ('own', 'cfg', '{"nh":{"kaissa1":1},"defLim":800000,"colName":"Salim","defDays":3,"masterT":1765000000000,"masterOpen":516400,"hintsTxt":"Ville - Kaissa1 = Agent A / Kaissa1"}'),
 ('own', 'prom', '{"o":{"pr1":{"a":"agA","m":50000,"d":"2026-12-12","t":1765400000000,"n":"je verse demain","by":"bot"}}}'),
 ('own', 'clos', '{"o":{"2026-12-10":{"t":1765400000000,"by":"o"}}}');
insert into public.tg_settings values ('cron_key', 'secret1'), ('site_key', 'secret2'), ('low_master', '200000'), ('site_max_amount', '500000');
insert into public.app_config values ('owner_email', 'proprio@example.com');
insert into public.tg_groups values (-100, 'Groupe A', 'agA', 'Kaissa1', true, false), (-200, 'Groupe X', null, null, false, true);
insert into public.tg_confirmers values (6638, 'yury', 'Yury (adem)'), (null, 'Fianso06', 'Salim');
insert into public.tg_messages values (-100, 5, 'Groupe A', 77, 'Agent', 'ag', '5m', now(), '{}');
insert into public.tg_deposit_lines (chat_id, message_id, line, dep_day, dep_id, agent_id, cashier, amount, confirmed_by, site_status, site_ref, site_paid_at)
  values (-100, 5, 0, '2026-12-10', 'd2', 'agA', '', 50000, 6638, 'paid', 'Ville - Kaissa1 #101', now());
insert into public.tg_flags values ('decide', -100, 5, now());
insert into public.tg_cards values (-100, 5, 6638, 900, 'carte', now());
insert into public.tg_events (kind, chat_id, raw) values ('message', -100, '{}');
insert into public.site_deposits (k, at_local, cashdesk_id, epos_name, amount, admin_login) values ('s1', '2026-12-10 10:00', 101, 'Ville - Kaissa1', 100000, 'adm');
insert into public.site_sync values (1, now(), null, true);
insert into public.audit_log (uid, coll, doc_id, entry_id, action, before, after) values (null, 'dep', '2026-12-10', 'd1', 'insert', null, '{"m":100000}');
