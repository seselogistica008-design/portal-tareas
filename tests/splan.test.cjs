const test=require('node:test');
const assert=require('node:assert/strict');
const splan=require('../assets/splan.js');

const entry=(status,extra={})=>({status,...extra});

test('Splan filters isolate duplicates, damaged data, missing QR and non-Splan mail',()=>{
  const files=[
    entry('ok'),
    entry('ok',{processed:true}),
    entry('duplicate',{duplicateLabel:'first.eml'}),
    entry('incomplete',{brokenText:true,errors:['Carácter dañado']}),
    entry('no-qr'),
    entry('invalid')
  ];
  assert.deepEqual(splan.filterEntries(files,'duplicates'),[files[2]]);
  assert.deepEqual(splan.filterEntries(files,'data'),[files[3]]);
  assert.deepEqual(splan.filterEntries(files,'no-qr'),[files[4]]);
  assert.deepEqual(splan.filterEntries(files,'invalid'),[files[5]]);
  assert.deepEqual(splan.filterEntries(files,'issues'),files.slice(2));
  assert.deepEqual(splan.filterEntries(files,'ok'),files.slice(0,2));
  assert.deepEqual(splan.filterEntries(files,'all'),files);
  assert.equal(splan.filters.data,'Datos con problemas');
});

test('Splan filter counts update from statuses and unknown filters fall back to all',()=>{
  const files=[
    entry('ok'),
    entry('ok',{processed:true}),
    entry('duplicate'),
    entry('incomplete',{brokenText:true}),
    entry('no-qr'),
    entry('invalid')
  ];
  assert.deepEqual(splan.filterCounts(files),{
    all:6,
    ok:2,
    issues:4,
    duplicates:1,
    data:1,
    'no-qr':1,
    invalid:1
  });
  assert.deepEqual(splan.filterEntries(files,'desconocido'),files);
  assert.deepEqual(splan.filterEntries(null,'all'),[]);
  assert.equal(splan.matchesFilter(null,'all'),false);
});
