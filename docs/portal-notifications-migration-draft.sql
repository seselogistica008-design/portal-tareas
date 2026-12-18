-- REVIEW DRAFT ONLY. Not applied to production. Review against live catalog,
-- create an ordered operational migration under the repository's policy,
-- verify in isolation and obtain deployment authorization. Never run schema.sql wholesale.

-- Portal notification center. Separate events and per-viewer read receipts.
-- Existing task and private-space visibility is never expanded.
-- ============================================================
create table if not exists public.portal_notification_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('task_assigned','private_space_message')),
  task_id uuid references public.tasks(id) on delete cascade,
  entry_id uuid references public.private_space_entries(id) on delete cascade,
  assignee_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  check ((kind='task_assigned' and task_id is not null and assignee_id is not null and entry_id is null)
      or (kind='private_space_message' and entry_id is not null and task_id is null and assignee_id is null))
);
-- Actor is assigned only by the trusted trigger; historical events keep NULL.
alter table public.portal_notification_events
  add column if not exists actor_id uuid references public.profiles(id) on delete set null;
create index if not exists portal_notifications_created_idx on public.portal_notification_events(created_at desc,id);
create index if not exists portal_notifications_task_idx on public.portal_notification_events(task_id) where task_id is not null;
create index if not exists portal_notifications_entry_idx on public.portal_notification_events(entry_id) where entry_id is not null;
create index if not exists portal_notifications_assignee_idx on public.portal_notification_events(assignee_id,created_at desc) where assignee_id is not null;
create table if not exists public.portal_notification_receipts (
  event_id uuid not null references public.portal_notification_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key(event_id,user_id)
);
create index if not exists portal_notification_receipts_user_idx on public.portal_notification_receipts(user_id,event_id);
alter table public.portal_notification_events enable row level security;
alter table public.portal_notification_receipts enable row level security;
revoke all on public.portal_notification_events,public.portal_notification_receipts from public,anon,authenticated;
grant select on public.portal_notification_events,public.portal_notification_receipts to authenticated;
grant insert(event_id,user_id) on public.portal_notification_receipts to authenticated;
grant select,insert,update,delete on public.portal_notification_events,public.portal_notification_receipts to service_role;

drop policy if exists portal_notification_events_read on public.portal_notification_events;
create policy portal_notification_events_read on public.portal_notification_events
  for select to authenticated using (
    (select public.is_active()) and revoked_at is null and (
      (kind='task_assigned' and actor_id is distinct from (select auth.uid()) and exists (
        select 1 from public.tasks t
        where t.id=portal_notification_events.task_id
          and portal_notification_events.assignee_id=any(t.assignee_ids)
          and ((select public.is_super_admin())
            or ((select public.is_area_admin()) and t.department=(select public.current_department()))
            or portal_notification_events.assignee_id=(select auth.uid()))
      ))
      or (kind='private_space_message' and (select public.is_private_space_member())
        and exists (select 1 from public.private_space_entries e
          where e.id=portal_notification_events.entry_id and e.entry_type='mensaje' and e.author_id<>(select auth.uid())))
    )
  );

drop policy if exists portal_notification_receipts_read on public.portal_notification_receipts;
create policy portal_notification_receipts_read on public.portal_notification_receipts
  for select to authenticated using (user_id=(select auth.uid())
    and exists(select 1 from public.portal_notification_events e where e.id=event_id));
drop policy if exists portal_notification_receipts_insert on public.portal_notification_receipts;
create policy portal_notification_receipts_insert on public.portal_notification_receipts
  for insert to authenticated with check (user_id=(select auth.uid())
    and exists(select 1 from public.portal_notification_events e where e.id=event_id));

-- The task trigger runs after the existing assignee-normalization triggers.
-- It emits one event per newly assigned person; no historical backfill.
create or replace function public.portal_notify_task_assignment()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_previous uuid[] := '{}'::uuid[];
begin
  if tg_op='UPDATE' then
    v_previous := coalesce(old.assignee_ids,'{}'::uuid[]);
    if new.assignee_ids is not distinct from old.assignee_ids then return new; end if;
    -- A removed assignment must not reappear if the same person is assigned later.
    update public.portal_notification_events e set revoked_at=clock_timestamp()
    where e.kind='task_assigned' and e.task_id=new.id and e.revoked_at is null
      and not (e.assignee_id=any(coalesce(new.assignee_ids,'{}'::uuid[])));
  end if;
  insert into public.portal_notification_events(kind,task_id,assignee_id,actor_id)
  select 'task_assigned',new.id,a.uid,auth.uid()
  from (select distinct unnest(coalesce(new.assignee_ids,'{}'::uuid[])) uid) a
  join public.profiles p on p.id=a.uid and p.active
  where not (a.uid=any(v_previous));
  return new;
end;
$$;
revoke all on function public.portal_notify_task_assignment() from public,anon,authenticated;
drop trigger if exists portal_notify_task_assignment on public.tasks;
create trigger portal_notify_task_assignment after insert or update on public.tasks
  for each row execute function public.portal_notify_task_assignment();

create or replace function public.portal_notify_private_message()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.entry_type='mensaje' then
    insert into public.portal_notification_events(kind,entry_id)
      values('private_space_message',new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.portal_notify_private_message() from public,anon,authenticated;
drop trigger if exists portal_notify_private_message on public.private_space_entries;
create trigger portal_notify_private_message after insert on public.private_space_entries
  for each row execute function public.portal_notify_private_message();

create or replace function public.portal_notification_unread()
returns bigint language sql stable security invoker set search_path=''
as $$
  select count(*) from public.portal_notification_events e
  where not exists(select 1 from public.portal_notification_receipts r
    where r.event_id=e.id and r.user_id=(select auth.uid()))
$$;
revoke all on function public.portal_notification_unread() from public,anon;
grant execute on function public.portal_notification_unread() to authenticated;

create or replace function public.portal_notifications_read_all()
returns void language sql security invoker set search_path=''
as $$
  insert into public.portal_notification_receipts(event_id,user_id)
  select e.id,(select auth.uid()) from public.portal_notification_events e
  where not exists(select 1 from public.portal_notification_receipts r
    where r.event_id=e.id and r.user_id=(select auth.uid()))
  on conflict(event_id,user_id) do nothing
$$;
revoke all on function public.portal_notifications_read_all() from public,anon;
grant execute on function public.portal_notifications_read_all() to authenticated;
