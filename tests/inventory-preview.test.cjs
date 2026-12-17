const test=require('node:test');
const assert=require('node:assert/strict');
const {plan}=require('../assets/inventory-preview.js');
const row=(serial,other={})=>({row:3,category:'scanner',fields:{serial_number:serial,...other},issues:[],status:'candidate'});
const sheet=(key,...rows)=>({key,result:{status:'preview_only',rows}});
const asset=(id,serial,other={})=>({id,revision:1,category_code:'scanner',serial_number:serial,...other});
test('new asset remains only a candidate',()=>{
  const result=plan([sheet('a',row('001'))],[]);
  assert.equal(result.rows[0].status,'new_candidate');assert.equal(result.rows[0].match,null);
});
test('duplicate serial across sheets, including case variations, blocks both rows',()=>{
  const result=plan([sheet('a',row('abc')),sheet('b',row('ABC'))],[]);
  assert.equal(result.summary.review,2);
  assert.ok(result.rows.every(r=>r.issues.some(i=>i.code==='duplicate_in_batch')));
});
test('ambiguous local serial and category mismatch block matching',()=>{
  assert.equal(plan([sheet('a',row('001'))],[asset('a','001'),asset('b','001')]).rows[0].status,'review');
  assert.ok(plan([sheet('a',row('001'))],[asset('a','001',{category_code:'phone'})]).rows[0].issues.some(i=>i.code==='category_mismatch'));
});
test('folio that points to another local serial requires review',()=>{
  const r=plan([sheet('a',row('002',{asset_tag:'001'}))],[asset('a','001',{asset_tag:'001'})]).rows[0];
  assert.equal(r.status,'review');assert.ok(r.issues.some(i=>i.code==='tag_points_elsewhere'));
});
test('manual edit preserved and source changes proposed without mutation',()=>{
  const local=Object.freeze(asset('a','001',{brand:'LOCAL',model:'A',revision:3}));
  const baselines={a:{file:{serial_number:'001',brand:'BASE',model:'A'}}};
  const r=plan([sheet('file',row('001',{brand:'BASE',model:'B'}))],[local],baselines).rows[0];
  assert.equal(r.status,'match_candidate');assert.equal(r.match.revision,3);
  assert.equal(r.comparison.decisions.find(x=>x.field==='brand').action,'keep');
  assert.equal(r.comparison.decisions.find(x=>x.field==='model').action,'propose');
  assert.equal(local.model,'A');
});
test('missing baseline causes conflict; no unreviewed merge',()=>{
  const r=plan([sheet('file',row('001',{brand:'B'}))],[asset('a','001',{brand:'A'})]).rows[0];
  assert.equal(r.status,'conflict');
});
test('sheet flagged for specialized review never becomes assets',()=>{
  const r=plan([{key:'history',result:{status:'history_review',rows:[]}}],[]);
  assert.equal(r.rows.length,0);assert.equal(r.sheets[0].status,'history_review');
});
test('reject duplicate sheet/row ids and invalid snapshot',()=>{
  assert.throws(()=>plan([sheet('a',row('001')),sheet('a',row('002'))],[]),TypeError);
  assert.throws(()=>plan([sheet('a',row('001'),row('002'))],[]),TypeError);
  assert.throws(()=>plan([],[asset('a','001',{revision:0})]),TypeError);
});
