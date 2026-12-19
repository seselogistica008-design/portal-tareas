const test=require('node:test');
const assert=require('node:assert/strict');
const m=require('../assets/inventory-source-map.js');
const text=value=>({type:'text',value});
const header={B:text('FOLIO'),D:text('MARCA'),E:text('MODELO'),H:text('NUMERO SERIE'),G:text('NOMBRE SOTI')};
const scan=rows=>m.classify('ESCANER.xlsx','RENTA',header,rows);
test('19 known sheets with explicit review-only modes',()=>{
  const sheets=m.describe();assert.equal(sheets.length,19);
  assert.equal(sheets.filter(x=>x.mode==='asset').length,11);
  assert.equal(m.classify('PC.xlsm','HISTORICO',{},[]).status,'header_mismatch');
  assert.equal(m.classify('PC.xlsm','Ingreso',{},[]).status,'header_mismatch');
  assert.equal(m.classify('ESCANER.xlsx','BATERIAS',{},[]).status,'header_mismatch');
  assert.equal(m.classify('IMPRESORA.xlsx','CABLE DE LINEA',{},[]).status,'header_mismatch');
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

const headers=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,text(v)]));
test('battery relationship preview distinguishes its serial from the scanner serial',()=>{
  const header=headers({B:'FOLIO',D:'MARCA',E:'MODELO',F:'P/N',G:'NUMERO SERIE',H:'MARCA ESCANER',I:'MODELO ESCANER',K:'NOMBRE SOTI',L:'NUMERO SERIE'});
  const r=m.classify('ESCANER.xlsx','BATERIAS',header,[{B:text('0001'),G:text('BAT001'),L:text('SCN001'),N:text('SYNTHETIC PRIVATE')}]);
  assert.equal(r.status,'relationship_review');assert.deepEqual(r.rows,[]);
  assert.equal(r.specialRows[0].fields.serial_number,'BAT001');assert.equal(r.specialRows[0].fields.parent_serial,'SCN001');
  assert.equal(Object.keys(r.specialRows[0].fields).length,3);
  assert.equal(m.classify('ESCANER.xlsx','BATERIAS',{...header,H:text('OTHER')},[]).status,'header_mismatch');
});
test('SIM preview does not decode or return PIN, chip code, barcode or employee columns',()=>{
  const h=headers({B:'FOLIO',D:'PROVEEDOR',F:'SERIE SIM',I:'NO. TELEFONO',L:'DISPOSITIVO',M:'MODELO',N:'NÚMERO SERIE'});
  const r=m.classify('ESCANER.xlsx','SIM',h,[{F:text('0000123'),I:{type:'number',value:'5200000000'},G:text('PRIVATE'),H:text('PRIVATE'),J:text('PRIVATE'),Q:text('PRIVATE')}]);
  assert.equal(r.status,'sim_review');assert.deepEqual(r.rows,[]);
  assert.deepEqual(Object.keys(r.specialRows[0].fields),['sim_serial']);
  assert.equal(r.specialRows[0].fields.sim_serial,'0000123');
  assert.ok(r.specialRows[0].issues.some(x=>x.code==='sim_identity_review'));
  assert.ok(r.specialRows[0].issues.some(x=>x.code==='non_text_review'));
  const spec=m.describe().find(s=>s.key==='ESCANER.XLSX|SIM');
  assert.ok(['G','H','J','Q'].every(k=>!spec.columns.includes(k)));
});
test('all four stock sheets preserve product clues but never infer quantity from rows or folios',()=>{
  for(const name of ['CABLE ALIMENTACION DC','CABLE DE LINEA','CABLE TRANSF DATOS','ADAPTADOR BASE']){
    const adapter=name==='ADAPTADOR BASE',h=headers(adapter?{B:'FOLIO',C:'DESCRIPCION',D:'MARCA',E:'P/N'}:{B:'FOLIO',C:'DESCRIPCION',D:'P/N'});
    const fields={B:text('002'),C:text('Synthetic'),[adapter?'E':'D']:text('0001')};
    const r=m.classify('IMPRESORA.xlsx',name,h,[fields,fields]);
    assert.equal(r.status,'stock_review');assert.equal(r.rows.length,0);assert.equal(r.specialRows.length,2);
    assert.ok(r.specialRows.every(row=>!Object.hasOwn(row.fields,'quantity')&&row.issues.some(i=>i.code==='quantity_not_provided')));
    assert.equal(r.specialRows[0].fields.part_number,'0001');
  }
});
test('historic and intake PC rows stay isolated; row number reflects header position',()=>{
  const h=headers({A:'FOLIO',C:'MARCA',D:'MODELO',E:'NO. MODELO',F:'SERIE',N:'NOMBRE EQUIPO',U:'TIPO MOV'});
  const r=m.classify('PC.xlsm','HISTORICO',h,[{F:text('0001'),U:text('Synthetic'),O:text('PRIVATE')},{F:text('0001')}]);
  assert.equal(r.status,'history_review');assert.equal(r.specialRows.length,2);assert.equal(r.rows.length,0);
  assert.deepEqual(Object.keys(r.specialRows[0].fields),['serial_number','movement_type']);
  const i=m.classify('PC.xlsm','Ingreso',headers({A:'MARCA',B:'MODELO',C:'NO. MODELO',D:'SERIE',E:'NUM. INV.',F:'NOMBRE EQUIPO'}),[{D:text('0002')}]);
  assert.equal(i.status,'intake_review');assert.equal(i.specialRows[0].row,2);assert.equal(i.rows.length,0);
});

