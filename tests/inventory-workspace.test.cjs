const test=require('node:test');
const assert=require('node:assert/strict');
globalThis.InventoryAssetForm=require('../assets/inventory-asset-form.js');
const {access,contextKey,normalizeDashboard}=require('../assets/inventory-workspace.js');
const user=(role,department,isSuperAdmin=false,active=true)=>({id:'demo',role,department,isSuperAdmin,active});
test('active IT and global admins can read, only authorized admins import',()=>{
  for(const [p,read,manage] of [
    [user('member','it'),true,false],[user('admin','it'),true,true],
    [user('admin','general',true),true,true],[user('admin','hr'),false,false],
    [user('member','hr'),false,false],[user('admin','general'),false,false],
    [user('member','general'),false,false],[user('member','it',false,false),false,false],
    [user('admin','general',true,false),false,false],[user('member','hr',true),false,false],
    [null,false,false]])assert.deepEqual(access(p),{read,manage});
});
test('route key changes with identity, role, area and route; denied routes return null',()=>{
  const p=user('admin','it');
  assert.notEqual(contextKey(p,'dashboard'),contextKey(p,'import'));
  assert.notEqual(contextKey(p,'dashboard'),contextKey({...p,id:'other'},'dashboard'));
  assert.notEqual(contextKey(p,'dashboard'),contextKey({...p,role:'member'},'dashboard'));
  assert.equal(contextKey({...p,department:'hr'},'dashboard'),null);
  assert.equal(contextKey({...p,role:'member'},'import'),null);
  assert.equal(contextKey({...p,active:false},'dashboard'),null);
  assert.equal(contextKey(p,'unknown'),null);
});
const summary={total:4,in_custody:2,available:1,repair:1,in_storage:0,warranty:0,damaged:0,return_to_puebla:0,unknown:0,retired:0,lost:0,stock_units:30,categories:[{code:'scanner',label:'Escáneres',active:true,total:4}]};
test('stock and custody are independent of asset totals',()=>{
  assert.deepEqual(normalizeDashboard(summary),summary);
  assert.notStrictEqual(normalizeDashboard(summary).categories,summary.categories);
});
test('invalid or incomplete summary fails closed, not fake zeros',()=>{
  assert.throws(()=>normalizeDashboard(null));
  assert.throws(()=>normalizeDashboard({...summary,total:5}));
  assert.throws(()=>normalizeDashboard({...summary,available:3}));
  assert.throws(()=>normalizeDashboard({...summary,stock_units:-1}));
  assert.throws(()=>normalizeDashboard({...summary,repair:'1'}));
  assert.throws(()=>normalizeDashboard({...summary,warranty:undefined}));
  assert.throws(()=>normalizeDashboard({...summary,warranty:4}));
  assert.deepEqual(normalizeDashboard({...summary,in_storage:1,warranty:1}),{...summary,in_storage:1,warranty:1});
  assert.deepEqual(normalizeDashboard({...summary,damaged:1}),{...summary,damaged:1});
  assert.deepEqual(normalizeDashboard({...summary,return_to_puebla:1}),{...summary,return_to_puebla:1});
  assert.throws(()=>normalizeDashboard({...summary,damaged:undefined}));
  assert.throws(()=>normalizeDashboard({...summary,return_to_puebla:undefined}));
  assert.throws(()=>normalizeDashboard({...summary,categories:[...summary.categories,{...summary.categories[0],total:0}]}));
});

test('dashboard links are concrete exact routes only for nonzero counters',()=>{
  const {dashboardMetricHref,dashboardCategoryHref,decodeAssetFilter}=require('../assets/inventory-workspace.js');
  assert.equal(dashboardMetricHref('total',1),'#/inventarios/activos');
  assert.equal(dashboardMetricHref('stock_units',1),'#/inventarios/existencias');
  for(const key of ['in_custody','available','in_storage','repair','warranty','damaged','return_to_puebla','unknown','retired','lost']){
    assert.equal(dashboardMetricHref(key,2),'#/inventarios/activos/estado/'+key);
    assert.equal(dashboardMetricHref(key,0),null);
    const filter=decodeAssetFilter('estado',key);
    assert.notEqual(contextKey(user('member','it'),'assets',null,filter),contextKey(user('member','it'),'assets'));
    assert.equal(contextKey(user('member','hr'),'assets',null,filter),null);
    assert.equal(contextKey(user('member','it'),'stock',null,filter),null);
  }
  const category=decodeAssetFilter('categoria','computer');
  assert.equal(dashboardCategoryHref({code:'computer',total:3}),'#/inventarios/activos/categoria/computer');
  assert.equal(dashboardCategoryHref({code:'computer',total:0}),null);
  assert.notEqual(contextKey(user('member','it'),'assets',null,category),contextKey(user('member','it'),'assets',null,decodeAssetFilter('estado','available')));
  for(const [kind,value] of [['estado','constructor'],['estado','unknown/other'],['categoria','../otro'],['categoria','%2F'],['other','computer']]){
    assert.equal(decodeAssetFilter(kind,value),null);
    assert.equal(contextKey(user('member','it'),'assets',null,{kind,value}),null);
  }
  assert.equal(dashboardMetricHref('total',0),null);
  assert.equal(dashboardMetricHref('stock_units',0),null);
  assert.equal(dashboardMetricHref('other',1),null);
  assert.equal(dashboardMetricHref('available',-1),null);
  assert.equal(dashboardCategoryHref({code:'../other',total:1}),null);
});
test('filtered asset response verifies category, physical state, and exact custody availability',()=>{
  const {normalizeAssetPage}=require('../assets/inventory-workspace.js');
  const a={id:'94000000-0000-4000-8000-000000000001',category_code:'scanner',category_label:'Escáneres',operational_state:'in_storage',location_id:null,location_name:null,location_active:null,in_custody:false,linked_child:false};
  const page={rows:[a],more:false,categories:[{code:'scanner',label:'Escáneres'}]};
  const f={locationId:null,unlocated:false,category:'scanner',state:'available'};
  assert.equal(normalizeAssetPage(page,f),page);
  for(const bad of [{...a,category_code:'phone'},{...a,operational_state:'warranty'},{...a,operational_state:'damaged'},{...a,in_custody:true},{...a,linked_child:true},{...a,in_custody:undefined}]){
    assert.throws(()=>normalizeAssetPage({...page,rows:[bad]},f));
  }
  const custody={...page,rows:[{...a,operational_state:'warranty',in_custody:true,linked_child:true}]};
  assert.equal(normalizeAssetPage(custody,{...f,state:'in_custody'}),custody);
  assert.throws(()=>normalizeAssetPage(page,{...f,state:'in_custody'}));
  assert.equal(normalizeAssetPage(page,{...f,state:'in_storage'}),page);
  const damaged={...page,rows:[{...a,operational_state:'damaged'}]};
  const return_to_puebla={...page,rows:[{...a,operational_state:'return_to_puebla'}]};
  assert.equal(normalizeAssetPage(damaged,{...f,state:'damaged'}),damaged);
  assert.equal(normalizeAssetPage(return_to_puebla,{...f,state:'return_to_puebla'}),return_to_puebla);
  assert.throws(()=>normalizeAssetPage(page,{...f,state:'damaged'}));
  assert.throws(()=>normalizeAssetPage(page,{...f,state:'return_to_puebla'}));
  assert.throws(()=>normalizeAssetPage(page,{...f,state:'repair'}));
});
test('catalog route is permitted for IT members but not other areas',()=>{
  assert.ok(contextKey(user('member','it'),'assets'));
  assert.equal(contextKey(user('member','hr'),'assets'),null);
  assert.notEqual(contextKey(user('admin','it'),'assets'),contextKey(user('admin','it'),'dashboard'));
});
test('asset page validates bounded rows and unique identities',()=>{
  const {normalizeAssetPage}=require('../assets/inventory-workspace.js');
  const a={id:'94000000-0000-4000-8000-000000000001',category_label:'Escáneres',operational_state:'operational',location_id:null,location_name:null,location_active:null};
  const p={rows:[a],more:false,categories:[{code:'scanner',label:'Escáneres'}]};
  assert.deepEqual(normalizeAssetPage(p),p);
  assert.throws(()=>normalizeAssetPage({...p,rows:[a,a]}));
  assert.throws(()=>normalizeAssetPage({...p,more:true}));
  for(const state of ['in_storage','warranty','damaged','return_to_puebla']){
    const next={...p,rows:[{...a,operational_state:state}]};assert.deepEqual(normalizeAssetPage(next),next);
  }
  assert.throws(()=>normalizeAssetPage({...p,rows:[{...a,operational_state:'assigned'}]}));
  assert.throws(()=>normalizeAssetPage(null));
});

