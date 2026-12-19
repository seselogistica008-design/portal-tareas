/* Isolated import UI. Host must supply an authorized InventoryImport flow
 * and destroy this view on route, account or permission changes.
 * No global state, network calls, innerHTML, persistence or automatic writes.
 */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.InventoryImportView=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const LABELS=Object.freeze({new_candidate:'Nuevo',match_candidate:'Coincidencia',conflict:'Conflicto',review:'Revisión'});
  const FIELDS=Object.freeze({asset_tag:'Folio',serial_number:'Número de serie',brand:'Marca',model:'Modelo',model_number:'Número de modelo',device_name:'Nombre del equipo',operational_state:'Estado'});
  const SHEETS=Object.freeze({preview_only:'Analizada',header_mismatch:'Encabezados diferentes',unsupported_sheet:'Hoja no reconocida',relationship_review:'Baterías (vínculo controlado)',sim_review:'SIM (verificación individual)',history_review:'Histórico (solo revisión)',intake_review:'Ingreso (alta controlada)',stock_review:'Productos (alta de catálogo controlada)'});
  const SPECIAL_FIELDS=Object.freeze({...FIELDS,part_number:'Número de parte',parent_serial:'Serie del equipo asociado',sim_serial:'Serie SIM declarada (sin interpretar)',phone_number:'Teléfono declarado',provider:'Proveedor',movement_type:'Tipo de movimiento declarado',label:'Producto / descripción',quantity:'Cantidad'});
  const SPECIAL_NOTES=Object.freeze({relationship_review:'Solo baterías y escáneres ya registrados, sin custodia vigente ni historial previo de vínculo de la batería. Verifica físicamente ambos equipos.',sim_review:'La serie SIM no se presume ICCID. Escribe el ICCID físico confirmado para cotejarlo con un registro ya existente; si hay teléfono declarado, debe coincidir. No se leen PIN ni chip code.',history_review:'Cotejo informativo con la identidad actual. No acredita custodia ni reconstruye movimientos; conserva el Excel original.',intake_review:'Solo altas nuevas verificadas, sin asignación ni estado físico inferido.',stock_review:'Sin cantidades verificadas. Solo se permite una alta nueva de catálogo por descripción y P/N únicos; no crea existencias. Los folios no equivalen a unidades.'});
  const SPECIAL_ISSUES=Object.freeze({formula_review:'Fórmula omitida',non_text_review:'Valor no textual: comprobar en Excel',invalid_text:'Texto inválido u omitido',placeholder_review:'Marcador de ausencia; comprueba el dato en Excel',phone_format_review:'Formato telefónico por verificar',quantity_not_provided:'Cantidad no indicada',product_label_missing:'Descripción faltante',sim_identity_review:'Confirmar significado de la serie SIM',parent_identity_missing:'Serie asociada faltante',identity_missing:'Falta la serie principal. Verifica la etiqueta física y corrige el Excel; no se puede importar solo con el folio.',intake_existing:'Ya existe en Portal360: revisar sin editar',duplicate_in_sheet:'Serie repetida en esta hoja',duplicate_in_batch:'Serie repetida en el análisis',tag_points_elsewhere:'El folio pertenece a otro equipo de la categoría',ambiguous_existing:'La serie identifica varios activos registrados',category_mismatch:'Serie registrada en otra categoría',retired_asset:'Activo retirado: conserva su historial sin reimportar',duplicate_tag_in_batch:'Folio repetido en el análisis',historical_serial_conflict:'Serie registrada anteriormente en otro activo',link_identity_review:'No hay una coincidencia única de la categoría correcta',link_snapshot_unverified:'Estado de custodia no verificable',link_assigned:'Activo con custodia vigente',link_history:'Vínculo actual o histórico: no se restaura ni modifica',link_state:'Estado no apto para vincular',link_tag_review:'Folio no coincide o es ambiguo',link_description_review:'Descripción no coincide con el activo',sim_format_review:'Serie declarada no tiene formato de ICCID verificable',sim_parent_occupied:'El equipo ya tiene una SIM vinculada; revisar manualmente',product_part_review:'Número de parte verificable requerido',product_snapshot_unverified:'Catálogo no verificable',product_duplicate:'Descripción o P/N repetido en hojas analizadas; revisar manualmente',product_exists:'Descripción o P/N ya registrado, incluso inactivo; revisar ficha'});
  const resolvable=new Set(['brand','model','model_number','device_name']);
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const decisions=row=>row.comparison?.decisions?.filter(d=>d.action==='conflict'||d.action==='review')||[];
  function issueMessages(issues,fields=FIELDS){
    const seen=new Set(),list=Array.isArray(issues)?issues:[];
    const specific=new Set(['placeholder_review','non_text_review','formula_review','invalid_text']);
    return list.filter(i=>{
      if(!i)return false;
      const key=JSON.stringify([i.field,i.code]);
      if(seen.has(key))return false;
      seen.add(key);
      return !(i.code==='duplicate_in_sheet'&&list.some(x=>x.field===i.field&&x.code==='duplicate_in_batch'));
    }).map(i=>{
      const label=fields[i.field]||'Campo';
      if(i.field==='serial_number'&&i.code==='identity_missing'&&list.some(x=>x.field===i.field&&specific.has(x.code)))return null;
      const detail=i.field==='serial_number'&&specific.has(i.code)?(SPECIAL_ISSUES[i.code]||'Dato no válido')+'. Verifica la serie física y corrige el Excel; el folio no sustituye la serie.':SPECIAL_ISSUES[i.code]||'Revisión necesaria';
      return label+': '+detail;
    }).filter(Boolean);
  }
  function noticeMessages(notices,fields=FIELDS){
    return (notices||[]).map(n=>(fields[n.field]||'Campo')+': sin dato informado en Excel; se omite y no se borra el valor registrado.');
  }
  function canSelect(row,choices={}){
    if(!row||row.sourceKey==='PC.XLSM|INGRESO'||!choices||typeof choices!=='object'||Array.isArray(choices))return false;
    const ds=decisions(row);
    if(['new_candidate','match_candidate'].includes(row.status))return !ds.length&&!Object.keys(choices).length;
    return row.status==='conflict'&&!!row.match&&ds.length>0&&
      ds.every(d=>d.action==='conflict'&&resolvable.has(d.field)&&own(choices,d.field)&&['keep_local','accept_source'].includes(choices[d.field]))&&
      Object.keys(choices).every(k=>ds.some(d=>d.field===k));
  }
  function canSelectIntake(row){return !!row&&row.sourceKey==='PC.XLSM|INGRESO'&&row.category==='computer'&&row.status==='new_candidate'&&!row.match&&Array.isArray(row.issues)&&!row.issues.length;}
  function canSelectRelationship(row){return !!row&&row.sourceKey==='ESCANER.XLSX|BATERIAS'&&row.category==='battery'&&row.status==='link_candidate'&&!!row.parent&&!!row.child&&row.parent.id!==row.child.id&&Array.isArray(row.issues)&&!row.issues.length;}
  function canVerifySim(row){return !!row&&row.sourceKey==='ESCANER.XLSX|SIM'&&row.category==='sim'&&row.status==='verify_sim'&&!!row.parent&&Array.isArray(row.issues)&&!row.issues.length;}
  function canPrepareProduct(row){return !!row&&['IMPRESORA.XLSX|CABLE ALIMENTACION DC','IMPRESORA.XLSX|CABLE DE LINEA','IMPRESORA.XLSX|CABLE TRANSF DATOS','IMPRESORA.XLSX|ADAPTADOR BASE'].includes(row.sourceKey)&&row.category==='accessory'&&row.status==='product_candidate'&&!!row.label&&!!row.partNumber&&Array.isArray(row.issues)&&!row.issues.length;}
  function filterRows(rows,status,query){
    const term=String(query||'').trim().toLocaleLowerCase('es');
    return rows.filter(r=>(status==='all'||r.status===status)&&(!term||
      [r.sourceKey,r.row,r.category,...Object.values(r.fields||{})].some(v=>String(v??'').toLocaleLowerCase('es').includes(term))));
  }
  function selectedPayload(rows,keys,choices){
    if(keys.size<1||keys.size>100)throw new Error('Selecciona entre 1 y 100 registros.');
    const byKey=new Map(rows.map(r=>[r.key,r])),resolved=Object.create(null);
    for(const k of keys){
      const row=byKey.get(k),c=choices.get(k)||{};
      if(!canSelect(row,c))throw new Error('La selección contiene registros sin resolver.');
      if(Object.keys(c).length)resolved[k]={...c};
    }
    return {keys:[...keys],resolutions:resolved};
  }
  function defaultSheetKeys(options){return options.filter(s=>s.supported&&s.mode==='asset').map(s=>s.key);}
  function mount(host,flow){
    if(!host||!host.ownerDocument||!flow||['listSheets','analyze','prepare','prepareIntake','prepareRelationship','prepareSim','prepareProduct','confirm','reset'].some(k=>typeof flow[k]!=='function'))throw new TypeError('Host and authorized flow required');
    const doc=host.ownerDocument;
    let alive=true,busy=false,files=[],analysis=null,prepared=null,attempted=false,completed=null,physicalVerified=false;
    let status='all',query='',page=0,specialSheet='',specialPage=0,selected=new Set(),selectedIntake=new Set(),choices=new Map(),message='',tone='info';
    let sheetOptions=[],includedSheets=new Set();
    const pageSize=25;
    const root=doc.createElement('section');root.className='inventory-import-view';host.replaceChildren(root);
    const el=(tag,text,cls)=>{
      const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;
    };
    const append=(p,...items)=>{for(const item of items)p.append(item);return p;};
    const button=(label,action,disabled=false,primary=false)=>{
      const b=el('button',label,'btn '+(primary?'btn-primary':'btn-ghost'));b.type='button';b.disabled=disabled;
      b.addEventListener('click',action);return b;
    };
    const notify=(text,kind='info')=>{message=text;tone=kind;};
    function clearPreview(){analysis=null;selected.clear();selectedIntake.clear();choices.clear();page=0;status='all';query='';specialSheet='';specialPage=0;}
    function destroy(){if(!alive)return;alive=false;flow.reset();files=[];sheetOptions=[];includedSheets.clear();clearPreview();prepared=null;completed=null;message='';root.remove();}
    async function scanSheets(){
      if(!files.length)return;
      busy=true;notify('Detectando hojas de Excel…');render();
      try{
        const result=await flow.listSheets(files);
        if(!alive)return;
        sheetOptions=result;includedSheets=new Set(defaultSheetKeys(result));
        notify(result.some(s=>s.supported)?'Marca las hojas que quieres analizar.':'No se encontraron hojas compatibles.');
      }catch(_){if(alive)notify('No se pudieron detectar las hojas. Vuelve a seleccionar archivos compatibles.','error');}
      finally{if(alive){busy=false;render();}}
    }
    function changeSheets(keys){
      if(busy||prepared)return;
      flow.reset();clearPreview();completed=null;includedSheets=new Set(keys);
      notify('Selección actualizada. Analiza las hojas para continuar.');render();
    }
    async function analyze(){
      if(busy||prepared||!files.length||!includedSheets.size)return;
      busy=true;clearPreview();completed=null;notify('Analizando archivos…');render();
      try{
        const result=await flow.analyze(files,[...includedSheets]);
        if(!alive)return;
        analysis=result;notify('Revisa los resultados. Activos básicos, ingresos, productos y vínculos de batería/SIM se confirman por separado.');
      }catch(_){if(alive)notify('No se pudo analizar. Comprueba permisos, archivos y conexión.','error');}
      finally{if(alive){busy=false;render();}}
    }
    function prepare(){
      if(busy||prepared||!analysis)return;
      try{
        const p=selectedPayload(analysis.rows,selected,choices);
        prepared=flow.prepare(p.keys,p.resolutions);attempted=false;
        notify('Revisa el lote antes de guardar. Esta acción aún no ha modificado el inventario.');
      }catch(_){notify('No se pudo preparar el lote. Revisa la selección y los conflictos.','error');}
      render();
    }
    function prepareIntake(){
      if(busy||prepared||!analysis)return;
      try{
        prepared=flow.prepareIntake([...selectedIntake]);attempted=false;
        notify('Revisa el lote independiente de altas de ingreso; aún no se ha guardado.');
      }catch(_){notify('No se pudo preparar el lote de ingreso. Revisa la selección.','error');}
      render();
      if(prepared)root.querySelector('[data-inv-confirm]')?.scrollIntoView?.({block:'start'});
    }
    function prepareRelationship(key){
      if(busy||prepared||!analysis)return;
      try{
        prepared=flow.prepareRelationship(key);attempted=false;physicalVerified=false;
        notify('Revisa las dos identidades y confirma físicamente la asociación antes de guardar.');
      }catch(_){notify('No se pudo preparar el vínculo. Vuelve a analizar.','error');}
      render();
      if(prepared)root.querySelector('[data-inv-confirm]')?.scrollIntoView?.({block:'start'});
    }
    function prepareProduct(key){
      if(busy||prepared||!analysis)return;
      try{
        prepared=flow.prepareProduct(key);attempted=false;physicalVerified=false;
        notify('Revisa la descripción y el número de parte. No se crearán existencias.');
      }catch(_){notify('No se pudo preparar el producto. Vuelve a analizar.','error');}
      render();
      if(prepared)root.querySelector('[data-inv-confirm]')?.scrollIntoView?.({block:'start'});
    }
    async function prepareSim(key,iccid){
      if(busy||prepared||!analysis)return;
      busy=true;notify('Cotejando ICCID físico y registro existente…');render();
      try{
        const result=await flow.prepareSim(key,iccid);
        if(!alive)return;
        prepared=result;attempted=false;physicalVerified=false;
        notify('ICCID cotejado. Revisa el equipo y confirma la asociación física.');
      }catch(e){
        if(!alive)return;
        if(e?.code==='SESSION_CHANGED'){flow.reset();clearPreview();files=[];sheetOptions=[];includedSheets.clear();notify('La sesión cambió; se descartó la vista.','error');}
        else notify('No se verificó la SIM, el teléfono o el folio. Revisa la ficha física y registrada; no se guardó ningún cambio.','error');
      }finally{if(alive){busy=false;render();if(prepared)root.querySelector('[data-inv-confirm]')?.scrollIntoView?.({block:'start'});}}
    }
    async function confirm(){
      if(!prepared||busy||((prepared.relationship||prepared.product)&&!attempted&&!physicalVerified))return;
      busy=true;attempted=true;notify(prepared.product?'Confirmando alta de catálogo…':prepared.relationship?'Confirmando vínculo…':'Confirmando lote…');render();
      const batch=prepared;
      try{
        const result=await flow.confirm(batch);
        if(!alive)return;
        completed=result;prepared=null;attempted=false;clearPreview();
        notify(result.kind==='product'?'Producto confirmado sin existencias. Analiza nuevamente para preparar otro registro.':result.kind==='relationship'?'Vínculo confirmado. Analiza nuevamente para preparar otro movimiento.':'Lote confirmado. Analiza nuevamente los archivos para preparar otro lote.','success');
      }catch(e){
        if(!alive)return;
        if(e?.code==='SESSION_CHANGED'){
          flow.reset();clearPreview();files=[];sheetOptions=[];includedSheets.clear();prepared=null;attempted=false;
          notify('La sesión cambió. Los datos de esta vista se descartaron.','error');
        }else{
          notify(batch.product?'Resultado no verificado. Consulta «Guardado de datos, identificadores o alta de existencia» en el resumen con la misma solicitud antes de descartarla. Puedes reintentar exactamente la misma solicitud.':batch.relationship?'Resultado no verificado. Conserva la solicitud y consulta «Movimiento de inventario» en el resumen antes de descartarla. Puedes reintentar la misma solicitud.':'Resultado no verificado. Conserva el identificador del lote y consulta el historial antes de descartarlo. Puedes reintentar exactamente el mismo lote.','error');
        }
      }finally{if(alive){busy=false;render();}}
    }
    function cancelPrepared(){
      if(busy||!prepared||attempted)return;
      flow.reset();prepared=null;clearPreview();notify('Propuesta descartada antes de enviarse. Analiza nuevamente los archivos.');render();
    }
    function discardUncertain(){
      if(busy||!prepared||!attempted)return;
      // Deliberately separate from cancel before sending. Never infer failure.
      const batchId=prepared.batchId,rel=!!prepared.relationship,prod=!!prepared.product;
      flow.reset();prepared=null;attempted=false;clearPreview();files=[];sheetOptions=[];includedSheets.clear();
      notify('Vista descartada. Verifica '+(prod?'la solicitud de alta de catálogo ':rel?'la solicitud de movimiento ':'el lote ')+batchId+' antes de volver a importar.','error');render();
    }
    function render(){
      if(!alive)return;
      const active=doc.activeElement;
      const wasSearch=active&&root.contains(active)&&active.dataset.invSearch==='1';
      const caret=wasSearch?active.selectionStart:null;
      root.replaceChildren();root.setAttribute('aria-busy',String(busy));
      append(root,el('h2','Importar inventarios'),el('p','Compara tus Excel con Portal360 sin modificar los archivos originales.','inv-muted'));
      const picker=el('div',null,'inv-panel');
      const label=el('label','Archivos XLSX o XLSM (hasta seis)');
      const input=el('input');input.type='file';input.multiple=true;input.accept='.xlsx,.xlsm';input.disabled=busy||!!prepared;
      label.append(input);picker.append(label);
      input.addEventListener('change',()=>{
        if(busy||prepared)return;
        flow.reset();clearPreview();completed=null;sheetOptions=[];includedSheets.clear();
        const picked=Array.from(input.files||[]);
        if(picked.length>6){files=[];notify('Selecciona como máximo seis archivos.','error');render();}
        else{files=picked;if(files.length)scanSheets();else{notify('Selecciona tus archivos.');render();}}
      });
      const list=el('ul',null,'inv-file-list');files.forEach(f=>list.append(el('li',f.name)));
      picker.append(list);
      if(sheetOptions.length){
        const compatible=sheetOptions.filter(s=>s.supported);
        const disabled=busy||!!prepared;
        append(picker,el('h3','Hojas a incluir'),el('p',includedSheets.size+' de '+compatible.length+' hojas compatibles seleccionadas. Las hojas desmarcadas no se analizan. Las especiales son opcionales.','inv-muted'));
        const actions=el('div',null,'inv-controls');
        append(actions,button('Solo activos básicos',()=>changeSheets(defaultSheetKeys(sheetOptions)),disabled),button('Todas las compatibles',()=>changeSheets(compatible.map(s=>s.key)),disabled),button('Quitar todas',()=>changeSheets([]),disabled||!includedSheets.size));
        picker.append(actions);
        for(const file of files){
          const group=el('fieldset',null,'inv-sheet-group');group.append(el('legend',file.name));
          for(const sh of sheetOptions.filter(s=>s.fileName===file.name)){
            const item=el('label',null,'inv-sheet-option'),check=el('input');
            check.type='checkbox';check.checked=includedSheets.has(sh.key);check.disabled=disabled||!sh.supported;
            check.addEventListener('change',()=>{const next=new Set(includedSheets);if(check.checked)next.add(sh.key);else next.delete(sh.key);changeSheets(next);});
            const name=el('span',sh.sheetName);
            name.append(el('span',sh.supported?(sh.mode==='asset'?'Activos básicos':SHEETS[sh.mode]||'Revisión especial'):'No compatible','inv-muted'));
            append(item,check,name);group.append(item);
          }
          picker.append(group);
        }
      }
      append(picker,button('Analizar hojas seleccionadas',analyze,busy||!!prepared||!includedSheets.size,true));root.append(picker);
      const banner=el('p',message,'inv-status');banner.dataset.tone=tone;banner.setAttribute('role','status');banner.setAttribute('aria-live','polite');root.append(banner);
      if(completed){
        root.append(el('p',completed.kind==='product'?'Solicitud '+completed.batchId+' · producto '+completed.resultId+' confirmado (sin existencias).':completed.kind==='relationship'?'Solicitud '+completed.batchId+' · vínculo '+completed.resultId+' confirmado.':'Lote '+completed.batchId+' · '+completed.count+' registros confirmados.','inv-panel'));
      }
      if(!analysis)return;
      root.append(el('h3','Resultados de activos básicos'));
      const stats=el('div',null,'inv-stats');
      Object.entries(LABELS).forEach(([k,label])=>{
        const card=el('div',null,'inv-panel');append(card,el('strong',analysis.summary[k]||0),el('span',label,'inv-muted'));stats.append(card);
      });root.append(stats);
      const missing=analysis.rows.filter(r=>!r.fields.serial_number).length,omitted=analysis.rows.filter(r=>r.notices?.length).length;
      if(missing||omitted)root.append(el('p',[missing?missing+' registros sin serie válida (requieren corrección en Excel)':'',omitted?omitted+' registros con datos opcionales omitidos (no bloquean por sí solos)':''].filter(Boolean).join(' · '),'inv-muted'));
      const reports=el('details',null,'inv-panel');reports.append(el('summary','Hojas detectadas y pendientes'));
      const reportsList=el('ul',null,'inv-file-list');
      for(const sh of analysis.sheets)reportsList.append(el('li',sh.key+' — '+(SHEETS[sh.status]||'Revisión necesaria')+' · '+sh.count+' filas analizadas'));
      reports.append(reportsList);root.append(reports);
      const special=Array.isArray(analysis.specialRows)?analysis.specialRows:[];
      const intakeByKey=new Map((analysis.intakeRows||[]).map(r=>[r.key,r]));
      const linkByKey=new Map((analysis.relationshipRows||[]).map(r=>[r.key,r]));
      const simByKey=new Map((analysis.simRows||[]).map(r=>[r.key,r]));
      const productByKey=new Map((analysis.productRows||[]).map(r=>[r.key,r]));
      const historyByKey=new Map((analysis.historyRows||[]).map(r=>[r.key,r]));
      const specialReports=analysis.sheets.filter(sh=>own(SPECIAL_NOTES,sh.status));
      if(specialReports.length){
        const panel=el('div',null,'inv-panel');
        append(panel,el('h3','Hojas especiales · revisión local'),el('p',special.length+' filas especiales. Los ingresos elegibles se preparan por lote; los productos y vínculos de batería/SIM individualmente.','inv-muted'));
        const specialLabel=el('label','Hoja de revisión'),specialSelect=el('select');
        for(const sh of specialReports){const o=el('option',sh.key+' · '+sh.count+' filas');o.value=sh.key;specialSelect.append(o);}
        if(!specialReports.some(sh=>sh.key===specialSheet)){specialSheet=specialReports[0].key;specialPage=0;}
        specialSelect.value=specialSheet;specialSelect.disabled=busy;
        specialSelect.addEventListener('change',()=>{specialSheet=specialSelect.value;specialPage=0;render();});specialLabel.append(specialSelect);panel.append(specialLabel);
        const report=specialReports.find(sh=>sh.key===specialSheet);
        panel.append(el('p',SPECIAL_NOTES[report.status],'inv-muted'));
        const filteredSpecial=special.filter(r=>r.sourceKey===specialSheet),maxPages=Math.max(1,Math.ceil(filteredSpecial.length/pageSize));specialPage=Math.min(specialPage,maxPages-1);
        const wrap=el('div',null,'inv-table-wrap'),table=el('table',null,'inv-table'),thead=el('thead'),hr=el('tr'),body=el('tbody');
        const isIntake=report.status==='intake_review'&&report.key==='PC.XLSM|INGRESO';
        const isLink=report.status==='relationship_review'&&report.key==='ESCANER.XLSX|BATERIAS';
        const isSim=report.status==='sim_review'&&report.key==='ESCANER.XLSX|SIM';
        const isProduct=report.status==='stock_review';
        for(const title of ['Fila','Campos permitidos','Advertencias / coincidencias',...(isIntake?['Alta nueva']:isLink?['Vínculo']:isSim?['Verificar SIM']:isProduct?['Alta de catálogo']:[])]){const th=el('th',title);th.scope='col';hr.append(th);}thead.append(hr);table.append(thead);
        for(const r of filteredSpecial.slice(specialPage*pageSize,(specialPage+1)*pageSize)){
          const tr=el('tr'),values=el('td'),notes=el('td');
          for(const [k,val] of Object.entries(r.fields))values.append(el('p',(SPECIAL_FIELDS[k]||'Campo')+': '+val));
          if(!Object.keys(r.fields).length)values.append(el('p','Sin valores verificables.','inv-muted'));
          const key=JSON.stringify([r.sourceKey,r.row]);
          const intake=intakeByKey.get(key),link=linkByKey.get(key),sim=simByKey.get(key),prod=productByKey.get(key),historic=historyByKey.get(key);
          for(const text of issueMessages(prod?.issues||historic?.issues||sim?.issues||link?.issues||intake?.issues||r.issues,SPECIAL_FIELDS))notes.append(el('p',text,'inv-muted'));
          for(const text of noticeMessages(r.notices,SPECIAL_FIELDS))notes.append(el('p',text,'inv-muted'));
          if(prod)notes.append(el('p','Cantidad no indicada; esta fila no representa unidades.','inv-muted'));
          if(historic?.match)notes.append(el('p','Coincidencia de identidad actual: '+historic.match.serial+' · Folio '+(historic.match.assetTag||'sin folio')+' · UUID '+historic.match.id+' · revisión '+historic.match.revision+'. No confirma movimiento histórico.','inv-muted'));
          for(const hint of r.hints||[])notes.append(el('p',(SPECIAL_FIELDS[hint.field]||'Serie')+': '+hint.total+' coincidencia(s) exactas de serie en la instantánea, '+hint.compatible+' de categoría compatible. No confirma identidad.','inv-muted'));
          append(tr,el('td',r.row),values,notes);
          if(isIntake){
            const pick=el('td');
            if(canSelectIntake(intake)){
              const check=el('input');check.type='checkbox';check.checked=selectedIntake.has(intake.key);
              check.setAttribute('aria-label','Seleccionar alta de ingreso, fila '+r.row);
              check.disabled=busy||!!prepared||(!check.checked&&selectedIntake.size>=100);
              check.addEventListener('change',()=>{if(check.checked)selectedIntake.add(intake.key);else selectedIntake.delete(intake.key);render();});
              append(pick,check,el('span',' Nuevo ingreso'));
            }else pick.append(el('span','Solo revisión','inv-muted'));
            tr.append(pick);
          }
          if(isLink){
            const pick=el('td');
            if(canSelectRelationship(link))pick.append(button('Revisar vínculo',()=>prepareRelationship(key),busy||!!prepared));
            else pick.append(el('span','Solo revisión','inv-muted'));
            tr.append(pick);
          }
          if(isSim){
            const pick=el('td');
            if(canVerifySim(sim)){
              const label=el('label','ICCID físico (no copiar del Excel)');
              const input=el('input');input.type='text';input.inputMode='numeric';input.maxLength=22;input.autocomplete='off';input.disabled=busy||!!prepared;
              label.append(input);
              const verify=button('Cotejar SIM',()=>{const value=input.value;input.value='';prepareSim(key,value);},true);
              input.addEventListener('input',()=>{verify.disabled=busy||!!prepared||!/^[0-9]{18,22}$/.test(input.value);});
              append(pick,label,verify);
            }else pick.append(el('span','Solo revisión','inv-muted'));
            tr.append(pick);
          }
          if(isProduct){
            const pick=el('td');
            if(canPrepareProduct(prod))pick.append(button('Revisar alta de catálogo',()=>prepareProduct(key),busy||!!prepared));
            else pick.append(el('span','Solo revisión','inv-muted'));
            tr.append(pick);
          }
          body.append(tr);
        }
        if(!filteredSpecial.length){const tr=el('tr'),td=el('td','No hay filas verificables en esta hoja.');td.colSpan=isIntake||isLink||isSim||isProduct?4:3;tr.append(td);body.append(tr);}
        table.append(body);wrap.append(table);panel.append(wrap);
        const nav=el('div',null,'inv-controls inv-pagination');append(nav,button('Anterior',()=>{specialPage--;render();},busy||specialPage===0),el('span','Página '+(specialPage+1)+' de '+maxPages),button('Siguiente',()=>{specialPage++;render();},busy||specialPage>=maxPages-1));panel.append(nav);
        if(isIntake){const eligible=filteredSpecial.filter(r=>canSelectIntake(intakeByKey.get(JSON.stringify([r.sourceKey,r.row])))).length;panel.append(el('p',eligible+' candidatos a alta · '+(filteredSpecial.length-eligible)+' para revisión','inv-muted'));const actions=el('div',null,'inv-controls');append(actions,el('span',selectedIntake.size+' ingresos seleccionados · máximo 100 por lote (todas las páginas)'),button('Limpiar ingresos',()=>{selectedIntake.clear();render();},busy||!!prepared||!selectedIntake.size),button('Preparar lote de ingresos',prepareIntake,busy||!!prepared||!selectedIntake.size,true));panel.append(actions);}
        if(isLink){const eligible=filteredSpecial.filter(r=>canSelectRelationship(linkByKey.get(JSON.stringify([r.sourceKey,r.row])))).length;panel.append(el('p',eligible+' propuestas de vínculo · '+(filteredSpecial.length-eligible)+' para revisión','inv-muted'));}
        if(isSim){const eligible=filteredSpecial.filter(r=>canVerifySim(simByKey.get(JSON.stringify([r.sourceKey,r.row])))).length;panel.append(el('p',eligible+' filas aptas para cotejo físico · '+(filteredSpecial.length-eligible)+' para revisión','inv-muted'));}
        if(isProduct){const eligible=filteredSpecial.filter(r=>canPrepareProduct(productByKey.get(JSON.stringify([r.sourceKey,r.row])))).length;panel.append(el('p',eligible+' propuestas de catálogo · '+(filteredSpecial.length-eligible)+' para revisión. No representa unidades.','inv-muted'));}
        root.append(panel);
      }
      const controls=el('div',null,'inv-controls');
      const searchLabel=el('label','Buscar registros');const search=el('input');search.type='search';search.value=query;search.dataset.invSearch='1';search.disabled=busy||!!prepared;
      search.addEventListener('input',()=>{query=search.value;page=0;render();});searchLabel.append(search);
      const statusLabel=el('label','Resultado');const select=el('select');select.disabled=busy||!!prepared;
      for(const [value,name] of [['all','Todos'],...Object.entries(LABELS)]){const option=el('option',name);option.value=value;select.append(option);}
      select.value=status;select.addEventListener('change',()=>{status=select.value;page=0;render();});statusLabel.append(select);
      append(controls,searchLabel,statusLabel);root.append(controls);
      const filtered=filterRows(analysis.rows,status,query),pages=Math.max(1,Math.ceil(filtered.length/pageSize));page=Math.min(page,pages-1);
      const rows=filtered.slice(page*pageSize,(page+1)*pageSize);
      const selection=el('div',null,'inv-controls');
      append(selection,el('span',selected.size+' registros seleccionados · máximo 100 por lote (todas las páginas)'),
        button('Seleccionar elegibles de esta página',()=>{
          for(const r of rows)if(selected.size<100&&canSelect(r,choices.get(r.key)||{}))selected.add(r.key);render();
        },busy||!!prepared||selected.size>=100),
        button('Limpiar selección',()=>{selected.clear();render();},busy||!!prepared||!selected.size));
      root.append(selection);
      const table=el('div',null,'inv-table-wrap');
      const t=el('table',null,'inv-table'),head=el('thead'),hr=el('tr');
      ['Seleccionar','Origen / fila','Equipo / serie','Resultado','Detalle'].forEach(label=>{const h=el('th',label);h.scope='col';hr.append(h);});head.append(hr);t.append(head);
      const body=el('tbody');t.append(body);
      for(const r of rows){
        const tr=el('tr'),pick=el('td'),check=el('input');check.type='checkbox';check.checked=selected.has(r.key);
        check.setAttribute('aria-label','Seleccionar '+r.sourceKey+' fila '+r.row);
        check.disabled=busy||!!prepared||!canSelect(r,choices.get(r.key)||{})||(!check.checked&&selected.size>=100);
        check.addEventListener('change',()=>{if(check.checked)selected.add(r.key);else selected.delete(r.key);render();});pick.append(check);
        const equip=el('td');append(equip,el('strong',[r.fields.brand,r.fields.model].filter(Boolean).join(' ')||r.category),el('div',r.fields.serial_number||'Sin serie','inv-muted'));
        const details=el('td'),detail=el('details');detail.append(el('summary',r.notices?.length?'Ver detalle · dato opcional omitido':'Ver comparación'));
        for(const text of issueMessages(r.issues))detail.append(el('p',text,'inv-muted'));
        for(const text of noticeMessages(r.notices))detail.append(el('p',text,'inv-muted'));
        for(const d of r.comparison?.decisions||[]){
          if(d.reason==='source_missing')continue;
          const group=el('fieldset',null,'inv-decision');group.append(el('legend',FIELDS[d.field]||d.field));
          const display=v=>v?.present?(v.value??'Vacío'):'No disponible';
          append(group,el('p','Origen anterior: '+display(d.base)),el('p','Portal360: '+display(d.local)),el('p','Excel nuevo: '+display(d.incoming)));
          if(d.action==='conflict'&&resolvable.has(d.field)){
            const choice=el('select');choice.setAttribute('aria-label','Resolución de '+(FIELDS[d.field]||d.field));
            for(const [v,l] of [['','Selecciona una decisión'],['keep_local','Conservar Portal360'],['accept_source','Aceptar Excel']]){const o=el('option',l);o.value=v;choice.append(o);}
            choice.value=(choices.get(r.key)||{})[d.field]||'';choice.disabled=busy||!!prepared;
            choice.addEventListener('change',()=>{
              const c={...(choices.get(r.key)||{})};if(choice.value)c[d.field]=choice.value;else delete c[d.field];
              choices.set(r.key,c);if(!canSelect(r,c))selected.delete(r.key);
              // Update the selection controls without destroying this open detail.
              check.disabled=!canSelect(r,c)||(!check.checked&&selected.size>=100);
              check.checked=selected.has(r.key);
              notify('Decisión registrada en la vista previa; aún no se ha guardado.');
              const opened=[...root.querySelectorAll('details[open]')].map(x=>x.dataset.rowKey||'reports');
              render();for(const x of root.querySelectorAll('details'))if(opened.includes(x.dataset.rowKey||'reports'))x.open=true;
            });group.append(choice);
          }else group.append(el('p',d.action==='review'?'Requiere revisión de identidad':d.action==='keep'?'Conservar dato local':d.action==='propose'?'Proponer cambio':'Coincidencia','inv-muted'));
          detail.append(group);
        }
        detail.dataset.rowKey=r.key;details.append(detail);
        append(tr,pick,el('td',r.sourceKey+' / '+r.row),equip,el('td',LABELS[r.status]||'Revisión'),details);body.append(tr);
      }
      if(!rows.length){const tr=el('tr'),td=el('td','No hay registros con estos filtros.');td.colSpan=5;tr.append(td);body.append(tr);}
      table.append(t);root.append(table);
      const nav=el('div',null,'inv-controls inv-pagination');
      append(nav,button('Anterior',()=>{page--;render();},busy||page===0),el('span','Página '+(page+1)+' de '+pages),button('Siguiente',()=>{page++;render();},busy||page>=pages-1));root.append(nav);
      if(!prepared)root.append(button('Preparar lote de activos básicos',prepare,busy||!selected.size,true));
      else{
        const confirmPanel=el('div',null,'inv-panel');confirmPanel.dataset.invConfirm='1';
        const rel=prepared.relationship,prod=prepared.product;
        if(prod){
          append(confirmPanel,el('h3','Confirmar producto nuevo'),el('p',prod.sourceKey+' / fila '+prod.row+' · solicitud '+prepared.batchId),
            el('p','Descripción: '+prod.label),el('p','Número de parte: '+prod.partNumber),el('p','Categoría: Accesorio · UUID '+prod.id),
            el('p','Solo se registra el producto de catálogo. No se crea stock, saldo ni movimiento.'));
          const verified=el('label',' Verifiqué el número de parte y la descripción como producto distinto.');
          const check=el('input');check.type='checkbox';check.checked=physicalVerified;check.disabled=busy||attempted;verified.prepend(check);
          const save=button(attempted?'Reintentar misma solicitud':'Confirmar alta de catálogo',confirm,busy||(!attempted&&!physicalVerified),true);
          check.addEventListener('change',()=>{physicalVerified=check.checked;save.disabled=busy||(!attempted&&!physicalVerified);});
          append(confirmPanel,verified,save);
        }else if(rel){
          const isSim=rel.sourceKey==='ESCANER.XLSX|SIM';
          append(confirmPanel,el('h3',isSim?'Confirmar vínculo de SIM':'Confirmar vínculo de batería'),el('p',rel.sourceKey+' / fila '+rel.row+' · solicitud '+prepared.batchId),
            el('p',(isSim?'Equipo ('+rel.parent.category+'): ':'Escáner: ')+rel.parent.serial+' · Folio '+(rel.parent.assetTag||'sin folio')+' · UUID '+rel.parent.id+' · revisión '+rel.parent.revision),
            el('p',(isSim?'SIM: ICCID terminado en '+rel.child.iccidSuffix:'Batería: '+rel.child.serial)+' · Folio '+(rel.child.assetTag||'sin folio')+' · UUID '+rel.child.id+' · revisión '+rel.child.revision),
            el('p','Se registrará únicamente el vínculo; no se crean activos, no se modifica su estado ni se asigna custodia.'));
          const verified=el('label',isSim?' Verifiqué el ICCID físico, la serie del equipo, la asociación y que no hay custodia vigente.':' Verifiqué físicamente ambas series, la asociación y que no hay custodia vigente.');
          const check=el('input');check.type='checkbox';check.checked=physicalVerified;check.disabled=busy||attempted;verified.prepend(check);
          const save=button(attempted?'Reintentar misma solicitud':'Confirmar vínculo',confirm,busy||(!attempted&&!physicalVerified),true);
          check.addEventListener('change',()=>{physicalVerified=check.checked;save.disabled=busy||(!attempted&&!physicalVerified);});
          append(confirmPanel,verified,save);
        }else{
        const intake=prepared.rows.every(r=>r.source_key==='PC.XLSM|INGRESO');
        append(confirmPanel,el('h3',intake?'Confirmar altas de ingreso':'Confirmar lote'),el('p',prepared.rows.length+' registros · '+prepared.batchId),
          el('p','Solo se enviarán los campos autorizados. La base volverá a validar permisos, identidad y revisiones.'));
        if(intake)confirmPanel.append(el('p','Se crearán computadoras nuevas con estado desconocido, sin responsable, ubicación ni movimiento de custodia. Verifica la identidad de cada equipo antes de confirmar.'));
        const exact=el('details');exact.append(el('summary','Revisar los '+prepared.rows.length+' registros del lote'));
        const exactList=el('ul',null,'inv-file-list');
        for(const r of prepared.rows){
          const li=el('li');li.append(el('strong',r.fields.serial_number+' — '+(r.action==='new'?'Alta':'Coincidencia')));
          li.append(el('p',r.source_key+' / '+r.source_row,'inv-muted'));
          for(const [field,value] of Object.entries(r.fields))if(field!=='serial_number')
            li.append(el('p',(FIELDS[field]||field)+': '+value+' (origen)','inv-muted'));
          for(const [field,value] of Object.entries(r.resolutions||{}))
            li.append(el('p',(FIELDS[field]||field)+': '+(value==='keep_local'?'Conservar Portal360':'Aceptar Excel')));
          exactList.append(li);
        }
        exact.append(exactList);confirmPanel.append(exact);
        append(confirmPanel,button(attempted?'Reintentar mismo lote':'Confirmar y guardar',confirm,busy,true));
        }
        if(!attempted)confirmPanel.append(button(prod?'Cancelar alta':rel?'Cancelar vínculo':'Cancelar lote',cancelPrepared,busy));
        else{
          const acknowledge=el('label',' He consultado el historial y entiendo que descartar la vista no revierte la operación.');
          const ack=el('input');ack.type='checkbox';ack.disabled=busy;acknowledge.prepend(ack);
          const discard=button('Descartar vista pendiente',discardUncertain,true);
          ack.addEventListener('change',()=>{discard.disabled=busy||!ack.checked;});
          append(confirmPanel,acknowledge,discard);
        }
        root.append(confirmPanel);
      }
      if(wasSearch&&!search.disabled){search.focus();if(caret!==null)search.setSelectionRange(caret,caret);}
    }
    render();return Object.freeze({destroy});
  }
  return Object.freeze({canSelect,canSelectIntake,canSelectRelationship,canVerifySim,canPrepareProduct,filterRows,selectedPayload,defaultSheetKeys,issueMessages,noticeMessages,mount});
});
