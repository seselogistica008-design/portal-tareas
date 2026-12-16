-- ============================================================
-- 84_cv_database_performance.sql
-- Local PostgreSQL only; run after schema.sql and migrations.
-- ============================================================

\\set ON_ERROR_STOP on

do $$
begin
  if current_database() <> 'portal_test' then
    raise exception 'Guard: this script only runs against portal_test (current: %).', current_database();
  end if;
  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: TCP connection to 127.0.0.1 is required.';
  end if;
end $$;

begin;

\\echo 'CV-PERF-01: all seven foreign keys have covering indexes'
do $$
declare
  v_missing text[];
begin
  select array_agg(x.label order by x.label)
    into v_missing
    from (values
      ('cv_candidate_merges.merged_by'),
      ('cv_conversations.created_by'),
      ('cv_documents.replaces_document_id'),
      ('cv_documents.uploaded_by'),
      ('hr_candidate_changes.changed_by'),
      ('hr_candidates.created_by'),
      ('hr_cv_filters.created_by')
    ) as x(label)
   where not exists (
     select 1
       from pg_index i
       join pg_class t on t.oid = i.indrelid
       join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and t.relname = split_part(x.label, '.', 1)
        and i.indisvalid
        and pg_get_indexdef(i.indexrelid) ilike
            '%(' || split_part(x.label, '.', 2) || '%'
   );
  if v_missing is not null then
    raise exception 'CV-PERF-01: missing indexes: %', array_to_string(v_missing, ', ');
  end if;
end $$;

\\echo 'CV-PERF-02: filter INSERT policy wraps stable auth checks in SELECT'
do $$
declare
  v_check text;
begin
  select with_check into v_check
    from pg_policies
   where schemaname = 'public'
     and tablename = 'hr_cv_filters'
     and policyname = 'hr_cv_filters_insert_hr';
  if v_check is null
     or position('SELECT public.is_cv_hr_viewer()' in v_check) = 0
     or position('SELECT auth.uid()' in v_check) = 0 then
    raise exception 'CV-PERF-02: hr_cv_filters_insert_hr does not use init-plan wrappers: %', v_check;
  end if;
end $$;

rollback;
