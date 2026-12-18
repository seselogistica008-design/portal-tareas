/* Produce a local, unsigned DOCX draft by filling exact slots in a reviewed
 * private template. No conversion service, network, library upload or rendering. */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./inventory-workbook.js'),require('./inventory-responsiva.js'));
  else root.InventoryResponsivaDocx=factory(root.InventoryWorkbook,root.InventoryResponsiva);
})(typeof globalThis!=='undefined'?globalThis:this,function(workbook,reviewer){
  'use strict';
  const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',CT='http://schemas.openxmlformats.org/package/2006/content-types';
  const PKG='http://schemas.openxmlformats.org/package/2006/relationships',REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const SVG='http://www.w3.org/2000/svg',XML='http://www.w3.org/XML/1998/namespace',MAX=20*1024*1024;
  const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
  const fail=msg=>{throw new Error(msg||'Plantilla no compatible para rellenado local.');};
  const marker=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const partAllowed=n=>typeof n==='string'&&(
    n==='[Content_Types].xml'||n==='_rels/.rels'||
    /^word\/(?:document|styles|numbering|settings|webSettings|fontTable|footnotes|endnotes|header[1-9]\d*|footer[1-9]\d*)\.xml$/.test(n)||
    /^word\/_rels\/(?:document|header[1-9]\d*|footer[1-9]\d*|footnotes|endnotes)\.xml\.rels$/.test(n)||
    /^word\/theme\/theme[1-9]\d*\.xml$/.test(n)||/^word\/media\/image[1-9]\d*\.(?:png|svg|jpe?g)$/.test(n)||
    /^customXml\/item(?:Props)?[1-9]\d*\.xml$/.test(n)||/^customXml\/_rels\/item[1-9]\d*\.xml\.rels$/.test(n)||
    /^docProps\/(?:core|app|custom)\.xml$/.test(n)||n==='docMetadata/LabelInfo.xml');
  const typeAllowed=t=>['image/png','image/jpeg','image/svg+xml','application/xml','application/vnd.ms-office.classificationlabels+xml',
    'application/vnd.openxmlformats-package.relationships+xml','application/vnd.openxmlformats-package.core-properties+xml'].includes(t)||
    /^application\/vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.(?:document\.main|numbering|styles|settings|webSettings|footnotes|endnotes|header|footer|fontTable)|customXmlProperties|theme|extended-properties|custom-properties)\+xml$/.test(t);
  const ordinary=new Set(['officeDocument','webSettings','image','footer','header','customXml','customXmlProps','settings','styles','numbering','theme','endnotes','footnotes','fontTable','extended-properties','custom-properties','hyperlink']);
  function relationshipTarget(source,target,type,mode,names){
    if(!partAllowed(source)||typeof target!=='string'||!target||/[\x00-\x20\x7f\\]/.test(target))fail('Relación OOXML no verificable.');
    const known=(type.startsWith(REL+'/')&&ordinary.has(type.slice(REL.length+1)))||
      type==='http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties'||
      type==='http://schemas.microsoft.com/office/2020/02/relationships/classificationlabels';
    if(!known)fail('Tipo de relación no admitido.');
    if(mode==='External'){
      // Preserve the original ordinary HTTPS hyperlink, never follow it.
      if(source!=='word/_rels/document.xml.rels'||type!==REL+'/hyperlink')fail('Relación externa no admitida.');
      let u;try{u=new URL(target);}catch(_){fail('Enlace original no válido.');}
      if(u.protocol!=='https:'||u.username||u.password||!u.hostname)fail('Enlace original no admitido.');
      return null;
    }
    if(mode!==null&&mode!==''&&mode!=='Internal'||/[?#:%]/.test(target)||target.startsWith('//'))fail('Ruta OOXML no admitida.');
    if(type===REL+'/hyperlink')fail('Relación de enlace no admitida.');
    const split=source.split('/'),base=source==='_rels/.rels'?[]:split.slice(0,-2);
    if(source!=='_rels/.rels'&&!names.has([...base,split.at(-1).slice(0,-5)].join('/')))fail('Parte de origen no encontrada.');
    const parts=target.startsWith('/')?[]:[...base];
    for(const p of target.replace(/^\//,'').split('/')){
      if(p==='..'){if(!parts.length)fail('Ruta fuera del paquete.');parts.pop();}
      else if(p==='.'||!p)fail('Ruta OOXML no admitida.');
      else parts.push(p);
    }
    const resolved=parts.join('/');
    if(!partAllowed(resolved)||!names.has(resolved))fail('Destino OOXML no encontrado.');
    return resolved;
  }
  const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  function crc32(bytes){let c=0xffffffff;for(const v of bytes)c=crcTable[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
  // Stored ZIP32. The part payloads, except edited document.xml, remain byte-identical.
  function writeZip(parts){
    if(!(parts instanceof Map)||!parts.size||parts.size>512)fail('Paquete fuera de límites.');
    const entries=[];let localSize=0,centralSize=0;
    for(const [name,bytes] of parts){
      if(!partAllowed(name)||!(bytes instanceof Uint8Array)||bytes.length>8*1024*1024)fail('Parte no compatible.');
      const n=encoder.encode(name);if(!n.length||n.length>65535)fail();
      entries.push({n,bytes,crc:crc32(bytes),offset:localSize});localSize+=30+n.length+bytes.length;centralSize+=46+n.length;
      if(localSize+centralSize+22>MAX)fail('Borrador supera 20 MB.');
    }
    const output=new Uint8Array(localSize+centralSize+22),v=new DataView(output.buffer);
    const u16=(p,n)=>v.setUint16(p,n,true),u32=(p,n)=>v.setUint32(p,n,true);
    let cent=localSize;
    for(const e of entries){
      let p=e.offset;u32(p,0x04034b50);u16(p+4,20);u16(p+6,0x800);u16(p+12,0x21);
      u32(p+14,e.crc);u32(p+18,e.bytes.length);u32(p+22,e.bytes.length);u16(p+26,e.n.length);
      output.set(e.n,p+30);output.set(e.bytes,p+30+e.n.length);
      p=cent;u32(p,0x02014b50);u16(p+4,20);u16(p+6,20);u16(p+8,0x800);u16(p+14,0x21);
      u32(p+16,e.crc);u32(p+20,e.bytes.length);u32(p+24,e.bytes.length);u16(p+28,e.n.length);u32(p+42,e.offset);
      output.set(e.n,p+46);cent+=46+e.n.length;
    }
    u32(cent,0x06054b50);u16(cent+8,entries.length);u16(cent+10,entries.length);u32(cent+12,centralSize);u32(cent+16,localSize);
    return output.buffer;
  }
  const children=(n,tag)=>Array.from(n.children).filter(x=>x.namespaceURI===W&&x.localName===tag);
  const texts=n=>Array.from(n.getElementsByTagNameNS(W,'t')).map(x=>x.textContent).join('');
  function parseXml(bytes,ns=null,tag=null){
    const raw=decoder.decode(bytes);
    if(/<!\s*(?:DOCTYPE|ENTITY)|<\?xml-stylesheet/i.test(raw)||typeof DOMParser!=='function')fail('XML no admitido.');
    const doc=new DOMParser().parseFromString(raw,'application/xml'),el=doc.documentElement;
    if(!el||doc.getElementsByTagNameNS('*','parsererror').length||ns!==null&&el.namespaceURI!==ns||tag!==null&&el.localName!==tag)fail('XML no compatible.');
    return doc;
  }
  function inspectSvg(bytes){
    const doc=parseXml(bytes,SVG,'svg');
    const allowed=new Set(['svg','g','path','style','rect','circle','ellipse','line','polyline','polygon','title','desc']);
    for(const el of [doc.documentElement,...doc.documentElement.getElementsByTagName('*')]){
      if(el.namespaceURI!==SVG||!allowed.has(el.localName))fail('SVG contiene componentes no admitidos.');
      for(const at of el.attributes){
        if(at.localName==='href'||/^on/i.test(at.localName)||/url\s*\(|javascript:|@import|expression\s*\(|\\/i.test(at.value))fail('Recurso SVG no admitido.');
      }
      if(el.localName==='style'&&/url\s*\(|@|javascript:|expression\s*\(|\\/i.test(el.textContent))fail('Estilo SVG no admitido.');
    }
  }
  const pageField=v=>/^(?:PAGE|NUMPAGES|SECTIONPAGES)(?:\s+\\\*\s+(?:MERGEFORMAT|Arabic))?$/i.test(v.trim());
  function inspectWord(doc,name){
    for(const tag of ['object','altChunk','subDoc','control','dataBinding','attachedTemplate','mailMerge','updateFields','ins','del','trackRevisions','documentProtection'])
      if(doc.getElementsByTagNameNS(W,tag).length)fail('El original contiene controles, revisión o protección no compatibles.');
    const fields=Array.from(doc.getElementsByTagNameNS(W,'instrText')),markers=Array.from(doc.getElementsByTagNameNS(W,'fldChar'));
    if(doc.getElementsByTagNameNS(W,'fldSimple').length||fields.some(n=>!pageField(n.textContent))||
      (fields.length||markers.length)&&!/^word\/footer[1-9]\d*\.xml$/.test(name))fail('Campo dinámico no admitido.');
    if(markers.length){
      // Only simple page-number fields, no nested or split instructions.
      let stage=0,seen=0;
      for(const el of doc.getElementsByTagNameNS(W,'*')){
        if(el.localName==='fldChar'){
          const kind=el.getAttributeNS(W,'fldCharType');
          if(kind==='begin'&&stage===0)stage=1;
          else if(kind==='separate'&&stage===2)stage=3;
          else if(kind==='end'&&(stage===2||stage===3)){stage=0;seen++;}
          else fail('Secuencia de campo no admitida.');
        }else if(el.localName==='instrText'){
          if(stage!==1||!pageField(el.textContent))fail('Instrucción no admitida.');stage=2;
        }
      }
      if(stage||seen!==fields.length)fail('Campo incompleto.');
    }else if(fields.length)fail('Campo incompleto.');
  }
  async function inspectPackage(zip){
    const names=new Set(zip.names()),parts=new Map();
    if(!names.has('word/document.xml')||!names.has('[Content_Types].xml')||!names.has('_rels/.rels')||!names.has('word/_rels/document.xml.rels'))fail('Paquete incompleto.');
    for(const name of names){if(!partAllowed(name))fail('Parte no admitida en la plantilla.');parts.set(name,await zip.read(name));}
    const types=parseXml(parts.get('[Content_Types].xml'),CT,'Types');
    const defaults=new Map(),overrides=new Map();
    for(const e of types.documentElement.children){
      const type=e.getAttribute('ContentType');
      if(e.namespaceURI!==CT||!typeAllowed(type))fail('Tipo de contenido no admitido.');
      if(e.localName==='Default'){
        const ext=e.getAttribute('Extension');if(!ext||defaults.has(ext)||!/^[a-z0-9]+$/.test(ext))fail();defaults.set(ext,type);
      }else if(e.localName==='Override'){
        const pn=e.getAttribute('PartName')||'',n=pn.slice(1);if(!pn.startsWith('/')||!names.has(n)||overrides.has(n))fail();overrides.set(n,type);
      }else fail();
    }
    let document=null;
    for(const [name,bytes] of parts){
      if(name==='[Content_Types].xml')continue;
      const ext=name.split('.').at(-1),type=overrides.get(name)||defaults.get(ext);
      if(!typeAllowed(type))fail('Tipo de parte no verificable.');
      if(name.endsWith('.rels')){
        if(type!=='application/vnd.openxmlformats-package.relationships+xml')fail();
        const doc=parseXml(bytes,PKG,'Relationships'),ids=new Set();
        for(const e of doc.documentElement.children){
          const id=e.getAttribute('Id');if(e.namespaceURI!==PKG||e.localName!=='Relationship'||!id||ids.has(id))fail('Relación duplicada.');
          ids.add(id);relationshipTarget(name,e.getAttribute('Target'),e.getAttribute('Type')||'',e.getAttribute('TargetMode'),names);
        }
      }else if(ext==='svg'){if(type!=='image/svg+xml')fail();inspectSvg(bytes);}
      else if(ext==='png'){
        if(type!=='image/png'||bytes.length<8||![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))fail('Imagen no compatible.');
      }else if(ext==='jpg'||ext==='jpeg'){
        if(type!=='image/jpeg'||bytes.length<3||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)fail('Imagen no compatible.');
      }else if(ext==='xml'){
        if(!type.endsWith('+xml')&&type!=='application/xml')fail();
        const doc=parseXml(bytes);if(name.startsWith('word/'))inspectWord(doc,name);
        if(name==='word/document.xml'){if(doc.documentElement.namespaceURI!==W||doc.documentElement.localName!=='document')fail();document=doc;}
      }else fail();
    }
    if(!document)fail();return {parts,document};
  }
  function movementDate(eventAt,timeZone){
    if(typeof eventAt!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(eventAt)||!Number.isFinite(Date.parse(eventAt))||typeof timeZone!=='string'||!timeZone)fail('Fecha registrada no verificable.');
    const parts=Object.fromEntries(new Intl.DateTimeFormat('es-MX',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(eventAt)).map(p=>[p.type,p.value]));
    if(!/^\d{2}$/.test(parts.day)||!/^\d{2}$/.test(parts.month)||!/^\d{4}$/.test(parts.year))fail('Fecha no compatible.');
    return parts.day+'/'+parts.month+'/'+parts.year;
  }
  // Matrix indexes are physical w:tc indexes, not visual grid columns.
  function planEdits(family,tableTexts,review,timeZone){
    if(!review||review.family!==family||!['assign','return'].includes(review.direction))fail('Movimiento no verificable.');
    const fields=reviewer.validateFields(family,review.fields);
    if(!Array.isArray(tableTexts)||tableTexts.length!==3)fail('Tablas inesperadas.');
    for(const [i,counts] of [[0,[4,4,4,3,7]],[1,[2,2,2,2,2,3,3,1,1]]]){
      const t=tableTexts[i];if(!Array.isArray(t)||t.length!==counts.length||!counts.every((n,r)=>Array.isArray(t[r])&&t[r].length===n&&t[r].every(x=>typeof x==='string')))fail('Estructura de tablas distinta al original.');
    }
    const read=(t,r,c)=>tableTexts[t][r][c],assertLabel=(t,r,c,label)=>{if(marker(read(t,r,c))!==label)fail('Etiqueta de campo no coincidente.');};
    const edits=[];
    function blank(t,r,c,value,mode='blank'){if(read(t,r,c).trim())fail('El original tiene datos en un campo que debe estar vacío.');edits.push({t,r,c,mode,value});}
    function append(r,c,label,key){assertLabel(1,r,c,label);edits.push({t:1,r,c,mode:'append',value:fields[key]});}
    assertLabel(0,0,0,'NOMBREYAPELLIDOS');assertLabel(0,1,0,'DNI');assertLabel(0,2,0,'EMPRESA');assertLabel(0,0,3,'FIRMA');
    for(const [r,key] of [[0,'employee_name'],[1,'dni'],[2,'company']])blank(0,r,1,fields[key]);
    assertLabel(0,4,1,'ENTREGA');assertLabel(0,4,3,'DEVOLUCION');assertLabel(0,4,5,'FECHA');
    blank(0,4,0,review.direction==='assign'?'X':'');blank(0,4,2,review.direction==='return'?'X':'');
    const oldDate=read(0,4,6).trim();
    if(oldDate&&(family!=='phone'||!/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(oldDate)))fail('La fecha del original no es un campo compatible.');
    edits.push({t:0,r:4,c:6,mode:oldDate?'replaceDate':'blank',value:movementDate(review.eventAt,timeZone)});
    append(2,0,'MARCA','brand');append(3,0,'MODELO','model');
    if(family==='computer'){
      assertLabel(1,1,1,'CARGADOR');append(4,0,'NOMODELO','model_number');
      append(5,1,'SN','serial_number');append(6,1,'NOMBREPC','device_name');
      append(2,1,'MARCA','charger_brand');append(3,1,'MODELO','charger_model');append(4,1,'SERIE','charger_serial');
    }else{
      assertLabel(1,1,1,'SIM');append(4,0,family==='scanner'?'NOSERIE':'SN','serial_number');
      append(2,1,'SERIE','sim_serial');append(3,1,'CHIPCODE','chip_code');
      if(family==='scanner')append(5,1,'IMEI','imei');
      else{append(4,1,'NUMERO','sim_number');append(5,1,'IMEI1','imei1');append(6,1,'IMEI2','imei2');}
    }
    assertLabel(1,7,0,'NOTAS');blank(1,8,0,fields.notes,'notes');
    return Object.freeze(edits.map(e=>Object.freeze(e)));
  }
  function makeRun(doc,p,value,sourceRpr){
    const run=doc.createElementNS(W,'w:r');
    if(sourceRpr){const props=sourceRpr.cloneNode(true);run.appendChild(props);}
    const chunks=value.replace(/\r\n?/g,'\n').split(/(\n|\t)/);
    for(const chunk of chunks){
      if(!chunk)continue;
      if(chunk==='\n'||chunk==='\t')run.appendChild(doc.createElementNS(W,chunk==='\n'?'w:br':'w:tab'));
      else{const t=doc.createElementNS(W,'w:t');t.setAttributeNS(XML,'xml:space','preserve');t.textContent=chunk;run.appendChild(t);}
    }
    return run;
  }
  function patchDocument(document,review,timeZone){
    const doc=document,tableNodes=Array.from(doc.getElementsByTagNameNS(W,'tbl'));
    const cells=tableNodes.map(t=>children(t,'tr').map(r=>children(r,'tc')));
    const edits=planEdits(review.family,cells.map(t=>t.map(r=>r.map(texts))),review,timeZone);
    for(const e of edits){
      const tc=cells[e.t][e.r][e.c],ps=children(tc,'p'),p=ps[0];
      if(!p||Array.from(tc.children).some(x=>x.namespaceURI!==W||!['tcPr','p'].includes(x.localName))||
        (e.mode==='notes'?ps.length>2:ps.length!==1))fail('Campo contiene elementos no admitidos.');
      for(const par of ps){
        if(Array.from(par.children).some(x=>x.namespaceURI!==W||!['pPr','r'].includes(x.localName)))fail('Campo contiene elementos no admitidos.');
        for(const run of children(par,'r')){
          if(Array.from(run.children).some(x=>x.namespaceURI!==W||!['rPr','t',...(e.mode==='notes'?['br']:[])].includes(x.localName)))fail('Campo contiene elementos no admitidos.');
          if(e.mode==='notes'&&children(run,'br').some(b=>!['','textWrapping'].includes(b.getAttributeNS(W,'type')||'')))fail('Salto no admitido en notas.');
        }
      }
      if(e.mode==='replaceDate'){
        const ts=Array.from(p.getElementsByTagNameNS(W,'t'));if(!ts.length)fail('Fecha no editable.');
        ts[0].textContent=e.value;for(const n of ts.slice(1))n.textContent='';
      }else if(e.value){
        const rpr=children(children(p,'r').at(-1)||p,'rPr')[0]||children(children(p,'pPr')[0]||p,'rPr')[0];
        const run=makeRun(doc,p,(e.mode==='append'?' ':'')+e.value,rpr);
        if(e.mode==='notes'&&children(p,'r').length)p.insertBefore(run,children(p,'r')[0]);else p.appendChild(run);
      }
    }
    if(typeof XMLSerializer!=='function')fail('Serializador XML no disponible.');
    return encoder.encode(new XMLSerializer().serializeToString(doc));
  }
  async function generate(file,review,timeZone){
    if(!review||!review.template||typeof file?.arrayBuffer!=='function'||typeof file.name!=='string'||!file.name.toLowerCase().endsWith('.docx')||
      !Number.isSafeInteger(file.size)||file.size<22||file.size>5*1024*1024)fail('Selecciona de nuevo el DOCX original.');
    const bytes=await file.arrayBuffer();
    if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==file.size)fail('Archivo no verificable.');
    const selected=await reviewer.inspectTemplate({name:file.name,size:bytes.byteLength,arrayBuffer:async()=>bytes},review.family);
    reviewer.verifyVersion(review.family,selected,review.template.fingerprint,review.template.version,true);
    const {parts,document}=await inspectPackage(workbook.openZip(bytes));
    parts.set('word/document.xml',patchDocument(document,review,timeZone));
    return writeZip(parts);
  }
  return Object.freeze({partAllowed,relationshipTarget,writeZip,movementDate,planEdits,generate});
});
