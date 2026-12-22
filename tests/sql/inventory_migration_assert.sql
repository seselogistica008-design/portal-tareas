-- Contratos de la migración incremental 12b-inv. Se ejecuta después de aplicar
-- dos veces docs/inventory-dynamic-asset-forms-migration.sql sobre el esquema
-- previo con inventory_migration_seed.sql.
do $$
begin
  if not exists (select 1 from information_schema.columns
    where table_schema='public' and table_name='inventory_assets' and column_name='ip_address' and data_type='text') then
    raise exception 'ip_address column missing';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
    where conname='inventory_assets_ip_address_check' and conrelid='public.inventory_assets'::regclass) then
    raise exception 'ip constraint missing';
  end if;
  if (select count(*) from public.inventory_assets
      where id in ('92000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000002'))<>2 then
    raise exception 'seed rows lost';
  end if;
  if (select asset_tag from public.inventory_assets where id='92000000-0000-4000-8000-000000000001') is not null then
    raise exception 'historical charger folio changed';
  end if;
  if (select asset_tag from public.inventory_assets where id='92000000-0000-4000-8000-000000000002')<>'ACC-000010' then
    raise exception 'historical accessory folio changed';
  end if;
  if not exists (select 1 from public.inventory_identifiers
    where asset_id='92000000-0000-4000-8000-000000000002' and kind='part_number' and value='HIST-PART') then
    raise exception 'identifier lost';
  end if;
  if not exists (select 1 from public.inventory_record_audit
    where request_id='91000000-0000-4000-8000-000000000001') then
    raise exception 'audit lost';
  end if;
  if has_sequence_privilege('authenticated','inventory_private.folio_accessory_seq','USAGE')
     or has_sequence_privilege('anon','inventory_private.folio_accessory_seq','USAGE') then
    raise exception 'sequence exposed';
  end if;
end;
$$;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare
  a uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
  preview text; tag text;
begin
  preview:=public.inventory_folio_preview('accessory');
  if preview<>'ACC-000011' then raise exception 'sequence was not seeded over history: %',preview; end if;
  if public.inventory_folio_preview('accessory')<>preview then raise exception 'preview consumed a folio'; end if;
  if public.inventory_save_record(req,'asset',a,0,'{"category_code":"accessory","operational_state":"operational"}')<>1 then
    raise exception 'accessory create';
  end if;
  select asset_tag into tag from public.inventory_assets where id=a;
  if tag<>preview then raise exception 'assigned % differs from preview %',tag,preview; end if;
  if public.inventory_folio_preview('accessory')<>'ACC-000012' then raise exception 'next preview incorrect'; end if;
  if public.inventory_save_record(req,'asset',a,0,'{"category_code":"accessory","operational_state":"operational"}')<>1 then
    raise exception 'idempotent retry failed';
  end if;
  if (select asset_tag from public.inventory_assets where id=a)<>tag then raise exception 'retry changed folio'; end if;

  if public.inventory_save_record(gen_random_uuid(),'asset',p,0,'{"category_code":"printer","operational_state":"operational","ip_address":"192.168.1.10"}')<>1 then
    raise exception 'printer create';
  end if;
  if public.inventory_asset_detail(p)->'asset'->>'ip_address'<>'192.168.1.10' then raise exception 'ip missing in detail'; end if;
  if public.inventory_save_record(gen_random_uuid(),'asset',p,1,'{"ip_address":null}')<>2 then raise exception 'ip clear failed'; end if;

  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset',gen_random_uuid(),0,'{"category_code":"battery","operational_state":"operational","asset_tag":"ACC-000099"}');
    raise exception 'wrong prefix accepted';
  exception when invalid_parameter_value then null; end;

  if public.inventory_save_record(gen_random_uuid(),'asset','92000000-0000-4000-8000-000000000001',1,'{"brand":"Marca editada"}')<>2 then
    raise exception 'historical edit failed';
  end if;
  if (select asset_tag from public.inventory_assets where id='92000000-0000-4000-8000-000000000001') is not null then
    raise exception 'historical folio changed on edit';
  end if;
  begin
    perform public.inventory_save_record(gen_random_uuid(),'asset','92000000-0000-4000-8000-000000000001',2,'{"asset_tag":"CAR-000001"}');
    raise exception 'historical folio assigned';
  exception when invalid_parameter_value then null; end;
end;
$$;
rollback;
