-- 82_web_guest_keep_area.sql — an answer without an area must never erase an area that is already stored (admin page "ওয়েব গেস্ট").
-- Paste in the LIVE Supabase SQL Editor (after 79). Safe to run twice. Rollback: 82_web_guest_keep_area_rollback.sql.
--  * When web_visitor_register_device writes info again, the new info is MERGED into the old one (old || new), instead of replacing it.
--  * If the IP changed since the old row, the old area (country, region, city, net) is dropped, so an old area is never kept with a new IP.
--  * "stuck" is not kept (same as before: it only counts for the registration that reported it). No function is replaced, no billing change.
begin;
create or replace function webvisitor.keep_info()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.info is not null then
    new.info := case when new.ip is distinct from old.ip then old.info - 'country' - 'region' - 'city' - 'net' - 'stuck' else old.info - 'stuck' end
                || coalesce(new.info, '{}'::jsonb);
    if new.info = '{}'::jsonb then new.info := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists keep_info on webvisitor.devices;
create trigger keep_info before update of info on webvisitor.devices for each row execute function webvisitor.keep_info();
commit;