test('asset page requires a valid opaque cursor only when more rows remain',()=>{
  const {normalizeAssetPage}=require('../assets/inventory-workspace.js');
  const rows=Array.from({length:25},(_,i)=>({id:'94000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),category_label:'Escáneres',operational_state:'operational',location_id:null,location_name:null,location_active:null}));
  const base={rows,more:true,next_cursor:'0a1b2c',categories:[]};
  assert.equal(normalizeAssetPage(base),base);
  for(const bad of [null,undefined,'','xyz',12,'0'.repeat(4097),'ABCDEF']){
    assert.throws(()=>normalizeAssetPage({...base,next_cursor:bad}));
  }
  assert.equal(normalizeAssetPage({...base,more:false,next_cursor:null}).more,false);
  assert.equal(normalizeAssetPage({...base,more:false,next_cursor:undefined}).more,false);
  assert.throws(()=>normalizeAssetPage({...base,more:false,next_cursor:'0a1b'}));
});

test('employee route is restricted to active IT and general administrators',()=>{
  assert.ok(contextKey(user('member','it'),'people'));
  assert.ok(contextKey(user('admin','general',true),'people'));
  assert.equal(contextKey(user('admin','hr'),'people'),null);
  assert.equal(contextKey(user('member','it',false,false),'people'),null);
});
test('employee directory preserves separate UUIDs and textual employee codes',()=>{
  const {normalizePeoplePage}=require('../assets/inventory-workspace.js');
  const a={id:'a1000000-0000-4000-8000-000000000001',display_name:'Synthetic',employee_code:'0001',active:false};
  const b={...a,id:'a1000000-0000-4000-8000-000000000002',employee_code:'0002'};
  const p={rows:[a,b],more:false};
  assert.deepEqual(normalizePeoplePage(p),p);
  assert.throws(()=>normalizePeoplePage({...p,rows:[a,a]}));
  assert.throws(()=>normalizePeoplePage({...p,more:true}));
});
test('employee detail validates custody counts, identity and page bounds',()=>{
  const {normalizePersonDetail}=require('../assets/inventory-workspace.js');
  const id='a1000000-0000-4000-8000-000000000001',asset='a2000000-0000-4000-8000-000000000001';
  const assignment='a3000000-0000-4000-8000-000000000001';
  const a={asset_id:asset,assignment_id:assignment,mode:'direct',parent_asset_id:null,operational_state:'operational'};
  const d={person:{id,display_name:'Synthetic',active:false,revision:1},direct_count:1,linked_count:0,custody_total:1,history_total:1,
    custody:[a],history:[{id:assignment,asset_id:asset}]};
  assert.deepEqual(normalizePersonDetail(d,id),d);
  assert.throws(()=>normalizePersonDetail(d,asset));
  assert.throws(()=>normalizePersonDetail({...d,linked_count:1},id));
  assert.throws(()=>normalizePersonDetail({...d,custody:[{...a,mode:'linked'}]},id));
  assert.throws(()=>normalizePersonDetail({...d,custody:[a,a],direct_count:2,custody_total:2},id));
  assert.throws(()=>normalizePersonDetail({...d,history_total:0},id));
});

test('record editor preserves leading zeros, exact textual identifiers and absent fields',()=>{
  const {buildRecordFields}=require('../assets/inventory-workspace.js');
  assert.deepEqual(buildRecordFields('person',null,{display_name:'  Synthetic employee  ',employee_code:'0001',company:''}),
    {display_name:'Synthetic employee',employee_code:'0001'});
  const original={display_name:'Synthetic employee',employee_code:'0001',company:'Synthetic company',active:true};
  assert.deepEqual(buildRecordFields('person',original,{display_name:'Synthetic employee',company:''}),{company:null});
  assert.throws(()=>buildRecordFields('person',original,{display_name:'Synthetic employee'}),/No hay cambios/);
  assert.throws(()=>buildRecordFields('person',null,{display_name:'',company:'Synthetic'}));
  assert.throws(()=>buildRecordFields('person',null,{display_name:'Synthetic',employee_code:123}));
  assert.throws(()=>buildRecordFields('person',original,{active:false}));
  assert.throws(()=>buildRecordFields('person',original,{display_name:'x'.repeat(181)}));
});
test('asset editor sends only permitted changes, no synthetic custody or retirement',()=>{
  const {buildRecordFields}=require('../assets/inventory-workspace.js');
  assert.deepEqual(buildRecordFields('asset',null,{category_code:'scanner',serial_number:'0000123',operational_state:'unknown',brand:''}),
    {category_code:'scanner',serial_number:'0000123',operational_state:'unknown'});
  const old={category_code:'scanner',operational_state:'operational',serial_number:'0000123',brand:'Synthetic',location_id:'unchanged'};
  assert.deepEqual(buildRecordFields('asset',old,{serial_number:'0000123',brand:'New brand'}),{brand:'New brand'});
  assert.throws(()=>buildRecordFields('asset',old,{category_code:'phone'}));
  for(const state of ['in_storage','warranty','damaged','return_to_puebla'])assert.deepEqual(buildRecordFields('asset',old,{operational_state:state}),{operational_state:state});
  assert.throws(()=>buildRecordFields('asset',old,{operational_state:'assigned'}));
  assert.throws(()=>buildRecordFields('asset',old,{operational_state:'retired'}));
  assert.throws(()=>buildRecordFields('asset',{...old,operational_state:'retired'},{operational_state:'operational'}));
  assert.throws(()=>buildRecordFields('asset',old,{pin:'0000'}));
  assert.throws(()=>buildRecordFields('asset',old,{serial_number:'BAD\nVALUE'}));
  assert.throws(()=>buildRecordFields('asset',null,{category_code:'scanner'}));
  const patch=buildRecordFields('asset',old,{brand:'New brand'});
  assert.ok(Object.isFrozen(patch));
});

test('assignment actions allow shared custody and exact individual returns without granting inherited actions',()=>{
  const {assignmentActions}=require('../assets/inventory-workspace.js');
  const id='a1000000-0000-4000-8000-000000000001',assignment='a2000000-0000-4000-8000-000000000001',person='a3000000-0000-4000-8000-000000000001';
  const asset={id,operational_state:'operational'},empty={asset,custody:[],links:[],links_more:false};
  assert.deepEqual(assignmentActions(empty),[{action:'assign'}]);
  assert.deepEqual(assignmentActions({...empty,asset:{...asset,operational_state:'repair'}}),[]);
  assert.deepEqual(assignmentActions({...empty,asset:{...asset,operational_state:'in_storage'}}),[{action:'assign'}]);
  assert.deepEqual(assignmentActions({...empty,asset:{...asset,operational_state:'warranty'}}),[]);
  assert.deepEqual(assignmentActions({...empty,asset:{...asset,operational_state:'damaged'}}),[]);
  assert.deepEqual(assignmentActions({...empty,asset:{...asset,operational_state:'return_to_puebla'}}),[]);
  assert.deepEqual(assignmentActions({...empty,links:[{direction:'parent'}]}),[]);
  assert.deepEqual(assignmentActions({...empty,links_more:true}),[]);
  const direct={mode:'direct',assignment_id:assignment,person_id:person,display_name:'Synthetic',assigned_at:'2026-01-01T12:00:00Z'};
  const second={...direct,assignment_id:'a2000000-0000-4000-8000-000000000002',person_id:'a3000000-0000-4000-8000-000000000002',display_name:'Synthetic 2'};
  const expected=[{action:'return',assignmentId:assignment,personName:direct.display_name,assignedAt:direct.assigned_at},
    {action:'return',assignmentId:second.assignment_id,personName:second.display_name,assignedAt:second.assigned_at}];
  assert.deepEqual(assignmentActions({...empty,custody:[direct,second]}),[...expected,{action:'assign'}]);
  assert.deepEqual(assignmentActions({...empty,custody:[direct,second],asset:{...asset,operational_state:'repair'}}),expected);
  assert.deepEqual(assignmentActions({...empty,custody:[direct,second],links_more:true}),expected);
  assert.deepEqual(assignmentActions({...empty,custody:[{...direct,mode:'linked'}]}),[]);
  assert.deepEqual(assignmentActions({...empty,custody:[direct,direct]}),[]);
  assert.deepEqual(assignmentActions({...empty,custody:[direct,{...second,person_id:person}]}),[]);
  assert.deepEqual(assignmentActions({...empty,custody:[direct,{...second,assignment_id:assignment}]}),[]);
});
test('movement requests retain expected assignment UUID and do not allow other operations',()=>{
  const {buildAssignmentRequest}=require('../assets/inventory-workspace.js');
  const subject='a1000000-0000-4000-8000-000000000001',related='a2000000-0000-4000-8000-000000000001',request='a3000000-0000-4000-8000-000000000001';
  const payload=buildAssignmentRequest('return',subject,related,request);
  assert.deepEqual(payload,{requestId:request,action:'return',subjectId:subject,relatedId:related});
  assert.ok(Object.isFrozen(payload));
  assert.throws(()=>buildAssignmentRequest('link',subject,related,request));
  assert.throws(()=>buildAssignmentRequest('return',subject,'not-a-uuid',request));
  assert.throws(()=>buildAssignmentRequest('assign',subject,related,null));
});

test('accessory pairs mirror server categories and reject unsafe candidate state',()=>{
  const {linkCategories,canLinkAccessory}=require('../assets/inventory-workspace.js');
  const parentId='a1000000-0000-4000-8000-000000000001',childId='a2000000-0000-4000-8000-000000000001';
  const fixture=(id,category_code,operational_state='operational')=>({asset:{id,category_code,operational_state},custody:[],links:[],links_more:false});
  for(const [category,expected] of Object.entries({scanner:['battery','charger','sim','accessory'],phone:['charger','sim','accessory'],tablet:['charger','sim','accessory'],computer:['charger','battery','accessory'],printer:['battery','charger','accessory'],battery:[]})){
    assert.deepEqual(linkCategories(fixture(parentId,category)),expected);
  }
  const p=fixture(parentId,'scanner'),c=fixture(childId,'battery');
  assert.equal(canLinkAccessory(p,c),true);
  const first={mode:'direct',assignment_id:'a4000000-0000-4000-8000-000000000001',person_id:'a3000000-0000-4000-8000-000000000001',display_name:'Synthetic 1',assigned_at:'2026-01-01T12:00:00Z'};
  const second={...first,assignment_id:'a4000000-0000-4000-8000-000000000002',person_id:'a3000000-0000-4000-8000-000000000002',display_name:'Synthetic 2'};
  assert.equal(canLinkAccessory({...p,custody:[first,second]},c),true);
  assert.equal(canLinkAccessory({...p,custody:[first,first]},c),false);
  assert.equal(canLinkAccessory(fixture(parentId,'phone'),c),false);
  assert.equal(canLinkAccessory(p,fixture(childId,'battery','repair')),false);
  assert.equal(canLinkAccessory(fixture(parentId,'scanner','lost'),c),false);
  assert.equal(canLinkAccessory({...p,links_more:true},c),false);
  assert.equal(canLinkAccessory(p,{...c,links:[{direction:'parent'}]}),false);
  assert.equal(canLinkAccessory(p,{...c,links_more:true}),false);
  assert.equal(canLinkAccessory(p,{...c,custody:[{mode:'direct'}]}),false);
  assert.equal(canLinkAccessory(p,fixture(parentId,'battery')),false);
  assert.equal(canLinkAccessory({asset:{category_code:'scanner'}},c),false);
});
test('unlink uses the same expected relationship from the parent or accessory detail',()=>{
  const {unlinkChoice,buildLinkRequest}=require('../assets/inventory-workspace.js');
  const p='a1000000-0000-4000-8000-000000000001',c='a2000000-0000-4000-8000-000000000001',l='a3000000-0000-4000-8000-000000000001',req='a4000000-0000-4000-8000-000000000001';
  const parentView={asset:{id:p},links:[{id:c,link_id:l,direction:'child'}]};
  const childView={asset:{id:c},links:[{id:p,link_id:l,direction:'parent'}]};
  for(const view of [parentView,childView]){
    const choice=unlinkChoice(view,l);
    assert.equal(choice.parentId,p);assert.equal(choice.childId,c);assert.equal(choice.linkId,l);
    const request=buildLinkRequest('unlink',choice.parentId,choice.linkId,req);
    assert.deepEqual(request,{requestId:req,action:'unlink',subjectId:p,relatedId:l});
    assert.ok(Object.isFrozen(request));
  }
  assert.equal(unlinkChoice(parentView,c),null);
  assert.equal(unlinkChoice({...parentView,links:[...parentView.links,...parentView.links]},l),null);
  assert.throws(()=>buildLinkRequest('link',p,p,req));
  assert.throws(()=>buildLinkRequest('assign',p,c,req));
  assert.throws(()=>buildLinkRequest('unlink',p,'not-a-uuid',req));
  assert.deepEqual(buildLinkRequest('link',p,c,req),{requestId:req,action:'link',subjectId:p,relatedId:c});
});
test('link history rejects unrelated or ambiguous rows and preserves closed intervals',()=>{
  const {normalizeLinkHistory}=require('../assets/inventory-workspace.js');
  const p='a1000000-0000-4000-8000-000000000001',c='a2000000-0000-4000-8000-000000000001',l='a3000000-0000-4000-8000-000000000001';
  const row={id:l,parent_asset_id:p,child_asset_id:c,parent:{id:p},child:{id:c,serial_number:'0001'},linked_at:'2026-01-01T12:00:00Z',unlinked_at:'2026-01-02T12:00:00Z'};
  const page={rows:[row],more:false};
  assert.equal(normalizeLinkHistory(page,p),page);
  assert.equal(normalizeLinkHistory(page,c),page);
  assert.throws(()=>normalizeLinkHistory(page,l));
  assert.throws(()=>normalizeLinkHistory({...page,rows:[{...row,child:null}]},p));
  assert.throws(()=>normalizeLinkHistory({...page,rows:[{...row,unlinked_at:'2025-01-01T00:00:00Z'}]},p));
  assert.throws(()=>normalizeLinkHistory({...page,rows:[row,row]},p));
  assert.throws(()=>normalizeLinkHistory({...page,more:true},p));
});

test('identifier fields are category-specific and preserve complete textual digits',()=>{
  const {identifierKinds,buildIdentifierFields}=require('../assets/inventory-workspace.js');
  for(const category of ['scanner','phone','tablet'])assert.deepEqual(identifierKinds(category),['imei1','imei2','part_number','notes']);
  assert.deepEqual(identifierKinds('sim'),['iccid','chip_code','phone_number','part_number','notes']);
  assert.deepEqual(identifierKinds('computer'),['notes']);
  for(const category of ['charger','battery','printer','accessory'])assert.deepEqual(identifierKinds(category),['part_number','notes']);
  assert.deepEqual(buildIdentifierFields('sim',[],{iccid:' 00000000000000000001 ',phone_number:'+520000000000',part_number:''}),
    {iccid:'00000000000000000001',phone_number:'+520000000000'});
  assert.deepEqual(buildIdentifierFields('scanner',[],{imei1:'000000000000001'}),{imei1:'000000000000001'});
  assert.deepEqual(buildIdentifierFields('computer',[],{notes:'  Equipo dañado\npantalla  '}),{notes:'Equipo dañado pantalla'});
  assert.deepEqual(buildIdentifierFields('computer',[],{notes:'x'.repeat(500)}),{notes:'x'.repeat(500)});
  assert.throws(()=>buildIdentifierFields('phone',[],{iccid:'00000000000000000001'}));
  assert.throws(()=>buildIdentifierFields('sim',[],{imei1:'000000000000001'}));
  assert.throws(()=>buildIdentifierFields('computer',[],{pin:'1234'}));
  assert.throws(()=>buildIdentifierFields('computer',[],{part_number:'Synthetic'}));
  assert.deepEqual(buildIdentifierFields('phone',[],{notes:'Synthetic'}),{notes:'Synthetic'});
  assert.throws(()=>buildIdentifierFields('computer',[],{notes:'x'.repeat(501)}));
  assert.throws(()=>buildIdentifierFields('phone',[],{imei1:123456789012345}));
  assert.throws(()=>buildIdentifierFields('phone',[],{imei1:'1234'}));
  assert.throws(()=>buildIdentifierFields('sim',[],{iccid:'1'.repeat(23)}));
  assert.throws(()=>buildIdentifierFields('sim',[],{phone_number:'52 123 456'}));
});
test('identifier patch sends only changes, supports explicit clear and atomic slot swap',()=>{
  const {buildIdentifierFields}=require('../assets/inventory-workspace.js');
  const old=[{kind:'imei1',value:'000000000000001'},{kind:'imei2',value:'000000000000002'},{kind:'part_number',value:'DEMO-1'}];
  assert.deepEqual(buildIdentifierFields('phone',old,{imei1:'000000000000001',part_number:'DEMO-2'}),{part_number:'DEMO-2'});
  assert.deepEqual(buildIdentifierFields('phone',old,{imei2:''}),{imei2:null});
  assert.deepEqual(buildIdentifierFields('phone',old,{imei1:'000000000000002',imei2:'000000000000001'}),
    {imei1:'000000000000002',imei2:'000000000000001'});
  assert.throws(()=>buildIdentifierFields('phone',old,{imei1:'000000000000002'}),/distintos/);
  assert.throws(()=>buildIdentifierFields('phone',old,{imei1:'000000000000001'}),/No hay cambios/);
  assert.ok(Object.isFrozen(buildIdentifierFields('phone',old,{imei2:''})));
});
test('identifier editor fails closed on inconsistent or unexpected initial identifiers',()=>{
  const {normalizeIdentifierValues}=require('../assets/inventory-workspace.js');
  assert.deepEqual(normalizeIdentifierValues('sim',[{kind:'iccid',value:'00000000000000000001'}]),{iccid:'00000000000000000001'});
  assert.deepEqual(normalizeIdentifierValues('computer',[{kind:'notes',value:'Equipo dañado'}]),{notes:'Equipo dañado'});
  assert.throws(()=>normalizeIdentifierValues('computer',[{kind:'part_number',value:'Synthetic'}]));
  assert.deepEqual(normalizeIdentifierValues('phone',[{kind:'notes',value:'Synthetic'}]),{notes:'Synthetic'});
  assert.throws(()=>normalizeIdentifierValues('sim',[{kind:'iccid',value:'00000000000000000001'},{kind:'iccid',value:'00000000000000000002'}]));
  assert.throws(()=>normalizeIdentifierValues('sim',[{kind:'imei1',value:'000000000000001'}]));
  assert.throws(()=>normalizeIdentifierValues('sim',[{kind:'iccid',value:123}]));
  assert.throws(()=>normalizeIdentifierValues('sim',[{kind:'phone_number',value:'Invalid'}]));
  assert.throws(()=>normalizeIdentifierValues('sim',null));
});

test('catalog administration routes are admin-only and records use immutable category and UUIDs',()=>{
  const {contextKey,buildRecordFields}=require('../assets/inventory-workspace.js');
  assert.ok(contextKey(user('admin','it'),'catalogs'));
  assert.ok(contextKey(user('admin','general',true),'catalogs'));
  assert.equal(contextKey(user('member','it'),'catalogs'),null);
  assert.equal(contextKey(user('admin','hr'),'catalogs'),null);
  assert.deepEqual(buildRecordFields('location',null,{name:'  Synthetic location  '}),{name:'Synthetic location'});
  assert.throws(()=>buildRecordFields('location',{name:'Synthetic location'},{active:'false'}));
  assert.deepEqual(buildRecordFields('product',null,{category_code:'accessory',label:'Synthetic',part_number:'0001'}),{category_code:'accessory',label:'Synthetic',part_number:'0001'});
  assert.deepEqual(buildRecordFields('product',{category_code:'accessory',label:'Synthetic',part_number:'0001'},{part_number:''}),{part_number:null});
  assert.throws(()=>buildRecordFields('product',{category_code:'accessory'},{category_code:'battery'}));
  assert.throws(()=>buildRecordFields('product',null,{category_code:'accessory',label:'Synthetic',quantity:'3'}));
});
test('asset creation allows an initial location; existing location changes require the separate flow',()=>{
  const {buildRecordFields,locationOptions}=require('../assets/inventory-workspace.js');
  const id='a1000000-0000-4000-8000-000000000001',other='a2000000-0000-4000-8000-000000000002';
  const loc={id,name:'Synthetic',active:true},original={location_id:id,location_name:'Synthetic',brand:'A'};
  assert.deepEqual(buildRecordFields('asset',original,{brand:'B'}),{brand:'B'});
  assert.throws(()=>buildRecordFields('asset',original,{location_id:other}));
  assert.throws(()=>buildRecordFields('asset',original,{location_id:''}));
  assert.deepEqual(buildRecordFields('asset',null,{category_code:'scanner',operational_state:'unknown',location_id:other}),{category_code:'scanner',operational_state:'unknown',location_id:other});
  assert.throws(()=>buildRecordFields('asset',null,{category_code:'battery',operational_state:'unknown',asset_tag:'ACC-000001'}),/otra categoría/);
  assert.throws(()=>buildRecordFields('asset',null,{category_code:'computer',operational_state:'unknown',asset_tag:'CAR-000001'}),/otra categoría/);
  assert.deepEqual(buildRecordFields('asset',null,{category_code:'accessory',operational_state:'unknown',asset_tag:'ACC-000001'}),{category_code:'accessory',operational_state:'unknown',asset_tag:'ACC-000001'});
  assert.throws(()=>buildRecordFields('asset',original,{location_id:'Synthetic'}));
  assert.deepEqual(locationOptions([loc],original),[['','Sin ubicación registrada'],[id,'Synthetic · a1000000']]);
  assert.equal(locationOptions([],original)[1][0],id);
  assert.throws(()=>locationOptions([loc,loc],null));
  assert.throws(()=>locationOptions([{...loc,active:false}],null));
  assert.throws(()=>locationOptions([],{}));
});
test('catalog pages reject duplicate IDs and malformed or truncated records',()=>{
  const {normalizeReferencePage}=require('../assets/inventory-workspace.js');
  const id='a1000000-0000-4000-8000-000000000001',r={id,name:'Synthetic',active:true,revision:1};
  const p={rows:[r],more:false};
  assert.deepEqual(normalizeReferencePage('location',p),p);
  assert.throws(()=>normalizeReferencePage('location',{rows:[r,r],more:false}));
  assert.throws(()=>normalizeReferencePage('location',{...p,more:true}));
  assert.throws(()=>normalizeReferencePage('product',p));
  assert.throws(()=>normalizeReferencePage('location',{rows:[{...r,revision:0}],more:false}));
});

test('catalog delete requests bind entity, revision and immutable request UUID',()=>{
  const {buildCatalogDeleteRequest}=require('../assets/inventory-workspace.js');
  const id='a1000000-0000-4000-8000-000000000001',req='a2000000-0000-4000-8000-000000000002',row={id,revision:2};
  assert.deepEqual(buildCatalogDeleteRequest('product',row,req),{requestId:req,entity:'product',id,expected:2});
  assert.ok(Object.isFrozen(buildCatalogDeleteRequest('location',row,req)));
  for(const [entity,r,q] of [['asset',row,req],['product',{id,revision:0},req],['product',row,'bad'],['product',{id:'bad',revision:1},req]])
    assert.throws(()=>buildCatalogDeleteRequest(entity,r,q));
});

test('stock route and movement permissions preserve the admin/member split',()=>{
  const {contextKey,buildStockMovement,buildStockCreate}=require('../assets/inventory-workspace.js');
  const id='a1000000-0000-4000-8000-000000000001',req='a2000000-0000-4000-8000-000000000002';
  assert.ok(contextKey(user('member','it'),'stock'));
  assert.ok(contextKey(user('admin','general',true),'stock'));
  assert.equal(contextKey(user('admin','hr'),'stock'),null);
  assert.deepEqual(buildStockMovement(id,'receipt','3',0,false,req),{id,reason:'receipt',delta:3,requestId:req});
  assert.deepEqual(buildStockMovement(id,'issue','2',3,false,req),{id,reason:'issue',delta:-2,requestId:req});
  assert.deepEqual(buildStockMovement(id,'adjustment','-2',3,true,req),{id,reason:'adjustment',delta:-2,requestId:req});
  assert.throws(()=>buildStockMovement(id,'adjustment','2',3,false,req));
  for(const v of ['0','-1','+1','1.0','1e2','NaN','2147483648'])assert.throws(()=>buildStockMovement(id,'receipt',v,0,false,req));
  assert.throws(()=>buildStockMovement(id,'receipt','1',2147483647,false,req));
  assert.throws(()=>buildStockMovement(id,'issue','4',3,false,req));
  assert.ok(Object.isFrozen(buildStockCreate(id,req,id,req)));
  assert.throws(()=>buildStockCreate('',req,id,req));
});
test('stock read validation rejects malformed, duplicated and inconsistent quantities',()=>{
  const {normalizeStockPage,normalizeStockDetail,productOptions}=require('../assets/inventory-workspace.js');
  const id='a1000000-0000-4000-8000-000000000001',product='a2000000-0000-4000-8000-000000000002',
    loc='a3000000-0000-4000-8000-000000000003',mid='a4000000-0000-4000-8000-000000000004';
  const stock={id,product_id:product,location_id:loc,quantity:5,product_label:'Synthetic',location_name:'Synthetic',
    category_code:'accessory',category_label:'Accessory',part_number:'0001',product_active:true,location_active:true};
  const movement={id:mid,stock_id:id,delta:2,quantity_before:3,quantity_after:5,reason:'receipt',occurred_at:'2026-01-01T00:00:00Z'};
  const page={rows:[stock],more:false},detail={stock,rows:[movement],more:false};
  assert.deepEqual(normalizeStockPage(page),page);
  assert.deepEqual(normalizeStockDetail(detail,id),detail);
  assert.throws(()=>normalizeStockPage({...page,rows:[stock,stock]}));
  assert.throws(()=>normalizeStockPage({...page,rows:[{...stock,quantity:-1}]}));
  assert.throws(()=>normalizeStockDetail({...detail,rows:[{...movement,quantity_before:4}]},id));
  assert.throws(()=>normalizeStockDetail({...detail,rows:[{...movement,stock_id:loc}]},id));
  assert.throws(()=>normalizeStockDetail({...detail,rows:[movement,movement]},id));
  assert.throws(()=>normalizeStockDetail({...detail,more:true},id));
  const p={id:product,label:'Synthetic',category_code:'accessory',part_number:'0001',active:true};
  assert.equal(productOptions([p])[1][0],product);
  assert.throws(()=>productOptions([p,p]));
  assert.throws(()=>productOptions([{...p,active:false}]));
});

test('location filters distinguish all, unlocated and exact UUIDs, including inactive or duplicate names',()=>{
  const {decodeLocationFilter,locationFilterChoices}=require('../assets/inventory-workspace.js');
  const a='a1000000-0000-4000-8000-000000000001',b='a1000000-0000-4000-8000-000000000002';
  assert.deepEqual(decodeLocationFilter('',true),{locationId:null,unlocated:false});
  assert.deepEqual(decodeLocationFilter('unlocated',true),{locationId:null,unlocated:true});
  assert.deepEqual(decodeLocationFilter(a,false),{locationId:a,unlocated:false});
  assert.throws(()=>decodeLocationFilter('unlocated',false));
  assert.throws(()=>decodeLocationFilter('Warehouse',true));
  const rows=[{id:a,name:'Synthetic',active:true},{id:b,name:'Synthetic',active:false}];
  const c=locationFilterChoices(rows,true);
  assert.deepEqual(c.map(x=>x[0]),['','unlocated',a,b]);
  assert.notEqual(c[2][1],c[3][1]);assert.match(c[3][1],/Inactiva/);
  assert.deepEqual(locationFilterChoices(rows,false).map(x=>x[0]),['',a,b]);
  assert.throws(()=>locationFilterChoices([rows[0],rows[0]],true));
  assert.throws(()=>locationFilterChoices([{...rows[0],active:null}],false));
});
test('location-filtered pages verify rows match exact requested location and validate unlocated state',()=>{
  const {normalizeAssetPage,normalizeStockPage}=require('../assets/inventory-workspace.js');
  const id='94000000-0000-4000-8000-000000000001',loc='94000000-0000-4000-8000-000000000002',other='94000000-0000-4000-8000-000000000003';
  const a={id,category_label:'Synthetic',operational_state:'operational',location_id:loc,location_name:'Synthetic',location_active:false};
  const page={rows:[a],categories:[],more:false};
  assert.deepEqual(normalizeAssetPage(page,{locationId:loc,unlocated:false}),page);
  assert.throws(()=>normalizeAssetPage(page,{locationId:other,unlocated:false}));
  assert.throws(()=>normalizeAssetPage(page,{locationId:null,unlocated:true}));
  const empty={...page,rows:[{...a,location_id:null,location_name:null,location_active:null}]};
  assert.equal(normalizeAssetPage(empty,{locationId:null,unlocated:true}),empty);
  assert.throws(()=>normalizeAssetPage({...page,rows:[{...a,location_name:null}]}));
  const stock={id,product_id:other,location_id:loc,quantity:0,product_label:'Synthetic',location_name:'Synthetic',
    category_code:'accessory',category_label:'Accessory',part_number:null,product_active:true,location_active:false};
  assert.deepEqual(normalizeStockPage({rows:[stock],more:false},loc),{rows:[stock],more:false});
  assert.throws(()=>normalizeStockPage({rows:[stock],more:false},other));
});

test('retirement requires an authorized administrator, complete free custody, permitted state and physical verification',()=>{
  const {retirementEligible,buildRetirementRequest,normalizeRetirement,buildRecordFields}=require('../assets/inventory-workspace.js');
  const id='94000000-0000-4000-8000-000000000001',req='94000000-0000-4000-8000-000000000002';
  const data={asset:{id,revision:4,operational_state:'repair'},custody:[],links:[],links_more:false,retirement:null};
  assert.equal(retirementEligible(data,true),true);
  assert.equal(retirementEligible({...data,asset:{...data.asset,operational_state:'damaged'}},true),true);
  assert.equal(retirementEligible({...data,asset:{...data.asset,operational_state:'return_to_puebla'}},true),true);
  for(const denied of [{...data,custody:[{}]},{...data,links:[{}]},{...data,links_more:true},{...data,links_more:undefined},
    {...data,retirement:undefined},{...data,asset:{...data.asset,operational_state:'lost'}},{...data,asset:{...data.asset,operational_state:'retired'}}])
    assert.equal(retirementEligible(denied,true),false);
  assert.equal(retirementEligible(data,false),false);
  assert.throws(()=>buildRetirementRequest(data,true,'obsolete',false,req));
  assert.throws(()=>buildRetirementRequest(data,true,'other',true,req));
  const request=buildRetirementRequest(data,true,'irreparable',true,req);
  assert.deepEqual(request,{requestId:req,id,expected:4,reason:'irreparable'});assert.ok(Object.isFrozen(request));
  const asset={...data.asset,operational_state:'retired',revision:5};
  const retirement={request_id:req,reason:'irreparable',previous_state:'repair',previous_revision:4,new_revision:5,occurred_at:'2026-12-17T00:00:00Z'};
  assert.deepEqual(normalizeRetirement(retirement,asset),retirement);
  assert.deepEqual(normalizeRetirement({...retirement,previous_state:'damaged'},asset),{...retirement,previous_state:'damaged'});
  assert.deepEqual(normalizeRetirement({...retirement,previous_state:'return_to_puebla'},asset),{...retirement,previous_state:'return_to_puebla'});
  assert.equal(normalizeRetirement(null,asset),null);
  assert.throws(()=>normalizeRetirement(retirement,data.asset));
  assert.throws(()=>normalizeRetirement({...retirement,previous_state:'lost'},asset));
  assert.throws(()=>normalizeRetirement({...retirement,new_revision:6},asset));
  assert.throws(()=>buildRecordFields('asset',asset,{brand:'Synthetic'}));
});

test('location changes require a verified eligible asset, distinct UUIDs, active destination and correct reason',()=>{
  const {transferEligible,buildTransferRequest}=require('../assets/inventory-workspace.js');
  const a='94000000-0000-4000-8000-000000000001',b='94000000-0000-4000-8000-000000000002',id='94000000-0000-4000-8000-000000000003',req='94000000-0000-4000-8000-000000000004';
  const data={asset:{id,revision:4,location_id:a,location_name:'Synthetic origin',operational_state:'operational'},retirement:null,custody:[],links:[],links_more:false};
  const locations=[{id:b,name:'Synthetic destination',active:true}];
  assert.equal(transferEligible(data),true);
  assert.equal(transferEligible({...data,asset:{...data.asset,operational_state:'damaged'}}),true);
  assert.equal(transferEligible({...data,asset:{...data.asset,operational_state:'return_to_puebla'}}),true);
  for(const den of [{...data,custody:[{}]},{...data,links:[{}]},{...data,links_more:true},{...data,retirement:undefined},{...data,asset:{...data.asset,operational_state:'lost'}},{...data,asset:{...data.asset,operational_state:'retired'}}])
    assert.equal(transferEligible(den),false);
  const request=buildTransferRequest(data,locations,b,'relocation',true,req);
  assert.deepEqual(request,{requestId:req,id,expected:4,from:a,to:b,reason:'relocation'});assert.ok(Object.isFrozen(request));
  assert.throws(()=>buildTransferRequest(data,locations,b,'register',true,req));
  assert.throws(()=>buildTransferRequest(data,locations,a,'relocation',true,req));
  assert.throws(()=>buildTransferRequest(data,locations,null,'relocation',true,req));
  assert.throws(()=>buildTransferRequest(data,locations,b,'relocation',false,req));
  assert.throws(()=>buildTransferRequest(data,[{...locations[0],active:false}],b,'relocation',true,req));
  assert.equal(buildTransferRequest(data,locations,null,'correction',true,req).to,null);
  const unknown={...data,asset:{...data.asset,location_id:null,location_name:null}};
  assert.equal(buildTransferRequest(unknown,locations,b,'register',true,req).from,null);
  assert.throws(()=>buildTransferRequest(unknown,locations,null,'correction',true,req));
});
test('location history verifies exact asset, distinct locations, reason, revision order and cursor',()=>{
  const {normalizeTransferHistory}=require('../assets/inventory-workspace.js');
  const id='94000000-0000-4000-8000-000000000001',req='94000000-0000-4000-8000-000000000002',actor='94000000-0000-4000-8000-000000000003';
  const a='94000000-0000-4000-8000-000000000004',b='94000000-0000-4000-8000-000000000005';
  const r={record_id:id,request_id:req,actor_id:actor,previous_revision:2,new_revision:3,occurred_at:'2026-12-18T00:00:00Z',reason:'relocation',from_id:a,to_id:b,from_name:'Synthetic',to_name:'Synthetic'};
  const page={rows:[r],more:false};
  assert.equal(normalizeTransferHistory(page,id,4),page);
  assert.throws(()=>normalizeTransferHistory(page,id,3));
  assert.throws(()=>normalizeTransferHistory(page,a));
  assert.throws(()=>normalizeTransferHistory({...page,rows:[r,r]},id));
  assert.throws(()=>normalizeTransferHistory({...page,rows:[{...r,to_id:a}]},id));
  assert.throws(()=>normalizeTransferHistory({...page,rows:[{...r,from_name:null}]},id));
  assert.throws(()=>normalizeTransferHistory({...page,rows:[{...r,reason:'register'}]},id));
  assert.throws(()=>normalizeTransferHistory({...page,more:true},id));
});

test('linked custody history validates exact scope, positive interval intersection and source identifiers',()=>{
  const {normalizeLinkedCustodyHistory}=require('../assets/inventory-workspace.js');
  const id=n=>'94000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const peer=n=>({id:id(n),category_label:'Synthetic',brand:null,model:null,serial_number:null,asset_tag:null});
  const d=n=>'2026-01-'+String(n).padStart(2,'0')+'T00:00:00+00:00';
  const r={link_id:id(1),assignment_id:id(2),child_asset_id:id(3),parent_asset_id:id(4),person_id:id(5),
    child:peer(3),parent:peer(4),display_name:'Synthetic',linked_at:d(1),unlinked_at:d(4),
    assigned_at:d(2),returned_at:d(5),started_at:d(2),ended_at:d(4)};
  const page={rows:[r],more:false},scope={assetId:id(3)},check=row=>normalizeLinkedCustodyHistory({rows:[row],more:false},scope);
  assert.equal(normalizeLinkedCustodyHistory(page,scope),page);
  assert.equal(normalizeLinkedCustodyHistory(page,{personId:id(5)}),page);
  for(const invalid of [{},{assetId:id(4)},{personId:id(6)},{...scope,personId:id(5)}])
    assert.throws(()=>normalizeLinkedCustodyHistory(page,invalid));
  for(const invalid of [{...r,started_at:d(1)},{...r,ended_at:d(5)},{...r,ended_at:null},
    {...r,unlinked_at:d(2),ended_at:d(2)},{...r,child:peer(4)},{...r,assignment_id:'bad'}])
    assert.throws(()=>check(invalid));
  assert.throws(()=>normalizeLinkedCustodyHistory({rows:[r,r],more:false},scope));
  assert.throws(()=>normalizeLinkedCustodyHistory({...page,more:true},scope));
  assert.doesNotThrow(()=>check({...r,unlinked_at:null,returned_at:d(5),ended_at:d(5)}));
  assert.doesNotThrow(()=>check({...r,unlinked_at:null,returned_at:null,ended_at:null}));
  assert.doesNotThrow(()=>check({...r,assigned_at:'2026-01-02T00:00:00.000001+00:00',
    started_at:'2026-01-02T00:00:00.000001+00:00',unlinked_at:'2026-01-02T00:00:00.000002+00:00',
    ended_at:'2026-01-02T00:00:00.000002+00:00'}));
  const later={...r,link_id:id(7),linked_at:d(3),started_at:d(3)};
  assert.doesNotThrow(()=>normalizeLinkedCustodyHistory({rows:[later,r],more:false},scope));
  assert.throws(()=>normalizeLinkedCustodyHistory({rows:[r,later],more:false},scope));
});

test('responsiva preparation is scoped to one direct assignment, event and supported format; never signed',()=>{
  const {normalizeResponsivaEvents,buildResponsivaDraft}=require('../assets/inventory-workspace.js');
  const id=n=>'94000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const expected={assignmentId:id(1),assetId:id(2),personId:id(3)},time='2026-12-18T00:00:00.123456+00:00';
  const event={movement_request_id:id(4),direction:'assign',event_at:time,draft:null};
  const data={assignment_id:id(1),asset_id:id(2),person_id:id(3),template_family:'scanner',events:[event]};
  assert.equal(normalizeResponsivaEvents(data,expected),data);
  assert.deepEqual(buildResponsivaDraft(data,expected,id(4),id(5),true),{requestId:id(5),assignmentId:id(1),movementId:id(4)});
  assert.throws(()=>buildResponsivaDraft(data,expected,id(4),id(5),false));
  assert.throws(()=>buildResponsivaDraft(data,expected,id(6),id(5),true));
  for(const wrong of [{...expected,assignmentId:id(7)},{...expected,assetId:id(7)},{...expected,personId:id(7)}])
    assert.throws(()=>normalizeResponsivaEvents(data,wrong));
  for(const invalid of [{...data,template_family:'tablet'},{...data,template_family:null},{...data,events:[event,event]},
    {...data,events:[{...event,event_at:'invalid'}]},{...data,events:[{...event,direction:'link'}]}])
    assert.throws(()=>normalizeResponsivaEvents(invalid,expected));
  const draft={request_id:id(5),movement_request_id:id(4),assignment_id:id(1),direction:'assign',template_family:'scanner',event_at:time,created_at:time,status:'draft'};
  const prepared={...data,events:[{...event,draft}]};
  assert.equal(normalizeResponsivaEvents(prepared,expected),prepared);
  assert.throws(()=>buildResponsivaDraft(prepared,expected,id(4),id(6),true));
  for(const d of [{...draft,status:'signed'},{...draft,template_family:'phone'},{...draft,direction:'return'},
    {...draft,event_at:'2026-12-18T00:00:00.123455+00:00'},{...draft,movement_request_id:id(8)}])
    assert.throws(()=>normalizeResponsivaEvents({...data,events:[{...event,draft:d}]},expected));
  assert.equal(normalizeResponsivaEvents({...data,template_family:null,events:[]},expected).events.length,0);
});

test('signed PDF references accept only a verified scope, approved library, UUID and manual attestation',()=>{
  const {normalizeResponsivaReference,buildResponsivaReference}=require('../assets/inventory-workspace.js');
  const id=n=>'95000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const scope={assignmentId:id(1),movementId:id(2),draftId:id(3)};
  const source={web_id:id(4),library_id:id(5)};
  const data={assignment_id:id(1),movement_request_id:id(2),draft_request_id:id(3),reference:null,changes:[],sources:[source]};
  assert.equal(normalizeResponsivaReference(data,scope),data);
  assert.deepEqual(buildResponsivaReference(data,scope,0,id(6),id(7),true),
    {requestId:id(7),assignmentId:id(1),movementId:id(2),draftId:id(3),webId:id(4),libraryId:id(5),fileId:id(6),confirmed:true});
  for(const args of [[1,id(6),id(7),true],[-1,id(6),id(7),true],[0,'https://example.invalid/shared',id(7),true],
    [0,'00000000-0000-0000-0000-000000000000',id(7),true],[0,id(6),id(7),false]])
    assert.throws(()=>buildResponsivaReference(data,scope,...args));
  assert.throws(()=>normalizeResponsivaReference(data,{...scope,draftId:id(9)}));
  assert.throws(()=>normalizeResponsivaReference({...data,sources:[source,source]},scope));
  assert.throws(()=>buildResponsivaReference({...data,sources:[]},scope,0,id(6),id(7),true));
  const reference={request_id:id(7),draft_request_id:id(3),web_id:id(4),library_id:id(5),file_id:id(6),
    recorded_by:id(8),recorded_at:'2026-12-18T00:00:00.123456+00:00'};
  assert.doesNotThrow(()=>normalizeResponsivaReference({...data,sources:[],reference},scope));
  assert.throws(()=>normalizeResponsivaReference({...data,reference:{...reference,draft_request_id:id(9)}},scope));
  assert.throws(()=>buildResponsivaReference({...data,reference},scope,0,id(9),id(10),true));
});

test('responsiva reference history is a linear typed chain, with stale revision, void and restore controls',()=>{
  const {normalizeResponsivaReference,responsivaReferenceState,buildResponsivaChange}=require('../assets/inventory-workspace.js');
  const id=n=>'96000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const scope={assignmentId:id(1),movementId:id(2),draftId:id(3)};
  const source={web_id:id(4),library_id:id(5)},time='2026-12-18T00:00:00.123456+00:00';
  const reference={request_id:id(6),draft_request_id:id(3),...source,file_id:id(7),recorded_by:id(8),recorded_at:time};
  const base={assignment_id:id(1),movement_request_id:id(2),draft_request_id:id(3),reference,sources:[source],changes:[]};
  const correction={request_id:id(9),reference_id:id(6),previous_request_id:id(6),revision:1,action:'correct',reason:'wrong_file',
    ...source,file_id:id(10),recorded_by:id(8),recorded_at:time};
  const annul={...correction,request_id:id(11),previous_request_id:id(9),revision:2,action:'void',reason:'review_failed',web_id:null,library_id:null,file_id:null};
  const restore={...correction,request_id:id(12),previous_request_id:id(11),revision:3,action:'restore'};
  assert.deepEqual(buildResponsivaChange(base,scope,'correct','wrong_file',0,id(10),id(9),true),
    {requestId:id(9),assignmentId:id(1),movementId:id(2),draftId:id(3),expectedId:id(6),action:'correct',reason:'wrong_file',
      webId:id(4),libraryId:id(5),fileId:id(10),confirmed:true});
  const voided={...base,changes:[correction,annul]};
  assert.deepEqual(responsivaReferenceState(voided,scope),{head:annul,active:false,revision:2});
  assert.equal(buildResponsivaChange(voided,scope,'restore','review_failed',0,id(10),id(12),true).expectedId,id(11));
  assert.equal(buildResponsivaChange({...base,changes:[correction]},scope,'void','review_failed',null,null,id(11),true).fileId,null);
  assert.deepEqual(responsivaReferenceState({...base,changes:[correction,annul,restore]},scope),{head:restore,active:true,revision:3});
  for(const wrong of [[{...correction,previous_request_id:id(99)}],[{...correction,revision:2}],
    [{...correction,file_id:id(7)}],[correction,{...annul,file_id:id(10)}],[correction,{...annul,reason:'arbitrary'}],
    [correction,{...annul,request_id:id(9)}],[{...restore,previous_request_id:id(6),revision:1}]])
    assert.throws(()=>normalizeResponsivaReference({...base,changes:wrong},scope));
  for(const args of [['correct','wrong_file',0,id(7),id(9),true],['restore','review_failed',0,id(10),id(12),true],
    ['void','wrong_file',0,id(10),id(11),true],['void','unknown',null,null,id(11),true],['void','wrong_file',null,null,id(6),true],
    ['void','wrong_file',null,null,id(11),false]])
    assert.throws(()=>buildResponsivaChange(base,scope,...args));
  assert.throws(()=>buildResponsivaChange(voided,scope,'void','review_failed',null,null,id(12),true));
  assert.throws(()=>buildResponsivaChange(voided,scope,'correct','wrong_file',0,id(12),id(13),true));
});

test('inventory maintenance task associations validate asset scope, visible page, active link and explicit confirmation',()=>{
  const {normalizeAssetTaskHistory,normalizeTaskCandidates,buildTaskLinkRequest}=require('../assets/inventory-workspace.js');
  const id=n=>'97000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const a=id(1),time='2026-12-18T00:00:00.123456+00:00';
  const candidate={id:id(2),title:'Synthetic maintenance',status:'doing'};
  const candidates={asset_id:a,after:null,rows:[candidate],more:false};
  assert.equal(normalizeTaskCandidates(candidates,a,null),candidates);
  assert.deepEqual(buildTaskLinkRequest(a,'link',candidates,id(2),id(3),true),
    {requestId:id(3),assetId:a,taskId:id(2),action:'link',linkId:null});
  assert.throws(()=>normalizeTaskCandidates(candidates,id(4),null));
  assert.throws(()=>normalizeTaskCandidates({...candidates,rows:[candidate,candidate]},a,null));
  assert.throws(()=>normalizeTaskCandidates({...candidates,rows:[{...candidate,status:'unknown'}]},a,null));
  assert.throws(()=>normalizeTaskCandidates({...candidates,after:id(2)},a,id(2)));
  assert.throws(()=>buildTaskLinkRequest(a,'link',candidates,id(4),id(3),true));
  assert.throws(()=>buildTaskLinkRequest(a,'link',candidates,id(2),id(3),false));
  const link={link_id:id(3),asset_id:a,task_id:id(2),title:candidate.title,status:'doing',linked_at:time,linked_by:id(5),
    unlinked_at:null,unlinked_by:null,unlink_request_id:null};
  const page={asset_id:a,offset:0,rows:[link],more:false};
  assert.equal(normalizeAssetTaskHistory(page,a,0),page);
  assert.deepEqual(buildTaskLinkRequest(a,'unlink',page,id(3),id(6),true),
    {requestId:id(6),assetId:a,taskId:id(2),action:'unlink',linkId:id(3)});
  const closed={...link,unlinked_at:time,unlinked_by:id(5),unlink_request_id:id(6)};
  assert.equal(normalizeAssetTaskHistory({...page,rows:[closed]},a,0).rows[0],closed);
  assert.throws(()=>buildTaskLinkRequest(a,'unlink',{...page,rows:[closed]},id(3),id(7),true));
  for(const bad of [{...link,asset_id:id(4)},{...link,linked_at:'bad'},{...link,unlink_request_id:id(6)},
    {...closed,unlinked_by:null},{...closed,unlinked_at:'2026-12-18T00:00:00.123455+00:00'}])
    assert.throws(()=>normalizeAssetTaskHistory({...page,rows:[bad]},a,0));
  assert.throws(()=>normalizeAssetTaskHistory({...page,rows:[{...link,link_id:id(7)},link]},a,0));
  assert.throws(()=>normalizeAssetTaskHistory(page,a,25));
});

test('task-side assets validate exact task, pagination, minimal projection and navigation scope',()=>{
  const {normalizeTaskAssetHistory,taskNavigationAssetId,contextKey}=require('../assets/inventory-workspace.js');
  const id=n=>'98000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const task=id(1),time='2026-12-18T00:00:00.123456+00:00';
  const r={link_id:id(2),task_id:task,asset_id:id(3),category_code:'computer',category_label:'Computadora',
    brand:'Synthetic',model:null,asset_tag:'Synthetic',operational_state:'repair',linked_at:time,unlinked_at:null};
  const page={task_id:task,offset:0,rows:[r],more:false};
  assert.equal(normalizeTaskAssetHistory(page,task,0),page);
  assert.equal(taskNavigationAssetId(page,task,0,id(2),id(3)),id(3));
  assert.throws(()=>taskNavigationAssetId(page,task,0,id(2),id(4)));
  assert.throws(()=>taskNavigationAssetId(page,task,0,id(4),id(3)));
  assert.throws(()=>normalizeTaskAssetHistory(page,id(4),0));
  assert.throws(()=>normalizeTaskAssetHistory(page,task,25));
  for(const invalid of [{...r,task_id:id(4)},{...r,serial_number:'not allowed'},{...r,operational_state:'bad'},
    {...r,unlinked_at:'2026-12-18T00:00:00.123455+00:00'},{...r,asset_id:'bad'}])
    assert.throws(()=>normalizeTaskAssetHistory({...page,rows:[invalid]},task,0));
  assert.throws(()=>normalizeTaskAssetHistory({...page,rows:[{...r,link_id:id(4)},r]},task,0));
  const closed={...r,unlinked_at:time};
  assert.equal(normalizeTaskAssetHistory({...page,rows:[closed]},task,0).rows[0],closed);
  const user={id:id(5),role:'member',department:'it',active:true,isSuperAdmin:false};
  assert.ok(contextKey(user,'assets',id(3)));
  assert.notEqual(contextKey(user,'assets',id(3)),contextKey(user,'assets'));
  assert.notEqual(contextKey(user,'assets',id(3)),contextKey(user,'assets',id(4)));
  assert.equal(contextKey(user,'people',id(3)),null);
  assert.equal(contextKey(user,'assets','bad'),null);
  assert.equal(contextKey({...user,department:'hr'},'assets',id(3)),null);
});

test('maintenance work cycles enforce audited link scope, explicit typed start/close and current state',()=>{
  const {normalizeMaintenanceHistory,buildMaintenanceRequest}=require('../assets/inventory-workspace.js');
  const id=n=>'99000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const scope={assetId:id(1),taskId:id(2),linkId:id(3)},time='2026-12-18T00:00:00.123456+00:00';
  const page={asset_id:id(1),task_id:id(2),link_id:id(3),offset:0,asset_state:'repair',task_status:'doing',
    link_active:true,can_start:true,open_cycle_id:null,more:false,rows:[]};
  assert.equal(normalizeMaintenanceHistory(page,scope,0),page);
  assert.deepEqual(buildMaintenanceRequest(page,scope,'start',null,'corrective',null,id(4),true),
    {requestId:id(4),assetId:id(1),taskId:id(2),linkId:id(3),action:'start',cycleId:null,kind:'corrective',outcome:null,confirmed:true});
  for(const invalid of [{...page,link_active:false},{...page,asset_state:'retired'},{...page,task_status:'done'},
    {...page,open_cycle_id:id(4)},{...page,task_id:id(9)}])assert.throws(()=>normalizeMaintenanceHistory(invalid,scope,0));
  assert.throws(()=>buildMaintenanceRequest(page,scope,'start',null,'unknown',null,id(4),true));
  assert.throws(()=>buildMaintenanceRequest({...page,can_start:false},scope,'start',null,'corrective',null,id(4),true));
  assert.throws(()=>buildMaintenanceRequest(page,scope,'start',null,'corrective',null,id(4),false));
  const r={cycle_id:id(4),link_id:id(3),kind:'corrective',started_by:id(5),started_at:time,close_request_id:null,outcome:null,closed_by:null,closed_at:null};
  const open={...page,can_start:false,open_cycle_id:id(4),rows:[r]};
  assert.equal(normalizeMaintenanceHistory(open,scope,0),open);
  assert.deepEqual(buildMaintenanceRequest({...open,link_active:false,task_status:'done'},scope,'close',id(4),null,'not_resolved',id(6),true),
    {requestId:id(6),assetId:id(1),taskId:id(2),linkId:id(3),action:'close',cycleId:id(4),kind:null,outcome:'not_resolved',confirmed:true});
  assert.throws(()=>buildMaintenanceRequest(open,scope,'close',id(9),null,'cancelled',id(6),true));
  const closed={...r,close_request_id:id(6),outcome:'work_completed',closed_by:id(5),closed_at:time};
  assert.equal(normalizeMaintenanceHistory({...page,rows:[closed]},scope,0).rows[0],closed);
  for(const invalid of [{...r,outcome:'cancelled'},{...r,link_id:id(9)},{...r,kind:'bad'},{...r,extra:'unexpected'},
    {...closed,closed_at:'2026-12-18T00:00:00.123455+00:00'}])assert.throws(()=>normalizeMaintenanceHistory({...open,rows:[invalid]},scope,0));
  assert.throws(()=>buildMaintenanceRequest({...page,rows:[closed]},scope,'close',id(4),null,'cancelled',id(7),true));
});

test('private maintenance queue classifies open work at a calendar date, validates counts and scope',()=>{
  const {normalizeMaintenanceAlerts,maintenanceAttention,localCalendarDate}=require('../assets/inventory-workspace.js');
  const id=n=>'9a000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const date='2026-12-18',time='2026-12-18T00:00:00.123456+00:00';
  const base={cycle_id:id(1),link_id:id(2),asset_id:id(3),task_id:id(4),kind:'diagnostic',started_at:time,category_label:'Computadora',
    asset_tag:null,asset_state:'repair',task_title:'Synthetic',task_status:'doing',due_date:'2026-12-17',link_active:true,attention:'overdue'};
  const review={...base,cycle_id:id(5),link_id:id(6),task_status:'done',attention:'review'};
  const open={...base,cycle_id:id(7),link_id:id(8),due_date:date,attention:'open'};
  const page={as_of:date,filter:'all',offset:0,counts:{review:1,overdue:1,open:1},more:false,rows:[review,base,open]};
  assert.equal(normalizeMaintenanceAlerts(page,date,'all',0),page);
  assert.equal(localCalendarDate(new Date(2026,11,18,12)),date);
  assert.equal(maintenanceAttention({...base,link_active:false},date),'review');
  assert.equal(maintenanceAttention({...base,asset_state:'lost'},date),'review');
  assert.equal(maintenanceAttention({...base,due_date:null},date),'open');
  assert.equal(normalizeMaintenanceAlerts({...page,filter:'review',rows:[review]},date,'review',0).rows[0],review);
  assert.throws(()=>normalizeMaintenanceAlerts({...page,rows:[base,review,open]},date,'all',0));
  assert.throws(()=>normalizeMaintenanceAlerts({...page,rows:[review,{...base,attention:'open'},open]},date,'all',0));
  assert.throws(()=>normalizeMaintenanceAlerts({...page,rows:[review,base,{...open,serial_number:'not allowed'}]},date,'all',0));
  assert.throws(()=>normalizeMaintenanceAlerts({...page,counts:{review:1,overdue:2,open:1}},date,'all',0));
  assert.throws(()=>normalizeMaintenanceAlerts(page,'2026-02-31','all',0));
  assert.throws(()=>normalizeMaintenanceAlerts(page,date,'all',25));
  assert.throws(()=>normalizeMaintenanceAlerts({...page,filter:'open',rows:[review]},date,'open',0));
});

test('stock transfer requires exact product, distinct active rows, verified balances and confirmation',()=>{
  const {normalizeStockTransferCandidates,buildStockTransfer,normalizeStockDetail,buildStockMovement}=require('../assets/inventory-workspace.js');
  const id='f1000000-0000-4000-8000-000000000001',other='f1000000-0000-4000-8000-000000000002',
    prod='f2000000-0000-4000-8000-000000000001',loc='f3000000-0000-4000-8000-000000000001',
    dest='f3000000-0000-4000-8000-000000000002',req='f4000000-0000-4000-8000-000000000001';
  const source={id,product_id:prod,location_id:loc,quantity:10,product_label:'Synthetic',location_name:'A',
    category_code:'accessory',category_label:'Accessory',part_number:null,product_active:true,location_active:true};
  const target={...source,id:other,location_id:dest,location_name:'B',quantity:3};
  assert.deepEqual(normalizeStockTransferCandidates({rows:[target],more:false},source),[target]);
  const request=buildStockTransfer(source,target,'4',true,req);
  assert.deepEqual(request,{requestId:req,fromId:id,toId:other,units:4,expectedFrom:10,expectedTo:3,confirmed:true});
  assert.ok(Object.isFrozen(request));
  for(const bad of [source,{...target,product_id:dest},{...target,location_id:loc},{...target,location_active:false},{...target,product_active:false}]){
    assert.throws(()=>normalizeStockTransferCandidates({rows:[bad],more:false},source));
    assert.throws(()=>buildStockTransfer(source,bad,'4',true,req));
  }
  assert.throws(()=>normalizeStockTransferCandidates({rows:[target,target],more:false},source));
  assert.throws(()=>normalizeStockTransferCandidates({rows:[target],more:true},source));
  for(const qty of ['0','-1','1e2','1.5','11','2147483648'])assert.throws(()=>buildStockTransfer(source,target,qty,true,req));
  assert.throws(()=>buildStockTransfer(source,{...target,quantity:2147483647},'1',true,req));
  assert.throws(()=>buildStockTransfer(source,target,'4',false,req));
  assert.throws(()=>buildStockMovement(id,'transfer_out','2',10,true,req));
  const movement={id:req,stock_id:id,delta:-4,quantity_before:10,quantity_after:6,reason:'transfer_out',
    occurred_at:'2026-01-01T00:00:00Z',transfer_request_id:req,peer_stock_id:other};
  const detail={stock:source,rows:[movement],more:false};
  assert.deepEqual(normalizeStockDetail(detail,id),detail);
  for(const bad of [{...movement,peer_stock_id:id},{...movement,transfer_request_id:null},{...movement,reason:'transfer_in'},
    {...movement,reason:'issue'}])assert.throws(()=>normalizeStockDetail({...detail,rows:[bad]},id));
});

test('group relocation requires complete exact reviewed membership and active destination',()=>{
  const {groupTransferEligible,normalizeGroupPreview,buildGroupTransfer}=require('../assets/inventory-workspace.js');
  const id=n=>'f8100000-0000-4000-8000-'+String(n).padStart(12,'0');
  const parent=id(1),child=id(2),link=id(3),from=id(4),to=id(5),req=id(6);
  const data={asset:{id:parent,location_id:from,operational_state:'operational'},retirement:null,custody:[],
    links:[{direction:'child'}],links_more:false};
  assert.equal(groupTransferEligible(data,true),true);
  assert.equal(groupTransferEligible({...data,asset:{...data.asset,operational_state:'damaged'}},true),true);
  assert.equal(groupTransferEligible({...data,asset:{...data.asset,operational_state:'return_to_puebla'}},true),true);
  for(const bad of [{...data,custody:[{}]},{...data,links:[{direction:'parent'}]},{...data,links_more:true},{...data,links:[]}])
    assert.equal(groupTransferEligible(bad,true),false);
  assert.equal(groupTransferEligible(data,false),false);
  const manifest=[{asset_id:parent,revision:1,link_id:null},{asset_id:child,revision:2,link_id:link}];
  const group={parent_id:parent,from_id:from,from_name:'Synthetic A',manifest,
    members:manifest.map(m=>({...m,category_label:'Synthetic asset',serial_number:null,asset_tag:null,brand:null,model:null}))};
  const locs=[{id:from,name:'Synthetic A',active:true},{id:to,name:'Synthetic B',active:true}];
  assert.equal(normalizeGroupPreview(group,parent),group);
  const request=buildGroupTransfer(group,parent,locs,to,true,req);
  assert.deepEqual(request,{requestId:req,parentId:parent,from,to,members:manifest,confirmed:true});
  assert.ok(Object.isFrozen(request)&&Object.isFrozen(request.members)&&Object.isFrozen(request.members[0]));
  for(const bad of [from,'',null,id(7)])assert.throws(()=>buildGroupTransfer(group,parent,locs,bad,true,req));
  assert.throws(()=>buildGroupTransfer(group,parent,locs,to,false,req));
  assert.throws(()=>normalizeGroupPreview({...group,manifest:[manifest[0]]},parent));
  assert.throws(()=>normalizeGroupPreview({...group,members:[group.members[0],group.members[0]]},parent));
  assert.throws(()=>normalizeGroupPreview({...group,manifest:[manifest[0],{...manifest[1],revision:3}]},parent));
  assert.throws(()=>normalizeGroupPreview({...group,parent_id:child},parent));
});

test('physical count distinguishes observation and explicit adjustment',()=>{
  const {buildStockCount,normalizeStockCounts}=require('../assets/inventory-workspace.js');
  const id=n=>'f9100000-0000-4000-8000-'+String(n).padStart(12,'0');
  const s={id:id(1),product_id:id(2),location_id:id(3),quantity:10,revision:4,product_label:'Synthetic',
    location_name:'A',category_code:'accessory',category_label:'Accessory',part_number:null,product_active:true,location_active:true};
  assert.deepEqual(buildStockCount(s,'0','observe',true,id(4)),{requestId:id(4),id:s.id,expected:10,revision:4,counted:0,action:'observe',confirmed:true});
  assert.equal(buildStockCount(s,'10','observe',true,id(4)).counted,10);
  assert.equal(buildStockCount(s,'8','reconcile',true,id(4)).counted,8);
  for(const raw of ['','-1','1.5','1e3','2147483648'])assert.throws(()=>buildStockCount(s,raw,'observe',true,id(4)));
  for(const bad of [{...s,revision:null},{...s,location_active:false},{...s,product_active:false}])
    assert.throws(()=>buildStockCount(bad,'1','observe',true,id(4)));
  assert.throws(()=>buildStockCount(s,'10','reconcile',true,id(4)));
  assert.throws(()=>buildStockCount(s,'1','reconcile',false,id(4)));
  const observation={request_id:id(4),stock_id:s.id,actor_id:id(8),expected_revision:4,registered_quantity:10,counted_quantity:8,action:'observe',
    movement_id:null,occurred_at:'2026-12-18T00:00:00Z'};
  const adjusted={...observation,request_id:id(5),action:'reconcile',movement_id:id(6)};
  const history={rows:[observation,adjusted],more:false};
  assert.equal(normalizeStockCounts(history,s.id),history);
  for(const bad of [{...observation,movement_id:id(6)},{...adjusted,movement_id:null},{...adjusted,counted_quantity:10},{...observation,stock_id:id(2)}])
    assert.throws(()=>normalizeStockCounts({rows:[bad],more:false},s.id));
});

test('asset edits without location leave the recorded location untouched',()=>{
  const {buildRecordFields}=require('../assets/inventory-workspace.js');
  const locationId='00000000-0000-4000-8000-000000000042';
  const original={category_code:'scanner',serial_number:'SYNTH001',brand:'Before',operational_state:'unknown',location_id:locationId};
  assert.deepEqual(buildRecordFields('asset',original,{brand:'After'}),{brand:'After'});
  const created=buildRecordFields('asset',null,{category_code:'scanner',serial_number:'SYNTH002',operational_state:'unknown'});
  assert.equal(Object.hasOwn(created,'location_id'),false);
});

test('filtered asset hashes decode only exact estado and category routes',()=>{
  const {decodeAssetFilterFromHash,decodeAssetFilter}=require('../assets/inventory-workspace.js');
  assert.deepEqual(decodeAssetFilterFromHash('#/inventarios/activos/estado/available'),decodeAssetFilter('estado','available'));
  assert.deepEqual(decodeAssetFilterFromHash('#/inventarios/activos/categoria/phone'),decodeAssetFilter('categoria','phone'));
  for(const hash of ['#/inventarios/activos','#/inventarios/activos/estado','#/inventarios/activos/estado/desconocido','#/inventarios/activos/estado/unknown/extra','#/otra/activos/estado/unknown','',null]){
    assert.equal(decodeAssetFilterFromHash(hash),null);
  }
});


test('linked phone numbers are displayed as exact textual values without duplicates',()=>{
  const {visiblePhoneNumbers}=require('../assets/inventory-workspace.js');
  assert.deepEqual(visiblePhoneNumbers(['0012345678','+520000000000','0012345678',1234567890,null,'123','<invalid>']),['0012345678','+520000000000']);
  assert.deepEqual(visiblePhoneNumbers(undefined),[]);
});

test('Observaciones llegan a la RPC con revisión, permiten borrado y conservan la lista de campos permitidos',async()=>{
  const fs=require('node:fs'), vm=require('node:vm');
  const calls=[];
  const client={
    auth:{getUser:async()=>({data:{user:{id:'demo'}}})},
    rpc:async(name,payload)=>{calls.push({name,payload});return {data:payload.p_expected+1};}
  };
  const sandbox={window:{APP_CONFIG:{supabaseUrl:'https://example.invalid',supabaseKey:'fixture'},
    supabase:{createClient:()=>client}}};
  const src=fs.readFileSync(require.resolve('../assets/cloud.js'),'utf8').replace('  window.DB = {',`
    profile={id:'demo',active:true,role:'member',department:'it'};
    session={user:{id:'demo'}};
    window.DB = {`);
  vm.runInNewContext(src,sandbox);
  const api=sandbox.window.DB.inventoryAccess('demo');
  const {buildIdentifierFields}=require('../assets/inventory-workspace.js');
  const id='00000000-0000-4000-8000-000000000001';
  let expected=2;
  for(const fields of [buildIdentifierFields('computer',[],{notes:'Texto de prueba'}),{notes:null},{part_number:'ABC',notes:'Revisión'}]){
    const requestId='00000000-0000-4000-8000-00000000000'+expected;
    const result=await api.saveIdentifiers({id,requestId,expected,fields});
    assert.equal(result.status,'saved');
    assert.equal(result.revision,expected+1);
    assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))),{name:'inventory_save_identifiers',
      payload:{p_request:requestId,p_asset:id,p_expected:expected,p_fields:fields}});
    expected++;
  }
  for(const fields of [{notes:123},{other:'x'}]){
    await assert.rejects(api.saveIdentifiers({id,requestId:id,expected,fields}),/inválida/);
  }
  assert.equal(calls.length,3);
});

