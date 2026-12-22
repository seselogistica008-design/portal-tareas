-- Portal360 · Migración preparada para revisión de ChatGPT.
-- NO EJECUTAR en producción hasta que la revisión y la prueba en un entorno
-- aislado estén completas. Aplica el cambio canónico de supabase/schema.sql:
--   * columna opcional inventory_assets.ip_address (IPv4 validada)
--   * secuencias privadas y folio automático ACC/BAT/CAR
--   * vista previa sin consumo y asignación definitiva en save_record
-- Preflight de solo lectura sugerido antes de ejecutar:
--   select upper(btrim(asset_tag)), count(*)
--     from public.inventory_assets
--     where btrim(asset_tag) ~* '^(ACC|BAT|CAR)-[0-9]{6,10}$'
--     group by 1 having count(*)>1;
-- Si devuelve filas, resolver los folios duplicados antes del índice único.
-- Verificar también que inventory_private no esté expuesto en la Data API.

begin;

alter table public.inventory_assets add column if not exists ip_address text;
do $ip_check$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'inventory_assets_ip_address_check'
      and conrelid = 'public.inventory_assets'::regclass
  ) then
    alter table public.inventory_assets add constraint inventory_assets_ip_address_check check (ip_address is null or
      case when ip_address ~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$'
        then family(ip_address::inet)=4 and host(ip_address::inet)=ip_address else false end);
  end if;
end
$ip_check$;

create sequence if not exists inventory_private.folio_accessory_seq as bigint start 1 increment 1 no cycle;
create sequence if not exists inventory_private.folio_battery_seq as bigint start 1 increment 1 no cycle;
create sequence if not exists inventory_private.folio_charger_seq as bigint start 1 increment 1 no cycle;
revoke all on sequence inventory_private.folio_accessory_seq, inventory_private.folio_battery_seq,
  inventory_private.folio_charger_seq from public,anon,authenticated,service_role;

-- Inicializa las secuencias por encima de cualquier folio histórico con el
-- mismo prefijo, sin retroceder una secuencia ya usada.
do $folio_seed$
declare v_prefix text; v_seq regclass; v_max bigint; v_last bigint; v_called boolean; v_next bigint;
begin
  for v_prefix,v_seq in
    select * from (values
      ('ACC','inventory_private.folio_accessory_seq'::regclass),
      ('BAT','inventory_private.folio_battery_seq'::regclass),
      ('CAR','inventory_private.folio_charger_seq'::regclass)
    ) s(prefix,seq)
  loop
    execute format('select coalesce(max((regexp_match(upper(btrim(asset_tag)), ''^%s-([0-9]{6,10})$''))[1]::bigint),0) from public.inventory_assets where upper(btrim(asset_tag)) ~ ''^%s-[0-9]{6,10}$''', v_prefix, v_prefix) into v_max;
    execute format('select last_value,is_called from %s', v_seq) into v_last,v_called;
    v_next:=case when v_called then v_last+1 else v_last end;
    perform setval(v_seq, greatest(v_max,v_next-1,1), v_max>0 or v_next>1);
  end loop;
end
$folio_seed$;

create unique index if not exists inventory_assets_generated_folio_key
  on public.inventory_assets(upper(btrim(asset_tag)))
  where btrim(asset_tag) ~* '^(ACC|BAT|CAR)-[0-9]{6,10}$';

-- Definición de guardado con folio automático y validación de IP.
create or replace function inventory_private.save_record(
  p_request uuid,p_entity text,p_id uuid,p_expected bigint,p_fields jsonb
) returns bigint
language plpgsql security definer set search_path=''
as $inventory_save$
declare
  v_actor uuid:=auth.uid();
  v_table text;
  v_allowed text[];
  v_required text[];
  v_key text;
  v_val jsonb;
  v_old jsonb;
  v_next jsonb;
  v_hash text;
  v_audit public.inventory_record_audit%rowtype;
  v_revision bigint;
  v_changes text[];
  v_columns text;
  v_values text;
  v_sim_ids jsonb:='{}'::jsonb;
  v_payload jsonb:=p_fields;
