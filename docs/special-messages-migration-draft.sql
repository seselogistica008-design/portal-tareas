-- REVIEW DRAFT ONLY. Not applied to production. Review against live catalog,
-- create an ordered operational migration under the repository's policy,
-- verify in isolation and obtain deployment authorization. Never run schema.sql wholesale.

-- Special messages: isolated read-only foundation.
-- No pair is seeded. Only a separately reviewed privileged operation may
-- configure the pair and enable it. The future write API must validate
-- actor, state transitions, attachment contents, and schedule atomically.
-- ============================================================

create table if not exists public.special_message_pair (
  singleton boolean primary key default true check (singleton),
  sender_id uuid not null references public.profiles(id) on delete restrict,
  recipient_id uuid not null references public.profiles(id) on delete restrict,
  enabled boolean not null default false,
  unique (sender_id, recipient_id),
  check (sender_id <> recipient_id)
);

create table if not exists public.special_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  state text not null default 'draft' check (state in ('draft', 'published', 'cancelled')),
  deliver_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  foreign key (sender_id, recipient_id) references public.special_message_pair(sender_id, recipient_id) on delete restrict,
  check (state <> 'published' or published_at is not null)
);

create index if not exists special_messages_recipient_delivery_idx
  on public.special_messages (recipient_id, deliver_at desc, id)
  where state = 'published';
create index if not exists special_messages_sender_created_idx
  on public.special_messages (sender_id, created_at desc, id);

create table if not exists public.special_message_images (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.special_messages(id) on delete cascade,
  slot smallint not null check (slot between 1 and 6),
  storage_path text not null unique,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, slot),
  check (storage_path = message_id::text || '/' || id::text)
);

-- Local dismissal belongs to the recipient; it is not a response or a
-- sender-visible read receipt. History remains available after dismissal.
create table if not exists public.special_message_dismissals (
  message_id uuid primary key references public.special_messages(id) on delete cascade,
  dismissed_at timestamptz not null default now()
);

alter table public.special_message_pair enable row level security;
alter table public.special_messages enable row level security;
alter table public.special_message_images enable row level security;
alter table public.special_message_dismissals enable row level security;

revoke all on public.special_message_pair, public.special_messages,
  public.special_message_images, public.special_message_dismissals from public, anon, authenticated;
grant select on public.special_message_pair, public.special_messages,
  public.special_message_images, public.special_message_dismissals to authenticated;
grant select, insert, update, delete on public.special_message_pair, public.special_messages,
  public.special_message_images, public.special_message_dismissals to service_role;

drop policy if exists special_message_pair_read on public.special_message_pair;
create policy special_message_pair_read on public.special_message_pair
  for select to authenticated using (
    enabled and (select public.is_active())
    and (select auth.uid()) in (sender_id, recipient_id)
  );

drop policy if exists special_messages_read on public.special_messages;
create policy special_messages_read on public.special_messages
  for select to authenticated using (
    (select public.is_active())
    and exists (
      select 1 from public.special_message_pair p
      where p.enabled and p.sender_id = special_messages.sender_id
        and p.recipient_id = special_messages.recipient_id
    )
    and (
      sender_id = (select auth.uid())
      or (recipient_id = (select auth.uid()) and state = 'published'
        and published_at <= now() and deliver_at <= now())
    )
  );

-- Parent visibility is evaluated with the caller's RLS permissions.
drop policy if exists special_message_images_read on public.special_message_images;
create policy special_message_images_read on public.special_message_images
  for select to authenticated using (
    exists (select 1 from public.special_messages m where m.id = message_id)
  );

drop policy if exists special_message_dismissals_read on public.special_message_dismissals;
create policy special_message_dismissals_read on public.special_message_dismissals
  for select to authenticated using (
    exists (
      select 1 from public.special_messages m
      where m.id = message_id and m.recipient_id = (select auth.uid())
        and m.state = 'published' and m.published_at <= now() and m.deliver_at <= now()
    )
  );