function assetCatalogFixture(options={},route='assets',role='member'){
  const doc={createElement(tag){return {
    tag,ownerDocument:doc,children:[],events:{},value:'',dataset:{},
    append(...items){for(const item of items)item.parentElement=this;this.children.push(...items);},
    prepend(item){item.parentElement=this;this.children.unshift(item);},
    insertBefore(item,reference){const index=this.children.indexOf(reference);if(index<0)throw new Error('referencia ausente');item.parentElement=this;this.children.splice(index,0,item);return item;},
    replaceChildren(...items){this.children=items;},remove(){},
    addEventListener(name,fn){this.events[name]=fn;},
    setAttribute(key,value){this[key]=value;}
  };}};
  const host=doc.createElement('div');
  const calls=[],pending=[];
  const api={onInvalidated(){},assetPage(filters){calls.push(filters);return new Promise(resolve=>pending.push(resolve));},
    dashboard(){calls.push('editor');return options.dashboard?Promise.resolve(options.dashboard):new Promise(()=>{});},
    previewFolio(category){calls.push(['preview',category]);return Promise.resolve(options.folio||'ACC-000001');},
    saveRecord(request){calls.push(['save',request]);return Promise.resolve(options.saveResult||{status:'saved',revision:1});},
    assetDetail(id){calls.push(['detail',id]);return Promise.resolve(options.assetDetail||{asset:{id,asset_tag:options.assignedFolio||'ACC-000007'}});}};
  const record=(...args)=>{calls.push(args);return new Promise(resolve=>pending.push(resolve));};
  Object.assign(api,{stockPage:record,personPage:record,referencePage:record,locationFilterOptions:async()=>[]});
  const view=require('../assets/inventory-workspace.js').mount(host,user(role,'it'),route,api,options);
  const [heading,form,content]=host.children[0].children[1].children;
  const [query,category,state,order,clear]=form.children[0].children.map(n=>n.tag==='button'?n:n.children[0]);
  return {heading,form,content,query,category,state,order,clear,calls,pending,view};
}

