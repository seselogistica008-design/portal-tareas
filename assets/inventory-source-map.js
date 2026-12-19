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
  function add(file,sheet,category,columns,headerRow=2,mode='asset',headerChecks=[],tagPrefix=null){
    maps[norm(file)+'|'+norm(sheet)]={category,columns,headerRow,mode,headerChecks,tagPrefix};
  }
  const m=(col,header)=>[col,header];
  const scanner={asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('H','NUMERO SERIE'),device_name:m('G','NOMBRE SOTI')};
  for(const sheet of ['ESCANER','RENTA','PRUEBA'])add('ESCANER.xlsx',sheet,'scanner',scanner);
  add('ESCANER.xlsx','BATERIAS','battery',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),part_number:m('F','P/N'),serial_number:m('G','NUMERO SERIE'),parent_serial:m('L','NUMERO SERIE')},2,'relationship_review',[m('H','MARCA ESCANER'),m('I','MODELO ESCANER'),m('K','NOMBRE SOTI')]);
  add('ESCANER.xlsx','SIM','sim',{asset_tag:m('B','FOLIO'),provider:m('D','PROVEEDOR'),sim_serial:m('F','SERIE SIM'),phone_number:m('I','NO. TELEFONO'),parent_serial:m('N','NÚMERO SERIE')},2,'sim_review',[m('L','DISPOSITIVO'),m('M','MODELO')]);
  const phone={asset_tag:m('A','FOLIO'),brand:m('C','MARCA'),model:m('D','MODELO'),model_number:m('E','NO. MODELO'),serial_number:m('H','SERIE')};
  add('TELEFONIA V2.xlsx','TELEFONÍA','phone',phone);
  add('TELEFONIA V2.xlsx','APLICATIVOS','phone',phone,2,'asset',[],'APLICATIVOS-');
  add('TABLET.xlsx','TABLET','tablet',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('F','NUMERO SERIE')});
  add('PC.xlsm','COMPUTO','computer',{asset_tag:m('A','FOLIO'),brand:m('C','MARCA'),model:m('D','MODELO'),model_number:m('E','NO. MODELO'),serial_number:m('F','SERIE'),device_name:m('N','NOMBRE EQUIPO')});
  add('PC.xlsm','HISTORICO','computer',{asset_tag:m('A','FOLIO'),brand:m('C','MARCA'),model:m('D','MODELO'),model_number:m('E','NO. MODELO'),serial_number:m('F','SERIE'),device_name:m('N','NOMBRE EQUIPO'),movement_type:m('U','TIPO MOV')},2,'history_review');
  add('PC.xlsm','Ingreso','computer',{brand:m('A','MARCA'),model:m('B','MODELO'),model_number:m('C','NO. MODELO'),serial_number:m('D','SERIE'),asset_tag:m('E','NUM. INV.'),device_name:m('F','NOMBRE EQUIPO')},1,'intake_review');
  add('CARGADOR Y BATERIA ESCANER.xlsx','CARGADOR','charger',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('G','NUMERO SERIE')});
  add('CARGADOR Y BATERIA ESCANER.xlsx','BATERIA','battery',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('F','NUMERO SERIE')});
  add('CARGADOR Y BATERIA ESCANER.xlsx','ADAPTADORES DE CORRIENTE','accessory',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('F','N° DE SERIE')});
  add('IMPRESORA.xlsx','IMPRESORA','printer',{asset_tag:m('B','FOLIO'),brand:m('D','MARCA'),model:m('E','MODELO'),serial_number:m('G','NUMERO SERIE')});
  for(const sheet of ['CABLE ALIMENTACION DC','CABLE DE LINEA','CABLE TRANSF DATOS'])add('IMPRESORA.xlsx',sheet,'accessory',{asset_tag:m('B','FOLIO'),label:m('C','DESCRIPCION'),part_number:m('D','P/N')},2,'stock_review');
  add('IMPRESORA.xlsx','ADAPTADOR BASE','accessory',{asset_tag:m('B','FOLIO'),label:m('C','DESCRIPCION'),brand:m('D','MARCA'),part_number:m('E','P/N')},2,'stock_review');
  const maxLength={asset_tag:120,brand:120,model:160,serial_number:180,model_number:160,device_name:160,part_number:180,parent_serial:180,sim_serial:180,phone_number:16,provider:120,movement_type:80,label:160};
  const optionalDescriptions=new Set(['brand','model','model_number','device_name']);
  function isPlaceholder(value){
    if(typeof value!=='string')return false;
    const v=norm(value);
    return /^(?:N[./ ]?A\.?|S[./ ]?N\.?|N[./ ]?D\.?|SIN (?:SERIE|NUMERO(?: DE SERIE)?|DATO(?:S)?|NOMBRE|ASIGNAR|INFORMACION)|NO (?:APLICA|DISPONIBLE|ASIGNADO|REGISTRADO|TIENE(?: SERIE)?)|POR ASIGNAR|PENDIENTE|DESCONOCIDO|[-–—]+)$/.test(v);
  }
  function numericFolioText(c){
    if(!c||c.type!=='number'||typeof c.value!=='string')return null;
    const raw=c.value.trim();
    if(!/^[0-9]{1,15}$/.test(raw))return null;
    const format=c.folioFormat||(c.generalFormat===true?{kind:'general'}:null);
    if(!format)return null;
    if(format.kind==='general'||format.kind==='integer'){
      if(!/^[1-9][0-9]{0,14}$/.test(raw))return null;
      return raw;
    }
    if(format.kind==='padded'){
      const width=Number(format.padding);
      if(!Number.isInteger(width)||width<1||width>30)return null;
      return raw.padStart(width,'0');
    }
    return null;
  }
  function extractModelNumber(text){
    if(typeof text!=='string')return null;
    const match=/\(([^()]+)\)\s*$/.exec(text.trim());
    if(!match)return null;
    const code=match[1].trim();
    if(!/^[A-Za-z0-9]{1,12}(?:[-/][A-Za-z0-9]{1,20})+$/.test(code))return null;
    if(!/[A-Za-z]/.test(code)||!/\d/.test(code))return null;
    return code;
  }
  function inferModelNumber(fields){
    const values=[fields.device_name,fields.model].filter(v=>typeof v==='string'&&v.trim());
    const found=new Set();
    for(const value of values){const code=extractModelNumber(value);if(code)found.add(code);}
    if(found.size!==1)return null;
    return Array.from(found)[0];
  }
  const cell=(row,col)=>row&&own(row,col)?row[col]:null;
  function isHeader(mapping,row,includeContext=true){
    return [...Object.values(mapping.columns),...(includeContext?mapping.headerChecks:[])].every(([col,label])=>{
      const c=cell(row,col);
      return c&&c.type==='text'&&!c.formula&&norm(c.value)===norm(label);
    });
  }
  function classify(file,sheet,header,rows){
    const mapping=maps[norm(file)+'|'+norm(sheet)];
    if(!mapping)return {status:'unsupported_sheet',rows:[]};
    if(!isHeader(mapping,header))return {status:'header_mismatch',rows:[]};
    const special=mapping.mode!=='asset';
    if(!Array.isArray(rows)||rows.length>10000)throw new RangeError('Invalid row count');
    const result=[];
    rows.forEach((row,index)=>{
      if(!row||typeof row!=='object'||Array.isArray(row))throw new TypeError('Invalid row');
      if(isHeader(mapping,row,false))return;
      const fields=Object.create(null),issues=[],notices=[];
      let meaningful=false;
      for(const [key,[col]] of Object.entries(mapping.columns)){
        const c=cell(row,col);
        if(!c)continue;
        if(c.formula){meaningful=true;issues.push({field:key,code:'formula_review'});continue;}
        if(c.type==='blank'||(c.type==='text'&&typeof c.value==='string'&&!c.value.trim()))continue;
        meaningful=true;
        // Only a valid numeric folio in a recognized General/integer/zero-padded
        // cell format may become text. Serials, ICCID, IMEI, phones and other
        // identifiers are never coerced, and no digit is guessed or rounded.
        const textValue=c.type==='text'&&typeof c.value==='string'?c.value:(key==='asset_tag'?numericFolioText(c):null);
        if(textValue===null||typeof textValue!=='string'){
          issues.push({field:key,code:'non_text_review'});continue;
        }
        let v=textValue.trim();
        if(v.length>maxLength[key]||/[\u0000-\u001f\u007f]/.test(v)){
          issues.push({field:key,code:'invalid_text'});continue;
        }
        if(isPlaceholder(v)){
          // Omit only recognized absence markers in optional descriptive
          // fields for basic assets and new-only intake. Never clear a field.
          if((mapping.mode==='asset'||mapping.mode==='intake_review')&&optionalDescriptions.has(key))
            notices.push({field:key,code:'optional_placeholder_omitted'});
          else issues.push({field:key,code:'placeholder_review'});
          continue;
        }
        if(key==='asset_tag'&&mapping.tagPrefix){
          v=mapping.tagPrefix+v;
          if(v.length>maxLength[key]){issues.push({field:key,code:'invalid_text'});continue;}
        }
        if(key==='phone_number'&&!/^[+]?[0-9]{7,15}$/.test(v)){issues.push({field:key,code:'phone_format_review'});continue;}
        fields[key]=v;
      }
      // Explicit model_number wins. Only when it is absent (blank or optional
      // absence marker) and unambiguous, derive it from the equipment name.
      if(!fields.model_number&&!issues.some(i=>i.field==='model_number')){
        const inferred=inferModelNumber(fields);
        if(inferred){
          fields.model_number=inferred;
          for(let i=notices.length-1;i>=0;i--)if(notices[i].field==='model_number'&&notices[i].code==='optional_placeholder_omitted')notices.splice(i,1);
        }
      }
      if(!meaningful)return;
      if(special){
        if(mapping.mode==='stock_review'){
          issues.push({field:'quantity',code:'quantity_not_provided'});
          if(!fields.label)issues.push({field:'label',code:'product_label_missing'});
        }else if(mapping.mode==='sim_review'){
          issues.push({field:'sim_serial',code:'sim_identity_review'});
          if(!fields.parent_serial)issues.push({field:'parent_serial',code:'parent_identity_missing'});
        }else{
          if(!fields.serial_number)issues.push({field:'serial_number',code:'identity_missing'});
          if(mapping.mode==='relationship_review'&&!fields.parent_serial)issues.push({field:'parent_serial',code:'parent_identity_missing'});
        }
      }else if(!fields.serial_number)issues.push({field:'serial_number',code:'identity_missing'});
      result.push({row:mapping.headerRow+1+index,category:mapping.category,fields,issues,notices,status:special||issues.length?'review':'candidate'});
    });
    // Special rows are isolated; historical repeats and multiple units of a
    // product are not deduplicated, and never become basic asset candidates.
    if(special)return {status:mapping.mode,rows:[],specialRows:result};
    // Within this worksheet, any repeated primary serial is a review. No
    // automatic merging; cross-file deduplication remains a separate step.
    const counts=new Map();
    for(const r of result)if(r.fields.serial_number){const k=r.fields.serial_number.toUpperCase();counts.set(k,(counts.get(k)||0)+1);}
    for(const r of result)if(r.fields.serial_number&&counts.get(r.fields.serial_number.toUpperCase())>1){
      r.issues.push({field:'serial_number',code:'duplicate_in_sheet'});r.status='review';
    }
    return {status:'preview_only',rows:result};
  }
  function describe(){return Object.entries(maps).map(([key,v])=>({key,category:v.category,mode:v.mode,headerRow:v.headerRow,columns:Object.values(v.columns).map(x=>x[0]),headerColumns:v.headerChecks.map(x=>x[0])}));}
  return Object.freeze({classify,describe,isPlaceholder});
});
