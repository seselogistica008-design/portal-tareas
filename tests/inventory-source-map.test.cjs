const test=require('node:test');
const assert=require('node:assert/strict');
const m=require('../assets/inventory-source-map.js');
const text=value=>({type:'text',value});
const header={B:text('FOLIO'),D:text('MARCA'),E:text('MODELO'),H:text('NUMERO SERIE'),G:text('NOMBRE SOTI')};
const scan=rows=>m.classify('ESCANER.xlsx','RENTA',header,rows);
test('19 known sheets with explicit review-only modes',()=>{
  const sheets=m.describe();assert.equal(sheets.length,19);
  assert.equal(sheets.filter(x=>x.mode==='asset').length,11);
  assert.equal(m.classify('PC.xlsm','HISTORICO',{},[]).status,'history_review');
  assert.equal(m.classify('PC.xlsm','Ingreso',{},[]).status,'intake_review');
  assert.equal(m.classify('ESCANER.xlsx','BATERIAS',{},[]).status,'relationship_review');
  assert.equal(m.classify('IMPRESORA.xlsx','CABLE DE LINEA',{},[]).status,'stock_review');
});
test('header mismatch and unknown sheets fail closed',()=>{
  assert.equal(m.classify('ESCANER.xlsx','RENTA',{...header,H:text('OTRO')},[]).status,'header_mismatch');
  assert.equal(m.classify('ESCANER.xlsx','OTRA',header,[]).status,'unsupported_sheet');
});
test('primary serial selected, accessory and secrets excluded',()=>{
  const r=scan([{B:text('001'),D:text('Synthetic'),H:text('0001'),AD:text('ACCESSORY'),S:text('dummy')}]).rows[0];
  assert.equal(r.status,'candidate');assert.equal(r.fields.serial_number,'0001');
  assert.equal(r.fields.asset_tag,'001');
  assert.deepEqual(Object.keys(r.fields).sort(),['asset_tag','brand','serial_number']);
});
test('formulas, numeric identifiers and blanks require review without coercion',()=>{
  const r=scan([{H:{type:'number',value:'1234567890123450000'},D:{type:'text',value:'cached',formula:true}}]).rows[0];
  assert.equal(r.status,'review');assert.equal(r.fields.serial_number,undefined);assert.equal(r.fields.brand,undefined);
  assert.ok(r.issues.some(x=>x.code==='formula_review'));
  assert.ok(r.issues.some(x=>x.code==='identity_missing'));
});
test('repeated headings and blanks skipped; same serial never merged',()=>{
  const result=scan([header,{}, {H:text('AbC')},{H:text('abc')}]);
  assert.equal(result.rows.length,2);
  assert.equal(result.rows[0].row,5);
  assert.ok(result.rows.every(r=>r.status==='review'&&r.issues.some(x=>x.code==='duplicate_in_sheet')));
});
test('battery without usable serial is not automatically an asset',()=>{
  const h={B:text('FOLIO'),D:text('MARCA'),E:text('MODELO'),F:text('NUMERO SERIE')};
  const r=m.classify('CARGADOR Y BATERIA ESCANER.xlsx','BATERIA',h,[{B:text('001'),F:text('SIN SERIE')}]).rows[0];
  assert.equal(r.status,'review');
});