test('Registrar activo se abre desde el encabezado y no envía los filtros',()=>{
  const {heading,form,calls}=assetCatalogFixture();
  const [intro,register]=heading.children;
  assert.equal(intro.children[0].textContent,'Catálogo de activos');
  assert.equal(register.textContent,'Registrar activo');
  assert.equal(register.type,'button');
  assert.equal(register.children[0]['aria-hidden'],'true');
  assert.deepEqual(form.children[0].children.filter(n=>n.tag==='button').map(n=>n.textContent),['Limpiar filtros']);
  register.events.click();
  assert.equal(calls.length,2);
  assert.equal(calls[1],'editor');
  assert.ok(heading.hidden&&form.hidden);
});

test('El catálogo aplica filtros al cambiar, agrupa escritura y descarta respuestas anteriores',async()=>{
  const {query,category,state,order,clear,calls,pending,form,view}=assetCatalogFixture();
  query.value='';category.value='tablet';category.events.change();
  assert.equal(calls[1].category,'tablet');
  state.value='operational';state.events.change();
  assert.equal(calls[2].state,'operational');
  order.value='folio';order.events.change();
  assert.equal(calls[3].sort,'folio');
  query.value='S';query.events.input({});
  query.value='SM-X';query.events.input({});
  pending[3]({rows:[],categories:[{code:'phone',label:'Anterior'}],more:false});
  await Promise.resolve();
  assert.equal(category.children.length,1);
  assert.equal(calls.length,4);
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(calls.length,5);
  assert.equal(calls[4].query,'SM-X');
  assert.equal(calls[4].cursor,null);
  assert.equal(calls[4].state,'operational');
  assert.equal(calls[4].category,'tablet');
  query.value='SIM';query.events.input({});
  form.events.submit({preventDefault(){}});
  assert.equal(calls[5].query,'SIM');
  clear.events.click();
  assert.equal(calls[6].category,'');
  assert.equal(calls[6].state,'');
  assert.equal(calls[6].query,'');
  query.value='pendiente';query.events.input({});
  view.destroy();
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(calls.length,7);
});

