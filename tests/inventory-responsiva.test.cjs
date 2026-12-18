const test=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const {getContract,normalizeContext,validateFields,verifyLayout,fingerprint,verifyVersion,buildReview}=require('../assets/inventory-responsiva.js');
const id=n=>'94000000-0000-4000-8000-'+String(n).padStart(12,'0');
const at='2026-12-18T00:00:00.123456+00:00';
const setup=family=>{
  const scope={assignmentId:id(1),assetId:id(2),personId:id(3),movementId:id(4),draftId:id(5),direction:'assign',eventAt:at,family};
  const current_fields={employee_name:'Synthetic person',company:'Synthetic company',brand:'Synthetic brand',model:'Synthetic model',serial_number:'000123'};
  if(family==='scanner')current_fields.imei='000000000000001';
  if(family==='phone')Object.assign(current_fields,{imei1:'000000000000001',imei2:null});
  if(family==='computer')Object.assign(current_fields,{model_number:'X01',device_name:'SYNTHETIC'});
  return {scope,context:{assignment_id:id(1),asset_id:id(2),person_id:id(3),movement_request_id:id(4),draft_request_id:id(5),direction:'assign',event_at:at,template_family:family,current_fields}};
};
test('each family offers only permitted current suggestions and blank local fields',()=>{
  for(const family of ['scanner','phone','computer']){
    const {scope,context}=setup(family),v=normalizeContext(context,scope);
    for(const f of getContract(family))assert.equal(v.suggestions[f.key],f.source==='local'?'':context.current_fields[f.key]??'');
    assert.equal(v.suggestions.dni,'');assert.equal(v.suggestions.notes,'');
    assert.equal(validateFields(family,v.suggestions).serial_number,'000123');
    for(const altered of [{...context,current_fields:{...context.current_fields,dni:'synthetic'}},{...context,person_id:id(9)},
      {...context,movement_request_id:id(9)},{...context,draft_request_id:id(9)},{...context,event_at:'2026-12-18T00:00:00.123455+00:00'}])
      assert.throws(()=>normalizeContext(altered,scope));
    for(const altered of [{...v.suggestions,serial_number:''},{...v.suggestions,serial_number:'N/A'},
      {...v.suggestions,notes:'bad\u0000'},{...v.suggestions,signature:'x'}])assert.throws(()=>validateFields(family,altered));
  }
  const {scope,context}=setup('phone'),values=normalizeContext(context,scope).suggestions;
  assert.throws(()=>validateFields('phone',{...values,imei1:'12345'}));
  assert.throws(()=>validateFields('phone',{...values,charger_serial:'x'}));
  assert.equal(validateFields('phone',{...values,sim_serial:'00012',notes:'Synthetic\nnote'}).sim_serial,'00012');
  assert.throws(()=>getContract('tablet'));
});
test('template layout checks paper and field family, not visual approval',()=>{
  const scanner={width:11906,height:16838,tables:3,labels:['Marca:','Modelo:','No. Serie:','IMEI:','SIM','CHIP CODE:']};
  const phone={width:12240,height:15840,tables:3,labels:['Marca:','Modelo:','SN:','IMEI 1:','IMEI 2:','SIM','CHIP CODE:','Númer o:']};
  const computer={width:11906,height:16838,tables:3,labels:['Marca:','Modelo:','No. Modelo :','SN:','Nombre PC:','Cargador:','Serie:']};
  assert.equal(verifyLayout('scanner',scanner).paper,'A4');
  assert.equal(verifyLayout('phone',phone).paper,'Carta');
  assert.equal(verifyLayout('computer',computer).paper,'A4');
  assert.throws(()=>verifyLayout('scanner',computer));
  assert.throws(()=>verifyLayout('phone',{...phone,width:11906}));
  assert.throws(()=>verifyLayout('scanner',{...scanner,labels:[...scanner.labels,'IMEI 1:']}));
  assert.throws(()=>verifyLayout('computer',{...computer,tables:2}));
});
test('review requires checksum, version and independent confirmation',async()=>{
  if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
  const bytes=new Uint8Array(24).fill(31),actual=createHash('sha256').update(bytes).digest('hex');
  assert.equal(await fingerprint(bytes.buffer),actual);await assert.rejects(()=>fingerprint(new ArrayBuffer(4)));
  const template={family:'scanner',paper:'A4',fingerprint:actual},checks={fields:true,template:true,noSecrets:true};
  const {scope,context}=setup('scanner'),values={...normalizeContext(context,scope).suggestions,dni:'0000'};
  const review=buildReview(context,scope,values,template,actual,'Synthetic version',checks);
  assert.equal(review.fields.dni,'0000');assert.equal(review.template.fingerprint,actual);
  assert.equal(scope.dni,undefined);assert.ok(Object.isFrozen(review));
  assert.throws(()=>buildReview(context,scope,values,template,'f'.repeat(64),'v1',checks));
  for(const key of ['fields','template','noSecrets'])assert.throws(()=>buildReview(context,scope,values,template,actual,'v1',{...checks,[key]:false}));
  assert.throws(()=>verifyVersion('phone',template,actual,'v1',true));assert.throws(()=>verifyVersion('scanner',template,actual,'',true));
});
