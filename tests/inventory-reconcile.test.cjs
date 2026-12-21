const test=require('node:test');
const assert=require('node:assert/strict');
const {compareField,compareAsset}=require('../assets/inventory-reconcile.js');
const check=(base,local,incoming)=>compareField('brand',base,local,incoming);
test('unchanged origin preserves manual edits',()=>{
  assert.equal(check({brand:'A'},{brand:'B'},{brand:'A'}).action,'keep');
});
test('source-only change becomes a proposal, not a write',()=>{
  const local=Object.freeze({brand:'A'});
  const d=check({brand:'A'},local,{brand:'B'});
  assert.equal(d.action,'propose');assert.equal(local.brand,'A');
});
test('divergent changes are conflicts',()=>{
  assert.equal(check({brand:'A'},{brand:'B'},{brand:'C'}).action,'conflict');
});
test('equal local and origin converge',()=>{
  assert.equal(check({brand:'A'},{brand:'B'},{brand:'B'}).action,'converged');
});
test('missing origin is not a clear',()=>{
  assert.equal(check({brand:'A'},{brand:'A'},{}).reason,'source_missing');
  assert.equal(check({brand:'A'},{brand:'A'},{brand:null}).reason,'explicit_clear');
});
test('no baseline does not overwrite existing local value',()=>{
  assert.equal(check({},{brand:'A'},{brand:'B'}).reason,'baseline_missing');
  assert.equal(check({},{},{brand:'B'}).action,'propose');
});
test('identity changes require review; leading zeros survive',()=>{
  const d=compareField('serial_number',{serial_number:'001'},{serial_number:'001'},{serial_number:'002'});
  assert.equal(d.reason,'identity_change');assert.equal(d.incoming.value,'002');
  assert.throws(()=>compareField('serial_number',{},{},{serial_number:1234567890123456789}),TypeError);
});
test('exclude local-only and secret fields',()=>{
  const d=compareAsset({},{},{brand:'A',pin:'dummy',assignment:'dummy'});
  assert.equal(d.summary.propose,1);
  assert.equal(d.decisions.some(x=>x.field==='pin'||x.field==='assignment'),false);
  assert.throws(()=>compareField('pin',{},{},{}),TypeError);
});
test('invalid input is rejected, inherited keys ignored',()=>{
  assert.throws(()=>check({},{},{brand:' '}),TypeError);
  for(const state of ['in_storage','warranty','damaged','return_to_puebla'])assert.equal(compareField('operational_state',{}, {operational_state:state},{}).action,'keep');
  assert.throws(()=>compareField('operational_state',{},{},{operational_state:'assigned'}),TypeError);
  assert.equal(check({},{},Object.create({brand:'A'})).reason,'source_missing');
});
