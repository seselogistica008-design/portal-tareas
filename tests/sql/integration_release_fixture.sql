-- Local disposable PostgreSQL only. Never run against Supabase production.
-- Minimal synthetic dependencies for the three migration drafts, not a replica
-- of the full portal schema or Supabase Storage API.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema storage;
grant usage on schema public,auth,storage to anon,authenticated,service_role;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.profiles(id uuid primary key,name text,active boolean not null default true,
 department text not null,role text not null,is_super_admin boolean not null default false, private_member boolean not null default false);
create function public.is_active() returns boolean language sql stable as $$select coalesce((select active from public.profiles where id=auth.uid()),false)$$;
create function public.is_super_admin() returns boolean language sql stable as $$select coalesce((select is_super_admin from public.profiles where id=auth.uid()),false)$$;
create function public.is_area_admin() returns boolean language sql stable as $$select coalesce((select role='admin' and not is_super_admin from public.profiles where id=auth.uid()),false)$$;
create function public.current_department() returns text language sql stable as $$select department from public.profiles where id=auth.uid()$$;
create function public.is_private_space_member() returns boolean language sql stable as $$select coalesce((select private_member and active from public.profiles where id=auth.uid()),false)$$;
create table public.tasks(id uuid primary key, title text, department text not null, assignee_ids uuid[] not null default '{}');
create table public.private_space_entries(id uuid primary key,entry_type text not null,author_id uuid not null references public.profiles);
alter table public.tasks enable row level security;
create policy fixture_task_read on public.tasks for select to authenticated using (public.is_active() and (public.is_super_admin() or (public.is_area_admin() and department=public.current_department()) or auth.uid()=any(assignee_ids)));
alter table public.private_space_entries enable row level security;
create policy fixture_private_read on public.private_space_entries for select to authenticated using (public.is_private_space_member());
grant select on public.profiles,public.tasks,public.private_space_entries to authenticated;
grant select on public.profiles to service_role;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets,name text,unique(bucket_id,name));
alter table storage.objects enable row level security;
grant select,insert,delete on storage.objects to authenticated;
grant all on storage.objects,storage.buckets to service_role;

create table public.hr_candidates(id uuid primary key,merged_into_candidate_id uuid,current_document_id uuid);
create table public.cv_documents(id uuid primary key,candidate_id uuid references public.hr_candidates,status text,attempt_id uuid,error_code text,replaces_document_id uuid,attempts int,original_file_name text,
 candidate_name text check(char_length(candidate_name)<=160),summary text,experience jsonb,education jsonb,skills jsonb,additional jsonb,model text,prompt_version text,tokens_in int,tokens_out int,analysis_status text,analysis_profile jsonb,file_sha256 text,processed_at timestamptz);
create table public.cv_conversations(id uuid primary key default gen_random_uuid(),document_id uuid unique references public.cv_documents,candidate_id uuid references public.hr_candidates,source_document_name text,created_by uuid references public.profiles,last_turn int);
create table public.cv_chat_turns(conversation_id uuid references public.cv_conversations,turn_number int,user_message text,assistant_message text,model text,tokens_in int,tokens_out int,unique(conversation_id,turn_number));
grant select,insert,update,delete on public.hr_candidates,public.cv_documents,public.cv_conversations,public.cv_chat_turns to service_role;
