-- Run only after inventory_fixture.sql and the inventory reference block.
begin;
insert into public.inventory_people(id,display_name) values ('10000000-0000-4000-8000-000000000001','Synthetic');
insert into public.inventory_locations(id,name) values ('20000000-0000-4000-8000-000000000001','Synthetic');
insert into public.inventory_assets(id,category_code,operational_state) values
 ('30000000-0000-4000-8000-000000000001','scanner','operational'),
 ('30000000-0000-4000-8000-000000000002','battery','operational'),
 ('30000000-0000-4000-8000-000000000003','scanner','operational');
insert into public.inventory_products(id,category_code,label) values ('40000000-0000-4000-8000-000000000001','accessory','Synthetic');
insert into public.inventory_stock(id,product_id,location_id,quantity) values
 ('50000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',2);
set local role authenticated;
do $$
declare n int; i int; expected int; t text; rows_seen bigint;
begin
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    expected:=case when i in (1,3,5) then 3 else 0 end;
    select count(*) into n from public.inventory_assets;
    if n<>expected then raise exception 'asset RLS failure for profile %',i; end if;
    foreach t in array array['inventory_categories','inventory_locations','inventory_people','inventory_products','inventory_stock'] loop
      execute format('select count(*) from public.%I',t) into rows_seen;
      if (expected=0 and rows_seen<>0) or (expected>0 and rows_seen=0) then raise exception 'RLS failure on % for profile %',t,i; end if;
    end loop;
    if i not in (1,3,5) then
      begin
        perform public.inventory_operation(gen_random_uuid(),'assign','30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
        raise exception 'unauthorized RPC accepted';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    update public.inventory_stock set quantity=999;
    raise exception 'direct write accepted';
  exception when insufficient_privilege then null; end;
end;
$$;
do $$
declare a uuid; b uuid; c uuid; r uuid; req uuid:=gen_random_uuid();
  scanner constant uuid:='30000000-0000-4000-8000-000000000001';
  battery constant uuid:='30000000-0000-4000-8000-000000000002';
  scanner2 constant uuid:='30000000-0000-4000-8000-000000000003';
  person constant uuid:='10000000-0000-4000-8000-000000000001';
  stock constant uuid:='50000000-0000-4000-8000-000000000001';
begin
  a:=public.inventory_operation(req,'assign',scanner,person);
  if public.inventory_operation(req,'assign',scanner,person) is distinct from a then raise exception 'retry not idempotent'; end if;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',scanner,person);
    raise exception 'second active assignment accepted';
  exception when unique_violation then null; end;
  b:=public.inventory_operation(gen_random_uuid(),'link',scanner,battery);
  begin
    perform public.inventory_operation(gen_random_uuid(),'link',scanner2,battery);
    raise exception 'second active link accepted';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',battery,person);
    raise exception using errcode='XX000',message='linked child assignment accepted';
  exception when raise_exception then null; end;
  perform public.inventory_operation(gen_random_uuid(),'unlink',scanner,b);
  c:=public.inventory_operation(gen_random_uuid(),'link',scanner,battery);
  begin
    perform public.inventory_operation(gen_random_uuid(),'unlink',scanner,b);
    raise exception using errcode='XX000',message='stale unlink accepted';
  exception when raise_exception then null; end;
  perform public.inventory_operation(gen_random_uuid(),'return',scanner,a);
  r:=public.inventory_operation(gen_random_uuid(),'assign',scanner,person);
  begin
    perform public.inventory_operation(gen_random_uuid(),'return',scanner,a);
    raise exception using errcode='XX000',message='stale return accepted';
  exception when raise_exception then null; end;
  if not exists(select 1 from public.inventory_assignments where id=r and returned_at is null) then raise exception 'new assignment lost'; end if;
  if not exists(select 1 from public.inventory_asset_links where id=c and unlinked_at is null) then raise exception 'new link lost'; end if;
  req:=gen_random_uuid();
  a:=public.inventory_operation(req,'stock',stock,null,-1,'issue');
  if public.inventory_operation(req,'stock',stock,null,-1,'issue') is distinct from a then raise exception 'stock retry failure'; end if;
  begin
    perform public.inventory_operation(gen_random_uuid(),'stock',stock,null,-2,'issue');
    raise exception using errcode='XX000',message='negative stock accepted';
  exception when raise_exception then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'stock',stock,null,1,'adjustment');
    raise exception 'member adjustment accepted';
  exception when insufficient_privilege then null; end;
  if (select quantity from public.inventory_stock where id=stock)<>1 then raise exception 'stock quantity incorrect'; end if;
  if (select count(*) from public.inventory_stock_movements where stock_id=stock)<>1 then raise exception 'stock audit incorrect'; end if;
  if (select count(*) from public.inventory_audit)<>7 then raise exception 'operation audit count incorrect'; end if;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
  if exists(select 1 from public.inventory_audit) or exists(select 1 from public.inventory_assignments)
     or exists(select 1 from public.inventory_asset_links) or exists(select 1 from public.inventory_stock_movements)
     then raise exception 'history leaked to HR'; end if;
end; $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.inventory_assets;
    raise exception 'anon read accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign','30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
    raise exception 'anon RPC accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Versioned record creation and edits; run inside a separate transaction.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare a constant uuid:='60000000-0000-4000-8000-000000000001';
  p constant uuid:='70000000-0000-4000-8000-000000000001';
  req uuid:=gen_random_uuid();
  fields jsonb:='{"category_code":"scanner","operational_state":"operational","serial_number":"000123"}';
begin
  if public.inventory_save_record(req,'asset',a,0,fields)<>1 then raise exception 'create revision'; end if;
  if public.inventory_save_record(req,'asset',a,0,fields)<>1 then raise exception 'create retry'; end if;
  if public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"brand":"Synthetic"}')<>2 then raise exception 'edit revision'; end if;
  if (select serial_number from public.inventory_assets where id=a)<>'000123' then raise exception 'patch lost serial'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"brand":"Stale"}');
    raise exception 'stale edit accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.inventory_save_record(req,'asset',a,0,'{"category_code":"phone","operational_state":"operational"}');
    raise exception 'changed retry accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,2,'{"category_code":"phone"}');
    raise exception 'reclassification accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,2,'{"serial_number":123}');
    raise exception 'numeric identifier accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'person',p,0,'{"display_name":"Synthetic","pin":"dummy"}');
    raise exception 'secret accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_save_record(gen_random_uuid(),'person',p,0,'{"display_name":"Synthetic","employee_code":"0001"}')<>1 then raise exception 'person creation'; end if;
  perform public.inventory_operation(gen_random_uuid(),'assign',a,p);
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,2,'{"operational_state":"retired"}');
    raise exception using errcode='XX000',message='retired assigned asset';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'location',gen_random_uuid(),0,'{"name":"Synthetic"}');
    raise exception 'member created catalog';
  exception when insufficient_privilege then null; end;
  if (select count(request_id) from public.inventory_record_audit)<>3 then raise exception 'record audit count'; end if;
  begin
    perform payload_hash from public.inventory_record_audit;
    raise exception 'fingerprint exposed';
  exception when insufficient_privilege then null; end;
  begin
    update public.inventory_assets set revision=999 where id=a;
    raise exception 'direct write accepted';
  exception when insufficient_privilege then null; end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$ begin
  if public.inventory_save_record(gen_random_uuid(),'location',gen_random_uuid(),0,'{"name":"Synthetic"}')<>1 then raise exception 'admin catalog'; end if;
end; $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
  if exists(select request_id from public.inventory_record_audit) then raise exception 'record audit leaked'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'person',gen_random_uuid(),0,'{"display_name":"Synthetic"}');
    raise exception 'HR save accepted';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.inventory_save_record(gen_random_uuid(),'person',gen_random_uuid(),0,'{"display_name":"Synthetic"}');
    raise exception 'anonymous save accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Folios automáticos de accesorios/baterías/cargadores y dirección IP de impresoras.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); q uuid:=gen_random_uuid();
  req uuid:=gen_random_uuid(); preview text; preview_after text; tag text;
begin
  preview:=public.inventory_folio_preview('accessory');
  if preview<>public.inventory_folio_preview('accessory') then raise exception 'preview consumed a folio'; end if;
  if preview!~'^ACC-[0-9]{6,10}$' then raise exception 'unexpected preview %',preview; end if;
  if public.inventory_save_record(req,'asset',a,0,'{"category_code":"accessory","operational_state":"operational","serial_number":"SYN-ACC"}')<>1 then raise exception 'accessory create'; end if;
  select asset_tag into tag from public.inventory_assets where id=a;
  if tag<>preview then raise exception 'preview % differs from assigned %',preview,tag; end if;
  preview_after:=public.inventory_folio_preview('accessory');
  if substring(preview_after from '[0-9]+$')::bigint<>substring(tag from '[0-9]+$')::bigint+1 then raise exception 'preview after is not the next value: % / %',preview_after,tag; end if;
  if public.inventory_save_record(req,'asset',a,0,'{"category_code":"accessory","operational_state":"operational","serial_number":"SYN-ACC"}')<>1 then raise exception 'accessory retry'; end if;
  if public.inventory_folio_preview('accessory')<>preview_after then raise exception 'retry consumed a folio'; end if;
  if (select count(*) from public.inventory_assets where id=a)<>1 then raise exception 'retry duplicated asset'; end if;
  if public.inventory_save_record(gen_random_uuid(),'asset',b,0,'{"category_code":"battery","operational_state":"operational","asset_tag":"MANUAL"}')<>1 then raise exception 'battery create'; end if;
  select asset_tag into tag from public.inventory_assets where id=b;
  if tag!~'^BAT-[0-9]{6,10}$' then raise exception 'client folio was not replaced: %',tag; end if;
  if public.inventory_save_record(gen_random_uuid(),'asset',c,0,'{"category_code":"charger","operational_state":"operational"}')<>1 then raise exception 'charger create'; end if;
  if (select asset_tag from public.inventory_assets where id=c)!~'^CAR-[0-9]{6,10}$' then raise exception 'charger folio'; end if;
  if (select count(distinct asset_tag) from public.inventory_assets where id in (a,b,c))<>3 then raise exception 'duplicate generated folio'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',gen_random_uuid(),0,'{"category_code":"computer","operational_state":"operational","asset_tag":"ACC-999999"}');
    raise exception 'reserved prefix outside its category accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',gen_random_uuid(),0,'{"category_code":"battery","operational_state":"operational","asset_tag":"ACC-999999"}');
    raise exception 'ACC prefix accepted for battery';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',gen_random_uuid(),0,'{"category_code":"accessory","operational_state":"operational","asset_tag":"BAT-999999"}');
    raise exception 'BAT prefix accepted for accessory';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"asset_tag":"ACC-999999"}');
    raise exception 'generated folio was replaced';
  exception when invalid_parameter_value then null; end;
  begin
    perform nextval('inventory_private.folio_accessory_seq');
    raise exception 'sequence exposed to client';
  exception when insufficient_privilege then null; end;
  if public.inventory_save_record(gen_random_uuid(),'asset',p,0,'{"category_code":"printer","operational_state":"operational","ip_address":"192.168.1.10"}')<>1 then raise exception 'printer ip'; end if;
  if (select ip_address from public.inventory_assets where id=p)<>'192.168.1.10' then raise exception 'ip lost'; end if;
  if public.inventory_asset_detail(p)->'asset'->>'ip_address'<>'192.168.1.10' then raise exception 'ip missing in detail'; end if;
  if public.inventory_save_record(gen_random_uuid(),'asset',p,1,'{"ip_address":null}')<>2 then raise exception 'ip clear'; end if;
  if (select ip_address from public.inventory_assets where id=p) is not null then raise exception 'ip not cleared'; end if;
  if public.inventory_save_record(gen_random_uuid(),'asset',p,2,'{"ip_address":"0.0.0.0"}')<>3 then raise exception 'ip zero'; end if;
  if public.inventory_save_record(gen_random_uuid(),'asset',p,3,'{"ip_address":"255.255.255.255"}')<>4 then raise exception 'ip max'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',p,4,'{"ip_address":"01.2.3.4"}');
    raise exception 'leading zero ip accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',gen_random_uuid(),0,'{"category_code":"printer","operational_state":"operational","ip_address":"999.1.1.1"}');
    raise exception 'invalid ip accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',gen_random_uuid(),0,'{"category_code":"computer","operational_state":"operational","ip_address":"192.168.1.10"}');
    raise exception 'ip outside printer accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_save_record(gen_random_uuid(),'asset',q,0,'{"category_code":"computer","operational_state":"operational","ip_address":null}')<>1 then raise exception 'null ip on computer'; end if;
end;
$$;
rollback;

-- El CHECK de la columna también rechaza una IP inválida por inserción directa.
begin;
do $$ begin
  begin
    insert into public.inventory_assets(id,category_code,operational_state,ip_address)
      values (gen_random_uuid(),'printer','operational','999.1.1.1');
    raise exception 'invalid ip column accepted';
  exception when check_violation then null; end;
end; $$;
rollback;

-- Un cargador histórico sin folio conserva el nulo; otros campos se pueden
-- editar y el folio automático no se asigna retroactivamente.
begin;
insert into public.inventory_assets(id,category_code,serial_number,brand,operational_state)
  values ('92000000-0000-4000-8000-000000000001','charger','HIST-CHG','Marca histórica','operational');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare a constant uuid:='92000000-0000-4000-8000-000000000001';
begin
  if public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"brand":"Marca nueva"}')<>2 then raise exception 'historical edit failed'; end if;
  if (select asset_tag from public.inventory_assets where id=a) is not null then raise exception 'historical folio changed'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,2,'{"asset_tag":"CAR-000001"}');
    raise exception 'historical folio assigned';
  exception when invalid_parameter_value then null; end;
end;
$$;
rollback;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
  loc uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); stock uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
begin
  perform public.inventory_save_record(gen_random_uuid(),'asset',a,0,'{"category_code":"phone","operational_state":"operational"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',b,0,'{"category_code":"phone","operational_state":"operational"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',s,0,'{"category_code":"sim","operational_state":"operational"}');
  if public.inventory_save_identifiers(req,a,1,'{"imei1":"000000000000001","imei2":"000000000000002"}')<>2 then raise exception 'identifier revision'; end if;
  if public.inventory_save_identifiers(req,a,1,'{"imei1":"000000000000001","imei2":"000000000000002"}')<>2 then raise exception 'identifier retry'; end if;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),b,1,'{"imei2":"000000000000001"}');
    raise exception 'duplicate IMEI across slots accepted';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),a,2,'{"iccid":"00000000000000000001"}');
    raise exception 'ICCID assigned directly to phone';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),a,2,'{"imei1":123456789012345}');
    raise exception 'numeric identifier accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_save_identifiers(gen_random_uuid(),a,2,'{"imei1":"000000000000002","imei2":"000000000000001"}')<>3 then raise exception 'swap failed'; end if;
  if public.inventory_save_identifiers(gen_random_uuid(),s,1,'{"iccid":"00000000000000000001","phone_number":"+520000000000"}')<>2 then raise exception 'sim save failed'; end if;
  if not exists(select 1 from public.inventory_identifiers where asset_id=s and kind='iccid' and value='00000000000000000001') then raise exception 'leading zeros lost'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,2,'{"brand":"Stale"}');
    raise exception 'stale asset edit accepted after identifiers';
  exception when serialization_failure then null; end;
  perform public.inventory_save_record(gen_random_uuid(),'location',loc,0,'{"name":"Synthetic"}');
  perform public.inventory_save_record(gen_random_uuid(),'product',prod,0,'{"category_code":"accessory","label":"Synthetic"}');
  req:=gen_random_uuid();
  if public.inventory_create_stock(req,stock,prod,loc) is distinct from stock then raise exception 'stock creation failed'; end if;
  if public.inventory_create_stock(req,stock,prod,loc) is distinct from stock then raise exception 'stock retry failed'; end if;
  if (select quantity from public.inventory_stock where id=stock)<>0 then raise exception 'opening stock not zero'; end if;
  begin
    perform public.inventory_create_stock(gen_random_uuid(),gen_random_uuid(),prod,loc);
    raise exception 'duplicate stock row accepted';
  exception when unique_violation then null; end;
  perform public.inventory_operation(gen_random_uuid(),'stock',stock,null,2,'receipt');
  if (select quantity from public.inventory_stock where id=stock)<>2 then raise exception 'receipt failed'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_create_stock(gen_random_uuid(),gen_random_uuid(),prod,loc);
    raise exception 'member stock creation accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  if exists(select 1 from public.inventory_identifiers) then raise exception 'identifier leaked'; end if;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),a,3,'{"part_number":"Synthetic"}');
    raise exception 'HR identifier save accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Confirmed import batches: source baseline, server-side reconciliation,
-- rollback on any bad row, permissions, and idempotence.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid();
  failed_batch uuid:=gen_random_uuid(); req jsonb; changed jsonb; new_b jsonb;
  source constant text:='ESCANER.XLSX|RENTA';
begin
  req:=jsonb_build_array(jsonb_build_object('action','new','source_key',source,'source_row',3,
    'asset_id',a,'expected_revision',0,'expected_baseline_revision',0,
    'fields',jsonb_build_object('serial_number','000123','asset_tag','001','brand','Original','model','Original')));
  if public.inventory_confirm_import(batch,req) is distinct from batch then raise exception 'import creation failed'; end if;
  if public.inventory_confirm_import(batch,req) is distinct from batch then raise exception 'import retry failed'; end if;
  if (select operational_state from public.inventory_assets where id=a)<>'unknown' then raise exception 'inferred availability'; end if;
  if (select revision from public.inventory_import_baselines where asset_id=a)<>1 then raise exception 'baseline not saved'; end if;
  perform public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"brand":"Local"}');
  changed:=jsonb_build_array(jsonb_build_object('action','match','source_key',source,'source_row',8,
    'asset_id',a,'expected_revision',2,'expected_baseline_revision',1,
    'fields',jsonb_build_object('serial_number','000123','brand','Original','model','Updated')));
  perform public.inventory_confirm_import(gen_random_uuid(),changed);
  if not exists(select 1 from public.inventory_assets where id=a and revision=3 and brand='Local' and model='Updated' and asset_tag='001') then
    raise exception 'manual edit or absent field lost'; end if;
  if not exists(select 1 from public.inventory_import_rows where asset_id=a and 'brand'=any(preserved_fields) and 'model'=any(applied_fields)) then
    raise exception 'import audit incomplete'; end if;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),changed);
    raise exception 'stale preview accepted';
  exception when serialization_failure then null; end;
  new_b:=jsonb_build_object('action','new','source_key',source,'source_row',4,
    'asset_id',b,'expected_revision',0,'expected_baseline_revision',0,
    'fields',jsonb_build_object('serial_number','000456'));
  changed:=jsonb_build_array(new_b,jsonb_build_object('action','match','source_key',source,'source_row',8,
    'asset_id',a,'expected_revision',3,'expected_baseline_revision',2,
    'fields',jsonb_build_object('serial_number','000123','brand','Divergent')));
  begin
    perform public.inventory_confirm_import(failed_batch,changed);
    raise exception 'divergent import accepted';
  exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.inventory_assets where id=b) or exists(select id from public.inventory_imports where id=failed_batch) then
    raise exception 'failed batch partially persisted'; end if;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(new_b||jsonb_build_object('fields',jsonb_build_object('serial_number','000123'))));
    raise exception 'duplicate serial accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(new_b||jsonb_build_object('fields',jsonb_build_object('serial_number','000456','pin','dummy'))));
    raise exception 'secret column accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_import(batch,jsonb_build_array(new_b));
    raise exception 'changed batch retry accepted';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  if exists(select id from public.inventory_imports) or exists(select 1 from public.inventory_import_baselines) then
    raise exception 'import metadata exposed to member'; end if;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(new_b));
    raise exception 'member confirmed import';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(new_b));
    raise exception 'HR admin confirmed import';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Import snapshot: complete typed arrays and admin-only access.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare a uuid:=gen_random_uuid(); snap jsonb;
begin
  perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(jsonb_build_object(
    'action','new','source_key','ESCANER.XLSX|RENTA','source_row',3,'asset_id',a,
    'expected_revision',0,'expected_baseline_revision',0,'fields',jsonb_build_object('serial_number','000789','brand','Synthetic'))));
  snap:=public.inventory_import_snapshot();
  if jsonb_array_length(snap->'assets')<>1 or jsonb_array_length(snap->'baselines')<>1
    or snap#>>'{assets,0,id}'<>a::text or snap#>>'{baselines,0,fields,serial_number}'<>'000789'
    or (snap#>>'{baselines,0,revision}')::integer<>1 then
    raise exception 'snapshot incomplete'; end if;
  if (snap->'assets'->0) ? 'location_id' or (snap->'baselines'->0) ? 'last_import_id' then
    raise exception 'snapshot excess fields'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_import_snapshot();raise exception 'member snapshot accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_import_snapshot();raise exception 'HR snapshot accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Explicit resolution: only descriptive conflicts, all decisions audited,
-- baseline advances even when local is kept. No identity overrides.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); item jsonb; result_batch uuid:=gen_random_uuid();
  src constant text:='ESCANER.XLSX|RENTA';
begin
  perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(jsonb_build_object(
    'action','new','source_key',src,'source_row',3,'asset_id',a,'expected_revision',0,'expected_baseline_revision',0,
    'fields',jsonb_build_object('serial_number','000999','asset_tag','0001','brand','Base','model','Base'))));
  perform public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"brand":"Local","model":"Local"}');
  item:=jsonb_build_object('action','match','source_key',src,'source_row',3,'asset_id',a,
    'expected_revision',2,'expected_baseline_revision',1,
    'fields',jsonb_build_object('serial_number','000999','brand','Source','model','Source'));
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item||'{"resolutions":{"brand":"keep_local"}}'));
    raise exception 'incomplete decisions accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item||'{"resolutions":{"brand":"keep_local","model":"accept_source","serial_number":"accept_source"}}'));
    raise exception 'identity override accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_confirm_import(result_batch,jsonb_build_array(item||'{"resolutions":{"brand":"keep_local","model":"accept_source"}}'));
  if not exists(select 1 from public.inventory_assets where id=a and revision=3 and brand='Local' and model='Source') then
    raise exception 'wrong resolved asset'; end if;
  if not exists(select 1 from public.inventory_import_baselines where asset_id=a and revision=2 and fields->>'brand'='Source') then
    raise exception 'resolved baseline missing'; end if;
  if not exists(select 1 from public.inventory_import_rows where import_id=result_batch and
    resolutions='{"brand":"keep_local","model":"accept_source"}'::jsonb and 'brand'=any(preserved_fields) and 'model'=any(applied_fields)) then
    raise exception 'resolution audit missing'; end if;
  item:=item||'{"expected_revision":3,"expected_baseline_revision":2}';
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item||'{"resolutions":{"brand":"accept_source"}}'));
    raise exception 'unneeded resolution accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item));
  if not exists(select 1 from public.inventory_assets where id=a and revision=3 and brand='Local') then
    raise exception 'reimport undid local resolution'; end if;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item||'{"expected_baseline_revision":3,"fields":{"serial_number":"000999","asset_tag":"0002"},"resolutions":{"asset_tag":"accept_source"}}'));
    raise exception 'folio override accepted';
  exception when invalid_parameter_value then null; end;
