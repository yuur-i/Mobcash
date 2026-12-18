-- Recharges USDT détectées sur le compte maître (managment.io) : copie de référence de la migration live
-- « master_usdt_watch » (18/12/2026). Rejouable (create or replace / if not exists).
--
-- Principe : à chaque synchro d'AutoMob (site_push, toutes les 5 min), on compare le nouveau solde du compte maître
-- avec le solde attendu = ancien solde − dépôts vers les caissiers apparus dans l'historique + retraits revenus au maître.
-- Un surplus d'au moins 20 000 DA, vu à deux synchros de suite (pour écarter un dépôt lu entre l'arbre et l'historique),
-- est une recharge : elle est écrite dans own/<AAAA-MM> comme une « Recharge USDT » (k:'t', auto:1, m = DA crédités),
-- avec le prix d'achat et le taux crédité des Réglages de la caisse (own/cfg usdtBuy, usdtCr ; sinon ceux de la dernière
-- recharge). Une saisie manuelle de moins de 6 h au même montant (à 2 % près) est reliée au lieu d'être doublée.
-- moby-ops (?cron=health) envoie ensuite un message privé à adem pour chaque ligne de site_master_moves.
-- Rien ici ne déplace d'argent : on lit les soldes et on écrit dans la caisse de Moby.

create table if not exists public.site_master_watch (
  id int primary key default 1 check (id = 1),
  balance numeric,           -- dernier solde du compte maître vu
  at timestamptz,            -- heure de cette synchro
  acc numeric not null default 0,   -- écart non expliqué cumulé
  acc_at timestamptz,        -- depuis quand cet écart existe
  armed boolean not null default false  -- écart ≥ seuil déjà vu à la synchro précédente
);
create table if not exists public.site_master_moves (
  id bigserial primary key,
  at timestamptz not null default now(),
  amount numeric not null,   -- DA arrivés sur le compte maître
  balance numeric,           -- solde après la recharge
  own_doc text, own_id text, -- ligne de la caisse (own/<AAAA-MM>, o.<id>)
  linked boolean not null default false,  -- reliée à une saisie manuelle existante
  usdt numeric, buy numeric, cr numeric,
  notified_at timestamptz
);
alter table public.site_master_watch enable row level security;
alter table public.site_master_moves enable row level security;
revoke all on public.site_master_watch, public.site_master_moves from anon, authenticated;

-- Écrit la recharge détectée dans la caisse de Moby.
create or replace function public.site_master_record(p_amount numeric, p_balance numeric) returns void
language plpgsql security definer set search_path to 'public' as $$
declare
  cfg jsonb; lst jsonb; man record;
  t bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  mon text := to_char(now() at time zone 'Africa/Algiers', 'YYYY-MM');
  buy numeric; cr numeric; usdt numeric; nid text;
begin
  -- Saisie manuelle déjà faite pour cette recharge : on la relie, sans en créer une deuxième.
  select d.id as doc, o.key as k, o.value as v into man
    from public.docs d, jsonb_each(d.data -> 'o') o
   where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and o.value ->> 'k' = 't'
     and not (o.value ? 'x') and not (o.value ? 'auto') and not (o.value ? 'lk')
     and (o.value ->> 't')::bigint > t - 6 * 3600000
     and abs((o.value ->> 'usdt')::numeric * (o.value ->> 'cr')::numeric - p_amount) <= 0.02 * p_amount
   order by (o.value ->> 't')::bigint desc limit 1;
  if found then
    update public.docs set data = public.jsonb_deep_merge(data, jsonb_build_object('o', jsonb_build_object(man.k, jsonb_build_object('lk', t)))), updated_at = now()
     where coll = 'own' and id = man.doc;
    insert into public.site_master_moves(amount, balance, own_doc, own_id, linked, usdt, buy, cr)
      values (p_amount, p_balance, man.doc, man.k, true, (man.v ->> 'usdt')::numeric, (man.v ->> 'buy')::numeric, (man.v ->> 'cr')::numeric);
    return;
  end if;

  select data into cfg from public.docs where coll = 'own' and id = 'cfg';
  select o.value into lst from public.docs d, jsonb_each(d.data -> 'o') o
   where d.coll = 'own' and d.id ~ '^\d{4}-\d{2}$' and o.value ->> 'k' = 't' and not (o.value ? 'x')
     and (o.value ->> 'buy') is not null and (o.value ->> 'cr') is not null
   order by (o.value ->> 't')::bigint desc limit 1;
  buy := coalesce(nullif(cfg ->> 'usdtBuy', '')::numeric, (lst ->> 'buy')::numeric, 270);
  cr := coalesce(nullif(cfg ->> 'usdtCr', '')::numeric, (lst ->> 'cr')::numeric, 280);
  if buy <= 0 then buy := 270; end if;
  if cr <= 0 then cr := 280; end if;
  usdt := round(p_amount / cr, 2);
  nid := 'au' || to_hex(t) || substr(md5(random()::text), 1, 4);
  insert into public.docs as d (coll, id, data)
  values ('own', mon, jsonb_build_object('o', jsonb_build_object(nid, jsonb_build_object(
    'k', 't', 'auto', 1, 'm', round(p_amount), 'usdt', usdt, 'buy', buy, 'cr', cr, 't', t,
    'n', 'Détectée sur le compte maître'))))
  on conflict (coll, id) do update set data = public.jsonb_deep_merge(d.data, excluded.data), updated_at = now();
  insert into public.site_master_moves(amount, balance, own_doc, own_id, usdt, buy, cr)
    values (p_amount, p_balance, mon, nid, usdt, buy, cr);
