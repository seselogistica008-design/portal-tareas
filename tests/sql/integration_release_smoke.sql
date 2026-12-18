-- Requires the disposable fixture and the three draft migrations, in order.
-- All IDs and content below are synthetic; transaction rolls back.
begin;
insert into public.profiles(id,name,department,role,is_super_admin,private_member) values
 ('00000000-0000-0000-0000-000000000001','Sender','it','admin',true,true),
 ('00000000-0000-0000-0000-000000000002','Recipient','hr','admin',false,true),
 ('00000000-0000-0000-0000-000000000003','Other admin','it','admin',false,false),
 ('00000000-0000-0000-0000-000000000004','Member','it','member',false,false);
insert into public.special_message_pair(sender_id,recipient_id,enabled)
 values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',true);
insert into public.special_messages(id,sender_id,recipient_id,title,body,state,deliver_at)
 values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Synthetic','Test','draft',now()+interval '1 day');
insert into public.special_message_images(id,message_id,slot,storage_path)
 values('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',1,'10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001');
insert into storage.objects(bucket_id,name) values('special-message-images','10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  if (select count(*) from public.special_messages)<>1 then raise exception 'sender access'; end if;
  begin
    perform public.special_message_mutate('publish','10000000-0000-0000-0000-000000000001');
    raise exception 'unverified image accepted';
  exception when invalid_parameter_value then null; end;
  if has_function_privilege(current_user,'public.special_message_verify_images(uuid,uuid,uuid[])','EXECUTE') then raise exception 'client can verify'; end if;
end$$;
reset role;
set local role service_role;
select public.special_message_verify_images('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',array['20000000-0000-0000-0000-000000000001'::uuid]);
reset role;
set local role authenticated;
select public.special_message_mutate('publish','10000000-0000-0000-0000-000000000001');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 if exists(select 1 from public.special_messages) or exists(select 1 from storage.objects) then raise exception 'early disclosure'; end if;
end$$;
reset role;
update public.special_messages set deliver_at=now()-interval '1 minute',published_at=now()-interval '1 minute';
set local role authenticated;
do $$begin
 if (select count(*) from public.special_message_pending())<>1 or (select count(*) from storage.objects)<>1 then raise exception 'recipient delivery'; end if;
end$$;
select public.special_message_mutate('dismiss','10000000-0000-0000-0000-000000000001');
do $$begin
 if exists(select 1 from public.special_message_pending()) or (select count(*) from public.special_messages)<>1 then raise exception 'dismissal erased history or popup remains'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
 if exists(select 1 from public.special_messages) or exists(select 1 from storage.objects) then raise exception 'unrelated admin disclosure'; end if;
end$$;
reset role;

-- The IT admin (003) makes the assignment; other permitted viewers still see it.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
insert into public.tasks(id,title,department,assignee_ids)
 values('30000000-0000-0000-0000-000000000001','Synthetic task','it',array['00000000-0000-0000-0000-000000000004'::uuid]);
insert into public.private_space_entries(id,entry_type,author_id)
 values('40000000-0000-0000-0000-000000000001','mensaje','00000000-0000-0000-0000-000000000001');
set local role authenticated;
do $$begin
  if public.portal_notification_unread()<>0 or exists(select 1 from public.portal_notification_events) then raise exception 'assigning area admin sees own event'; end if;
  perform public.portal_notifications_read_all();
  if exists(select 1 from public.portal_notification_receipts) then raise exception 'own event receipt'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin if public.portal_notification_unread()<>1 then raise exception 'general admin count for others assignment'; end if; end$$;
select public.portal_notifications_read_all();
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin if public.portal_notification_unread()<>1 then raise exception 'independent receipt'; end if; end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin if public.portal_notification_unread()<>1 then raise exception 'private recipient count'; end if; end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
update public.tasks set assignee_ids='{}' where id='30000000-0000-0000-0000-000000000001';
update public.tasks set assignee_ids=array['00000000-0000-0000-0000-000000000004'::uuid] where id='30000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin if public.portal_notification_unread()<>1 then raise exception 'stale event reappeared'; end if; end$$;
reset role;

-- General admin assigns both themself and a member. They see neither event;
-- the new member and authorized area administrator still receive theirs.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
insert into public.tasks(id,title,department,assignee_ids) values
 ('30000000-0000-0000-0000-000000000002','Multi','it',array['00000000-0000-0000-0000-000000000001'::uuid,'00000000-0000-0000-0000-000000000004'::uuid]);
set local role authenticated;
do $$begin
 if public.portal_notification_unread()<>0 or exists(select 1 from public.portal_notification_events where task_id='30000000-0000-0000-0000-000000000002') then raise exception 'general actor sees own assignment'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin
 if (select count(*) from public.portal_notification_events where task_id='30000000-0000-0000-0000-000000000002')<>1 or public.portal_notification_unread()<>2 then raise exception 'member did not receive other assignment'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
 if (select count(*) from public.portal_notification_events where task_id='30000000-0000-0000-0000-000000000002')<>2 then raise exception 'area admin cannot observe other actor'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 if exists(select 1 from public.portal_notification_events where task_id='30000000-0000-0000-0000-000000000002') or public.portal_notification_unread()<>1 then raise exception 'unrelated area or private message regression'; end if;
end$$;
reset role;
-- Member self-assignment hides only from the member; administrators retain current scope.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
insert into public.tasks(id,title,department,assignee_ids) values
 ('30000000-0000-0000-0000-000000000003','Self','it',array['00000000-0000-0000-0000-000000000004'::uuid]);
update public.tasks set title='Edit only' where id='30000000-0000-0000-0000-000000000003';
set local role authenticated;
do $$begin
 if exists(select 1 from public.portal_notification_events where task_id='30000000-0000-0000-0000-000000000003') then raise exception 'member self-assignment visible'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
 if (select count(*) from public.portal_notification_events where task_id='30000000-0000-0000-0000-000000000003')<>1 then raise exception 'other actor event missing or duplicate'; end if;
end$$;
reset role;
-- Previously stored events have unknown actor, not guessed from task creator.
select set_config('request.jwt.claim.sub','',true);
insert into public.tasks(id,title,department,assignee_ids) values
 ('30000000-0000-0000-0000-000000000004','Legacy','it',array['00000000-0000-0000-0000-000000000004'::uuid]);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin
 if (select count(*) from public.portal_notification_events where task_id='30000000-0000-0000-0000-000000000004' and actor_id is null)<>1 then raise exception 'legacy unknown actor lost'; end if;
end$$;
reset role;

do $$begin
 if has_function_privilege('authenticated','public.complete_cv_with_initial_chat(uuid,uuid,uuid,text,jsonb,text)','EXECUTE') then raise exception 'client CV completion access'; end if;
 if has_function_privilege('anon','public.special_message_mutate(text,uuid,text,text,timestamptz,smallint,boolean)','EXECUTE') then raise exception 'anonymous mutation access'; end if;
end$$;

-- Test the real completion RPC against a synthetic second attempt.
-- The fixture lacks the production hash-reservation trigger: this validates
-- the completion contract, not the full live concurrency/reservation path.
insert into public.hr_candidates(id,current_document_id)
 values('50000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001');
insert into public.cv_documents(id,candidate_id,status,attempt_id,attempts,original_file_name)
 values('60000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','processing','70000000-0000-0000-0000-000000000001',2,'synthetic.pdf');
set local role service_role;
do $test$
declare
  v_payload jsonb := jsonb_build_object(
    'status','completed','file_sha256',repeat('a',64),'prompt_version','cv-narrative-v1',
    'analysis_status','partial','candidate_name','Synthetic Candidate','summary','Synthetic summary',
    'experience','[]'::jsonb,'education','[]'::jsonb,'skills','{}'::jsonb,'additional','{}'::jsonb,
    'model','synthetic-model','tokens_in',10,'tokens_out',20,
    'analysis_profile',jsonb_build_object('schema_version','cv-profile-v2','summary','Synthetic summary'));
  v_prompt text := 'Analiza la información de este CV y genera un resumen ejecutivo profesional para Recursos Humanos de entre 150 y 250 palabras. Utiliza exclusivamente la información proporcionada. No inventes experiencia, habilidades ni logros. Distingue los datos documentados de aquellos que necesitan confirmación. Redacta el resultado de manera natural, objetiva y profesional, evitando repetir innecesariamente los datos.';
  v_id uuid;
begin
  begin
    perform public.complete_cv_with_initial_chat('60000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('a',64),v_payload || '{"analysis_status":"ok"}'::jsonb,v_prompt);
    raise exception 'invalid narrative status accepted';
  exception when invalid_parameter_value then null; end;
  v_id := public.complete_cv_with_initial_chat('60000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('a',64),v_payload,v_prompt);
  if not exists(select 1 from public.cv_documents where id='60000000-0000-0000-0000-000000000001' and status='completed' and analysis_status='partial' and summary='Synthetic summary') then
    raise exception 'CV summary was not saved';
  end if;
  if not exists(select 1 from public.cv_chat_turns where conversation_id=v_id and turn_number=1 and assistant_message='Synthetic summary') then
    raise exception 'atomic initial history missing';
  end if;
  begin
    perform public.complete_cv_with_initial_chat('60000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',repeat('a',64),v_payload,v_prompt);
    raise exception 'repeat completion accepted';
  exception when serialization_failure then null; end;
end;
$test$;
reset role;

rollback;
