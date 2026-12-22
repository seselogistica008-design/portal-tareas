-- PostgreSQL disposable only. No production credentials, users or data.
do $$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then execute 'create role anon nologin'; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then execute 'create role authenticated nologin'; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then execute 'create role service_role nologin bypassrls'; end if;
end;
$$;
create schema auth;
grant usage on schema public,auth to anon,authenticated,service_role;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.profiles(id uuid primary key,active boolean not null,department text not null,role text not null,is_super_admin boolean not null default false);
create function public.is_it() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.department='it')
$$;
create function public.is_super_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.role='admin' and p.is_super_admin)
$$;
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.role='admin')
$$;
revoke all on function public.is_it(),public.is_super_admin(),public.is_admin() from public,anon,service_role;
grant execute on function public.is_it(),public.is_super_admin(),public.is_admin() to authenticated;
insert into public.profiles values
 ('00000000-0000-4000-8000-000000000001',true,'it','member',false),
 ('00000000-0000-4000-8000-000000000002',true,'hr','admin',false),
 ('00000000-0000-4000-8000-000000000003',true,'general','admin',true),
 ('00000000-0000-4000-8000-000000000004',false,'it','admin',false),
 ('00000000-0000-4000-8000-000000000005',true,'it','admin',false),
 ('00000000-0000-4000-8000-000000000006',true,'general','member',false),
 ('00000000-0000-4000-8000-000000000007',true,'hr','member',false),
 ('00000000-0000-4000-8000-000000000008',true,'general','admin',false),
 ('00000000-0000-4000-8000-000000000009',false,'general','admin',true);

-- Minimal synthetic task relation; production predicates copied from the canonical schema.
-- No task writes are granted to the fixture client.
create table public.tasks(
  id uuid primary key,
  title text not null check(char_length(title) between 1 and 200),
  status text not null check(status in ('todo','doing','review','done')),
  department text not null check(department in ('general','it','hr')),
  assignee_ids uuid[] not null default '{}',
  created_by uuid,
  due_date date
);
create or replace function public.is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
  );
$$;

create or replace function public.is_area_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.role = 'admin'
      and p.is_super_admin = false
  );
$$;

create or replace function public.current_department()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.department
  from public.profiles p
  where p.id = auth.uid()
    and p.active = true
  limit 1;
$$;

create or replace function public.can_view_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and public.is_active()
      and (
        public.is_super_admin()
        or auth.uid() = any(t.assignee_ids)
        or t.created_by = auth.uid()
        or (public.is_area_admin() and t.department = public.current_department())
        or (
          not public.is_area_admin()
          and public.current_department() <> 'hr'
          and t.department = public.current_department()
          and coalesce(cardinality(t.assignee_ids), 0) = 0
        )
      )
  );
$$;

create or replace function public.can_view_task_row_ids(
  p_department text,
  p_assignee_ids uuid[],
  p_created_by uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.active = true
      and (
        (me.role = 'admin' and me.is_super_admin = true)
        or auth.uid() = any(p_assignee_ids)
        or p_created_by = auth.uid()
        or (
          me.role = 'admin'
          and me.is_super_admin = false
          and me.department = p_department
        )
        or (
          me.role <> 'admin'
          and me.department = p_department
          and coalesce(cardinality(p_assignee_ids), 0) = 0
          and me.department <> 'hr'
        )
      )
  );
$$;
alter table public.tasks enable row level security;
revoke all on public.tasks from public,anon,authenticated,service_role;
grant select on public.tasks to authenticated;
create policy tasks_select_visible on public.tasks for select to authenticated
  using(public.can_view_task_row_ids(department,assignee_ids,created_by));
revoke all on function public.can_view_task(uuid),public.can_view_task_row_ids(text,uuid[],uuid) from public,anon,service_role;
grant execute on function public.can_view_task(uuid),public.can_view_task_row_ids(text,uuid[],uuid) to authenticated;

-- Model broad hosted default ACLs before installing the inventory block.
-- The canonical DDL must explicitly remove these grants for every object.
alter default privileges grant all on tables to anon,authenticated,service_role;
alter default privileges grant execute on functions to anon,authenticated,service_role;
