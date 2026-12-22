-- Datos sintéticos anteriores a la migración de formularios dinámicos (12b-inv).
insert into public.inventory_assets(id,category_code,asset_tag,serial_number,brand,operational_state)
values
  ('92000000-0000-4000-8000-000000000001','charger',null,'HIST-CHG','Marca histórica','operational'),
  ('92000000-0000-4000-8000-000000000002','accessory','ACC-000010','HIST-ACC','Marca histórica','operational')
on conflict (id) do nothing;

insert into public.inventory_identifiers(asset_id,kind,value)
values ('92000000-0000-4000-8000-000000000002','part_number','HIST-PART')
on conflict (asset_id,kind) do nothing;

insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash)
values ('91000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','asset','92000000-0000-4000-8000-000000000002',0,1,array['asset_tag'],repeat('a',64))
on conflict (request_id) do nothing;
