-- Reviewed incremental SQL for deleting special details. Do not run schema.sql wholesale.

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
  -- Deletion is two-phase: stop delivery before touching Storage, and keep
  -- metadata until all files have actually been removed via the Storage API.
  if p_action = 'delete_prepare' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_message.id::text,112));
    update public.special_messages set state='cancelled' where id=v_message.id;
    return jsonb_build_object('ok',true,'paths',coalesce((
      select jsonb_agg(i.storage_path order by i.slot)
      from public.special_message_images i where i.message_id=v_message.id
    ),'[]'::jsonb));
  end if;
  if p_action = 'delete_finish' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_message.id::text,112));
    if v_message.state <> 'cancelled' or exists (
      select 1 from storage.objects o where o.bucket_id='special-message-images'
        and split_part(o.name,'/',1)=v_message.id::text
    ) then raise exception 'cleanup_pending' using errcode='22023'; end if;
    delete from public.special_messages where id=v_message.id;
    return jsonb_build_object('ok',true);
  end if;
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

-- Coordinate object insertion with deletion using a per-message transaction lock.
-- Invoker permissions preserve RLS, and only a visible reserved draft can lock.
create or replace function public.special_message_upload_allowed(p_path text)
returns boolean language plpgsql volatile security invoker set search_path=''
as $upload$
begin
  if not exists (
    select 1 from public.special_message_images i
    join public.special_messages m on m.id=i.message_id
    where i.storage_path=p_path and m.sender_id=(select auth.uid()) and m.state='draft'
  ) then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(split_part(p_path,'/',1),112));
  return exists (
    select 1 from public.special_message_images i
    join public.special_messages m on m.id=i.message_id
    where i.storage_path=p_path and m.sender_id=(select auth.uid()) and m.state='draft'
  );
end;
$upload$;
revoke all on function public.special_message_upload_allowed(text) from public,anon;
grant execute on function public.special_message_upload_allowed(text) to authenticated;
drop policy if exists special_message_objects_insert on storage.objects;
create policy special_message_objects_insert on storage.objects
  for insert to authenticated with check (
    bucket_id='special-message-images' and public.special_message_upload_allowed(storage.objects.name)
  );

-- Only the sender may remove a reserved photo after the detail was cancelled.
-- Storage API performs physical deletion; SQL never deletes storage.objects.
drop policy if exists special_message_objects_delete on storage.objects;
create policy special_message_objects_delete on storage.objects
  for delete to authenticated using (
    bucket_id='special-message-images' and exists (
      select 1 from public.special_message_images i
      join public.special_messages m on m.id=i.message_id
      where i.storage_path=storage.objects.name and m.sender_id=(select auth.uid())
        and m.state='cancelled'
    )
  );