begin
  if v_actor is null or not (public.is_super_admin() or public.is_it()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  case p_entity
    when 'asset' then
      v_table:='inventory_assets';
      v_allowed:=array['category_code','location_id','asset_tag','serial_number','brand','model','model_number','device_name','ip_address','operational_state'];
      v_required:=array['category_code','operational_state'];
    when 'person' then
      v_table:='inventory_people';v_allowed:=array['display_name','employee_code','company'];v_required:=array['display_name'];
    when 'location' then
      v_table:='inventory_locations';v_allowed:=array['name'];v_required:=array['name'];
    when 'product' then
      v_table:='inventory_products';v_allowed:=array['category_code','label','part_number'];v_required:=array['category_code','label'];
    else raise exception using errcode='22023',message='Entidad inválida';
  end case;
  if p_entity in ('location','product') and not public.is_admin() then
    raise exception using errcode='42501',message='Catálogos reservados a administradores';
  end if;
  if p_request is null or p_id is null or p_expected is null or p_expected<0
     or p_fields is null or jsonb_typeof(p_fields)<>'object' or p_fields='{}'::jsonb
     or octet_length(p_fields::text)>8192 then
    raise exception using errcode='22023',message='Solicitud inválida';
  end if;
  -- SIM creation only. Keep the full payload for idempotent retries and
  -- exclude identifiers from the dynamic inventory_assets column list.
  if p_entity='asset' and p_expected=0 and p_fields->>'category_code'='sim' then
    foreach v_key in array array['iccid','chip_code','phone_number','notes'] loop
      if not (p_fields ? v_key) then continue; end if;
      v_val:=p_fields->v_key;
      if jsonb_typeof(v_val)<>'string' or btrim(p_fields->>v_key)=''
         or btrim(p_fields->>v_key)<>p_fields->>v_key or (p_fields->>v_key) ~ '[[:cntrl:]]'
         or (v_key='phone_number' and (p_fields->>v_key) !~ '^[+]?[0-9]{7,15}$')
         or (v_key='notes' and char_length(p_fields->>v_key)>500)
         or (v_key='iccid' and (p_fields->>v_key) !~ '^[0-9]{18,22}$')
         or (v_key='chip_code' and (p_fields->>v_key) !~ '^[0-9]{9}[A-Za-z]?$') then
        raise exception using errcode='22023',message='Identificador de SIM inválido';
      end if;
      v_sim_ids:=v_sim_ids||jsonb_build_object(v_key,v_val);
      p_fields:=p_fields-v_key;
    end loop;
  end if;
  for v_key,v_val in select key,value from pg_catalog.jsonb_each(p_fields) loop
    if not (v_key=any(v_allowed)) or jsonb_typeof(v_val) not in ('string','null')
       or (jsonb_typeof(v_val)='string' and (v_val#>>'{}'='' or v_val#>>'{}'<>btrim(v_val#>>'{}')))
       or (v_key=any(v_required) and v_val='null'::jsonb) then
      raise exception using errcode='22023',message='Campo inválido o no permitido';
    end if;
    if v_key='ip_address' and v_val<>'null'::jsonb then
      if (v_val#>>'{}') !~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$' then
        raise exception using errcode='22023',message='Dirección IP inválida';
      end if;
    end if;
  end loop;
  if p_expected=0 then
    foreach v_key in array v_required loop
      if not (p_fields ? v_key) then raise exception using errcode='22023',message='Falta campo obligatorio'; end if;
    end loop;
  end if;
  -- Serialize identity-changing manual asset writes with import confirmation.
  if p_entity='asset' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-asset-import-v1',0));
  elsif p_entity='product' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-product-import-v1',0));
  end if;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_payload::text,'UTF8')),'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_audit from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_audit.actor_id=v_actor and v_audit.entity=p_entity and v_audit.record_id=p_id
       and v_audit.previous_revision=p_expected and v_audit.payload_hash=v_hash and v_audit.import_source_key is null and v_audit.retirement_reason is null and v_audit.transfer_reason is null then
      return v_audit.new_revision;
    end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  -- Per-record lock also serializes creation of the same UUID. Existing rows
  -- share their row lock with assign/return/link/unlink.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record-row:'||p_entity||':'||p_id::text,0));
  execute format('select to_jsonb(t) from public.%I t where id=$1 for update',v_table) into v_old using p_id;
  if (v_old is null and p_expected<>0) or (v_old is not null and (v_old->>'revision')::bigint<>p_expected) then
    raise exception using errcode='40001',message='Registro cambió; vuelve a consultarlo';
  end if;
  v_next:=coalesce(v_old,'{}'::jsonb)||p_fields;
  -- Category is immutable after creation: links and stock depend on it.
  if p_entity in ('asset','product') then
    if v_old is not null and v_old->>'category_code' is distinct from v_next->>'category_code' then
      raise exception using errcode='22023',message='No se permite reclasificar un registro existente';
    end if;
    if not exists(select 1 from public.inventory_categories where code=v_next->>'category_code' and active) then
      raise exception 'Categoría no disponible';
    end if;
  end if;
  if p_entity='asset' and p_fields ? 'ip_address' and p_fields->'ip_address' <> 'null'::jsonb and v_next->>'category_code'<>'printer' then
    raise exception using errcode='22023',message='La dirección IP solo aplica a impresoras';
  end if;
  if p_entity='asset' then
    if v_old is not null and p_fields ? 'location_id' then
      raise exception using errcode='22023',message='Cambia la ubicación mediante el flujo auditado';
    end if;
    if v_old is null and v_next->>'location_id' is not null and not exists(
      select 1 from public.inventory_locations where id=(v_next->>'location_id')::uuid and active
    ) then raise exception 'Ubicación no disponible'; end if;
    if v_next->>'operational_state'='retired' or v_old->>'operational_state'='retired' then
      raise exception using errcode='22023',message='La baja requiere el flujo controlado; los activos retirados son de solo lectura';
    end if;
  end if;
  -- Reserva del espacio de folios automáticos: solo la categoría que lo posee
  -- puede usar su prefijo y un folio generado no se reemplaza en ediciones.
  if p_entity='asset' and p_fields ? 'asset_tag' then
    if (p_fields->>'asset_tag') ~* '^(ACC|BAT|CAR)-[0-9]{6,10}$' then
      if (upper(left(p_fields->>'asset_tag',3))='ACC' and v_next->>'category_code'<>'accessory')
         or (upper(left(p_fields->>'asset_tag',3))='BAT' and v_next->>'category_code'<>'battery')
         or (upper(left(p_fields->>'asset_tag',3))='CAR' and v_next->>'category_code'<>'charger') then
        raise exception using errcode='22023',message='El prefijo del folio no corresponde a la categoría';
      end if;
    end if;
    if p_expected>0 and v_next->>'category_code' in ('accessory','battery','charger')
       and (p_fields->>'asset_tag') is distinct from (v_old->>'asset_tag') then
      raise exception using errcode='22023',message='El folio automático no se puede modificar';
    end if;
  end if;
  -- El folio definitivo de estas categorías lo asigna el servidor dentro de
  -- la misma transacción. La vista previa del cliente nunca es autoritativa.
  if p_entity='asset' and p_expected=0 and (p_fields->>'category_code') in ('accessory','battery','charger') then
    p_fields:=p_fields-'asset_tag';
    if p_fields->>'category_code'='accessory' then
      p_fields:=p_fields||jsonb_build_object('asset_tag','ACC-'||lpad(nextval('inventory_private.folio_accessory_seq')::text,6,'0'));
    elsif p_fields->>'category_code'='battery' then
      p_fields:=p_fields||jsonb_build_object('asset_tag','BAT-'||lpad(nextval('inventory_private.folio_battery_seq')::text,6,'0'));
    else
      p_fields:=p_fields||jsonb_build_object('asset_tag','CAR-'||lpad(nextval('inventory_private.folio_charger_seq')::text,6,'0'));
    end if;
    v_next:=coalesce(v_old,'{}'::jsonb)||p_fields;
  end if;
  -- The dynamic table is selected only from hard-coded branches. Columns
  -- come exclusively from the whitelist validated above; values are bound.
  select array_agg(key order by key) into v_changes
    from pg_catalog.jsonb_each(p_fields)
    where v_old is null or value is distinct from (v_old->key);
  if v_changes is null then raise exception using errcode='22023',message='No hay cambios'; end if;
  v_revision:=p_expected+1;
  if v_old is null then
    select string_agg(format('%I',key),',' order by key),
           string_agg(format('r.%I',key),',' order by key)
      into v_columns,v_values from pg_catalog.jsonb_each(p_fields);
    execute format('insert into public.%I(id,revision,%s) select $1,$2,%s from pg_catalog.jsonb_populate_record(null::public.%I,$3) r',
      v_table,v_columns,v_values,v_table) using p_id,v_revision,p_fields;
  else
    select string_agg(format('%I=r.%I',key,key),',' order by key)
      into v_columns from pg_catalog.jsonb_each(p_fields);
    execute format('update public.%I t set revision=$2,%s from pg_catalog.jsonb_populate_record(null::public.%I,$3) r where t.id=$1',
      v_table,v_columns,v_table) using p_id,v_revision,p_fields;
  end if;
  if v_sim_ids<>'{}'::jsonb then
    insert into public.inventory_identifiers(asset_id,kind,value)
      select p_id,key,value from pg_catalog.jsonb_each_text(v_sim_ids);
    v_changes:=v_changes||array(select 'identifier.'||key from pg_catalog.jsonb_each(v_sim_ids) order by key);
  end if;
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash)
    values(p_request,v_actor,p_entity,p_id,p_expected,v_revision,v_changes,v_hash);
  return v_revision;
end
$inventory_save$;
revoke all on function inventory_private.save_record(uuid,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function inventory_private.save_record(uuid,text,uuid,bigint,jsonb) to authenticated;

-- Vista previa (private + wrapper público) sin consumir la secuencia.
create or replace function inventory_private.preview_folio(p_category text)
returns text language plpgsql security definer set search_path=''
as $inventory_preview_folio$
declare v_prefix text; v_last bigint; v_called boolean; v_next bigint;
begin
  if auth.uid() is null or not (public.is_super_admin() or public.is_it()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_category='accessory' then
    v_prefix:='ACC';select last_value,is_called into v_last,v_called from inventory_private.folio_accessory_seq;
  elsif p_category='battery' then
    v_prefix:='BAT';select last_value,is_called into v_last,v_called from inventory_private.folio_battery_seq;
  elsif p_category='charger' then
    v_prefix:='CAR';select last_value,is_called into v_last,v_called from inventory_private.folio_charger_seq;
  else
    raise exception using errcode='22023',message='Categoría de folio inválida';
  end if;
  v_next:=case when v_called then v_last+1 else v_last end;
  return v_prefix||'-'||lpad(v_next::text,6,'0');
end
$inventory_preview_folio$;
revoke all on function inventory_private.preview_folio(text) from public,anon,authenticated,service_role;
grant execute on function inventory_private.preview_folio(text) to authenticated;

create or replace function public.inventory_folio_preview(p_category text)
returns text language sql security invoker set search_path=''
as $$ select inventory_private.preview_folio(p_category); $$;
revoke all on function public.inventory_folio_preview(text) from public,anon,authenticated,service_role;
grant execute on function public.inventory_folio_preview(text) to authenticated;

-- Detalle del activo con ip_address (misma firma y permisos).
create or replace function public.inventory_asset_detail(p_asset uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_asset_detail$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_asset is null then raise exception using errcode='22023',message='Activo inválido'; end if;
  with a as (
    select x.id,x.category_code,c.label as category_label,x.asset_tag,x.serial_number,x.brand,x.model,
      x.model_number,x.device_name,x.ip_address,x.operational_state,x.revision,x.location_id,l.name as location_name
    from public.inventory_assets x join public.inventory_categories c on c.code=x.category_code
    left join public.inventory_locations l on l.id=x.location_id where x.id=p_asset
  ), custody as (
    select s.id as assignment_id,s.asset_id,s.person_id,p.display_name,s.assigned_at,'direct'::text as mode
    from public.inventory_assignments s join public.inventory_people p on p.id=s.person_id
    where s.asset_id=p_asset and s.returned_at is null
    union all
    select s.id,s.asset_id,s.person_id,p.display_name,greatest(s.assigned_at,l.linked_at) as assigned_at,'linked'::text
    from public.inventory_asset_links l join public.inventory_assignments s on s.asset_id=l.parent_asset_id and s.returned_at is null
    join public.inventory_people p on p.id=s.person_id
    where l.child_asset_id=p_asset and l.unlinked_at is null
  ), links as (
    select l.id as link_id,x.id,x.category_code,x.brand,x.model,x.serial_number,x.asset_tag,
      case when l.parent_asset_id=p_asset then 'child' else 'parent' end as direction,l.linked_at
    from public.inventory_asset_links l join public.inventory_assets x
      on x.id=case when l.parent_asset_id=p_asset then l.child_asset_id else l.parent_asset_id end
    where (l.parent_asset_id=p_asset or l.child_asset_id=p_asset) and l.unlinked_at is null
    order by l.linked_at desc,l.id desc limit 51
  ), history as (
    select s.id,s.person_id,p.display_name,s.assigned_at,s.returned_at
    from public.inventory_assignments s join public.inventory_people p on p.id=s.person_id
    where s.asset_id=p_asset order by s.assigned_at desc,s.id desc limit 26
  )
  select jsonb_build_object(
    'asset',to_jsonb(a),
    'retirement',(select jsonb_build_object('request_id',r.request_id,'reason',r.retirement_reason,'previous_state',r.retirement_previous_state,
      'previous_revision',r.previous_revision,'new_revision',r.new_revision,'occurred_at',r.occurred_at)
      from public.inventory_record_audit r where r.entity='asset' and r.record_id=p_asset and r.retirement_reason is not null),
    'identifiers',(select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'value',value) order by kind),'[]'::jsonb)
      from public.inventory_identifiers where asset_id=p_asset),
    'phone_numbers',(select coalesce(jsonb_agg(distinct i.value order by i.value),'[]'::jsonb)
      from public.inventory_identifiers i join public.inventory_assets sim on sim.id=i.asset_id
      where sim.category_code='sim' and i.kind='phone_number' and (sim.id=p_asset or exists(
        select 1 from public.inventory_asset_links l where l.parent_asset_id=p_asset
          and l.child_asset_id=sim.id and l.unlinked_at is null))),
    'custody',(select coalesce(jsonb_agg(to_jsonb(c) order by c.mode),'[]'::jsonb) from custody c),
    'links',(select coalesce(jsonb_agg(to_jsonb(l) order by l.linked_at desc,l.link_id desc),'[]'::jsonb)
      from (select * from links order by linked_at desc,link_id desc limit 50) l),
    'links_more',(select count(*)>50 from links),
    'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.assigned_at desc,h.id desc),'[]'::jsonb)
      from (select * from history order by assigned_at desc,id desc limit 25) h),
    'history_more',(select count(*)>25 from history)
  ) into v_data from a;
  return v_data;
end
$inventory_asset_detail$;
revoke all on function public.inventory_asset_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_asset_detail(uuid) to authenticated;

commit;
