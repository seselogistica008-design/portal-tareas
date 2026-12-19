const test=require('node:test');
const assert=require('node:assert/strict');
const {buildPreview,createFlow}=require('../assets/inventory-import.js');
const sourceMap=require('../assets/inventory-source-map.js');
const source='ESCANER.XLSX|RENTA';
const actor='00000000-0000-4000-8000-000000000001';
const asset='10000000-0000-4000-8000-000000000001';
const uid=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(n,serial,extra={})=>({row:n,category:'scanner',fields:{serial_number:serial,...extra},issues:[],status:'candidate'});
const sheets=(...rows)=>[{key:source,result:{status:'preview_only',rows}}];
const local=(extra={})=>({id:asset,category_code:'scanner',revision:3,serial_number:'0001',brand:'Local',model:'Old',...extra});
const baseline=(extra={})=>({asset_id:asset,source_key:source,revision:2,fields:{serial_number:'0001',brand:'Original',model:'Old',...extra}});
function fixture(data,rows,simMatch=null){
  let n=0,currentActor=actor,fail=false;const calls=[];
  const client={auth:{getUser:async()=>({data:{user:{id:currentActor}}})},
    rpc:async(name,payload)=>{
      calls.push({name,payload});
      if(name==='inventory_import_snapshot')return {data};
      if(fail)return {error:{code:'network'}};
      if(name==='inventory_verify_sim')return {data:simMatch};
      if(name==='inventory_confirm_product_import')return {data:payload.p_product};
      return {data:['inventory_confirm_battery_link','inventory_confirm_sim_link'].includes(name)?uid(999):payload.p_batch};
    }};
  const flow=createFlow(client,{readFiles:async()=>rows,uuid:()=>uid(++n)});
  return {flow,calls,setActor:v=>{currentActor=v;},setFail:v=>{fail=v;}};
}
test('preview includes both revisions and preserves manual field',()=>{
  const r=buildPreview(sheets(row(3,'0001',{brand:'Original',model:'New'})),{assets:[local()],baselines:[baseline()]}).rows[0];
  assert.equal(r.status,'match_candidate');
  assert.deepEqual(r.match,{id:asset,revision:3,baselineRevision:2});
  assert.equal(r.comparison.decisions.find(x=>x.field==='brand').action,'keep');
  assert.ok(Object.isFrozen(r.fields));
});
test('historical serial is not considered a new asset after a local serial change',()=>{
  const r=buildPreview(sheets(row(3,'0001')),{assets:[local({serial_number:'0002'})],baselines:[baseline()]}).rows[0];
  assert.equal(r.status,'review');assert.ok(r.issues.some(x=>x.code==='historical_serial_conflict'));
});
test('analysis and explicit preparation never issue a mutation',async()=>{
  const x=fixture({assets:[local()],baselines:[baseline()]},sheets(row(3,'0001',{brand:'Original',model:'New'}),row(4,'0002')));
  const p=await x.flow.analyze([]);
  assert.deepEqual(x.calls.map(c=>c.name),['inventory_import_snapshot']);
  const batch=x.flow.prepare([p.rows[0].key,p.rows[1].key]);
  assert.deepEqual(x.calls.map(c=>c.name),['inventory_import_snapshot']);
  assert.equal(batch.rows[0].expected_baseline_revision,2);
  assert.equal(batch.rows[0].expected_revision,3);
  assert.equal(batch.rows[1].expected_revision,0);
  assert.ok(Object.isFrozen(batch.rows));
  assert.equal((await x.flow.confirm(batch)).count,2);
  assert.equal(x.calls[1].name,'inventory_confirm_import');
  assert.throws(()=>x.flow.prepare([p.rows[0].key]));
});
test('unresolved conflicts cannot be selected; no automatic writes',async()=>{
  const x=fixture({assets:[local()],baselines:[baseline()]},sheets(row(3,'0001',{brand:'Divergent'})));
  const p=await x.flow.analyze([]);
  assert.equal(p.rows[0].status,'conflict');
  assert.throws(()=>x.flow.prepare([p.rows[0].key]));
  assert.equal(x.calls.length,1);
});
test('unknown response keeps same immutable batch for explicit retry',async()=>{
  const x=fixture({assets:[],baselines:[]},sheets(row(3,'0001')));
  const p=await x.flow.analyze([]),batch=x.flow.prepare([p.rows[0].key]);
  x.setFail(true);await assert.rejects(x.flow.confirm(batch),{code:'CONFIRM_UNVERIFIED'});
  await assert.rejects(x.flow.analyze([]),{code:'PENDING_BATCH'});
  x.setFail(false);await assert.rejects(x.flow.confirm({...batch}),{code:'INVALID_PREVIEW'});
  await x.flow.confirm(batch);
  assert.deepEqual(x.calls[1].payload,x.calls[2].payload);
});
test('changed user invalidates preview before mutation',async()=>{
  const x=fixture({assets:[],baselines:[]},sheets(row(3,'0001')));
  const p=await x.flow.analyze([]),batch=x.flow.prepare([p.rows[0].key]);
  x.setActor(uid(999));
  await assert.rejects(x.flow.confirm(batch),{code:'SESSION_CHANGED'});
  assert.equal(x.calls.length,1);
});
test('reject repeated selection and invalid snapshot',async()=>{
  const x=fixture({assets:[],baselines:[]},sheets(row(3,'0001')));
  const p=await x.flow.analyze([]);
  assert.throws(()=>x.flow.prepare([p.rows[0].key,p.rows[0].key]));
  assert.throws(()=>buildPreview([],{assets:[],baselines:[baseline()]}));
});