end $$;
revoke all on function public.site_master_record(numeric, numeric) from public, anon, authenticated;

-- Compare le solde du maître avec le solde attendu. p_out = dépôts > 0 nouvellement vus dans l'historique,
-- p_back = retraits (montants < 0) nouvellement vus, en valeur positive.
create or replace function public.site_master_check(p_balance numeric, p_out numeric, p_back numeric) returns void
language plpgsql security definer set search_path to 'public' as $$
declare w public.site_master_watch; wd numeric; delta numeric; a numeric; aat timestamptz; arm boolean;
  seuil constant numeric := 20000;
begin
  if p_balance is null then return; end if;
  select * into w from public.site_master_watch where id = 1 for update;
  if not found then
    insert into public.site_master_watch(id, balance, at) values (1, p_balance, now()) on conflict (id) do nothing;
    return;
  end if;
  -- Plus de 24 h sans synchro : on repart du solde du moment.
  if w.balance is null or w.at < now() - interval '24 hours' then
    update public.site_master_watch set balance = p_balance, at = now(), acc = 0, acc_at = null, armed = false where id = 1;
    return;
  end if;
  -- Retraits payés par AutoMob depuis la dernière synchro (l'argent revient sur le maître).
  select coalesce(sum(amount), 0) into wd from public.tg_deposit_lines
   where coll = 'wd' and site_status = 'paid' and site_paid_at > w.at and site_paid_at <= now();
  delta := p_balance - (w.balance - coalesce(p_out, 0) + greatest(wd, coalesce(p_back, 0)));
  a := w.acc; aat := w.acc_at;
  -- Un manque qui dure plus d'une heure ne sera plus expliqué par un dépôt en retard dans l'historique : oublié.
  if a < 0 and aat < now() - interval '1 hour' then a := 0; aat := null; end if;
  if a = 0 or sign(a) <> sign(a + delta) then aat := now(); end if;
  a := a + delta;
  arm := false;
  if a >= seuil then
    if w.armed then
      perform public.site_master_record(round(a), p_balance);
      a := 0; aat := null;
    else
      arm := true;
    end if;
  end if;
  if abs(a) < 1 then a := 0; aat := null; end if;
  update public.site_master_watch set balance = p_balance, at = now(), acc = a, acc_at = aat, armed = arm where id = 1;
end $$;
revoke all on function public.site_master_check(numeric, numeric, numeric) from public, anon, authenticated;

-- site_push (AutoMob) : même fonction qu'avant, plus l'appel à site_master_check.
create or replace function public.site_push(p_key text, p_epos jsonb, p_deps jsonb, p_logged_in boolean default true, p_error text default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int := 0; e jsonb; v_out numeric := 0; v_back numeric := 0; v_master numeric;
begin
  if not public.site_key_ok(p_key) then
    raise exception 'bad key';
  end if;
  update site_sync set last_push=now(), logged_in=p_logged_in, last_error=p_error where id=1;
  if p_epos is not null then
    for e in select * from jsonb_array_elements(p_epos) loop
      insert into site_epos(cashdesk_id,name,balance,is_master,deleted,updated_at)
      values ((e->>'id')::bigint, e->>'name', (e->>'balance')::numeric, coalesce((e->>'master')::boolean,false), coalesce((e->>'deleted')::boolean,false), now())
      on conflict (cashdesk_id) do update set name=excluded.name, balance=excluded.balance, is_master=excluded.is_master, deleted=excluded.deleted, updated_at=now();
      if coalesce((e->>'master')::boolean,false) then v_master := (e->>'balance')::numeric; end if;
    end loop;
  end if;
  if p_deps is not null then
    for e in select * from jsonb_array_elements(p_deps) loop
      insert into site_deposits(k,at_local,cashdesk_id,epos_name,amount,admin_login)
      values (e->>'k', (e->>'date')::timestamp, nullif(e->>'kassa','')::bigint, e->>'name', (e->>'amount')::numeric, e->>'admin')
      on conflict (k) do nothing;
      if found then
        n := n + 1;
        if (e->>'amount')::numeric > 0 then v_out := v_out + (e->>'amount')::numeric; else v_back := v_back - (e->>'amount')::numeric; end if;
      end if;
    end loop;
  end if;
  -- Ne jamais faire échouer la synchro pour la détection des recharges.
  if v_master is not null and p_deps is not null then
    begin
      perform public.site_master_check(v_master, v_out, v_back);
    exception when others then
      begin perform public._log_error('site_master', sqlerrm, null, null); exception when others then null; end;
    end;
  end if;
  return n;
end $$;
