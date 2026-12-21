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
  // Only a physically verified, previously unlinked battery may be proposed.
  // Match current exact series, never names or a historical alias.
  function batteryProposals(special,assets,oldSerials){
    const source=special.filter(r=>r.mode==='relationship_review'&&r.sourceKey==='ESCANER.XLSX|BATERIAS'&&r.category==='battery');
    const serials=new Map(),tags=new Map(),counts=new Map(),tagCounts=new Map();
    const add=(m,k,v)=>{if(k){const values=m.get(k)||[];values.push(v);m.set(k,values);}};
    for(const a of assets){
      add(serials,serialKey(a.serial_number),a);
      if(a.category_code==='battery')add(tags,serialKey(a.asset_tag),a);
    }
    for(const r of source){add(counts,serialKey(r.fields.serial_number),r);add(tagCounts,serialKey(r.fields.asset_tag),r);}
    const validSeries=v=>typeof v==='string'&&!!v&&v.length<=180&&!/[\u0000-\u001f\u007f]/.test(v)&&!/^(?:N\/?A|S\/?N|SIN SERIE|SIN NUMERO|NO APLICA|NO DISPONIBLE|-)$/i.test(v);
    const validFlags=a=>a&&typeof a.assigned==='boolean'&&typeof a.linked_before==='boolean'&&
      (a.current_parent_id===null||typeof a.current_parent_id==='string'&&uuidPattern.test(a.current_parent_id))&&
      (!a.current_parent_id||a.linked_before)&&['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla','retired','lost'].includes(a.operational_state);
    return source.map(r=>{
      if(r.row<3||r.row>10002)throw invalid();
      const issues=[...r.issues],warn=(field,code)=>issues.push({field,code});
      const childKey=serialKey(r.fields.serial_number),parentKey=serialKey(r.fields.parent_serial),tag=serialKey(r.fields.asset_tag);
      const children=serials.get(childKey)||[],parents=serials.get(parentKey)||[];
      const child=children.length===1&&children[0].category_code==='battery'?children[0]:null;
      const parent=parents.length===1&&parents[0].category_code==='scanner'?parents[0]:null;
      if(!validSeries(r.fields.serial_number)||!child)warn('serial_number','link_identity_review');
      if(!validSeries(r.fields.parent_serial)||!parent)warn('parent_serial','link_identity_review');
      if((counts.get(childKey)||[]).length>1)warn('serial_number','duplicate_in_batch');
      if((tagCounts.get(tag)||[]).length>1)warn('asset_tag','duplicate_tag_in_batch');
      for(const [a,k,field] of [[child,childKey,'serial_number'],[parent,parentKey,'parent_serial']]){
        if(!a)continue;
        if([...(oldSerials.get(k)||[])].some(id=>id!==a.id))warn(field,'historical_serial_conflict');
        if(!validFlags(a)){warn(field,'link_snapshot_unverified');continue;}
        if(a.assigned)warn(field,'link_assigned');
        if(a.linked_before||a.current_parent_id)warn(field,'link_history');
        if(field==='serial_number'?a.operational_state!=='operational':['retired','lost'].includes(a.operational_state))warn(field,'link_state');
      }
      if(child){
        const localTag=serialKey(child.asset_tag);
        if(tag&&tag!==localTag||(tags.get(localTag)||[]).some(a=>a.id!==child.id))warn('asset_tag','link_tag_review');
        for(const field of ['brand','model'])if(r.fields[field]&&child[field]&&serialKey(r.fields[field])!==serialKey(child[field]))warn(field,'link_description_review');
      }
      const toMatch=a=>a?{id:a.id,revision:a.revision,serial:a.serial_number,assetTag:a.asset_tag||null}:null;
      return {key:rowKey(r),sourceKey:r.sourceKey,row:r.row,category:r.category,issues,
        status:issues.length?'review':'link_candidate',parent:toMatch(parent),child:toMatch(child)};
    });
  }
  // SIM series is an unverified declaration, not an ICCID. A candidate is
  // only eligible for an explicit, exact lookup after independent entry.
  function simProposals(special,assets,oldSerials){
    const source=special.filter(r=>r.mode==='sim_review'&&r.sourceKey==='ESCANER.XLSX|SIM'&&r.category==='sim');
    const serials=new Map(),counts=new Map(),tagCounts=new Map(),occupied=new Set();
    const add=(m,k,v)=>{if(k){const list=m.get(k)||[];list.push(v);m.set(k,list);}};
    for(const a of assets){
      add(serials,serialKey(a.serial_number),a);
      if(a.category_code==='sim'&&a.current_parent_id)occupied.add(a.current_parent_id);
    }
    for(const r of source){add(counts,r.fields.sim_serial,r);add(tagCounts,serialKey(r.fields.asset_tag),r);}
    return source.map(r=>{
      if(r.row<3||r.row>10002)throw invalid();
      const issues=r.issues.filter(i=>!(i.field==='sim_serial'&&i.code==='sim_identity_review'));
      const warn=(field,code)=>issues.push({field,code});
      const k=serialKey(r.fields.parent_serial),matches=serials.get(k)||[];
      const parent=matches.length===1&&['scanner','phone','tablet'].includes(matches[0].category_code)?matches[0]:null;
      if(!/^[0-9]{18,22}$/.test(r.fields.sim_serial||''))warn('sim_serial','sim_format_review');
      if((counts.get(r.fields.sim_serial)||[]).length>1)warn('sim_serial','duplicate_in_batch');
      if((tagCounts.get(serialKey(r.fields.asset_tag))||[]).length>1)warn('asset_tag','duplicate_tag_in_batch');
      if(r.fields.phone_number&&!/^[+]?[0-9]{7,15}$/.test(r.fields.phone_number))warn('phone_number','phone_format_review');
      if(!parent||!k||/^(?:N\/?A|S\/?N|SIN SERIE|SIN NUMERO|NO APLICA|NO DISPONIBLE|-)$/.test(k))warn('parent_serial','link_identity_review');
      if(parent){
        if([...(oldSerials.get(k)||[])].some(id=>id!==parent.id))warn('parent_serial','historical_serial_conflict');
        if(parent.assigned!==false||parent.linked_before!==false||parent.current_parent_id!==null||
            !['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla'].includes(parent.operational_state))warn('parent_serial','link_snapshot_unverified');
        if(occupied.has(parent.id))warn('parent_serial','sim_parent_occupied');
      }
      return {key:rowKey(r),sourceKey:r.sourceKey,row:r.row,category:r.category,issues,status:issues.length?'review':'verify_sim',
        parent:parent?{id:parent.id,revision:parent.revision,serial:parent.serial_number,assetTag:parent.asset_tag||null,category:parent.category_code}:null,
        declared:r.fields.sim_serial||null,phone:r.fields.phone_number||null,assetTag:r.fields.asset_tag||null};
    });
  }
  const productSources=new Set(['IMPRESORA.XLSX|CABLE ALIMENTACION DC','IMPRESORA.XLSX|CABLE DE LINEA','IMPRESORA.XLSX|CABLE TRANSF DATOS','IMPRESORA.XLSX|ADAPTADOR BASE']);
  const validText=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v)&&!/^(?:N\/?A|S\/?N|SIN SERIE|SIN NUMERO|NO APLICA|NO DISPONIBLE|-)$/i.test(v);
  function productProposals(special,products){
    const source=special.filter(r=>r.mode==='stock_review'&&productSources.has(r.sourceKey)&&r.category==='accessory');
    const parts=new Map(),labels=new Map(),currentParts=new Set(),currentLabels=new Set(),ids=new Set();
    const bump=(m,k)=>{if(k)m.set(k,(m.get(k)||0)+1);};
    const complete=Array.isArray(products)&&products.length<=10000&&products.every(p=>{
      if(!p||!uuidPattern.test(p.id)||ids.has(p.id)||typeof p.category_code!=='string'||!Number.isSafeInteger(p.revision)||p.revision<1||
        typeof p.active!=='boolean'||typeof p.label!=='string'||!(p.part_number===null||typeof p.part_number==='string'))return false;
      ids.add(p.id);currentParts.add(serialKey(p.part_number));currentLabels.add(serialKey(p.label));return true;
    });
    for(const r of source){bump(parts,serialKey(r.fields.part_number));bump(labels,serialKey(r.fields.label));}
    return source.map(r=>{
      if(!Number.isSafeInteger(r.row)||r.row<3||r.row>10002)throw invalid();
      const issues=r.issues.filter(i=>!(i.field==='quantity'&&i.code==='quantity_not_provided'));
      const warn=(field,code)=>issues.push({field,code});
      const pn=r.fields.part_number,label=r.fields.label,pk=serialKey(pn),lk=serialKey(label);
      if(!validText(pn,180))warn('part_number','product_part_review');
      if(!validText(label,160))warn('label','product_label_missing');
      if(!complete)warn('part_number','product_snapshot_unverified');
      if((parts.get(pk)||0)>1||(labels.get(lk)||0)>1)warn('part_number','product_duplicate');
      if(complete&&(currentParts.has(pk)||currentLabels.has(lk)))warn('part_number','product_exists');
      return {key:rowKey(r),sourceKey:r.sourceKey,row:r.row,category:r.category,issues,status:issues.length?'review':'product_candidate',label,partNumber:pn};
    });
  }
  // Historic rows are evidence for inspection only. Never reconstruct a
  // movement, custodian, date, state, location or asset from them.
  function historyReview(special,assets,oldSerials){
    const serials=new Map(),tags=new Map();
    const add=(m,k,a)=>{if(k){const list=m.get(k)||[];list.push(a);m.set(k,list);}};
    for(const a of assets){add(serials,serialKey(a.serial_number),a);if(a.category_code==='computer')add(tags,serialKey(a.asset_tag),a);}
    return special.filter(r=>r.mode==='history_review'&&r.sourceKey==='PC.XLSM|HISTORICO'&&r.category==='computer').map(r=>{
      const issues=[...r.issues],warn=(field,code)=>issues.push({field,code});
      const k=serialKey(r.fields.serial_number),matches=serials.get(k)||[],a=matches.length===1&&matches[0].category_code==='computer'?matches[0]:null;
      if(!validText(r.fields.serial_number,180)||!a)warn('serial_number','link_identity_review');
      if(a){
        if([...(oldSerials.get(k)||[])].some(id=>id!==a.id))warn('serial_number','historical_serial_conflict');
        const tag=serialKey(r.fields.asset_tag),localTag=serialKey(a.asset_tag);
        if((tag&&tag!==localTag)||(tags.get(localTag)||[]).length>1)warn('asset_tag','link_tag_review');
        for(const field of ['brand','model','model_number','device_name'])if(r.fields[field]&&a[field]&&serialKey(r.fields[field])!==serialKey(a[field]))warn(field,'link_description_review');
      }
      return {key:rowKey(r),sourceKey:r.sourceKey,row:r.row,issues,status:issues.length?'review':'evidence_match',
        match:!issues.length&&a?{id:a.id,serial:a.serial_number,assetTag:a.asset_tag||null,revision:a.revision}:null};
    });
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
    const rows=p.rows.map(withHistory),intakeRows=p.intakeRows.map(withHistory),relationshipRows=batteryProposals(p.specialRows,data.assets,idx.oldSerials),simRows=simProposals(p.specialRows,data.assets,idx.oldSerials);
    const productRows=productProposals(p.specialRows,data.products),historyRows=historyReview(p.specialRows,data.assets,idx.oldSerials);
    return freeze({sheets:p.sheets,rows,intakeRows,relationshipRows,simRows,productRows,historyRows,specialRows:p.specialRows,summary:rows.reduce((acc,r)=>{acc[r.status]++;return acc;},
      {review:0,new_candidate:0,match_candidate:0,conflict:0})});
  }
  function createFlow(client,options={}){
    if(!client||typeof client.rpc!=='function'||!client.auth||typeof client.auth.getUser!=='function')throw new TypeError('Authenticated client required');
    const read=options.readFiles||workbook.readFiles;
    const discover=options.discoverFiles||workbook.discoverFiles;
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
    async function listSheets(files){
      if(busy)throw error('Ya hay una operación en curso','BUSY');
      if(pending)throw error('Hay un lote preparado','PENDING_BATCH');
      reset();busy=true;const current=generation;
      try{
        const user=await who();
        const result=await discover(files);
        sessionCheck(user,await who());
        if(current!==generation)throw invalid();
        return result;
      }finally{busy=false;}
    }
    async function analyze(files,keys){
      if(busy)throw error('Ya hay una operación en curso','BUSY');
      if(pending)throw error('Hay un lote preparado; confirma o descarta explícitamente antes de analizar','PENDING_BATCH');
      reset();busy=true;const current=generation;
      try{
        const user=await who();
        // Authorize snapshot before reading local corporate data.
        const snapshot=await client.rpc('inventory_import_snapshot');
        if(!snapshot||snapshot.error)throw error('No se pudo obtener una vista autorizada del inventario','SNAPSHOT_FAILED');
        const wanted=keys===undefined?null:new Set(keys);
        if(wanted&&(!Array.isArray(keys)||!keys.length||keys.length>100||wanted.size!==keys.length||keys.some(k=>typeof k!=='string')))throw invalid();
        const sheets=await read(files,keys);
        if(wanted&&(sheets.length!==wanted.size||new Set(sheets.map(s=>s.key)).size!==wanted.size||sheets.some(s=>!wanted.has(s.key))))throw invalid();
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
    function prepareRelationship(key){
      if(busy||!analysis||!actor||pending)throw invalid();
      const r=analysis.relationshipRows.find(row=>row.key===key);
      if(!r||r.status!=='link_candidate'||r.issues.length||!r.parent||!r.child||r.parent.id===r.child.id)throw invalid();
      pending=freeze({batchId:id(),relationship:{sourceKey:r.sourceKey,row:r.row,parent:r.parent,child:r.child}});
      return pending;
    }
    function prepareProduct(key){
      if(busy||!analysis||!actor||pending)throw invalid();
      const r=analysis.productRows.find(row=>row.key===key);
      if(!r||r.status!=='product_candidate'||r.issues.length||!productSources.has(r.sourceKey)||!validText(r.label,160)||!validText(r.partNumber,180))throw invalid();
      pending=freeze({batchId:id(),product:{sourceKey:r.sourceKey,row:r.row,id:id(),label:r.label,partNumber:r.partNumber}});
      return pending;
    }
    async function prepareSim(key,verifiedIccid){
      if(busy||!analysis||!actor||pending)throw invalid();
      const r=analysis.simRows.find(row=>row.key===key);
      if(!r||r.status!=='verify_sim'||r.issues.length||!r.parent||typeof verifiedIccid!=='string'||
        !/^[0-9]{18,22}$/.test(verifiedIccid)||verifiedIccid!==r.declared)throw error('ICCID físico no coincide con la serie declarada','SIM_NOT_VERIFIED');
      busy=true;const current=generation,expected=actor;
      try{
        sessionCheck(expected,await who());if(current!==generation)throw invalid();
        const result=await client.rpc('inventory_verify_sim',{p_iccid:verifiedIccid,p_phone:r.phone});
        sessionCheck(expected,await who());if(current!==generation)throw invalid();
        const a=result?.data;
        if(!result||result.error||!a||typeof a.id!=='string'||!uuidPattern.test(a.id)||a.id===r.parent.id||
          !Number.isSafeInteger(a.revision)||a.revision<1||!(a.asset_tag===null||typeof a.asset_tag==='string')||
          (r.assetTag&&serialKey(r.assetTag)!==serialKey(a.asset_tag)))throw error('SIM, teléfono o folio no verificable; revisa la ficha','SIM_NOT_VERIFIED');
        pending=freeze({batchId:id(),relationship:{sourceKey:r.sourceKey,row:r.row,parent:r.parent,
          child:{id:a.id,revision:a.revision,assetTag:a.asset_tag,iccidSuffix:verifiedIccid.slice(-4)}}});
        return pending;
      }finally{busy=false;}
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
        const rel=batch.relationship,prod=batch.product;
        try{result=prod?await client.rpc('inventory_confirm_product_import',{
          p_request:batch.batchId,p_source_key:prod.sourceKey,p_source_row:prod.row,p_product:prod.id,p_label:prod.label,p_part_number:prod.partNumber
        }):rel?await client.rpc(rel.sourceKey==='ESCANER.XLSX|SIM'?'inventory_confirm_sim_link':'inventory_confirm_battery_link',{
          p_request:batch.batchId,p_source_row:rel.row,p_parent:rel.parent.id,p_child:rel.child.id,
          p_parent_revision:rel.parent.revision,p_child_revision:rel.child.revision
        }):await client.rpc('inventory_confirm_import',{p_batch:batch.batchId,p_rows:batch.rows});}
        catch(_){throw error('No se confirmó el resultado del lote; revisa o reintenta el mismo lote','CONFIRM_UNVERIFIED');}
        if(!result||result.error||(prod?result.data!==prod.id:rel?typeof result.data!=='string'||!uuidPattern.test(result.data):result.data!==batch.batchId)){
          // A network failure may have committed. Preserve pending unless
          // invalidated by the caller; retry must use the identical object.
          throw error('No se confirmó el resultado del lote; revisa o reintenta el mismo lote','CONFIRM_UNVERIFIED');
        }
        try{sessionCheck(expected,await who());}
        catch(_){reset();throw error('Sesión invalidada; consulta historial antes de continuar','CONFIRM_UNVERIFIED');}
        if(current!==generation)throw error('Sesión o vista invalidada; consulta historial antes de continuar','CONFIRM_UNVERIFIED');
        reset();return prod?{batchId:batch.batchId,count:1,kind:'product',resultId:result.data}:rel?{batchId:batch.batchId,count:1,kind:'relationship',resultId:result.data}:{batchId:batch.batchId,count:batch.rows.length};
      }finally{busy=false;}
    }
    return Object.freeze({listSheets,analyze,prepare,prepareIntake,prepareRelationship,prepareProduct,prepareSim,confirm,reset});
  }
  return Object.freeze({buildPreview,createFlow});
});
