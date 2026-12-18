const test=require('node:test');
const assert=require('node:assert/strict');
const {getContract}=require('../assets/inventory-responsiva.js');
const {partAllowed,relationshipTarget,writeZip,movementDate,planEdits}=require('../assets/inventory-responsiva-docx.js');
const {openZip}=require('../assets/inventory-workbook.js');
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
function fixture(family,direction='assign'){
  const fields=Object.fromEntries(getContract(family).map(f=>[f.key,f.required?'Synthetic':'']));
  fields.serial_number='000123';fields.dni='000001';fields.notes='Synthetic\nnote';
  const person=[['Nombre y apellidos','','','Firma'],['DNI','','',''],['Empresa','','',''],['Marcar','',''],['','ENTREGA','','DEVOLUCIÓN','','Fecha:',family==='phone'?'1/1/2024':'']];
  const detail=[['DETALLE','OBSERVACIONES'],['Synthetic',family==='computer'?'Cargador:':'SIM'],['Marca:',family==='computer'?'Marca:':'Serie:'],
    ['Modelo:',family==='computer'?'Modelo:':'Chip Code:'],[family==='computer'?'No. Modelo:':family==='scanner'?'No. Serie:':'SN:',family==='computer'?'Serie:':family==='phone'?'Número:':''],
    ['',family==='computer'?'SN:':family==='phone'?'IMEI 1:':'IMEI:',''],['',family==='computer'?'Nombre PC:':family==='phone'?'IMEI 2:':'',''],['NOTAS'],['']];
  return {review:{family,direction,eventAt:'2026-12-18T00:10:00+00:00',fields},tables:[person,detail,[['unchanged']]]};
}
test('stored ZIP round-trip preserves opaque part bytes, rejects unexpected paths',async()=>{
  const parts=new Map([['[Content_Types].xml',new Uint8Array([1,2,3])],['word/document.xml',new TextEncoder().encode('<synthetic>new</synthetic>')],
    ['word/media/image1.png',new Uint8Array([137,80,78,71,0,255])],['docMetadata/LabelInfo.xml',new Uint8Array([0,1,255])]]);
  const zip=openZip(writeZip(parts));
  assert.deepEqual(zip.names(),[...parts.keys()]);
  for(const [n,bytes] of parts)assert.deepEqual(await zip.read(n),bytes);
  assert.ok(partAllowed('customXml/_rels/item1.xml.rels'));assert.ok(partAllowed('word/media/image2.svg'));
  for(const n of ['../word/document.xml','word/vbaProject.bin','word/embeddings/oleObject1.bin','_xmlsignatures/sig1.xml','external.exe','word/../document.xml'])
    assert.throws(()=>writeZip(new Map([[n,new Uint8Array(2)]])));
  assert.throws(()=>writeZip(new Map([['word/document.xml',new Uint8Array(8*1024*1024+1)]])));
});
test('relationship resolution retains original HTTPS hyperlink only and verifies internal parts',()=>{
  const names=new Set(['word/document.xml','word/media/image2.svg','customXml/item1.xml','word/_rels/document.xml.rels']);
  assert.equal(relationshipTarget('word/_rels/document.xml.rels','media/image2.svg',REL+'image',null,names),'word/media/image2.svg');
  assert.equal(relationshipTarget('word/_rels/document.xml.rels','../customXml/item1.xml',REL+'customXml',null,names),'customXml/item1.xml');
  assert.equal(relationshipTarget('word/_rels/document.xml.rels','https://example.invalid/policy',REL+'hyperlink','External',names),null);
  for(const target of ['../../outside.xml','media/missing.png','https://example.invalid/img.png','/../word/document.xml','..%2FcustomXml/item1.xml'])
    assert.throws(()=>relationshipTarget('word/_rels/document.xml.rels',target,REL+'image',null,names));
  assert.throws(()=>relationshipTarget('word/_rels/document.xml.rels','https://example.invalid/img.png',REL+'image','External',names));
  assert.throws(()=>relationshipTarget('word/_rels/document.xml.rels','file:///C:/example',REL+'hyperlink','External',names));
  assert.throws(()=>relationshipTarget('word/_rels/document.xml.rels','https://user@example.invalid/',REL+'hyperlink','External',names));
  assert.throws(()=>relationshipTarget('word/_rels/document.xml.rels','../customXml/item1.xml',REL+'oleObject',null,names));
});
test('all families fill only exact cells, one direction marker, date and notes; never signature or clauses',()=>{
  for(const family of ['scanner','phone','computer']){
    for(const direction of ['assign','return']){
      const {review,tables}=fixture(family,direction),plan=planEdits(family,tables,review,'America/Monterrey');
      const slot=(t,r,c)=>plan.find(x=>x.t===t&&x.r===r&&x.c===c);
      assert.equal(slot(0,4,0).value,direction==='assign'?'X':'');
      assert.equal(slot(0,4,2).value,direction==='return'?'X':'');
      assert.equal(slot(0,4,6).value,'17/12/2026');
      assert.equal(slot(0,4,6).mode,family==='phone'?'replaceDate':'blank');
      assert.equal(slot(0,1,1).value,'000001');assert.equal(slot(1,8,0).value,'Synthetic\nnote');
      assert.equal(slot(1,family==='computer'?5:4,family==='computer'?1:0).value,'000123');
      assert.equal(slot(0,0,3),undefined);assert.equal(slot(0,1,3),undefined);assert.equal(slot(0,2,3),undefined);
      assert.ok(plan.every(x=>x.t!==2));assert.equal(new Set(plan.map(x=>[x.t,x.r,x.c].join('-'))).size,plan.length);
      tables[0][0][1]='Already populated';assert.throws(()=>planEdits(family,tables,review,'America/Monterrey'));
    }
  }
  const {review,tables}=fixture('phone');tables[1][5][1]='Wrong label';
  assert.throws(()=>planEdits('phone',tables,review,'America/Monterrey'));
  const f=fixture('phone');f.tables[0][4][6]='not a date';assert.throws(()=>planEdits('phone',f.tables,f.review,'America/Monterrey'));
  const g=fixture('scanner');g.tables[0][4][6]='18/12/2026';assert.throws(()=>planEdits('scanner',g.tables,g.review,'America/Monterrey'));
  assert.equal(movementDate('2026-12-18T00:10:00+00:00','UTC'),'18/12/2026');
  assert.throws(()=>movementDate('invalid','UTC'));
});
