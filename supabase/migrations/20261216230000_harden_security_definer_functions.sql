-- Harden SECURITY DEFINER helpers and scope Storage path existence checks.
-- The SECURITY DEFINER functions remain callable where the portal's RLS policies
-- or authenticated RPC flows require them. Their search_path is pinned empty.

alter function public.admin_delete_user(uuid) set search_path = '';
alter function public.can_create_task(text, uuid) set search_path = '';
alter function public.can_create_task(text, uuid[]) set search_path = '';
alter function public.can_view_task(uuid) set search_path = '';
alter function public.current_department() set search_path = '';
alter function public.is_active() set search_path = '';
alter function public.is_admin() set search_path = '';
alter function public.is_area_admin() set search_path = '';
alter function public.is_hr() set search_path = '';
alter function public.is_it() set search_path = '';
alter function public.is_super_admin() set search_path = '';

-- The single-assignee overload is obsolete: current task creation and RLS
-- use can_create_task(text, uuid[]). Do not expose the unused RPC overload.
revoke execute on function public.can_create_task(text, uuid) from authenticated;

-- This helper is called by Storage RLS. Scope its existence check to a
-- document in a department the current user is authorized to manage, so it
-- cannot be used as a cross-department storage-path existence oracle.
create or replace function public.library_version_exists(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.library_document_versions v
    join public.library_documents d on d.id = v.document_id
    where v.storage_path = p_storage_path
      and d.id::text = split_part(p_storage_path, '/', 2)
      and d.department = split_part(p_storage_path, '/', 1)
      and public.can_manage_library_department(d.department)
  );
$$;