test('explicit choices must cover exactly the current descriptive conflicts',async()=>{
  const x=fixture({assets:[local({model:'Local model'})],baselines:[baseline()]},sheets(row(3,'0001',{brand:'Source',model:'Source model'})));
  const p=await x.flow.analyze([]),key=p.rows[0].key;
  assert.equal(p.rows[0].status,'conflict');
  assert.throws(()=>x.flow.prepare([key],{[key]:{brand:'keep_local'}}));
  assert.throws(()=>x.flow.prepare([key],{[key]:{brand:'keep_local',model:'accept_source',serial_number:'accept_source'}}));
  assert.throws(()=>x.flow.prepare([key],{[key]:{brand:'automatic',model:'accept_source'}}));
  const choices={brand:'keep_local',model:'accept_source'};
  const batch=x.flow.prepare([key],{[key]:choices});
  choices.brand='accept_source';
  assert.deepEqual(batch.rows[0].resolutions,{brand:'keep_local',model:'accept_source'});
  assert.equal(x.calls.length,1);
  await x.flow.confirm(batch);
  assert.deepEqual(x.calls[1].payload.p_rows[0].resolutions,{brand:'keep_local',model:'accept_source'});
});
test('identity changes and unnecessary decisions remain blocked',async()=>{
  const x=fixture({assets:[local({asset_tag:'0001'})],baselines:[baseline({asset_tag:'0001'})]},sheets(row(3,'0001',{asset_tag:'0002'})));
  const p=await x.flow.analyze([]),key=p.rows[0].key;
  assert.equal(p.rows[0].status,'conflict');
  assert.throws(()=>x.flow.prepare([key],{[key]:{asset_tag:'accept_source'}}));
  const y=fixture({assets:[],baselines:[]},sheets(row(3,'0003')));
  const q=await y.flow.analyze([]),k=q.rows[0].key;
  assert.throws(()=>y.flow.prepare([k],{[k]:{brand:'accept_source'}}));
});

test('special rows cannot enter an import batch even if serial matches an existing asset',async()=>{
  const history={key:'PC.XLSM|HISTORICO',result:{status:'history_review',rows:[],specialRows:[{
    row:3,category:'computer',status:'review',fields:{serial_number:'0001'},issues:[]
  }]}};
  const x=fixture({assets:[local()],baselines:[baseline()]},[history]);
  const p=await x.flow.analyze([]);
  assert.equal(p.rows.length,0);assert.equal(p.specialRows.length,1);assert.ok(Object.isFrozen(p.specialRows[0].fields));
  assert.throws(()=>x.flow.prepare([JSON.stringify([history.key,3])]),{code:'INVALID_PREVIEW'});
  assert.deepEqual(x.calls.map(c=>c.name),['inventory_import_snapshot']);
});

