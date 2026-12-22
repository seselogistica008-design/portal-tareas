-- Inventarios: final release contract. Disposable fixture only.
-- Never execute this test in the live portal database.
do $inventory_release_contract$
declare
  v_tables text[]:=array[
    'inventory_private.responsiva_reference_heads',
    'public.inventory_asset_links',
    'public.inventory_assets',
    'public.inventory_assignments',
    'public.inventory_audit',
    'public.inventory_categories',
    'public.inventory_group_transfers',
    'public.inventory_identifiers',
    'public.inventory_import_baselines',
    'public.inventory_import_rows',
    'public.inventory_imports',
    'public.inventory_locations',
    'public.inventory_maintenance_cycles',
    'public.inventory_people',
    'public.inventory_products',
    'public.inventory_record_audit',
    'public.inventory_responsiva_drafts',
    'public.inventory_responsiva_reference_changes',
    'public.inventory_responsiva_references',
    'public.inventory_responsiva_sources',
    'public.inventory_stock',
    'public.inventory_stock_counts',
    'public.inventory_stock_movements',
    'public.inventory_stock_transfers',
    'public.inventory_task_links'
  ]::text[];
  v_public_functions text[]:=array[
    'public.inventory_asset_detail',
    'public.inventory_asset_page',
    'public.inventory_asset_task_history',
    'public.inventory_change_maintenance',
    'public.inventory_change_responsiva_reference',
    'public.inventory_change_task_link',
    'public.inventory_confirm_battery_link',
    'public.inventory_confirm_import',
    'public.inventory_confirm_product_import',
    'public.inventory_confirm_sim_link',
    'public.inventory_create_responsiva_draft',
    'public.inventory_create_stock',
    'public.inventory_dashboard',
    'public.inventory_delete_catalog_record',
    'public.inventory_folio_preview',
    'public.inventory_group_transfer_preview',
    'public.inventory_import_snapshot',
    'public.inventory_linked_custody_history',
    'public.inventory_maintenance_alerts',
    'public.inventory_maintenance_history',
    'public.inventory_operation',
    'public.inventory_person_detail',
    'public.inventory_person_page',
    'public.inventory_record_stock_count',
    'public.inventory_register_responsiva_reference',
    'public.inventory_responsiva_context',
    'public.inventory_responsiva_events',
    'public.inventory_responsiva_reference',
    'public.inventory_retire_asset',
    'public.inventory_save_identifiers',
    'public.inventory_save_record',
    'public.inventory_stock_count_history',
    'public.inventory_stock_detail',
    'public.inventory_stock_page',
    'public.inventory_stock_transfer_candidates',
    'public.inventory_task_asset_history',
    'public.inventory_task_candidates',
    'public.inventory_transfer_asset',
    'public.inventory_transfer_group',
    'public.inventory_transfer_history',
    'public.inventory_transfer_stock',
    'public.inventory_verify_sim'
  ]::text[];
  v_private_functions text[]:=array[
    'inventory_private.bump_stock_revision',
    'inventory_private.change_maintenance',
    'inventory_private.change_responsiva_reference',
    'inventory_private.change_task_link',
    'inventory_private.confirm_battery_link',
    'inventory_private.confirm_first_source_link',
    'inventory_private.confirm_import',
    'inventory_private.confirm_product_import',
    'inventory_private.create_responsiva_draft',
    'inventory_private.create_stock',
    'inventory_private.delete_catalog_record',
    'inventory_private.perform_operation',
    'inventory_private.preview_folio',
    'inventory_private.record_stock_count',
    'inventory_private.register_responsiva_reference',
    'inventory_private.retire_asset',
    'inventory_private.save_identifiers',
    'inventory_private.save_record',
    'inventory_private.transfer_asset',
    'inventory_private.transfer_group',
    'inventory_private.transfer_stock'
  ]::text[];
  v_seen text[];
  v_sequences text[]:=array[
    'inventory_private.folio_accessory_seq',
    'inventory_private.folio_battery_seq',
    'inventory_private.folio_charger_seq'
  ]::text[];
  r record;
  v_role text;
  v_table text;
  v_rows bigint;
