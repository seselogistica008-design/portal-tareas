const test=require('node:test');
const assert=require('node:assert/strict');
const {deflateRawSync}=require('node:zlib');
const {openZip,readFiles,folioStyleFormats}=require('../assets/inventory-workbook.js');
function crc32(buf){
  let c=0xffffffff;
  for(const b of buf){c^=b;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;}
  return (c^0xffffffff)>>>0;
}
function archive(items){
  const local=[],central=[];let offset=0;
  for(const entry of items){
    const name=Buffer.from(entry.name),plain=Buffer.from(entry.data);
    const method=entry.method??0,packed=method===8?deflateRawSync(plain):plain;
    const crc=entry.crc??crc32(plain),unpacked=entry.declared??plain.length;
    const l=Buffer.alloc(30),c=Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50,0);l.writeUInt16LE(20,4);l.writeUInt16LE(entry.flags??0,6);l.writeUInt16LE(method,8);
    l.writeUInt32LE(crc,14);l.writeUInt32LE(packed.length,18);l.writeUInt32LE(unpacked,22);l.writeUInt16LE(name.length,26);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(entry.flags??0,8);c.writeUInt16LE(method,10);
    c.writeUInt32LE(crc,16);c.writeUInt32LE(packed.length,20);c.writeUInt32LE(unpacked,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
    local.push(l,name,packed);central.push(c,name);offset+=l.length+name.length+packed.length;
  }
  const cd=Buffer.concat(central),e=Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50,0);e.writeUInt16LE(items.length,8);e.writeUInt16LE(items.length,10);
  e.writeUInt32LE(cd.length,12);e.writeUInt32LE(offset,16);
  const b=Buffer.concat([...local,cd,e]);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
}
test('ZIP32 reads stored and deflated XML without external dependencies',async()=>{
  const z=openZip(archive([{name:'xl/workbook.xml',data:'<book/>'},{name:'xl/worksheets/sheet1.xml',data:'<sheet/>',method:8}]));
  assert.equal(Buffer.from(await z.read('xl/workbook.xml')).toString(),'<book/>');
  assert.equal(Buffer.from(await z.read('xl/worksheets/sheet1.xml')).toString(),'<sheet/>');
  assert.equal(z.has('xl/vbaProject.bin'),false);
  await assert.rejects(z.read('absent'));
});
test('reject path traversal, duplicate names, encryption and oversized declared parts',()=>{
  for(const entries of [
    [{name:'../test',data:'a'}],
    [{name:'a',data:'a'},{name:'a',data:'b'}],
    [{name:'a',data:'a',flags:1}],
    [{name:'a',data:'a',method:8,declared:9*1024*1024}]
  ])assert.throws(()=>openZip(archive(entries)));
});
test('CRC mismatch and forged expanded lengths are rejected',async()=>{
  const crc=openZip(archive([{name:'a',data:'a',crc:0}]));
  await assert.rejects(crc.read('a'));
  for(const declared of [1,100]){
    const z=openZip(archive([{name:'a',data:'abcdef',method:8,declared}]));
    await assert.rejects(z.read('a'));
  }
});
test('truncated or non ZIP input rejected',()=>{
  assert.throws(()=>openZip(new ArrayBuffer(30)));
  const buf=archive([{name:'a',data:'a'}]);assert.throws(()=>openZip(buf.slice(0,-5)));
});
test('batch validates all metadata before reading file bytes',async()=>{
  let calls=0;
  const file={name:'ESCANER.xlsx',size:100,arrayBuffer:async()=>{calls++;return new ArrayBuffer(100);}};
  await assert.rejects(readFiles([file,{...file,name:'escaner.xlsx'}]));
  await assert.rejects(readFiles([file,{...file,name:'PC.xlsm',size:21*1024*1024}]));
  await assert.rejects(readFiles([]));assert.equal(calls,0);
});

test('numeric folio style must explicitly and unambiguously use General',()=>{
  const {generalStyleIndices}=require('../assets/inventory-workbook.js');
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const el=(localName,attrs={},children=[])=>({localName,namespaceURI:ns,children,getAttribute:k=>attrs[k]??null});
  const base=el('cellStyleXfs',{},[el('xf',{numFmtId:'0'}),el('xf',{numFmtId:'164'})]);
  const fmt=el('cellXfs',{},[el('xf',{numFmtId:'0',xfId:'0'}),el('xf',{numFmtId:'164',xfId:'0'}),el('xf',{numFmtId:'0',xfId:'1'}),el('xf',{numFmtId:'0'}),el('xf',{numFmtId:'0',xfId:'99'})]);
  assert.deepEqual([...generalStyleIndices(el('styleSheet',{},[base,fmt]))],['0']);
  assert.deepEqual([...generalStyleIndices(null)],[]);
  assert.deepEqual([...generalStyleIndices(el('styleSheet',{},[base,fmt,el('numFmts',{},[el('numFmt',{numFmtId:'0'})])]))],[]);
});

test('invalid sheet selections fail before opening files',async()=>{
  let calls=0;const file={name:'PC.xlsm',size:100,arrayBuffer:async()=>{calls++;return new ArrayBuffer(100);}};
  for(const keys of [[],['a','a'],[null],Array.from({length:101},(_,i)=>String(i))])await assert.rejects(readFiles([file],keys));
  assert.equal(calls,0);
});

test('folio number formats: General, builtin integer and pure zero padding only',()=>{
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const el=(localName,attrs={},children=[])=>({localName,namespaceURI:ns,children,getAttribute:k=>attrs[k]??null});
  const base=el('cellStyleXfs',{},[el('xf',{numFmtId:'0'})]);
  const xfs=el('cellXfs',{},[
    el('xf',{numFmtId:'0',xfId:'0'}),
    el('xf',{numFmtId:'1',xfId:'0'}),
    el('xf',{numFmtId:'164',xfId:'0'}),
    el('xf',{numFmtId:'165',xfId:'0'}),
    el('xf',{numFmtId:'14',xfId:'0'}),
    el('xf',{numFmtId:'164',xfId:'0',applyNumberFormat:'0'})
  ]);
  const formats=folioStyleFormats(el('styleSheet',{},[
    base,xfs,el('numFmts',{},[
      el('numFmt',{numFmtId:'164',formatCode:'000000'}),
      el('numFmt',{numFmtId:'165',formatCode:'0.00'})
    ])
  ]));
  assert.equal(formats.get('0').kind,'general');
  assert.equal(formats.get('1').kind,'integer');
  assert.deepEqual(formats.get('2'),{kind:'padded',padding:6});
  assert.equal(formats.has('3'),false);
  assert.equal(formats.has('4'),false);
  assert.equal(formats.get('5').kind,'general');
  assert.equal(folioStyleFormats(null).size,0);
});