test('intake has an independent immutable new-only batch and no basic or historical selection',async()=>{
  const intake={key:'PC.XLSM|INGRESO',result:{status:'intake_review',rows:[],specialRows:[
    {row:2,category:'computer',status:'review',fields:{serial_number:'NEW-PC',asset_tag:'PC-001',device_name:'Synthetic'},issues:[]},
    {row:3,category:'computer',status:'review',fields:{serial_number:'0001'},issues:[]},
    {row:4,category:'computer',status:'review',fields:{serial_number:'0002'},issues:[]}
  ]}};
  const x=fixture({assets:[local({serial_number:'0002'})],baselines:[baseline()]},[intake,...sheets(row(3,'BASIC'))]);
  const p=await x.flow.analyze([]);
  assert.equal(p.rows.length,1);assert.equal(p.intakeRows.length,3);
  assert.ok(p.intakeRows[1].issues.some(i=>i.code==='historical_serial_conflict'));
  assert.ok(p.intakeRows[2].issues.some(i=>i.code==='intake_existing'));
  const key=p.intakeRows[0].key;
  assert.throws(()=>x.flow.prepare([key]),{code:'INVALID_PREVIEW'});
  assert.throws(()=>x.flow.prepareIntake([p.rows[0].key]),{code:'INVALID_PREVIEW'});
  assert.throws(()=>x.flow.prepareIntake([p.intakeRows[1].key]),{code:'INVALID_PREVIEW'});
  assert.throws(()=>x.flow.prepareIntake([p.intakeRows[2].key]),{code:'INVALID_PREVIEW'});
  assert.throws(()=>x.flow.prepareIntake([key,p.rows[0].key]),{code:'INVALID_PREVIEW'});
  const batch=x.flow.prepareIntake([key]);
  const record=batch.rows[0];
  assert.equal(record.action,'new');assert.equal(record.source_key,intake.key);assert.equal(record.source_row,2);
  assert.equal(record.expected_revision,0);assert.equal(record.expected_baseline_revision,0);
  assert.deepEqual({...record.fields},{serial_number:'NEW-PC',asset_tag:'PC-001',device_name:'Synthetic'});
  assert.ok(Object.isFrozen(record.fields));assert.equal(x.calls.length,1);
  x.setFail(true);await assert.rejects(x.flow.confirm(batch),{code:'CONFIRM_UNVERIFIED'});
  x.setFail(false);await x.flow.confirm(batch);assert.deepEqual(x.calls[1].payload,x.calls[2].payload);
});