end; $$;
rollback;

-- Dashboard: current direct and inherited custody; linked but unassigned
-- accessories are not independent available units; stock counted separately.
begin;
insert into public.inventory_people(id,display_name) values ('81000000-0000-4000-8000-000000000001','Synthetic');
insert into public.inventory_locations(id,name) values ('82000000-0000-4000-8000-000000000001','Synthetic');
insert into public.inventory_products(id,category_code,label) values ('83000000-0000-4000-8000-000000000001','accessory','Synthetic');
insert into public.inventory_stock(product_id,location_id,quantity) values ('83000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001',20);
insert into public.inventory_assets(id,category_code,operational_state) values
 ('84000000-0000-4000-8000-000000000001','scanner','operational'),
 ('84000000-0000-4000-8000-000000000002','battery','operational'),
 ('84000000-0000-4000-8000-000000000003','scanner','operational'),
 ('84000000-0000-4000-8000-000000000004','battery','operational'),
 ('84000000-0000-4000-8000-000000000005','scanner','repair'),
 ('84000000-0000-4000-8000-000000000006','scanner','unknown');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare d jsonb; p jsonb; i integer;
begin
  perform public.inventory_operation(gen_random_uuid(),'assign','84000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001');
  perform public.inventory_operation(gen_random_uuid(),'link','84000000-0000-4000-8000-000000000001','84000000-0000-4000-8000-000000000002');
  perform public.inventory_operation(gen_random_uuid(),'link','84000000-0000-4000-8000-000000000003','84000000-0000-4000-8000-000000000004');
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    if i in (1,3,5) then
      d:=public.inventory_dashboard();
      if (d->>'total')::int<>6 or (d->>'in_custody')::int<>2 or (d->>'available')::int<>1
        or (d->>'repair')::int<>1 or (d->>'unknown')::int<>1 or (d->>'stock_units')::int<>20
        or (select sum((value->>'total')::int) from jsonb_array_elements(d->'categories'))<>6 then
        raise exception 'dashboard counts incorrect';
      end if;
      p:=public.inventory_asset_page('',null,'available');
      if jsonb_array_length(p->'rows') is distinct from (d->>'available')::int or p#>>'{rows,0,id}' is distinct from '84000000-0000-4000-8000-000000000003' or p#>>'{rows,0,in_custody}' is distinct from 'false' or p#>>'{rows,0,linked_child}' is distinct from 'false' then raise exception 'available drilldown differs from dashboard'; end if;
      p:=public.inventory_asset_page('',null,'in_custody');
      if jsonb_array_length(p->'rows') is distinct from (d->>'in_custody')::int or p#>>'{rows,0,id}' is distinct from '84000000-0000-4000-8000-000000000001' or p#>>'{rows,1,id}' is distinct from '84000000-0000-4000-8000-000000000002' then raise exception 'custody drilldown differs from dashboard'; end if;
      p:=public.inventory_asset_page('','battery','in_custody');
      if jsonb_array_length(p->'rows')<>1 or p#>>'{rows,0,linked_child}' is distinct from 'true' then raise exception 'linked custody/category intersection failed'; end if;
      p:=public.inventory_asset_page('','battery','available');
      if jsonb_array_length(p->'rows')<>0 then raise exception 'linked unassigned accessory counted as available'; end if;
    else
      begin
        perform public.inventory_dashboard();raise exception 'unauthorized dashboard accepted';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.inventory_dashboard();raise exception 'anonymous dashboard accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Directory and detail are read only, bounded, and protected by RLS.
begin;
insert into public.inventory_people(id,display_name) values ('91000000-0000-4000-8000-000000000001','Synthetic');
insert into public.inventory_assets(id,category_code,serial_number,brand,operational_state)
select ('94000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'scanner','DEMO-'||i,'Synthetic','operational'
from generate_series(1,26) as s(i);
insert into public.inventory_assets(id,category_code,serial_number,operational_state)
values ('95000000-0000-4000-8000-000000000001','battery','BAT-DEMO','operational');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare d jsonb; p jsonb;
  a constant uuid:='94000000-0000-4000-8000-000000000001';
  b constant uuid:='95000000-0000-4000-8000-000000000001';
  person constant uuid:='91000000-0000-4000-8000-000000000001';
  i integer;
begin
  perform public.inventory_operation(gen_random_uuid(),'assign',a,person);
  perform public.inventory_operation(gen_random_uuid(),'link',a,b);
  perform public.inventory_save_identifiers(gen_random_uuid(),a,1,'{"imei1":"000000000000001"}');
  p:=public.inventory_asset_page('synthetic','scanner','available',null);
  if jsonb_array_length(p->'rows')<>25 or (p->>'more')::boolean or exists(select 1 from jsonb_array_elements(p->'rows') x where x->>'id'=a::text) then raise exception 'availability must filter before cursor limit'; end if;
  p:=public.inventory_asset_page('synthetic','scanner','operational',null);
  if jsonb_array_length(p->'rows')<>25 or not (p->>'more')::boolean then raise exception 'first page incorrect'; end if;
  p:=public.inventory_asset_page('synthetic','scanner','operational',(p#>>'{rows,24,id}')::uuid);
  if jsonb_array_length(p->'rows')<>1 or (p->>'more')::boolean then raise exception 'cursor incorrect'; end if;
  p:=public.inventory_asset_page('%',null,null,null);
  if jsonb_array_length(p->'rows')<>0 then raise exception 'search wildcard interpreted'; end if;
  p:=public.inventory_asset_page('DEMO-1','battery',null,null);
  if jsonb_array_length(p->'rows')<>0 then raise exception 'category filter incorrect'; end if;
  d:=public.inventory_asset_detail(a);
  if d#>>'{asset,id}'<>a::text or d#>>'{custody,0,mode}'<>'direct'
     or d#>>'{identifiers,0,value}'<>'000000000000001' or d#>>'{links,0,id}'<>b::text
     or d#>>'{history,0,person_id}'<>person::text then raise exception 'direct detail incorrect'; end if;
  d:=public.inventory_asset_detail(b);
  if d#>>'{custody,0,mode}'<>'linked' or d#>>'{custody,0,person_id}'<>person::text
     or d#>>'{links,0,direction}'<>'parent' or jsonb_array_length(d->'history')<>0 then
    raise exception 'derived custody incorrect'; end if;
  if public.inventory_asset_detail(gen_random_uuid()) is not null then raise exception 'unknown asset returned'; end if;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    if i in (1,3,5) then
      if public.inventory_asset_detail(a) is null then raise exception 'authorized detail denied'; end if;
    else
      begin perform public.inventory_asset_page();raise exception 'unauthorized page accepted';
      exception when insufficient_privilege then null; end;
      begin perform public.inventory_asset_detail(a);raise exception 'unauthorized detail accepted';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.inventory_asset_page();raise exception 'anonymous page accepted';
  exception when insufficient_privilege then null; end;
  begin perform public.inventory_asset_detail(gen_random_uuid());raise exception 'anonymous detail accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Employee directory: duplicate names are independent UUID records, inactive
-- employees retain custody, and current/previous assignments are paginated.
begin;
insert into public.inventory_people(id,display_name,employee_code,company,active)
select ('a1000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
  'Synthetic employee',lpad(i::text,4,'0'),'Synthetic company',i<>1
from generate_series(1,26) s(i);
insert into public.inventory_assets(id,category_code,serial_number,operational_state)
select ('a2000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'scanner','DEMO-'||i,'operational'
from generate_series(1,26) s(i);
insert into public.inventory_assets(id,category_code,serial_number,operational_state)
values ('a3000000-0000-4000-8000-000000000001','battery','BAT-DEMO','operational');
insert into public.inventory_assignments(asset_id,person_id,assigned_at,assigned_by)
select id,'a1000000-0000-4000-8000-000000000001','2026-01-02T12:00:00Z','00000000-0000-4000-8000-000000000001'
from public.inventory_assets where category_code='scanner';
insert into public.inventory_assignments(asset_id,person_id,assigned_at,assigned_by,returned_at,returned_by)
values ('a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001',
'2026-01-01T12:00:00Z','00000000-0000-4000-8000-000000000001','2026-01-01T13:00:00Z','00000000-0000-4000-8000-000000000001');
insert into public.inventory_asset_links(parent_asset_id,child_asset_id,linked_at,linked_by)
values ('a2000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001',
'2026-01-03T12:00:00Z','00000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare d jsonb; p jsonb; i integer;
  person constant uuid:='a1000000-0000-4000-8000-000000000001';
begin
  p:=public.inventory_person_page('synthetic employee',null,null);
  if jsonb_array_length(p->'rows')<>25 or not (p->>'more')::boolean then raise exception 'people first page incorrect'; end if;
  p:=public.inventory_person_page('synthetic employee',null,(p#>>'{rows,24,id}')::uuid);
  if jsonb_array_length(p->'rows')<>1 or (p->>'more')::boolean then raise exception 'people cursor incorrect'; end if;
  p:=public.inventory_person_page('0001',false,null);
  if jsonb_array_length(p->'rows')<>1 or p#>>'{rows,0,id}'<>person::text then raise exception 'inactive filter incorrect'; end if;
  p:=public.inventory_person_page('%',null,null);
  if jsonb_array_length(p->'rows')<>0 then raise exception 'people search wildcard interpreted'; end if;
  d:=public.inventory_person_detail(person);
  if d#>>'{person,active}'<>'false' or (d->>'direct_count')::int<>26 or (d->>'linked_count')::int<>1
    or (d->>'custody_total')::int<>27 or (d->>'history_total')::int<>27
    or jsonb_array_length(d->'custody')<>25 or jsonb_array_length(d->'history')<>25 then
    raise exception 'employee detail counts incorrect'; end if;
  d:=public.inventory_person_detail(person,25,25);
  if jsonb_array_length(d->'custody')<>2 or jsonb_array_length(d->'history')<>2
    or d#>>'{custody,1,mode}'<>'linked' or d#>>'{custody,1,parent_asset_id}'<>'a2000000-0000-4000-8000-000000000001'
    or (d#>>'{custody,1,assigned_at}')::timestamptz<>'2026-01-03T12:00:00Z'::timestamptz
    or d#>>'{history,1,returned_at}' is null then raise exception 'employee detail second page incorrect'; end if;
  d:=public.inventory_person_detail('a1000000-0000-4000-8000-000000000002');
  if (d->>'custody_total')::int<>0 or (d->>'history_total')::int<>0 then raise exception 'different person mixed'; end if;
  if public.inventory_person_detail(gen_random_uuid()) is not null then raise exception 'unknown person returned'; end if;
  begin perform public.inventory_person_detail(person,-1,0);raise exception 'negative offset accepted';
  exception when invalid_parameter_value then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    if i in (1,3,5) then
      if public.inventory_person_detail(person) is null then raise exception 'authorized employee detail denied'; end if;
    else
      begin perform public.inventory_person_page();raise exception 'unauthorized directory accepted';
      exception when insufficient_privilege then null; end;
      begin perform public.inventory_person_detail(person);raise exception 'unauthorized employee detail accepted';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.inventory_person_page();raise exception 'anonymous directory accepted';
  exception when insufficient_privilege then null; end;
  begin perform public.inventory_person_detail(gen_random_uuid());raise exception 'anonymous employee detail accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Link lifecycle: derived custody is dynamic; old relationships survive unlink.
begin;
insert into public.inventory_people(id,display_name) values ('b1000000-0000-4000-8000-000000000001','Synthetic');
insert into public.inventory_assets(id,category_code,operational_state) values
 ('b2000000-0000-4000-8000-000000000001','scanner','operational'),
 ('b2000000-0000-4000-8000-000000000002','battery','operational'),
 ('b2000000-0000-4000-8000-000000000003','phone','operational'),
 ('b2000000-0000-4000-8000-000000000004','charger','repair');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare parent constant uuid:='b2000000-0000-4000-8000-000000000001';
  child constant uuid:='b2000000-0000-4000-8000-000000000002';
  phone constant uuid:='b2000000-0000-4000-8000-000000000003';
  repair constant uuid:='b2000000-0000-4000-8000-000000000004';
  person constant uuid:='b1000000-0000-4000-8000-000000000001';
  req uuid:=gen_random_uuid(); assignment uuid; first_link uuid; new_link uuid; detail jsonb;
begin
  begin
    perform public.inventory_operation(gen_random_uuid(),'link',phone,child);
    raise exception using errcode='XX000',message='invalid category pair accepted';
  exception when raise_exception then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'link',parent,repair);
    raise exception using errcode='XX000',message='non-operational accessory accepted';
  exception when raise_exception then null; end;
  assignment:=public.inventory_operation(gen_random_uuid(),'assign',parent,person);
  first_link:=public.inventory_operation(req,'link',parent,child);
  if public.inventory_operation(req,'link',parent,child) is distinct from first_link then raise exception 'link retry not idempotent'; end if;
  detail:=public.inventory_asset_detail(child);
  if jsonb_array_length(detail->'custody')<>1 or detail#>>'{custody,0,mode}'<>'linked'
    or detail#>>'{custody,0,person_id}'<>person::text
    or (detail#>>'{custody,0,assigned_at}')::timestamptz is distinct from (select greatest(a.assigned_at,l.linked_at) from public.inventory_assignments a join public.inventory_asset_links l on l.id=first_link where a.id=assignment)
    then raise exception 'linked custody not derived'; end if;
  perform public.inventory_operation(gen_random_uuid(),'return',parent,assignment);
  detail:=public.inventory_asset_detail(child);
  if jsonb_array_length(detail->'custody')<>0 or jsonb_array_length(detail->'links')<>1 then raise exception 'return incorrectly removed link'; end if;
  assignment:=public.inventory_operation(gen_random_uuid(),'assign',parent,person);
  req:=gen_random_uuid();
  if public.inventory_operation(req,'unlink',parent,first_link) is distinct from first_link then raise exception 'wrong unlink result'; end if;
  if public.inventory_operation(req,'unlink',parent,first_link) is distinct from first_link then raise exception 'unlink retry not idempotent'; end if;
  detail:=public.inventory_asset_detail(child);
  if jsonb_array_length(detail->'custody')<>0 or jsonb_array_length(detail->'links')<>0 then raise exception 'unlink retained derived custody'; end if;
  if not exists(select 1 from public.inventory_asset_links where id=first_link and unlinked_at is not null)
    or not exists(select 1 from public.inventory_assignments where id=assignment and returned_at is null) then raise exception 'unlink lost history or principal assignment'; end if;
  new_link:=public.inventory_operation(gen_random_uuid(),'link',parent,child);
  if new_link=first_link or (select count(*) from public.inventory_asset_links where parent_asset_id=parent and child_asset_id=child)<>2
    or not exists(select 1 from public.inventory_asset_links where id=new_link and unlinked_at is null) then raise exception 'relink overwritten history'; end if;
  begin
    perform public.inventory_operation(gen_random_uuid(),'unlink',parent,first_link);
    raise exception using errcode='XX000',message='stale unlink accepted';
  exception when raise_exception then null; end;
  if not exists(select 1 from public.inventory_asset_links where id=new_link and unlinked_at is null) then raise exception 'stale unlink closed new link'; end if;
end; $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
  if exists(select 1 from public.inventory_asset_links) then raise exception 'link history leaked to HR'; end if;
end; $$;
rollback;

-- Exact identifier search, linked SIM phone numbers, and partial edits: only phone numbers in lists.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); sim uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); page jsonb; link_id uuid;
begin
  declare
    new_sim uuid:=gen_random_uuid(); attempt uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
    payload jsonb:='{"category_code":"sim","operational_state":"unknown","iccid":"00000000000000000009","chip_code":"000000009","phone_number":"0000000009","notes":"Demo"}';
  begin
    if public.inventory_save_record(attempt,'asset',new_sim,0,payload)<>1 or
       public.inventory_save_record(attempt,'asset',new_sim,0,payload)<>1 then raise exception 'SIM retry'; end if;
    if (select count(*) from public.inventory_identifiers where asset_id=new_sim)<>4 or
       not exists(select 1 from public.inventory_assets where id=new_sim and brand is null and revision=1)
       then raise exception 'incomplete SIM'; end if;
    begin
      perform public.inventory_save_record(attempt,'asset',new_sim,0,payload||'{"notes":"Changed"}'::jsonb);
      raise exception 'SIM retry ignored identifiers';
    exception when invalid_parameter_value then null; end;
    begin
      perform public.inventory_save_record(gen_random_uuid(),'asset',other,0,payload);
      raise exception 'duplicate ICCID allowed';
    exception when unique_violation then null; end;
    if exists(select 1 from public.inventory_assets where id=other) then raise exception 'partial SIM'; end if;
    begin
      perform public.inventory_save_record(gen_random_uuid(),'asset',other,0,payload||'{"category_code":"phone"}'::jsonb);
      raise exception 'SIM fields accepted on phone';
    exception when invalid_parameter_value then null; end;
  end;
  perform public.inventory_save_record(gen_random_uuid(),'asset',a,0,'{"category_code":"scanner","operational_state":"operational"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',b,0,'{"category_code":"phone","operational_state":"repair"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',sim,0,'{"category_code":"sim","operational_state":"operational"}');
  if public.inventory_save_identifiers(gen_random_uuid(),a,1,'{"imei1":"000000000000001","part_number":"Synthetic-PART"}')<>2 then raise exception 'member identifier save failed'; end if;
  perform public.inventory_save_identifiers(gen_random_uuid(),b,1,'{"imei1":"000000000000002","part_number":"Synthetic-PART"}');
  perform public.inventory_save_identifiers(gen_random_uuid(),sim,1,'{"iccid":"00000000000000000001","phone_number":"+520000000000"}');
  page:=public.inventory_asset_page('000000000000001',null,null,null);
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}'<>a::text or (page->'rows'->0) ? 'identifiers' then
    raise exception 'exact IMEI lookup incorrect'; end if;
  page:=public.inventory_asset_page('00000000000001',null,null,null);
  if jsonb_array_length(page->'rows')<>0 then raise exception 'partial identifier matched'; end if;
  page:=public.inventory_asset_page('synthetic-part',null,null,null);
  if jsonb_array_length(page->'rows')<>2 then raise exception 'repeated part number lookup failed'; end if;
  page:=public.inventory_asset_page('Synthetic-PART','phone','repair',null);
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}'<>b::text then raise exception 'identifier filters not respected'; end if;
  page:=public.inventory_asset_page('00000000000000000001','sim',null,null);
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}'<>sim::text then raise exception 'ICCID lookup failed'; end if;
  page:=public.inventory_asset_page('+520000000000',null,null,null);
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}'<>sim::text or page#>'{rows,0,phone_numbers}' is distinct from '["+520000000000"]'::jsonb then raise exception 'phone lookup failed'; end if;
  link_id:=public.inventory_operation(gen_random_uuid(),'link',b,sim);
  page:=public.inventory_asset_page('+520000000000',null,null,null);
  if jsonb_array_length(page->'rows')<>2 then raise exception 'linked phone search failed'; end if;
  page:=public.inventory_asset_page('+520000000000','phone','repair',null);
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}'<>b::text
     or page#>'{rows,0,phone_numbers}' is distinct from '["+520000000000"]'::jsonb
     or public.inventory_asset_detail(b)->'phone_numbers' is distinct from '["+520000000000"]'::jsonb
     or exists(select 1 from jsonb_array_elements(public.inventory_asset_detail(b)->'identifiers') i where i->>'kind'='phone_number')
     then raise exception 'linked phone detail or filters incorrect'; end if;
  perform public.inventory_operation(gen_random_uuid(),'unlink',b,link_id);
  if jsonb_array_length(public.inventory_asset_page('+520000000000','phone',null,null)->'rows')<>0
     or public.inventory_asset_detail(b)->'phone_numbers' is distinct from '[]'::jsonb
     then raise exception 'historical SIM still visible'; end if;
  perform public.inventory_operation(gen_random_uuid(),'link',b,sim);
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),sim,2,'{"chip_code":"123"}');
    raise exception using errcode='XX000',message='invalid chip code accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),b,(select revision from public.inventory_assets where id=b),'{"chip_code":"000000001F"}');
    raise exception using errcode='XX000',message='chip code on phone accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_save_identifiers(req,sim,2,'{"phone_number":null,"chip_code":"000000001F"}')<>3 or public.inventory_save_identifiers(req,sim,2,'{"phone_number":null,"chip_code":"000000001F"}')<>3 then
    raise exception 'identifier clear or retry failed'; end if;
  if exists(select 1 from public.inventory_identifiers where asset_id=sim and kind='phone_number')
    or not exists(select 1 from public.inventory_identifiers where asset_id=sim and kind='iccid' and value='00000000000000000001') then
    raise exception 'partial clear lost other value'; end if;
  if not exists(select 1 from jsonb_array_elements(public.inventory_asset_detail(sim)->'identifiers') i
    where i->>'kind'='chip_code' and i->>'value'='000000001F') then raise exception 'chip code missing'; end if;
  page:=public.inventory_asset_page('+520000000000',null,null,null);
  if jsonb_array_length(page->'rows')<>0 or public.inventory_asset_detail(b)->'phone_numbers' is distinct from '[]'::jsonb then raise exception 'removed identifier searchable'; end if;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),sim,2,'{"part_number":"Stale"}');
    raise exception using errcode='XX000',message='stale identifier edit accepted';
  exception when serialization_failure then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_asset_page('000000000000001',null,null,null);
    raise exception using errcode='XX000',message='identifier search leaked to HR';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Catalogs remain admin-only for writes; asset location is descriptive and versioned.