test('only confirmed General positive integer folios become exact text',()=>{
  const h=headers({A:'FOLIO',C:'MARCA',D:'MODELO',E:'NO. MODELO',F:'SERIE',N:'NOMBRE EQUIPO'});
  const num=(value,generalFormat=true)=>({type:'number',value,generalFormat});
  const run=(folio,serial=text('SYNTHETIC001'))=>m.classify('PC.xlsm','COMPUTO',h,[{A:folio,F:serial}]).rows[0];
  for(const val of ['1','42','123456789012345']){
    const row=run(num(val));assert.equal(row.status,'candidate');assert.equal(row.fields.asset_tag,val);assert.equal(row.fields.serial_number,'SYNTHETIC001');
  }
  for(const val of ['0','001','-12','1.0','1e2','1234567890123456']){
    const row=run(num(val));assert.equal(row.status,'review');assert.equal(row.fields.asset_tag,undefined);
  }
  for(const folio of [num('42',false),{type:'number',value:'42'},{...num('42'),formula:true}])assert.equal(run(folio).status,'review');
  assert.equal(run(num('42'),num('1234')).status,'review');
  assert.equal(run(text('00042')).fields.asset_tag,'00042');
});

test('optional descriptive absence markers are informational and never sent as values',()=>{
  for(const marker of ['N/A','N.A.','S/N','SIN ASIGNAR','SIN DATO','No disponible','—','PENDIENTE']){
    const r=scan([{H:text('SYNTH001'),G:text(marker),D:text(marker),E:text('MODEL-1')}]).rows[0];
    assert.equal(r.status,'candidate');assert.equal(r.fields.device_name,undefined);assert.equal(r.fields.brand,undefined);
    assert.deepEqual(r.issues,[]);assert.deepEqual(r.notices.map(n=>n.field),['brand','device_name']);
  }
  const valid=scan([{H:text('SYNTH001'),G:text('PC-N/A-01')}]).rows[0];assert.equal(valid.fields.device_name,'PC-N/A-01');
});
test('identity placeholders and nontext or formula descriptions continue to block',()=>{
  for(const marker of ['S/N','SIN NÚMERO DE SERIE','NO TIENE SERIE','N.D.','---','—']){
    const r=scan([{B:text('0001'),H:text(marker)}]).rows[0];
    assert.equal(r.status,'review');assert.equal(r.fields.serial_number,undefined);assert.ok(r.issues.some(i=>i.code==='identity_missing'));
  }
  assert.equal(scan([{H:text('001'),B:text('N/A')}]).rows[0].status,'review');
  assert.equal(scan([{H:text('001'),G:{type:'number',value:'123'}}]).rows[0].status,'review');
  assert.equal(scan([{H:text('001'),G:{type:'text',value:'N/A',formula:true}}]).rows[0].status,'review');
});

test('zero-padded numeric folios preserve leading zeros without losing precision',()=>{
  const h=headers({A:'FOLIO',C:'MARCA',D:'MODELO',E:'NO. MODELO',F:'SERIE',N:'NOMBRE EQUIPO'});
  const num=(value,extra={})=>({type:'number',value,generalFormat:false,...extra});
  const run=folio=>m.classify('PC.xlsm','COMPUTO',h,[{A:folio,F:text('SYNTHETIC001')}]).rows[0];
  let row=run(num('123',{folioFormat:{kind:'padded',padding:6}}));
  assert.equal(row.status,'candidate');assert.equal(row.fields.asset_tag,'000123');assert.equal(row.issues.length,0);
  assert.equal(run(num('7',{folioFormat:{kind:'padded',padding:6}})).fields.asset_tag,'000007');
  assert.equal(run(num('123456789012345',{folioFormat:{kind:'padded',padding:18}})).fields.asset_tag,'000123456789012345');
  for(const bad of [num('1234567890123456',{folioFormat:{kind:'padded',padding:16}}),num('12.5',{folioFormat:{kind:'padded',padding:6}}),num('-12',{folioFormat:{kind:'padded',padding:6}}),num('123',{folioFormat:{kind:'padded',padding:40}}),num('123')]){
    const r=run(bad);assert.equal(r.status,'review');assert.equal(r.fields.asset_tag,undefined);
    assert.ok(r.issues.some(i=>i.field==='asset_tag'&&i.code==='non_text_review'));
  }
});

