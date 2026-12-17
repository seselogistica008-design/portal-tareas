/* Phase 2: positional mappings verified against source headers, no source rows
 * embedded. Pure adapter for a future XLSX reader; never executes formulas or
 * macros, never writes DB, never returns raw rows or secret columns.
 * Reader must provide sparse objects keyed by Excel column letters:
 * { A:{type:'text',value:'...'}, B:{type:'number',value:'...'}, ... }.
 * Formula cells must carry formula:true even if cached text exists.
 */
(function(root,factory){
  'use strict';const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.InventorySourceMap=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const norm=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/\s+/g,' ');
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const maps=Object.create(null);
  function add(file,sheet,category,columns,headerRow=2,mode='asset'){
    maps[norm(file)+'|'+norm(sheet)]={category,columns,headerRow,mode};
  }
  const m=(col,header)=>[col,header];
  const scanner={asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('H','NUMERO SERIE'),device_name:m('G','NOMBRE SOTI')};
  for(const sheet of ['ESCANER','RENTA','PRUEBA'])add('ESCANER.xlsx',sheet,'scanner',scanner);
  add('ESCANER.xlsx','BATERIAS','battery',{},2,'relationship_review');
  add('ESCANER.xlsx','SIM','sim',{},2,'sim_review');
  const phone={asset_tag:m('A','FOLIO'),brand:m('C','MARCA'),model:m('D','MODELO'),model_number:m('E','NO. MODELO'),serial_number:m('H','SERIE')};
  for(const sheet of ['TELEFONÍA','APLICATIVOS'])add('TELEFONIA V2.xlsx',sheet,'phone',phone);
  add('TABLET.xlsx','TABLET','tablet',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('F','NUMERO SERIE')});
  add('PC.xlsm','COMPUTO','computer',{asset_tag:m('A','FOLIO'),brand:m('C','MARCA'),model:m('D','MODELO'),model_number:m('E','NO. MODELO'),serial_number:m('F','SERIE'),device_name:m('N','NOMBRE EQUIPO')});
  add('PC.xlsm','HISTORICO','computer',{},2,'history_review');
  add('PC.xlsm','Ingreso','computer',{},1,'intake_review');
  add('CARGADOR Y BATERIA ESCANER.xlsx','CARGADOR','charger',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('G','NUMERO SERIE')});
  add('CARGADOR Y BATERIA ESCANER.xlsx','BATERIA','battery',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('F','NUMERO SERIE')});
  add('CARGADOR Y BATERIA ESCANER.xlsx','ADAPTADORES DE CORRIENTE','accessory',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('F','N° DE SERIE')});
  add('IMPRESORA.xlsx','IMPRESORA','printer',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('G','NUMERO SERIE')});
  for(const sheet of ['CABLE ALIMENTACION DC','CABLE DE LINEA','CABLE TRANSF DATOS','ADAPTADOR BASE'])add('IMPRESORA.xlsx',sheet,'accessory',{},2,'stock_review');
  const maxLength={asset_tag:120,brand:120,model:160,serial_number:180,model_number:160,device_name:160};
  const cell=(row,col)=>row&&own(row,col)?row[col]:null;
  function isHeader(mapping,row){
    return Object.values(mapping.columns).every(([col,label])=>{
      const c=cell(row,col);
      return c&&c.type==='text'&&!c.formula&&norm(c.value)===norm(label);
    });
  }
  function classify(file,sheet,header,rows){
    const mapping=maps[norm(file)+'|'+norm(sheet)];
    if(!mapping)return {status:'unsupported_sheet',rows:[]};
    if(mapping.mode!=='asset')return {status:mapping.mode,rows:[]};
    if(!isHeader(mapping,header))return {status:'header_mismatch',rows:[]};
    if(!Array.isArray(rows)||rows.length>10000)throw new RangeError('Invalid row count');
    const result=[];
    rows.forEach((row,index)=>{
      if(!row||typeof row!=='object'||Array.isArray(row))throw new TypeError('Invalid row');
      if(isHeader(mapping,row))return;
      const fields=Object.create(null),issues=[];
      let meaningful=false;
      for(const [key,[col]] of Object.entries(mapping.columns)){
        const c=cell(row,col);
        if(!c)continue;
        if(c.formula){meaningful=true;issues.push({field:key,code:'formula_review'});continue;}
        if(c.type==='blank'||(c.type==='text'&&typeof c.value==='string'&&!c.value.trim()))continue;
        meaningful=true;
        if(c.type!=='text'||typeof c.value!=='string'){
          // Never fabricate lost leading zeros / rounded long identifiers.
          issues.push({field:key,code:'non_text_review'});continue;
        }
        const v=c.value.trim();
        if(v.length>maxLength[key]||/[\u0000-\u001f\u007f]/.test(v)){
          issues.push({field:key,code:'invalid_text'});continue;
        }
        if(/^(?:N\/?A|S\/?N|SIN SERIE|SIN NUMERO|NO APLICA|NO DISPONIBLE|-)$/i.test(v)){
          issues.push({field:key,code:'placeholder_review'});continue;
        }
        fields[key]=v;
      }
      if(!meaningful)return;
      if(!fields.serial_number)issues.push({field:'serial_number',code:'identity_missing'});
      result.push({row:mapping.headerRow+1+index,category:mapping.category,fields,issues,status:issues.length?'review':'candidate'});
    });
    // Within this worksheet, any repeated primary serial is a review. No
    // automatic merging; cross-file deduplication remains a separate step.
    const counts=new Map();
    for(const r of result)if(r.fields.serial_number){const k=r.fields.serial_number.toUpperCase();counts.set(k,(counts.get(k)||0)+1);}
    for(const r of result)if(r.fields.serial_number&&counts.get(r.fields.serial_number.toUpperCase())>1){
      r.issues.push({field:'serial_number',code:'duplicate_in_sheet'});r.status='review';
    }
    return {status:'preview_only',rows:result};
  }
  function describe(){return Object.entries(maps).map(([key,v])=>({key,category:v.category,mode:v.mode,headerRow:v.headerRow,columns:Object.values(v.columns).map(x=>x[0])}));}
  return Object.freeze({classify,describe});
});
