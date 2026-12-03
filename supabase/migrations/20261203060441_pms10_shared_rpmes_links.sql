begin;
-- Only approved administrators manage raw source IDs. Comparison requests
-- are authenticated and scoped in the RPMES Edge Function before returning rows.
create table public.pms10_rpmes_links (
  source_key text primary key check (source_key ~ '^20[0-9]{2}(-UA)?:(Bukidnon|Camiguin|Lanao del Norte|Misamis Occidental|Misamis Oriental|Iligan City|Cagayan de Oro City)$'),
  spreadsheet_id text check (spreadsheet_id is null or spreadsheet_id ~ '^[A-Za-z0-9_-]{20,128}$'),
  updated_at timestamptz not null default now()
);
alter table public.pms10_rpmes_links enable row level security;
revoke all on public.pms10_rpmes_links from anon, public, authenticated;
grant select, insert, update on public.pms10_rpmes_links to authenticated;
grant select on public.pms10_rpmes_links to service_role;
create policy "Admin reads RPMES links" on public.pms10_rpmes_links for select to authenticated
  using ((select pms10_private.active_account(true)));
create policy "Admin inserts RPMES links" on public.pms10_rpmes_links for insert to authenticated
  with check ((select pms10_private.active_account(true)) and (select pms10_private.allow_sensitive_admin_write()));
create policy "Admin updates RPMES links" on public.pms10_rpmes_links for update to authenticated
  using ((select pms10_private.active_account(true)) and (select pms10_private.allow_sensitive_admin_write()))
  with check ((select pms10_private.active_account(true)) and (select pms10_private.allow_sensitive_admin_write()));

-- A narrowly scoped registry GPS correction: the private definer can change
-- only the indicated project's GPS fields. No other masterlist field is writable.
create or replace function pms10_private.keep_linked_masterlist_location()
returns trigger language plpgsql security invoker set search_path = ''
as $function$
begin
  if current_user = 'authenticated' and (select auth.uid()) is not null then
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
        raise exception 'Use the authorized coordinate editor to change registry GPS preference.' using errcode='42501';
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

create or replace function pms10_private.correct_registry_gps(p_id uuid, p_lat double precision, p_lng double precision, p_prefer boolean)
returns table(id uuid, latitude double precision, longitude double precision, registry_gps_override boolean)
language plpgsql security definer set search_path = ''
as $function$
declare
  account public.profiles%rowtype;
  project public.projects%rowtype;
  area_key text;
  lgu_key text;
  role_key text;
  allowed boolean := false;
begin
  select * into account from public.profiles where profiles.id = (select auth.uid())
    and approved is true and is_active is not false;
  if not found then raise exception 'An approved, active account is required.' using errcode='42501'; end if;
  role_key := lower(regexp_replace(btrim(account.role), '\s+', ' ', 'g'));
  if role_key is null or role_key not in ('admin','ro engineer','ro engineers','po engineer','po engineers','engineer','peo','project evaluation officer') then
    raise exception 'Only engineers, PEOs and administrators may correct registry coordinates.' using errcode='42501';
  end if;
  if p_prefer is null or (p_lat is null) <> (p_lng is null)
     or (p_lat is not null and not (p_lat between 4 and 10.8 and p_lng between 119 and 127.8))
     or (p_prefer and p_lat is null) then
    raise exception 'Enter valid Mindanao coordinates or clear both fields.' using errcode='22023';
  end if;
  select * into project from public.projects where projects.id = p_id for update;
  if not found then raise exception 'Project not available.' using errcode='42501'; end if;
  area_key := coalesce(pms10_private.huc_key(project.municipality),pms10_private.huc_key(project.province),pms10_private.location_key(project.province));
  lgu_key := coalesce(pms10_private.huc_key(project.municipality),pms10_private.huc_key(project.province),pms10_private.location_key(project.municipality));
  if role_key='admin' then
    allowed := pms10_private.allow_sensitive_admin_write();
  elsif role_key in ('ro engineer','ro engineers') then
    if exists(select 1 from public.ro_engineer_province_assignments a where a.user_id=account.id and a.is_active is true) then
      allowed := exists(select 1 from public.ro_engineer_province_assignments a where a.user_id=account.id and a.is_active is true
        and coalesce(pms10_private.huc_key(a.province),pms10_private.location_key(a.province))=area_key);
    else
      allowed := coalesce(pms10_private.huc_key(account.province),pms10_private.location_key(account.province))=area_key;
    end if;
  elsif role_key in ('peo','project evaluation officer') then
    allowed := coalesce(pms10_private.huc_key(account.province),pms10_private.location_key(account.province))=area_key;
  else
    if exists(select 1 from public.po_engineer_lgu_assignments a where a.user_id=account.id and a.is_active is true) then
      allowed := exists(select 1 from public.po_engineer_lgu_assignments a where a.user_id=account.id and a.is_active is true
        and coalesce(pms10_private.huc_key(a.municipality),pms10_private.huc_key(a.province),pms10_private.location_key(a.province))=area_key
        and coalesce(pms10_private.huc_key(a.municipality),pms10_private.huc_key(a.province),pms10_private.location_key(a.municipality))=lgu_key);
    else
      allowed := coalesce(pms10_private.huc_key(account.municipality),pms10_private.huc_key(account.province),pms10_private.location_key(account.province))=area_key
        and coalesce(pms10_private.huc_key(account.municipality),pms10_private.huc_key(account.province),pms10_private.location_key(account.municipality))=lgu_key;
    end if;
  end if;
  if allowed is not true then raise exception 'Project is outside your coordinate-editing AOR or admin verification is required.' using errcode='42501'; end if;
  return query update public.projects p set latitude=p_lat, longitude=p_lng, registry_gps_override=p_prefer, updated_at=now()
    where p.id=p_id returning p.id, p.latitude::double precision, p.longitude::double precision, p.registry_gps_override;
end;
$function$;
revoke all on function pms10_private.correct_registry_gps(uuid,double precision,double precision,boolean) from public, anon;
grant execute on function pms10_private.correct_registry_gps(uuid,double precision,double precision,boolean) to authenticated;
create or replace function public.pms10_correct_registry_gps(p_id uuid, p_lat double precision, p_lng double precision, p_prefer boolean)
returns table(id uuid, latitude double precision, longitude double precision, registry_gps_override boolean)
language sql security invoker set search_path = ''
as $$ select * from pms10_private.correct_registry_gps(p_id,p_lat,p_lng,p_prefer) $$;
revoke all on function public.pms10_correct_registry_gps(uuid,double precision,double precision,boolean) from public, anon;
grant execute on function public.pms10_correct_registry_gps(uuid,double precision,double precision,boolean) to authenticated;
commit;
