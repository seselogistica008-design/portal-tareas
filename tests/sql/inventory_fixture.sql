-- PostgreSQL disposable only. No production credentials, users or data.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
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
