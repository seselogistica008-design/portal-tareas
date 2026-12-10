-- ============================================================
-- 60_regresion.sql
-- Comentarios, historial, adjuntos y Storage simulado.
-- Las políticas exigen user_id/uploaded_by = auth.uid().
-- ============================================================

\set ON_ERROR_STOP on

-- Barrera de seguridad: solo portal_test por TCP local.
do $$
begin
  if current_database() <> 'portal_test' then
    raise exception 'Guard: este script solo se ejecuta sobre portal_test (actual: %).', current_database();
  end if;

  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: se exige conexión TCP local 127.0.0.1 (actual: %).', coalesce(host(inet_client_addr()), 'socket');
  end if;
end $$;

\echo 'COM-01..03: comentarios visibles'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
insert into public.comments (task_id, user_id, body)
values ('aaaaaaaa-0000-4000-8000-000000000001', auth.uid(), 'comentario MGEN')
returning id, user_id;
reset role;

select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
insert into public.comments (task_id, user_id, body)
values ('aaaaaaaa-0000-4000-8000-000000000004', auth.uid(), 'comentario MIT')
returning id, user_id;
reset role;

select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ begin
  if (select count(*) from public.comments
       where task_id='aaaaaaaa-0000-4000-8000-000000000004') <> 1 then
    raise exception 'COM-02: AIT no ve el comentario';
  end if;
end $$;
reset role;

select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ begin
  if (select count(*) from public.comments
       where task_id='aaaaaaaa-0000-4000-8000-000000000004') <> 0 then
    raise exception 'COM-03: MGEN ve comentarios de IT';
  end if;
end $$;
rollback;

\echo 'COM-04: comentario en tarea invisible (42501)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ begin
  begin
    insert into public.comments (task_id, user_id, body)
    values ('aaaaaaaa-0000-4000-8000-000000000004', auth.uid(), 'x');
    raise exception 'COM-04: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'HIS-01..03: historial'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
insert into public.tasks (title, department)
values ('T11-history','general');
update public.tasks set status='doing' where title='T11-history';
do $$ begin
  if (select count(*) from public.task_history h
        join public.tasks t on t.id=h.task_id
       where t.title='T11-history' and h.action='created') <> 1 then
    raise exception 'HIS-01: falta created';
  end if;
  if (select count(*) from public.task_history h
        join public.tasks t on t.id=h.task_id
       where t.title='T11-history' and h.action='status') <> 1 then
    raise exception 'HIS-02: falta status';
  end if;
end $$;
reset role;

select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
do $$ begin
  if (select count(*) from public.task_history h
        join public.tasks t on t.id=h.task_id
       where t.title='T11-history') <> 0 then
    raise exception 'HIS-03: MIT ve historial ajeno';
  end if;
end $$;
rollback;

\echo 'ATT-01..03: adjuntos'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
insert into public.task_attachments
  (task_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
values ('aaaaaaaa-0000-4000-8000-000000000001',
        'aaaaaaaa-0000-4000-8000-000000000001/a.pdf',
        'a.pdf','application/pdf',10, auth.uid())
returning id, uploaded_by;
reset role;

select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
insert into public.task_attachments
  (task_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
values ('aaaaaaaa-0000-4000-8000-000000000004',
        'aaaaaaaa-0000-4000-8000-000000000004/b.pdf',
        'b.pdf','application/pdf',10, auth.uid())
returning id, uploaded_by;
reset role;

select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ begin
  if (select count(*) from public.task_attachments
       where task_id='aaaaaaaa-0000-4000-8000-000000000004') <> 1 then
    raise exception 'ATT-02: AIT no ve el adjunto';
  end if;
end $$;
reset role;

select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ begin
  if (select count(*) from public.task_attachments
       where task_id='aaaaaaaa-0000-4000-8000-000000000004') <> 0 then
    raise exception 'ATT-03: MGEN ve adjuntos de IT';
  end if;
end $$;
rollback;

\echo 'ATT-04: adjunto en tarea invisible (42501)'
begin;
select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
do $$ begin
  begin
    insert into public.task_attachments
      (task_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
    values ('aaaaaaaa-0000-4000-8000-000000000001',
            'aaaaaaaa-0000-4000-8000-000000000001/c.pdf',
            'c.pdf','application/pdf',10, auth.uid());
    raise exception 'ATT-04: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'STO-01: Storage simulado permite subir a tarea visible'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
insert into storage.objects (bucket_id, name, owner)
values ('task-attachments','aaaaaaaa-0000-4000-8000-000000000001/x.pdf', auth.uid())
returning id, name;
rollback;

\echo 'STO-02: Storage simulado deniega tarea invisible (42501)'
begin;
select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
do $$ begin
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('task-attachments','aaaaaaaa-0000-4000-8000-000000000001/y.pdf', auth.uid());
    raise exception 'STO-02: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