test('Limpiar un filtro de Resumen vuelve al catálogo general',()=>{
  let opened=false;
  const {clear}=assetCatalogFixture({assetFilter:{kind:'estado',value:'operational'},openCatalog(){opened=true;}});
  clear.events.click();
  assert.ok(opened);
});

test('Altas independientes y búsqueda automática en existencias, empleados y productos',async()=>{
  const cases=[['stock','Registrar existencia'],['people','Registrar empleado'],['catalogs','Registrar producto']];
  const fixtures=cases.map(([route,label])=>{
    const f=assetCatalogFixture({},route,'admin');
    const action=f.heading.children[1];
    assert.equal(action.textContent,label);
    assert.equal(action.type,'button');
    assert.equal(action.children[0].className,'inv-register-plus');
    assert.equal(action.children[0]['aria-hidden'],'true');
    assert.equal(f.form.children[0].children.some(n=>n.textContent==='Buscar'||n.textContent===label),false);
    f.query.value='a';f.query.events.input({});
    f.query.value='abc';f.query.events.input({});
    assert.equal(f.calls.length,1);
    return f;
  });
  await new Promise(resolve=>setTimeout(resolve,350));
  const [stock,people,products]=fixtures;
  assert.deepEqual(stock.calls[1],['abc',null,null]);
  assert.equal(people.calls[1][0].query,'abc');
  assert.deepEqual(products.calls[1],['product','abc',null]);
  const location=stock.category.children[0];
  location.value='00000000-0000-4000-8000-000000000001';
  location.events.change();
  assert.deepEqual(stock.calls[2],['abc',null,location.value]);
  people.category.value='false';people.category.events.change();
  assert.deepEqual(people.calls[2],[{query:'abc',active:false,after:null}]);
  for(const f of fixtures){
    f.form.children[0].children.find(n=>n.textContent==='Limpiar filtros').events.click();
    assert.equal(f.query.value,'');
    f.view.destroy();
  }
});

