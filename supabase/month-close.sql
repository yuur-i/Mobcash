-- Clôture du mois (choix d'adem, 18/12/2026) : le 1er, moby-ops (?cron=monthclose) fige les chiffres du mois
-- précédent (dépôts, versements, reste par agent et par caissier) ; Salim (ou adem) confirme dans Moby.
-- Les journées ne sont pas verrouillées : la clôture est une photo du mois, pas un blocage des saisies.
-- Une copie PDF part dans le Drive d'adem (tâche planifiée Claude, colonne drive_file).

create table if not exists public.month_close (
  mois text primary key check (mois ~ '^\d{4}-\d{2}$'),
  created_at timestamptz not null default now(),
  tot jsonb not null,               -- { agents: [{ id, n, debut, dep, ver, autres, fin, cais: [{ c, dep, ver }] }], dep, ver, fin }
  confirmed_by text,
  confirmed_at timestamptz,
  note text,
  drive_file text                   -- lien du PDF dans Google Drive, une fois copié
);
alter table public.month_close enable row level security;
revoke all on public.month_close from anon, authenticated;

-- Lecture pour adem et les opérateurs (Salim).
create or replace function public.month_close_list() returns setof public.month_close
language sql stable security definer set search_path = public as $$
  select * from public.month_close where public.my_role() in ('owner', 'op') order by mois desc limit 24
$$;
revoke all on function public.month_close_list() from public, anon;
grant execute on function public.month_close_list() to authenticated;

-- Confirmation (une seule fois) par adem ou un opérateur, avec une remarque facultative.
create or replace function public.month_close_confirm(p_mois text, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if public.my_role() not in ('owner', 'op') then raise exception 'interdit'; end if;
  select coalesce(login, 'adem') into who from public.members where uid = auth.uid();
  update public.month_close set confirmed_by = who, confirmed_at = now(), note = nullif(trim(coalesce(p_note, '')), '')
    where mois = p_mois and confirmed_at is null;
  if not found then return 'deja'; end if;
  return 'ok';
end $$;
revoke all on function public.month_close_confirm(text, text) from public, anon;
grant execute on function public.month_close_confirm(text, text) to authenticated;

-- Tâche : le 1er à 6 h (Alger), nouvel essai à 7 h.
do $$
declare cmd text := 'select net.http_post(url:=%L, headers:=jsonb_build_object(''x-cron-key'',(select value from public.tg_settings where key=''cron_key''),''content-type'',''application/json''), body:=''{}''::jsonb, timeout_milliseconds:=60000)';
begin
  perform cron.schedule('moby-ops-monthclose', '0 5,6 1 * *', format(cmd, 'https://uaqevoulcbiphgdmwyev.supabase.co/functions/v1/moby-ops?cron=monthclose'));
end $$;
