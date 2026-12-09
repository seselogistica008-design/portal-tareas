-- Favoritos personales de recursos.
-- Ejecutar una vez en el SQL Editor de Supabase.

begin;

create table if not exists public.resource_favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, resource_id)
);

create index if not exists resource_favorites_resource_idx
  on public.resource_favorites(resource_id);

alter table public.resource_favorites enable row level security;

drop policy if exists "resource_favorites_select_own" on public.resource_favorites;
create policy "resource_favorites_select_own"
  on public.resource_favorites
  for select
  to authenticated
  using (public.is_active() and user_id = auth.uid());

drop policy if exists "resource_favorites_insert_own" on public.resource_favorites;
create policy "resource_favorites_insert_own"
  on public.resource_favorites
  for insert
  to authenticated
  with check (public.is_active() and user_id = auth.uid());

drop policy if exists "resource_favorites_delete_own" on public.resource_favorites;
create policy "resource_favorites_delete_own"
  on public.resource_favorites
  for delete
  to authenticated
  using (public.is_active() and user_id = auth.uid());

revoke all on public.resource_favorites from anon;
grant select, insert, delete on public.resource_favorites to authenticated;

notify pgrst, 'reload schema';

commit;