const scannerId=uid(101),batteryId=uid(102),otherId=uid(103);
const relationshipAsset=(id,category,serial,extra={})=>({id,category_code:category,serial_number:serial,revision:1,operational_state:'operational',assigned:false,linked_before:false,current_parent_id:null,...extra});
const scanner=(extra={})=>relationshipAsset(scannerId,'scanner','SCAN-001',extra);
const battery=(extra={})=>relationshipAsset(batteryId,'battery','BAT-001',{asset_tag:'BAT-TAG',...extra});
const batteryRow=(n=3,fields={},issues=[])=>({row:n,category:'battery',status:'review',fields:{serial_number:'BAT-001',parent_serial:'SCAN-001',asset_tag:'BAT-TAG',...fields},issues});
const batterySheet=(...specialRows)=>({key:'ESCANER.XLSX|BATERIAS',result:{status:'relationship_review',rows:[],specialRows}});
const batteryPreview=(assets=[scanner(),battery()],specialRows=[batteryRow()],baselines=[])=>buildPreview([batterySheet(...specialRows)],{assets,baselines}).relationshipRows;
test('battery link proposes only unique existing identities with verified flags, no custody or history',()=>{
  assert.equal(batteryPreview()[0].status,'link_candidate');
  assert.equal(batteryPreview([scanner({operational_state:'damaged'}),battery()])[0].status,'link_candidate');
  for(const assets of [[scanner()],[scanner(),battery({operational_state:'unknown'})],[scanner(),battery({operational_state:'damaged'})],[scanner({assigned:true}),battery()],[scanner(),battery({assigned:true})],[scanner(),battery({linked_before:true})],[scanner(),battery({linked_before:true,current_parent_id:scannerId})],[scanner(),battery({asset_tag:'OTHER'})],[scanner(),battery({assigned:undefined})],[scanner(),battery(),relationshipAsset(otherId,'phone','BAT-001')],[scanner(),battery(),relationshipAsset(otherId,'battery','NEW',{asset_tag:'BAT-TAG'})]]){
    assert.equal(batteryPreview(assets)[0].status,'review');
  }
  const history={asset_id:otherId,source_key:source,revision:1,fields:{serial_number:'BAT-001'}};
  assert.equal(batteryPreview([scanner(),battery(),relationshipAsset(otherId,'battery','NEW')],[batteryRow()],[history])[0].status,'review');
  assert.ok(batteryPreview([scanner(),battery()],[batteryRow(),batteryRow(4)]).every(r=>r.status==='review'));
  assert.equal(batteryPreview([scanner(),battery()],[batteryRow(3,{},[{field:'brand',code:'formula_review'}])])[0].status,'review');
});
test('relationship preparation is single and distinct from assets; retries exact UUIDs and revisions',async()=>{
  const data={assets:[scanner(),battery()],baselines:[]};
  const x=fixture(data,[batterySheet(batteryRow()),...sheets(row(3,'BASIC'))]);
  const p=await x.flow.analyze([]),rel=p.relationshipRows[0];
  assert.equal(rel.status,'link_candidate');assert.ok(Object.isFrozen(rel.parent));
  assert.throws(()=>x.flow.prepare([rel.key]),{code:'INVALID_PREVIEW'});
  assert.throws(()=>x.flow.prepareIntake([rel.key]),{code:'INVALID_PREVIEW'});
  assert.throws(()=>x.flow.prepareRelationship(p.rows[0].key),{code:'INVALID_PREVIEW'});
  const pending=x.flow.prepareRelationship(rel.key);
  assert.ok(Object.isFrozen(pending.relationship));assert.equal(x.calls.length,1);
  assert.throws(()=>x.flow.prepare([p.rows[0].key]),{code:'INVALID_PREVIEW'});
  x.setFail(true);await assert.rejects(x.flow.confirm(pending),{code:'CONFIRM_UNVERIFIED'});
  x.setFail(false);const result=await x.flow.confirm(pending);
  assert.equal(result.kind,'relationship');assert.equal(result.resultId,uid(999));
  assert.equal(x.calls[1].name,'inventory_confirm_battery_link');
  assert.deepEqual(x.calls[1].payload,{p_request:pending.batchId,p_source_row:3,p_parent:scannerId,p_child:batteryId,p_parent_revision:1,p_child_revision:1});
  assert.deepEqual(x.calls[1].payload,x.calls[2].payload);
});
test('SIM stays outside battery preparation and historic links remain review-only',async()=>{
  const sim={key:'ESCANER.XLSX|SIM',result:{status:'sim_review',rows:[],specialRows:[{row:3,category:'sim',status:'review',fields:{sim_serial:'00000000000000000001',parent_serial:'SCAN-001'},issues:[]}]}};
  const data={assets:[scanner(),battery({linked_before:true})],baselines:[]};
  const x=fixture(data,[batterySheet(batteryRow()),sim]);
  const p=await x.flow.analyze([]);
  assert.equal(p.relationshipRows.length,1);assert.equal(p.relationshipRows[0].status,'review');
  assert.throws(()=>x.flow.prepareRelationship(p.relationshipRows[0].key));
  assert.throws(()=>x.flow.prepareRelationship(JSON.stringify([sim.key,3])));
  const y=fixture({assets:[scanner(),battery()],baselines:[]},[batterySheet(batteryRow())]);
  const q=await y.flow.analyze([]),pending=y.flow.prepareRelationship(q.relationshipRows[0].key);
  y.setActor(uid(888));await assert.rejects(y.flow.confirm(pending),{code:'SESSION_CHANGED'});assert.equal(y.calls.length,1);
});

