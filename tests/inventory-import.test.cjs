const test=require('node:test');
const assert=require('node:assert/strict');
const {buildPreview,createFlow}=require('../assets/inventory-import.js');
const source='ESCANER.XLSX|RENTA';
const actor='00000000-0000-4000-8000-000000000001';
const asset='10000000-0000-4000-8000-000000000001';
const uid=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(n,serial,extra={})=>({row:n,category:'scanner',fields:{serial_number:serial,...extra},issues:[],status:'candidate'});
const sheets=(...rows)=>[{key:source,result:{status:'preview_only',rows}}];
const local=(extra={})=>({id:asset,category_code:'scanner',revision:3,serial_number:'0001',brand:'Local',model:'Old',...extra});
const baseline=(extra={})=>({asset_id:asset,source_key:source,revision:2,fields:{serial_number:'0001',brand:'Original',model:'Old',...extra}});
function fixture(data,rows){
  let n=0,currentActor=actor,fail=false;const calls=[];
  const client={auth:{getUser:async()=>({data:{user:{id:currentActor}}})},
    rpc:async(name,payload)=>{
      calls.push({name,payload});
      if(name==='inventory_import_snapshot')return {data};
      if(fail)return {error:{code:'network'}};
      return {data:payload.p_batch};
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
