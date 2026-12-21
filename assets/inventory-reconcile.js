/* Portal360 inventory reconciliation core. No I/O, DOM, network or storage.
 * Inputs are already-normalized, explicitly approved source values.
 * Missing property != null (explicit clear); identifiers stay strings.
 * Returns proposals only. Never mutates source, baseline or local data.
 */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.InventoryReconcile=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
  const fields=Object.freeze(['asset_tag','serial_number','brand','model','model_number','device_name','operational_state']);
  const identityFields=new Set(['asset_tag','serial_number']);
  const states=new Set(['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla','retired','lost']);
  function read(record,field){
    if(!record||typeof record!=='object'||Array.isArray(record)) throw new TypeError('Expected a field record');
    if(!own(record,field)) return {present:false};
    const value=record[field];
    if(value!==null&&(typeof value!=='string'||value.trim()===''||value!==value.trim()))
      throw new TypeError('Fields must be normalized nonempty strings or explicit null');
    if(field==='operational_state'&&value!==null&&!states.has(value)) throw new TypeError('Invalid operational state');
    return {present:true,value};
  }
  function equal(a,b){return a.present===b.present&&(!a.present||a.value===b.value);}
  function compareField(field,base,local,incoming){
    if(!fields.includes(field)) throw new TypeError('Field not approved for source reconciliation');
    const b=read(base,field),l=read(local,field),r=read(incoming,field);
    let action,reason;
    if(!r.present){action='keep';reason='source_missing';}
    else if(equal(l,r)){action='converged';reason='same_value';}
    else if(equal(b,r)){action='keep';reason='source_unchanged';}
    else if(r.value===null){action='review';reason='explicit_clear';}
    else if(identityFields.has(field)){action='review';reason='identity_change';}
    else if(!b.present&&!l.present){action='propose';reason='new_value';}
    else if(!b.present){action='conflict';reason='baseline_missing';}
    else if(equal(l,b)){action='propose';reason='source_changed';}
    else {action='conflict';reason='divergent_changes';}
    // Baseline advancement is conditional on a later authorized commit.
    // Conflicts/explicit clears/identity changes must not silently advance it.
    return {field,action,reason,base:b,local:l,incoming:r};
  }
  function compareAsset(base,local,incoming){
    const decisions=fields.map(field=>compareField(field,base,local,incoming));
    return {decisions,summary:decisions.reduce((acc,d)=>{
      acc[d.action]+=1;return acc;
    },{keep:0,converged:0,propose:0,review:0,conflict:0})};
  }
  return Object.freeze({fields,compareField,compareAsset});
});
