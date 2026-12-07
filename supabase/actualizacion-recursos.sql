-- ============================================================
--  Recursos / enlaces útiles
--  Portal de Tareas · Sesé
--
--  Ejecutar en Supabase → SQL Editor → New query.
-- ============================================================

create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  url text not null check (url ~* '^https?://'),
  description text not null default '' check (char_length(description) <= 500),
  category text not null default 'General' check (char_length(category) <= 40),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists resources_category_idx on public.resources(category);
create index if not exists resources_created_idx on public.resources(created_at desc);

drop trigger if exists resources_updated_at on public.resources;
create trigger resources_updated_at
  before update on public.resources
  for each row execute function public.set_updated_at();

alter table public.resources enable row level security;

drop policy if exists "resources_select_active" on public.resources;
create policy "resources_select_active"
  on public.resources
  for select
  to authenticated
  using (public.is_active());

drop policy if exists "resources_insert_active" on public.resources;
create policy "resources_insert_active"
  on public.resources
  for insert
  to authenticated
  with check (public.is_active() and created_by = auth.uid());

drop policy if exists "resources_update_owner_or_admin" on public.resources;
create policy "resources_update_owner_or_admin"
  on public.resources
  for update
  to authenticated
  using (public.is_active() and (public.is_admin() or created_by = auth.uid()))
  with check (public.is_active() and (public.is_admin() or created_by = auth.uid()));

drop policy if exists "resources_delete_owner_or_admin" on public.resources;
create policy "resources_delete_owner_or_admin"
  on public.resources
  for delete
  to authenticated
  using (public.is_active() and (public.is_admin() or created_by = auth.uid()));

revoke all on public.resources from anon;
grant select, insert, update, delete on public.resources to authenticated;