-- Private bucket: no client upload, update or delete policies yet.
-- Exact object names correspond to visible image metadata, never merely
-- to a folder or to membership in another private module.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('special-message-images', 'special-message-images', false, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

-- Fail closed if a pre-existing bucket has unexpected access or limits.
do $$
begin
  if not exists (select 1 from storage.buckets b where b.id='special-message-images'
      and b.public=false and b.file_size_limit=5242880
      and b.allowed_mime_types @> array['image/jpeg','image/png','image/webp']::text[]
      and b.allowed_mime_types <@ array['image/jpeg','image/png','image/webp']::text[]) then
    raise exception 'unsafe_special_message_bucket';
  end if;
end;
$$;

drop policy if exists special_message_objects_read on storage.objects;
create policy special_message_objects_read on storage.objects
  for select to authenticated using (
    bucket_id = 'special-message-images'
    and exists (
      select 1 from public.special_message_images i
      where i.storage_path = storage.objects.name
    )
  );

-- Write API for the configured pair. No account IDs in source control.
create table if not exists public.special_message_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  popup_enabled boolean not null default true
);
alter table public.special_message_preferences enable row level security;
revoke all on public.special_message_preferences from public, anon, authenticated;
grant select on public.special_message_preferences to authenticated;
grant select, insert, update, delete on public.special_message_preferences to service_role;
drop policy if exists special_message_preferences_read on public.special_message_preferences;
create policy special_message_preferences_read on public.special_message_preferences
  for select to authenticated using (
    user_id = (select auth.uid()) and (select public.is_active())
    and exists (select 1 from public.special_message_pair p where p.recipient_id = user_id)
  );

