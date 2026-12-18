/* Local responsiva review; no template uploads, document generation or persistence. */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./inventory-workbook.js'));
  else root.InventoryResponsiva=factory(root.InventoryWorkbook);
})(typeof globalThis!=='undefined'?globalThis:this,function(workbook){
  'use strict';
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,hash=/^[0-9a-f]{64}$/i,MAX_FILE=5*1024*1024;
  const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',CT='http://schemas.openxmlformats.org/package/2006/content-types',PKG='http://schemas.openxmlformats.org/package/2006/relationships',REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const families=Object.freeze({
    scanner:{label:'Escáner',paper:'A4',width:11906,height:16838,markers:['MARCA','MODELO','NOSERIE','IMEI','SIM','CHIPCODE']},
    phone:{label:'Celular',paper:'Carta',width:12240,height:15840,markers:['MARCA','MODELO','SN','IMEI1','IMEI2','SIM','CHIPCODE','NUMERO']},
    computer:{label:'Computadora',paper:'A4',width:11906,height:16838,markers:['MARCA','MODELO','NOMODELO','SN','NOMBREPC','CARGADOR','SERIE']}
  });
  const f=(key,label,max,source,required=false,format='text')=>Object.freeze({key,label,max,source,required,format});
  const person=[f('employee_name','Nombre del responsable',180,'current',true),f('dni','DNI (solo si corresponde)',80,'local'),f('company','Empresa',160,'current',true)];
  const device=[f('brand','Marca del equipo',120,'current',true),f('model','Modelo del equipo',160,'current',true),f('serial_number','Número de serie del equipo',180,'current',true)];
  const sim=[f('sim_serial','Serie de la SIM',180,'local'),f('chip_code','Chip code (identificador no secreto; nunca PIN/PUK)',80,'local')];
  const notes=f('notes','Notas',500,'local',false,'multiline');
  const contracts=Object.freeze({
    scanner:Object.freeze([...person,...device,f('imei','IMEI',15,'current',false,'imei'),...sim,notes]),
    phone:Object.freeze([...person,...device,f('imei1','IMEI 1',15,'current',false,'imei'),f('imei2','IMEI 2',15,'current',false,'imei'),...sim,f('sim_number','Número telefónico de la SIM',40,'local'),notes]),
    computer:Object.freeze([...person,...device,f('model_number','Número de modelo',160,'current'),f('device_name','Nombre de PC',160,'current'),f('charger_brand','Marca del cargador',120,'local'),f('charger_model','Modelo del cargador',160,'local'),f('charger_serial','Serie del cargador',180,'local'),notes])
  });
  function getContract(family){if(!Object.hasOwn(contracts,family))throw new Error('Familia no admitida.');return contracts[family];}
  const id=v=>typeof v==='string'&&uuid.test(v);
  function time(v){
    if(typeof v!=='string'||!v.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/)||!Number.isFinite(Date.parse(v)))
      throw new Error('Fecha inválida.');
    return BigInt(Date.parse(v))*1000n+BigInt((v.match(/\.(\d+)/)?.[1]||'').padEnd(6,'0').slice(3));
  }
  function normalizeContext(data,scope){
    if(!scope||![scope.assignmentId,scope.assetId,scope.personId,scope.movementId,scope.draftId].every(id)||
      !['assign','return'].includes(scope.direction)||!data||data.assignment_id!==scope.assignmentId||data.asset_id!==scope.assetId||
      data.person_id!==scope.personId||data.movement_request_id!==scope.movementId||data.draft_request_id!==scope.draftId||
      data.direction!==scope.direction||data.template_family!==scope.family||time(data.event_at)!==time(scope.eventAt))throw new Error('Contexto de movimiento no verificable.');
    const specs=getContract(scope.family),fields=data.current_fields,current=specs.filter(f=>f.source==='current');
    if(!fields||Array.isArray(fields)||typeof fields!=='object'||Object.keys(fields).length!==current.length||
      !current.every(f=>Object.hasOwn(fields,f.key)))throw new Error('Sugerencias no verificables.');
    const suggestions={};
    for(const f of specs){
      const v=f.source==='local'?null:fields[f.key];
      if(v!==null&&(typeof v!=='string'||v.length>f.max||/[\u0000-\u001f\u007f]/.test(v)||f.format==='imei'&&!/^\d{15}$/.test(v)))throw new Error('Sugerencias no verificables.');
      suggestions[f.key]=v??'';
    }
    return Object.freeze({family:scope.family,eventAt:data.event_at,direction:scope.direction,suggestions:Object.freeze(suggestions)});
  }
  function validateFields(family,values){
    const specs=getContract(family);
    if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==specs.length||!specs.every(f=>Object.hasOwn(values,f.key)))throw new Error('Campos inválidos.');
    const result={};
    for(const f of specs){
      const raw=values[f.key];
      if(typeof raw!=='string'||raw.length>f.max||(f.format==='multiline'?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(raw))throw new Error('Revisa: '+f.label+'.');
      const v=raw.trim();
      if(f.required&&(!v||/^(?:[-–—]+|n\/?a|sin dato|desconocido)$/i.test(v)))throw new Error('Completa: '+f.label+'.');
      if(f.format==='imei'&&v&&!/^\d{15}$/.test(v))throw new Error(f.label+' debe tener 15 dígitos.');
      result[f.key]=v;
    }
    return Object.freeze(result);
  }
  const marker=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  function verifyLayout(family,layout){
    getContract(family);const spec=families[family];
    if(!layout||layout.width!==spec.width||layout.height!==spec.height||layout.tables!==3||
      !Array.isArray(layout.labels)||!layout.labels.every(v=>typeof v==='string'))throw new Error('Tamaño o estructura no verificables.');
    const labels=new Set(layout.labels.map(marker));
    if(!spec.markers.every(v=>labels.has(v)))throw new Error('Campos de formato no coincidentes.');
    if(family!=='phone'&&(labels.has('IMEI1')||labels.has('IMEI2'))||family!=='computer'&&(labels.has('CARGADOR')||labels.has('NOMBREPC'))||
      family==='computer'&&(labels.has('SIM')||labels.has('CHIPCODE')||labels.has('IMEI')))throw new Error('Campos de otra familia.');
    return Object.freeze({family,paper:spec.paper});
  }
  function parseXml(bytes,ns,tag){
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(text)||typeof DOMParser!=='function')throw new Error('XML no admitido.');
    const doc=new DOMParser().parseFromString(text,'application/xml'),el=doc.documentElement;
    if(!el||el.namespaceURI!==ns||el.localName!==tag||doc.getElementsByTagNameNS('*','parsererror').length)throw new Error('XML no admitido.');
    return el;
  }
  async function fingerprint(bytes){
    if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<22||bytes.byteLength>MAX_FILE||!globalThis.crypto?.subtle)throw new Error('No se puede calcular SHA-256 localmente.');
    const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  }
  async function inspectTemplate(file,family){
    getContract(family);
    if(!file||typeof file.name!=='string'||!file.name.toLowerCase().endsWith('.docx')||typeof file.arrayBuffer!=='function'||
      !Number.isSafeInteger(file.size)||file.size<22||file.size>MAX_FILE)throw new Error('Selecciona un DOCX de hasta 5 MB.');
    const bytes=await file.arrayBuffer();
    if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==file.size)throw new Error('Tamaño no verificable.');
    const zip=workbook.openZip(bytes);
    if(zip.has('word/vbaProject.bin'))throw new Error('Macros no admitidas.');
    const types=parseXml(await zip.read('[Content_Types].xml'),CT,'Types');
    if(Array.from(types.children).some(x=>/macroenabled|vbaproject|activex|oleobject/i.test(x.getAttribute('ContentType')||'')))throw new Error('Componentes no admitidos.');
    const main=Array.from(types.getElementsByTagNameNS(CT,'Override')).filter(x=>x.getAttribute('PartName')==='/word/document.xml');
    if(main.length!==1||main[0].getAttribute('ContentType')!=='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml')throw new Error('DOCX no compatible.');
    const rels=parseXml(await zip.read('_rels/.rels'),PKG,'Relationships');
    const office=Array.from(rels.getElementsByTagNameNS(PKG,'Relationship')).filter(x=>x.getAttribute('Type')===REL+'/officeDocument');
    if(office.length!==1||office[0].getAttribute('TargetMode')==='External'||!['word/document.xml','/word/document.xml'].includes(office[0].getAttribute('Target')))throw new Error('Documento no verificable.');
    // No rendering or external relationships; only the main XML is inspected.
    const document=parseXml(await zip.read('word/document.xml'),W,'document');
    const tables=Array.from(document.getElementsByTagNameNS(W,'tbl')),size=Array.from(document.getElementsByTagNameNS(W,'pgSz'));
    if(size.length!==1||size[0].getAttributeNS(W,'orient')==='landscape'||tables.length!==3)throw new Error('Estructura no verificable.');
    const labels=Array.from(tables[1].getElementsByTagNameNS(W,'tc')).map(tc=>Array.from(tc.getElementsByTagNameNS(W,'t')).map(t=>t.textContent).join(''));
    const layout=verifyLayout(family,{width:Number(size[0].getAttributeNS(W,'w')),height:Number(size[0].getAttributeNS(W,'h')),tables:tables.length,labels});
    return Object.freeze({...layout,fingerprint:await fingerprint(bytes)});
  }
  function verifyVersion(family,template,expectedHash,version,independent){
    getContract(family);
    if(!template||template.family!==family||template.paper!==families[family].paper||typeof template.fingerprint!=='string'||!hash.test(template.fingerprint)||
      typeof expectedHash!=='string'||!hash.test(expectedHash.trim())||template.fingerprint.toLowerCase()!==expectedHash.trim().toLowerCase()||
      typeof version!=='string'||!version.trim()||version.length>80||/[\u0000-\u001f\u007f]/.test(version)||independent!==true)
      throw new Error('Confirma versión y SHA-256 con una referencia autorizada independiente.');
    return Object.freeze({family,paper:template.paper,fingerprint:template.fingerprint.toLowerCase(),version:version.trim()});
  }
  function buildReview(context,scope,values,template,expectedHash,version,checks){
    const n=normalizeContext(context,scope);
    if(checks?.fields!==true)throw new Error('Confirma los datos con evidencia del movimiento.');
    if(checks?.noSecrets!==true)throw new Error('Confirma que no incluiste PIN, PUK ni credenciales.');
    return Object.freeze({family:scope.family,direction:n.direction,eventAt:n.eventAt,fields:validateFields(scope.family,values),
      template:verifyVersion(scope.family,template,expectedHash,version,checks.template)});
  }
  function mountReview(host,context,scope,actions){
    const initial=normalizeContext(context,scope),specs=getContract(scope.family),doc=host.ownerDocument;
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const b=el('button',label,'btn btn-ghost');b.type='button';b.addEventListener('click',fn);return b;};
    const labelInput=(label,input)=>{const l=el('label',label);l.append(input);return l;};
    const root=el('div',null,'inv-panel inv-dashboard-content'),status=el('p',null,'inv-status'),templateStatus=el('p',null,'inv-muted');
    status.setAttribute('aria-live','polite');templateStatus.setAttribute('aria-live','polite');
    let template=null,revision=0,templateSeq=0,checking=false,reviewed=null,output=null,generateButton,downloadButton;
    const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const clearOutput=()=>{reviewed=null;output=null;if(generateButton)generateButton.disabled=true;if(downloadButton)downloadButton.hidden=true;};
    const invalid=()=>{revision++;clearOutput();status.textContent='';};
    const back=btn('Descartar revisión local',()=>{if(actions.valid()){invalid();templateSeq++;template=null;host.replaceChildren();actions.close();}});
    root.append(el('h3','Revisión local de responsiva'),el('p',(scope.direction==='assign'?'Entrega':'Devolución')+' · '+families[scope.family].label),
      el('p','Fecha registrada: '+new Date(initial.eventAt).toLocaleString('es-MX')+' · '+initial.eventAt+' · Zona: '+timezone,'inv-muted'),
      el('p','Las sugerencias reflejan el inventario actual, no una captura histórica. Coteja el movimiento. Los datos se descartan al salir; no se envían a la base de datos.','inv-muted'));
    const form=el('form',null,'inv-dashboard-content');form.autocomplete='off';form.noValidate=true;
    const grid=el('div',null,'inv-editor-fields'),inputs={};
    const fieldsCheck=el('input'),secretsCheck=el('input'),templateCheck=el('input');
    for(const n of [fieldsCheck,secretsCheck,templateCheck]){n.type='checkbox';n.addEventListener('change',invalid);}
    const checkLabel=(input,text)=>{const l=el('label',null,'inv-editor-confirm');l.append(input,doc.createTextNode(text));return l;};
    for(const f of specs){
      const input=el(f.format==='multiline'?'textarea':'input');
      if(f.format!=='multiline')input.type='text';else input.rows=3;
      input.maxLength=f.max;input.autocomplete='off';input.spellcheck=false;input.value=initial.suggestions[f.key];input.required=f.required;
      if(f.format==='imei')input.inputMode='numeric';
      input.addEventListener('input',()=>{fieldsCheck.checked=false;secretsCheck.checked=false;invalid();});
      const label=labelInput(f.label+(f.required?' *':''),input);
      label.append(el('span',f.source==='current'?'Sugerencia actual o dato por cotejar':'Completar localmente si aplica','inv-muted'));grid.append(label);inputs[f.key]=input;
    }
    const file=el('input');file.type='file';file.accept='.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';file.autocomplete='off';
    const expectedHash=el('input'),version=el('input');
    for(const n of [expectedHash,version]){n.type='text';n.autocomplete='off';n.spellcheck=false;n.addEventListener('input',()=>{templateCheck.checked=false;invalid();});}
    expectedHash.maxLength=64;version.maxLength=80;
    file.addEventListener('change',async()=>{
      if(!actions.valid())return;
      const token=++templateSeq,chosen=file.files?.[0];file.value='';template=null;templateCheck.checked=false;invalid();
      if(!chosen){templateStatus.textContent='Selecciona el DOCX original.';return;}
      templateStatus.textContent='Comprobando archivo local…';
      try{
        const verified=await inspectTemplate(chosen,scope.family);
        if(!actions.valid()||token!==templateSeq)return;
        template=verified;templateStatus.textContent='Estructura compatible · '+verified.paper+' · SHA-256 calculado: '+verified.fingerprint;
      }catch(_){if(actions.valid()&&token===templateSeq)templateStatus.textContent='No se pudo verificar el DOCX. Comprueba familia, formato y navegador.';}
      if(actions.valid()&&token===templateSeq)invalid();
    });
    const templatePanel=el('div',null,'inv-panel inv-dashboard-content');
    templatePanel.append(el('h3','Plantilla privada'),
      el('p','Selecciona el DOCX original. Compara su SHA-256 con una referencia autorizada independiente; el hash calculado no es una aprobación. No se verifica aún la apariencia del PDF.','inv-muted'),
      labelInput('Archivo DOCX ('+families[scope.family].paper+')',file),templateStatus,labelInput('SHA-256 esperado (64 caracteres)',expectedHash),
      labelInput('Versión aprobada del formato',version),checkLabel(templateCheck,'Cotejé versión y huella con una referencia autorizada independiente. El archivo no se conservará.'));
    const submit=el('button','Revisar preparación local','btn btn-primary');submit.type='submit';
    const originalAgain=el('input');originalAgain.type='file';originalAgain.accept=file.accept;originalAgain.hidden=true;originalAgain.autocomplete='off';
    generateButton=btn('Volver a seleccionar original para rellenar',()=>{
      if(actions.valid()&&reviewed&&!checking){originalAgain.value='';originalAgain.click();}
    });
    generateButton.disabled=true;
    downloadButton=btn('Descargar borrador DOCX sin firma',async()=>{
      if(!actions.valid()||checking||!output||!reviewed)return;
      const token=revision,bytes=output;
      checking=true;downloadButton.disabled=true;generateButton.disabled=true;submit.disabled=true;
      try{
        const fresh=normalizeContext(await actions.revalidate(),scope);
        if(!actions.valid()||token!==revision||output!==bytes)return;
        if(JSON.stringify(fresh.suggestions)!==JSON.stringify(initial.suggestions))throw new Error('Cambió la ficha actual. Descarta la revisión y consulta de nuevo.');
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
        try{
          const link=el('a');link.href=url;link.download='Responsiva-borrador-'+(scope.direction==='assign'?'entrega':'devolucion')+'-'+scope.draftId.slice(0,8)+'.docx';
          link.hidden=true;root.append(link);try{link.click();}finally{link.remove();}
        }finally{setTimeout(()=>URL.revokeObjectURL(url),5000);}
        output=null;downloadButton.hidden=true;
        status.textContent='Descarga solicitada. Abre el borrador en Word autorizado, revisa las dos páginas, campos y firma en blanco; si es correcto, usa Guardar como PDF. No se registró emisión ni firma.';
      }catch(_){if(actions.valid()&&token===revision){clearOutput();status.textContent='No se pudo verificar el movimiento o iniciar descarga. Vuelve a revisar los datos.';}}
      finally{checking=false;downloadButton.disabled=false;generateButton.disabled=!reviewed;submit.disabled=false;}
    });
    downloadButton.hidden=true;
    originalAgain.addEventListener('change',async()=>{
      const chosen=originalAgain.files?.[0];originalAgain.value='';
      if(!chosen||!actions.valid()||checking||!reviewed)return;
      const token=revision,plan=reviewed;checking=true;output=null;downloadButton.hidden=true;generateButton.disabled=true;submit.disabled=true;
      status.textContent='Comprobando los mismos bytes y rellenando el DOCX localmente…';
      try{
        const bytes=await globalThis.InventoryResponsivaDocx.generate(chosen,plan,timezone);
        if(!actions.valid()||token!==revision||reviewed!==plan)return;
        output=bytes;downloadButton.hidden=false;
        status.textContent='Borrador DOCX preparado. Aún requiere revisión visual y conversión manual a PDF; conserva los enlaces originales, el portal no los abre.';
      }catch(_){if(actions.valid()&&token===revision)status.textContent='No se pudo rellenar el original. Revisa que sea la misma versión, campos vacíos y estructura compatible; no se creó otro formato.';}
      finally{checking=false;generateButton.disabled=!reviewed;submit.disabled=false;}
    });
    form.append(grid,checkLabel(fieldsCheck,'Cotejé los campos con evidencia del movimiento y no inferí accesorios ni datos históricos.'),
      checkLabel(secretsCheck,'No incluí PIN, PUK ni credenciales (tampoco en notas o chip code).'),templatePanel,submit,
      el('p','Solo se ofrece un DOCX sin firma. La huella, datos y archivo no se guardan en Portal360. Comprueba ambas páginas en Word antes de guardar como PDF o firmar.','inv-muted'),
      generateButton,originalAgain,downloadButton,status,back);
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(!actions.valid()||checking)return;
      const token=revision;
      try{
        clearOutput();
        const plan=buildReview(context,scope,Object.fromEntries(specs.map(f=>[f.key,inputs[f.key].value])),template,expectedHash.value,version.value,
          {fields:fieldsCheck.checked,template:templateCheck.checked,noSecrets:secretsCheck.checked});
        checking=true;submit.disabled=true;status.textContent='Revalidando permiso y movimiento…';
        const fresh=normalizeContext(await actions.revalidate(),scope);
        if(!actions.valid()||token!==revision)return;
        if(JSON.stringify(fresh.suggestions)!==JSON.stringify(initial.suggestions))throw new Error('Cambió la ficha actual. Descarta la revisión y consulta de nuevo.');
        reviewed=plan;generateButton.disabled=false;
        status.textContent='Revisión local confirmada. Vuelve a seleccionar exactamente el mismo DOCX para preparar el borrador; aún no hay PDF ni firma.';
      }catch(e){if(actions.valid()&&token===revision)status.textContent='Revisión no completada. '+(e instanceof Error?e.message:'');}
      finally{checking=false;submit.disabled=false;}
    });
    root.append(form);host.replaceChildren(root);
  }
  return Object.freeze({getContract,normalizeContext,validateFields,verifyLayout,fingerprint,inspectTemplate,verifyVersion,buildReview,mountReview});
});
