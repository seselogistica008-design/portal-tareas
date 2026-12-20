-- Run ONLY in PostgreSQL disposable task_perf_test after actual functions
-- have been extracted from supabase/schema.sql. No real identities or data.
\set ON_ERROR_STOP on
begin;
set local role authenticated;

do $matrix$
declare
  actor record;
  dep text;
  ghost uuid := md5('synthetic-unknown-person')::uuid;
  inactive_id uuid := md5('synthetic-person-7')::uuid;
  cross_id uuid := md5('synthetic-person-5')::uuid;
  expected boolean;
  actual boolean;
  count_actors int := 0;
begin
  if current_database() <> 'task_perf_test' then
    raise exception 'Refusing to run outside disposable fixture';
  end if;
  for actor in
    select id, name, role, department, active, is_super_admin
    from public.profiles order by name
  loop
    count_actors := count_actors + 1;
    perform set_config('request.jwt.claim.sub',actor.id::text,true);

    if public.is_active() is distinct from actor.active
      or public.is_admin() is distinct from (actor.active and actor.role = 'admin')
      or public.is_area_admin() is distinct from (actor.active and actor.role = 'admin' and not actor.is_super_admin)
      or public.is_super_admin() is distinct from (actor.active and actor.role = 'admin' and actor.is_super_admin)
      or public.is_it() is distinct from (actor.active and actor.department = 'it')
      or public.is_hr() is distinct from (actor.active and actor.department = 'hr')
      or public.is_cv_hr_admin() is distinct from (actor.active and actor.department = 'hr' and actor.role = 'admin' and not actor.is_super_admin)
      or public.is_cv_hr_viewer() is distinct from (actor.active and actor.department = 'hr' and actor.role in ('admin','member') and not actor.is_super_admin)
      or public.current_department() is distinct from (case when actor.active then actor.department else null end) then
      raise exception 'Role identity contract mismatch for %',actor.name;
    end if;

    foreach dep in array array['general','it','hr'] loop
      expected := actor.active and (
        dep='general' or (actor.role='admin' and actor.is_super_admin) or actor.department=dep);
      if public.can_view_library_department(dep) is distinct from expected then
        raise exception 'Library read %/% expected %',actor.name,dep,expected;
      end if;
      expected := actor.active and (
        (actor.role='admin' and actor.is_super_admin)
        or (dep<>'general' and actor.role='admin'
            and not actor.is_super_admin and actor.department=dep));
      if public.can_manage_library_department(dep) is distinct from expected then
        raise exception 'Library management %/% expected %',actor.name,dep,expected;
      end if;
      expected := actor.active and (
        (actor.role='admin' and actor.is_super_admin)
        or (actor.role='admin' and not actor.is_super_admin and actor.department=dep)
        or (actor.role='member' and actor.department=dep and dep<>'hr'));
      if public.can_create_task(dep, '{}'::uuid[]) is distinct from expected then
        raise exception 'Unassigned task create %/% expected %',actor.name,dep,expected;
      end if;
    end loop;

    expected := actor.active;
    if public.can_create_task(actor.department,array[actor.id]::uuid[]) is distinct from expected then
      raise exception 'Self assignment mismatch for %',actor.name;
    end if;
    if public.can_create_task(actor.department,array[ghost]::uuid[]) then
      raise exception 'Unknown assignee was accepted for %',actor.name;
    end if;
    if public.can_create_task(actor.department,array[inactive_id]::uuid[]) then
      raise exception 'Inactive assignee was accepted for %',actor.name;
    end if;
    if public.can_create_task(actor.department,array[actor.id,ghost]::uuid[]) then
      raise exception 'Partially unknown assignee set was accepted for %',actor.name;
    end if;
    if public.can_create_task('hr',array[cross_id]::uuid[]) is distinct from
        (actor.active and actor.role='admin' and actor.is_super_admin) then
      raise exception 'Cross-department create mismatch for %',actor.name;
    end if;

    if public.can_view_task_row_ids('general',array[actor.id]::uuid[],ghost) is distinct from actor.active then
      raise exception 'Assignee visibility mismatch for %',actor.name;
    end if;
    if public.can_view_task_row_ids('hr','{}'::uuid[],actor.id) is distinct from actor.active then
      raise exception 'Creator visibility mismatch for %',actor.name;
    end if;
    expected := actor.active and (
      (actor.role='admin') or (actor.role='member' and actor.department<>'hr'));
    if public.can_view_task_row_ids(actor.department,'{}'::uuid[],ghost) is distinct from expected then
      raise exception 'Unassigned same-department visibility mismatch for %',actor.name;
    end if;
    if not actor.active and (select count(*) from public.get_visible_task_profiles()) <> 0 then
      raise exception 'Inactive profile received visible task assignees: %',actor.name;
    end if;
  end loop;
  if count_actors <> 9 then raise exception 'Incomplete fixture, got % actors',count_actors; end if;

  foreach dep in array array['',ghost::text] loop
    perform set_config('request.jwt.claim.sub',dep,true);
    if public.is_active() or public.is_admin() or public.is_super_admin()
       or public.is_hr() or public.is_it() or public.is_cv_hr_admin()
       or public.is_cv_hr_viewer()
       or public.can_manage_library_department('general')
       or public.can_view_library_department('general')
       or public.can_create_task('general','{}'::uuid[])
       or public.can_view_task_row_ids('general','{}'::uuid[],ghost)
       or public.current_department() is not null
       or (select count(*) from public.get_visible_task_profiles()) <> 0 then
      raise exception 'Invalid or absent identity got unauthorized access';
    end if;
  end loop;
  raise notice 'Role matrix: 9 synthetic actors + missing/no session; all checks passed';