test('Existencias conserva permisos y la navegación a ubicaciones cancela la búsqueda',async()=>{
  const reader=assetCatalogFixture({},'stock');
  assert.equal(reader.heading.children.length,1);
  assert.equal(reader.form.children[0].children.some(n=>n.textContent==='Ubicaciones de stock'),false);
  reader.view.destroy();
  const f=assetCatalogFixture({},'stock','admin');
  f.query.value='cable';f.query.events.input({});
  f.form.children[0].children.find(n=>n.textContent==='Ubicaciones de stock').events.click();
  assert.ok(f.heading.hidden&&f.form.hidden);
  const [header,form]=f.content.children[0].children;
  assert.equal(header.children[1].textContent,'Registrar ubicación de stock');
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(f.calls.length,2);
  form.children[0].children.find(n=>n.textContent==='Volver a existencias').events.click();
  assert.ok(!f.heading.hidden&&!f.form.hidden);
  assert.equal(f.calls[2][0],'cable');
  f.view.destroy();
});

test('SIM conserva el CHIP CODE textual con o sin letra y solo envía cambios',()=>{
  const {buildIdentifierFields}=require('../assets/inventory-workspace.js');
  for(const chip_code of ['000000001','000000001F','000000001A']){
    assert.deepEqual(buildIdentifierFields('sim',[],{chip_code}),{chip_code});
    assert.deepEqual(buildIdentifierFields('sim',[{kind:'chip_code',value:chip_code}],{chip_code,notes:'Plan Medio'}),{notes:'Plan Medio'});
    assert.throws(()=>buildIdentifierFields('phone',[],{chip_code}));
  }
  for(const chip_code of ['123','123456789FF','1234567890','1234-56789'])assert.throws(()=>buildIdentifierFields('sim',[],{chip_code}));
});

