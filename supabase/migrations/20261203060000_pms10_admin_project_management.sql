begin;

-- Manual registry coordinates may be preferred over historic field GPS.
-- Existing projects keep their current display behaviour.
alter table public.projects
  add column if not exists registry_gps_override boolean not null default false;

-- Preserve linked masterlist coordinates for field users, while allowing
-- approved admins to explicitly correct them. Keep the existing MFA gate.
create or replace function pms10_private.keep_linked_masterlist_location()
returns trigger language plpgsql security invoker set search_path = ''
as $function$
begin
  if (select auth.uid()) is not null then
    if pms10_private.active_account(true) then
      if (old.registry_gps_override is distinct from new.registry_gps_override
        or (nullif(btrim(old.subaybayan_project_code), '') is not null and
          (old.latitude is distinct from new.latitude or old.longitude is distinct from new.longitude
            or old.last_inspection_date is distinct from new.last_inspection_date)))
        and not pms10_private.allow_sensitive_admin_write() then
        raise exception 'Verify your authenticator in Admin Security before changing registry GPS.' using errcode='42501';
      end if;
    else
      if old.registry_gps_override is distinct from new.registry_gps_override then
        raise exception 'Only admins can change the registry GPS preference.' using errcode='42501';
      end if;
      if nullif(btrim(old.subaybayan_project_code), '') is not null then
        new.last_inspection_date := old.last_inspection_date;
        new.latitude := old.latitude;
        new.longitude := old.longitude;
      end if;
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function pms10_private.keep_linked_masterlist_location() from public, anon, authenticated;
drop trigger if exists a_pms10_keep_linked_masterlist_location on public.projects;
create trigger a_pms10_keep_linked_masterlist_location
  before update of latitude, longitude, last_inspection_date, registry_gps_override on public.projects
  for each row execute function pms10_private.keep_linked_masterlist_location();

-- Delete project-dependent document registrations atomically together with
-- the existing cascading photos, updates and followups. External documents
-- and independent, append-only source archives are not deleted.
alter table public.documents drop constraint documents_project_id_fkey;
alter table public.documents add constraint documents_project_id_fkey
  foreign key (project_id) references public.projects(id) on delete cascade;

commit;
