-- Appliqué en live le 2026-12-15. Clé pour que l'APK Moby lise les demandes Telegram (?app=pending/decide). Propriétaire seulement.
create or replace function public.app_notif_key() returns text
language sql stable security definer set search_path = public as $$
  select case when public.my_role() = 'owner' then (select value from public.tg_settings where key = 'site_key') end
$$;
revoke all on function public.app_notif_key() from public, anon;
grant execute on function public.app_notif_key() to authenticated;
