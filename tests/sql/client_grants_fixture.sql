-- Disposable PostgreSQL fixture: no production data and no Supabase connection.
\set ON_ERROR_STOP on
do $fixture$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then
    create role service_role nologin;
  end if;
end
$fixture$;

do $tables$
declare
  name text;
begin
  foreach name in array array[
    'comments','library_categories','library_document_versions',
    'library_folders','private_space_entries','private_space_images',
    'private_space_reactions','private_space_replies','profiles',
    'resource_favorites','resources','task_attachments','tasks'
  ] loop
    execute format('create table public.%I (id integer)', name);
  end loop;
end
$tables$;

grant all on all tables in schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
