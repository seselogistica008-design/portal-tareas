-- Synthetic role matrix fixture. NEVER run against Supabase or real data.
do $$ begin
  if current_database() <> 'task_perf_test' then raise exception 'Wrong disposable DB'; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then
    create role authenticated nologin;
  end if;
end $$;

-- Existing task_visibility_perf_fixture.sql already creates auth.uid(),
-- public.profiles with nine synthetic actors, and public.tasks.
create table auth.users (id uuid primary key);
insert into auth.users(id) select id from public.profiles;

create table public.library_documents (
  id uuid primary key,
  department text not null
);
create table public.library_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.library_documents(id) on delete cascade,
  version_number integer not null,
  storage_path text not null
);

insert into public.library_documents(id, department) values
  (md5('synthetic-library-general')::uuid, 'general'),
  (md5('synthetic-library-it')::uuid, 'it'),
  (md5('synthetic-library-hr')::uuid, 'hr');

insert into public.library_document_versions(document_id,version_number,storage_path)
select id, 1, department || '/' || id::text || '/synthetic.pdf'
from public.library_documents;

grant usage on schema auth, public to authenticated;
grant select on public.profiles, public.tasks,
  public.library_documents, public.library_document_versions to authenticated;
grant execute on all functions in schema public to authenticated;
