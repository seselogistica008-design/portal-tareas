const test=require('node:test');
const assert=require('node:assert/strict');
const {canSelect,canSelectIntake,canSelectRelationship,canVerifySim,canPrepareProduct,filterRows,selectedPayload}=require('../assets/inventory-import-view.js');
const row=(key,status,extra={})=>({key,status,sourceKey:'DEMO.XLSX|DEMO',row:3,category:'scanner',fields:{brand:'Zebra',serial_number:'0001'},...extra});
const conflict=(field,action='conflict')=>({field,action});
test('new and matching rows are selectable; review rows are not',()=>{
  assert.equal(canSelect(row('a','new_candidate')),true);
  assert.equal(canSelect(row('b','match_candidate')),true);
  assert.equal(canSelect(row('c','review')),false);
  assert.equal(canSelect(row('a','new_candidate'),{brand:'keep_local'}),false);
});
test('all and only descriptive conflicts require explicit decisions',()=>{
  const r=row('a','conflict',{match:{id:'demo'},comparison:{decisions:[conflict('brand'),conflict('model')]}});
  assert.equal(canSelect(r),false);
  assert.equal(canSelect(r,{brand:'keep_local'}),false);
  assert.equal(canSelect(r,{brand:'keep_local',model:'accept_source',serial_number:'accept_source'}),false);
  assert.equal(canSelect(r,{brand:'keep_local',model:'accept_source'}),true);
});
test('identity review cannot be resolved in the descriptive editor',()=>{
  const r=row('a','conflict',{match:{id:'demo'},comparison:{decisions:[conflict('asset_tag','review')]}});
  assert.equal(canSelect(r,{asset_tag:'accept_source'}),false);
});
test('filter combines status and case-insensitive search, preserving input',()=>{
  const rows=[row('a','new_candidate'),row('b','review',{fields:{brand:'Dell',serial_number:'0002'}})];
  assert.deepEqual(filterRows(rows,'all',' ZEBRA ').map(x=>x.key),['a']);
  assert.deepEqual(filterRows(rows,'review','0001'),[]);
  assert.deepEqual(filterRows(rows,'review','0002').map(x=>x.key),['b']);
  assert.equal(rows.length,2);
});
test('prepare only chosen eligible rows, copies decisions and enforces 100 limit',()=>{
  const r=row('a','conflict',{match:{id:'demo'},comparison:{decisions:[conflict('brand')]}});
  const choice={brand:'keep_local'},choices=new Map([['a',choice]]);
  const p=selectedPayload([r,row('b','review')],new Set(['a']),choices);
  choice.brand='accept_source';
  assert.deepEqual(p.keys,['a']);
  assert.deepEqual(p.resolutions.a,{brand:'keep_local'});
  assert.throws(()=>selectedPayload([r],new Set(),choices));
  assert.throws(()=>selectedPayload([r],new Set(['missing']),choices));
  assert.throws(()=>selectedPayload([row('b','review')],new Set(['b']),choices));
  assert.throws(()=>selectedPayload([],new Set(Array.from({length:101},(_,i)=>String(i))),choices));
});

test('only basic candidate statuses can enter selected payload',()=>{
  assert.equal(canSelect(row('special','special_review')),false);
  assert.throws(()=>selectedPayload([row('special','special_review')],new Set(['special']),new Map()));
});

test('only eligible new computer entries are selectable in the separate intake panel',()=>{
  const r=row('intake','new_candidate',{sourceKey:'PC.XLSM|INGRESO',category:'computer',issues:[],match:null});
  assert.equal(canSelectIntake(r),true);assert.equal(canSelect(r),false);
  assert.equal(canSelectIntake({...r,status:'review'}),false);
  assert.equal(canSelectIntake({...r,match:{id:'existing'}}),false);
  assert.equal(canSelectIntake({...r,issues:[{field:'asset_tag',code:'intake_existing'}]}),false);
  assert.equal(canSelectIntake({...r,sourceKey:'PC.XLSM|HISTORICO'}),false);
  assert.equal(canSelectIntake({...r,category:'scanner'}),false);
});

test('battery review action accepts only a separate eligible link proposal',()=>{
  const r=row('link','link_candidate',{sourceKey:'ESCANER.XLSX|BATERIAS',category:'battery',parent:{id:'P'},child:{id:'C'},issues:[]});
  assert.equal(canSelectRelationship(r),true);assert.equal(canSelect(r),false);
  assert.equal(canSelectIntake(r),false);
  assert.equal(canSelectRelationship({...r,child:{id:'P'}}),false);
  assert.equal(canSelectRelationship({...r,status:'review'}),false);
  assert.equal(canSelectRelationship({...r,issues:[{field:'serial_number',code:'link_history'}]}),false);
  assert.equal(canSelectRelationship({...r,sourceKey:'ESCANER.XLSX|SIM'}),false);
});

test('SIM verification is a separate action before any proposal',()=>{
  const r=row('sim','verify_sim',{sourceKey:'ESCANER.XLSX|SIM',category:'sim',parent:{id:'P'},issues:[]});
  assert.equal(canVerifySim(r),true);assert.equal(canSelect(r),false);assert.equal(canSelectRelationship(r),false);
  assert.equal(canVerifySim({...r,issues:[{field:'sim_serial',code:'sim_format_review'}]}),false);
  assert.equal(canVerifySim({...r,parent:null}),false);
});

test('only an eligible accessory catalog candidate can enter separate product preparation',()=>{
  const r=row('product','product_candidate',{sourceKey:'IMPRESORA.XLSX|ADAPTADOR BASE',category:'accessory',label:'Synthetic',partNumber:'P-00',issues:[]});
  assert.equal(canPrepareProduct(r),true);assert.equal(canSelect(r),false);
  assert.equal(canPrepareProduct({...r,issues:[{field:'part_number',code:'product_exists'}]}),false);
  assert.equal(canPrepareProduct({...r,partNumber:null}),false);
  assert.equal(canPrepareProduct({...r,sourceKey:'PC.XLSM|HISTORICO'}),false);
});

test('only compatible ordinary asset sheets are selected by default',()=>{
  const {defaultSheetKeys}=require('../assets/inventory-import-view.js');
  assert.deepEqual(defaultSheetKeys([{key:'basic',supported:true,mode:'asset'},{key:'history',supported:true,mode:'history_review'},{key:'unknown',supported:false,mode:null}]),['basic']);
});

test('review messages prioritize the cause of absent serial and deduplicate repeated issues',()=>{
  const {issueMessages,noticeMessages}=require('../assets/inventory-import-view.js');
  const fields=[{field:'serial_number',code:'placeholder_review'},{field:'serial_number',code:'identity_missing'},{field:'serial_number',code:'identity_missing'}];
  const messages=issueMessages(fields);assert.equal(messages.length,1);assert.match(messages[0],/serie física/);
  assert.equal(issueMessages([{field:'serial_number',code:'identity_missing'}]).length,1);
  assert.match(noticeMessages([{field:'device_name',code:'optional_placeholder_omitted'}])[0],/no se borra/);
});