begin;
insert into public.inventory_locations(id,name,active) values ('a0000000-0000-4000-8000-000000000001','Synthetic inactive',false);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare loc uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); person uuid:=gen_random_uuid();
  req uuid:=gen_random_uuid(); assignment uuid; detail jsonb;
begin
  if public.inventory_save_record(req,'location',loc,0,'{"name":"Synthetic location"}')<>1
    or public.inventory_save_record(req,'location',loc,0,'{"name":"Synthetic location"}')<>1 then raise exception 'catalog create retry'; end if;
  if public.inventory_save_record(gen_random_uuid(),'location',loc,1,'{"name":"Synthetic renamed"}')<>2 then raise exception 'location edit'; end if;
  perform public.inventory_save_record(gen_random_uuid(),'product',prod,0,'{"category_code":"accessory","label":"Synthetic product","part_number":"0001"}');
  perform public.inventory_save_record(gen_random_uuid(),'product',prod,1,'{"part_number":null}');
  if not exists(select 1 from public.inventory_products where id=prod and revision=2 and part_number is null)
    or exists(select 1 from public.inventory_stock where product_id=prod) then raise exception 'product edit modified stock'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'product',prod,2,'{"category_code":"battery"}');
    raise exception using errcode='XX000',message='product category changed';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_save_record(gen_random_uuid(),'location',loc,2,'{"name":"Unauthorized"}');
    raise exception using errcode='XX000',message='member location write accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'product',prod,2,'{"label":"Unauthorized"}');
    raise exception using errcode='XX000',message='member product write accepted';
  exception when insufficient_privilege then null; end;
  perform public.inventory_save_record(gen_random_uuid(),'person',person,0,'{"display_name":"Synthetic person"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',a,0,jsonb_build_object('category_code','scanner','operational_state','operational','location_id',loc::text));
  assignment:=public.inventory_operation(gen_random_uuid(),'assign',a,person);
  detail:=public.inventory_asset_detail(a);
  if detail#>>'{asset,location_id}'<>loc::text or detail#>>'{asset,location_name}'<>'Synthetic renamed' then raise exception 'location not projected'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"location_id":"a0000000-0000-4000-8000-000000000001"}');
    raise exception using errcode='XX000',message='generic location edit accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_asset(gen_random_uuid(),a,1,loc,null,'correction');
    raise exception using errcode='XX000',message='location correction of assigned asset accepted';
  exception when invalid_parameter_value then null; end;
  detail:=public.inventory_asset_detail(a);
  if detail#>>'{asset,location_id}'<>loc::text or not exists(
    select 1 from public.inventory_assignments where id=assignment and returned_at is null) then raise exception 'rejected change modified custody'; end if;
  perform public.inventory_operation(gen_random_uuid(),'return',a,assignment);
  if public.inventory_transfer_asset(gen_random_uuid(),a,1,loc,null,'correction')<>2 then raise exception 'explicit location clear failed'; end if;
  detail:=public.inventory_asset_detail(a);
  if detail#>'{asset,location_id}' is distinct from 'null'::jsonb or not exists(
    select 1 from public.inventory_assignments where id=assignment and returned_at is not null) then raise exception 'location correction lost history'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  if exists(select 1 from public.inventory_locations where id=loc) or exists(select 1 from public.inventory_products where id=prod) then raise exception 'catalog leaked to HR'; end if;
end; $$;
rollback;

-- Stock UI read RPCs, opening and differential movements retain the existing permission model.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare loc uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); item uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); move uuid; data jsonb;
begin
  perform public.inventory_save_record(gen_random_uuid(),'location',loc,0,'{"name":"Synthetic warehouse"}');
  perform public.inventory_save_record(gen_random_uuid(),'product',prod,0,'{"category_code":"accessory","label":"Synthetic cable","part_number":"0001"}');
  if public.inventory_create_stock(req,item,prod,loc) is distinct from item then raise exception 'stock opening failed'; end if;
  if public.inventory_create_stock(req,item,prod,loc) is distinct from item then raise exception 'stock opening retry failed'; end if;
  data:=public.inventory_stock_detail(item,0);
  if data is null or (data#>>'{stock,quantity}')::int<>0 or jsonb_array_length(data->'rows')<>0 then raise exception 'stock opening not zero'; end if;
  begin
    perform public.inventory_create_stock(gen_random_uuid(),gen_random_uuid(),prod,loc);
    raise exception using errcode='XX000',message='duplicate stock accepted';
  exception when unique_violation then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  req:=gen_random_uuid();
  move:=public.inventory_operation(req,'stock',item,null,7,'receipt');
  if public.inventory_operation(req,'stock',item,null,7,'receipt') is distinct from move then raise exception 'receipt replay changed result'; end if;
  perform public.inventory_operation(gen_random_uuid(),'stock',item,null,-2,'issue');
  begin
    perform public.inventory_operation(gen_random_uuid(),'stock',item,null,-6,'issue');
    raise exception using errcode='XX000',message='negative stock accepted';
  exception when raise_exception then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'stock',item,null,1,'adjustment');
    raise exception using errcode='XX000',message='member adjustment accepted';
  exception when insufficient_privilege then null; end;
  data:=public.inventory_stock_page('0001',null);
  if jsonb_array_length(data->'rows')<>1 or data#>>'{rows,0,id}'<>item::text or (data#>>'{rows,0,quantity}')::int<>5 then raise exception 'stock search incorrect'; end if;
  data:=public.inventory_stock_page('synthetic WAREHOUSE',null);
  if jsonb_array_length(data->'rows')<>1 then raise exception 'stock location search failed'; end if;
  data:=public.inventory_stock_page('',item);
  if jsonb_array_length(data->'rows')<>0 then raise exception 'stock cursor repeated'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
  perform public.inventory_operation(gen_random_uuid(),'stock',item,null,-1,'adjustment');
  data:=public.inventory_stock_detail(item,0);
  if data is null or (data#>>'{stock,quantity}')::int<>4 or jsonb_array_length(data->'rows')<>3
    or not exists(select 1 from jsonb_array_elements(data->'rows') x where x->>'reason'='adjustment' and (x->>'quantity_before')::int=5 and (x->>'quantity_after')::int=4)
    or exists(select 1 from jsonb_array_elements(data->'rows') x where x ? 'actor_id') then raise exception 'stock movement history incorrect'; end if;
  begin
    perform public.inventory_stock_detail(item,1);
    raise exception using errcode='XX000',message='invalid history offset accepted';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_stock_page('',null);
    raise exception using errcode='XX000',message='stock page leaked to HR';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_stock_detail(item,0);
    raise exception using errcode='XX000',message='stock detail leaked to HR';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;

-- Separate, new-only PC intake; no automatic assignment, location or custody.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid();
  mixed uuid:=gen_random_uuid(); item jsonb; other_item jsonb;
begin
  item:=jsonb_build_object('action','new','source_key','PC.XLSM|INGRESO','source_row',2,
    'asset_id',a,'expected_revision',0,'expected_baseline_revision',0,
    'fields',jsonb_build_object('serial_number','SYNTHETIC-PC-001','asset_tag','0001','brand','Synthetic'));
  if public.inventory_confirm_import(batch,jsonb_build_array(item)) is distinct from batch
    or public.inventory_confirm_import(batch,jsonb_build_array(item)) is distinct from batch then raise exception 'intake create or retry failed'; end if;
  if not exists(select 1 from public.inventory_assets where id=a and category_code='computer' and operational_state='unknown' and revision=1 and location_id is null)
    or not exists(select 1 from public.inventory_import_rows where import_id=batch and asset_id=a and source_key='PC.XLSM|INGRESO' and source_row=2 and action='new')
    or not exists(select 1 from public.inventory_import_baselines where asset_id=a and source_key='PC.XLSM|INGRESO' and revision=1)
    or exists(select 1 from public.inventory_assignments where asset_id=a) then raise exception 'intake audit or custody invalid'; end if;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item||jsonb_build_object('action','match','expected_revision',1,'expected_baseline_revision',1)));
    raise exception using errcode='XX000',message='intake editing accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item||jsonb_build_object('asset_id',b)));
    raise exception using errcode='XX000',message='intake duplicate accepted';
  exception when invalid_parameter_value then null; end;
  other_item:=item||jsonb_build_object('asset_id',b,'fields',jsonb_build_object('serial_number','SYNTHETIC-PC-002'));
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(other_item||jsonb_build_object('source_row',1)));
    raise exception using errcode='XX000',message='intake header accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_import(mixed,jsonb_build_array(other_item,other_item||jsonb_build_object('asset_id',gen_random_uuid(),'source_key','PC.XLSM|COMPUTO','source_row',3,'fields',jsonb_build_object('serial_number','SYNTHETIC-PC-003'))));
    raise exception using errcode='XX000',message='mixed intake accepted';
  exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.inventory_assets where id=b) or exists(select 1 from public.inventory_imports where id=mixed) then raise exception 'mixed intake did not roll back'; end if;
  perform public.inventory_save_record(gen_random_uuid(),'asset',a,1,'{"serial_number":"SYNTHETIC-CHANGED"}');
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(item||jsonb_build_object('asset_id',b,'fields',jsonb_build_object('serial_number','SYNTHETIC-PC-001'))));
    raise exception using errcode='XX000',message='historical intake serial accepted';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(other_item));
    raise exception using errcode='XX000',message='member intake accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(other_item));
    raise exception using errcode='XX000',message='HR intake accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;


-- Confirm only a first, individually reviewed battery relationship without
-- custody. Preserve source lineage and never resurrect an ended relationship.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare p uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); b2 uuid:=gen_random_uuid();
  person uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); link_id uuid; assign_id uuid; snap jsonb;
begin
  perform public.inventory_save_record(gen_random_uuid(),'asset',p,0,'{"category_code":"scanner","operational_state":"operational","serial_number":"SYNTHETIC-SCAN"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',b,0,'{"category_code":"battery","operational_state":"operational","serial_number":"SYNTHETIC-BAT","asset_tag":"TAG-BAT"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',b2,0,'{"category_code":"battery","operational_state":"unknown","serial_number":"SYNTHETIC-BAT2"}');
  snap:=public.inventory_import_snapshot();
  if not exists(select 1 from jsonb_array_elements(snap->'assets') x where x->>'id'=b::text and x->>'operational_state'='operational'
    and x->'assigned'='false'::jsonb and x->'linked_before'='false'::jsonb and x->'current_parent_id'='null'::jsonb)
    or exists(select 1 from jsonb_array_elements(snap->'assets') x where x ? 'person_id' or x ? 'assigned_by') then
    raise exception 'incomplete or excessive custody snapshot'; end if;
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),2,p,b,1,1);
    raise exception using errcode='XX000',message='header accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b,2,1);
    raise exception using errcode='XX000',message='stale parent accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b2,1,1);
    raise exception using errcode='XX000',message='nonoperational child accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,b,p,1,1);
    raise exception using errcode='XX000',message='wrong categories accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_save_record(gen_random_uuid(),'person',person,0,'{"display_name":"Synthetic"}');
  assign_id:=public.inventory_operation(gen_random_uuid(),'assign',p,person);
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b,1,1);
    raise exception using errcode='XX000',message='assigned parent accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'return',p,assign_id);
  assign_id:=public.inventory_operation(gen_random_uuid(),'assign',b,person);
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b,1,1);
    raise exception using errcode='XX000',message='assigned battery accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'return',b,assign_id);
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_confirm_battery_link(req,3,p,b,1,1);
    raise exception using errcode='XX000',message='member import accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_confirm_battery_link(req,3,p,b,1,1);
    raise exception using errcode='XX000',message='HR import accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
  link_id:=public.inventory_confirm_battery_link(req,3,p,b,1,1);
  if link_id is null or public.inventory_confirm_battery_link(req,3,p,b,1,1) is distinct from link_id
    or not exists(select 1 from public.inventory_asset_links where id=link_id and parent_asset_id=p and child_asset_id=b and unlinked_at is null)
    or not exists(select 1 from public.inventory_audit where request_id=req and result_id=link_id
      and import_source_key='ESCANER.XLSX|BATERIAS' and import_source_row=3 and import_parent_revision=1 and import_child_revision=1)
    or exists(select 1 from public.inventory_assignments where asset_id in (p,b) and returned_at is null) then
    raise exception 'source lineage, link or retry invalid'; end if;
  snap:=public.inventory_import_snapshot();
  if not exists(select 1 from jsonb_array_elements(snap->'assets') x where x->>'id'=b::text and x->'linked_before'='true'::jsonb and x->>'current_parent_id'=p::text) then raise exception 'link not reflected in snapshot'; end if;
  begin
    perform public.inventory_confirm_battery_link(req,4,p,b,1,1);
    raise exception using errcode='XX000',message='changed source retry accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_operation(req,'link',p,b);
    raise exception using errcode='XX000',message='manual request replayed imported link';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b,1,1);
    raise exception using errcode='XX000',message='duplicated current link';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'unlink',p,link_id);
  if public.inventory_confirm_battery_link(req,3,p,b,1,1) is distinct from link_id then raise exception 'retry after manual unlink invalid'; end if;
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b,1,1);
    raise exception using errcode='XX000',message='closed history resurrected';
  exception when invalid_parameter_value then null; end;
  snap:=public.inventory_import_snapshot();
  if not exists(select 1 from jsonb_array_elements(snap->'assets') x where x->>'id'=b::text and x->'linked_before'='true'::jsonb and x->'current_parent_id'='null'::jsonb)
    or exists(select 1 from public.inventory_asset_links where child_asset_id=b and unlinked_at is null) then raise exception 'history lost or resurrected'; end if;
end; $$;
rollback;