create or replace function public.special_message_mutate(
  p_action text,
  p_message_id uuid default null,
  p_title text default null,
  p_body text default null,
  p_deliver_at timestamptz default null,
  p_slot smallint default null,
  p_popup_enabled boolean default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_pair public.special_message_pair%rowtype;
  v_message public.special_messages%rowtype;
  v_image_id uuid;
  v_path text;
  v_now timestamptz;
begin
  if v_actor is null or not public.is_active() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_pair from public.special_message_pair
    where singleton and enabled and v_actor in (sender_id, recipient_id) for share;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;

  if p_action = 'preference' then
    if v_actor <> v_pair.recipient_id or p_popup_enabled is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    insert into public.special_message_preferences(user_id,popup_enabled)
      values(v_actor,p_popup_enabled)
      on conflict(user_id) do update set popup_enabled = excluded.popup_enabled;
    return jsonb_build_object('ok',true);
  end if;
  if p_action = 'create' then
    if v_actor <> v_pair.sender_id then raise exception 'forbidden' using errcode = '42501'; end if;
    insert into public.special_messages(sender_id,recipient_id,title,body,deliver_at)
      values(v_pair.sender_id,v_pair.recipient_id,btrim(p_title),btrim(p_body),coalesce(p_deliver_at,clock_timestamp()))
      returning * into v_message;
    return jsonb_build_object('id',v_message.id);
  end if;

  select * into v_message from public.special_messages
    where id = p_message_id and sender_id = v_pair.sender_id and recipient_id = v_pair.recipient_id
    for update;
  if not found then raise exception 'not_found' using errcode = '42501'; end if;
  v_now := clock_timestamp();
  if p_action = 'dismiss' then
    if v_actor <> v_pair.recipient_id or v_message.state <> 'published'
        or v_message.deliver_at > v_now or v_message.published_at > v_now then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    insert into public.special_message_dismissals(message_id) values(v_message.id)
      on conflict(message_id) do nothing;
    return jsonb_build_object('ok',true);
  end if;
  if v_actor <> v_pair.sender_id then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_action = 'cancel' then
    if not (v_message.state = 'draft' or
      (v_message.state = 'published' and v_message.deliver_at > v_now)) then
      raise exception 'conflict' using errcode = '22023';
    end if;
    update public.special_messages set state = 'cancelled' where id = v_message.id;
    return jsonb_build_object('ok',true);
  end if;
  if p_action = 'edit' then
    if not (v_message.state = 'draft' or
      (v_message.state = 'published' and v_message.deliver_at > v_now)) then
      raise exception 'conflict' using errcode = '22023';
    end if;
    update public.special_messages set title = btrim(p_title), body = btrim(p_body),
      deliver_at = coalesce(p_deliver_at,v_now) where id = v_message.id;
    return jsonb_build_object('ok',true);
  end if;
  if v_message.state <> 'draft' then raise exception 'conflict' using errcode = '22023'; end if;
  if p_action = 'reserve_image' then
    if p_slot is null or p_slot not between 1 and 6 then
      raise exception 'invalid_slot' using errcode = '22023';
    end if;
    select id, storage_path into v_image_id,v_path from public.special_message_images
      where message_id=v_message.id and slot=p_slot;
    if not found then
      v_image_id := gen_random_uuid();
      v_path := v_message.id::text || '/' || v_image_id::text;
      insert into public.special_message_images(id,message_id,slot,storage_path)
        values(v_image_id,v_message.id,p_slot,v_path);
    end if;
    return jsonb_build_object('path',v_path);
  end if;
  if p_action = 'publish' then
    -- No partially uploaded gallery is delivered.
    if exists (select 1 from public.special_message_images i
      where i.message_id = v_message.id and (i.verified_at is null or not exists (
        select 1 from storage.objects o where o.bucket_id='special-message-images'
          and o.name=i.storage_path
      ))) then raise exception 'unverified_image' using errcode = '22023'; end if;
    update public.special_messages set state='published', published_at=v_now,
      deliver_at=greatest(deliver_at,v_now) where id=v_message.id;
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'invalid_action' using errcode = '22023';
end;
$$;
revoke all on function public.special_message_mutate(text,uuid,text,text,timestamptz,smallint,boolean) from public, anon;
grant execute on function public.special_message_mutate(text,uuid,text,text,timestamptz,smallint,boolean) to authenticated;

-- Only the trusted Edge Function can mark bytes checked. The row lock also
-- serializes this operation against reserve_image, cancel and publish.
create or replace function public.special_message_verify_images(
  p_actor uuid, p_message_id uuid, p_image_ids uuid[]
)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_message public.special_messages%rowtype;
  v_pair public.special_message_pair%rowtype;
  v_actual uuid[];
begin
  if current_user <> 'service_role' or p_actor is null or p_image_ids is null
     or cardinality(p_image_ids) > 6 then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_pair from public.special_message_pair p
    where p.singleton and p.enabled and p.sender_id=p_actor
      and exists(select 1 from public.profiles u where u.id=p_actor and u.active)
    for share;
  if not found then raise exception 'forbidden' using errcode='42501'; end if;
  select * into v_message from public.special_messages m
    where m.id=p_message_id and m.sender_id=v_pair.sender_id
      and m.recipient_id=v_pair.recipient_id and m.state='draft'
    for update;
  if not found then raise exception 'not_found' using errcode='42501'; end if;
  select coalesce(array_agg(i.id order by i.id),'{}'::uuid[]) into v_actual
    from public.special_message_images i where i.message_id=p_message_id;
  if v_actual is distinct from (select coalesce(array_agg(x order by x),'{}'::uuid[])
    from unnest(p_image_ids) x) then
    raise exception 'image_set_changed' using errcode='40001';
  end if;
  if exists(select 1 from public.special_message_images i where i.message_id=p_message_id
    and not exists(select 1 from storage.objects o where o.bucket_id='special-message-images' and o.name=i.storage_path)) then
    raise exception 'missing_image' using errcode='22023';
  end if;
  update public.special_message_images set verified_at=clock_timestamp() where message_id=p_message_id;
  return true;
end;
$$;
revoke all on function public.special_message_verify_images(uuid,uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.special_message_verify_images(uuid,uuid,uuid[]) to service_role;

-- Only the configured sender may upload a reserved slot while it is a draft.
-- No overwrite, no broad prefix grants, no client delete.
drop policy if exists special_message_objects_insert on storage.objects;
create policy special_message_objects_insert on storage.objects
  for insert to authenticated with check (
    bucket_id='special-message-images' and exists (
      select 1 from public.special_message_images i
      join public.special_messages m on m.id=i.message_id
      where i.storage_path=storage.objects.name and m.sender_id=(select auth.uid())
        and m.state='draft'
    )
  );

create or replace function public.special_message_pending()
returns setof public.special_messages
language sql stable security invoker set search_path = ''
as $$
  select m.* from public.special_messages m
  where m.recipient_id=(select auth.uid())
    and m.state='published' and m.published_at <= now() and m.deliver_at <= now()
    and coalesce((select popup_enabled from public.special_message_preferences
      where user_id=(select auth.uid())),true)
    and not exists (select 1 from public.special_message_dismissals d where d.message_id=m.id)
  order by m.deliver_at,m.id limit 1
$$;
revoke all on function public.special_message_pending() from public, anon;
grant execute on function public.special_message_pending() to authenticated;


-- ============================================================