const simId=uid(104),iccid='00000000000000000001';
const simRow=(n=3,fields={},issues=[{field:'sim_serial',code:'sim_identity_review'}])=>({row:n,category:'sim',status:'review',fields:{sim_serial:iccid,parent_serial:'SCAN-001',phone_number:'+520000000000',asset_tag:'SIM-1',...fields},issues});
const simSheet=(...specialRows)=>({key:'ESCANER.XLSX|SIM',result:{status:'sim_review',rows:[],specialRows}});
test('SIM requires explicit exact ICCID lookup, no inferred identity or writes from analyze',async()=>{
  const data={assets:[scanner()],baselines:[]};
  const x=fixture(data,[simSheet(simRow())],{id:simId,revision:2,asset_tag:'SIM-1'});
  const p=await x.flow.analyze([]),r=p.simRows[0];assert.equal(r.status,'verify_sim');
  assert.equal(x.calls.length,1);assert.throws(()=>x.flow.prepare([r.key]));assert.throws(()=>x.flow.prepareRelationship(r.key));
  await assert.rejects(x.flow.prepareSim(r.key,'00000000000000000002'),{code:'SIM_NOT_VERIFIED'});
  assert.equal(x.calls.length,1);
  const batch=await x.flow.prepareSim(r.key,iccid);
  assert.equal(x.calls[1].name,'inventory_verify_sim');
  assert.deepEqual(x.calls[1].payload,{p_iccid:iccid,p_phone:'+520000000000'});
  assert.equal(batch.relationship.child.iccidSuffix,'0001');assert.ok(!JSON.stringify(batch).includes(iccid));
  x.setFail(true);await assert.rejects(x.flow.confirm(batch),{code:'CONFIRM_UNVERIFIED'});
  x.setFail(false);assert.equal((await x.flow.confirm(batch)).kind,'relationship');
  assert.equal(x.calls[2].name,'inventory_confirm_sim_link');assert.deepEqual(x.calls[2].payload,x.calls[3].payload);
  assert.deepEqual(x.calls[2].payload,{p_request:batch.batchId,p_source_row:3,p_parent:scannerId,p_child:simId,p_parent_revision:1,p_child_revision:2});
});
test('SIM duplicate, ambiguous, occupied or nontext source requires review; missing lookup cannot prepare',async()=>{
  const data={assets:[scanner()],baselines:[]};
  for(const rows of [[simRow(3,{sim_serial:'NOT-ICCID'})],[simRow(),simRow(4)],[simRow(3,{},[{field:'sim_serial',code:'non_text_review'}])]]){
    assert.ok(buildPreview([simSheet(...rows)],data).simRows.every(r=>r.status==='review'));
  }
  const occupied={...data,assets:[scanner(),relationshipAsset(simId,'sim','SIM-X',{linked_before:true,current_parent_id:scannerId})]};
  assert.equal(buildPreview([simSheet(simRow())],occupied).simRows[0].status,'review');
  const x=fixture(data,[simSheet(simRow())],null);const p=await x.flow.analyze([]);
  await assert.rejects(x.flow.prepareSim(p.simRows[0].key,iccid),{code:'SIM_NOT_VERIFIED'});
  assert.equal(x.calls.length,2);
  const y=fixture(data,[simSheet(simRow())],{id:simId,revision:1,asset_tag:'WRONG'});const q=await y.flow.analyze([]);
  await assert.rejects(y.flow.prepareSim(q.simRows[0].key,iccid),{code:'SIM_NOT_VERIFIED'});
});

