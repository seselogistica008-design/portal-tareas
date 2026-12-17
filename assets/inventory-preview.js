/* Phase 2: batch preview only. No persistence or implicit identity merge.
 * Input: source adapter results plus a complete authorized snapshot of assets.
 * baselines are keyed by asset UUID and source key, from confirmed imports only.
 * Candidate matches always require explicit human confirmation.
 */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./inventory-reconcile.js'));
  else root.InventoryPreview=factory(root.InventoryReconcile);
})(typeof globalThis!=='undefined'?globalThis:this,function(reconcile){
  'use strict';
  const serialKey=value=>typeof value==='string'?value.trim().toUpperCase():'';
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const group=(map,key,val)=>{if(!key)return;const list=map.get(key)||[];list.push(val);map.set(key,list);};
  function plan(sheets,assets,baselines={}){
    if(!reconcile||!Array.isArray(sheets)||!Array.isArray(assets)||sheets.length>100||assets.length>50000)
      throw new TypeError('Invalid or incomplete preview input');
    const sourceRows=[],sheetReports=[],seenSheets=new Set();
    for(const sheet of sheets){
      if(!sheet||typeof sheet.key!=='string'||!sheet.key||seenSheets.has(sheet.key)||!sheet.result||!Array.isArray(sheet.result.rows))
        throw new TypeError('Invalid or duplicate sheet');
      seenSheets.add(sheet.key);
      sheetReports.push({key:sheet.key,status:sheet.result.status,count:sheet.result.rows.length});
      if(sheet.result.status!=='preview_only')continue;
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
        sourceRows.push({sourceKey:sheet.key,row:r.row,category:r.category,fields,
          issues:r.issues.map(x=>({field:x.field,code:x.code})),status:r.status});
        if(sourceRows.length>50000)throw new RangeError('Batch exceeds limit');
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
      if(!key)issues.push({field:'serial_number',code:'identity_missing'});
      if((bySource.get(key)||[]).length>1)issues.push({field:'serial_number',code:'duplicate_in_batch'});
      if(matches.length>1)issues.push({field:'serial_number',code:'ambiguous_existing'});
      if(matches.length===1&&matches[0].category_code!==row.category)
        issues.push({field:'serial_number',code:'category_mismatch'});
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
    return {sheets:sheetReports,rows,summary:rows.reduce((acc,row)=>{
      acc[row.status]++;return acc;
    },{review:0,new_candidate:0,match_candidate:0,conflict:0})};
  }
  return Object.freeze({plan});
});