-- Server rejects ambiguous current and historical serials and duplicate folios.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
declare p uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); duplicate uuid:=gen_random_uuid(); h uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
begin
  perform public.inventory_save_record(gen_random_uuid(),'asset',p,0,'{"category_code":"scanner","operational_state":"operational","serial_number":"SYNTHETIC-SCAN"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',b,0,'{"category_code":"battery","operational_state":"operational","serial_number":"SYNTHETIC-BAT","asset_tag":"TAG-BAT"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',duplicate,0,'{"category_code":"phone","operational_state":"operational","serial_number":"synthetic-bat"}');
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b,1,1);
    raise exception using errcode='XX000',message='ambiguous current series accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_save_record(gen_random_uuid(),'asset',duplicate,1,'{"serial_number":"OTHER"}');
  perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(jsonb_build_object('action','new','source_key','ESCANER.XLSX|RENTA','source_row',3,'asset_id',h,'expected_revision',0,'expected_baseline_revision',0,'fields',jsonb_build_object('serial_number','HIST-SCAN'))));
  perform public.inventory_save_record(gen_random_uuid(),'asset',h,1,'{"serial_number":"CHANGED"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',p,1,'{"serial_number":"HIST-SCAN"}');
  begin
    perform public.inventory_confirm_battery_link(gen_random_uuid(),3,p,b,2,1);
    raise exception using errcode='XX000',message='ambiguous historical series accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_save_record(gen_random_uuid(),'asset',p,2,'{"serial_number":"SYNTHETIC-SCAN"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',other,0,'{"category_code":"battery","operational_state":"unknown","serial_number":"OTHER-BAT","asset_tag":"tag-bat"}');
  -- El folio manual de una categoría automática se sustituye por uno generado
  -- y distinto: la ambigüedad de folios ya no se puede crear por la RPC.
  if (select asset_tag from public.inventory_assets where id=other) is null
     or (select asset_tag from public.inventory_assets where id=other)=(select asset_tag from public.inventory_assets where id=b) then
    raise exception 'automatic folio was not distinct';
  end if;
  if exists(select 1 from public.inventory_asset_links where child_asset_id=b) then raise exception 'rejected relationship persisted'; end if;
end; $$;
rollback;


-- A SIM is not inferred from its declared series or phone. Exact ICCID
-- lookup is admin-only and returns minimal metadata; first link is audited.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $sim_smoke$
declare p uuid:=gen_random_uuid(); sim uuid:=gen_random_uuid(); sim2 uuid:=gen_random_uuid();
  req uuid:=gen_random_uuid(); link_id uuid; result jsonb;
begin
  perform public.inventory_save_record(gen_random_uuid(),'asset',p,0,'{"category_code":"phone","operational_state":"operational","serial_number":"SYNTHETIC-PHONE"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',sim,0,'{"category_code":"sim","operational_state":"operational","asset_tag":"SYNTHETIC-SIM"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',sim2,0,'{"category_code":"sim","operational_state":"operational"}');
  begin
    perform public.inventory_confirm_sim_link(req,3,p,sim,1,1);
    raise exception using errcode='XX000',message='SIM without ICCID accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_save_identifiers(gen_random_uuid(),sim,1,'{"iccid":"00000000000000000001","phone_number":"+520000000000"}');
  perform public.inventory_save_identifiers(gen_random_uuid(),sim2,1,'{"iccid":"00000000000000000002"}');
  result:=public.inventory_verify_sim('00000000000000000001','+520000000000');
  if result is distinct from jsonb_build_object('id',sim,'revision',2,'asset_tag','SYNTHETIC-SIM')
     or public.inventory_verify_sim('00000000000000000001','+520000000001') is not null
     or public.inventory_verify_sim('00000000000000000009',null) is not null then raise exception 'SIM lookup incorrect or excessive'; end if;
  begin
    perform public.inventory_verify_sim('123',null);
    raise exception using errcode='XX000',message='invalid ICCID accepted';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_verify_sim('00000000000000000001',null);
    raise exception using errcode='XX000',message='member SIM lookup accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_confirm_sim_link(req,3,p,sim,1,2);
    raise exception using errcode='XX000',message='member SIM link accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_verify_sim('00000000000000000001',null);
    raise exception using errcode='XX000',message='HR SIM lookup accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
  begin
    perform public.inventory_confirm_sim_link(req,3,p,sim,1,1);
    raise exception using errcode='XX000',message='stale SIM accepted';
  exception when serialization_failure then null; end;
  link_id:=public.inventory_confirm_sim_link(req,3,p,sim,1,2);
  if link_id is null or public.inventory_confirm_sim_link(req,3,p,sim,1,2) is distinct from link_id
     or not exists(select 1 from public.inventory_audit where request_id=req and import_source_key='ESCANER.XLSX|SIM' and import_source_row=3 and import_child_revision=2)
     or not exists(select 1 from public.inventory_asset_links where id=link_id and parent_asset_id=p and child_asset_id=sim)
     or not exists(select 1 from public.inventory_identifiers where asset_id=sim and kind='phone_number' and value='+520000000000')
     or public.inventory_verify_sim('00000000000000000001',null) is not null
     or exists(select 1 from public.inventory_assignments where asset_id in (p,sim)) then raise exception 'SIM link changed identity or custody'; end if;
  begin
    perform public.inventory_confirm_battery_link(req,3,p,sim,1,2);
    raise exception using errcode='XX000',message='source retry crossed';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_sim_link(gen_random_uuid(),4,p,sim2,1,2);
    raise exception using errcode='XX000',message='second SIM on occupied parent accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'unlink',p,link_id);
  if public.inventory_verify_sim('00000000000000000001',null) is not null then raise exception 'closed SIM offered by lookup'; end if;
  begin
    perform public.inventory_confirm_sim_link(gen_random_uuid(),3,p,sim,1,2);
    raise exception using errcode='XX000',message='closed SIM resurrected';
  exception when invalid_parameter_value then null; end;
  if public.inventory_confirm_sim_link(req,3,p,sim,1,2) is distinct from link_id then raise exception 'SIM historical retry lost'; end if;
end
$sim_smoke$;
rollback;

-- Catalog-only accessory import: admin, provenance, replay and no stock.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $product_smoke$
declare item uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
  origin text:='IMPRESORA.XLSX|CABLE DE LINEA';
  label text:='Synthetic catalog cable'; part text:='SYNTHETIC-PART-0001';
  snap jsonb; before_stock bigint; before_moves bigint;
begin
  select count(*) into before_stock from public.inventory_stock;
  select count(*) into before_moves from public.inventory_stock_movements;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_confirm_product_import(req,origin,3,item,label,part);
    raise exception using errcode='XX000',message='member product import accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_confirm_product_import(req,origin,3,item,label,part);
    raise exception using errcode='XX000',message='HR product import accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
  begin
    perform public.inventory_confirm_product_import(req,'PC.XLSM|HISTORICO',3,item,label,part);
    raise exception using errcode='XX000',message='invalid source product import accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_product_import(req,origin,3,item,label,'N/A');
    raise exception using errcode='XX000',message='placeholder P/N accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_confirm_product_import(req,origin,3,item,label,part) is distinct from item
    or public.inventory_confirm_product_import(req,origin,3,item,label,part) is distinct from item then raise exception 'product retry failed'; end if;
  if not exists(select 1 from public.inventory_record_audit where request_id=req and record_id=item and entity='product'
    and import_source_key=origin and import_source_row=3 and new_revision=1) then raise exception 'missing product provenance'; end if;
  snap:=public.inventory_import_snapshot();
  if not exists(select 1 from jsonb_array_elements(snap->'products') x where x->>'id'=item::text and x->>'category_code'='accessory'
    and x->>'part_number'=part and x->'active'='true'::jsonb) then raise exception 'catalog snapshot incorrect'; end if;
  begin
    perform import_part_hash from public.inventory_record_audit;
    raise exception using errcode='XX000',message='private part hash visible';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_confirm_product_import(req,origin,4,item,label,part);
    raise exception using errcode='XX000',message='source row replay accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(req,'product',item,0,jsonb_build_object('category_code','accessory','label',label,'part_number',part));
    raise exception using errcode='XX000',message='manual replay of import accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_confirm_product_import(gen_random_uuid(),origin,4,gen_random_uuid(),'Different description',lower(part));
    raise exception using errcode='XX000',message='duplicate P/N accepted';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_confirm_product_import(gen_random_uuid(),origin,4,gen_random_uuid(),lower(label),'OTHER-PART');
    raise exception using errcode='XX000',message='duplicate description accepted';
  exception when unique_violation then null; end;
  perform public.inventory_save_record(gen_random_uuid(),'product',item,1,'{"label":"Edited description","part_number":"EDITED-PART"}');
  begin
    perform public.inventory_confirm_product_import(gen_random_uuid(),origin,4,gen_random_uuid(),label,part);
    raise exception using errcode='XX000',message='old imported P/N duplicated';
  exception when unique_violation then null; end;
  if public.inventory_confirm_product_import(req,origin,3,item,label,part) is distinct from item then raise exception 'historic product replay failed'; end if;
  if (select count(*) from public.inventory_stock)<>before_stock or (select count(*) from public.inventory_stock_movements)<>before_moves then
    raise exception 'catalog import wrote stock'; end if;
end
$product_smoke$;
rollback;

-- 4H: exact location, including inactive and unlocated, never inferred custody.
begin;
insert into public.inventory_locations(id,name,active) values
 ('ee100000-0000-4000-8000-000000000001','Synthetic same location',true),
 ('ee100000-0000-4000-8000-000000000002','Synthetic same location',false);
insert into public.inventory_assets(id,category_code,serial_number,operational_state,location_id) values
 ('ee200000-0000-4000-8000-000000000001','scanner','SYNTHETIC-LOC-1','operational','ee100000-0000-4000-8000-000000000001'),
 ('ee200000-0000-4000-8000-000000000002','scanner','SYNTHETIC-LOC-2','operational','ee100000-0000-4000-8000-000000000002'),
 ('ee200000-0000-4000-8000-000000000003','scanner','SYNTHETIC-LOC-3','operational',null);
insert into public.inventory_products(id,category_code,label,part_number) values
 ('ee300000-0000-4000-8000-000000000001','accessory','Synthetic location product','LOC-PART');
insert into public.inventory_stock(id,product_id,location_id,quantity) values
 ('ee400000-0000-4000-8000-000000000001','ee300000-0000-4000-8000-000000000001','ee100000-0000-4000-8000-000000000001',2),
 ('ee400000-0000-4000-8000-000000000002','ee300000-0000-4000-8000-000000000001','ee100000-0000-4000-8000-000000000002',3);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $location_filters$
declare a uuid:='ee100000-0000-4000-8000-000000000001'; b uuid:='ee100000-0000-4000-8000-000000000002';
  p jsonb;
begin
  p:=public.inventory_asset_page('SYNTHETIC-LOC','scanner','operational',null,b,false);
  if jsonb_array_length(p->'rows')<>1 or p#>>'{rows,0,location_id}'<>b::text
    or p#>'{rows,0,location_active}' is distinct from 'false'::jsonb then raise exception 'inactive exact location failed'; end if;
  p:=public.inventory_asset_page('SYNTHETIC-LOC','scanner','operational',null,null,true);
  if jsonb_array_length(p->'rows')<>1 or p#>'{rows,0,location_id}' is distinct from 'null'::jsonb
    or p#>'{rows,0,location_name}' is distinct from 'null'::jsonb then raise exception 'unlocated filter failed'; end if;
  p:=public.inventory_asset_page('SYNTHETIC-LOC','scanner','operational',null,a,false);
  if jsonb_array_length(p->'rows')<>1 or p#>>'{rows,0,location_id}'<>a::text then raise exception 'active exact location failed'; end if;
  p:=public.inventory_asset_page('SYNTHETIC-LOC','scanner','operational',(p#>>'{rows,0,id}')::uuid,a,false);
  if jsonb_array_length(p->'rows')<>0 then raise exception 'location pagination failed'; end if;
  p:=public.inventory_asset_page('SYNTHETIC-LOC','scanner','operational',null);
  if jsonb_array_length(p->'rows')<>3 then raise exception 'unfiltered default changed'; end if;
  p:=public.inventory_asset_page('SYNTHETIC-LOC','scanner','operational',null,gen_random_uuid(),false);
  if jsonb_array_length(p->'rows')<>0 then raise exception 'unknown location broadened results'; end if;
  begin
    perform public.inventory_asset_page('',null,null,null,a,true);
    raise exception using errcode='XX000',message='contradictory filter accepted';
  exception when invalid_parameter_value then null; end;
  p:=public.inventory_stock_page('LOC-PART',null,b);
  if jsonb_array_length(p->'rows')<>1 or p#>>'{rows,0,location_id}'<>b::text
    or p#>>'{rows,0,quantity}'<>'3' then raise exception 'stock inactive exact location failed'; end if;
  p:=public.inventory_stock_page('LOC-PART',(p#>>'{rows,0,id}')::uuid,b);
  if jsonb_array_length(p->'rows')<>0 then raise exception 'stock location pagination failed'; end if;
  p:=public.inventory_stock_page('LOC-PART',null);
  if jsonb_array_length(p->'rows')<>2 then raise exception 'stock default changed'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_asset_page('',null,null,null,b,false);
    raise exception using errcode='XX000',message='HR filtered assets accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_stock_page('',null,b);
    raise exception using errcode='XX000',message='HR filtered stock accepted';
  exception when insufficient_privilege then null; end;
end
$location_filters$;
rollback;

-- 4I: immutable controlled retirement; no generic state edit or reimport can bypass it.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $retirement_smoke$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); lost uuid:=gen_random_uuid(); person uuid:=gen_random_uuid();
  req uuid:=gen_random_uuid(); assn uuid; link_id uuid; snap jsonb; data jsonb; row_data jsonb;
begin
  perform public.inventory_save_record(gen_random_uuid(),'asset',a,0,'{"category_code":"scanner","operational_state":"operational","serial_number":"SYNTHETIC-RETIRE","asset_tag":"RET-TAG"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',b,0,'{"category_code":"battery","operational_state":"operational","serial_number":"SYNTHETIC-RET-BAT"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',lost,0,'{"category_code":"scanner","operational_state":"lost"}');
  perform public.inventory_save_record(gen_random_uuid(),'person',person,0,'{"display_name":"Synthetic retirement fixture"}');
  perform public.inventory_save_identifiers(gen_random_uuid(),a,1,'{"imei1":"000000000000001"}');
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',gen_random_uuid(),0,'{"category_code":"scanner","operational_state":"retired"}');
    raise exception using errcode='XX000',message='generic retired creation accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,2,'{"operational_state":"retired"}');
    raise exception using errcode='XX000',message='generic retirement accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_retire_asset(req,lost,1,'obsolete');
    raise exception using errcode='XX000',message='lost asset retired';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_retire_asset(req,a,2,'unsupported');
    raise exception using errcode='XX000',message='unsupported retirement reason accepted';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_retire_asset(req,a,2,'obsolete');
    raise exception using errcode='XX000',message='member retirement accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_retire_asset(req,a,2,'obsolete');
    raise exception using errcode='XX000',message='HR retirement accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
  assn:=public.inventory_operation(gen_random_uuid(),'assign',a,person);
  begin
    perform public.inventory_retire_asset(req,a,2,'obsolete');
    raise exception using errcode='XX000',message='assigned asset retired';
  exception when invalid_parameter_value then null; end;
  link_id:=public.inventory_operation(gen_random_uuid(),'link',a,b);
  begin
    perform public.inventory_retire_asset(req,b,1,'obsolete');
    raise exception using errcode='XX000',message='linked child retired';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'return',a,assn);
  begin
    perform public.inventory_retire_asset(req,a,2,'obsolete');
    raise exception using errcode='XX000',message='parent with unassigned link retired';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'unlink',a,link_id);
  begin
    perform public.inventory_retire_asset(req,a,1,'obsolete');
    raise exception using errcode='XX000',message='stale retirement accepted';
  exception when serialization_failure then null; end;
  if public.inventory_retire_asset(req,a,2,'obsolete')<>3 or public.inventory_retire_asset(req,a,2,'obsolete')<>3 then
    raise exception 'retirement retry incorrect'; end if;
  if not exists(select 1 from public.inventory_assets where id=a and operational_state='retired' and revision=3 and serial_number='SYNTHETIC-RETIRE' and asset_tag='RET-TAG')
    or not exists(select 1 from public.inventory_identifiers where asset_id=a and kind='imei1' and value='000000000000001')
    or not exists(select 1 from public.inventory_assignments where id=assn and returned_at is not null)
    or not exists(select 1 from public.inventory_asset_links where id=link_id and unlinked_at is not null)
    or not exists(select 1 from public.inventory_record_audit where request_id=req and record_id=a and previous_revision=2 and new_revision=3
      and retirement_reason='obsolete' and retirement_previous_state='operational' and actor_id=auth.uid()) then
    raise exception 'retirement history or audit missing'; end if;
  data:=public.inventory_asset_detail(a);
  if data#>>'{retirement,request_id}'<>req::text or data#>>'{retirement,reason}'<>'obsolete' or data#>>'{retirement,previous_state}'<>'operational'
    or jsonb_array_length(data->'custody')<>0 or jsonb_array_length(data->'links')<>0 or jsonb_array_length(data->'history')<>1 then
    raise exception 'retired detail incorrect'; end if;
  snap:=public.inventory_import_snapshot();
  if not exists(select 1 from jsonb_array_elements(snap->'assets') x where x->>'id'=a::text and x->>'operational_state'='retired') then
    raise exception 'retired identity lost from snapshot'; end if;
  begin
    perform public.inventory_retire_asset(req,a,2,'irreparable');
    raise exception using errcode='XX000',message='different reason replay accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_retire_asset(gen_random_uuid(),a,3,'obsolete');
    raise exception using errcode='XX000',message='second retirement accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,3,'{"operational_state":"operational"}');
    raise exception using errcode='XX000',message='generic reactivation accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',a,3,'{"serial_number":"CHANGED"}');
    raise exception using errcode='XX000',message='retired identity altered';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),a,3,'{"imei1":null}');
    raise exception using errcode='XX000',message='retired identifier removed';
  exception when invalid_parameter_value then null; end;
  row_data:=jsonb_build_object('action','match','source_key','ESCANER.XLSX|RENTA','source_row',3,'asset_id',a,'expected_revision',3,
    'expected_baseline_revision',0,'fields',jsonb_build_object('serial_number','SYNTHETIC-RETIRE'));
  begin
    perform public.inventory_confirm_import(gen_random_uuid(),jsonb_build_array(row_data));
    raise exception using errcode='XX000',message='retired match reimport accepted';
  exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.inventory_import_baselines where asset_id=a) then raise exception 'retired baseline altered'; end if;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',a,person);
    raise exception using errcode='XX000',message='retired assigned';
  exception when raise_exception then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'link',a,b);
    raise exception using errcode='XX000',message='retired linked';
  exception when raise_exception then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
  begin
    perform public.inventory_retire_asset(req,a,2,'obsolete');
    raise exception using errcode='XX000',message='other actor replay accepted';
  exception when invalid_parameter_value then null; end;
end
$retirement_smoke$;
rollback;

-- Phase 4J: explicit, immutable location transfers and history pagination.
begin;
insert into public.inventory_locations(id,name,active) values
 ('ef100000-0000-4000-8000-000000000001','Synthetic same location',true),
 ('ef100000-0000-4000-8000-000000000002','Synthetic same location',true),
 ('ef100000-0000-4000-8000-000000000003','Synthetic inactive',false);
insert into public.inventory_assets(id,category_code,serial_number,operational_state,location_id) values
 ('ef200000-0000-4000-8000-000000000001','scanner','SYNTHETIC-TRANSFER','operational','ef100000-0000-4000-8000-000000000003'),
 ('ef200000-0000-4000-8000-000000000002','battery','SYNTHETIC-TRANSFER-BAT','operational',null),
 ('ef200000-0000-4000-8000-000000000003','scanner','SYNTHETIC-TRANSFER-LOST','lost',null);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $transfer_smoke$
declare a uuid:='ef100000-0000-4000-8000-000000000001'; b uuid:='ef100000-0000-4000-8000-000000000002';
  inactive uuid:='ef100000-0000-4000-8000-000000000003'; item uuid:='ef200000-0000-4000-8000-000000000001';
  battery uuid:='ef200000-0000-4000-8000-000000000002'; lost uuid:='ef200000-0000-4000-8000-000000000003';
  req uuid:=gen_random_uuid(); peer_link uuid; p jsonb; prior uuid; target uuid; rev bigint; i integer;
