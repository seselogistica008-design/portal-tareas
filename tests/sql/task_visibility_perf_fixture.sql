-- Disposable database ONLY. This fixture has no real portal data.
do $$ begin
  if current_database() <> 'task_perf_test' then raise exception 'Wrong database'; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.profiles(
  id uuid primary key, name text not null, avatar_path text not null default '', color text not null default '#000000',
  role text not null check(role in ('admin','member')), is_super_admin boolean not null,
  active boolean not null, department text not null check(department in ('general','it','hr'))
);
create table public.tasks(
  id uuid primary key, department text not null, assignee_ids uuid[], created_by uuid
);
create function public.is_active() returns boolean language sql stable as $$
  select exists(select 1 from public.profiles where id=auth.uid() and active)
$$;
create function public.is_super_admin() returns boolean language sql stable as $$
  select exists(select 1 from public.profiles where id=auth.uid() and active and role='admin' and is_super_admin)
$$;
create function public.is_area_admin() returns boolean language sql stable as $$
  select exists(select 1 from public.profiles where id=auth.uid() and active and role='admin' and not is_super_admin)
$$;
create function public.current_department() returns text language sql stable as $$
  select department from public.profiles where id=auth.uid() and active
$$;
-- The previous hot-path implementation is retained only for synthetic parity.
create function public.legacy_can_view_task(p_task_id uuid) returns boolean language sql stable as $$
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
insert into public.profiles(id,name,role,is_super_admin,active,department)
select md5('synthetic-person-'||n)::uuid,'Synthetic '||n,role,super_admin,active,department
from (values
  (1,'admin',true,true,'general'),(2,'admin',false,true,'it'),(3,'admin',false,true,'hr'),
  (4,'member',false,true,'general'),(5,'member',false,true,'it'),(6,'member',false,true,'hr'),
  (7,'member',false,false,'general'),(8,'admin',true,false,'it'),(9,'admin',false,true,'general')
) as v(n,role,super_admin,active,department);
insert into public.tasks(id,department,assignee_ids,created_by)
select gen_random_uuid(),d.department,a.ids,c.id
from (values ('general'),('it'),('hr')) d(department)
cross join (
  select array[id] from public.profiles
  union all select '{}'::uuid[]
  union all select null::uuid[]
  union all select array[md5('synthetic-person-5')::uuid,md5('synthetic-person-6')::uuid]
) a(ids)
cross join (select id from public.profiles union all select null::uuid) c;