const productSheet=(...specialRows)=>({key:'IMPRESORA.XLSX|CABLE DE LINEA',result:{status:'stock_review',rows:[],specialRows}});
const productRow=(n=3,fields={},issues=[{field:'quantity',code:'quantity_not_provided'}])=>({row:n,category:'accessory',fields:{label:'Synthetic cable',part_number:'P-0001',asset_tag:'F-0001',...fields},issues,status:'review'});
test('catalog creation is separate from assets and stock; exact request retry',async()=>{
  const x=fixture({assets:[],baselines:[],products:[]},[productSheet(productRow())]);
  const p=await x.flow.analyze([]);
  assert.equal(p.rows.length,0);assert.equal(p.intakeRows.length,0);assert.equal(p.productRows[0].status,'product_candidate');
  assert.equal(p.specialRows[0].issues[0].code,'quantity_not_provided');
  const key=p.productRows[0].key;
  assert.throws(()=>x.flow.prepare([key]));assert.throws(()=>x.flow.prepareIntake([key]));
  const batch=x.flow.prepareProduct(key);
  assert.equal(x.calls.length,1);assert.ok(Object.isFrozen(batch.product));
  x.setFail(true);await assert.rejects(x.flow.confirm(batch),{code:'CONFIRM_UNVERIFIED'});
  x.setFail(false);const result=await x.flow.confirm(batch);
  assert.equal(result.kind,'product');assert.equal(result.resultId,batch.product.id);
  assert.equal(x.calls[1].name,'inventory_confirm_product_import');
  assert.deepEqual(x.calls[1].payload,x.calls[2].payload);
  assert.deepEqual(x.calls[2].payload,{p_request:batch.batchId,p_source_key:'IMPRESORA.XLSX|CABLE DE LINEA',p_source_row:3,p_product:batch.product.id,p_label:'Synthetic cable',p_part_number:'P-0001'});
});
test('catalog blocks missing or ambiguous descriptions and part numbers across sheets and existing inactive products',async()=>{
  const data={assets:[],baselines:[],products:[]};
  const missing=productRow(5,{label:'Missing part'});delete missing.fields.part_number;
  const p=buildPreview([productSheet(productRow(),productRow(4,{label:'Another description',part_number:'p-0001'}),missing,productRow(6,{label:'Synthetic cable',part_number:'P-0002'}))],data);
  assert.ok(p.productRows.every(r=>r.status==='review'));
  const duplicate=productSheet(productRow(5,{label:'Other sheet part',part_number:'P-0001'}));duplicate.key='IMPRESORA.XLSX|CABLE TRANSF DATOS';
  assert.ok(buildPreview([productSheet(productRow()),duplicate],data).productRows.every(r=>r.status==='review'));
  const existing={id:uid(98),category_code:'charger',revision:2,label:'Already here',part_number:'p-0001',active:false};
  assert.equal(buildPreview([productSheet(productRow())],{...data,products:[existing]}).productRows[0].status,'review');
  assert.equal(buildPreview([productSheet(productRow())],{assets:[],baselines:[]}).productRows[0].status,'review');
  const x=fixture(data,[productSheet(productRow(3,{},[{field:'part_number',code:'formula_review'},{field:'quantity',code:'quantity_not_provided'}]))]);
  const review=await x.flow.analyze([]);assert.throws(()=>x.flow.prepareProduct(review.productRows[0].key));assert.equal(x.calls.length,1);
});
test('historic repeats may indicate current identity only; no write path',async()=>{
  const sheet={key:'PC.XLSM|HISTORICO',result:{status:'history_review',rows:[],specialRows:[3,4,5].map(n=>({row:n,category:'computer',status:'review',fields:{serial_number:'0001',asset_tag:n===5?'OTHER':'TAG',movement_type:'synthetic'},issues:[]}))}};
  const data={assets:[local({category_code:'computer',asset_tag:'TAG'})],baselines:[],products:[]};
  const x=fixture(data,[sheet]);const p=await x.flow.analyze([]);
  assert.deepEqual(p.historyRows.map(r=>r.status),['evidence_match','evidence_match','review']);
  assert.equal(p.historyRows[0].match.id,asset);assert.equal(p.historyRows[2].match,null);
  for(const r of p.historyRows){assert.throws(()=>x.flow.prepare([r.key]));assert.throws(()=>x.flow.prepareIntake([r.key]));assert.throws(()=>x.flow.prepareProduct(r.key));}
  assert.equal(x.calls.length,1);
  const ambiguous={...data,assets:[...data.assets,local({id:uid(55),category_code:'phone'})]};
  assert.ok(buildPreview([sheet],ambiguous).historyRows.every(r=>r.status==='review'));
});

test('sheet selection is passed to the reader and excludes other rows from the preview',async()=>{
  const client={auth:{getUser:async()=>({data:{user:{id:actor}}})},rpc:async()=>({data:{assets:[],baselines:[]}})};
  const other='ESCANER.XLSX|PROPIO';
  const all=[...sheets(row(3,'0001')),{key:other,result:{status:'preview_only',rows:[row(3,'0001')]}}];
  const flow=createFlow(client,{discoverFiles:async()=>all.map(s=>({key:s.key})),readFiles:async(files,keys)=>all.filter(s=>keys.includes(s.key))});
  assert.equal((await flow.listSheets([])).length,2);
  const preview=await flow.analyze([],[source]);
  assert.equal(preview.rows.length,1);assert.equal(preview.rows[0].status,'new_candidate');
  const unsafe=createFlow(client,{readFiles:async()=>all});
  await assert.rejects(unsafe.analyze([],[source]),{code:'INVALID_PREVIEW'});
});

