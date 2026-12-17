const test=require('node:test');
const assert=require('node:assert/strict');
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
const summary={total:4,in_custody:2,available:1,repair:1,unknown:0,retired:0,lost:0,stock_units:30,categories:[{code:'scanner',label:'Escáneres',active:true,total:4}]};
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
  assert.throws(()=>normalizeDashboard({...summary,categories:[...summary.categories,{...summary.categories[0],total:0}]}));
});

test('catalog route is permitted for IT members but not other areas',()=>{
  assert.ok(contextKey(user('member','it'),'assets'));
  assert.equal(contextKey(user('member','hr'),'assets'),null);
  assert.notEqual(contextKey(user('admin','it'),'assets'),contextKey(user('admin','it'),'dashboard'));
});
test('asset page validates bounded rows and unique identities',()=>{
  const {normalizeAssetPage}=require('../assets/inventory-workspace.js');
  const a={id:'94000000-0000-4000-8000-000000000001',category_label:'Escáneres',operational_state:'operational'};
  const p={rows:[a],more:false,categories:[{code:'scanner',label:'Escáneres'}]};
  assert.deepEqual(normalizeAssetPage(p),p);
  assert.throws(()=>normalizeAssetPage({...p,rows:[a,a]}));
  assert.throws(()=>normalizeAssetPage({...p,more:true}));
  assert.throws(()=>normalizeAssetPage({...p,rows:[{...a,operational_state:'assigned'}]}));
  assert.throws(()=>normalizeAssetPage(null));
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