end
$matrix$;

-- Invoke sensitive mutators only where they must reject BEFORE any writes.
do $guard$
declare
  g uuid := md5('synthetic-library-general')::uuid;
  i uuid := md5('synthetic-library-it')::uuid;
  h uuid := md5('synthetic-library-hr')::uuid;
  response jsonb;
begin
  perform set_config('request.jwt.claim.sub',md5('synthetic-person-4')::uuid::text,true);
  begin
    perform public.admin_delete_user(md5('synthetic-person-5')::uuid);
    raise exception 'Unexpected deletion permission';
  exception when others then
    if sqlerrm <> 'Solo un administrador general puede eliminar usuarios.' then
      raise exception 'Wrong admin_delete_user denial: %',sqlerrm;
    end if;
  end;
  begin
    perform public.delete_library_document(g);
    raise exception 'Unexpected document deletion permission';
  exception when others then
    if sqlerrm <> 'No tienes permiso para eliminar este documento.' then
      raise exception 'Wrong library denial: %',sqlerrm;
    end if;
  end;

  perform set_config('request.jwt.claim.sub',md5('synthetic-person-2')::uuid::text,true);
  begin
    perform public.delete_library_document(g);
    raise exception 'Area admin deleted other department';
  exception when others then
    if sqlerrm <> 'No tienes permiso para eliminar este documento.' then
      raise exception 'Wrong cross-department denial: %',sqlerrm;
    end if;
  end;
  response := public.delete_library_document(i);
  if response <> jsonb_build_array('it/'||i::text||'/synthetic.pdf')
     or exists (select 1 from public.library_documents where id=i)
     or exists (select 1 from public.library_document_versions where document_id=i) then
    raise exception 'Authorized IT document deletion contract mismatch';
  end if;

  perform set_config('request.jwt.claim.sub',md5('synthetic-person-3')::uuid::text,true);
  response := public.delete_library_document(h);
  if response <> jsonb_build_array('hr/'||h::text||'/synthetic.pdf')
     or exists (select 1 from public.library_documents where id=h) then
    raise exception 'Authorized HR document deletion contract mismatch';
  end if;

  perform set_config('request.jwt.claim.sub',md5('synthetic-person-1')::uuid::text,true);
  begin
    perform public.admin_delete_user(md5('synthetic-person-1')::uuid);
    raise exception 'Self-deletion unexpectedly allowed';
  exception when others then
    if sqlerrm <> 'No puedes eliminar tu propia cuenta.' then
      raise exception 'Wrong admin self-deletion denial: %',sqlerrm;
    end if;
  end;
  response := public.delete_library_document(g);
  if response <> jsonb_build_array('general/'||g::text||'/synthetic.pdf')
     or exists (select 1 from public.library_documents where id=g) then
    raise exception 'Authorized superadmin document deletion contract mismatch';
  end if;

  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.delete_library_document(g);
    raise exception 'No-session deletion unexpectedly allowed';
  exception when others then
    if sqlerrm <> 'No hay una sesión activa.' then
      raise exception 'Wrong anonymous denial: %',sqlerrm;
    end if;
  end;
  raise notice 'Mutation guards and synthetic authorized library deletes passed';
end
$guard$;

-- Revert all synthetic mutations, including permitted deletes.
rollback;