test('omitted optional names are not added to the confirmation payload',async()=>{
  const r={...row(3,'0001'),notices:[{field:'device_name',code:'optional_placeholder_omitted'}]};
  const x=fixture({assets:[local({device_name:'LOCAL'})],baselines:[baseline({device_name:'OLD'})]},sheets(r));
  const p=await x.flow.analyze([]);
  assert.equal(p.rows[0].status,'match_candidate');assert.equal(p.rows[0].notices.length,1);
  const batch=x.flow.prepare([p.rows[0].key]);
  assert.equal(Object.hasOwn(batch.rows[0].fields,'device_name'),false);
  assert.equal(x.calls.length,1);
});


test('preview and prepared batch share folio normalization and model inference',async()=>{
  const header={A:{type:'text',value:'FOLIO'},C:{type:'text',value:'MARCA'},D:{type:'text',value:'MODELO'},E:{type:'text',value:'NO. MODELO'},H:{type:'text',value:'SERIE'}};
  const result=sourceMap.classify('TELEFONIA V2.xlsx','TELEFONÍA',header,[{A:{type:'number',value:'123',generalFormat:false,folioFormat:{kind:'padded',padding:6}},C:{type:'text',value:'SAMSUNG'},D:{type:'text',value:'SAMSUNG A565G (SM-A566E)'},H:{type:'text',value:'SER-FLOW'}}]);
  assert.equal(result.rows[0].status,'candidate');assert.equal(result.rows[0].fields.asset_tag,'000123');assert.equal(result.rows[0].fields.model_number,'SM-A566E');
  const x=fixture({assets:[],baselines:[]},[{key:'TELEFONIA V2.XLSX|TELEFONIA',result}]);
  const p=await x.flow.analyze([]);
  assert.equal(p.rows[0].status,'new_candidate');assert.equal(p.rows[0].fields.asset_tag,'000123');assert.equal(p.rows[0].fields.model_number,'SM-A566E');
  const batch=x.flow.prepare([p.rows[0].key]);
  assert.equal(batch.rows[0].fields.asset_tag,'000123');assert.equal(batch.rows[0].fields.model_number,'SM-A566E');
  assert.equal(x.calls.length,1);
});

test('APLICATIVOS prefixed folio avoids phone folio collision in preview and prepared batch',async()=>{
  const header={A:{type:'text',value:'FOLIO'},C:{type:'text',value:'MARCA'},D:{type:'text',value:'MODELO'},E:{type:'text',value:'NO. MODELO'},H:{type:'text',value:'SERIE'}};
  const result=sourceMap.classify('TELEFONIA V2.xlsx','APLICATIVOS',header,[
    {A:{type:'text',value:'1'},C:{type:'text',value:'OPPO'},D:{type:'text',value:'OPPO A38'},H:{type:'text',value:'APP-SERIAL-1'}},
    {A:{type:'text',value:'2'},C:{type:'text',value:'MOTOROLA'},D:{type:'text',value:'MOTO G04'},H:{type:'text',value:'APP-SERIAL-2'}}
  ]);
  const existing=local({id:uid(70),category_code:'phone',asset_tag:'1',serial_number:'TEL-SERIAL-1',brand:'SAMSUNG',model:'A355G (SM-A356E)',model_number:'SM-A356E'});
  const x=fixture({assets:[existing],baselines:[]},[{key:'TELEFONIA V2.XLSX|APLICATIVOS',result}]);
  const p=await x.flow.analyze([]);
  assert.deepEqual(p.rows.map(r=>r.status),['new_candidate','new_candidate']);
  assert.deepEqual(p.rows.map(r=>r.fields.asset_tag),['APLICATIVOS-1','APLICATIVOS-2']);
  const batch=x.flow.prepare(p.rows.map(r=>r.key));
  assert.deepEqual(batch.rows.map(r=>r.fields.asset_tag),['APLICATIVOS-1','APLICATIVOS-2']);
  assert.equal(x.calls.length,1);
});
