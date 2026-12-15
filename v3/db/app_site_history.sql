-- Moby: historique des dépôts lus sur managment.io (table site_deposits, poussée par l'exécuteur).
-- Appliquée sur la base live le 2026-12-15. Propriétaire seulement.
CREATE OR REPLACE FUNCTION public.app_site_history(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if public.my_role() is distinct from 'owner' then raise exception 'owner only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('k',k,'at',at_local,'day',day,'id',cashdesk_id,'name',epos_name,'amount',amount,'by',admin_login) order by at_local desc)
    from (select * from site_deposits where day between p_from and p_to order by at_local desc limit 2000) x), '[]'::jsonb);
end $function$;

revoke all on function public.app_site_history(date, date) from public, anon;
grant execute on function public.app_site_history(date, date) to authenticated;