test('ICCID sugiere serie y CHIP CODE sin letra y respeta correcciones manuales',()=>{
  const {bindSimPredictions}=require('../assets/inventory-workspace.js');
  const input={addEventListener(type,fn){assert.equal(type,'input');this.change=fn;}};
  const serial={value:''},chip={value:''};
  bindSimPredictions(input,serial,chip);
  function type(value){input.value=value;input.change();}
  type('000123');
  assert.equal(serial.value,'');assert.equal(chip.value,'');
  type('1234567000123456789');
  assert.equal(serial.value,'000123456789');assert.equal(chip.value,'123456789');
  chip.value+='F';
  type('1234567000000000001');
  assert.equal(chip.value,'000000001');assert.equal(serial.value,'000000000001');
  serial.value='manual';chip.value='000000002A';
  type('1234567000000000003');
  assert.equal(serial.value,'manual');assert.equal(chip.value,'000000002A');
});

function inventoryDashboard(){
  const labels={accessory:'Accesorio',battery:'Batería',charger:'Cargador',computer:'Equipo de cómputo',scanner:'Escáner',printer:'Impresora',tablet:'Tablet',sim:'SIM',phone:'Telefonía'};
  return {total:0,in_custody:0,available:0,repair:0,in_storage:0,warranty:0,damaged:0,return_to_puebla:0,unknown:0,retired:0,lost:0,stock_units:0,
    categories:Object.entries(labels).map(([code,label])=>({code,label,active:true,total:0}))};
}
async function openAssetEditor(options={}){
  const fixture=assetCatalogFixture({dashboard:inventoryDashboard(),...options});
  const register=fixture.heading.children[1];
  register.events.click();
  await new Promise(setImmediate);
  const form=fixture.content.children[0];
  assert.ok(form&&form.children&&form.children.length>=4,'editor de activo montado');
  const fieldset=form.children[1],controls=form.children[2],status=form.children[3];
  const field=(text)=>fieldset.children.find(n=>n.textContent===text||(n.children[0]&&n.children[0].textContent===text));
  const input=(text)=>{const wrap=field(text);return wrap&&wrap.children.find(c=>['input','select','textarea'].includes(c.tag));};
  const confirm=fieldset.children.find(n=>n.className==='inv-editor-confirm');
  const visible=()=>fieldset.children.filter(n=>!n.hidden&&n!==confirm).map(n=>n.children[0]&&n.children[0].className==='inv-field-label'?n.children[0].textContent:n.textContent);
  return {...fixture,form,fieldset,controls,status,save:controls.children[0],cancel:controls.children[1],confirm,field,input,visible};
}
function settle(){return new Promise((resolve)=>setImmediate(resolve));}

