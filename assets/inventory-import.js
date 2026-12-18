/* Phase 2C: import flow, not mounted in the application yet.
 * Client is the existing authenticated Supabase client, injected by caller.
 * No localStorage, caches, raw workbook uploads or automatic writes.
 */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./inventory-workbook.js'),require('./inventory-preview.js'));
  else root.InventoryImport=factory(root.InventoryWorkbook,root.InventoryPreview);
})(typeof globalThis!=='undefined'?globalThis:this,function(workbook,preview){
  'use strict';
  const resolvable=new Set(['brand','model','model_number','device_name']);
  const allowed=Object.freeze(['asset_tag','serial_number','brand','model','model_number','device_name']);
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const serialKey=s=>typeof s==='string'?s.trim().toUpperCase():'';
  const rowKey=r=>JSON.stringify([r.sourceKey,r.row]);
  const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
  const error=(message,code)=>Object.assign(new Error(message),{code});
  const invalid=()=>error('Vista previa inválida o desactualizada','INVALID_PREVIEW');
  function sourceFields(fields){
    if(!fields||typeof fields!=='object'||Array.isArray(fields))throw invalid();
    const out=Object.create(null);
    for(const k of allowed)if(own(fields,k)){
      const v=fields[k];
      if(typeof v!=='string'||!v||v.trim()!==v||/[\u0000-\u001f\u007f]/.test(v))throw invalid();
      out[k]=v;
    }
    if(!out.serial_number)throw invalid();
    return out;
  }
  function snapshotIndex(data){
    if(!data||!Array.isArray(data.assets)||!Array.isArray(data.baselines)||data.assets.length>10000||data.baselines.length>30000)
      throw invalid();
    const ids=new Set(),fields=Object.create(null),versions=new Map(),oldSerials=new Map();
    for(const a of data.assets){
      if(!a||!uuidPattern.test(a.id)||ids.has(a.id)||!Number.isSafeInteger(a.revision)||a.revision<1)throw invalid();
      ids.add(a.id);
    }
    for(const b of data.baselines){
      if(!b||!ids.has(b.asset_id)||typeof b.source_key!=='string'||!b.source_key||!Number.isSafeInteger(b.revision)||b.revision<1)throw invalid();
      const key=JSON.stringify([b.asset_id,b.source_key]);
      if(versions.has(key))throw invalid();
      const f=sourceFields(b.fields);
      versions.set(key,b.revision);
      if(!own(fields,b.asset_id))fields[b.asset_id]=Object.create(null);
      fields[b.asset_id][b.source_key]=f;
      const serial=serialKey(f.serial_number);
      const owners=oldSerials.get(serial)||new Set();owners.add(b.asset_id);oldSerials.set(serial,owners);
    }
    return {fields,versions,oldSerials};
  }
  function buildPreview(sheets,data){
    const idx=snapshotIndex(data),p=preview.plan(sheets,data.assets,idx.fields);
    const withHistory=r=>{
      const historical=idx.oldSerials.get(serialKey(r.fields.serial_number));
      const historicalConflict=historical&&Array.from(historical).some(id=>!r.match||r.match.id!==id);
      const match=r.match?{...r.match,baselineRevision:idx.versions.get(JSON.stringify([r.match.id,r.sourceKey]))||0}:null;
      if(historicalConflict)return {...r,key:rowKey(r),match:null,status:'review',
        issues:[...r.issues,{field:'serial_number',code:'historical_serial_conflict'}]};
      return {...r,key:rowKey(r),match};
    };
    const rows=p.rows.map(withHistory),intakeRows=p.intakeRows.map(withHistory);
    return freeze({sheets:p.sheets,rows,intakeRows,specialRows:p.specialRows,summary:rows.reduce((acc,r)=>{acc[r.status]++;return acc;},
      {review:0,new_candidate:0,match_candidate:0,conflict:0})});
  }
  function createFlow(client,options={}){
    if(!client||typeof client.rpc!=='function'||!client.auth||typeof client.auth.getUser!=='function')throw new TypeError('Authenticated client required');
    const read=options.readFiles||workbook.readFiles;
    const newUuid=options.uuid||(()=>globalThis.crypto.randomUUID());
    let analysis=null,actor=null,pending=null,busy=false,generation=0;
    function reset(){generation++;analysis=null;actor=null;pending=null;}
    function id(){const value=newUuid();if(typeof value!=='string'||!uuidPattern.test(value))throw invalid();return value;}
    async function who(){
      const result=await client.auth.getUser();
      const user=result&&result.data&&result.data.user;
      if(!result||result.error||!user||!uuidPattern.test(user.id))throw error('Sesión no disponible','SESSION_CHANGED');
      return user.id;
    }
    function sessionCheck(expected,actual){
      if(expected!==actual){reset();throw error('La sesión cambió; vuelve a analizar los archivos','SESSION_CHANGED');}
    }
    async function analyze(files){
      if(busy)throw error('Ya hay una operación en curso','BUSY');
      if(pending)throw error('Hay un lote preparado; confirma o descarta explícitamente antes de analizar','PENDING_BATCH');
      reset();busy=true;const current=generation;
      try{
        const user=await who();
        // Authorize snapshot before reading local corporate data.
        const snapshot=await client.rpc('inventory_import_snapshot');
        if(!snapshot||snapshot.error)throw error('No se pudo obtener una vista autorizada del inventario','SNAPSHOT_FAILED');
        const sheets=await read(files);
        const result=buildPreview(sheets,snapshot.data);
        sessionCheck(user,await who());
        if(current!==generation)throw invalid();
        analysis=result;actor=user;return result;
      }finally{busy=false;}
    }
    function prepare(keys,resolutions={}){return prepareRows(keys,resolutions,false);}
    function prepareIntake(keys){return prepareRows(keys,{},true);}
    function prepareRows(keys,resolutions,intake){
      if(busy||!analysis||!actor||pending||!Array.isArray(keys)||keys.length<1||keys.length>100||new Set(keys).size!==keys.length)throw invalid();
      if(!resolutions||typeof resolutions!=='object'||Array.isArray(resolutions)||Object.keys(resolutions).some(k=>!keys.includes(k)))throw invalid();
      const lookup=new Map((intake?analysis.intakeRows:analysis.rows).map(r=>[r.key,r]));
      const rows=keys.map(k=>{
        const r=lookup.get(k);
        if(!r||!['new_candidate','match_candidate','conflict'].includes(r.status))throw invalid();
        if(!intake&&r.sourceKey==='PC.XLSM|INGRESO')throw invalid();
        if(intake&&(r.status!=='new_candidate'||r.match||r.sourceKey!=='PC.XLSM|INGRESO'||r.category!=='computer'))throw invalid();
        const match=r.match;
        const chosen=own(resolutions,k)?resolutions[k]:{};
        if(!chosen||typeof chosen!=='object'||Array.isArray(chosen))throw invalid();
        const conflicts=r.comparison?r.comparison.decisions.filter(d=>d.action==='conflict'||d.action==='review'):[];
        if(r.status==='conflict'&&(!match||!conflicts.length))throw invalid();
        if(conflicts.some(d=>d.action!=='conflict'||!resolvable.has(d.field)||!own(chosen,d.field)))throw invalid();
        if(Object.keys(chosen).some(field=>!conflicts.some(d=>d.field===field)||!['keep_local','accept_source'].includes(chosen[field])))throw invalid();
        return {action:match?'match':'new',source_key:r.sourceKey,source_row:r.row,
          asset_id:match?match.id:id(),expected_revision:match?match.revision:0,
          expected_baseline_revision:match?match.baselineRevision:0,fields:sourceFields(r.fields),
          ...(conflicts.length?{resolutions:{...chosen}}:{})};
      });
      if(new Set(rows.map(r=>r.asset_id)).size!==rows.length)throw invalid();
      if(new TextEncoder().encode(JSON.stringify(rows)).length>500*1024)throw error('Lote demasiado grande','BATCH_LIMIT');
      pending=freeze({batchId:id(),rows});
      return pending;
    }
    // Caller must explicitly invoke this for the exact prepared batch.
    // No automatic retry: a lost response keeps the same idempotency key.
    async function confirm(batch){
      if(busy||!pending||batch!==pending||!actor)throw invalid();
      busy=true;const current=generation,expected=actor;
      try{
        sessionCheck(expected,await who());
        if(current!==generation)throw invalid();
        let result;
        try{result=await client.rpc('inventory_confirm_import',{p_batch:batch.batchId,p_rows:batch.rows});}
        catch(_){throw error('No se confirmó el resultado del lote; revisa o reintenta el mismo lote','CONFIRM_UNVERIFIED');}
        if(!result||result.error||result.data!==batch.batchId){
          // A network failure may have committed. Preserve pending unless
          // invalidated by the caller; retry must use the identical object.
          throw error('No se confirmó el resultado del lote; revisa o reintenta el mismo lote','CONFIRM_UNVERIFIED');
        }
        try{sessionCheck(expected,await who());}
        catch(_){reset();throw error('Sesión invalidada; consulta historial antes de continuar','CONFIRM_UNVERIFIED');}
        if(current!==generation)throw error('Sesión o vista invalidada; consulta historial antes de continuar','CONFIRM_UNVERIFIED');
        reset();return {batchId:batch.batchId,count:batch.rows.length};
      }finally{busy=false;}
    }
    return Object.freeze({analyze,prepare,prepareIntake,confirm,reset});
  }
  return Object.freeze({buildPreview,createFlow});
});
