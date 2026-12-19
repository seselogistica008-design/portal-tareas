/* Phase 2: batch preview only. No persistence or implicit identity merge.
 * Input: source adapter results plus a complete authorized snapshot of assets.
 * baselines are keyed by asset UUID and source key, from confirmed imports only.
 * Candidate matches always require explicit human confirmation.
 */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./inventory-reconcile.js'),require('./inventory-source-map.js'));
  else root.InventoryPreview=factory(root.InventoryReconcile,root.InventorySourceMap);
})(typeof globalThis!=='undefined'?globalThis:this,function(reconcile,sourceMap){
  'use strict';
  const serialKey=value=>typeof value==='string'?value.trim().toUpperCase():'';
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const group=(map,key,val)=>{if(!key)return;const list=map.get(key)||[];list.push(val);map.set(key,list);};
  const descriptionFields=new Set(['brand','model','model_number','device_name']);
  function readNotices(row,fields){
    const notices=row.notices??[];
    if(!Array.isArray(notices)||notices.length>descriptionFields.size)throw new TypeError('Invalid optional notices');
    const seen=new Set();
    return notices.map(n=>{
      if(!n||n.code!=='optional_placeholder_omitted'||!descriptionFields.has(n.field)||own(fields,n.field)||seen.has(n.field))throw new TypeError('Invalid optional notice');
      seen.add(n.field);return {field:n.field,code:n.code};
    });
  }
  function requireIdentity(issues,serial){
    if(!serial&&!issues.some(i=>i.field==='serial_number'&&i.code==='identity_missing'))issues.push({field:'serial_number',code:'identity_missing'});
  }
  function plan(sheets,assets,baselines={}){
    if(!reconcile||!sourceMap||!Array.isArray(sheets)||!Array.isArray(assets)||sheets.length>100||assets.length>50000)
      throw new TypeError('Invalid or incomplete preview input');
    const sourceRows=[],specialRows=[],sheetReports=[],seenSheets=new Set();
    const specialModes={relationship_review:['asset_tag','brand','model','part_number','serial_number','parent_serial'],sim_review:['asset_tag','provider','sim_serial','phone_number','parent_serial'],history_review:['asset_tag','brand','model','model_number','serial_number','device_name','movement_type'],intake_review:['asset_tag','brand','model','model_number','serial_number','device_name'],stock_review:['asset_tag','label','brand','part_number']};
    for(const sheet of sheets){
      if(!sheet||typeof sheet.key!=='string'||!sheet.key||seenSheets.has(sheet.key)||!sheet.result||!Array.isArray(sheet.result.rows))
        throw new TypeError('Invalid or duplicate sheet');
      seenSheets.add(sheet.key);
      const mode=sheet.result.status,extra=sheet.result.specialRows??[];
      if(!Array.isArray(extra)||extra.length>10000||extra.length&&!own(specialModes,mode))throw new TypeError('Invalid special preview');
      sheetReports.push({key:sheet.key,status:mode,count:sheet.result.rows.length+extra.length});
      if(own(specialModes,mode)){
        if(sheet.result.rows.length)throw new TypeError('Special rows cannot be basic candidates');
        const seen=new Set();
        for(const r of extra){
          if(!r||!Number.isSafeInteger(r.row)||r.row<1||seen.has(r.row)||r.status!=='review'||!r.fields||
            typeof r.fields!=='object'||Array.isArray(r.fields)||!Array.isArray(r.issues)||typeof r.category!=='string')throw new TypeError('Invalid special row');
          seen.add(r.row);const fields=Object.create(null);
          for(const k of specialModes[mode])if(own(r.fields,k)){
            const v=r.fields[k];if(typeof v!=='string'||!v||v.trim()!==v||v.length>180||/[\u0000-\u001f\u007f]/.test(v))throw new TypeError('Invalid special field');
            fields[k]=v;
          }
          // Only names/codes, never raw values in diagnostics.
          const issueFields=new Set([...specialModes[mode],'quantity']);
          const issueCodes=new Set(['formula_review','non_text_review','invalid_text','placeholder_review','phone_format_review','quantity_not_provided','product_label_missing','sim_identity_review','parent_identity_missing','identity_missing']);
          const issues=r.issues.map(i=>{if(!i||!issueFields.has(i.field)||!issueCodes.has(i.code))throw new TypeError('Invalid special issue');return {field:i.field,code:i.code};});
          specialRows.push({sourceKey:sheet.key,row:r.row,mode,category:r.category,fields,issues,notices:readNotices(r,fields),status:'special_review'});
          if(specialRows.length+sourceRows.length>50000)throw new RangeError('Special preview exceeds limit');
        }
        continue;
      }
      if(mode!=='preview_only')continue;
      if(sheet.key==='PC.XLSM|INGRESO')throw new TypeError('Intake must use special review');
      const seenRows=new Set();
      for(const r of sheet.result.rows){
        if(!r||!Number.isSafeInteger(r.row)||r.row<1||seenRows.has(r.row)||!r.fields||
           !Array.isArray(r.issues)||typeof r.category!=='string'||!['review','candidate'].includes(r.status))
          throw new TypeError('Invalid or duplicate source row');
        seenRows.add(r.row);
        const fields=Object.create(null);
        for(const field of reconcile.fields)if(own(r.fields,field))fields[field]=r.fields[field];
        // Validate normalized field values even on review-only rows.
        reconcile.compareAsset({}, {}, fields);
        const issues=r.issues.map(x=>({field:x.field,code:x.code}));
        for(const [field,value] of Object.entries(fields)){
          if(sourceMap.isPlaceholder(value)&&!issues.some(i=>i.field===field&&i.code==='placeholder_review'))issues.push({field,code:'placeholder_review'});
        }
        sourceRows.push({sourceKey:sheet.key,row:r.row,category:r.category,fields,
          issues,notices:readNotices(r,fields),status:r.status});
        if(sourceRows.length+specialRows.length>50000)throw new RangeError('Batch exceeds limit');
      }
    }
    const bySource=new Map(),byAsset=new Map(),byTag=new Map(),sourceTags=new Map(),seenIds=new Set();
    const tagKey=(category,tag)=>serialKey(tag)?category+'|'+serialKey(tag):'';
    for(const row of sourceRows){group(bySource,serialKey(row.fields.serial_number),row);group(sourceTags,tagKey(row.category,row.fields.asset_tag),row);}
    for(const asset of assets){
      if(!asset||typeof asset.id!=='string'||!asset.id||seenIds.has(asset.id)||
          typeof asset.category_code!=='string'||!Number.isSafeInteger(asset.revision)||asset.revision<1)
        throw new TypeError('Invalid asset snapshot');
      seenIds.add(asset.id);group(byAsset,serialKey(asset.serial_number),asset);group(byTag,tagKey(asset.category_code,asset.asset_tag),asset);
    }
    const rows=sourceRows.map(row=>{
      const key=serialKey(row.fields.serial_number);
      const matches=byAsset.get(key)||[];
      const issues=[...row.issues];
      const tag=tagKey(row.category,row.fields.asset_tag);
      const tagMatches=byTag.get(tag)||[];
      if((sourceTags.get(tag)||[]).length>1)issues.push({field:'asset_tag',code:'duplicate_tag_in_batch'});
      if(tagMatches.some(a=>!matches.some(m=>m.id===a.id)))issues.push({field:'asset_tag',code:'tag_points_elsewhere'});
      requireIdentity(issues,key);
      if((bySource.get(key)||[]).length>1)issues.push({field:'serial_number',code:'duplicate_in_batch'});
      if(matches.length>1)issues.push({field:'serial_number',code:'ambiguous_existing'});
      if(matches.length===1&&matches[0].category_code!==row.category)
        issues.push({field:'serial_number',code:'category_mismatch'});
      if(matches.length===1&&matches[0].operational_state==='retired')issues.push({field:'serial_number',code:'retired_asset'});
      const result={...row,issues,match:null,comparison:null};
      if(issues.length||row.status==='review')return {...result,status:'review'};
      if(matches.length===0)return {...result,status:'new_candidate'};
      const asset=matches[0];
      const byId=own(baselines,asset.id)?baselines[asset.id]:{};
      const baseline=byId&&own(byId,row.sourceKey)?byId[row.sourceKey]:{};
      const comparison=reconcile.compareAsset(baseline,asset,row.fields);
      return {...result,status:comparison.summary.conflict||comparison.summary.review?'conflict':'match_candidate',
        match:{id:asset.id,revision:asset.revision},comparison};
    });
    // Ingreso is a separate, new-only intake. Its duplicates never block
    // ordinary basic candidates; every overlap blocks the intake instead.
    const intakeSource=specialRows.filter(r=>r.mode==='intake_review'&&r.sourceKey==='PC.XLSM|INGRESO'&&r.category==='computer');
    const intakeSerials=new Map(),intakeTags=new Map();
    for(const r of intakeSource){
      group(intakeSerials,serialKey(r.fields.serial_number),r);
      group(intakeTags,tagKey(r.category,r.fields.asset_tag),r);
    }
    const intakeRows=intakeSource.map(r=>{
      const serial=serialKey(r.fields.serial_number),tag=tagKey(r.category,r.fields.asset_tag);
      const issues=[...r.issues];
      requireIdentity(issues,serial);
      if(r.row<2||r.row>10001)throw new TypeError('Invalid intake row');
      reconcile.compareAsset({}, {}, r.fields);
      for(const [field,value] of Object.entries(r.fields)){
        const max=field==='serial_number'?180:['asset_tag','brand'].includes(field)?120:160;
        if(value.length>max)issues.push({field,code:'invalid_text'});
        if(sourceMap.isPlaceholder(value)&&!issues.some(i=>i.field===field&&i.code==='placeholder_review'))issues.push({field,code:'placeholder_review'});
      }
      if((byAsset.get(serial)||[]).length)issues.push({field:'serial_number',code:'intake_existing'});
      if((byTag.get(tag)||[]).length)issues.push({field:'asset_tag',code:'intake_existing'});
      if((bySource.get(serial)||[]).length||(intakeSerials.get(serial)||[]).length>1)
        issues.push({field:'serial_number',code:'duplicate_in_batch'});
      if((sourceTags.get(tag)||[]).length||(intakeTags.get(tag)||[]).length>1)
        issues.push({field:'asset_tag',code:'duplicate_tag_in_batch'});
      return {...r,issues,status:issues.length?'review':'new_candidate',match:null,comparison:null};
    });
    // Match hints are counts only, using existing asset snapshot. They are not
    // proposed writes, identity proof, or links; SIM serial semantics are unknown.
    const special=specialRows.map(r=>{
      const hints=[];
      if(r.fields.serial_number){
        const candidates=byAsset.get(serialKey(r.fields.serial_number))||[];
        hints.push({field:'serial_number',total:candidates.length,compatible:candidates.filter(a=>a.category_code===r.category).length});
      }
      if(r.fields.parent_serial){
        const candidates=byAsset.get(serialKey(r.fields.parent_serial))||[];
        const allowed=r.mode==='relationship_review'?['scanner']:['scanner','phone','tablet'];
        hints.push({field:'parent_serial',total:candidates.length,compatible:candidates.filter(a=>allowed.includes(a.category_code)).length});
      }
      return {...r,hints};
    });
    return {sheets:sheetReports,rows,intakeRows,specialRows:special,summary:rows.reduce((acc,row)=>{
      acc[row.status]++;return acc;
    },{review:0,new_candidate:0,match_candidate:0,conflict:0})};
  }
  return Object.freeze({plan});
});