begin
  select array_agg(n.nspname||'.'||c.relname order by n.nspname||'.'||c.relname)
    into v_seen from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and ((n.nspname='public' and c.relname like 'inventory\_%') or n.nspname='inventory_private');
  if v_seen is distinct from (select array_agg(x order by x) from unnest(v_tables) x) then
    raise exception 'Unexpected inventory table surface: %',v_seen; end if;
  for r in select c.oid,c.relname,c.relrowsecurity,n.nspname
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname||'.'||c.relname=any(v_tables) loop
    if not r.relrowsecurity then raise exception 'RLS disabled: %.%',r.nspname,r.relname; end if;
    if exists(select 1 from pg_catalog.pg_policies p where p.schemaname=r.nspname and p.tablename=r.relname
       and (p.cmd<>'SELECT' or p.roles<>array['authenticated']::name[])) then
      raise exception 'Unexpected write or audience policy: %.%',r.nspname,r.relname; end if;
    if r.nspname='public' and not exists(select 1 from pg_catalog.pg_policies p
      where p.schemaname=r.nspname and p.tablename=r.relname and p.cmd='SELECT') then
      raise exception 'No read policy: %.%',r.nspname,r.relname; end if;
    foreach v_role in array array['anon','authenticated','service_role'] loop
      if has_table_privilege(v_role,r.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege(v_role,r.oid,'INSERT,UPDATE,REFERENCES') then
        raise exception 'Direct write privilege %.% / %',r.nspname,r.relname,v_role; end if;
      -- PostgreSQL 17 adds the table-level MAINTAIN privilege. It must
      -- not leak to any API role through defaults or role membership.
      if current_setting('server_version_num')::integer>=170000 then
        if has_table_privilege(v_role,r.oid,'MAINTAIN') then
          raise exception 'Unexpected MAINTAIN privilege %.% / %',r.nspname,r.relname,v_role; end if;
      end if;
      if (v_role='authenticated' and r.nspname='public') is distinct from has_any_column_privilege(v_role,r.oid,'SELECT') then
        raise exception 'Unexpected SELECT privilege %.% / %',r.nspname,r.relname,v_role; end if;
    end loop;
  end loop;
  if has_column_privilege('authenticated','public.inventory_record_audit','payload_hash','SELECT')
    or has_column_privilege('authenticated','public.inventory_record_audit','import_part_hash','SELECT')
    or has_column_privilege('authenticated','public.inventory_imports','payload_hash','SELECT') then
    raise exception 'Internal fingerprint exposed'; end if;
  if has_schema_privilege('anon','inventory_private','USAGE,CREATE')
    or has_schema_privilege('service_role','inventory_private','USAGE,CREATE')
    or has_schema_privilege('authenticated','inventory_private','CREATE')
    or not has_schema_privilege('authenticated','inventory_private','USAGE') then
    raise exception 'Unexpected private schema permissions'; end if;
  select array_agg(n.nspname||'.'||c.relname order by n.nspname||'.'||c.relname)
    into v_seen from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where c.relkind='S' and n.nspname='inventory_private';
  if v_seen is distinct from (select array_agg(x order by x) from unnest(v_sequences) x) then
    raise exception 'Unexpected private sequence surface: %',v_seen; end if;
  for r in select c.oid,c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where c.relkind='S' and n.nspname='inventory_private' loop
    foreach v_role in array array['anon','authenticated','service_role'] loop
      if has_sequence_privilege(v_role,r.oid,'USAGE') or has_sequence_privilege(v_role,r.oid,'SELECT')
        or has_sequence_privilege(v_role,r.oid,'UPDATE') then
        raise exception 'Sequence exposed: % / %',r.relname,v_role; end if;
    end loop;
  end loop;
  select array_agg(n.nspname||'.'||p.proname order by n.nspname||'.'||p.proname)
    into v_seen from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'inventory\_%';
  if v_seen is distinct from (select array_agg(x order by x) from unnest(v_public_functions) x) then
    raise exception 'Unexpected public RPC surface: %',v_seen; end if;
  select array_agg(n.nspname||'.'||p.proname order by n.nspname||'.'||p.proname)
    into v_seen from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='inventory_private';
  if v_seen is distinct from (select array_agg(x order by x) from unnest(v_private_functions) x) then
    raise exception 'Unexpected private function surface: %',v_seen; end if;
  for r in select p.oid,p.proname,p.prosecdef,p.proconfig,n.nspname
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname||'.'||p.proname=any(v_public_functions||v_private_functions) loop
    if r.prosecdef is distinct from (r.nspname='inventory_private' and r.proname not in ('bump_stock_revision','confirm_battery_link')) then
      raise exception 'Unexpected definer mode: %.%',r.nspname,r.proname; end if;
    if not exists(select 1 from unnest(r.proconfig) x where x in ('search_path=""','search_path=')) then
      raise exception 'Unsafe function search path: %.%',r.nspname,r.proname; end if;
    if has_function_privilege('anon',r.oid,'EXECUTE') or has_function_privilege('service_role',r.oid,'EXECUTE')
      or has_function_privilege('authenticated',r.oid,'EXECUTE') is distinct from (r.proname<>'bump_stock_revision') then
      raise exception 'Unexpected execute grant: %.%',r.nspname,r.proname; end if;
  end loop;
  if not exists(select 1 from pg_catalog.pg_trigger
    where tgrelid='public.inventory_stock'::regclass and tgfoid='inventory_private.bump_stock_revision()'::regprocedure
      and tgname='inventory_stock_revision' and tgenabled='O' and not tgisinternal) then
    raise exception 'Stock revision trigger not enabled'; end if;
  -- A brand-new installation seeds ONLY the nine generic categories.
  foreach v_table in array v_tables loop
    execute format('select count(*) from %s',v_table) into v_rows;
    if v_rows<>(case when v_table='public.inventory_categories' then 9 else 0 end) then
      raise exception 'Unexpected initial rows: % (% rows)',v_table,v_rows; end if;
  end loop;
  raise notice 'Release contract: % RLS tables, % public invoker RPCs, % private functions',
    cardinality(v_tables),cardinality(v_public_functions),cardinality(v_private_functions);
end
$inventory_release_contract$;