test('model_number prefers explicit value and infers only unambiguous parenthesized code from equipment name',()=>{
  const phoneHeaders=headers({A:'FOLIO',C:'MARCA',D:'MODELO',E:'NO. MODELO',H:'SERIE'});
  const run=(model,modelNumber,extraCell)=>{const row={A:text('0001'),C:text('SAMSUNG'),D:text(model),H:text('SER-1')};if(modelNumber!==undefined)row.E=extraCell||text(modelNumber);return m.classify('TELEFONIA V2.xlsx','TELEFONÍA',phoneHeaders,[row]).rows[0];};
  for(const [model,expected] of [['SAMSUNG A565G (SM-A566E)','SM-A566E'],['SAMSUNG A355G (SM-A356E)','SM-A356E']]){
    const r=run(model);assert.equal(r.status,'candidate');assert.equal(r.fields.model_number,expected);assert.deepEqual(r.issues,[]);assert.deepEqual(r.notices,[]);
  }
  assert.equal(run('SAMSUNG A565G (SM-A566E)','SM-EXPLICIT').fields.model_number,'SM-EXPLICIT');
  const placeholder=run('SAMSUNG A565G (SM-A566E)','N/A');
  assert.equal(placeholder.fields.model_number,'SM-A566E');assert.equal(placeholder.notices.some(n=>n.field==='model_number'),false);assert.deepEqual(placeholder.issues,[]);
  for(const model of ['SAMSUNG A565G','SAMSUNG A565G (5G)','SAMSUNG A565G (SM-A566E) extra','SAMSUNG A565G (A566)']){
    const r=run(model);assert.equal(r.fields.model_number,undefined);
  }
  const formula=m.classify('TELEFONIA V2.xlsx','TELEFONÍA',phoneHeaders,[{A:text('0001'),C:text('SAMSUNG'),D:text('SAMSUNG A565G (SM-A566E)'),E:{type:'text',value:'CACHED',formula:true},H:text('SER-2')}]).rows[0];
  assert.equal(formula.fields.model_number,undefined);assert.ok(formula.issues.some(i=>i.field==='model_number'&&i.code==='formula_review'));
  const pcHeaders=headers({A:'FOLIO',C:'MARCA',D:'MODELO',E:'NO. MODELO',F:'SERIE',N:'NOMBRE EQUIPO'});
  const pc=m.classify('PC.xlsm','COMPUTO',pcHeaders,[{A:text('0001'),F:text('PC-SER'),N:text('EQUIPO (OPT-1234)')}]).rows[0];
  assert.equal(pc.fields.model_number,'OPT-1234');
});

test('APLICATIVOS folios receive a stable sheet prefix and keep other phone folios unchanged',()=>{
  const h=headers({A:'FOLIO',C:'MARCA',D:'MODELO',E:'NO. MODELO',H:'SERIE'});
  const base={C:text('OPPO'),D:text('OPPO A38')};
  const result=m.classify('TELEFONIA V2.xlsx','APLICATIVOS',h,[
    {A:{type:'number',value:'1',folioFormat:{kind:'general'}},...base,H:text('APP-SYNTH-1')},
    {A:text('16'),...base,H:text('APP-SYNTH-2')}
  ]);
  assert.equal(result.status,'preview_only');
  assert.deepEqual(result.rows.map(r=>r.fields.asset_tag),['APLICATIVOS-1','APLICATIVOS-16']);
  assert.ok(result.rows.every(r=>r.status==='candidate'&&r.issues.length===0));
  const phone=m.classify('TELEFONIA V2.xlsx','TELEFONÍA',h,[{A:text('1'),...base,H:text('TEL-SYNTH-1')}]);
  assert.equal(phone.rows[0].fields.asset_tag,'1');
  const placeholder=m.classify('TELEFONIA V2.xlsx','APLICATIVOS',h,[{A:text('N/A'),...base,H:text('APP-SYNTH-3')}]).rows[0];
  assert.equal(placeholder.status,'review');assert.equal(placeholder.fields.asset_tag,undefined);
  const tooLong=m.classify('TELEFONIA V2.xlsx','APLICATIVOS',h,[{A:text('9'.repeat(120)),...base,H:text('APP-SYNTH-4')}]).rows[0];
  assert.equal(tooLong.status,'review');assert.ok(tooLong.issues.some(i=>i.field==='asset_tag'&&i.code==='invalid_text'));
});
