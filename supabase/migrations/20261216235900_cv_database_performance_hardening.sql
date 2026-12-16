-- CV module: cover remaining foreign keys and optimize the filter INSERT RLS policy.
-- Existing records are preserved; all changes are additive and safe to re-run.

create index if not exists cv_candidate_merges_merged_by_idx
  on public.cv_candidate_merges(merged_by)
  where merged_by is not null;
create index if not exists cv_conversations_created_by_idx
  on public.cv_conversations(created_by)
  where created_by is not null;
create index if not exists cv_documents_replaces_document_idx
  on public.cv_documents(replaces_document_id)
  where replaces_document_id is not null;
create index if not exists cv_documents_uploaded_by_idx
  on public.cv_documents(uploaded_by)
  where uploaded_by is not null;
create index if not exists hr_candidate_changes_changed_by_idx
  on public.hr_candidate_changes(changed_by)
  where changed_by is not null;
create index if not exists hr_candidates_created_by_idx
  on public.hr_candidates(created_by)
  where created_by is not null;
create index if not exists hr_cv_filters_created_by_idx
  on public.hr_cv_filters(created_by)
  where created_by is not null;

drop policy if exists "hr_cv_filters_insert_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_insert_hr"
  on public.hr_cv_filters
  for insert
  to authenticated
  with check (
    (select public.is_cv_hr_viewer())
    and (created_by is null or created_by = (select auth.uid()))
  );

comment on index public.cv_candidate_merges_merged_by_idx is 'Covers cv_candidate_merges.merged_by foreign key.';
comment on index public.cv_conversations_created_by_idx is 'Covers cv_conversations.created_by foreign key.';
comment on index public.cv_documents_replaces_document_idx is 'Covers cv_documents.replaces_document_id foreign key.';
comment on index public.cv_documents_uploaded_by_idx is 'Covers cv_documents.uploaded_by foreign key.';
comment on index public.hr_candidate_changes_changed_by_idx is 'Covers hr_candidate_changes.changed_by foreign key.';
comment on index public.hr_candidates_created_by_idx is 'Covers hr_candidates.created_by foreign key.';
comment on index public.hr_cv_filters_created_by_idx is 'Covers hr_cv_filters.created_by foreign key.';