begin
  -- Other descriptive corrections remain possible with an inactive origin.
  if public.inventory_save_record(gen_random_uuid(),'asset',item,1,'{"brand":"Synthetic brand"}')<>2 then raise exception 'inactive origin blocked ordinary correction'; end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',item,2,jsonb_build_object('location_id',a));
    raise exception using errcode='XX000',message='generic location bypass accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_asset(req,item,2,inactive,inactive,'correction');
    raise exception using errcode='XX000',message='same location accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_asset(req,item,2,inactive,null,'relocation');
    raise exception using errcode='XX000',message='relocation to no location accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_asset(req,item,2,a,b,'relocation');
    raise exception using errcode='XX000',message='stale origin accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.inventory_transfer_asset(req,lost,1,null,b,'register');
    raise exception using errcode='XX000',message='lost asset transfer accepted';
  exception when invalid_parameter_value then null; end;
  peer_link:=public.inventory_operation(gen_random_uuid(),'link',item,battery);
  begin
    perform public.inventory_transfer_asset(req,item,2,inactive,b,'relocation');
    raise exception using errcode='XX000',message='linked parent transfer accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_asset(req,battery,1,null,b,'register');
    raise exception using errcode='XX000',message='linked child transfer accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'unlink',item,peer_link);
  if public.inventory_transfer_asset(req,item,2,inactive,a,'relocation')<>3
    or public.inventory_transfer_asset(req,item,2,inactive,a,'relocation')<>3 then raise exception 'transfer retry failed'; end if;
  begin
    perform public.inventory_transfer_asset(req,item,2,inactive,b,'relocation');
    raise exception using errcode='XX000',message='changed destination replay accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_asset(gen_random_uuid(),item,3,a,inactive,'relocation');
    raise exception using errcode='XX000',message='inactive destination accepted';
  exception when invalid_parameter_value then null; end;
  if not exists(select 1 from public.inventory_record_audit where request_id=req and record_id=item and transfer_from_id=inactive and transfer_to_id=a and transfer_reason='relocation' and actor_id=auth.uid()) then
    raise exception 'transfer provenance missing'; end if;
  if public.inventory_transfer_asset(gen_random_uuid(),item,3,a,null,'correction')<>4 then raise exception 'correction to null failed'; end if;
  if public.inventory_transfer_asset(gen_random_uuid(),item,4,null,b,'register')<>5 then raise exception 'initial location registration failed'; end if;
  prior:=b;rev:=5;
  for i in 1..24 loop
    target:=case when prior=a then b else a end;
    rev:=public.inventory_transfer_asset(gen_random_uuid(),item,rev,prior,target,'relocation');prior:=target;
  end loop;
  p:=public.inventory_transfer_history(item,null);
  if jsonb_array_length(p->'rows')<>25 or (p->>'more')::boolean is not true
    or (p#>>'{rows,0,new_revision}')::bigint<>rev then raise exception 'history first page incorrect'; end if;
  p:=public.inventory_transfer_history(item,(p#>>'{rows,24,new_revision}')::bigint);
  if jsonb_array_length(p->'rows')<>2 or (p->>'more')::boolean is not false
    or p#>>'{rows,1,request_id}'<>req::text or p#>>'{rows,1,from_name}'<>'Synthetic inactive' then raise exception 'history cursor incorrect'; end if;
  if not exists(select 1 from public.inventory_assets where id=item and location_id=prior and revision=rev and operational_state='operational' and serial_number='SYNTHETIC-TRANSFER')
    or not exists(select 1 from public.inventory_asset_links where id=peer_link and unlinked_at is not null)
    or exists(select 1 from public.inventory_assignments where asset_id=item) then raise exception 'transfer altered nonlocation state'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  begin
    perform public.inventory_transfer_asset(gen_random_uuid(),item,rev,prior,null,'correction');
    raise exception using errcode='XX000',message='HR transfer accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_transfer_history(item,null);
    raise exception using errcode='XX000',message='HR transfer history accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
  begin
    perform public.inventory_transfer_asset(req,item,2,inactive,a,'relocation');
    raise exception using errcode='XX000',message='other actor transfer replay accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_retire_asset(gen_random_uuid(),item,rev,'obsolete');
  begin
    perform public.inventory_transfer_asset(gen_random_uuid(),item,rev+1,prior,null,'correction');
    raise exception using errcode='XX000',message='retired asset transfer accepted';
  exception when invalid_parameter_value then null; end;
end
$transfer_smoke$;
rollback;


-- Phase 4K: reconstruct only positive intersections of recorded intervals.
begin;
insert into public.inventory_people(id,display_name,active) values
 ('fa100000-0000-4000-8000-000000000001','Synthetic A',true),
 ('fa100000-0000-4000-8000-000000000002','Synthetic B',false);
insert into public.inventory_assets(id,category_code,operational_state) values
 ('fa200000-0000-4000-8000-000000000001','scanner','operational'),
 ('fa200000-0000-4000-8000-000000000002','battery','operational'),
 ('fa200000-0000-4000-8000-000000000003','scanner','operational'),
 ('fa200000-0000-4000-8000-000000000004','battery','operational');
do $custody_fixture$
declare a uuid:='fa200000-0000-4000-8000-000000000001'; b uuid:='fa200000-0000-4000-8000-000000000002';
  c uuid:='fa200000-0000-4000-8000-000000000003'; other uuid:='fa200000-0000-4000-8000-000000000004';
  p uuid:='fa100000-0000-4000-8000-000000000001'; p2 uuid:='fa100000-0000-4000-8000-000000000002';
  actor uuid:='00000000-0000-4000-8000-000000000001'; i int; dt timestamptz;
begin
  -- 26 closed assignments to the same parent; first starts at touching boundary.
  for i in 0..25 loop
    dt:='2020-01-01 00:00+00'::timestamptz + i*interval '1 day';
    insert into public.inventory_assignments(asset_id,person_id,assigned_at,assigned_by,returned_at,returned_by)
    values(a,p,dt,actor,dt+interval '1 hour',actor);
  end loop;
  -- Exactly 25 of the 26 assignments intersect this link: first only touches.
  insert into public.inventory_asset_links(parent_asset_id,child_asset_id,linked_at,linked_by,unlinked_at,unlinked_by)
  values(a,b,'2020-01-01 01:00+00',actor,'2020-01-26 00:30+00',actor),
        (a,other,'2020-01-01 01:00+00',actor,'2020-01-01 01:00+00',actor),
        (a,b,'2020-02-01 00:00+00',actor,'2020-02-02 00:00+00',actor);
  -- Closed link begins during parent assignment and parent returns first.
  insert into public.inventory_assignments(asset_id,person_id,assigned_at,assigned_by,returned_at,returned_by)
  values(c,p,'2020-03-01 00:00+00',actor,'2020-03-03 00:00+00',actor),
        (b,p,'2020-04-01 00:00+00',actor,'2020-04-02 00:00+00',actor),
        (c,p,'2020-03-05 00:00+00',actor,'2020-03-05 00:00+00',actor);
  insert into public.inventory_asset_links(parent_asset_id,child_asset_id,linked_at,linked_by,unlinked_at,unlinked_by)
  values(c,b,'2020-03-02 00:00+00',actor,'2020-03-06 00:00+00',actor);
  -- Open intersection for an inactive historical person.
  insert into public.inventory_assignments(asset_id,person_id,assigned_at,assigned_by)
  values(c,p2,'2020-05-01 00:00+00',actor);
  insert into public.inventory_asset_links(parent_asset_id,child_asset_id,linked_at,linked_by)
  values(c,b,'2020-05-02 00:00+00',actor);
end
$custody_fixture$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $custody_history_smoke$
declare a uuid:='fa200000-0000-4000-8000-000000000001'; b uuid:='fa200000-0000-4000-8000-000000000002';
  c uuid:='fa200000-0000-4000-8000-000000000003'; other uuid:='fa200000-0000-4000-8000-000000000004';
  p uuid:='fa100000-0000-4000-8000-000000000001'; p2 uuid:='fa100000-0000-4000-8000-000000000002';
  data jsonb; second_page jsonb; i int;
begin
  data:=public.inventory_linked_custody_history(b,null,0);
  if jsonb_array_length(data->'rows')<>25 or (data->>'more')::boolean is not true
    or data#>>'{rows,0,person_id}' is distinct from p2::text or data#>>'{rows,0,ended_at}' is not null
    or (data#>>'{rows,0,started_at}')::timestamptz is distinct from '2020-05-02 00:00+00'::timestamptz
    or (data#>>'{rows,1,started_at}')::timestamptz is distinct from '2020-03-02 00:00+00'::timestamptz
    or (data#>>'{rows,1,ended_at}')::timestamptz is distinct from '2020-03-03 00:00+00'::timestamptz
    or (data#>>'{rows,2,ended_at}')::timestamptz is distinct from '2020-01-26 00:30+00'::timestamptz
    or data#>>'{rows,1,parent,id}' is distinct from c::text
    or data#>>'{rows,1,child,id}' is distinct from b::text then raise exception 'incorrect derived intervals'; end if;
  second_page:=public.inventory_linked_custody_history(b,null,25);
  if jsonb_array_length(second_page->'rows')<>2 or (second_page->>'more')::boolean is not false
    or (second_page#>>'{rows,1,started_at}')::timestamptz is distinct from '2020-01-02 00:00+00'::timestamptz then
    raise exception 'incorrect custody pagination or touching interval'; end if;
  if exists(select 1 from jsonb_array_elements(data->'rows') r join jsonb_array_elements(second_page->'rows') t
    on r->>'link_id'=t->>'link_id' and r->>'assignment_id'=t->>'assignment_id') then raise exception 'duplicate custody page'; end if;
  data:=public.inventory_linked_custody_history(null,p,0);
  if jsonb_array_length(data->'rows')<>25 or (data->>'more')::boolean is not true
    or exists(select 1 from jsonb_array_elements(data->'rows') r where r->>'person_id'<>p::text or r->>'child_asset_id'<>b::text)
    then raise exception 'incorrect person scope'; end if;
  if jsonb_array_length(public.inventory_linked_custody_history(null,p,25)->'rows')<>1
    or jsonb_array_length(public.inventory_linked_custody_history(null,p2,0)->'rows')<>1
    or jsonb_array_length(public.inventory_linked_custody_history(other,null,0)->'rows')<>0
    or jsonb_array_length(public.inventory_linked_custody_history(a,null,0)->'rows')<>0
    or public.inventory_linked_custody_history(gen_random_uuid(),null,0) is not null
    or public.inventory_linked_custody_history(null,gen_random_uuid(),0) is not null then raise exception 'incorrect narrow scope'; end if;
  begin
    perform public.inventory_linked_custody_history(b,p,0);
    raise exception using errcode='XX000',message='ambiguous custody scope accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_linked_custody_history(null,null,0);
    raise exception using errcode='XX000',message='unbounded custody scope accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_linked_custody_history(b,null,1);
    raise exception using errcode='XX000',message='invalid custody page accepted';
  exception when invalid_parameter_value then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    if i in (1,3,5) then
      if jsonb_array_length(public.inventory_linked_custody_history(b,null,0)->'rows')<>25 then raise exception 'authorized custody read failed'; end if;
    else
      begin
        perform public.inventory_linked_custody_history(b,null,0);
        raise exception using errcode='XX000',message='unauthorized custody read accepted';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end
$custody_history_smoke$;
set local role anon;
do $custody_anon$
begin
  begin
    perform public.inventory_linked_custody_history('fa200000-0000-4000-8000-000000000002',null,0);
    raise exception using errcode='XX000',message='anonymous custody history accepted';
  exception when insufficient_privilege then null; end;
end
$custody_anon$;
rollback;


-- Phase 5A: document preparations refer to an actual audited assignment event.
begin;
insert into public.inventory_people(id,display_name) values ('fb100000-0000-4000-8000-000000000001','Synthetic');
insert into public.inventory_assets(id,category_code,operational_state) values
 ('fb200000-0000-4000-8000-000000000001','scanner','operational'),
 ('fb200000-0000-4000-8000-000000000002','phone','operational'),
 ('fb200000-0000-4000-8000-000000000003','computer','operational'),
 ('fb200000-0000-4000-8000-000000000004','tablet','operational'),
 ('fb200000-0000-4000-8000-000000000005','scanner','operational');
-- Legacy assignment deliberately has no source operation.
insert into public.inventory_assignments(id,asset_id,person_id,assigned_by) values
 ('fb300000-0000-4000-8000-000000000001','fb200000-0000-4000-8000-000000000005',
 'fb100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $responsiva_smoke$
declare a uuid:='fb200000-0000-4000-8000-000000000001'; p uuid:='fb100000-0000-4000-8000-000000000001';
  movement uuid:=gen_random_uuid(); returned uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); ret_req uuid:=gen_random_uuid();
  assn uuid; second_assn uuid; peer uuid; peer_req uuid; m uuid; data jsonb; n int; i int; category text;
begin
  assn:=public.inventory_operation(movement,'assign',a,p);
  data:=public.inventory_responsiva_events(assn);
  if data->>'template_family' is distinct from 'scanner' or data->>'asset_id' is distinct from a::text
    or data->>'person_id' is distinct from p::text or jsonb_array_length(data->'events')<>1
    or data#>>'{events,0,movement_request_id}' is distinct from movement::text
    or data#>>'{events,0,direction}' is distinct from 'assign'
    or data#>'{events,0,draft}' is distinct from 'null'::jsonb then raise exception 'incorrect responsiva candidate'; end if;
  if public.inventory_create_responsiva_draft(req,assn,movement)<>req
    or public.inventory_create_responsiva_draft(req,assn,movement)<>req then raise exception 'draft retry failed'; end if;
  data:=public.inventory_responsiva_context(assn,movement,req);
  if data->>'draft_request_id' is distinct from req::text or data->>'assignment_id' is distinct from assn::text
    or data->>'asset_id' is distinct from a::text or data->>'person_id' is distinct from p::text
    or data->>'direction' is distinct from 'assign' or data->>'template_family' is distinct from 'scanner'
    or data#>>'{current_fields,employee_name}' is distinct from 'Synthetic'
    or (select count(*) from jsonb_object_keys(data->'current_fields'))<>6
    or (data->'current_fields') ?| array['dni','notes','chip_code','sim_serial','charger_serial','employee_code'] then
    raise exception 'incorrect local review context'; end if;
  if public.inventory_responsiva_context(assn,gen_random_uuid(),req) is not null
    or public.inventory_responsiva_context(assn,movement,gen_random_uuid()) is not null
    or public.inventory_responsiva_context(gen_random_uuid(),movement,req) is not null then raise exception 'context scope bypass'; end if;
  data:=public.inventory_responsiva_events(assn);
  if not exists(select 1 from public.inventory_responsiva_drafts where request_id=req and created_by=auth.uid() and movement_request_id=movement)
    or data#>>'{events,0,draft,request_id}' is distinct from req::text
    or data#>>'{events,0,draft,status}' is distinct from 'draft'
    or (data#>>'{events,0,draft,event_at}')::timestamptz is distinct from (select assigned_at from public.inventory_assignments where id=assn)
    then raise exception 'draft provenance missing'; end if;
  begin
    perform public.inventory_create_responsiva_draft(gen_random_uuid(),assn,movement);
    raise exception using errcode='XX000',message='duplicate draft accepted';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_create_responsiva_draft(gen_random_uuid(),assn,returned);
    raise exception using errcode='XX000',message='unrecorded return accepted';
  exception when invalid_parameter_value then null; end;
  begin
    update public.inventory_responsiva_drafts set status='draft' where request_id=req;
    raise exception using errcode='XX000',message='client draft update accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.inventory_responsiva_drafts where request_id=req;
    raise exception using errcode='XX000',message='client draft delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.inventory_responsiva_drafts(request_id,movement_request_id,assignment_id,direction,template_family,event_at,created_by)
    values(gen_random_uuid(),movement,assn,'assign','scanner',clock_timestamp(),auth.uid());
    raise exception using errcode='XX000',message='client draft insert accepted';
  exception when insufficient_privilege then null; end;
  perform public.inventory_operation(returned,'return',a,assn);
  if public.inventory_create_responsiva_draft(ret_req,assn,returned)<>ret_req then raise exception 'return draft failed'; end if;
  data:=public.inventory_responsiva_context(assn,returned,ret_req);
  if data->>'direction' is distinct from 'return' or (data->>'event_at')::timestamptz is distinct from
    (select returned_at from public.inventory_assignments where id=assn)
    or public.inventory_responsiva_context(assn,returned,req) is not null then raise exception 'incorrect return review'; end if;
  data:=public.inventory_responsiva_events(assn);
  if jsonb_array_length(data->'events')<>2 or data#>>'{events,1,draft,request_id}' is distinct from ret_req::text
    or data#>>'{events,1,direction}' is distinct from 'return' then raise exception 'return preparation missing'; end if;
  second_assn:=public.inventory_operation(gen_random_uuid(),'assign',a,p);
  begin
    perform public.inventory_create_responsiva_draft(gen_random_uuid(),second_assn,movement);
    raise exception using errcode='XX000',message='wrong assignment accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_create_responsiva_draft(req,assn,returned);
    raise exception using errcode='XX000',message='changed request accepted';
  exception when invalid_parameter_value then null; end;
  if not exists(select 1 from public.inventory_assignments where id=second_assn and returned_at is null)
    or (select count(*) from public.inventory_responsiva_drafts where assignment_id=assn)<>2 then raise exception 'custody or draft count changed'; end if;
  for i in 2..4 loop
    m:=gen_random_uuid();
    peer:=public.inventory_operation(m,'assign',('fb200000-0000-4000-8000-00000000000'||i)::uuid,p);
    data:=public.inventory_responsiva_events(peer);
    category:=case i when 2 then 'phone' when 3 then 'computer' else null end;
    if data->>'template_family' is distinct from category then raise exception 'wrong format family'; end if;
    if i=4 then
      if jsonb_array_length(data->'events')<>0 then raise exception 'unsupported candidate'; end if;
      begin
        perform public.inventory_create_responsiva_draft(gen_random_uuid(),peer,m);
        raise exception using errcode='XX000',message='unsupported format accepted';
      exception when invalid_parameter_value then null; end;
    else
      peer_req:=public.inventory_create_responsiva_draft(gen_random_uuid(),peer,m);
      data:=public.inventory_responsiva_context(peer,m,peer_req);
      if data->>'template_family' is distinct from category or
        (select count(*) from jsonb_object_keys(data->'current_fields'))<>7
        or (category='phone' and not (data->'current_fields' ?& array['imei1','imei2']))
        or (category='computer' and not (data->'current_fields' ?& array['model_number','device_name'])) then
        raise exception 'incorrect family suggestions'; end if;
    end if;
  end loop;
  if jsonb_array_length(public.inventory_responsiva_events('fb300000-0000-4000-8000-000000000001')->'events')<>0
    or public.inventory_responsiva_events(gen_random_uuid()) is not null then raise exception 'unaudited or nonexistent candidate'; end if;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_responsiva_drafts;
    if i in (1,3,5) then
      if n<>4 or jsonb_array_length(public.inventory_responsiva_events(assn)->'events')<>2
        or public.inventory_responsiva_context(assn,movement,req) is null then raise exception 'authorized draft read failed'; end if;
      if i<>1 then
        begin
          perform public.inventory_create_responsiva_draft(req,assn,movement);
          raise exception using errcode='XX000',message='other actor replay accepted';
        exception when invalid_parameter_value then null; end;
      end if;
    else
      if n<>0 then raise exception 'draft RLS bypass'; end if;
      begin
        perform public.inventory_responsiva_context(assn,movement,req);
        raise exception using errcode='XX000',message='unauthorized context accepted';
      exception when insufficient_privilege then null; end;
      begin
        perform public.inventory_responsiva_events(assn);
        raise exception using errcode='XX000',message='unauthorized event read accepted';
      exception when insufficient_privilege then null; end;
      begin
        perform public.inventory_create_responsiva_draft(gen_random_uuid(),assn,movement);
        raise exception using errcode='XX000',message='unauthorized draft accepted';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end
$responsiva_smoke$;

-- Signed PDF reference attestation; only synthetic identifiers, no SharePoint calls.
reset role;
insert into public.inventory_responsiva_sources(web_id,library_id,active) values
 ('fc100000-0000-4000-8000-000000000001','fc200000-0000-4000-8000-000000000001',true),
 ('fc100000-0000-4000-8000-000000000001','fc200000-0000-4000-8000-000000000002',false);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $reference_smoke$
declare d public.inventory_responsiva_drafts%rowtype; ret public.inventory_responsiva_drafts%rowtype;
  site uuid:='fc100000-0000-4000-8000-000000000001'; lib uuid:='fc200000-0000-4000-8000-000000000001';
  inactive uuid:='fc200000-0000-4000-8000-000000000002'; f uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
  data jsonb; i int; n int;
begin
  select * into strict d from public.inventory_responsiva_drafts where template_family='scanner' and direction='assign';
  select * into strict ret from public.inventory_responsiva_drafts where assignment_id=d.assignment_id and direction='return';
  data:=public.inventory_responsiva_reference(d.assignment_id,d.movement_request_id,d.request_id);
  if data->'reference' is distinct from 'null'::jsonb or jsonb_array_length(data->'sources')<>1
    or data#>>'{sources,0,library_id}' is distinct from lib::text then raise exception 'reference initial state'; end if;
  if public.inventory_responsiva_reference(d.assignment_id,ret.movement_request_id,d.request_id) is not null then
    raise exception 'reference scope accepted'; end if;
  begin
    perform public.inventory_register_responsiva_reference(r,d.assignment_id,d.movement_request_id,d.request_id,site,lib,f,false);
    raise exception using errcode='XX000',message='unconfirmed registration accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_register_responsiva_reference(r,d.assignment_id,ret.movement_request_id,d.request_id,site,lib,f,true);
    raise exception using errcode='XX000',message='wrong movement accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_register_responsiva_reference(r,d.assignment_id,d.movement_request_id,d.request_id,site,inactive,f,true);
    raise exception using errcode='XX000',message='inactive source accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_register_responsiva_reference(r,d.assignment_id,d.movement_request_id,d.request_id,site,gen_random_uuid(),f,true);
    raise exception using errcode='XX000',message='unapproved source accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_register_responsiva_reference(r,d.assignment_id,d.movement_request_id,d.request_id,site,lib,f,true) is distinct from r
    or public.inventory_register_responsiva_reference(r,d.assignment_id,d.movement_request_id,d.request_id,site,lib,f,true) is distinct from r then
    raise exception 'reference retry failed'; end if;
  begin
    perform public.inventory_register_responsiva_reference(r,d.assignment_id,d.movement_request_id,d.request_id,site,lib,gen_random_uuid(),true);
    raise exception using errcode='XX000',message='changed request accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_register_responsiva_reference(gen_random_uuid(),d.assignment_id,d.movement_request_id,d.request_id,site,lib,gen_random_uuid(),true);
    raise exception using errcode='XX000',message='duplicate draft accepted';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_register_responsiva_reference(gen_random_uuid(),ret.assignment_id,ret.movement_request_id,ret.request_id,site,lib,f,true);
    raise exception using errcode='XX000',message='same file assigned twice';
  exception when unique_violation then null; end;
  begin
    update public.inventory_responsiva_references set file_id=gen_random_uuid() where request_id=r;
    raise exception using errcode='XX000',message='direct reference update accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.inventory_responsiva_references where request_id=r;
    raise exception using errcode='XX000',message='direct reference delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.inventory_responsiva_references(request_id,draft_request_id,web_id,library_id,file_id,recorded_by)
      values(gen_random_uuid(),ret.request_id,site,lib,gen_random_uuid(),auth.uid());
    raise exception using errcode='XX000',message='direct reference insert accepted';
  exception when insufficient_privilege then null; end;
  begin
    update public.inventory_responsiva_sources set active=true;
    raise exception using errcode='XX000',message='direct source modification accepted';
  exception when insufficient_privilege then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_responsiva_references;
    if i in (3,5) then
      data:=public.inventory_responsiva_reference(d.assignment_id,d.movement_request_id,d.request_id);
      if n<>1 or data#>>'{reference,file_id}' is distinct from f::text or data#>>'{reference,request_id}' is distinct from r::text
        or data#>>'{reference,recorded_by}' is distinct from '00000000-0000-4000-8000-000000000003' then raise exception 'reference audit missing'; end if;
      if i=5 then
        begin
          perform public.inventory_register_responsiva_reference(r,d.assignment_id,d.movement_request_id,d.request_id,site,lib,f,true);
          raise exception using errcode='XX000',message='cross-actor retry accepted';
        exception when invalid_parameter_value then null; end;
      end if;
    else
      if n<>0 or exists(select 1 from public.inventory_responsiva_sources) then raise exception 'reference RLS bypass'; end if;
      begin
        perform public.inventory_responsiva_reference(d.assignment_id,d.movement_request_id,d.request_id);
        raise exception using errcode='XX000',message='unauthorized reference read';
      exception when insufficient_privilege then null; end;
      begin
        perform public.inventory_register_responsiva_reference(gen_random_uuid(),ret.assignment_id,ret.movement_request_id,ret.request_id,site,lib,gen_random_uuid(),true);
        raise exception using errcode='XX000',message='unauthorized reference write';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end
$reference_smoke$;
reset role;
update public.inventory_responsiva_sources set active=false;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $reference_disabled$
declare d public.inventory_responsiva_drafts%rowtype; r public.inventory_responsiva_references%rowtype;
  ret public.inventory_responsiva_drafts%rowtype; data jsonb;
begin
  select * into strict r from public.inventory_responsiva_references;
  select * into strict d from public.inventory_responsiva_drafts where request_id=r.draft_request_id;
  select * into strict ret from public.inventory_responsiva_drafts where assignment_id=d.assignment_id and direction='return';
  data:=public.inventory_responsiva_reference(d.assignment_id,d.movement_request_id,d.request_id);
  if jsonb_array_length(data->'sources')<>0 or data#>>'{reference,request_id}' is distinct from r.request_id::text then
    raise exception 'retained reference lost after source disabled'; end if;
  if public.inventory_register_responsiva_reference(r.request_id,d.assignment_id,d.movement_request_id,d.request_id,r.web_id,r.library_id,r.file_id,true)
    is distinct from r.request_id then raise exception 'retained retry failed'; end if;
  begin
    perform public.inventory_register_responsiva_reference(gen_random_uuid(),ret.assignment_id,ret.movement_request_id,ret.request_id,r.web_id,r.library_id,gen_random_uuid(),true);
    raise exception using errcode='XX000',message='disabled source accepted';
  exception when invalid_parameter_value then null; end;
end
$reference_disabled$;
set local role anon;
do $reference_anon$
begin
  begin
    perform public.inventory_responsiva_reference(gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
    raise exception using errcode='XX000',message='anonymous reference read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_register_responsiva_reference(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),true);
    raise exception using errcode='XX000',message='anonymous reference write';
  exception when insufficient_privilege then null; end;
end
$reference_anon$;


-- Append-only correction, void and restoration; released active claims can be reassigned.
reset role;
update public.inventory_responsiva_sources set active=true where library_id='fc200000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $reference_changes_smoke$
declare r public.inventory_responsiva_references%rowtype; d public.inventory_responsiva_drafts%rowtype;
  ret public.inventory_responsiva_drafts%rowtype; correction uuid:=gen_random_uuid(); annul uuid:=gen_random_uuid();
  restore_req uuid:=gen_random_uuid(); next_file uuid:=gen_random_uuid(); other_req uuid:=gen_random_uuid();
  data jsonb; i int; n int;
begin
  select * into strict r from public.inventory_responsiva_references;
  select * into strict d from public.inventory_responsiva_drafts where request_id=r.draft_request_id;
  select * into strict ret from public.inventory_responsiva_drafts where assignment_id=d.assignment_id and direction='return';
  data:=public.inventory_responsiva_reference(d.assignment_id,d.movement_request_id,d.request_id);
  if data->'changes' is distinct from '[]'::jsonb then raise exception 'unexpected changes'; end if;
  begin
    perform public.inventory_change_responsiva_reference(correction,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'correct','wrong_file',r.web_id,r.library_id,next_file,false);
    raise exception using errcode='XX000',message='unconfirmed correction accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_responsiva_reference(correction,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'void','wrong_file',r.web_id,r.library_id,next_file,true);
    raise exception using errcode='XX000',message='void with a file accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_responsiva_reference(correction,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'correct','invalid',r.web_id,r.library_id,next_file,true);
    raise exception using errcode='XX000',message='invalid reason accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_responsiva_reference(correction,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'restore','wrong_file',r.web_id,r.library_id,next_file,true);
    raise exception using errcode='XX000',message='restore active accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_responsiva_reference(correction,d.assignment_id,ret.movement_request_id,d.request_id,r.request_id,'correct','wrong_file',r.web_id,r.library_id,next_file,true);
    raise exception using errcode='XX000',message='wrong movement accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_responsiva_reference(correction,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'correct','wrong_file',r.web_id,r.library_id,r.file_id,true);
    raise exception using errcode='XX000',message='same current file accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_responsiva_reference(correction,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'correct','wrong_file',r.web_id,r.library_id,next_file,true)
    is distinct from correction then raise exception 'correction failed'; end if;
  -- Initial file is released for the correct movement, while the original remains immutable.
  if public.inventory_register_responsiva_reference(other_req,ret.assignment_id,ret.movement_request_id,ret.request_id,r.web_id,r.library_id,r.file_id,true)
    is distinct from other_req then raise exception 'released file could not be assigned'; end if;
  begin
    perform public.inventory_change_responsiva_reference(gen_random_uuid(),d.assignment_id,d.movement_request_id,d.request_id,correction,'correct','wrong_file',r.web_id,r.library_id,r.file_id,true);
    raise exception using errcode='XX000',message='active file collision accepted';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_change_responsiva_reference(annul,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'void','wrong_file',null,null,null,true);
    raise exception using errcode='XX000',message='stale head accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_responsiva_reference(annul,d.assignment_id,d.movement_request_id,d.request_id,correction,'void','review_failed',null,null,null,true)
    is distinct from annul then raise exception 'void failed'; end if;
  if public.inventory_change_responsiva_reference(correction,d.assignment_id,d.movement_request_id,d.request_id,r.request_id,'correct','wrong_file',r.web_id,r.library_id,next_file,true)
    is distinct from correction then raise exception 'historical retry failed'; end if;
  begin
    perform public.inventory_change_responsiva_reference(gen_random_uuid(),d.assignment_id,d.movement_request_id,d.request_id,annul,'void','review_failed',null,null,null,true);
    raise exception using errcode='XX000',message='repeat void accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_responsiva_reference(restore_req,d.assignment_id,d.movement_request_id,d.request_id,annul,'restore','wrong_file',r.web_id,'fc200000-0000-4000-8000-000000000002',next_file,true);
    raise exception using errcode='XX000',message='inactive source accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_responsiva_reference(restore_req,d.assignment_id,d.movement_request_id,d.request_id,annul,'restore','review_failed',r.web_id,r.library_id,next_file,true)
    is distinct from restore_req then raise exception 'restore failed'; end if;
  data:=public.inventory_responsiva_reference(d.assignment_id,d.movement_request_id,d.request_id);
  if data#>>'{reference,file_id}' is distinct from r.file_id::text or jsonb_array_length(data->'changes')<>3
    or data#>>'{changes,0,previous_request_id}' is distinct from r.request_id::text
    or data#>>'{changes,0,file_id}' is distinct from next_file::text
    or data#>>'{changes,1,action}' is distinct from 'void' or data#>'{changes,1,file_id}' is distinct from 'null'::jsonb
    or data#>>'{changes,2,previous_request_id}' is distinct from annul::text or data#>>'{changes,2,request_id}' is distinct from restore_req::text
    or data#>>'{changes,2,recorded_by}' is distinct from auth.uid()::text
    then raise exception 'incorrect immutable chain'; end if;
  begin
    update public.inventory_responsiva_reference_changes set reason='wrong_file';
    raise exception using errcode='XX000',message='direct changes update accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.inventory_responsiva_reference_changes;
    raise exception using errcode='XX000',message='direct changes delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    update inventory_private.responsiva_reference_heads set revision=0;
    raise exception using errcode='XX000',message='direct head update accepted';
  exception when insufficient_privilege then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_responsiva_reference_changes;
    if i in (3,5) then
      if n<>3 then raise exception 'admin change history missing'; end if;
      if i=5 then
        begin
          perform public.inventory_change_responsiva_reference(restore_req,d.assignment_id,d.movement_request_id,d.request_id,annul,'restore','review_failed',r.web_id,r.library_id,next_file,true);
          raise exception using errcode='XX000',message='cross-actor retry accepted';
        exception when invalid_parameter_value then null; end;
      end if;
    else
      if n<>0 then raise exception 'change RLS bypass'; end if;
      begin
        perform public.inventory_change_responsiva_reference(gen_random_uuid(),d.assignment_id,d.movement_request_id,d.request_id,restore_req,'void','review_failed',null,null,null,true);
        raise exception using errcode='XX000',message='unauthorized change accepted';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end
$reference_changes_smoke$;
reset role;
do $reference_head_integrity$
begin
  if (select count(*) from inventory_private.responsiva_reference_heads)<>2
    or not exists(select 1 from inventory_private.responsiva_reference_heads h join public.inventory_responsiva_reference_changes c
      on c.request_id=h.head_request_id and c.revision=h.revision where c.action='restore' and h.file_id=c.file_id and h.revision=3)
    then raise exception 'private claims inconsistent'; end if;
end
$reference_head_integrity$;
set local role anon;
do $reference_change_anon$
begin
  begin
    perform public.inventory_change_responsiva_reference(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'void','review_failed',null,null,null,true);
    raise exception using errcode='XX000',message='anonymous change accepted';
  exception when insufficient_privilege then null; end;
end
$reference_change_anon$;

-- A duplicate legacy audit event is ambiguous, not a second candidate.
reset role;
insert into public.inventory_audit(request_id,actor_id,action,subject_id,related_id,result_id)
select gen_random_uuid(),m.actor_id,m.action,m.subject_id,m.related_id,m.result_id
from public.inventory_audit m join public.inventory_responsiva_drafts d on d.movement_request_id=m.request_id
where d.direction='assign' and d.template_family='scanner';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $responsiva_ambiguous$
declare a uuid; d jsonb;
begin
  select assignment_id into a from public.inventory_responsiva_drafts where template_family='scanner' and direction='assign';
  d:=public.inventory_responsiva_events(a);
  if exists(select 1 from public.inventory_responsiva_drafts x where x.assignment_id=a and x.direction='assign'
    and public.inventory_responsiva_context(a,x.movement_request_id,x.request_id) is not null) then raise exception 'ambiguous event context accepted'; end if;
  if jsonb_array_length(d->'events')<>1 or d#>>'{events,0,direction}' is distinct from 'return' then
    raise exception 'ambiguous audit candidate exposed'; end if;
end
$responsiva_ambiguous$;
set local role anon;
do $responsiva_anon$
begin
  begin
    perform public.inventory_responsiva_context(gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
    raise exception using errcode='XX000',message='anonymous context accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_responsiva_events('fb300000-0000-4000-8000-000000000001');
    raise exception using errcode='XX000',message='anonymous draft read accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_create_responsiva_draft(gen_random_uuid(),'fb300000-0000-4000-8000-000000000001',gen_random_uuid());
    raise exception using errcode='XX000',message='anonymous draft accepted';
  exception when insufficient_privilege then null; end;
end
$responsiva_anon$;

-- Fase 6A: maintenance associations never bypass either module's visibility or edit tasks.
reset role;
insert into public.inventory_assets(id,category_code,operational_state) values
 ('fd100000-0000-4000-8000-000000000001','computer','repair'),
 ('fd100000-0000-4000-8000-000000000002','computer','retired');
insert into public.tasks(id,title,status,department,assignee_ids,created_by) values
 ('fd200000-0000-4000-8000-000000000001','Synthetic maintenance A','todo','it','{}','00000000-0000-4000-8000-000000000005'),
 ('fd200000-0000-4000-8000-000000000002','Synthetic maintenance B','doing','it',array['00000000-0000-4000-8000-000000000005']::uuid[],'00000000-0000-4000-8000-000000000005'),
 ('fd200000-0000-4000-8000-000000000003','Synthetic HR','todo','hr',array['00000000-0000-4000-8000-000000000001']::uuid[],'00000000-0000-4000-8000-000000000002'),
 ('fd200000-0000-4000-8000-000000000004','Synthetic general','done','general',array['00000000-0000-4000-8000-000000000001']::uuid[],'00000000-0000-4000-8000-000000000003');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $task_link_smoke$
declare a uuid:='fd100000-0000-4000-8000-000000000001'; retired uuid:='fd100000-0000-4000-8000-000000000002';
  ta uuid:='fd200000-0000-4000-8000-000000000001'; tb uuid:='fd200000-0000-4000-8000-000000000002';
  hr uuid:='fd200000-0000-4000-8000-000000000003'; general uuid:='fd200000-0000-4000-8000-000000000004';
  ra uuid:=gen_random_uuid(); rb uuid:=gen_random_uuid(); close_req uuid:=gen_random_uuid(); relink uuid:=gen_random_uuid();
  data jsonb; i int; n int;
begin
  data:=public.inventory_task_candidates(a,'',null);
  if jsonb_array_length(data->'rows')<>2 or data#>>'{rows,0,id}' is distinct from ta::text or data#>>'{rows,1,id}' is distinct from tb::text
    or (select count(*) from jsonb_object_keys(data#>'{rows,0}'))<>3 then raise exception 'candidate scope or projection incorrect'; end if;
  if jsonb_array_length(public.inventory_task_candidates(a,'maintenance B',null)->'rows')<>1
    or jsonb_array_length(public.inventory_task_candidates(a,'%',null)->'rows')<>0
    or jsonb_array_length(public.inventory_task_candidates(a,'',ta)->'rows')<>1
    or public.inventory_task_candidates(retired,'',null) is not null then raise exception 'candidate filter incorrect'; end if;
  begin
    perform public.inventory_change_task_link(ra,a,hr,'link',null);
    raise exception using errcode='XX000',message='HR task linked';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_task_link(ra,a,general,'link',null);
    raise exception using errcode='XX000',message='general task linked';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_task_link(ra,retired,ta,'link',null);
    raise exception using errcode='XX000',message='retired asset linked';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_task_link(ra,a,ta,'link',null) is distinct from ra
    or public.inventory_change_task_link(ra,a,ta,'link',null) is distinct from ra
    or public.inventory_change_task_link(rb,a,tb,'link',null) is distinct from rb then raise exception 'link retry failed'; end if;
  if jsonb_array_length(public.inventory_task_candidates(a,'',null)->'rows')<>0 then raise exception 'active links offered as candidates'; end if;
  begin
    perform public.inventory_change_task_link(gen_random_uuid(),a,ta,'link',null);
    raise exception using errcode='XX000',message='duplicate active link';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_change_task_link(close_req,a,tb,'unlink',ra);
    raise exception using errcode='XX000',message='wrong task unlink';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_task_link(close_req,a,ta,'unlink',ra) is distinct from ra
    or public.inventory_change_task_link(close_req,a,ta,'unlink',ra) is distinct from ra then raise exception 'unlink retry failed'; end if;
  if public.inventory_change_task_link(relink,a,ta,'link',null) is distinct from relink then raise exception 'relink failed'; end if;
  begin
    perform public.inventory_change_task_link(gen_random_uuid(),a,ta,'unlink',ra);
    raise exception using errcode='XX000',message='stale unlink accepted';
  exception when invalid_parameter_value then null; end;
  begin
    update public.inventory_task_links set task_id=null;
    raise exception using errcode='XX000',message='direct link update accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.inventory_task_links;
    raise exception using errcode='XX000',message='direct link delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.inventory_task_links(request_id,asset_id,task_id,original_task_id,linked_by)
      values(gen_random_uuid(),a,ta,ta,auth.uid());
    raise exception using errcode='XX000',message='direct link insert accepted';
  exception when insufficient_privilege then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_task_links where asset_id=a;
    if i in (1,3,5) then
      data:=public.inventory_asset_task_history(a,0);
      if n<>(case when i=1 then 2 else 3 end) or jsonb_array_length(data->'rows')<>n
        or (i=1 and exists(select 1 from jsonb_array_elements(data->'rows') r where r->>'task_id'=tb::text))
        or (select count(*) from jsonb_object_keys(data#>'{rows,0}'))<>10 then raise exception 'intersection read failure %',i; end if;
      data:=public.inventory_task_asset_history(ta,0);
      if jsonb_array_length(data->'rows')<>2 or data#>>'{rows,0,asset_id}' is distinct from a::text
        or (select count(*) from jsonb_object_keys(data#>'{rows,0}'))<>11
        or (data#>'{rows,0}') ?| array['serial_number','person_id','imei','iccid','identifiers','custody','device_name','location_id']
        or jsonb_array_length(public.inventory_task_asset_history(ta,25)->'rows')<>0
        or public.inventory_task_asset_history(hr,0) is not null or public.inventory_task_asset_history(general,0) is not null
        or public.inventory_task_asset_history(gen_random_uuid(),0) is not null
        then raise exception 'reverse history scope/projection incorrect %',i; end if;
      data:=public.inventory_task_asset_history(tb,0);
      if (i=1 and data is not null) or (i<>1 and (data is null or jsonb_array_length(data->'rows')<>1)) then
        raise exception 'reverse task visibility bypass %',i; end if;
    else
      if n<>0 then raise exception 'inventory role leak %',i; end if;
      begin
        perform public.inventory_asset_task_history(a,0);
        raise exception using errcode='XX000',message='unauthorized history';
      exception when insufficient_privilege then null; end;
    end if;
    if i not in (1,3,5) then
      begin
        perform public.inventory_task_asset_history(ta,0);
        raise exception using errcode='XX000',message='unauthorized reverse history';
      exception when insufficient_privilege then null; end;
    end if;
    if i not in (3,5) then
      begin
        perform public.inventory_task_candidates(a,'',null);
        raise exception using errcode='XX000',message='unauthorized candidates';
      exception when insufficient_privilege then null; end;
      begin
        perform public.inventory_change_task_link(gen_random_uuid(),a,tb,'unlink',rb);
        raise exception using errcode='XX000',message='unauthorized link mutation';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end
$task_link_smoke$;
reset role;
do $task_unchanged$
begin
  if (select count(*) from public.tasks)<>4 or not exists(select 1 from public.tasks
    where id='fd200000-0000-4000-8000-000000000001' and title='Synthetic maintenance A' and status='todo' and department='it'
      and assignee_ids='{}'::uuid[]) then raise exception 'task changed by inventory'; end if;
end
$task_unchanged$;
-- Current task visibility is rechecked. Deletion nullifies only the live FK, retains original ID.
update public.tasks set department='hr' where id='fd200000-0000-4000-8000-000000000002';
delete from public.tasks where id='fd200000-0000-4000-8000-000000000001';
insert into public.tasks(id,title,status,department,assignee_ids,created_by) values
 ('fd200000-0000-4000-8000-000000000001','Synthetic recreated','todo','it','{}','00000000-0000-4000-8000-000000000005');
do $task_deleted_integrity$
begin
  if (select count(*) from public.inventory_task_links where original_task_id='fd200000-0000-4000-8000-000000000001' and task_id is null)<>2
    then raise exception 'deleted task audit not preserved'; end if;
end
$task_deleted_integrity$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $task_visibility_changes$
declare a uuid:='fd100000-0000-4000-8000-000000000001';
begin
  if jsonb_array_length(public.inventory_asset_task_history(a,0)->'rows')<>0
    or exists(select 1 from public.inventory_task_links where asset_id=a)
    or jsonb_array_length(public.inventory_task_candidates(a,'',null)->'rows')<>1
    or jsonb_array_length(public.inventory_task_asset_history('fd200000-0000-4000-8000-000000000001',0)->'rows')<>0
    or public.inventory_task_asset_history('fd200000-0000-4000-8000-000000000002',0) is not null then
    raise exception 'hidden/deleted links leaked or revived'; end if;
end
$task_visibility_changes$;
set local role anon;
do $task_link_anon$
begin
  begin
    perform public.inventory_task_asset_history(gen_random_uuid(),0);
    raise exception using errcode='XX000',message='anonymous reverse history';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_asset_task_history(gen_random_uuid(),0);
    raise exception using errcode='XX000',message='anonymous history';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_task_candidates(gen_random_uuid(),'',null);
    raise exception using errcode='XX000',message='anonymous candidates';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_change_task_link(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'link',null);
    raise exception using errcode='XX000',message='anonymous mutation';
  exception when insufficient_privilege then null; end;
end
$task_link_anon$;


-- Fase 6C: maintenance work is an explicit audit record; no task or physical-state edits.
reset role;
insert into public.inventory_assets(id,category_code,operational_state) values
 ('fe100000-0000-4000-8000-000000000001','computer','repair'),
 ('fe100000-0000-4000-8000-000000000002','computer','lost');
insert into public.tasks(id,title,status,department,assignee_ids,created_by) values
 ('fe200000-0000-4000-8000-000000000001','Synthetic corrective','doing','it','{}','00000000-0000-4000-8000-000000000005'),
 ('fe200000-0000-4000-8000-000000000002','Synthetic restricted','todo','it',array['00000000-0000-4000-8000-000000000005']::uuid[],'00000000-0000-4000-8000-000000000005'),
 ('fe200000-0000-4000-8000-000000000003','Synthetic closed task','done','it','{}','00000000-0000-4000-8000-000000000005');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $maintenance_smoke$
declare a uuid:='fe100000-0000-4000-8000-000000000001'; lost uuid:='fe100000-0000-4000-8000-000000000002';
  ta uuid:='fe200000-0000-4000-8000-000000000001'; tb uuid:='fe200000-0000-4000-8000-000000000002';
  done_task uuid:='fe200000-0000-4000-8000-000000000003';
  la uuid:=gen_random_uuid(); lb uuid:=gen_random_uuid(); ll uuid:=gen_random_uuid(); ld uuid:=gen_random_uuid();
  ra uuid:=gen_random_uuid(); rb uuid:=gen_random_uuid(); rc uuid:=gen_random_uuid();
  close_req uuid:=gen_random_uuid(); close_second uuid:=gen_random_uuid(); data jsonb; i int; n int;
begin
  perform public.inventory_change_task_link(la,a,ta,'link',null);
  perform public.inventory_change_task_link(lb,a,tb,'link',null);
  perform public.inventory_change_task_link(ll,lost,ta,'link',null);
  perform public.inventory_change_task_link(ld,a,done_task,'link',null);
  data:=public.inventory_maintenance_history(a,ta,la,0);
  if data->>'can_start' is distinct from 'true' or data->>'open_cycle_id' is not null or jsonb_array_length(data->'rows')<>0
    or public.inventory_maintenance_history(a,tb,la,0) is not null then raise exception 'invalid initial maintenance scope'; end if;
  begin
    perform public.inventory_change_maintenance(ra,a,ta,la,'start',null,'corrective',null,false);
    raise exception using errcode='XX000',message='unconfirmed start';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_maintenance(ra,a,tb,la,'start',null,'corrective',null,true);
    raise exception using errcode='XX000',message='wrong link scope';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_maintenance(ra,lost,ta,ll,'start',null,'corrective',null,true);
    raise exception using errcode='XX000',message='lost asset maintenance accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_maintenance(ra,a,done_task,ld,'start',null,'corrective',null,true);
    raise exception using errcode='XX000',message='closed task maintenance accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_maintenance(ra,a,ta,la,'start',null,'corrective',null,true) is distinct from ra
    or public.inventory_change_maintenance(ra,a,ta,la,'start',null,'corrective',null,true) is distinct from ra then
    raise exception 'start retry failed'; end if;
  begin
    perform public.inventory_change_maintenance(ra,a,ta,la,'start',null,'preventive',null,true);
    raise exception using errcode='XX000',message='changed request accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_change_maintenance(gen_random_uuid(),a,ta,la,'start',null,'diagnostic',null,true);
    raise exception using errcode='XX000',message='duplicate open maintenance';
  exception when unique_violation then null; end;
  data:=public.inventory_maintenance_history(a,ta,la,0);
  if data->>'can_start' is distinct from 'false' or data->>'open_cycle_id' is distinct from ra::text
    or data#>>'{rows,0,kind}' is distinct from 'corrective' or (select count(*) from jsonb_object_keys(data#>'{rows,0}'))<>9
    or public.inventory_maintenance_history(a,ta,la,25)->>'open_cycle_id' is distinct from ra::text then raise exception 'open record missing'; end if;
  begin
    perform public.inventory_change_maintenance(close_req,a,tb,lb,'close',ra,null,'work_completed',true);
    raise exception using errcode='XX000',message='wrong cycle close';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_maintenance(close_req,a,ta,la,'close',ra,null,'work_completed',true) is distinct from ra
    or public.inventory_change_maintenance(close_req,a,ta,la,'close',ra,null,'work_completed',true) is distinct from ra then
    raise exception 'close retry failed'; end if;
  begin
    perform public.inventory_change_maintenance(gen_random_uuid(),a,ta,la,'close',ra,null,'cancelled',true);
    raise exception using errcode='XX000',message='second close accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_change_maintenance(rc,a,ta,la,'start',null,'preventive',null,true) is distinct from rc
    or public.inventory_change_maintenance(rb,a,tb,lb,'start',null,'diagnostic',null,true) is distinct from rb then
    raise exception 'subsequent work failed'; end if;
  -- A historical link remains auditable, but cannot open another work cycle.
  perform public.inventory_change_task_link(gen_random_uuid(),a,ta,'unlink',la);
  if public.inventory_change_maintenance(close_second,a,ta,la,'close',rc,null,'cancelled',true) is distinct from rc
    or public.inventory_change_maintenance(ra,a,ta,la,'start',null,'corrective',null,true) is distinct from ra then
    raise exception 'close or exact retry on historical link failed'; end if;
  begin
    perform public.inventory_change_maintenance(gen_random_uuid(),a,ta,la,'start',null,'preventive',null,true);
    raise exception using errcode='XX000',message='historical link start accepted';
  exception when invalid_parameter_value then null; end;
  data:=public.inventory_maintenance_history(a,ta,la,0);
  if jsonb_array_length(data->'rows')<>2 or data->>'link_active' is distinct from 'false' or data->>'can_start' is distinct from 'false'
    or data#>>'{rows,0,outcome}' is distinct from 'cancelled' or data#>>'{rows,1,outcome}' is distinct from 'work_completed'
    or data->>'open_cycle_id' is not null then raise exception 'maintenance closure history incorrect'; end if;
  begin
    update public.inventory_maintenance_cycles set outcome='cancelled';
    raise exception using errcode='XX000',message='direct update accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.inventory_maintenance_cycles;
    raise exception using errcode='XX000',message='direct delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.inventory_maintenance_cycles(request_id,link_id,kind,started_by)
      values(gen_random_uuid(),la,'corrective',auth.uid());
    raise exception using errcode='XX000',message='direct insert accepted';
  exception when insufficient_privilege then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_maintenance_cycles;
    if i in (1,3,5) then
      if n<>(case when i=1 then 2 else 3 end) or jsonb_array_length(public.inventory_maintenance_history(a,ta,la,0)->'rows')<>2
        or (i=1 and public.inventory_maintenance_history(a,tb,lb,0) is not null) then raise exception 'maintenance intersection failed %',i; end if;
    else
      if n<>0 then raise exception 'maintenance RLS leak %',i; end if;
      begin
        perform public.inventory_maintenance_history(a,ta,la,0);
        raise exception using errcode='XX000',message='unauthorized history';
      exception when insufficient_privilege then null; end;
    end if;
    if i not in (3,5) then
      begin
        perform public.inventory_change_maintenance(gen_random_uuid(),a,tb,lb,'close',rb,null,'work_completed',true);
        raise exception using errcode='XX000',message='unauthorized closure';
      exception when insufficient_privilege then null; end;
    end if;
    if i=3 then
      begin
        perform public.inventory_change_maintenance(close_req,a,ta,la,'close',ra,null,'work_completed',true);
        raise exception using errcode='XX000',message='cross actor retry';
      exception when invalid_parameter_value then null; end;
    end if;
  end loop;
end
$maintenance_smoke$;
reset role;
do $maintenance_no_state_change$
begin
  if not exists(select 1 from public.inventory_assets where id='fe100000-0000-4000-8000-000000000001' and operational_state='repair')
    or not exists(select 1 from public.tasks where id='fe200000-0000-4000-8000-000000000001' and status='doing') then
    raise exception 'maintenance changed asset or task state'; end if;
end
$maintenance_no_state_change$;
-- An explicit closure is still allowed when the task is now done, if visible.
update public.tasks set status='done' where id='fe200000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $maintenance_late_close$
declare a uuid:='fe100000-0000-4000-8000-000000000001'; t uuid:='fe200000-0000-4000-8000-000000000002';
  l uuid; r uuid;
begin
  select request_id into strict l from public.inventory_task_links where asset_id=a and task_id=t;
  select request_id into strict r from public.inventory_maintenance_cycles where link_id=l and closed_at is null;
  if public.inventory_change_maintenance(gen_random_uuid(),a,t,l,'close',r,null,'not_resolved',true) is distinct from r then
    raise exception 'late close failed'; end if;
end
$maintenance_late_close$;
reset role;
update public.tasks set department='hr' where id='fe200000-0000-4000-8000-000000000002';
delete from public.tasks where id='fe200000-0000-4000-8000-000000000001';
do $maintenance_preserve$
begin
  if (select count(*) from public.inventory_maintenance_cycles)<>3 then raise exception 'maintenance audit erased'; end if;
end
$maintenance_preserve$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $maintenance_hidden$
begin
  if exists(select 1 from public.inventory_maintenance_cycles) then raise exception 'hidden/deleted maintenance exposed'; end if;
end
$maintenance_hidden$;
set local role anon;
do $maintenance_anon$
begin
  begin
    perform public.inventory_maintenance_history(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),0);
    raise exception using errcode='XX000',message='anonymous history';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_change_maintenance(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'start',null,'preventive',null,true);
    raise exception using errcode='XX000',message='anonymous write';
  exception when insufficient_privilege then null; end;
end
$maintenance_anon$;


-- Fase 6D: live queue of open work, prioritized by observable conditions, not sent notifications.
reset role;
insert into public.inventory_assets(id,category_code,operational_state) values ('ff100000-0000-4000-8000-000000000001','computer','repair');
insert into public.tasks(id,title,status,department,assignee_ids,created_by,due_date) values
 ('ff200000-0000-4000-8000-000000000001','Synthetic review','doing','it','{}','00000000-0000-4000-8000-000000000005','2026-12-15'),
 ('ff200000-0000-4000-8000-000000000002','Synthetic overdue','todo','it','{}','00000000-0000-4000-8000-000000000005','2026-12-17'),
 ('ff200000-0000-4000-8000-000000000003','Synthetic open','doing','it','{}','00000000-0000-4000-8000-000000000005','2026-12-18'),
 ('ff200000-0000-4000-8000-000000000004','Synthetic restricted','doing','it',array['00000000-0000-4000-8000-000000000005']::uuid[],'00000000-0000-4000-8000-000000000005',null);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $alerts_setup$
declare a uuid:='ff100000-0000-4000-8000-000000000001'; t uuid; l uuid; i int;
begin
  for i in 1..4 loop
    t:=('ff200000-0000-4000-8000-00000000000'||i)::uuid;
    l:=gen_random_uuid();
    perform public.inventory_change_task_link(l,a,t,'link',null);
    perform public.inventory_change_maintenance(gen_random_uuid(),a,t,l,'start',null,'diagnostic',null,true);
    if i=1 then perform public.inventory_change_task_link(gen_random_uuid(),a,t,'unlink',l); end if;
  end loop;
end
$alerts_setup$;
reset role;
update public.tasks set status='done' where id='ff200000-0000-4000-8000-000000000001';
set local role authenticated;
do $alerts_scope$
declare data jsonb; i int; n int;
begin
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    if i in (1,3,5) then
      data:=public.inventory_maintenance_alerts('2026-12-18','all',0);
      n:=case when i=1 then 3 else 4 end;
      if jsonb_array_length(data->'rows')<>n or data#>>'{counts,review}' is distinct from '1'
        or data#>>'{counts,overdue}' is distinct from '1' or data#>>'{counts,open}' is distinct from (n-2)::text
        or data#>>'{rows,0,attention}' is distinct from 'review' or data#>>'{rows,1,attention}' is distinct from 'overdue'
        or data#>>'{rows,2,attention}' is distinct from 'open'
        or (select count(*) from jsonb_object_keys(data#>'{rows,0}'))<>14
        or (data#>'{rows,0}') ?| array['serial_number','person_id','imei','iccid','custody','description','assigned_by','started_by']
        then raise exception 'alert classification/visibility failed %',i; end if;
      if jsonb_array_length(public.inventory_maintenance_alerts('2026-12-18','review',0)->'rows')<>1
        or jsonb_array_length(public.inventory_maintenance_alerts('2026-12-18','overdue',0)->'rows')<>1
        or jsonb_array_length(public.inventory_maintenance_alerts('2026-12-18','all',25)->'rows')<>0
        or public.inventory_maintenance_alerts('2026-12-17','all',0)#>>'{counts,overdue}' is distinct from '0' then
        raise exception 'alert filter or date failed'; end if;
    else
      begin
        perform public.inventory_maintenance_alerts('2026-12-18','all',0);
        raise exception using errcode='XX000',message='unauthorized alerts';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
end
$alerts_scope$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $alerts_close$
declare a uuid:='ff100000-0000-4000-8000-000000000001'; t uuid:='ff200000-0000-4000-8000-000000000002';
  l uuid; r uuid;
begin
  select request_id into strict l from public.inventory_task_links where task_id=t and asset_id=a;
  select request_id into strict r from public.inventory_maintenance_cycles where link_id=l and closed_at is null;
  perform public.inventory_change_maintenance(gen_random_uuid(),a,t,l,'close',r,null,'not_resolved',true);
  if public.inventory_maintenance_alerts('2026-12-18','all',0)#>>'{counts,overdue}' is distinct from '0' then
    raise exception 'closed work remained in live queue'; end if;
end
$alerts_close$;
reset role;
update public.tasks set department='hr' where id='ff200000-0000-4000-8000-000000000003';
delete from public.tasks where id='ff200000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $alerts_hidden$
declare data jsonb;
begin
  data:=public.inventory_maintenance_alerts('2026-12-18','all',0);
  if jsonb_array_length(data->'rows')<>0 or data#>>'{counts,review}' is distinct from '0'
    or data#>>'{counts,overdue}' is distinct from '0' or data#>>'{counts,open}' is distinct from '0' then
    raise exception 'hidden alerts or counts leaked'; end if;
end
$alerts_hidden$;
set local role anon;
do $alerts_anon$
begin
  begin
    perform public.inventory_maintenance_alerts('2026-12-18','all',0);
    raise exception using errcode='XX000',message='anonymous alerts';
  exception when insufficient_privilege then null; end;
end
$alerts_anon$;


-- Fase 4L: atomic paired transfer, synthetic rows only.
reset role;
insert into public.inventory_locations(id,name,active) values
 ('f7100000-0000-4000-8000-000000000001','Transfer test A',true),
 ('f7100000-0000-4000-8000-000000000002','Transfer test B',true),
 ('f7100000-0000-4000-8000-000000000003','Transfer test inactive',false),
 ('f7100000-0000-4000-8000-000000000004','Transfer test full',true);
insert into public.inventory_products(id,category_code,label) values
 ('f7200000-0000-4000-8000-000000000001','accessory','Transfer test product'),
 ('f7200000-0000-4000-8000-000000000002','accessory','Transfer test other product');
insert into public.inventory_stock(id,product_id,location_id,quantity) values
 ('f7300000-0000-4000-8000-000000000001','f7200000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000001',12),
 ('f7300000-0000-4000-8000-000000000002','f7200000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000002',3),
 ('f7300000-0000-4000-8000-000000000003','f7200000-0000-4000-8000-000000000002','f7100000-0000-4000-8000-000000000002',1),
 ('f7300000-0000-4000-8000-000000000004','f7200000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000003',1),
 ('f7300000-0000-4000-8000-000000000005','f7200000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000004',2147483647);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $stock_transfer$
declare src uuid:='f7300000-0000-4000-8000-000000000001'; dst uuid:='f7300000-0000-4000-8000-000000000002';
 req uuid:=gen_random_uuid(); d jsonb; i integer; bad uuid; n int;
begin
  d:=public.inventory_stock_transfer_candidates(src);
  if jsonb_array_length(d->'rows')<>2 or d->>'more' is distinct from 'false' then raise exception 'candidate filter failed'; end if;
  if public.inventory_transfer_stock(req,src,dst,4,12,3,true) is distinct from req
     or public.inventory_transfer_stock(req,src,dst,4,12,3,true) is distinct from req then raise exception 'transfer commit/retry failed'; end if;
  if (select quantity from public.inventory_stock where id=src)<>8
     or (select quantity from public.inventory_stock where id=dst)<>7
     or (select sum(quantity) from public.inventory_stock where id in (src,dst))<>15
     or (select count(*) from public.inventory_stock_transfers where request_id=req)<>1 then raise exception 'stock conservation failed'; end if;
  if (select count(*) from public.inventory_stock_movements m join public.inventory_stock_transfers t
       on m.id in (t.out_movement_id,t.in_movement_id) where t.request_id=req and m.actor_id=auth.uid())<>2 then raise exception 'paired movements failed'; end if;
  d:=public.inventory_stock_detail(src,0);
  if d#>>'{rows,0,reason}' is distinct from 'transfer_out' or d#>>'{rows,0,transfer_request_id}' is distinct from req::text
    or d#>>'{rows,0,peer_stock_id}' is distinct from dst::text then raise exception 'source history failed'; end if;
  d:=public.inventory_stock_detail(dst,0);
  if d#>>'{rows,0,reason}' is distinct from 'transfer_in' or d#>>'{rows,0,transfer_request_id}' is distinct from req::text
    or d#>>'{rows,0,peer_stock_id}' is distinct from src::text then raise exception 'destination history failed'; end if;
  begin
    perform public.inventory_transfer_stock(req,src,dst,3,12,3,true);
    raise exception using errcode='XX000',message='mismatched retry accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_stock(gen_random_uuid(),src,dst,1,12,3,true);
    raise exception using errcode='XX000',message='stale balances accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.inventory_transfer_stock(gen_random_uuid(),src,dst,9,8,7,true);
    raise exception using errcode='XX000',message='overdraw accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_stock(gen_random_uuid(),src,dst,1,8,7,false);
    raise exception using errcode='XX000',message='unconfirmed transfer accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_stock(gen_random_uuid(),src,src,1,8,8,true);
    raise exception using errcode='XX000',message='same row accepted';
  exception when invalid_parameter_value then null; end;
  for i in 3..4 loop
    bad:=('f7300000-0000-4000-8000-00000000000'||i)::uuid;
    begin
      perform public.inventory_transfer_stock(gen_random_uuid(),src,bad,1,8,1,true);
      raise exception using errcode='XX000',message='wrong product or inactive accepted';
    exception when raise_exception then null; end;
  end loop;
  begin
    perform public.inventory_transfer_stock(gen_random_uuid(),src,'f7300000-0000-4000-8000-000000000005',1,8,2147483647,true);
    raise exception using errcode='XX000',message='overflow accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'stock',src,null,-1,'transfer_out');
    raise exception using errcode='XX000',message='unpaired movement accepted';
  exception when invalid_parameter_value then null; end;
  begin
    update public.inventory_stock_transfers set units=1 where request_id=req;
    raise exception using errcode='XX000',message='direct audit write accepted';
  exception when insufficient_privilege then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_stock_transfers where request_id=req;
    if n<>(case when i in (1,3,5) then 1 else 0 end) then raise exception 'transfer RLS failure %',i; end if;
    if i not in (3,5) then
      begin
        perform public.inventory_transfer_stock(gen_random_uuid(),src,dst,1,8,7,true);
        raise exception using errcode='XX000',message='unauthorized transfer';
      exception when insufficient_privilege then null; end;
      begin
        perform public.inventory_stock_transfer_candidates(src);
        raise exception using errcode='XX000',message='unauthorized candidates';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
  begin
    perform public.inventory_transfer_stock(req,src,dst,4,12,3,true);
    raise exception using errcode='XX000',message='other actor retry accepted';
  exception when invalid_parameter_value then null; end;
  if (select quantity from public.inventory_stock where id=src)<>8 or (select quantity from public.inventory_stock where id=dst)<>7
     or (select count(*) from public.inventory_stock_transfers where from_stock_id=src)<>1 then raise exception 'rejected request changed stock'; end if;
  perform public.inventory_transfer_stock(gen_random_uuid(),dst,src,2,7,8,true);
  if (select quantity from public.inventory_stock where id=src)<>10 or (select quantity from public.inventory_stock where id=dst)<>5 then raise exception 'reverse transfer failed'; end if;
end
$stock_transfer$;
set local role anon;
do $stock_transfer_anon$
begin
  begin
    perform public.inventory_transfer_stock(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1,1,0,true);
    raise exception using errcode='XX000',message='anonymous transfer accepted';
  exception when insufficient_privilege then null; end;
end
$stock_transfer_anon$;

-- Fase 4M: group relocation; exact identities, same-origin, no custody, all-or-nothing.
reset role;
insert into public.inventory_assets(id,category_code,operational_state,location_id) values
 ('f8100000-0000-4000-8000-000000000001','scanner','operational','f7100000-0000-4000-8000-000000000001'),
 ('f8100000-0000-4000-8000-000000000002','battery','operational','f7100000-0000-4000-8000-000000000001'),
 ('f8100000-0000-4000-8000-000000000003','charger','operational','f7100000-0000-4000-8000-000000000001'),
 ('f8100000-0000-4000-8000-000000000004','accessory','operational','f7100000-0000-4000-8000-000000000002');
insert into public.inventory_people(id,display_name) values ('f8100000-0000-4000-8000-000000000005','Synthetic group custodian');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $group_transfer_test$
declare root uuid:='f8100000-0000-4000-8000-000000000001';
  child uuid:='f8100000-0000-4000-8000-000000000002';
  child2 uuid:='f8100000-0000-4000-8000-000000000003';
  mixed uuid:='f8100000-0000-4000-8000-000000000004';
  person uuid:='f8100000-0000-4000-8000-000000000005';
  src uuid:='f7100000-0000-4000-8000-000000000001';
  dst uuid:='f7100000-0000-4000-8000-000000000002';
  inactive uuid:='f7100000-0000-4000-8000-000000000003';
  req uuid:=gen_random_uuid(); l uuid; l2 uuid; lx uuid; assignment uuid;
  m jsonb; old jsonb; d jsonb; i int; n int;
begin
  l:=public.inventory_operation(gen_random_uuid(),'link',root,child);
  m:=public.inventory_group_transfer_preview(root)->'manifest';
  if jsonb_array_length(m)<>2 or m#>>'{0,asset_id}' is distinct from root::text
    or m#>>'{1,link_id}' is distinct from l::text then raise exception 'group preview failed'; end if;
  l2:=public.inventory_operation(gen_random_uuid(),'link',root,child2);
  begin
    perform public.inventory_transfer_group(gen_random_uuid(),root,src,dst,m,true);
    raise exception using errcode='XX000',message='partial membership accepted';
  exception when serialization_failure then null; end;
  m:=public.inventory_group_transfer_preview(root)->'manifest';
  old:=m;
  perform public.inventory_operation(gen_random_uuid(),'unlink',root,l);
  l:=public.inventory_operation(gen_random_uuid(),'link',root,child);
  begin
    perform public.inventory_transfer_group(gen_random_uuid(),root,src,dst,old,true);
    raise exception using errcode='XX000',message='stale link identity accepted';
  exception when serialization_failure then null; end;
  m:=public.inventory_group_transfer_preview(root)->'manifest';
  assignment:=public.inventory_operation(gen_random_uuid(),'assign',root,person);
  begin
    perform public.inventory_transfer_group(gen_random_uuid(),root,src,dst,m,true);
    raise exception using errcode='XX000',message='active custody accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'return',root,assignment);
  lx:=public.inventory_operation(gen_random_uuid(),'link',root,mixed);
  begin
    perform public.inventory_group_transfer_preview(root);
    raise exception using errcode='XX000',message='mixed origins accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'unlink',root,lx);
  begin
    perform public.inventory_transfer_group(gen_random_uuid(),root,src,inactive,m,true);
    raise exception using errcode='XX000',message='inactive destination accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_group(gen_random_uuid(),root,src,dst,m,false);
    raise exception using errcode='XX000',message='unconfirmed group accepted';
  exception when invalid_parameter_value then null; end;
  if (select count(*) from public.inventory_assets where id in(root,child,child2) and location_id=src and revision=1)<>3
    or (select count(*) from public.inventory_group_transfers where parent_asset_id=root)<>0 then raise exception 'failed request changed assets'; end if;
  if public.inventory_transfer_group(req,root,src,dst,m,true) is distinct from req
    or public.inventory_transfer_group(req,root,src,dst,m,true) is distinct from req then raise exception 'group commit/retry failed'; end if;
  if (select count(*) from public.inventory_assets where id in(root,child,child2) and location_id=dst and revision=2)<>3
    or (select count(*) from public.inventory_asset_links where id in(l,l2) and unlinked_at is null)<>2
    or (select count(*) from public.inventory_record_audit where group_transfer_id=req and actor_id=auth.uid() and transfer_reason='relocation')<>3
    or (select count(*) from public.inventory_group_transfers where request_id=req)<>1 then raise exception 'atomic group or history failure'; end if;
  d:=public.inventory_transfer_history(child,null);
  if d#>>'{rows,0,group_transfer_id}' is distinct from req::text or d#>>'{rows,0,to_id}' is distinct from dst::text then raise exception 'group history missing'; end if;
  begin
    perform public.inventory_transfer_group(req,root,src,dst,old,true);
    raise exception using errcode='XX000',message='mismatched retry accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_transfer_group(gen_random_uuid(),root,dst,src,m,true);
    raise exception using errcode='XX000',message='stale revisions accepted';
  exception when serialization_failure then null; end;
  begin
    update public.inventory_group_transfers set from_id=dst where request_id=req;
    raise exception using errcode='XX000',message='direct group audit write accepted';
  exception when insufficient_privilege then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_group_transfers where request_id=req;
    if n<>(case when i in(1,3,5) then 1 else 0 end) then raise exception 'group RLS failure %',i; end if;
    if i not in(3,5) then
      begin
        perform public.inventory_group_transfer_preview(root);
        raise exception using errcode='XX000',message='unauthorized group preview';
      exception when insufficient_privilege then null; end;
      begin
        perform public.inventory_transfer_group(req,root,src,dst,m,true);
        raise exception using errcode='XX000',message='unauthorized group write';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
  begin
    perform public.inventory_transfer_group(req,root,src,dst,m,true);
    raise exception using errcode='XX000',message='other actor group retry accepted';
  exception when invalid_parameter_value then null; end;
  m:=public.inventory_group_transfer_preview(root)->'manifest';
  perform public.inventory_transfer_group(gen_random_uuid(),root,dst,src,m,true);
  if (select count(*) from public.inventory_assets where id in(root,child,child2) and location_id=src and revision=3)<>3 then raise exception 'group reverse failed'; end if;
end
$group_transfer_test$;
set local role anon;
do $group_anon$
begin
  begin
    perform public.inventory_transfer_group(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'[]',true);
    raise exception using errcode='XX000',message='anonymous group write';
  exception when insufficient_privilege then null; end;
end
$group_anon$;

-- Fase 4N: explicit physical observation and reconciliation (synthetic only).
reset role;
insert into public.inventory_products(id,category_code,label) values
 ('f9100000-0000-4000-8000-000000000001','accessory','Synthetic count product');
insert into public.inventory_stock(id,product_id,location_id,quantity) values
 ('f9100000-0000-4000-8000-000000000002','f9100000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000001',10),
 ('f9100000-0000-4000-8000-000000000003','f9100000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000002',0),
 ('f9100000-0000-4000-8000-000000000004','f9100000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000003',0);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $stock_count_test$
declare item uuid:='f9100000-0000-4000-8000-000000000002';
  peer uuid:='f9100000-0000-4000-8000-000000000003';
  inactive uuid:='f9100000-0000-4000-8000-000000000004';
  obs uuid:=gen_random_uuid(); adj uuid:=gen_random_uuid(); rev bigint; data jsonb; n int; i int;
begin
  if public.inventory_stock_detail(item,0)#>>'{stock,revision}' is distinct from '1' then raise exception 'initial stock revision failed'; end if;
  if public.inventory_record_stock_count(obs,item,10,1,8,'observe',true) is distinct from obs
    or public.inventory_record_stock_count(obs,item,10,1,8,'observe',true) is distinct from obs then raise exception 'observation or retry failed'; end if;
  perform public.inventory_record_stock_count(gen_random_uuid(),item,10,1,10,'observe',true);
  if (select quantity from public.inventory_stock where id=item)<>10
    or (select revision from public.inventory_stock where id=item)<>1
    or exists(select 1 from public.inventory_stock_movements where stock_id=item)
    or (select count(*) from public.inventory_stock_counts where stock_id=item)<>2
    then raise exception 'observation changed stock'; end if;
  begin
    perform public.inventory_record_stock_count(obs,item,10,1,8,'reconcile',true);
    raise exception using errcode='XX000',message='changed intent accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_record_stock_count(gen_random_uuid(),item,10,1,10,'reconcile',true);
    raise exception using errcode='XX000',message='zero difference adjustment accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_record_stock_count(gen_random_uuid(),item,10,1,0,'reconcile',false);
    raise exception using errcode='XX000',message='unconfirmed adjustment accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_record_stock_count(gen_random_uuid(),inactive,0,1,1,'observe',true);
    raise exception using errcode='XX000',message='inactive location accepted';
  exception when invalid_parameter_value then null; end;
  perform public.inventory_operation(gen_random_uuid(),'stock',item,null,1,'receipt');
  perform public.inventory_operation(gen_random_uuid(),'stock',item,null,-1,'issue');
  if (select revision from public.inventory_stock where id=item)<>3 then raise exception 'stock revision not incremented'; end if;
  begin
    perform public.inventory_record_stock_count(gen_random_uuid(),item,10,1,8,'reconcile',true);
    raise exception using errcode='XX000',message='stale revision with same balance accepted';
  exception when serialization_failure then null; end;
  if public.inventory_record_stock_count(adj,item,10,3,0,'reconcile',true) is distinct from adj
    or public.inventory_record_stock_count(adj,item,10,3,0,'reconcile',true) is distinct from adj then raise exception 'reconciliation retry failed'; end if;
  if (select quantity from public.inventory_stock where id=item)<>0 or (select revision from public.inventory_stock where id=item)<>4
    or (select count(*) from public.inventory_stock_counts c join public.inventory_stock_movements m on m.id=c.movement_id
      where c.request_id=adj and m.delta=-10 and m.reason='adjustment' and c.actor_id=m.actor_id and c.occurred_at=m.occurred_at)<>1
    then raise exception 'reconciliation not atomic'; end if;
  data:=public.inventory_stock_detail(item,0);
  if data#>>'{rows,0,count_request_id}' is distinct from adj::text then raise exception 'count movement reference missing'; end if;
  data:=public.inventory_stock_count_history(item,0);
  if jsonb_array_length(data->'rows')<>3 or data#>>'{rows,0,request_id}' is distinct from adj::text then raise exception 'count history failed'; end if;
  perform public.inventory_record_stock_count(gen_random_uuid(),item,0,4,3,'reconcile',true);
  perform public.inventory_transfer_stock(gen_random_uuid(),item,peer,1,3,0,true);
  if (select quantity from public.inventory_stock where id=item)<>2 or (select revision from public.inventory_stock where id=item)<>6
    or (select revision from public.inventory_stock where id=peer)<>2 then raise exception 'transfer revision failed'; end if;
  begin
    update public.inventory_stock_counts set counted_quantity=5 where request_id=adj;
    raise exception using errcode='XX000',message='direct count mutation accepted';
  exception when insufficient_privilege then null; end;
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||i,true);
    select count(*) into n from public.inventory_stock_counts where request_id=adj;
    if n<>(case when i in(1,3,5) then 1 else 0 end) then raise exception 'count RLS failure %',i; end if;
    if i not in(3,5) then
      begin
        perform public.inventory_record_stock_count(gen_random_uuid(),item,2,6,1,'observe',true);
        raise exception using errcode='XX000',message='unauthorized stock count';
      exception when insufficient_privilege then null; end;
    end if;
    if i not in(1,3,5) then
      begin
        perform public.inventory_stock_count_history(item,0);
        raise exception using errcode='XX000',message='unauthorized stock count history';
      exception when insufficient_privilege then null; end;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
  begin
    perform public.inventory_record_stock_count(adj,item,10,3,0,'reconcile',true);
    raise exception using errcode='XX000',message='other actor count retry accepted';
  exception when invalid_parameter_value then null; end;
  if (select quantity from public.inventory_stock where id=item)<>2 then raise exception 'rejected count altered balance'; end if;
end
$stock_count_test$;
set local role anon;
do $count_anon$
begin
  begin
    perform public.inventory_record_stock_count(gen_random_uuid(),gen_random_uuid(),0,1,0,'observe',true);
    raise exception using errcode='XX000',message='anonymous stock count';
  exception when insufficient_privilege then null; end;
end
$count_anon$;


-- Estado físico: resguardo asignable, garantía y dañado fuera de disponibilidad.
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $physical_states$
declare puebla_id uuid:=gen_random_uuid(); stored uuid:=gen_random_uuid(); warranty_id uuid:=gen_random_uuid(); damaged_id uuid:=gen_random_uuid(); person uuid:=gen_random_uuid();
  req uuid:=gen_random_uuid(); movement uuid; prior_summary jsonb; summary jsonb; page jsonb;
begin
  prior_summary:=public.inventory_dashboard();
  perform public.inventory_save_record(gen_random_uuid(),'person',person,0,'{"display_name":"Synthetic physical states"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',stored,0,'{"category_code":"scanner","serial_number":"SYNTHETIC-STATES-STORAGE","operational_state":"in_storage"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',warranty_id,0,'{"category_code":"scanner","serial_number":"SYNTHETIC-STATES-WARRANTY","operational_state":"warranty"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',damaged_id,0,'{"category_code":"scanner","serial_number":"SYNTHETIC-STATES-DAMAGED","operational_state":"damaged"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',puebla_id,0,'{"category_code":"scanner","serial_number":"SYNTHETIC-STATES-PUEBLA","operational_state":"return_to_puebla"}');
  summary:=public.inventory_dashboard();
  if (summary->>'available')::bigint is distinct from (prior_summary->>'available')::bigint+1
    or (summary->>'in_storage')::bigint is distinct from (prior_summary->>'in_storage')::bigint+1
    or (summary->>'warranty')::bigint is distinct from (prior_summary->>'warranty')::bigint+1
    or (summary->>'return_to_puebla')::bigint is distinct from (prior_summary->>'return_to_puebla')::bigint+1
    or (summary->>'damaged')::bigint is distinct from (prior_summary->>'damaged')::bigint+1 then
    raise exception 'physical state counters incorrect';
  end if;
  page:=public.inventory_asset_page('SYNTHETIC-STATES','scanner','available');
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}' is distinct from stored::text then raise exception 'storage availability drilldown failed'; end if;
  page:=public.inventory_asset_page('SYNTHETIC-STATES','scanner','in_storage');
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}' is distinct from stored::text then raise exception 'storage filter failed'; end if;
  page:=public.inventory_asset_page('SYNTHETIC-STATES','scanner','warranty');
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}' is distinct from warranty_id::text then raise exception 'warranty filter failed'; end if;
  page:=public.inventory_asset_page('SYNTHETIC-STATES','scanner','damaged');
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}' is distinct from damaged_id::text then raise exception 'damaged filter failed'; end if;
  page:=public.inventory_asset_page('SYNTHETIC-STATES','scanner','return_to_puebla');
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}' is distinct from puebla_id::text then raise exception 'return_to_puebla filter failed'; end if;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',warranty_id,person);
    raise exception using errcode='XX000',message='warranty assignment accepted';
  exception when raise_exception then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',damaged_id,person);
    raise exception using errcode='XX000',message='damaged assignment accepted';
  exception when raise_exception then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',puebla_id,person);
    raise exception using errcode='XX000',message='return_to_puebla assignment accepted';
  exception when raise_exception then null; end;
  movement:=public.inventory_operation(req,'assign',stored,person);
  if public.inventory_operation(req,'assign',stored,person) is distinct from movement then raise exception 'storage assignment retry failed'; end if;
  summary:=public.inventory_dashboard();
  if (summary->>'available')::bigint is distinct from (prior_summary->>'available')::bigint
    or (summary->>'in_custody')::bigint is distinct from (prior_summary->>'in_custody')::bigint+1 then raise exception 'custody incorrectly counted'; end if;
  page:=public.inventory_asset_page('SYNTHETIC-STATES','scanner','in_custody');
  if jsonb_array_length(page->'rows')<>1 or page#>>'{rows,0,id}' is distinct from stored::text then raise exception 'storage custody drilldown failed'; end if;
  page:=public.inventory_asset_page('SYNTHETIC-STATES','scanner','available');
  if jsonb_array_length(page->'rows')<>0 then raise exception 'assigned storage still available'; end if;
  perform public.inventory_save_record(gen_random_uuid(),'asset',stored,1,'{"operational_state":"warranty"}');
  if not exists(select 1 from public.inventory_assignments where id=movement and returned_at is null)
    then raise exception 'state edit removed existing custody'; end if;
  perform public.inventory_operation(gen_random_uuid(),'return',stored,movement);
  perform public.inventory_save_record(gen_random_uuid(),'asset',warranty_id,1,'{"operational_state":"operational"}');
  movement:=public.inventory_operation(gen_random_uuid(),'assign',warranty_id,person);
  perform public.inventory_operation(gen_random_uuid(),'return',warranty_id,movement);
  perform public.inventory_retire_asset(gen_random_uuid(),stored,2,'irreparable');
  if public.inventory_asset_detail(stored)#>>'{retirement,previous_state}' is distinct from 'warranty'
    then raise exception 'retirement lost previous state'; end if;
  perform public.inventory_retire_asset(gen_random_uuid(),damaged_id,1,'irreparable');
  if public.inventory_asset_detail(damaged_id)#>>'{retirement,previous_state}' is distinct from 'damaged'
    then raise exception 'damaged retirement lost previous state'; end if;
  perform public.inventory_retire_asset(gen_random_uuid(),puebla_id,1,'irreparable');
  if public.inventory_asset_detail(puebla_id)#>>'{retirement,previous_state}' is distinct from 'return_to_puebla'
    then raise exception 'return_to_puebla retirement lost previous state'; end if;
end
$physical_states$;

rollback;


-- Shared custody: each responsible person has an independent active assignment.
begin;
insert into public.inventory_people(id,display_name,active) values
 ('e9100000-0000-4000-8000-000000000001','Synthetic shared A',true),
 ('e9100000-0000-4000-8000-000000000002','Synthetic shared B',true),
 ('e9100000-0000-4000-8000-000000000003','Synthetic inactive',false);
insert into public.inventory_assets(id,category_code,operational_state,asset_tag) values
 ('e9200000-0000-4000-8000-000000000001','scanner','operational','SYNTHETIC-SHARED-PARENT'),
 ('e9200000-0000-4000-8000-000000000002','battery','operational','SYNTHETIC-SHARED-CHILD');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $shared_custody$
declare
  parent_id constant uuid:='e9200000-0000-4000-8000-000000000001';
  child_id constant uuid:='e9200000-0000-4000-8000-000000000002';
  person_a constant uuid:='e9100000-0000-4000-8000-000000000001';
  person_b constant uuid:='e9100000-0000-4000-8000-000000000002';
  inactive_person constant uuid:='e9100000-0000-4000-8000-000000000003';
  assignment_a uuid; assignment_b uuid; request_b uuid:=gen_random_uuid();
  data jsonb; baseline jsonb; summary jsonb; linked_doc jsonb;
begin
  perform public.inventory_operation(gen_random_uuid(),'link',parent_id,child_id);
  baseline:=public.inventory_dashboard();
  assignment_a:=public.inventory_operation(gen_random_uuid(),'assign',parent_id,person_a);
  assignment_b:=public.inventory_operation(request_b,'assign',parent_id,person_b);
  if assignment_a=assignment_b or public.inventory_operation(request_b,'assign',parent_id,person_b) is distinct from assignment_b
    then raise exception 'shared assignment idempotence failed'; end if;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',parent_id,person_a);
    raise exception using errcode='XX000',message='duplicate responsible person accepted';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',parent_id,inactive_person);
    raise exception using errcode='XX000',message='inactive shared assignee accepted';
  exception when raise_exception then null; end;
  begin
    perform public.inventory_operation(gen_random_uuid(),'assign',child_id,person_b);
    raise exception using errcode='XX000',message='linked child assigned directly';
  exception when raise_exception then null; end;
  data:=public.inventory_asset_detail(parent_id);
  if jsonb_array_length(data->'custody')<>2 or
     not exists(select 1 from jsonb_array_elements(data->'custody') c where c->>'assignment_id'=assignment_a::text and c->>'mode'='direct') or
     not exists(select 1 from jsonb_array_elements(data->'custody') c where c->>'assignment_id'=assignment_b::text and c->>'mode'='direct')
    then raise exception 'shared direct custody not visible'; end if;
  data:=public.inventory_asset_detail(child_id);
  if jsonb_array_length(data->'custody')<>2 or
     not exists(select 1 from jsonb_array_elements(data->'custody') c where c->>'person_id'=person_a::text and c->>'mode'='linked') or
     not exists(select 1 from jsonb_array_elements(data->'custody') c where c->>'person_id'=person_b::text and c->>'mode'='linked')
    then raise exception 'shared inherited custody not visible'; end if;
  if (public.inventory_person_detail(person_a)->>'custody_total')::int<>2 or
     (public.inventory_person_detail(person_b)->>'custody_total')::int<>2
    then raise exception 'shared asset missing from employee detail'; end if;
  summary:=public.inventory_dashboard();
  if (summary->>'in_custody')::bigint is distinct from (baseline->>'in_custody')::bigint+2 or
     (summary->>'available')::bigint is distinct from (baseline->>'available')::bigint-1
    then raise exception 'shared custody counted duplicate assets'; end if;
  data:=public.inventory_asset_page('SYNTHETIC-SHARED',null,'in_custody');
  if jsonb_array_length(data->'rows')<>2 then raise exception 'shared drilldown duplicated or omitted assets'; end if;
  perform public.inventory_operation(gen_random_uuid(),'return',parent_id,assignment_a);
  data:=public.inventory_asset_detail(parent_id);
  if jsonb_array_length(data->'custody')<>1 or data#>>'{custody,0,assignment_id}' is distinct from assignment_b::text
    then raise exception 'individual return removed another responsible person'; end if;
  data:=public.inventory_asset_detail(child_id);
  if jsonb_array_length(data->'custody')<>1 or data#>>'{custody,0,person_id}' is distinct from person_b::text or
     (public.inventory_person_detail(person_a)->>'custody_total')::int<>0 or
     (public.inventory_person_detail(person_b)->>'custody_total')::int<>2
    then raise exception 'individual return corrupted linked or person custody'; end if;
  linked_doc:=public.inventory_linked_custody_history(child_id,null,0);
  if not exists(select 1 from jsonb_array_elements(linked_doc->'rows') r where r->>'assignment_id'=assignment_a::text and r->>'ended_at' is not null)
     or not exists(select 1 from jsonb_array_elements(linked_doc->'rows') r where r->>'assignment_id'=assignment_b::text and r->>'ended_at' is null)
    then raise exception 'shared inherited history incorrect'; end if;
  if jsonb_array_length(public.inventory_asset_page('SYNTHETIC-SHARED',null,'available')->'rows')<>0
    then raise exception 'partially returned equipment shown available'; end if;
  perform public.inventory_operation(gen_random_uuid(),'return',parent_id,assignment_b);
  summary:=public.inventory_dashboard();
  if (summary->>'in_custody')::bigint is distinct from (baseline->>'in_custody')::bigint or
     (summary->>'available')::bigint is distinct from (baseline->>'available')::bigint
    then raise exception 'final return did not restore counts'; end if;
  data:=public.inventory_asset_page('SYNTHETIC-SHARED',null,'available');
  if jsonb_array_length(data->'rows')<>1 or data#>>'{rows,0,id}' is distinct from parent_id::text
    then raise exception 'final return available drilldown incorrect'; end if;
  data:=public.inventory_asset_detail(parent_id);
  if jsonb_array_length(data->'custody')<>0 or jsonb_array_length(data->'history')<>2 or
     exists(select 1 from jsonb_array_elements(data->'history') h where h->>'returned_at' is null)
    then raise exception 'shared direct history not preserved'; end if;
  assignment_a:=public.inventory_operation(gen_random_uuid(),'assign',parent_id,person_a);
  if not exists(select 1 from public.inventory_assignments where id=assignment_a and returned_at is null)
    then raise exception 'reassignment of previous responsible person failed'; end if;
end
$shared_custody$;
rollback;

-- Catalog ordering selector: legacy default, semantic sorts, opaque cursor and validation.
begin;
reset role;
insert into public.inventory_assets(id,category_code,asset_tag,serial_number,brand,model,operational_state) values
 ('f0000000-0000-4000-8000-000000000001','phone','10','SORTFIX-10','ZETA','Model Z','unknown'),
 ('f0000000-0000-4000-8000-000000000002','phone','2','SORTFIX-02','ALPHA','Model A','operational'),
 ('f0000000-0000-4000-8000-000000000003','phone','APLICATIVOS-2','SORTFIX-APP2','ALPHA','Model B','operational'),
 ('f0000000-0000-4000-8000-000000000004','computer','APLICATIVOS-10','SORTFIX-APP10','ALPHA','Model C','repair'),
 ('f0000000-0000-4000-8000-000000000005','phone',null,'SORTFIX-NULL','BETA','Model D','unknown'),
 ('f0000000-0000-4000-8000-000000000006','computer','INV-3','SORTFIX-INV','BETA','Model E','lost');
insert into public.inventory_assets(id,category_code,asset_tag,serial_number,brand,model,operational_state)
select ('f1000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'scanner','GEN-'||lpad(i::text,2,'0'),
  'SORTGEN-'||lpad(i::text,2,'0'),'SORTGEN','MODEL','operational'
from generate_series(1,26) as s(i);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $asset_sorting$
declare
  p jsonb;
  first_cursor text;
  expected_equipo constant jsonb:='["f0000000-0000-4000-8000-000000000004","f0000000-0000-4000-8000-000000000006","f0000000-0000-4000-8000-000000000002","f0000000-0000-4000-8000-000000000003","f0000000-0000-4000-8000-000000000005","f0000000-0000-4000-8000-000000000001"]'::jsonb;
  expected_folio constant jsonb:='["f0000000-0000-4000-8000-000000000002","f0000000-0000-4000-8000-000000000001","f0000000-0000-4000-8000-000000000003","f0000000-0000-4000-8000-000000000004","f0000000-0000-4000-8000-000000000006","f0000000-0000-4000-8000-000000000005"]'::jsonb;
  expected_serie constant jsonb:='["f0000000-0000-4000-8000-000000000002","f0000000-0000-4000-8000-000000000001","f0000000-0000-4000-8000-000000000004","f0000000-0000-4000-8000-000000000003","f0000000-0000-4000-8000-000000000006","f0000000-0000-4000-8000-000000000005"]'::jsonb;
  expected_estado constant jsonb:='["f0000000-0000-4000-8000-000000000005","f0000000-0000-4000-8000-000000000001","f0000000-0000-4000-8000-000000000002","f0000000-0000-4000-8000-000000000003","f0000000-0000-4000-8000-000000000004","f0000000-0000-4000-8000-000000000006"]'::jsonb;
begin
  p:=public.inventory_asset_page('SORTFIX',null,null,null);
  if p#>'{rows,0}'->>'id' is distinct from 'f0000000-0000-4000-8000-000000000001'
    or p#>'{rows,5}'->>'id' is distinct from 'f0000000-0000-4000-8000-000000000006'
    or p->>'next_cursor' is not null
    then raise exception 'legacy asset order changed'; end if;
  p:=public.inventory_asset_page('SORTFIX',null,null,null,null,false,'equipo',null);
  if jsonb_path_query_array(p,'$.rows[*].id') is distinct from expected_equipo or p->>'next_cursor' is not null
    then raise exception 'equipo sort incorrect'; end if;
  p:=public.inventory_asset_page('SORTFIX',null,null,null,null,false,'folio',null);
  if jsonb_path_query_array(p,'$.rows[*].id') is distinct from expected_folio then raise exception 'folio sort incorrect'; end if;
  p:=public.inventory_asset_page('SORTFIX',null,null,null,null,false,'serie',null);
  if jsonb_path_query_array(p,'$.rows[*].id') is distinct from expected_serie then raise exception 'serie sort incorrect'; end if;
  p:=public.inventory_asset_page('SORTFIX',null,null,null,null,false,'estado',null);
  if jsonb_path_query_array(p,'$.rows[*].id') is distinct from expected_estado then raise exception 'estado sort incorrect'; end if;
  if exists(select 1 from jsonb_array_elements(p->'rows') r where r ? 'sort_key') then raise exception 'internal sort key leaked'; end if;
  p:=public.inventory_asset_page('SORTGEN',null,null,null,null,false,'serie',null);
  if jsonb_array_length(p->'rows')<>25 or (p->>'more')::boolean is not true
    or p->>'next_cursor' is null or p->>'next_cursor' !~ '^[0-9a-f]+$'
    or p#>>'{rows,0,id}'<>'f1000000-0000-4000-8000-000000000001'
    then raise exception 'sorted first page incorrect'; end if;
  first_cursor:=p->>'next_cursor';
  p:=public.inventory_asset_page('SORTGEN',null,null,null,null,false,'serie',first_cursor);
  if jsonb_array_length(p->'rows')<>1 or (p->>'more')::boolean is not false or p->>'next_cursor' is not null
    or p#>>'{rows,0,id}'<>'f1000000-0000-4000-8000-000000000026'
    then raise exception 'sorted cursor page incorrect'; end if;
  begin
    perform public.inventory_asset_page('',null,null,null,null,false,'inventado',null);
    raise exception using errcode='XX000',message='invalid sort accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_asset_page('',null,null,null,null,false,'serie','zz');
    raise exception using errcode='XX000',message='invalid cursor accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_asset_page('',null,null,gen_random_uuid(),null,false,'serie',null);
    raise exception using errcode='XX000',message='mixed legacy cursor accepted';
  exception when invalid_parameter_value then null; end;
end
$asset_sorting$;
rollback;

-- Safe catalog deletion: unused products/locations only, idempotent, audited, admin-only.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $catalog_delete$
declare
  prod uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid();
  unused_product uuid:=gen_random_uuid(); unused_location uuid:=gen_random_uuid(); req uuid;
begin
  perform public.inventory_save_record(gen_random_uuid(),'product',unused_product,0,'{"category_code":"accessory","label":"Synthetic removable product","part_number":"DEL-1"}');
  req:=gen_random_uuid();
  if public.inventory_delete_catalog_record(req,'product',unused_product,1)<>2 then raise exception 'product delete failed'; end if;
  if exists(select 1 from public.inventory_products where id=unused_product) then raise exception 'product survived delete'; end if;
  if public.inventory_delete_catalog_record(req,'product',unused_product,1)<>2 then raise exception 'product delete retry failed'; end if;
  if not exists(select 1 from public.inventory_record_audit where request_id=req and entity='product' and record_id=unused_product
     and previous_revision=1 and new_revision=2 and changed_fields=array['_deleted']::text[]) then raise exception 'delete audit missing'; end if;
  begin
    perform public.inventory_delete_catalog_record(gen_random_uuid(),'product',unused_product,1);
    raise exception using errcode='XX000',message='deleted product deleted twice';
  exception when serialization_failure then null; end;
  perform public.inventory_save_record(gen_random_uuid(),'location',unused_location,0,'{"name":"Synthetic removable location"}');
  if public.inventory_delete_catalog_record(gen_random_uuid(),'location',unused_location,1)<>2 then raise exception 'location delete failed'; end if;
  if exists(select 1 from public.inventory_locations where id=unused_location) then raise exception 'location survived delete'; end if;
  perform public.inventory_save_record(gen_random_uuid(),'location',loc,0,'{"name":"Synthetic protected location"}');
  perform public.inventory_save_record(gen_random_uuid(),'product',prod,0,'{"category_code":"accessory","label":"Synthetic protected product","part_number":"DEL-2"}');
  perform public.inventory_create_stock(gen_random_uuid(),gen_random_uuid(),prod,loc);
  begin
    perform public.inventory_delete_catalog_record(gen_random_uuid(),'product',prod,1);
    raise exception using errcode='XX000',message='product with stock deleted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_delete_catalog_record(gen_random_uuid(),'location',loc,1);
    raise exception using errcode='XX000',message='location with stock deleted';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  begin
    perform public.inventory_delete_catalog_record(gen_random_uuid(),'product',prod,1);
    raise exception using errcode='XX000',message='member catalog deletion accepted';
  exception when insufficient_privilege then null; end;
end
$catalog_delete$;
rollback;

-- Computers use free-form notes instead of part numbers; other categories keep identifiers.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $computer_notes$
declare c uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); detail jsonb;
begin
  perform public.inventory_save_record(gen_random_uuid(),'asset',c,0,'{"category_code":"computer","operational_state":"operational"}');
  perform public.inventory_save_record(gen_random_uuid(),'asset',p,0,'{"category_code":"phone","operational_state":"operational"}');
  if public.inventory_save_identifiers(gen_random_uuid(),c,1,'{"notes":"Equipo dañado en bisagra"}')<>2
    then raise exception 'computer notes save failed'; end if;
  if not exists(select 1 from public.inventory_identifiers where asset_id=c and kind='notes' and value='Equipo dañado en bisagra')
    then raise exception 'computer notes missing'; end if;
  detail:=public.inventory_asset_detail(c);
  if detail#>>'{identifiers,0,kind}'<>'notes' or detail#>>'{identifiers,0,value}'<>'Equipo dañado en bisagra'
    then raise exception 'computer notes detail failed'; end if;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),c,2,'{"part_number":"Synthetic"}');
    raise exception using errcode='XX000',message='computer part number accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_save_identifiers(gen_random_uuid(),p,1,'{"notes":"Synthetic"}')<>2 then raise exception 'phone notes save failed'; end if;
  if public.inventory_save_identifiers(gen_random_uuid(),c,2,('{"notes":"'||repeat('x',500)||'"}')::jsonb)<>3
    then raise exception 'computer long notes failed'; end if;
  begin
    perform public.inventory_save_identifiers(gen_random_uuid(),c,3,('{"notes":"'||repeat('x',501)||'"}')::jsonb);
    raise exception using errcode='XX000',message='oversized computer notes accepted';
  exception when invalid_parameter_value then null; end;
  if public.inventory_save_identifiers(gen_random_uuid(),p,2,'{"imei1":"000000000000001"}')<>3
    then raise exception 'phone IMEI save failed'; end if;
end
$computer_notes$;
rollback;
