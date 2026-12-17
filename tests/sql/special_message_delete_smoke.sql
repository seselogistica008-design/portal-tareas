-- Disposable PostgreSQL fixture ONLY. DELETE storage.objects here simulates
-- metadata changes made by Storage API; never do this to real Supabase Storage.
begin;
insert into public.profiles(id,name,department,role,is_super_admin,private_member) values
 ('00000000-0000-0000-0000-000000000001','Sender','it','admin',true,true),
 ('00000000-0000-0000-0000-000000000002','Recipient','hr','admin',false,true),
 ('00000000-0000-0000-0000-000000000003','Other admin','it','admin',true,false);
insert into public.special_message_pair(sender_id,recipient_id,enabled)
 values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',true);
insert into public.special_messages(id,sender_id,recipient_id,title,body,state,deliver_at,published_at) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Synthetic','Test','published',now()-interval '1 minute',now()-interval '1 minute'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Draft','Test','draft',now(),null);
insert into public.special_message_images(id,message_id,slot,storage_path) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',1,'10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',1,'10000000-0000-0000-0000-000000000002/20000000-0000-0000-0000-000000000002');
insert into storage.objects(bucket_id,name) values('special-message-images','10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  if (select count(*) from public.special_messages)<>1 then raise exception 'recipient visibility'; end if;
  begin
    perform public.special_message_mutate('delete_prepare','10000000-0000-0000-0000-000000000001');
    raise exception 'recipient allowed deletion';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
  begin
    perform public.special_message_mutate('delete_prepare','10000000-0000-0000-0000-000000000001');
    raise exception 'unrelated admin allowed deletion';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare n int; begin
  delete from storage.objects where bucket_id='special-message-images'; get diagnostics n=row_count;
  if n<>0 then raise exception 'published photo deleted prematurely'; end if;
  if not public.special_message_upload_allowed('10000000-0000-0000-0000-000000000002/20000000-0000-0000-0000-000000000002') then raise exception 'draft upload blocked'; end if;
  perform public.special_message_mutate('delete_prepare','10000000-0000-0000-0000-000000000001');
  begin
    perform public.special_message_mutate('delete_finish','10000000-0000-0000-0000-000000000001');
    raise exception 'metadata deleted while photo still exists';
  exception when invalid_parameter_value then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  if exists(select 1 from public.special_messages) or exists(select 1 from storage.objects) then raise exception 'recipient still sees removed detail'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
delete from storage.objects where bucket_id='special-message-images' and name='10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001';
select public.special_message_mutate('delete_finish','10000000-0000-0000-0000-000000000001');
select public.special_message_mutate('delete_prepare','10000000-0000-0000-0000-000000000002');
do $$begin
 if public.special_message_upload_allowed('10000000-0000-0000-0000-000000000002/20000000-0000-0000-0000-000000000002') then raise exception 'cancelled upload allowed'; end if;
end$$;
select public.special_message_mutate('delete_finish','10000000-0000-0000-0000-000000000002');
reset role;
do $$begin
  if exists(select 1 from public.special_messages) or exists(select 1 from public.special_message_images) or exists(select 1 from storage.objects where bucket_id='special-message-images') then raise exception 'remaining records'; end if;
end$$;
rollback;
