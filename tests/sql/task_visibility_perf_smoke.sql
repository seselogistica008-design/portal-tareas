-- Run after loading the three actual definitions from schema.sql.
do $$
declare actor uuid; expected uuid[]; actual uuid[];
begin
  if current_database() <> 'task_perf_test' then raise exception 'Wrong database'; end if;
  for actor in select id from public.profiles union all select null::uuid union all select gen_random_uuid() loop
    perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
    if exists(select 1 from public.tasks t
      where public.can_view_task(t.id) is distinct from public.legacy_can_view_task(t.id)
         or public.can_view_task(t.id) is distinct from public.can_view_task_row_ids(t.department,t.assignee_ids,t.created_by))
      then raise exception 'Task visibility changed'; end if;
    if public.can_view_task(gen_random_uuid()) then raise exception 'Missing task visible'; end if;
    select coalesce(array_agg(distinct p.id order by p.id),'{}') into expected
      from public.tasks t join public.profiles p on p.id=any(t.assignee_ids)
      where p.active and public.is_active() and public.legacy_can_view_task(t.id);
    select coalesce(array_agg(p.id order by p.id),'{}') into actual
      from public.get_visible_task_profiles() p;
    if actual is distinct from expected then raise exception 'Visible task profiles changed'; end if;
  end loop;
end $$;