test('El alta de activo muestra solo la categoría hasta elegirla',async()=>{
  const editor=await openAssetEditor();
  assert.equal(editor.field('Categoría').hidden,undefined);
  assert.equal(editor.save.hidden,true);
  assert.equal(editor.save.disabled,true);
  assert.equal(editor.confirm.hidden,true);
  assert.equal(editor.confirm.children[0].disabled,true);
  assert.ok(!editor.cancel.hidden);
  for(const label of ['Folio','Número de serie','Marca','Modelo','Número de modelo','Nombre del equipo','Dirección IP','Estado físico','ICCID'])
    assert.equal(editor.field(label).hidden,true,label);
  editor.form.events.submit({preventDefault(){}});
  assert.equal(editor.status.textContent,'Selecciona una categoría.');
  assert.equal(editor.calls.some(c=>Array.isArray(c)&&c[0]==='save'),false);
});

test('Las nueve categorías muestran exclusivamente sus campos',async()=>{
  const editor=await openAssetEditor();
  const base=['Categoría','Folio','Número de serie','Marca'];
  const expected={
    computer:[...base,'Modelo','Número de modelo','Nombre del equipo','Estado físico'],
    tablet:[...base,'Modelo','Número de modelo','Estado físico'],
    phone:[...base,'Modelo','Número de modelo','Estado físico'],
    scanner:[...base,'Modelo','Nombre SOTI','Estado físico'],
    printer:[...base,'Modelo','Nombre SOTI','Dirección IP','Estado físico'],
    accessory:[...base,'Modelo','Estado físico'],
    battery:[...base,'Modelo','Estado físico'],
    charger:[...base,'Modelo','Estado físico'],
    sim:['Categoría','Folio','ICCID','Número de serie','Marca','Estado físico','CHIP CODE','Número telefónico','Observaciones / Notas']
  };
  assert.deepEqual(Object.keys(expected).sort(),['accessory','battery','charger','computer','phone','printer','scanner','sim','tablet']);
  for(const [code,labels] of Object.entries(expected)){
    editor.input('Categoría').value=code;
    editor.input('Categoría').events.change();
    await settle();
    assert.deepEqual(editor.visible(),labels,code);
    assert.equal(editor.save.hidden,false,code);
    assert.equal(editor.save.disabled,false,code);
    assert.equal(editor.confirm.hidden,false,code);
  }
});

test('El folio automático es de solo lectura y se previsualiza solo en Accesorios, Baterías y Cargadores',async()=>{
  const editor=await openAssetEditor();
  const category=editor.input('Categoría'),folio=editor.input('Folio');
  for(const code of ['accessory','battery','charger']){
    category.value=code;category.events.change();await settle();
    assert.equal(folio.readOnly,true,code);
    assert.equal(folio.dataset.autoFolio,'true',code);
    assert.equal(folio.value,'ACC-000001',code);
    assert.deepEqual(editor.calls.filter(c=>Array.isArray(c)&&c[0]==='preview').pop(),['preview',code]);
  }
  category.value='computer';category.events.change();await settle();
  assert.equal(folio.readOnly,false);
  assert.equal(folio.dataset.autoFolio,undefined);
});

test('Cambiar de categoría limpia campos incompatibles y conserva los compatibles',async()=>{
  const editor=await openAssetEditor();
  const category=editor.input('Categoría');
  category.value='computer';category.events.change();await settle();
  editor.input('Número de modelo').value='MN-1';
  editor.input('Nombre del equipo').value='Equipo 1';
  category.value='scanner';category.events.change();await settle();
  assert.equal(editor.input('Número de modelo').value,'');
  assert.equal(editor.input('Nombre SOTI').value,'Equipo 1');
  editor.input('Nombre SOTI').value='SOTI 1';
  category.value='tablet';category.events.change();await settle();
  assert.equal(editor.input('Nombre del equipo').value,'');
  category.value='printer';category.events.change();await settle();
  editor.input('Dirección IP').value='192.168.1.10';
  category.value='accessory';category.events.change();await settle();
  assert.equal(editor.input('Folio').value,'ACC-000001');
  category.value='computer';category.events.change();await settle();
  assert.equal(editor.input('Dirección IP').value,'');
  assert.equal(editor.input('Folio').value,'');
});

test('SIM conserva el intercambio de marca y serie del alta existente',async()=>{
  const editor=await openAssetEditor();
  const category=editor.input('Categoría');
  category.value='computer';category.events.change();await settle();
  editor.input('Marca').value='Marca equipo';
  editor.input('Número de serie').value='SERIE-EQUIPO';
  category.value='sim';category.events.change();await settle();
  assert.equal(editor.input('Marca').value,'');
  assert.equal(editor.input('Número de serie').value,'');
  category.value='computer';category.events.change();await settle();
  assert.equal(editor.input('Marca').value,'Marca equipo');
  assert.equal(editor.input('Número de serie').value,'SERIE-EQUIPO');
});

test('El payload omite campos ocultos y folios automáticos, valida IP e informa el folio definitivo',async()=>{
  const editor=await openAssetEditor();
  const category=editor.input('Categoría');
  category.value='accessory';category.events.change();await settle();
  editor.form.events.submit({preventDefault(){}});
  await settle();await settle();
  const saved=editor.calls.filter(c=>Array.isArray(c)&&c[0]==='save').pop()[1];
  assert.equal(saved.fields.category_code,'accessory');
  assert.equal(saved.fields.operational_state,'unknown');
  assert.equal(Object.hasOwn(saved.fields,'asset_tag'),false);
  assert.equal(Object.hasOwn(saved.fields,'model_number'),false);
  assert.equal(Object.hasOwn(saved.fields,'device_name'),false);
  assert.equal(Object.hasOwn(saved.fields,'ip_address'),false);
  assert.deepEqual(editor.calls.filter(c=>Array.isArray(c)&&c[0]==='detail').pop(),['detail',saved.id]);
  assert.match(editor.status.textContent,/ACC-000007/);

  const printer=await openAssetEditor();
  printer.input('Categoría').value='printer';printer.input('Categoría').events.change();await settle();
  printer.input('Dirección IP').value='999.1.1.1';
  printer.form.events.submit({preventDefault(){}});
  assert.equal(printer.status.textContent,'Dirección IP inválida.');
  assert.equal(printer.calls.some(c=>Array.isArray(c)&&c[0]==='save'),false);
  printer.input('Dirección IP').value='192.168.1.10';
  printer.form.events.submit({preventDefault(){}});
  await settle();
  const printerSaved=printer.calls.filter(c=>Array.isArray(c)&&c[0]==='save').pop()[1];
  assert.equal(printerSaved.fields.ip_address,'192.168.1.10');
  assert.equal(Object.hasOwn(printerSaved.fields,'model_number'),false);
});
