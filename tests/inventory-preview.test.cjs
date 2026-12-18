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

test('special previews are isolated from candidates and provide only counts of compatible serials',()=>{
  const relationship={key:'battery',result:{status:'relationship_review',rows:[],specialRows:[
    {row:3,category:'battery',status:'review',fields:{serial_number:'BAT001',parent_serial:'0001',pin:'PRIVATE'},issues:[]}
  ]}};
  const x=plan([relationship,sheet('asset',row('0001'))],[asset('a','0001'),asset('b','BAT001',{category_code:'battery'})]);
  assert.equal(x.rows.length,1);assert.equal(x.rows[0].status,'match_candidate');
  assert.equal(x.specialRows.length,1);assert.equal(x.specialRows[0].status,'special_review');
  assert.equal(x.specialRows[0].fields.pin,undefined);
  assert.deepEqual(x.specialRows[0].hints,[{field:'serial_number',total:1,compatible:1},{field:'parent_serial',total:1,compatible:1}]);
  assert.equal(x.sheets[0].count,1);
  assert.throws(()=>plan([{...relationship,result:{...relationship.result,rows:[row('001')]}}],[]));
});
