/* Inventory route host and dashboard. No persistent data or direct API calls. */
(function(root,factory){
  'use strict';const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.InventoryWorkspace=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function access(user){
    if(!user||user.active!==true||!['admin','member'].includes(user.role))return {read:false,manage:false};
    const read=user.department==='it'||(user.role==='admin'&&user.isSuperAdmin===true);
    return {read,manage:read&&user.role==='admin'};
  }
  function contextKey(user,route,assetId=null,assetFilter=null){
    const p=access(user);
    if(!p.read||!user.id||!['dashboard','assets','people','stock','catalogs','import'].includes(route)||['import','catalogs'].includes(route)&&!p.manage||
      (assetId!==null&&(route!=='assets'||typeof assetId!=='string'||!uuid.test(assetId)))||
      (assetFilter!==null&&(route!=='assets'||assetId!==null||!decodeAssetFilter(assetFilter.kind,assetFilter.value))))return null;
    return JSON.stringify([user.id,user.role,user.department,user.isSuperAdmin===true,route,assetId,assetFilter?.kind??null,assetFilter?.value??null]);
  }
  function normalizeDashboard(value){
    const keys=['total','in_custody','available','repair','in_storage','warranty','damaged','return_to_puebla','unknown','retired','lost','stock_units'];
    if(!value||typeof value!=='object'||!Array.isArray(value.categories))throw new Error('Resumen inválido');
    const out={};for(const k of keys){
      if(!Number.isSafeInteger(value[k])||value[k]<0)throw new Error('Resumen inválido');
      out[k]=value[k];
    }
    const seen=new Set();
    out.categories=value.categories.map(c=>{
      if(!c||typeof c.code!=='string'||!categoryCode.test(c.code)||seen.has(c.code)||typeof c.label!=='string'||typeof c.active!=='boolean'||!Number.isSafeInteger(c.total)||c.total<0)
        throw new Error('Categoría inválida');
      seen.add(c.code);return {code:c.code,label:c.label,active:c.active,total:c.total};
    });
    if(out.categories.reduce((a,c)=>a+c.total,0)!==out.total||
      out.available+out.in_custody>out.total||out.repair+out.in_storage+out.warranty+out.damaged+out.return_to_puebla+out.unknown+out.retired+out.lost>out.total||
       out.available+out.repair+out.warranty+out.damaged+out.return_to_puebla+out.unknown+out.retired+out.lost>out.total)
      throw new Error('Resumen inconsistente');
    return out;
  }
  const states=Object.freeze({unknown:'Por verificar',operational:'Operativo',in_storage:'Resguardo',repair:'En reparación',warranty:'En garantía',damaged:'Dañado',return_to_puebla:'De regreso a Puebla',retired:'Retirado',lost:'Extraviado'});
  const AssetForm=globalThis.InventoryAssetForm;
  const categoryCode=/^[a-z][a-z0-9_]{1,39}$/;
  const assetListStates=Object.freeze({available:'Disponibles',in_custody:'En custodia',...states});
  const dashboardMetrics=Object.freeze([
    ['total','Activos individuales','database','blue'],['in_custody','En custodia','users','indigo'],
    ['available','Disponibles','checkCircle','green'],['in_storage','Resguardo','archive','cyan'],
    ['repair','En reparación','wrench','orange'],['warranty','En garantía','shield','violet'],
    ['damaged','Dañados','alert','red'],['return_to_puebla','De regreso a Puebla','package','amber'],
    ['unknown','Estado por verificar','clock','amber'],['retired','Retirados','power','slate'],
    ['lost','Extraviados','alert','red'],['stock_units','Unidades de stock','package','teal']
  ].map(Object.freeze));
  const categoryVisuals=Object.freeze({accessory:['package','indigo'],battery:['battery','green'],charger:['plug','amber'],computer:['laptop','blue'],scanner:['scanner','cyan'],printer:['printer','violet'],tablet:['tablet','teal'],sim:['sim','orange'],phone:['phone','indigo']});
  function decodeAssetFilter(kind,value){
    if(typeof value!=='string')return null;
    if(kind==='estado'&&Object.hasOwn(assetListStates,value))return Object.freeze({kind,value});
    if(kind==='categoria'&&categoryCode.test(value))return Object.freeze({kind,value});
    return null;
  }
  function decodeAssetFilterFromHash(hash){
    const raw=String(hash||'').replace(/^#\/?/,'');
    const parts=raw.split('/').filter(Boolean);
    if(parts.length!==4||parts[0]!=='inventarios'||parts[1]!=='activos')return null;
    return decodeAssetFilter(parts[2],parts[3]);
  }
  function assetFilterHref(kind,value){
    const filter=decodeAssetFilter(kind,value);
    return filter?'#/inventarios/activos/'+filter.kind+'/'+filter.value:null;
  }
  function dashboardMetricHref(key,count){
    if(!Number.isSafeInteger(count)||count<=0||!dashboardMetrics.some(m=>m[0]===key))return null;
    if(key==='total')return '#/inventarios/activos';
    if(key==='stock_units')return '#/inventarios/existencias';
    return assetFilterHref('estado',key);
  }
  function dashboardCategoryHref(category){
    return category&&Number.isSafeInteger(category.total)&&category.total>0?assetFilterHref('categoria',category.code):null;
  }
  function matchesAssetListState(asset,state){
    if(!state)return true;
    if(state==='in_custody')return asset.in_custody===true;
    if(state==='available')return ['operational','in_storage'].includes(asset.operational_state)&&asset.in_custody===false&&asset.linked_child===false;
    return Object.hasOwn(states,state)&&asset.operational_state===state;
  }
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const nameOf=a=>a.category_code==='sim'?['SIM',a.brand].filter(Boolean).join(' · '):[a.brand,a.model].filter(Boolean).join(' ')||a.category_label||a.category_code||'Activo';
  // Location filters refer to the asset's own registered location, not
  // an inferred location by custody, linked equipment, or a textual name.
  function decodeLocationFilter(value,includeUnlocated){
    if(value==='')return Object.freeze({locationId:null,unlocated:false});
    if(value==='unlocated'&&includeUnlocated===true)return Object.freeze({locationId:null,unlocated:true});
    if(typeof value!=='string'||!uuid.test(value))throw new Error('Filtro de ubicación inválido.');
    return Object.freeze({locationId:value,unlocated:false});
  }
  function locationFilterChoices(locations,includeUnlocated){
    if(!Array.isArray(locations)||locations.length>500)throw new Error('Ubicaciones no verificables.');
    const choices=[['','Todas las ubicaciones']],seen=new Set();
    if(includeUnlocated===true)choices.push(['unlocated','Sin ubicación registrada']);
    for(const l of locations){
      if(!l||typeof l.id!=='string'||!uuid.test(l.id)||seen.has(l.id.toLowerCase())||
        typeof l.name!=='string'||!l.name.trim()||typeof l.active!=='boolean')throw new Error('Ubicación inválida.');
      seen.add(l.id.toLowerCase());choices.push([l.id,l.name+(l.active?'':' · Inactiva')+' · '+l.id]);
    }
    return choices;
  }
  function createLocationFilter(doc,api,includeUnlocated,isAlive){
    const wrap=doc.createElement('div');wrap.className='inv-location-filter';
    const label=doc.createElement('label');label.textContent='Ubicación registrada';
    const select=doc.createElement('select');label.append(select);
    const refresh=doc.createElement('button');refresh.type='button';refresh.className='btn btn-ghost';refresh.textContent='Actualizar ubicaciones';
    const status=doc.createElement('p');status.className='inv-muted';status.setAttribute('role','status');
    let loading=false;
    function fill(choices){
      const selected=select.value;
      if(selected&&!choices.some(([key])=>key===selected))choices.push([selected,'Ubicación no disponible · '+selected]);
      select.replaceChildren();
      for(const [key,text] of choices){const option=doc.createElement('option');option.value=key;option.textContent=text;select.append(option);}
      select.value=selected||'';
    }
    fill(locationFilterChoices([],includeUnlocated));
    async function load(){
      if(loading||!isAlive())return;
      loading=true;refresh.disabled=true;status.textContent='Consultando ubicaciones…';
      try{
        const choices=locationFilterChoices(await api.locationFilterOptions(),includeUnlocated);
        if(!isAlive())return;fill(choices);status.textContent='';
      }catch(_){if(isAlive())status.textContent='No se pudo verificar la lista completa de ubicaciones. Puedes consultar todos los registros o reintentar.';}
      finally{if(isAlive()){loading=false;refresh.disabled=false;}}
    }
    refresh.addEventListener('click',load);wrap.append(label,refresh,status);void load();
    return {wrap,select,refresh:load};
  }
  function visiblePhoneNumbers(values){
    if(!Array.isArray(values))return [];
    return [...new Set(values.filter(v=>typeof v==='string'&&/^[+]?[0-9]{7,15}$/.test(v)))];
  }
  function normalizeAssetPage(data,filter={locationId:null,unlocated:false}){
    const cursor=data&&data.next_cursor;
    const validCursor=cursor===undefined||cursor===null||(typeof cursor==='string'&&/^[0-9a-f]{1,4096}$/.test(cursor));
    if(!data||!Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||!Array.isArray(data.categories)
      ||(data.more&&data.rows.length!==25)||!validCursor||(data.more&&typeof cursor!=='string')||(!data.more&&typeof cursor==='string'))
      throw new Error('Listado inválido');
    const ids=new Set();
    for(const a of data.rows){
      if(!a||!uuid.test(a.id)||ids.has(a.id)||!Object.hasOwn(states,a.operational_state)||typeof a.category_label!=='string'||
        !(a.location_id===null?a.location_name===null&&a.location_active===null:
          typeof a.location_id==='string'&&uuid.test(a.location_id)&&typeof a.location_name==='string'&&!!a.location_name.trim()&&typeof a.location_active==='boolean')||
        (filter.locationId!=null&&a.location_id!==filter.locationId)||(filter.unlocated&&a.location_id!==null)||
         (filter.category&&a.category_code!==filter.category)||!matchesAssetListState(a,filter.state))
        throw new Error('Activo inválido');
      ids.add(a.id);
    }
    for(const c of data.categories)if(!c||typeof c.code!=='string'||typeof c.label!=='string')throw new Error('Categoría inválida');
    return data;
  }

  const transferReasons=Object.freeze({relocation:'Traslado entre ubicaciones',register:'Registro inicial de ubicación',correction:'Corrección de ubicación registrada'});
  const validLocationId=v=>v===null||typeof v==='string'&&uuid.test(v);
  function validTransferPair(from,to,reason){
    return validLocationId(from)&&validLocationId(to)&&from?.toLowerCase()!==to?.toLowerCase()&&
      (reason==='relocation'&&from!==null&&to!==null||reason==='register'&&from===null&&to!==null||reason==='correction');
  }
  function transferEligible(data){
    const a=data?.asset;
    return !!a&&typeof a.id==='string'&&uuid.test(a.id)&&Number.isSafeInteger(a.revision)&&a.revision>=1&&a.revision<Number.MAX_SAFE_INTEGER&&
      ['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla'].includes(a.operational_state)&&data.retirement===null&&validLocationId(a.location_id)&&
      (a.location_id===null?a.location_name===null:typeof a.location_name==='string'&&!!a.location_name.trim())&&
      Array.isArray(data.custody)&&data.custody.length===0&&Array.isArray(data.links)&&data.links.length===0&&data.links_more===false;
  }
  function buildTransferRequest(data,locations,to,reason,verified,requestId){
    const choices=locationOptions(locations,null);
    if(!transferEligible(data)||!validTransferPair(data.asset.location_id,to,reason)||verified!==true||
      typeof requestId!=='string'||!uuid.test(requestId)||(to!==null&&!choices.some(([id])=>id===to)))
      throw new Error('Verifica equipo, origen, destino activo y motivo de cambio.');
    return Object.freeze({requestId,id:data.asset.id,expected:data.asset.revision,from:data.asset.location_id,to,reason});
  }
  function groupTransferEligible(data,manage){
    const a=data?.asset;
    return manage===true&&!!a&&typeof a.id==='string'&&uuid.test(a.id)&&typeof a.location_id==='string'&&uuid.test(a.location_id)&&
      ['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla'].includes(a.operational_state)&&data.retirement===null&&
      Array.isArray(data.custody)&&data.custody.length===0&&Array.isArray(data.links)&&data.links.length>=1&&data.links.length<=50&&
      data.links_more===false&&data.links.every(l=>l?.direction==='child');
  }
  function normalizeGroupPreview(data,parentId){
    const validId=v=>typeof v==='string'&&uuid.test(v)&&v===v.toLowerCase();
    if(!data||data.parent_id!==parentId||!validId(parentId)||!validId(data.from_id)||
      typeof data.from_name!=='string'||!data.from_name.trim()||!Array.isArray(data.members)||
      data.members.length<2||data.members.length>51||!Array.isArray(data.manifest)||data.manifest.length!==data.members.length)
      throw new Error('Conjunto no verificable.');
    let previous='',roots=0;const links=new Set();
    for(let i=0;i<data.members.length;i++){
      const m=data.members[i],ref=data.manifest[i];
      if(!m||!ref||!validId(m.asset_id)||m.asset_id<=previous||!Number.isSafeInteger(m.revision)||m.revision<1||m.revision>=Number.MAX_SAFE_INTEGER||
        typeof m.category_label!=='string'||!m.category_label.trim()||['asset_tag','serial_number','brand','model'].some(k=>m[k]!==null&&typeof m[k]!=='string')||
        Object.keys(ref).length!==3||ref.asset_id!==m.asset_id||ref.revision!==m.revision||ref.link_id!==m.link_id)
        throw new Error('Identidad o revisión del conjunto no verificable.');
      if(m.asset_id===parentId){if(m.link_id!==null)throw new Error('Equipo principal inválido.');roots++;}
      else{if(!validId(m.link_id)||links.has(m.link_id))throw new Error('Vínculo inválido.');links.add(m.link_id);}
      previous=m.asset_id;
    }
    if(roots!==1)throw new Error('Equipo principal no verificable.');
    return data;
  }
  function buildGroupTransfer(data,parentId,locations,to,confirmed,requestId){
    normalizeGroupPreview(data,parentId);
    if(confirmed!==true||typeof requestId!=='string'||!uuid.test(requestId)||typeof to!=='string'||!uuid.test(to)||to===data.from_id||
      !locationOptions(locations,null).some(([id])=>id===to))throw new Error('Verifica conjunto y destino activo.');
    const members=Object.freeze(data.manifest.map(m=>Object.freeze({asset_id:m.asset_id,revision:m.revision,link_id:m.link_id})));
    return Object.freeze({requestId,parentId,from:data.from_id,to,members,confirmed:true});
  }
  function normalizeTransferHistory(data,assetId,beforeRevision=null){
    if(!data||!Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||data.more&&data.rows.length!==25)
      throw new Error('Historial de ubicación inválido.');
    const seen=new Set();let previous=beforeRevision??Infinity;
    for(const r of data.rows){
      if(!r||r.record_id!==assetId||typeof r.request_id!=='string'||!uuid.test(r.request_id)||seen.has(r.request_id)||
        typeof r.actor_id!=='string'||!uuid.test(r.actor_id)||!Number.isSafeInteger(r.previous_revision)||r.previous_revision<1||
        !Number.isSafeInteger(r.new_revision)||r.new_revision!==r.previous_revision+1||r.new_revision>=previous||
        !validTransferPair(r.from_id,r.to_id,r.reason)||
        (r.group_transfer_id!=null&&(typeof r.group_transfer_id!=='string'||!uuid.test(r.group_transfer_id)||r.reason!=='relocation'))||
        !(r.from_id===null?r.from_name===null:typeof r.from_name==='string'&&!!r.from_name.trim())||
        !(r.to_id===null?r.to_name===null:typeof r.to_name==='string'&&!!r.to_name.trim())||
        typeof r.occurred_at!=='string'||!Number.isFinite(Date.parse(r.occurred_at)))throw new Error('Cambio de ubicación no verificable.');
      seen.add(r.request_id);previous=r.new_revision;
    }
    return data;
  }
  const retirementReasons=Object.freeze({obsolete:'Obsolescencia',irreparable:'Daño irreparable',lease_end:'Fin de arrendamiento',other_approved:'Otra baja autorizada'});
  function retirementEligible(data,manage){
    const a=data?.asset;
    return manage===true&&!!a&&typeof a.id==='string'&&uuid.test(a.id)&&Number.isSafeInteger(a.revision)&&a.revision>=1&&a.revision<Number.MAX_SAFE_INTEGER&&
      ['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla'].includes(a.operational_state)&&data.retirement===null&&
      Array.isArray(data.custody)&&data.custody.length===0&&Array.isArray(data.links)&&data.links.length===0&&data.links_more===false;
  }
  function buildRetirementRequest(data,manage,reason,verified,requestId){
    if(!retirementEligible(data,manage)||!Object.hasOwn(retirementReasons,reason)||verified!==true||
      typeof requestId!=='string'||!uuid.test(requestId))throw new Error('La baja requiere un activo apto, motivo autorizado y verificación física.');
    return Object.freeze({requestId,id:data.asset.id,expected:data.asset.revision,reason});
  }
  function normalizeRetirement(value,asset){
    if(value===null)return null; // Legacy retired records have no invented provenance.
    if(!value||asset.operational_state!=='retired'||typeof value.request_id!=='string'||!uuid.test(value.request_id)||
      !Object.hasOwn(retirementReasons,value.reason)||!['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla'].includes(value.previous_state)||
      !Number.isSafeInteger(value.previous_revision)||value.previous_revision<1||value.new_revision!==value.previous_revision+1||
      value.new_revision!==asset.revision||typeof value.occurred_at!=='string'||!Number.isFinite(Date.parse(value.occurred_at)))
      throw new Error('Baja no verificable.');
    return value;
  }
  const movementReasons=Object.freeze({receipt:'Entrada',issue:'Salida',adjustment:'Ajuste diferencial'});
  const stockReasons=Object.freeze({...movementReasons,transfer_out:'Transferencia · Salida',transfer_in:'Transferencia · Entrada'});
  const stockMax=2147483647;
  const stockQuantity=v=>Number.isSafeInteger(v)&&v>=0&&v<=stockMax;
  function normalizeStockRow(r){
    if(!r||![r.id,r.product_id,r.location_id].every(v=>typeof v==='string'&&uuid.test(v))||
      !stockQuantity(r.quantity)||typeof r.product_label!=='string'||!r.product_label.trim()||
      typeof r.location_name!=='string'||!r.location_name.trim()||
      typeof r.category_label!=='string'||typeof r.category_code!=='string'||
      typeof r.product_active!=='boolean'||typeof r.location_active!=='boolean'||
      (r.part_number!==null&&typeof r.part_number!=='string'))throw new Error('Existencia no verificable.');
    return r;
  }
  function normalizeStockPage(data,locationId=null){
    if(!data||!Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||data.more&&data.rows.length!==25)
      throw new Error('Listado de existencias inválido.');
    const seen=new Set();
    for(const row of data.rows){normalizeStockRow(row);if(seen.has(row.id)||(locationId!==null&&row.location_id!==locationId))throw new Error('Existencia repetida o fuera del filtro.');seen.add(row.id);}
    return data;
  }
  function normalizeStockDetail(data,id){
    if(!data||normalizeStockRow(data.stock).id!==id||!Array.isArray(data.rows)||data.rows.length>25||
      typeof data.more!=='boolean'||data.more&&data.rows.length!==25)throw new Error('Ficha de existencia inválida.');
    const seen=new Set();
    for(const r of data.rows){
      if(!r||typeof r.id!=='string'||!uuid.test(r.id)||seen.has(r.id)||r.stock_id!==id||
        !stockQuantity(r.quantity_before)||!stockQuantity(r.quantity_after)||!Number.isSafeInteger(r.delta)||r.delta===0||
        r.quantity_before+r.delta!==r.quantity_after||!Object.hasOwn(stockReasons,r.reason)||
        (['receipt','transfer_in'].includes(r.reason)&&r.delta<0)||(['issue','transfer_out'].includes(r.reason)&&r.delta>0)||
        (['transfer_in','transfer_out'].includes(r.reason)?(![r.transfer_request_id,r.peer_stock_id].every(v=>typeof v==='string'&&uuid.test(v))||r.peer_stock_id===id):r.transfer_request_id!=null||r.peer_stock_id!=null)||
        (r.count_request_id!=null&&(r.reason!=='adjustment'||typeof r.count_request_id!=='string'||!uuid.test(r.count_request_id)))||
        typeof r.occurred_at!=='string'||!Number.isFinite(Date.parse(r.occurred_at)))throw new Error('Movimiento no verificable.');
      seen.add(r.id);
    }
    return data;
  }
  function buildStockCount(source,raw,action,confirmed,requestId){
    normalizeStockRow(source);
    if(!source.product_active||!source.location_active||!Number.isSafeInteger(source.revision)||source.revision<1||source.revision>=Number.MAX_SAFE_INTEGER||
      typeof requestId!=='string'||!uuid.test(requestId)||!['observe','reconcile'].includes(action)||confirmed!==true||
      typeof raw!=='string'||!/^\d+$/.test(raw.trim()))throw new Error('Verifica la existencia y confirma el conteo físico.');
    const counted=Number(raw.trim());
    if(!stockQuantity(counted)||action==='reconcile'&&counted===source.quantity)
      throw new Error('Cantidad inválida o sin diferencia. Si coincide, registra solo el conteo.');
    return Object.freeze({requestId,id:source.id,expected:source.quantity,revision:source.revision,counted,action,confirmed:true});
  }
  function normalizeStockCounts(data,stockId){
    if(!data||!Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||data.more&&data.rows.length!==25)
      throw new Error('Historial de conteos inválido.');
    const seen=new Set();
    for(const r of data.rows){
      if(!r||r.stock_id!==stockId||![r.request_id,r.actor_id].every(v=>typeof v==='string'&&uuid.test(v))||seen.has(r.request_id)||
        !Number.isSafeInteger(r.expected_revision)||r.expected_revision<1||!stockQuantity(r.registered_quantity)||!stockQuantity(r.counted_quantity)||
        !['observe','reconcile'].includes(r.action)||
        (r.action==='observe'?r.movement_id!==null:typeof r.movement_id!=='string'||!uuid.test(r.movement_id)||r.registered_quantity===r.counted_quantity)||
        typeof r.occurred_at!=='string'||!Number.isFinite(Date.parse(r.occurred_at)))throw new Error('Conteo no verificable.');
      seen.add(r.request_id);
    }
    return data;
  }
  function buildStockCreate(productId,locationId,id,requestId){
    if(![productId,locationId,id,requestId].every(v=>typeof v==='string'&&uuid.test(v)))throw new Error('Selecciona producto y ubicación válidos.');
    return Object.freeze({productId,locationId,id,requestId});
  }
  function buildStockMovement(id,reason,raw,observed,manage,requestId){
    if(![id,requestId].every(v=>typeof v==='string'&&uuid.test(v))||!Object.hasOwn(movementReasons,reason)||
      (reason==='adjustment'&&manage!==true)||!stockQuantity(observed)||typeof raw!=='string'||
      !(reason==='adjustment'?/^[+-]?[0-9]+$/:/^[0-9]+$/).test(raw.trim()))throw new Error('Indica una cantidad entera válida.');
    const num=Number(raw.trim()),delta=reason==='issue'?-num:num;
    if(!Number.isSafeInteger(delta)||delta===0||Math.abs(delta)>stockMax||!stockQuantity(observed+delta))
      throw new Error('Cantidad fuera de rango para el saldo consultado. Actualiza la ficha antes de volver a intentar.');
    return Object.freeze({id,reason,delta,requestId});
  }
  function normalizeStockTransferCandidates(data,source){
    normalizeStockRow(source);
    if(!data||!Array.isArray(data.rows)||data.rows.length>500||data.more!==false||!source.product_active||!source.location_active)
      throw new Error('Destinos no verificables.');
    const ids=new Set(),locations=new Set();
    for(const r of data.rows){
      normalizeStockRow(r);
      if(r.product_id!==source.product_id||r.id===source.id||r.location_id===source.location_id||ids.has(r.id)||locations.has(r.location_id)||!r.product_active||!r.location_active)
        throw new Error('Destino no compatible.');
      ids.add(r.id);locations.add(r.location_id);
    }
    return data.rows;
  }
  function buildStockTransfer(source,target,raw,confirmed,requestId){
    normalizeStockRow(source);normalizeStockRow(target);
    if(confirmed!==true||typeof requestId!=='string'||!uuid.test(requestId)||source.id===target.id||source.product_id!==target.product_id||
       source.location_id===target.location_id||![source,target].every(r=>r.product_active&&r.location_active)||
       typeof raw!=='string'||!/^\d+$/.test(raw.trim()))throw new Error('Verifica origen, destino y unidades.');
    const units=Number(raw.trim());
    if(!Number.isSafeInteger(units)||units<1||units>source.quantity||!stockQuantity(target.quantity+units))throw new Error('Cantidad fuera de rango.');
    return Object.freeze({requestId,fromId:source.id,toId:target.id,units,expectedFrom:source.quantity,expectedTo:target.quantity,confirmed:true});
  }
  function productOptions(products){
    if(!Array.isArray(products)||products.length>500)throw new Error('Productos no verificables.');
    const seen=new Set(),options=[['','Selecciona un producto']];
    for(const p of products){
      if(!p||typeof p.id!=='string'||!uuid.test(p.id)||seen.has(p.id)||typeof p.label!=='string'||!p.label.trim()||
        p.active!==true||(p.part_number!==null&&typeof p.part_number!=='string')||typeof p.category_code!=='string')
        throw new Error('Producto inválido.');
      seen.add(p.id);options.push([p.id,p.label+(p.part_number?' · '+p.part_number:'')+' · '+p.id.slice(0,8)]);
    }
    return options;
  }
  function mountStockRequest(host,title,description,configure,execute,actions){
    const doc=host.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const form=el('form',null,'inv-panel'),fields=el('fieldset',null,'inv-editor-fields'),reviewPanel=el('div',null,'inv-panel inv-stock-review');
    const status=el('p',null,'inv-status'),reference=el('p',null,'inv-muted'),controls=el('div',null,'inv-controls');
    status.setAttribute('role','status');
    const prepare=configure(fields,el);
    const submit=el('button','Revisar','btn btn-primary');submit.type='submit';
    const edit=el('button','Editar','btn btn-ghost');edit.type='button';
    const cancel=el('button','Cancelar','btn btn-ghost');cancel.type='button';
    let review=null,busy=false,uncertain=false,exitConfirmed=false,finished=false,sent=false,resultId=null;
    function report(message,tone){status.textContent=message;status.dataset.tone=tone||'';}
    function update(){
      fields.disabled=busy||!!review||finished;reviewPanel.hidden=!review;
      submit.disabled=busy||finished;submit.textContent=busy?'Confirmando…':sent?'Reintentar misma solicitud':review?'Confirmar':'Revisar';
      edit.hidden=!review||sent||busy||finished;
      cancel.disabled=busy;cancel.textContent=finished?(actions.finishLabel||'Ver existencia'):uncertain?'Salir sin verificar':'Cancelar';
    }
    edit.addEventListener('click',()=>{if(!actions.valid()||busy||sent||finished)return;review=null;reviewPanel.replaceChildren();reference.textContent='';report('');update();});
    cancel.addEventListener('click',()=>{
      if(!actions.valid()||busy)return;
      if(finished){actions.open(resultId);return;}
      if(uncertain&&!exitConfirmed){exitConfirmed=true;report('Salir no revierte la operación. Conserva el UUID de solicitud y consúltalo en el resumen. Pulsa de nuevo para salir.','error');return;}
      actions.cancel();
    });
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(!actions.valid()||busy||finished)return;
      if(!review){
        try{
          review=prepare();reviewPanel.replaceChildren(el('h3','Revisar solicitud'),el('p',review.summary),el('p','Confirma únicamente si coincide con la operación física.','inv-muted'));
          reference.textContent='Solicitud: '+review.request.requestId;report('');update();
        }catch(error){report(error.message||'Solicitud inválida.','error');}
        return;
      }
      busy=true;sent=true;exitConfirmed=false;update();report('Confirmando en el servidor…');
      let result;try{result=await execute(review.request);}catch(_){result={status:'unknown'};}
      if(!actions.valid())return;busy=false;
      if(result?.status==='saved'&&typeof result.resultId==='string'&&uuid.test(result.resultId)){
        finished=true;uncertain=false;resultId=result.resultId;report(actions.successMessage||'Operación confirmada. Consulta la ficha para ver el saldo registrado.','success');
      }else if(!uncertain&&result?.status==='stale'&&actions.staleId){
        finished=true;resultId=actions.staleId;report('La revisión cambió. Consulta de nuevo la ficha antes de preparar otra solicitud.','error');
      }else if(!uncertain&&['rejected','duplicate'].includes(result?.status)){
        sent=false;review=null;reviewPanel.replaceChildren();reference.textContent='';
        report(result.status==='duplicate'?'Ya existe una fila para ese producto y ubicación. Consulta el listado antes de crear otra.':(actions.rejectMessage||'El servidor rechazó la operación. Verifica permisos, disponibilidad y saldo actual.'),'error');
      }else{
        uncertain=true;report('Resultado incierto. Reintenta exactamente esta solicitud o verifica su UUID en el resumen antes de iniciar otra.','error');
      }
      update();
    });
    controls.append(submit,edit,cancel);form.append(el('h3',title),el('p',description,'inv-muted'),fields,reviewPanel,controls,status,reference);
    host.replaceChildren(form);update();
  }
  function catalogHeader(el,title,description,action){
    const heading=el('div',null,'inv-catalog-heading'),intro=el('div',null,'inv-catalog-intro');
    intro.append(el('h2',title),el('p',description,'inv-muted'));
    heading.append(intro);
    if(action){
      action.className='btn btn-primary inv-register-action';
      const plus=el('span',null,'inv-register-plus');
      plus.setAttribute('aria-hidden','true');
      action.prepend(plus);
      heading.append(action);
    }
    return heading;
  }
  function catalogSearch(form,input,selectors,readFilters,invalidate,load){
    let timer=null,disposed=false;
    input.parentElement.className='inv-catalog-query';
    function cancel(){clearTimeout(timer);timer=null;}
    function search(){
      cancel();
      if(disposed||form.hidden)return;
      readFilters();void load();
    }
    form.addEventListener('submit',event=>{event.preventDefault();search();});
    for(const select of selectors)select.addEventListener('change',search);
    input.addEventListener('input',event=>{
      if(disposed||form.hidden)return;
      const waiting=timer!==null;
      cancel();
      if(event.isComposing)return;
      if(!input.value.trim()){search();return;}
      readFilters();
      if(!waiting)invalidate();
      timer=setTimeout(search,300);
    });
    return {search,cancel,destroy(){disposed=true;cancel();}};
  }
  function mountStock(host,api,manage){
    const doc=host.ownerDocument;let alive=true,seq=0,query='',locationId=null,cursors=[null],page=null,referenceView=null;
    const root=doc.createElement('section');root.className='inventory-import-view';host.append(root);
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const fmt=n=>n.toLocaleString('es-MX'),signed=n=>(n>0?'+':'')+fmt(n);
    const form=el('form',null,'inv-panel'),controls=el('div',null,'inv-controls'),label=el('label','Buscar existencias');
    const input=el('input');input.type='search';input.maxLength=180;input.placeholder='Producto, número de parte o ubicación';input.autocomplete='off';label.append(input);
    const location=createLocationFilter(doc,api,false,()=>alive);
    controls.append(label,location.wrap,btn('Limpiar filtros',()=>{input.value='';location.select.value='';live.search();}));
    if(manage)controls.append(btn('Ubicaciones de stock',openStockLocations));
    form.append(controls);
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    const heading=catalogHeader(el,'Existencias','Inventario por producto y ubicación, separado de los activos con custodia individual.',
      manage?btn('Registrar existencia',()=>void create()):null);
    root.append(heading,form,content);
    const live=catalogSearch(form,input,[location.select],()=>{
      query=input.value.trim();locationId=decodeLocationFilter(location.select.value,false).locationId;cursors=[null];
    },()=>{seq++;content.replaceChildren(el('p','Consultando existencias…','inv-panel'));},load);
    function openStockLocations(){
      if(!alive||!manage||referenceView)return;
      seq++;live.cancel();heading.hidden=form.hidden=true;content.replaceChildren();
      referenceView=mountReferenceCatalogs(content,api,'location',()=>{
        if(!alive)return;
        referenceView?.destroy();referenceView=null;void location.refresh();void load();
      });
    }
    function table(headings,rows){
      const wrap=el('div',null,'inv-table-wrap'),t=el('table',null,'inv-table'),head=el('thead'),hr=el('tr'),body=el('tbody');
      for(const h of headings){const th=el('th',h);th.scope='col';hr.append(th);}head.append(hr);t.append(head);
      for(const cells of rows){const tr=el('tr');for(const value of cells){const td=el('td');if(typeof value==='string')td.textContent=value;else td.append(value);tr.append(td);}body.append(tr);}
      if(!rows.length){const tr=el('tr'),td=el('td','Sin registros.');td.colSpan=headings.length;tr.append(td);body.append(tr);}
      t.append(body);wrap.append(t);return wrap;
    }
    async function load(){
      if(!alive)return;const token=++seq;heading.hidden=form.hidden=false;content.replaceChildren(el('p','Consultando existencias…','inv-panel'));
      try{
        const data=normalizeStockPage(await api.stockPage(query,cursors[cursors.length-1],locationId),locationId);
        if(!alive||token!==seq)return;page=data;
        const list=table(['Producto','Ubicación','Cantidad','Acción'],page.rows.map(r=>{
          const product=el('div');product.append(el('div',r.product_label),el('div',r.category_label+(r.part_number?' · '+r.part_number:'')+' · '+r.product_id.slice(0,8)+(r.product_active?'':' · Inactivo'),'inv-muted'));
          return [product,r.location_name+' · '+r.location_id.slice(0,8)+(r.location_active?'':' · Inactiva'),fmt(r.quantity),btn('Ver ficha',()=>void detail(r.id,0))];
        }));
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>{cursors.pop();void load();}),next=btn('Siguiente',()=>{cursors.push(page.rows[page.rows.length-1].id);void load();});
        prev.disabled=cursors.length===1;next.disabled=!page.more;nav.append(prev,el('span','Página '+cursors.length),next);content.replaceChildren(list,nav);
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo consultar existencias.','inv-status'),btn('Reintentar',load));}
    }
    async function detail(id,offset){
      if(!alive)return;const token=++seq;live.cancel();heading.hidden=form.hidden=true;content.replaceChildren(el('p','Consultando ficha…','inv-panel'));
      try{
        const data=normalizeStockDetail(await api.stockDetail(id,offset),id);
        if(!alive||token!==seq)return;const r=data.stock;
        const panel=el('div',null,'inv-panel'),stats=el('dl',null,'inv-record-fields');
        for(const [key,value] of [['Producto',r.product_label],['Número de parte',r.part_number??'—'],['Categoría',r.category_label],['Ubicación',r.location_name],['Cantidad actual',fmt(r.quantity)],['Identificador de fila',r.id]]){
          stats.append(el('dt',key),el('dd',value));}
        panel.append(el('h3',r.product_label),stats);
        if(r.product_active&&r.location_active){panel.append(btn('Registrar movimiento',()=>movement(r)));if(manage&&r.quantity>0)panel.append(btn('Transferir existencias',()=>void transfer(r)));if(manage)panel.append(btn('Registrar conteo físico',()=>void countEditor(r)));}
        else panel.append(el('p','El producto o ubicación está inactivo. No se admiten movimientos.','inv-muted'));
        panel.append(btn('Historial de conteos',()=>void counts(id,0)));
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>void detail(id,offset-25)),next=btn('Siguiente',()=>void detail(id,offset+25));
        prev.disabled=offset===0;next.disabled=!data.more||offset>=100000;nav.append(prev,el('span','Página '+(offset/25+1)),next);
        content.replaceChildren(btn('Volver a existencias',load),btn('Actualizar ficha',()=>void detail(id,0)),panel,
          el('h3','Historial de movimientos'),table(['Fecha','Tipo','Variación','Antes','Después','Referencia'],data.rows.map(m=>[
            new Date(m.occurred_at).toLocaleString('es-MX'),stockReasons[m.reason],signed(m.delta),fmt(m.quantity_before),fmt(m.quantity_after),m.transfer_request_id?(()=>{const v=el('div');v.append(el('p',m.transfer_request_id,'inv-muted'),btn('Ver otra ubicación',()=>void detail(m.peer_stock_id,0)));return v;})():m.count_request_id?'Conteo '+m.count_request_id:'—'])),nav);
      }catch(_){if(alive&&token===seq)content.replaceChildren(btn('Volver a existencias',load),el('p','Ficha no disponible.','inv-status'),btn('Reintentar',()=>void detail(id,offset)));}
    }
    async function counts(id,offset){
      if(!alive)return;const token=++seq;live.cancel();heading.hidden=form.hidden=true;content.replaceChildren(el('p','Consultando conteos…','inv-panel'));
      try{
        const data=normalizeStockCounts(await api.stockCountHistory(id,offset),id);
        if(!alive||seq!==token)return;
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>void counts(id,offset-25)),next=btn('Siguiente',()=>void counts(id,offset+25));
        prev.disabled=offset===0;next.disabled=!data.more||offset>=100000;nav.append(prev,el('span','Página '+(offset/25+1)),next);
        content.replaceChildren(btn('Volver a la ficha',()=>void detail(id,0)),el('h3','Historial de conteos físicos'),
          table(['Fecha','Registrado','Contado','Diferencia','Acción','Usuario y solicitud'],data.rows.map(r=>[
            new Date(r.occurred_at).toLocaleString('es-MX'),fmt(r.registered_quantity),fmt(r.counted_quantity),signed(r.counted_quantity-r.registered_quantity),
            r.action==='reconcile'?'Ajuste confirmado':'Solo registro',r.actor_id+' · '+r.request_id+(r.movement_id?' · Movimiento '+r.movement_id:'')])),nav);
      }catch(_){if(alive&&seq===token)content.replaceChildren(btn('Volver a la ficha',()=>void detail(id,0)),el('p','Historial no disponible.','inv-status'),btn('Reintentar',()=>void counts(id,offset)));}
    }
    async function countEditor(source){
      if(!alive||!manage)return;const token=++seq;live.cancel();heading.hidden=form.hidden=true;content.replaceChildren(el('p','Consultando saldo vigente…','inv-panel'));
      try{
        const fresh=normalizeStockDetail(await api.stockDetail(source.id,0),source.id).stock;
        if(!alive||seq!==token)return;
        if(!fresh.product_active||!fresh.location_active||!Number.isSafeInteger(fresh.revision))throw new Error('Saldo no verificable.');
        mountStockRequest(content,'Registrar conteo físico',
          fresh.product_label+' · '+fresh.location_name+' · Saldo registrado: '+fmt(fresh.quantity)+' · Revisión '+fresh.revision+'. Por defecto el conteo no cambia existencias.',
          (fields,el)=>{
            const countLabel=el('label','Unidades contadas físicamente'),count=el('input');
            count.type='text';count.inputMode='numeric';count.maxLength=10;count.required=true;count.autocomplete='off';countLabel.append(count);
            const actionLabel=el('label','Acción'),action=el('select');
            for(const [v,t] of [['observe','Solo registrar el conteo (sin ajuste)'],['reconcile','Conciliar: ajustar al conteo físico']]){
              const opt=el('option',t);opt.value=v;action.append(opt);}
            actionLabel.append(action);
            const verify=el('label',' Verifiqué físicamente este producto, la ubicación y la cantidad contada.'),check=el('input');
            check.type='checkbox';check.required=true;verify.prepend(check);
            fields.append(countLabel,actionLabel,verify);
            return ()=>{
              const request=buildStockCount(fresh,count.value,action.value,check.checked,globalThis.crypto.randomUUID());
              const difference=request.counted-request.expected;
              return {request,summary:'Registrado: '+fmt(request.expected)+' · Contado: '+fmt(request.counted)+' · Diferencia: '+signed(difference)+
                ' · '+(request.action==='reconcile'?'Se registrará un ajuste de '+signed(difference)+' y el saldo pasará a '+fmt(request.counted)+'.':'Solo se guarda el conteo; el saldo permanece en '+fmt(request.expected)+'.')};
            };
          },request=>api.recordStockCount(request),{valid:()=>alive&&seq===token,cancel:()=>void detail(source.id,0),open:()=>void detail(source.id,0),
            staleId:source.id,finishLabel:'Volver a la ficha',successMessage:'Conteo confirmado. Consulta su registro y, si elegiste conciliar, el movimiento de ajuste.',
            rejectMessage:'Conteo rechazado. Verifica producto, ubicación y cantidades.'});
      }catch(_){if(alive&&seq===token)content.replaceChildren(el('p','No se pudo verificar el saldo para el conteo.','inv-status'),btn('Volver a la ficha',()=>void detail(source.id,0)),btn('Reintentar',()=>void countEditor(source)));}
    }
    function movement(r){
      if(!alive||!r.product_active||!r.location_active)return;const token=++seq;live.cancel();heading.hidden=form.hidden=true;
      mountStockRequest(content,'Registrar movimiento',r.product_label+' · '+r.location_name+' · Saldo consultado: '+fmt(r.quantity)+'. La variación se aplica al saldo vigente al confirmar; el saldo previo mostrado es orientativo.',
        (fields,el)=>{
          const reasonLabel=el('label','Tipo de movimiento'),reason=el('select');
          for(const [v,t] of Object.entries(movementReasons)){if(v==='adjustment'&&!manage)continue;const o=el('option',t);o.value=v;reason.append(o);}reasonLabel.append(reason);
          const amountLabel=el('label','Cantidad / variación'),amount=el('input');amount.type='text';amount.inputMode='text';amount.maxLength=12;amount.required=true;amount.autocomplete='off';
          amountLabel.append(amount,el('span','Entrada y salida: unidades positivas. Ajuste: variación con signo (+ o -), no saldo final.','inv-muted'));fields.append(reasonLabel,amountLabel);
          return ()=>{
            const request=buildStockMovement(r.id,reason.value,amount.value,r.quantity,manage,globalThis.crypto.randomUUID());
            return {request,summary:stockReasons[request.reason]+' · '+signed(request.delta)+' unidades · Saldo estimado '+fmt(r.quantity+request.delta)+'. Puede cambiar por operaciones concurrentes.'};
          };
        },request=>api.stockOperation(request),{valid:()=>alive&&token===seq,cancel:()=>void detail(r.id,0),open:()=>void detail(r.id,0)});
    }
    async function transfer(source){
      if(!alive||!manage)return;const token=++seq;live.cancel();heading.hidden=form.hidden=true;content.replaceChildren(el('p','Consultando origen y destinos…','inv-panel'));
      try{
        const fresh=normalizeStockDetail(await api.stockDetail(source.id,0),source.id).stock;
        if(!alive||token!==seq)return;
        const candidates=normalizeStockTransferCandidates(await api.stockTransferCandidates(fresh.id),fresh);
        if(!alive||token!==seq)return;
        if(!candidates.length||fresh.quantity===0)throw new Error('Se requiere saldo y una segunda existencia del mismo producto en ubicación activa.');
        mountStockRequest(content,'Transferir existencias',fresh.product_label+' · Origen: '+fresh.location_name+' · Saldo: '+fmt(fresh.quantity)+'. Las dos filas deben existir y los saldos deben coincidir al confirmar.',
          (fields,el)=>{
            const destLabel=el('label','Ubicación destino'),dest=el('select');dest.required=true;
            const empty=el('option','Selecciona una ubicación');empty.value='';dest.append(empty);
            for(const r of candidates){const opt=el('option',r.location_name+' · '+r.location_id.slice(0,8)+' · Saldo '+fmt(r.quantity));opt.value=r.id;dest.append(opt);}destLabel.append(dest);
            const countLabel=el('label','Unidades transferidas'),count=el('input');count.type='text';count.inputMode='numeric';count.maxLength=10;count.required=true;count.autocomplete='off';countLabel.append(count);
            const reviewLabel=el('label'),reviewed=el('input');reviewed.type='checkbox';reviewLabel.append(reviewed,el('span','Verifiqué ambas ubicaciones y la cantidad física.'));
            fields.append(destLabel,countLabel,reviewLabel);
            return ()=>{
              const target=candidates.find(r=>r.id===dest.value);
              const request=buildStockTransfer(fresh,target,count.value,reviewed.checked,globalThis.crypto.randomUUID());
              return {request,summary:'Origen: '+fresh.location_name+' · '+fresh.id+' · '+fmt(request.expectedFrom)+' → '+fmt(request.expectedFrom-request.units)+
                '. Destino: '+target.location_name+' · '+target.id+' · '+fmt(request.expectedTo)+' → '+fmt(request.expectedTo+request.units)+
                '. '+fmt(request.units)+' unidades. El total conjunto no cambia.'};
            };
          },request=>api.transferStock(request),{valid:()=>alive&&token===seq,cancel:()=>void detail(fresh.id,0),open:()=>void detail(fresh.id,0),staleId:fresh.id,
            successMessage:'Transferencia confirmada. Se registraron ambos movimientos con la misma solicitud.',
            rejectMessage:'Transferencia rechazada. Verifica saldo, producto y ubicaciones.'});
      }catch(error){if(alive&&token===seq)content.replaceChildren(el('p',error.message||'No se pudo preparar la transferencia.','inv-status'),btn('Volver a la ficha',()=>void detail(source.id,0)));}
    }
    async function create(){
      if(!alive||!manage)return;const token=++seq;live.cancel();heading.hidden=form.hidden=true;content.replaceChildren(el('p','Preparando catálogos…','inv-panel'));
      try{
        const [products,locations]=await Promise.all([api.activeProducts(),api.activeLocations()]);if(!alive||token!==seq)return;
        const productChoices=productOptions(products),locationChoices=locationOptions(locations,null);
        if(productChoices.length<2||locationChoices.length<2)throw new Error('Registra primero un producto y una ubicación activos.');
        mountStockRequest(content,'Registrar existencia','Una fila por producto y ubicación; comienza en cero. El saldo inicial se registra mediante una entrada posterior.',
          (fields,el)=>{
            const select=(title,choices)=>{const label=el('label',title),node=el('select');node.required=true;for(const [v,t] of choices){const o=el('option',t);o.value=v;node.append(o);}label.append(node);fields.append(label);return node;};
            const product=select('Producto',productChoices),loc=select('Ubicación',[['','Selecciona una ubicación'],...locationChoices.slice(1)]);
            return ()=>{
              const p=productChoices.find(([v])=>v===product.value),l=locationChoices.find(([v])=>v===loc.value);
              if(!p||!l||!p[0]||!l[0])throw new Error('Selecciona producto y ubicación.');
              const request=buildStockCreate(p[0],l[0],globalThis.crypto.randomUUID(),globalThis.crypto.randomUUID());
              return {request,summary:p[1]+' · '+l[1]+' · Saldo inicial: 0 unidades.'};
            };
          },request=>api.createStock(request),{valid:()=>alive&&token===seq,cancel:load,open:id=>void detail(id,0)});
      }catch(error){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo preparar el alta. Verifica que existan productos y ubicaciones activos y completos.','inv-status'),btn('Volver',load));}
    }
    void load();return Object.freeze({destroy(){live.destroy();alive=false;seq++;referenceView?.destroy();referenceView=null;page=null;cursors=[];root.remove();}});
  }

  // Catalog rows are UUID identities, even if descriptive labels repeat.
  function normalizeReferencePage(entity,data){
    if(!['location','product'].includes(entity)||!data||!Array.isArray(data.rows)||data.rows.length>25||
      typeof data.more!=='boolean'||(data.more&&data.rows.length!==25))throw new Error('Catálogo inválido.');
    const seen=new Set();
    for(const r of data.rows){
      if(!r||typeof r.id!=='string'||!uuid.test(r.id)||seen.has(r.id)||typeof r.active!=='boolean'||
        !Number.isSafeInteger(r.revision)||r.revision<1||
        (entity==='location'?typeof r.name!=='string'||!r.name.trim():
          typeof r.label!=='string'||!r.label.trim()||typeof r.category_code!=='string'||
          !/^[a-z][a-z0-9_]{1,39}$/.test(r.category_code)||(r.part_number!==null&&typeof r.part_number!=='string')))
        throw new Error('Registro de catálogo inválido.');
      seen.add(r.id);
    }
    return data;
  }
  function locationOptions(locations,original){
    if(!Array.isArray(locations)||locations.length>500)throw new Error('Ubicaciones no verificables.');
    const seen=new Set(),options=[['','Sin ubicación registrada']];
    for(const l of locations){
      if(!l||typeof l.id!=='string'||!uuid.test(l.id)||seen.has(l.id)||typeof l.name!=='string'||!l.name.trim()||l.active!==true)
        throw new Error('Ubicación inválida.');
      seen.add(l.id);options.push([l.id,l.name+' · '+l.id.slice(0,8)]);
    }
    if(original){
      if(!Object.hasOwn(original,'location_id')||(original.location_id!==null&&
        (typeof original.location_id!=='string'||!uuid.test(original.location_id)||typeof original.location_name!=='string')))
        throw new Error('Ubicación actual no verificable.');
      if(original.location_id&&!seen.has(original.location_id))
        options.push([original.location_id,original.location_name+' · No disponible; selecciona otra o deja sin ubicación']);
    }
    return options;
  }
  function buildCatalogDeleteRequest(entity,row,requestId){
    if(!['location','product'].includes(entity))throw new Error('Catálogo inválido.');
    if(!row||typeof row.id!=='string'||!uuid.test(row.id)||!Number.isSafeInteger(row.revision)||row.revision<1||row.revision>=Number.MAX_SAFE_INTEGER)
      throw new Error('Registro de catálogo inválido.');
    if(typeof requestId!=='string'||!uuid.test(requestId))throw new Error('Solicitud inválida.');
    return Object.freeze({requestId,entity,id:row.id,expected:row.revision});
  }
  function mountReferenceCatalogs(host,api,entity='product',onBack=null){
    if(!['product','location'].includes(entity))throw new TypeError('Catálogo inválido');
    const doc=host.ownerDocument;let alive=true,seq=0,cursors=[null],page=null,search='';
    const root=doc.createElement('section');root.className='inventory-import-view';host.append(root);
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const form=el('form',null,'inv-panel'),controls=el('div',null,'inv-controls');
    const qlabel=el('label','Buscar por nombre'),query=el('input');query.type='search';query.maxLength=160;query.autocomplete='off';qlabel.append(query);
    const create=btn(entity==='location'?'Registrar ubicación de stock':'Registrar producto',()=>void editor(null));
    controls.append(qlabel,btn('Limpiar filtros',()=>{query.value='';live.search();}));
    if(onBack)controls.append(btn('Volver a existencias',onBack));
    form.append(controls);
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    const heading=catalogHeader(el,entity==='location'?'Ubicaciones de existencias':'Productos para stock',
      entity==='location'?'Solo para separar los saldos de productos por cantidad; no se asignan ubicaciones a los equipos individuales.':'Registra productos para existencias; las categorías de equipos son fijas. Desde aquí no se ajustan cantidades.',create);
    root.append(heading,form,content);
    const live=catalogSearch(form,query,[],()=>{search=query.value.trim();cursors=[null];},
      ()=>{seq++;content.replaceChildren(el('p','Consultando…','inv-panel'));},load);
    async function load(){
      if(!alive)return;const token=++seq,kind=entity;heading.hidden=form.hidden=false;create.disabled=true;content.replaceChildren(el('p','Consultando…','inv-panel'));
      try{
        const result=normalizeReferencePage(kind,await api.referencePage(kind,search,cursors[cursors.length-1]));
        if(!alive||token!==seq)return;page=result;
        const wrap=el('div',null,'inv-table-wrap'),table=el('table',null,'inv-table'),head=el('thead'),hr=el('tr');
        const columns=kind==='location'?['Ubicación','Estado','Acción']:['Producto / número de parte','Categoría','Estado','Acción'];
        for(const title of columns){const h=el('th',title);h.scope='col';hr.append(h);}head.append(hr);table.append(head);
        const body=el('tbody');
        for(const row of page.rows){
          const tr=el('tr'),name=el('td'),action=el('td');
          name.append(el('div',kind==='location'?row.name:row.label),el('div',(kind==='product'&&row.part_number?row.part_number+' · ':'')+row.id.slice(0,8),'inv-muted'));
          tr.append(name);if(kind==='product')tr.append(el('td',row.category_label||row.category_code));
          tr.append(el('td',row.active?'Activo':'Inactivo'),action);
          const edit=btn('Editar',()=>void editor(row)),remove=btn('Eliminar',()=>void confirmDelete(row));remove.classList.add('btn-danger-text');
          action.append(edit,remove);body.append(tr);
        }
        if(!page.rows.length){const tr=el('tr'),td=el('td','Sin registros con estos filtros.');td.colSpan=columns.length;tr.append(td);body.append(tr);}
        table.append(body);wrap.append(table);
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>{cursors.pop();void load();}),next=btn('Siguiente',()=>{cursors.push(page.rows[page.rows.length-1].id);void load();});
        prev.disabled=cursors.length===1;next.disabled=!page.more;nav.append(prev,el('span','Página '+cursors.length),next);content.replaceChildren(wrap,nav);
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo consultar el catálogo.','inv-status'),btn('Reintentar',load));}
      finally{if(alive&&token===seq)create.disabled=false;}
    }
    async function editor(original){
      if(!alive)return;const token=++seq,kind=entity;live.cancel();heading.hidden=form.hidden=true;content.replaceChildren(el('p','Preparando formulario…','inv-panel'));
      try{
        const categories=kind==='product'&&!original?normalizeDashboard(await api.dashboard()).categories.filter(c=>c.active):[];
        if(!alive||token!==seq)return;
        if(kind==='product'&&!original&&!categories.length)throw new Error('Sin categorías activas');
        mountRecordEditor(content,api,kind,original,categories,{valid:()=>alive&&token===seq,cancel:()=>void load(),open:()=>void load()});
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo preparar el formulario.','inv-status'),btn('Volver',load));}
    }
    function confirmDelete(row){
      if(!alive)return;const token=++seq,kind=entity,name=kind==='location'?row.name:row.label;
      live.cancel();heading.hidden=form.hidden=true;
      const panel=el('div',null,'inv-panel inv-record-editor'),status=el('p',null,'inv-status');status.setAttribute('role','status');
      const actions=el('div',null,'inv-controls inv-record-actions');
      const confirm=el('button','Eliminar definitivamente','btn btn-danger');confirm.type='button';
      const cancel=el('button','Cancelar','btn btn-ghost');cancel.type='button';
      let pending=null,busy=false,finished=false;
      function report(text,tone=''){status.textContent=text;status.dataset.tone=tone;}
      function update(){
        confirm.disabled=busy||finished;cancel.disabled=busy;
        confirm.textContent=busy?'Eliminando…':pending?'Reintentar eliminación':'Eliminar definitivamente';
        cancel.textContent=finished?'Volver al catálogo':'Cancelar';
      }
      cancel.addEventListener('click',()=>{if(!busy)void load();});
      confirm.addEventListener('click',async()=>{
        if(!alive||busy||finished||token!==seq)return;
        if(!pending){
          try{pending=buildCatalogDeleteRequest(kind,row,globalThis.crypto.randomUUID());}
          catch(error){report(error.message||'Solicitud inválida.','error');return;}
        }
        busy=true;update();report('Eliminando registro…');
        let result;
        try{result=await api.deleteCatalogRecord(pending);}catch(_){result={status:'unknown'};}
        if(!alive||token!==seq)return;
        busy=false;
        if(result?.status==='saved'&&result.revision===pending.expected+1){
          finished=true;pending=null;report('Registro eliminado. El historial de auditoría se conserva.','success');
        }else if(result?.status==='stale'){
          pending=null;report('El registro cambió o ya fue eliminado; vuelve a consultar el catálogo.','error');
        }else if(result?.status==='rejected'){
          pending=null;report('No se pudo eliminar. El registro puede tener existencias, movimientos, activos u otro historial relacionado.','error');
        }else{
          report('No se pudo confirmar la eliminación. Reintenta exactamente la misma solicitud antes de salir.','error');
        }
        update();
      });
      actions.append(confirm,cancel);update();
      panel.append(el('h3','Eliminar '+(kind==='location'?'ubicación':'producto')),
        el('p','Se eliminará permanentemente '+name+'. Solo es posible si no tiene existencias, movimientos, activos ni otro historial relacionado.','inv-muted'),
        el('p','Registro '+row.id+' · Revisión '+row.revision,'inv-muted'),actions,status);
      content.replaceChildren(panel);
    }
    void load();return Object.freeze({destroy(){live.destroy();alive=false;seq++;page=null;cursors=[];root.remove();}});
  }

  // Forms edit only explicit basic fields. The server remains the authority.
  const recordSpecs=Object.freeze({
    person:[['display_name','Nombre completo',180,true],['employee_code','Número de empleado',80,false],['company','Empresa',160,false]],
    location:[['name','Nombre de ubicación',160,true]],
    product:[['category_code','Categoría',40,true],['label','Nombre del producto',160,true],['part_number','Número de parte',180,false]],
    asset:[['category_code','Categoría',40,true],['asset_tag','Folio',120,false],['serial_number','Número de serie',180,false],
      ['brand','Marca',120,false],['model','Modelo',160,false],['model_number','Número de modelo',160,false],
      ['device_name','Nombre del equipo',160,false],['ip_address','Dirección IP',15,false],
      ['operational_state','Estado físico',20,true],['location_id','Ubicación registrada',36,false]]
  });
  function buildRecordFields(entity,original,values){
    if(!Object.hasOwn(recordSpecs,entity)||!values||typeof values!=='object'||Array.isArray(values))throw new Error('Datos inválidos.');
    if(entity==='asset'&&original?.operational_state==='retired')throw new Error('Los activos retirados son de solo lectura.');
    const specs=recordSpecs[entity],allowed=new Set(specs.map(s=>s[0])),out={};
    if(Object.keys(values).some(k=>!allowed.has(k)))throw new Error('Campo no permitido.');
    for(const [key,label,max,required] of specs){
      if(!Object.hasOwn(values,key)){
        if(!original&&required)throw new Error('Completa '+label+'.');
        continue;
      }
      if(typeof values[key]!=='string')throw new Error('Valor inválido: '+label+'.');
      const value=values[key].trim();
      if(required&&!value)throw new Error('Completa '+label+'.');
      if(Array.from(value).length>max||/[\u0000-\u001f\u007f]/.test(value))throw new Error('Valor inválido: '+label+'.');
      if(key==='category_code'&&(!/^[a-z][a-z0-9_]{1,39}$/.test(value)||original&&original[key]!==value))
        throw new Error('No se permite cambiar la categoría.');
      if(key==='asset_tag'&&value&&!AssetForm.validateFolioCategory(values.category_code||original?.category_code,value))
        throw new Error('El folio corresponde a otra categoría.');
      if(key==='location_id'){
        if(original)throw new Error('Cambia la ubicación mediante el flujo auditado.');
        if(value&&!uuid.test(value))throw new Error('Ubicación inválida.');
      }
      if(key==='ip_address'&&value&&!AssetForm.validateIPv4(value))throw new Error('Dirección IP inválida.');
      if(key==='operational_state'&&(!Object.hasOwn(states,value)||
        ((value==='retired'||original?.operational_state==='retired')&&original?.operational_state!==value)))
        throw new Error('Utiliza el flujo de baja controlada.');
      const next=value||null;
      if(original?(original[key]??null)!==next:next!==null)out[key]=next;
    }
    if(!Object.keys(out).length)throw new Error('No hay cambios para guardar.');
    return Object.freeze(out);
  }
  function bindSimPredictions(iccid,serial,chip){
    let lastSerial='',lastChip='',lastIccid='';
    iccid.addEventListener('input',()=>{
      const digits=iccid.value.trim();
      const valid=validIdentifier('iccid',digits);
      const nextSerial=valid?digits.slice(-12):'',nextChip=valid?digits.slice(-9):'';
      // Only replace suggestions. A suffix belongs to the previous SIM.
      if(!serial.value||serial.value===lastSerial)serial.value=nextSerial;
      if(!chip.value||chip.value===lastChip||
        (lastChip&&lastIccid!==digits&&chip.value.startsWith(lastChip)&&/^[A-Za-z]$/.test(chip.value.slice(9))))chip.value=nextChip;
      lastSerial=nextSerial;lastChip=nextChip;lastIccid=digits;
    });
  }
  function mountRecordEditor(host,api,entity,original,categories,actions){
    if(entity==='asset'&&!AssetForm)throw new Error('Formulario de activo no disponible');
    const doc=host.ownerDocument,el=(tag,text,cls)=>{
      const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;
    };
    const form=el('form',null,'inv-panel inv-record-editor'),fieldset=el('fieldset',null,'inv-editor-fields');
    const isAsset=entity==='asset',noun={asset:'activo',person:'empleado',location:'ubicación',product:'producto'}[entity],inputs=new Map(),fieldCaptions=new Map(),fieldDefaults=new Map();
    const recordId=original?.id||globalThis.crypto.randomUUID(),expected=original?.revision||0;
    const status=el('p',null,'inv-status');status.setAttribute('role','status');
    const reference=el('p',null,'inv-muted inv-record-reference');
    const controls=el('div',null,'inv-controls inv-record-actions');
    const save=el('button','Guardar','btn btn-primary');save.type='submit';
    const cancel=el('button','Cancelar','btn btn-ghost');cancel.type='button';
    let pending=null,busy=false,uncertain=false,exitConfirmed=false,finished=false,stale=false;
    for(const [key,label,max,required] of recordSpecs[entity]){
      if(isAsset&&key==='location_id')continue; // Asset locations retired from UI; never clear existing values.
      if(original&&(key==='category_code'||key==='operational_state'&&original.operational_state==='retired'))continue;
      const wrap=el('label'),caption=isAsset?el('span',label,'inv-field-label'):null;
      if(caption)wrap.append(caption);
      const selected=['category_code','operational_state'].includes(key);
      const input=el(selected?'select':'input');
      input.required=required;
      if(selected){
        const choices=key==='category_code'?[['','Selecciona una categoría'],...categories.map(c=>[c.code,c.label])]
          :Object.entries(states).filter(([code])=>code!=='retired');
        for(const [value,name] of choices){const option=el('option',name);option.value=value;input.append(option);}
        input.value=original?.[key]||(key==='operational_state'?'unknown':'');
      }else{
        input.type='text';input.maxLength=max;input.autocomplete='off';input.value=original?.[key]??'';
      }
      inputs.set(key,input);wrap.append(input);fieldset.append(wrap);
      if(caption)fieldCaptions.set(input,caption);
      if(caption)fieldDefaults.set(input,label);
    }
    const category=inputs.get('category_code');
    const isSim=()=>isAsset&&(original?.category_code||category?.value)==='sim';
    const simInputs=new Map();
    let confirmLabel=null,confirmCheck=null,folioToken=0,previousCategory=original?.category_code||'',syncCategory=null;
    function currentCategory(){return original?.category_code||category?.value||'';}
    function currentConfig(){return AssetForm.configFor(currentCategory());}
    function hasCategory(){return !isAsset||!!currentConfig();}
    function setFieldLabel(input,text){
      const caption=fieldCaptions.get(input);
      if(caption&&text)caption.textContent=text;
    }
    if(isAsset){
      const brand=inputs.get('brand'),serial=inputs.get('serial_number'),assetTag=inputs.get('asset_tag');
      let otherBrand=brand.value,otherSerial=serial.value,simBrand='',simSerial='',wasSim=false;
      if(!original){
        for(const kind of ['iccid','chip_code','phone_number','notes']){
          const spec=identifierSpecs[kind],wrap=el('label',spec.label);
          const input=el(spec.textarea?'textarea':'input');
          input.maxLength=spec.max;input.autocomplete='off';input.spellcheck=!!spec.textarea;
          if(spec.textarea)input.rows=3;
          else{input.type='text';input.inputMode=spec.mode;}
          input.placeholder=spec.hint;
          wrap.append(input);
          if(kind==='chip_code')wrap.append(el('span','Añade la letra final solo si aparece en la SIM.','inv-muted'));
          if(kind==='iccid')fieldset.insertBefore(wrap,serial.parentElement);
          else fieldset.append(wrap);
          simInputs.set(kind,input);
        }
        bindSimPredictions(simInputs.get('iccid'),serial,simInputs.get('chip_code'));
      }
      const folioHint=el('span','El folio definitivo se asigna al guardar.','inv-muted');
      folioHint.setAttribute('aria-hidden','true');
      if(assetTag&&assetTag.parentElement)assetTag.parentElement.append(folioHint);
      async function previewFolio(code){
        const token=++folioToken;
        if(!assetTag)return;
        assetTag.value='';assetTag.placeholder='Calculando folio…';
        if(typeof api.previewFolio!=='function'){assetTag.placeholder='Se asignará al guardar';return;}
        try{
          const folio=await api.previewFolio(code);
          if(token!==folioToken||currentCategory()!==code)return;
          assetTag.value=typeof folio==='string'?folio:'';
          assetTag.placeholder=assetTag.value?'Vista previa; se confirma al guardar':'Se asignará al guardar';
        }catch(_){
          if(token===folioToken)assetTag.placeholder='Se asignará al guardar';
        }
      }
      function clearIncompatible(previous,next){
        if(!previous||!next||previous===next)return;
        if(AssetForm.isAutoFolio(previous)){
          const tag=inputs.get('asset_tag');
          if(tag)tag.value='';
        }
        if(previous==='sim'||next==='sim')return;
        const config=AssetForm.configFor(next);
        if(!config)return;
        for(const [key,input] of inputs){
          if(key==='category_code'||config.fields.includes(key))continue;
          if(input.value)input.value='';
        }
      }
      syncCategory=function(){
        const code=currentCategory(),config=AssetForm.configFor(code),sim=AssetForm.isSpecial(code,'sim');
        // Una categoría histórica desconocida conserva la edición de sus campos básicos.
        const legacy=!config&&!!original&&!!code;
        const shown=config||(legacy?{fields:Array.from(inputs.keys()).filter(k=>k!=='category_code'&&k!=='ip_address')}:null);
        for(const [key,input] of inputs){
          if(key==='category_code')continue;
          const visible=!!shown&&shown.fields.includes(key)&&!(sim&&['model','model_number','device_name'].includes(key));
          input.parentElement.hidden=!visible;
          input.disabled=!visible;
          const label=AssetForm.labelFor(code,key,fieldDefaults.get(input));
          if(label)setFieldLabel(input,label);
        }
        for(const input of simInputs.values()){
          input.disabled=!sim;
          input.parentElement.hidden=!sim;
        }
        if(!original&&sim!==wasSim){
          if(sim){
            otherBrand=brand.value;otherSerial=serial.value;
            brand.value=simBrand;serial.value=simSerial;
          }else{
            simBrand=brand.value;simSerial=serial.value;
            brand.value=otherBrand;serial.value=otherSerial;
          }
          wasSim=sim;
        }
        const autoCategory=AssetForm.isAutoFolio(code),auto=!original&&autoCategory;
        if(assetTag){
          assetTag.readOnly=autoCategory;
          if(autoCategory)assetTag.dataset.autoFolio='true';else delete assetTag.dataset.autoFolio;
          if(auto){void previewFolio(code);}
          else{folioToken++;assetTag.placeholder='';}
        }
        folioHint.hidden=!autoCategory;
        folioHint.textContent=original?'Folio histórico; no editable.':'El folio definitivo se asigna al guardar.';
        if(confirmLabel)confirmLabel.hidden=!shown;
        if(confirmCheck)confirmCheck.disabled=!shown;
        save.hidden=!shown;
      };
      category?.addEventListener('change',()=>{
        const next=category.value;
        clearIncompatible(previousCategory,next);
        previousCategory=next;
        syncCategory();
        update();
      });
    }
    if(!original){
      confirmLabel=el('label',null,'inv-editor-confirm');confirmCheck=el('input');confirmCheck.type='checkbox';confirmCheck.required=true;
      confirmLabel.append(confirmCheck,el('span',({asset:'Verifiqué que este equipo no esté registrado en el catálogo.',person:'Verifiqué que esta persona no esté registrada en el directorio.',location:'Verifiqué que la ubicación no esté registrada.',product:'Verifiqué que el producto no esté registrado.'})[entity]));
      fieldset.append(confirmLabel);
    }
    if(isAsset)syncCategory();
    function report(message,tone){status.textContent=message;status.dataset.tone=tone||'';}
    function update(){
      fieldset.disabled=busy||!!pending||finished||stale;
      save.disabled=busy||finished||stale||!hasCategory();
      save.hidden=!hasCategory();
      save.textContent=busy?'Guardando…':pending?'Reintentar misma solicitud':'Guardar';
      cancel.disabled=busy;
      cancel.textContent=finished?(entity==='location'||entity==='product'?'Volver al catálogo':'Ver ficha'):stale?'Volver a consultar':uncertain?'Salir sin verificar':'Cancelar';
    }
    cancel.addEventListener('click',()=>{
      if(busy||!actions.valid())return;
      if(finished||stale){actions.open(recordId);return;}
      if(uncertain&&!exitConfirmed){
        exitConfirmed=true;
        report('Salir no revierte una escritura. Conserva el identificador de solicitud y verifícalo en el resumen antes de crear otro registro. Pulsa Salir sin verificar otra vez para continuar.','error');
        return;
      }
      actions.cancel();
    });
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(busy||finished||stale||!actions.valid())return;
      if(!pending){
        if(isAsset&&!hasCategory()){report('Selecciona una categoría.','error');return;}
        try{
          const values=Object.fromEntries([...inputs].filter(([key,input])=>!input.disabled&&!(isAsset&&AssetForm.payloadExcluded(currentCategory(),key))).map(([key,input])=>[key,input.value]));
          let fields=buildRecordFields(entity,original,values);
          if(isSim()&&!original){
            const ids=Object.fromEntries([...simInputs].filter(([,input])=>input.value.trim()).map(([k,input])=>[k,input.value]));
            if(Object.keys(ids).length)fields=Object.freeze({...fields,...buildIdentifierFields('sim',[],ids)});
          }
          pending=Object.freeze({requestId:globalThis.crypto.randomUUID(),entity,id:recordId,expected,fields});
        }catch(error){report(error.message||'No se pudo preparar el registro.','error');return;}
      }
      busy=true;exitConfirmed=false;update();
      reference.textContent='Solicitud: '+pending.requestId+' · Registro: '+recordId;
      report('Confirmando en el servidor…');
      let result;
      try{result=await api.saveRecord(pending);}catch(_){result={status:'unknown'};}
      if(!actions.valid())return;
      busy=false;
      if(result?.status==='saved'&&result.revision===expected+1){
        finished=true;uncertain=false;pending=null;
        if(isAsset&&AssetForm.isAutoFolio(currentCategory())){
          report('Guardado confirmado · revisión '+result.revision+'.','success');
          try{
            const data=await api.assetDetail(recordId),folio=data?.asset?.asset_tag;
            if(actions.valid()&&folio)report('Guardado confirmado · folio '+folio+' · revisión '+result.revision+'.','success');
          }catch(_){/* el alta ya está confirmada */}
        }else report(isSim()?'SIM guardada.':'Guardado confirmado · revisión '+result.revision+'.','success');
      }else if(!uncertain&&result?.status==='stale'){
        stale=true;pending=null;report('El registro cambió desde que abriste la ficha. Vuelve a consultarlo antes de editar.','error');
      }else if(!uncertain&&result?.status==='duplicate'&&isSim()){
        pending=null;report('La SIM tiene un identificador duplicado. Revisa el ICCID y el folio.','error');
      }else if(!uncertain&&(result?.status==='rejected'||result?.status==='duplicate')){
        pending=null;report('El servidor rechazó estos datos o permisos. Revisa los campos y el acceso antes de intentar de nuevo.','error');
      }else{
        uncertain=true;
        report('No se pudo confirmar el resultado. No crees un registro nuevo: reintenta exactamente esta solicitud o consulta su identificador en el resumen.','error');
      }
      update();
    });
    controls.append(save,cancel);
    form.append(el('h3',(original?'Editar ':'Registrar ')+noun));
    if(entity==='product')form.append(el('p','Un producto identifica existencias por cantidad; no crea activos individuales ni modifica cantidades.','inv-muted'));
    if(original&&isAsset)form.append(el('p',original.category_label+(isSim()?'':' · Revisión '+expected)+(original.operational_state==='retired'?' · Retirado':''),'inv-muted'));
    form.append(fieldset,controls,status,reference);
    update();
    host.replaceChildren(form);
  }



  const identifierSpecs=Object.freeze({
    imei1:Object.freeze({label:'IMEI 1',max:15,mode:'numeric',hint:'15 dígitos'}),
    imei2:Object.freeze({label:'IMEI 2',max:15,mode:'numeric',hint:'15 dígitos'}),
    chip_code:Object.freeze({label:'CHIP CODE',max:10,mode:'text',hint:'9 dígitos y una letra opcional'}),
    iccid:Object.freeze({label:'ICCID',max:22,mode:'numeric',hint:'18 a 22 dígitos'}),
    phone_number:Object.freeze({label:'Número telefónico',max:16,mode:'tel',hint:'7 a 15 dígitos, con + opcional'}),
    part_number:Object.freeze({label:'Número de parte',max:180,mode:'text',hint:'Texto, hasta 180 caracteres'}),
    notes:Object.freeze({label:'Observaciones / Notas',max:500,mode:'text',hint:'Hasta 500 caracteres',textarea:true})
  });
  function identifierKinds(category){
    if(typeof category!=='string'||!(/^[a-z][a-z0-9_]{1,39}$/).test(category))throw new Error('Categoría inválida.');
    if(category==='computer')return ['notes'];
    return [...(['scanner','phone','tablet'].includes(category)?['imei1','imei2']:category==='sim'?['iccid','chip_code','phone_number']:[]),'part_number','notes'];
  }
  function validIdentifier(kind,value){
    if(!Object.hasOwn(identifierSpecs,kind)||typeof value!=='string'||value!==value.trim()||!value||
      Array.from(value).length>identifierSpecs[kind].max||/[\u0000-\u001f\u007f-\u009f]/.test(value))return false;
    if(kind==='imei1'||kind==='imei2')return /^[0-9]{15}$/.test(value);
    if(kind==='chip_code')return /^[0-9]{9}[A-Za-z]?$/.test(value);
    if(kind==='iccid')return /^[0-9]{18,22}$/.test(value);
    if(kind==='phone_number')return /^[+]?[0-9]{7,15}$/.test(value);
    return true;
  }
  function normalizeIdentifierValues(category,items){
    const allowed=identifierKinds(category),out={};
    if(!Array.isArray(items)||items.length>allowed.length)throw new Error('Identificadores no verificables.');
    for(const item of items){
      if(!item||!allowed.includes(item.kind)||Object.hasOwn(out,item.kind)||!validIdentifier(item.kind,item.value))
        throw new Error('Identificadores no verificables.');
      out[item.kind]=item.value;
    }
    return Object.freeze(out);
  }
  function buildIdentifierFields(category,items,values){
    const allowed=identifierKinds(category),original=normalizeIdentifierValues(category,items),out={};
    if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).some(k=>!allowed.includes(k)))
      throw new Error('Identificador no permitido para esta categoría.');
    for(const kind of Object.keys(values)){
      if(typeof values[kind]!=='string')throw new Error('Captura los identificadores como texto.');
      const raw=values[kind];
      const value=(kind==='notes'?raw.replace(/[\r\n\t]+/g,' ').trim():raw.trim()),next=value||null;
      if(value&&!validIdentifier(kind,value))throw new Error(identifierSpecs[kind].label+': '+identifierSpecs[kind].hint+'.');
      if((original[kind]??null)!==next)out[kind]=next;
    }
    const combined={...original,...out};
    if(combined.imei1&&combined.imei2&&combined.imei1===combined.imei2)throw new Error('IMEI 1 e IMEI 2 deben ser distintos.');
    if(!Object.keys(out).length)throw new Error('No hay cambios para guardar.');
    return Object.freeze(out);
  }
  function mountIdentifierEditor(host,api,data,actions){
    const a=data?.asset;
    if(!a||typeof a.id!=='string'||!uuid.test(a.id)||!Number.isSafeInteger(a.revision)||a.revision<1||a.revision>=Number.MAX_SAFE_INTEGER)
      throw new Error('Ficha no disponible');
    const original=normalizeIdentifierValues(a.category_code,data.identifiers),kinds=identifierKinds(a.category_code);
    const notesOnly=a.category_code==='computer';
    const doc=host.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const form=el('form',null,'inv-panel'),fieldset=el('fieldset',null,'inv-editor-fields'),inputs=new Map();
    for(const kind of kinds){
      if(a.category_code==='sim'&&kind==='part_number')continue;
      const spec=identifierSpecs[kind],wrap=el('label',spec.label),input=spec.textarea?el('textarea'):el('input');
      input.maxLength=spec.max;input.autocomplete='off';
      if(spec.textarea){input.rows=3;input.placeholder=spec.hint;input.spellcheck=true;}
      else{input.type='text';input.inputMode=spec.mode;input.spellcheck=false;input.placeholder=spec.hint;}
      input.value=original[kind]??'';
      wrap.append(input,el('span',spec.hint,'inv-muted'));fieldset.append(wrap);inputs.set(kind,input);
    }
    const reviewPanel=el('div',null,'inv-panel inv-identifier-review');reviewPanel.hidden=true;
    const status=el('p',null,'inv-status');status.setAttribute('role','status');
    const ref=el('p',null,'inv-muted'),controls=el('div',null,'inv-controls');
    const submit=el('button','Revisar cambios','btn btn-primary');submit.type='submit';
    const edit=el('button','Editar valores','btn btn-ghost');edit.type='button';
    const cancel=el('button','Cancelar','btn btn-ghost');cancel.type='button';
    let review=null,pending=null,busy=false,uncertain=false,exitConfirmed=false,finished=false,stale=false;
    function report(message,tone){status.textContent=message;status.dataset.tone=tone||'';}
    function update(){
      fieldset.disabled=busy||!!review||!!pending||finished||stale;
      reviewPanel.hidden=!review;
      submit.disabled=busy||finished||stale;
      submit.textContent=busy?'Guardando…':pending?'Reintentar misma solicitud':review?'Confirmar cambios':'Revisar cambios';
      edit.hidden=!review||!!pending||busy||finished||stale;
      cancel.disabled=busy;
      cancel.textContent=finished?'Ver ficha':stale?'Volver a consultar':uncertain?'Salir sin verificar':'Cancelar';
    }
    function renderReview(){
      const list=el('dl',null,'inv-record-fields');
      for(const [kind,value] of Object.entries(review)){
        const change=(original[kind]??'Sin registro')+' → '+(value??(kind==='notes'?'Eliminar observaciones':'Eliminar identificador'));
        list.append(el('dt',identifierSpecs[kind].label),el('dd',change));
      }
      reviewPanel.replaceChildren(el('h3','Revisar los cambios'),list,el('p',notesOnly?
        'Confirma que estas observaciones corresponden al equipo. Los campos vacíos marcados para eliminar se borrarán del registro, no del equipo.':
        'Confirma que los identificadores y observaciones corresponden al equipo. Los campos vacíos marcados para eliminar se borrarán del registro, no del equipo.','inv-muted'));
    }
    edit.addEventListener('click',()=>{if(!actions.valid()||pending||busy||finished||stale)return;review=null;reviewPanel.replaceChildren();report('');update();});
    cancel.addEventListener('click',()=>{
      if(!actions.valid()||busy)return;
      if(finished||stale){actions.open();return;}
      if(uncertain&&!exitConfirmed){
        exitConfirmed=true;report('Salir no revierte una escritura. Conserva la solicitud para verificarla en el resumen. Pulsa Salir sin verificar otra vez para continuar.','error');return;
      }
      actions.open();
    });
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(!actions.valid()||busy||finished||stale)return;
      if(!review){
        try{
          review=buildIdentifierFields(a.category_code,data.identifiers,Object.fromEntries([...inputs].map(([kind,input])=>[kind,input.value])));
          renderReview();report('');update();
        }catch(error){report(error.message||'Identificadores inválidos.','error');}
        return;
      }
      if(!pending){
        try{pending=Object.freeze({requestId:globalThis.crypto.randomUUID(),id:a.id,expected:a.revision,fields:review});}
        catch(_){report('No se pudo preparar la solicitud.','error');return;}
      }
      busy=true;exitConfirmed=false;update();ref.textContent='Solicitud: '+pending.requestId+' · Equipo: '+a.id;report('Confirmando en el servidor…');
      let result;
      try{result=await api.saveIdentifiers(pending);}catch(_){result={status:'unknown'};}
      if(!actions.valid())return;
      busy=false;
      if(result?.status==='saved'&&result.revision===a.revision+1){
        finished=true;uncertain=false;pending=null;report(a.category_code==='sim'?'Datos de la SIM guardados.':(notesOnly?'Observaciones guardadas':'Identificadores guardados')+' · revisión '+result.revision+'.','success');
      }else if(!uncertain&&result?.status==='stale'){
        stale=true;pending=null;report('La ficha cambió desde que la abriste. Vuelve a consultarla antes de editar.','error');
      }else if(!uncertain&&['duplicate','rejected'].includes(result?.status)){
        pending=null;review=null;reviewPanel.replaceChildren();
        report(result.status==='duplicate'?'El servidor detectó un identificador duplicado. Comprueba el IMEI o ICCID y el equipo correcto.':'El servidor rechazó los identificadores o el acceso. Revisa los campos.','error');
      }else{
        uncertain=true;report('No se pudo confirmar el resultado. Reintenta exactamente esta solicitud o consúltala en el resumen antes de registrar cambios nuevos.','error');
      }
      update();
    });
    controls.append(submit,edit,cancel);
    form.append(el('h3',notesOnly?'Editar observaciones':'Editar identificadores y observaciones'),el('p',nameOf(a)+(a.category_code==='sim'?'':' · Revisión '+a.revision)+(a.serial_number?' · Serie '+a.serial_number:'')+(a.asset_tag?' · Folio '+a.asset_tag:''),'inv-muted'));
    if(['scanner','phone','tablet'].includes(a.category_code))form.append(el('p','El ICCID y el número telefónico se registran en la ficha de la SIM vinculada, no en este equipo.','inv-muted'));
    form.append(el('p',notesOnly?
      'Agrega observaciones o notas del equipo. No registres contraseñas, PIN, PUK ni claves de licencia.':
      'No registres PIN, PUK, contraseñas ni claves de licencia. Conserva todos los dígitos, incluidos los ceros iniciales.','inv-muted'),fieldset,reviewPanel,controls,status,ref);
    host.replaceChildren(form);update();
  }

  // Custody is derived from current assignments and links, never from physical state alone.
  function directCustody(data){
    if(!Array.isArray(data?.custody))return null;
    const assignments=new Set(),people=new Set();
    for(const s of data.custody){
      if(!s||s.mode!=='direct'||typeof s.assignment_id!=='string'||!uuid.test(s.assignment_id)||
         typeof s.person_id!=='string'||!uuid.test(s.person_id)||typeof s.display_name!=='string'||
         typeof s.assigned_at!=='string'||!Number.isFinite(Date.parse(s.assigned_at)))return null;
      const aid=s.assignment_id.toLowerCase(),pid=s.person_id.toLowerCase();
      if(assignments.has(aid)||people.has(pid))return null;
      assignments.add(aid);people.add(pid);
    }
    return data.custody;
  }
  function assignmentActions(data){
    const a=data?.asset,custody=directCustody(data);
    if(!a||!uuid.test(a.id)||!custody||!Array.isArray(data.links)||data.links.some(l=>!l||l.direction!=='child'))return [];
    const choices=custody.map(s=>({action:'return',assignmentId:s.assignment_id,personName:s.display_name,assignedAt:s.assigned_at}));
    if(data.links_more===false&&['operational','in_storage'].includes(a.operational_state))choices.push({action:'assign'});
    return choices;
  }
  function buildAssignmentRequest(action,subjectId,relatedId,requestId){
    if(!['assign','return'].includes(action)||![subjectId,relatedId,requestId].every(v=>typeof v==='string'&&uuid.test(v)))
      throw new Error('Solicitud de movimiento inválida.');
    return Object.freeze({requestId,action,subjectId,relatedId});
  }
  function mountAssignmentEditor(host,api,data,actions,requested){
    const choice=assignmentActions(data).find(c=>c.action===requested?.action&&c.assignmentId===requested?.assignmentId);
    if(!choice)throw new Error('Movimiento no disponible');
    const doc=host.ownerDocument,a=data.asset,isAssign=choice.action==='assign';
    const shared=data.custody.length>0;
    const assignedPeople=new Set(data.custody.map(s=>s.person_id.toLowerCase()));
    const assignLabel=shared?'Agregar responsable':'Registrar entrega',returnLabel=data.custody.length>1?'Retirar responsable':'Registrar devolución';
    const returnConfirm=data.custody.length>1?'Confirmar retiro':'Confirmar devolución';
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const root=el('section',null,'inv-panel');
    root.append(el('h3',isAssign?assignLabel:returnLabel),el('p',nameOf(a)+' · '+(a.serial_number||'Sin serie')+' · '+(a.asset_tag||'Sin folio')));
    root.append(el('p',isAssign?'Cada responsable conserva su propia asignación vigente. No se sustituyen los responsables existentes.':'Solo se cerrará esta asignación; las demás permanecerán vigentes.','inv-muted'));
    const picker=el('div',null,'inv-movement-picker'),searchForm=el('form',null,'inv-controls');
    const searchLabel=el('label','Buscar responsable activo'),search=el('input');search.type='search';search.maxLength=180;search.placeholder='Nombre, número o empresa';search.autocomplete='off';searchLabel.append(search);
    const find=el('button','Buscar','btn btn-primary');find.type='submit';searchForm.append(searchLabel,find);
    const results=el('div',null,'inv-dashboard-content');results.setAttribute('aria-live','polite');picker.append(searchForm,results);
    const confirmForm=el('form',null,'inv-panel'),target=el('p'),ackLabel=el('label',null,'inv-editor-confirm'),ack=el('input');
    ack.type='checkbox';ack.required=true;
    ackLabel.append(ack,el('span',isAssign?(shared?'Confirmo que la persona seleccionada comparte la responsabilidad de este equipo.':'Confirmo la entrega y asignación del equipo a la persona seleccionada.'):'Confirmo que esta persona deja de tener el equipo bajo su responsabilidad. No se cierran otras custodias.'));
    const reason=el('p','Se registrará la fecha y hora del servidor. Este movimiento no genera una responsiva ni acredita una firma.','inv-muted');
    const save=el('button',isAssign?(shared?'Confirmar asignación':'Confirmar entrega'):returnConfirm,'btn btn-primary');save.type='submit';
    const change=btn('Cambiar responsable',()=>{if(!pending&&!busy&&!finished){selected=null;ack.checked=false;refresh();void loadPeople();}});
    const cancel=btn('Cancelar',()=>{
      if(busy||!actions.valid())return;
      if(uncertain&&!exitConfirmed){
        exitConfirmed=true;report('Salir no revierte un movimiento. Conserva su identificador para verificarlo en el resumen. Pulsa Salir sin verificar otra vez para continuar.','error');return;
      }
      actions.open();
    });
    const status=el('p',null,'inv-status');status.setAttribute('role','status');
    const ref=el('p',null,'inv-muted'),controls=el('div',null,'inv-controls');controls.append(save);
    if(isAssign)controls.append(change);
    confirmForm.append(target,ackLabel,reason,controls);
    root.append(picker,confirmForm,cancel,status,ref);host.replaceChildren(root);
    let selected=null,pending=null,busy=false,uncertain=false,exitConfirmed=false,finished=false,rejected=false;
    let seq=0,cursors=[null],query='';
    const date=value=>{const d=new Date(value);return value&&Number.isFinite(d.getTime())?d.toLocaleString('es-MX'):'—';};
    function report(message,tone){status.textContent=message;status.dataset.tone=tone||'';}
    function refresh(){
      picker.hidden=!isAssign||!!selected;
      confirmForm.hidden=isAssign&&!selected;
      if(isAssign&&selected)target.textContent=selected.display_name+' · '+(selected.employee_code||'Sin número')+' · '+(selected.company||'Sin empresa')+' · ID '+selected.id;
      if(!isAssign)target.textContent=choice.personName+' · Entrega: '+date(choice.assignedAt)+' · Asignación '+choice.assignmentId;
      ack.disabled=busy||!!pending||finished||rejected;
      save.disabled=busy||finished||rejected;
      change.disabled=busy||!!pending||finished||rejected;
      save.textContent=busy?'Registrando…':pending?'Reintentar el mismo movimiento':isAssign?(shared?'Confirmar asignación':'Confirmar entrega'):returnConfirm;
      cancel.disabled=busy;
      cancel.textContent=finished||rejected?'Volver a la ficha':uncertain?'Salir sin verificar':'Cancelar';
    }
    async function loadPeople(){
      if(!actions.valid()||selected||!isAssign)return;
      const token=++seq;find.disabled=true;results.replaceChildren(el('p','Consultando…','inv-muted'));
      try{
        const page=normalizePeoplePage(await api.personPage({query,active:true,after:cursors[cursors.length-1]}));
        if(!actions.valid()||token!==seq||selected)return;
        if(page.rows.some(p=>!p.active))throw new Error('Listado inválido');
        const list=el('div');
        for(const p of page.rows){
          const row=el('div',null,'inv-category-row'),info=el('div');
          info.append(el('strong',p.display_name),el('p',(p.employee_code||'Sin número')+' · '+(p.company||'Sin empresa'),'inv-muted'),el('p','ID '+p.id,'inv-muted'));
          const alreadyAssigned=assignedPeople.has(p.id.toLowerCase());
          const choose=btn(alreadyAssigned?'Ya asignado':'Elegir',()=>{if(!actions.valid()||token!==seq||selected||assignedPeople.has(p.id.toLowerCase()))return;selected=p;ack.checked=false;report('');refresh();});
          choose.disabled=alreadyAssigned;
          row.append(info,choose);
          list.append(row);
        }
        if(!page.rows.length)list.append(el('p','No se encontraron responsables activos.','inv-muted'));
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>{if(cursors.length>1){cursors.pop();void loadPeople();}}),
          next=btn('Siguiente',()=>{if(page.more){cursors.push(page.rows[page.rows.length-1].id);void loadPeople();}});
        prev.disabled=cursors.length===1;next.disabled=!page.more;
        nav.append(prev,el('span','Página '+cursors.length),next);results.replaceChildren(list,nav);
      }catch(_){if(actions.valid()&&token===seq)results.replaceChildren(el('p','No se pudo consultar el directorio.','inv-status'),btn('Reintentar',loadPeople));}
      finally{if(actions.valid()&&token===seq)find.disabled=false;}
    }
    searchForm.addEventListener('submit',e=>{e.preventDefault();if(!actions.valid()||selected)return;query=search.value.trim();cursors=[null];void loadPeople();});
    confirmForm.addEventListener('submit',async e=>{
      e.preventDefault();
      if(!actions.valid()||busy||finished||rejected||isAssign&&(!selected||assignedPeople.has(selected.id.toLowerCase())))return;
      if(!pending){
        if(!ack.checked)return;
        try{pending=buildAssignmentRequest(choice.action,a.id,isAssign?selected.id:choice.assignmentId,globalThis.crypto.randomUUID());}
        catch(_){report('No se pudo preparar el movimiento.','error');return;}
      }
      busy=true;exitConfirmed=false;refresh();ref.textContent='Solicitud: '+pending.requestId+' · Equipo: '+a.id;report('Confirmando en el servidor…');
      let result;
      try{result=await api.assignmentOperation(pending);}catch(_){result={status:'unknown'};}
      if(!actions.valid())return;
      busy=false;
      if(result?.status==='saved'&&uuid.test(result.resultId)&&(isAssign||result.resultId===choice.assignmentId)){
        finished=true;uncertain=false;pending=null;
        report('Movimiento confirmado · Asignación '+result.resultId+'.','success');
      }else if(!uncertain&&result?.status==='rejected'){
        rejected=true;pending=null;report('El servidor rechazó el movimiento. Revisa custodia, estado físico, responsable y permisos en la ficha actualizada.','error');
      }else{
        uncertain=true;report('Resultado sin verificar. No registres otro movimiento hasta comprobarlo; reintenta esta misma solicitud o consúltala en el resumen.','error');
      }
      refresh();
    });
    refresh();
    if(isAssign)void loadPeople();
  }


  // Keep the presentation's permitted pairs identical to the server's
  // conservative inventory_private.perform_operation matrix.
  const accessoryPairs=Object.freeze({
    scanner:Object.freeze(['battery','charger','sim','accessory']),
    phone:Object.freeze(['charger','sim','accessory']),
    tablet:Object.freeze(['charger','sim','accessory']),
    computer:Object.freeze(['charger','battery','accessory']),
    printer:Object.freeze(['battery','charger','accessory'])
  });
  const accessoryLabels=Object.freeze({battery:'Batería',charger:'Cargador',sim:'SIM',accessory:'Accesorio'});
  function linkCategories(data){
    const a=data?.asset;
    if(!a||typeof a.id!=='string'||!uuid.test(a.id)||!Object.hasOwn(accessoryPairs,a.category_code)||
      !Object.hasOwn(states,a.operational_state)||['retired','lost'].includes(a.operational_state)||
      !Array.isArray(data.links)||data.links_more!==false||data.links.some(l=>!l||l.direction!=='child'||typeof l.id!=='string'||!uuid.test(l.id)||typeof l.link_id!=='string'||!uuid.test(l.link_id))||
      directCustody(data)===null)
      return [];
    return [...accessoryPairs[a.category_code]];
  }
  function canLinkAccessory(parent,child){
    const p=parent?.asset,a=child?.asset;
    if(!p||!a||typeof a.id!=='string'||!uuid.test(a.id)||!linkCategories(parent).includes(a.category_code)||
      p.id.toLowerCase()===a.id.toLowerCase()||a.operational_state!=='operational'||
      !Array.isArray(child.custody)||child.custody.length||!Array.isArray(child.links)||child.links.length||child.links_more!==false)
      return false;
    return true;
  }
  function unlinkChoice(data,linkId){
    const a=data?.asset;
    if(!a||typeof a.id!=='string'||!uuid.test(a.id)||typeof linkId!=='string'||!uuid.test(linkId)||!Array.isArray(data.links))return null;
    const matches=data.links.filter(l=>l&&l.link_id===linkId);
    if(matches.length!==1)return null;
    const l=matches[0];
    if(typeof l.id!=='string'||!uuid.test(l.id)||l.id.toLowerCase()===a.id.toLowerCase()||!['parent','child'].includes(l.direction))return null;
    return Object.freeze({parentId:l.direction==='parent'?l.id:a.id,childId:l.direction==='parent'?a.id:l.id,
      linkId,parent:l.direction==='parent'?l:a,child:l.direction==='parent'?a:l,linkedAt:l.linked_at});
  }
  function buildLinkRequest(action,parentId,relatedId,requestId){
    if(!['link','unlink'].includes(action)||![parentId,relatedId,requestId].every(v=>typeof v==='string'&&uuid.test(v))||
      (action==='link'&&parentId.toLowerCase()===relatedId.toLowerCase()))throw new Error('Solicitud de vínculo inválida.');
    return Object.freeze({requestId,action,subjectId:parentId,relatedId});
  }
  function normalizeLinkHistory(data,assetId){
    if(typeof assetId!=='string'||!uuid.test(assetId)||!data||!Array.isArray(data.rows)||data.rows.length>25||
      typeof data.more!=='boolean'||data.more&&data.rows.length!==25)throw new Error('Historial inválido');
    const ids=new Set(),validId=id=>typeof id==='string'&&uuid.test(id);
    const validTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
    for(const r of data.rows){
      if(!r||!validId(r.id)||ids.has(r.id)||!validId(r.parent_asset_id)||!validId(r.child_asset_id)||
        r.parent_asset_id===r.child_asset_id||(r.parent_asset_id!==assetId&&r.child_asset_id!==assetId)||
        r.parent?.id!==r.parent_asset_id||r.child?.id!==r.child_asset_id||
        !validTime(r.linked_at)||(r.unlinked_at!==null&&(!validTime(r.unlinked_at)||Date.parse(r.unlinked_at)<Date.parse(r.linked_at))))
        throw new Error('Vínculo histórico inválido');
      ids.add(r.id);
    }
    return data;
  }
  function mountLinkEditor(host,api,data,linkId,actions){
    const isLink=linkId===null,choice=isLink?null:unlinkChoice(data,linkId),categories=isLink?linkCategories(data):[];
    if(isLink?!categories.length:!choice)throw new Error('Vínculo no disponible');
    const doc=host.ownerDocument,a=data.asset;
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const identity=x=>nameOf(x)+' · '+(x.serial_number||'Sin serie')+(Object.hasOwn(x,'asset_tag')?' · '+(x.asset_tag||'Sin folio'):'')+' · ID '+x.id;
    const date=value=>{const t=new Date(value);return value&&Number.isFinite(t.getTime())?t.toLocaleString('es-MX'):'—';};
    const root=el('section',null,'inv-panel');
    root.append(el('h3',isLink?'Vincular accesorio':'Desvincular accesorio'),el('p','Equipo principal: '+identity(isLink?a:choice.parent),'inv-link-description'));
    if(data.custody.length)root.append(el('p','Responsables observados al abrir: '+data.custody.map(s=>s.display_name).join(', ')+'. Pueden cambiar antes de confirmar.','inv-muted'));
    const picker=el('div',null,'inv-movement-picker'),searchForm=el('form',null,'inv-controls');
    const searchLabel=el('label','Buscar accesorio'),search=el('input');search.type='search';search.maxLength=180;search.placeholder='Serie, folio, ICCID o modelo';search.autocomplete='off';searchLabel.append(search);
    const categoryLabel=el('label','Tipo de accesorio'),category=el('select');categoryLabel.append(category);
    for(const code of categories){const o=el('option',accessoryLabels[code]);o.value=code;category.append(o);}
    const find=el('button','Buscar','btn btn-primary');find.type='submit';searchForm.append(categoryLabel,searchLabel,find);
    const results=el('div',null,'inv-dashboard-content');results.setAttribute('aria-live','polite');picker.append(searchForm,results);
    const confirmForm=el('form',null,'inv-panel'),target=el('p',null,'inv-link-description'),ackLabel=el('label',null,'inv-editor-confirm'),ack=el('input');
    ack.type='checkbox';ack.required=true;
    ackLabel.append(ack,el('span',isLink?'Confirmo que corresponde vincular físicamente este accesorio al equipo principal.':'Confirmo que corresponde separar este accesorio y he comprobado su custodia física.'));
    const reason=el('p',isLink?'El accesorio heredará la custodia vigente del equipo principal al confirmar el vínculo, si la hay. No se crea una entrega independiente.'
      :'El accesorio dejará de heredar la custodia de este equipo. Si permanece con una persona, aclara su custodia física antes de separarlo. Esto no registra una devolución ni una nueva asignación.','inv-muted');
    const save=el('button',isLink?'Confirmar vínculo':'Confirmar desvinculación','btn btn-primary');save.type='submit';
    const change=btn('Cambiar accesorio',()=>{if(!pending&&!busy&&!finished&&!rejected&&actions.valid()){selected=null;ack.checked=false;report('');refresh();void loadCandidates();}});
    const cancel=btn('Cancelar',()=>{
      if(busy||!actions.valid())return;
      if(uncertain&&!exitConfirmed){exitConfirmed=true;report('Salir no revierte un vínculo. Conserva el identificador de solicitud para comprobarlo en el resumen. Pulsa Salir sin verificar otra vez para continuar.','error');return;}
      actions.open();
    });
    const status=el('p',null,'inv-status');status.setAttribute('role','status');
    const ref=el('p',null,'inv-muted'),controls=el('div',null,'inv-controls');controls.append(save);
    if(isLink)controls.append(change);
    confirmForm.append(target,ackLabel,reason,controls);root.append(picker,confirmForm,cancel,status,ref);host.replaceChildren(root);
    let selected=null,pending=null,busy=false,uncertain=false,exitConfirmed=false,finished=false,rejected=false;
    let seq=0,cursors=[null],query='',selectedCategory=categories[0]||'';
    function report(message,tone){status.textContent=message;status.dataset.tone=tone||'';}
    function refresh(){
      picker.hidden=!isLink||!!selected;
      confirmForm.hidden=isLink&&!selected;
      if(isLink&&selected)target.textContent='Accesorio: '+identity(selected);
      if(!isLink)target.textContent='Accesorio: '+identity(choice.child)+' · Vinculado desde '+date(choice.linkedAt)+' · Vínculo '+choice.linkId;
      ack.disabled=busy||!!pending||finished||rejected;
      save.disabled=busy||finished||rejected;
      change.disabled=busy||!!pending||finished||rejected;
      save.textContent=busy?'Registrando…':pending?'Reintentar la misma solicitud':isLink?'Confirmar vínculo':'Confirmar desvinculación';
      cancel.disabled=busy;
      cancel.textContent=finished||rejected?'Volver a la ficha':uncertain?'Salir sin verificar':'Cancelar';
    }
    async function verifyCandidate(candidate){
      if(!actions.valid()||selected||!isLink)return;
      const token=++seq;find.disabled=true;results.replaceChildren(el('p','Comprobando custodia y vínculos del accesorio…','inv-muted'));
      try{
        const fresh=await api.assetDetail(candidate.id);
        if(!actions.valid()||token!==seq)return;
        if(fresh?.asset?.id!==candidate.id||fresh.asset.category_code!==selectedCategory||!canLinkAccessory(data,fresh)){
          results.replaceChildren(el('p','El accesorio no está apto para vincularse: verifica su estado, asignación o vínculo vigente.','inv-status'),btn('Volver al listado',loadCandidates));
          return;
        }
        selected=fresh.asset;ack.checked=false;report('');refresh();
      }catch(_){if(actions.valid()&&token===seq)results.replaceChildren(el('p','No se pudo verificar el accesorio.','inv-status'),btn('Volver al listado',loadCandidates));}
      finally{if(actions.valid()&&token===seq)find.disabled=false;}
    }
    async function loadCandidates(){
      if(!actions.valid()||selected||!isLink||!categories.includes(selectedCategory))return;
      const token=++seq;find.disabled=true;results.replaceChildren(el('p','Consultando…','inv-muted'));
      try{
        const page=normalizeAssetPage(await api.assetPage({query,category:selectedCategory,state:'operational',after:cursors[cursors.length-1]}));
        if(!actions.valid()||token!==seq||selected)return;
        if(page.rows.some(p=>p.category_code!==selectedCategory||p.operational_state!=='operational'||p.id===a.id))throw new Error('Listado inválido');
        const list=el('div');
        for(const p of page.rows){
          const row=el('div',null,'inv-category-row'),info=el('div');
          info.append(el('strong',nameOf(p)),el('p',(p.serial_number||'Sin serie')+' · '+(p.asset_tag||'Sin folio'),'inv-muted'),el('p','ID '+p.id,'inv-muted'));
          row.append(info,btn('Verificar y elegir',()=>{if(actions.valid()&&token===seq&&!selected)void verifyCandidate(p);}));
          list.append(row);
        }
        if(!page.rows.length)list.append(el('p','No se encontraron accesorios operativos con estos filtros.','inv-muted'));
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>{if(cursors.length>1){cursors.pop();void loadCandidates();}}),
          next=btn('Siguiente',()=>{if(page.more){cursors.push(page.rows[page.rows.length-1].id);void loadCandidates();}});
        prev.disabled=cursors.length===1;next.disabled=!page.more;
        nav.append(prev,el('span','Página '+cursors.length),next);results.replaceChildren(list,nav);
      }catch(_){if(actions.valid()&&token===seq)results.replaceChildren(el('p','No se pudo consultar el catálogo de accesorios.','inv-status'),btn('Reintentar',loadCandidates));}
      finally{if(actions.valid()&&token===seq)find.disabled=false;}
    }
    function startSearch(){
      if(!actions.valid()||selected||!isLink)return;
      query=search.value.trim();selectedCategory=category.value;cursors=[null];void loadCandidates();
    }
    searchForm.addEventListener('submit',e=>{e.preventDefault();startSearch();});
    category.addEventListener('change',startSearch);
    confirmForm.addEventListener('submit',async e=>{
      e.preventDefault();
      if(!actions.valid()||busy||finished||rejected||isLink&&!selected)return;
      if(!pending){
        if(!ack.checked)return;
        try{pending=buildLinkRequest(isLink?'link':'unlink',isLink?a.id:choice.parentId,isLink?selected.id:choice.linkId,globalThis.crypto.randomUUID());}
        catch(_){report('No se pudo preparar el vínculo.','error');return;}
      }
      busy=true;exitConfirmed=false;refresh();ref.textContent='Solicitud: '+pending.requestId+' · Equipo principal: '+pending.subjectId;report('Confirmando en el servidor…');
      let result;
      try{result=await api.linkOperation(pending);}catch(_){result={status:'unknown'};}
      if(!actions.valid())return;
      busy=false;
      if(result?.status==='saved'&&typeof result.resultId==='string'&&uuid.test(result.resultId)&&(isLink||result.resultId===choice.linkId)){
        finished=true;uncertain=false;pending=null;report('Movimiento confirmado · Vínculo '+result.resultId+'.','success');
      }else if(!uncertain&&result?.status==='rejected'){
        rejected=true;pending=null;report('El servidor rechazó la solicitud. Revisa la ficha y la custodia vigente antes de continuar.','error');
      }else{
        uncertain=true;report('Resultado sin verificar. Reintenta exactamente esta solicitud o consúltala en el resumen antes de registrar otro vínculo.','error');
      }
      refresh();
    });
    refresh();if(isLink)void loadCandidates();
  }
  function mountLinkHistory(panel,api,assetId,actions){
    const doc=panel.ownerDocument;
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const date=value=>new Date(value).toLocaleString('es-MX');
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    let seq=0,offset=0;
    async function load(){
      if(!actions.valid())return;const token=++seq;content.replaceChildren(el('p','Consultando historial…','inv-muted'));
      try{
        const page=normalizeLinkHistory(await api.linkHistory(assetId,offset),assetId);
        if(!actions.valid()||token!==seq)return;
        const list=el('div');
        for(const l of page.rows){
          const asParent=l.parent_asset_id===assetId,peer=asParent?l.child:l.parent;
          const row=el('div',null,'inv-category-row inv-link-history-row'),info=el('div');
          info.append(el('strong',(asParent?'Accesorio: ':'Equipo principal: ')+nameOf(peer)),
            el('p',(peer.serial_number||'Sin serie')+' · '+(peer.asset_tag||'Sin folio'),'inv-muted'),
            el('p','Vinculado: '+date(l.linked_at)+' · '+(l.unlinked_at?'Desvinculado: '+date(l.unlinked_at):'Vigente'),'inv-muted'));
          row.append(info,btn('Ver ficha',()=>{if(actions.valid())actions.open(peer.id);}));list.append(row);
        }
        if(!page.rows.length)list.append(el('p','No hay vínculos visibles en esta página.','inv-muted'));
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>{if(offset>0){offset-=25;void load();}}),
          next=btn('Siguiente',()=>{if(page.more&&offset+25<=100000){offset+=25;void load();}}),reload=btn('Actualizar',()=>{offset=0;void load();});
        prev.disabled=offset===0;next.disabled=!page.more||offset+25>100000;
        nav.append(prev,el('span','Página '+(offset/25+1)),next,reload);content.replaceChildren(list,nav);
        if(page.more&&offset+25>100000)content.append(el('p','Se alcanzó el límite de consulta.','inv-muted'));
      }catch(_){if(actions.valid()&&token===seq)content.replaceChildren(el('p','No se pudo consultar el historial de vínculos.','inv-status'),btn('Reintentar',load),btn('Volver a la primera página',()=>{offset=0;void load();}));}
    }
    content.append(btn('Consultar historial',load));panel.append(content);
  }

  function mountTransferHistory(panel,api,assetId,actions){
    const doc=panel.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    let seq=0,cursors=[null];
    const place=(id,name)=>id===null?'Sin ubicación registrada':name+' · '+id;
    async function load(){
      if(!actions.valid())return;
      const token=++seq,cursor=cursors[cursors.length-1];
      content.replaceChildren(el('p','Consultando cambios de ubicación…','inv-muted'));
      try{
        const page=normalizeTransferHistory(await api.transferHistory(assetId,cursor),assetId,cursor);
        if(!actions.valid()||token!==seq)return;
        const list=el('div',null,'inv-dashboard-content');
        for(const r of page.rows){
          const item=el('div',null,'inv-panel');
          item.append(el('strong',transferReasons[r.reason]),el('p','Origen: '+place(r.from_id,r.from_name)),el('p','Destino: '+place(r.to_id,r.to_name)),
            el('p',new Date(r.occurred_at).toLocaleString('es-MX')+' · Revisión '+r.previous_revision+' → '+r.new_revision,'inv-muted'),
            el('p','Usuario: '+r.actor_id+' · Solicitud: '+r.request_id,'inv-muted'));
          if(r.group_transfer_id)item.append(el('p','Traslado coordinado · Solicitud del conjunto: '+r.group_transfer_id,'inv-muted'));
          list.append(item);
        }
        if(!page.rows.length)list.append(el('p','No hay cambios documentados en esta página.','inv-muted'));
        const nav=el('div',null,'inv-controls inv-pagination'),
          prev=btn('Anterior',()=>{if(cursors.length>1){cursors.pop();void load();}}),
          next=btn('Siguiente',()=>{if(page.more){cursors.push(page.rows[page.rows.length-1].new_revision);void load();}}),
          reload=btn('Actualizar',()=>{cursors=[null];void load();});
        prev.disabled=cursors.length===1;next.disabled=!page.more;
        nav.append(prev,el('span','Página '+cursors.length),next,reload);
        content.replaceChildren(list,nav);
      }catch(_){if(actions.valid()&&token===seq)content.replaceChildren(el('p','No se pudo consultar el historial de ubicaciones.','inv-status'),btn('Reintentar',load));}
    }
    panel.append(el('p','Se muestran únicamente cambios documentados por este flujo. Los nombres corresponden al catálogo actual; los UUID conservan la identidad histórica.','inv-muted'));
    content.append(btn('Consultar historial',load));panel.append(content);
  }
  // Postgres emits microseconds; do not round away positive sub-ms intervals.
  function custodyTime(value){
    if(typeof value!=='string')throw new Error('Fecha de custodia inválida');
    const parts=value.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/);
    const ms=Date.parse(value);
    if(!parts||!Number.isFinite(ms))throw new Error('Fecha de custodia inválida');
    return BigInt(ms)*1000n+BigInt((parts[1]||'').padEnd(6,'0').slice(3));
  }
  function normalizeLinkedCustodyHistory(data,scope){
    const validId=id=>typeof id==='string'&&uuid.test(id),asset=scope?.assetId??null,person=scope?.personId??null;
    if((asset===null)===(person===null)||![asset,person].every(id=>id===null||validId(id))||
      !data||!Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||data.more&&data.rows.length!==25)
      throw new Error('Historial de custodia inválido');
    const pairs=new Set();let prior=null;
    const peer=(p,id)=>p&&p.id===id&&typeof p.category_label==='string'&&
      ['brand','model','serial_number','asset_tag'].every(k=>p[k]===null||typeof p[k]==='string');
    for(const r of data.rows){
      if(!r||![r.link_id,r.assignment_id,r.person_id,r.child_asset_id,r.parent_asset_id].every(validId)||
        r.child_asset_id===r.parent_asset_id||(asset!==null&&r.child_asset_id!==asset)||(person!==null&&r.person_id!==person)||
        typeof r.display_name!=='string'||!peer(r.child,r.child_asset_id)||!peer(r.parent,r.parent_asset_id))
        throw new Error('Registro de custodia inválido');
      const key=r.link_id+':'+r.assignment_id;
      const l=custodyTime(r.linked_at),a=custodyTime(r.assigned_at),start=custodyTime(r.started_at);
      const u=r.unlinked_at===null?null:custodyTime(r.unlinked_at),ret=r.returned_at===null?null:custodyTime(r.returned_at);
      const end=r.ended_at===null?null:custodyTime(r.ended_at);
      const expectedEnd=u===null?ret:ret===null?u:u<ret?u:ret;
      if(pairs.has(key)||start!==(l>a?l:a)||end!==expectedEnd||(end!==null&&end<=start)||
        (prior&&(start>prior.start||start===prior.start&&key>=prior.key)))
        throw new Error('Intervalo de custodia inválido');
      pairs.add(key);prior={start,key};
    }
    return data;
  }
  function mountLinkedCustodyHistory(panel,api,scope,actions){
    const doc=panel.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    const date=v=>v===null?'Sin cierre registrado':new Date(v).toLocaleString('es-MX');
    const identity=p=>nameOf(p)+' · '+(p.serial_number||'Sin serie')+' · '+(p.asset_tag||'Sin folio')+' · '+p.id;
    let seq=0,offset=0;
    async function load(){
      if(!actions.valid())return;
      const token=++seq;content.replaceChildren(el('p','Consultando custodia indirecta…','inv-muted'));
      try{
        const page=normalizeLinkedCustodyHistory(await api.linkedCustodyHistory(scope,offset),scope);
        if(!actions.valid()||token!==seq)return;
        const list=el('div',null,'inv-dashboard-content');
        for(const r of page.rows){
          const item=el('div',null,'inv-panel');
          item.append(el('strong',scope.assetId?r.display_name:nameOf(r.child)),
            el('p','Accesorio: '+identity(r.child)),el('p','Equipo principal: '+identity(r.parent)),
            el('p','Desde: '+date(r.started_at)+' · '+(r.ended_at===null?'Sin cierre registrado':'Hasta: '+date(r.ended_at))));
          const details=el('details'),summary=el('summary','Registros de origen'),info=el('dl',null,'inv-record-fields');
          for(const [label,value] of [['Vínculo',r.link_id],['Vinculado',r.linked_at],['Desvinculado',r.unlinked_at],
            ['Asignación',r.assignment_id],['Asignado',r.assigned_at],['Devuelto',r.returned_at],['Inicio calculado',r.started_at],['Fin calculado',r.ended_at]])
            info.append(el('dt',label),el('dd',value??'Sin cierre registrado'));
          details.append(summary,info);item.append(details);
          if(actions.open) item.append(btn('Ver equipo principal',()=>{if(actions.valid())actions.open(r.parent_asset_id);}));
          list.append(item);
        }
        if(!page.rows.length)list.append(el('p','No hay períodos coincidentes registrados en esta página.','inv-muted'));
        const nav=el('div',null,'inv-controls inv-pagination'),
          prev=btn('Anterior',()=>{if(offset>0){offset-=25;void load();}}),
          next=btn('Siguiente',()=>{if(page.more&&offset+25<=100000){offset+=25;void load();}}),
          reload=btn('Actualizar',()=>{offset=0;void load();});
        prev.disabled=offset===0;next.disabled=!page.more||offset+25>100000;
        nav.append(prev,el('span','Página '+(offset/25+1)),next,reload);content.replaceChildren(list,nav);
        if(page.more&&offset+25>100000)content.append(el('p','Se alcanzó el límite de consulta.','inv-muted'));
      }catch(_){if(actions.valid()&&token===seq)content.replaceChildren(el('p','No se pudo verificar el historial de custodia indirecta.','inv-status'),btn('Reintentar',load),btn('Volver a la primera página',()=>{offset=0;void load();}));}
    }
    panel.append(el('p','Períodos calculados únicamente a partir de vínculos y asignaciones registrados. No acreditan entrega, devolución física ni firma. Los nombres y descripciones son los actuales.','inv-muted'));
    content.append(btn('Consultar historial',load));panel.append(content);
  }
  const responsivaFamilies=Object.freeze({scanner:'Escáner',phone:'Celular',computer:'Computadora'});
  const responsivaDirections=Object.freeze({assign:'Entrega',return:'Devolución'});
  function normalizeResponsivaEvents(data,expected){
    const id=v=>typeof v==='string'&&uuid.test(v);
    if(!expected||![expected.assignmentId,expected.assetId,expected.personId].every(id)||
      !data||data.assignment_id!==expected.assignmentId||data.asset_id!==expected.assetId||data.person_id!==expected.personId||
      (data.template_family!==null&&!Object.hasOwn(responsivaFamilies,data.template_family))||
      !Array.isArray(data.events)||data.events.length>2||data.template_family===null&&data.events.length)
      throw new Error('Preparación de responsiva inválida');
    const directions=new Set(),movements=new Set(),drafts=new Set();
    for(const e of data.events){
      if(!e||!Object.hasOwn(responsivaDirections,e.direction)||directions.has(e.direction)||
        !id(e.movement_request_id)||movements.has(e.movement_request_id))
        throw new Error('Movimiento de responsiva inválido');
      const eventTime=custodyTime(e.event_at);
      const d=e.draft;
      if(d!==null){
        if(!d||!id(d.request_id)||drafts.has(d.request_id)||d.movement_request_id!==e.movement_request_id||
          d.assignment_id!==data.assignment_id||d.direction!==e.direction||d.template_family!==data.template_family||
          d.status!=='draft'||custodyTime(d.event_at)!==eventTime)
          throw new Error('Registro de responsiva inválido');
        custodyTime(d.created_at);drafts.add(d.request_id);
      }
      directions.add(e.direction);movements.add(e.movement_request_id);
    }
    return data;
  }
  function buildResponsivaDraft(data,expected,movementId,requestId,confirmed){
    normalizeResponsivaEvents(data,expected);
    const event=data.events.find(e=>e.movement_request_id===movementId);
    if(confirmed!==true||typeof requestId!=='string'||!uuid.test(requestId)||!event||event.draft!==null)
      throw new Error('Solicitud de preparación inválida');
    return Object.freeze({requestId,assignmentId:data.assignment_id,movementId});
  }
  const responsivaChangeReasons=Object.freeze({wrong_file:'Archivo incorrecto',wrong_library:'Biblioteca incorrecta',wrong_movement:'Movimiento incorrecto',review_failed:'Revisión no satisfactoria',other_verified:'Otro error verificado'});
  const responsivaChangeActions=Object.freeze({correct:'Corrección',void:'Anulación',restore:'Nuevo registro tras anulación'});
  function normalizeResponsivaReference(data,scope){
    const id=v=>typeof v==='string'&&uuid.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
    if(!scope||![scope.assignmentId,scope.movementId,scope.draftId].every(id)||
      !data||data.assignment_id!==scope.assignmentId||data.movement_request_id!==scope.movementId||data.draft_request_id!==scope.draftId||
      !Array.isArray(data.sources)||!Array.isArray(data.changes)||data.changes.length>100)throw new Error('Referencia de responsiva inválida');
    const seen=new Set();
    for(const s of data.sources){
      if(!s||!id(s.web_id)||!id(s.library_id)||seen.has(s.web_id+'/'+s.library_id))throw new Error('Biblioteca inválida');
      seen.add(s.web_id+'/'+s.library_id);
    }
    const r=data.reference;
    if(r===null){if(data.changes.length)throw new Error('Historial sin registro inicial');return data;}
    if(!r||r.draft_request_id!==scope.draftId||![r.request_id,r.web_id,r.library_id,r.file_id,r.recorded_by].every(id))
      throw new Error('Registro de referencia inválido');
    custodyTime(r.recorded_at);
    const requests=new Set([r.request_id]);let previous=r,active=true;
    for(let i=0;i<data.changes.length;i++){
      const c=data.changes[i];
      if(!c||c.reference_id!==r.request_id||c.previous_request_id!==previous.request_id||c.revision!==i+1||
        !id(c.request_id)||requests.has(c.request_id)||!id(c.recorded_by)||!Object.hasOwn(responsivaChangeActions,c.action)||
        !Object.hasOwn(responsivaChangeReasons,c.reason)||
        (c.action==='void'?(!active||![c.web_id,c.library_id,c.file_id].every(v=>v===null)):
          ((c.action==='restore')===active||![c.web_id,c.library_id,c.file_id].every(id)))||
        (c.action==='correct'&&c.web_id===previous.web_id&&c.library_id===previous.library_id&&c.file_id===previous.file_id))
        throw new Error('Cadena de referencia inválida');
      custodyTime(c.recorded_at);requests.add(c.request_id);previous=c;active=c.action!=='void';
    }
    return data;
  }
  function responsivaReferenceState(data,scope){
    normalizeResponsivaReference(data,scope);
    const head=data.changes.at(-1)||data.reference;
    return Object.freeze({head,active:!!head&&head.action!=='void',revision:data.changes.length});
  }
  function buildResponsivaReference(data,scope,sourceIndex,fileId,requestId,confirmed){
    normalizeResponsivaReference(data,scope);
    const id=v=>typeof v==='string'&&uuid.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
    const source=Number.isSafeInteger(sourceIndex)&&sourceIndex>=0?data.sources[sourceIndex]:null;
    if(data.reference!==null||!source||!id(fileId)||!id(requestId)||confirmed!==true)throw new Error('Referencia inválida');
    return Object.freeze({requestId,assignmentId:scope.assignmentId,movementId:scope.movementId,draftId:scope.draftId,
      webId:source.web_id,libraryId:source.library_id,fileId:fileId.toLowerCase(),confirmed:true});
  }
  function buildResponsivaChange(data,scope,action,reason,sourceIndex,fileId,requestId,confirmed){
    const state=responsivaReferenceState(data,scope);
    const id=v=>typeof v==='string'&&uuid.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
    const source=Number.isSafeInteger(sourceIndex)&&sourceIndex>=0?data.sources[sourceIndex]:null;
    if(!state.head||state.revision>=100||!Object.hasOwn(responsivaChangeActions,action)||!Object.hasOwn(responsivaChangeReasons,reason)||
      !id(requestId)||confirmed!==true||requestId===data.reference.request_id||data.changes.some(c=>c.request_id===requestId)||
      (action==='restore')===state.active||
      (action==='void'?(sourceIndex!==null||fileId!==null):(!source||!id(fileId)))||
      (action==='correct'&&source.web_id===state.head.web_id&&source.library_id===state.head.library_id&&fileId.toLowerCase()===state.head.file_id))
      throw new Error('Cambio de referencia inválido');
    return Object.freeze({requestId,assignmentId:scope.assignmentId,movementId:scope.movementId,draftId:scope.draftId,
      expectedId:state.head.request_id,action,reason,webId:action==='void'?null:source.web_id,
      libraryId:action==='void'?null:source.library_id,fileId:action==='void'?null:fileId.toLowerCase(),confirmed:true});
  }
  function mountResponsivaEvents(panel,api,expected,actions){
    const doc=panel.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    let seq=0,pending=null,busy=false;
    async function load(notice=null){
      if(!actions.valid()||busy)return;
      const token=++seq;content.replaceChildren(el('p','Consultando responsivas…','inv-muted'));
      try{
        const data=normalizeResponsivaEvents(await api.responsivaEvents(expected.assignmentId),expected);
        if(!actions.valid()||token!==seq)return;
        if(pending&&data.events.some(e=>e.movement_request_id===pending.movementId&&e.draft!==null))pending=null;
        render(data,notice);
      }catch(_){if(actions.valid()&&token===seq)content.replaceChildren(el('p','No se pudo verificar la preparación de responsivas.','inv-status'),btn('Reintentar consulta',()=>load(notice)));}
    }
    function render(data,notice=null){
      const rows=el('div',null,'inv-dashboard-content');
      if(notice)rows.append(el('p',notice,'inv-status'));
      if(data.template_family===null)rows.append(el('p','No existe un formato aprobado para esta categoría.','inv-muted'));
      else if(!data.events.length)rows.append(el('p','No hay movimientos de entrega o devolución con auditoría verificable.','inv-muted'));
      else{
        rows.append(el('p','Formato previsto: '+responsivaFamilies[data.template_family]+'. Se prepara un registro, no un PDF ni una firma.','inv-muted'));
        for(const e of data.events){
          const item=el('div',null,'inv-panel');
          item.append(el('strong',responsivaDirections[e.direction]),el('p','Fecha registrada: '+new Date(e.event_at).toLocaleString('es-MX')),
            el('p','Movimiento: '+e.movement_request_id,'inv-muted'));
          if(e.draft){
            item.append(el('p','Preparación registrada · No acredita firma','inv-muted'),el('p','Solicitud: '+e.draft.request_id,'inv-muted'),
              btn('Revisar datos y plantilla',()=>void review(data,e)));
            if(api.responsivaReferencesAllowed===true&&!pending)
              item.append(btn('Referencia privada a PDF firmado',()=>void reference(e)));
          }else if(!pending){
            item.append(btn('Preparar responsiva',()=>{
              if(!actions.valid()||busy||pending)return;
              const check=el('input');check.type='checkbox';const label=el('label');
              label.append(check,doc.createTextNode(' Verifiqué el movimiento registrado; entiendo que esto no genera ni firma un documento.'));
              const confirm=btn('Confirmar preparación',()=>{
                if(!actions.valid()||busy||pending)return;
                try{
                  pending=buildResponsivaDraft(data,expected,e.movement_request_id,globalThis.crypto.randomUUID(),check.checked);
                  void save();
                }catch(_){item.append(el('p','Confirma la revisión antes de continuar.','inv-status'));}
              });
              confirm.disabled=true;check.addEventListener('change',()=>{confirm.disabled=!check.checked;});
              item.replaceChildren(el('strong',responsivaDirections[e.direction]),el('p','Movimiento: '+e.movement_request_id),label,confirm,btn('Cancelar',()=>render(data)));
            }));
          }
          rows.append(item);
        }
      }
      if(pending)rows.append(el('p','Hay una solicitud sin resultado confirmado: '+pending.requestId,'inv-status'),btn('Reintentar la misma solicitud',save));
      rows.append(btn('Actualizar',()=>load()));
      content.replaceChildren(rows);
    }
    async function review(data,event){
      if(!actions.valid()||busy||!event.draft)return;
      const token=++seq,scope=Object.freeze({...expected,movementId:event.movement_request_id,draftId:event.draft.request_id,
        direction:event.direction,eventAt:event.event_at,family:data.template_family});
      content.replaceChildren(el('p','Consultando las sugerencias actuales…','inv-muted'));
      try{
        const context=await api.responsivaContext(scope);
        if(!actions.valid()||token!==seq)return;
        globalThis.InventoryResponsiva.mountReview(content,context,scope,{
          valid:()=>actions.valid()&&token===seq,revalidate:()=>api.responsivaContext(scope),close:()=>void load()
        });
      }catch(_){if(actions.valid()&&token===seq)content.replaceChildren(el('p','No se pudo verificar el contexto de la responsiva.','inv-status'),btn('Volver a movimientos',()=>load()));}
    }
    async function reference(event){
      if(!actions.valid()||busy||pending||!event.draft||api.responsivaReferencesAllowed!==true)return;
      const token=++seq,scope=Object.freeze({assignmentId:expected.assignmentId,movementId:event.movement_request_id,draftId:event.draft.request_id});
      let reading=false,referencePending=null;
      const current=()=>actions.valid()&&token===seq;
      const back=()=>{referencePending=null;void load();};
      function display(data,notice){
        if(!current())return;
        const state=responsivaReferenceState(data,scope),view=el('div',null,'inv-dashboard-content');
        view.append(el('h3','Referencia privada · '+responsivaDirections[event.direction]),el('p','Movimiento: '+scope.movementId,'inv-muted'));
        if(notice)view.append(el('p',notice,'inv-status'));
        const describe=(r)=>el('p','Sitio: '+r.web_id+' · Biblioteca: '+r.library_id+' · Archivo: '+r.file_id);
        if(data.reference){
          view.append(el('strong',state.active?'Referencia vigente por revisión manual':'Referencia anulada'),
            el('p','No certifica firma, vigencia del archivo ni acceso actual.','inv-muted'));
          if(state.active)view.append(describe(state.head));
          view.append(el('p','Último registro: '+new Date(state.head.recorded_at).toLocaleString('es-MX')+' · Actor: '+state.head.recorded_by));
          const history=el('details');history.append(el('summary','Historial de referencias ('+(1+data.changes.length)+')'));
          for(const r of [data.reference,...data.changes]){
            const item=el('div',null,'inv-panel');
            item.append(el('strong',r.action?responsivaChangeActions[r.action]:'Registro inicial'),
              el('p',new Date(r.recorded_at).toLocaleString('es-MX')+' · Actor: '+r.recorded_by+' · Solicitud: '+r.request_id,'inv-muted'));
            if(r.action)item.append(el('p','Motivo: '+responsivaChangeReasons[r.reason]));
            if(r.file_id)item.append(describe(r));
            history.append(item);
          }
          view.append(history);
        }
        if(referencePending){
          view.append(el('p','Resultado no verificado. Reintenta la misma solicitud o consulta otra vez.','inv-status'),
            el('p','Solicitud: '+referencePending.requestId,'inv-muted'),btn('Reintentar la misma solicitud',()=>void saveReference()),btn('Consultar',()=>void read()));
        }else if(state.revision>=100){
          view.append(el('p','El historial alcanzó su límite de revisiones. Solicita revisión administrativa.','inv-status'));
        }else if(!data.reference&&!data.sources.length){
          view.append(el('p','No hay bibliotecas aprobadas activas. Solicita autorización y configuración antes de registrar referencias.','inv-status'));
        }else{
          view.append(el('p','No se elimina el historial ni se altera SharePoint. Para registrar o corregir, verifica manualmente las dos páginas, la firma, el equipo y el movimiento exactos del PDF en SharePoint autorizado.','inv-muted'));
          const action=el('select'),reason=el('select'),actionLabel=el('label','Operación'),reasonLabel=el('label','Motivo');
          const addOption=(select,value,label)=>{const o=el('option',label);o.value=value;select.append(o);};
          addOption(action,'','Seleccionar operación');
          if(data.reference){
            if(state.active){
              if(data.sources.length)addOption(action,'correct','Corregir referencia');
              addOption(action,'void','Anular referencia');
            }else if(data.sources.length)addOption(action,'restore','Registrar nueva referencia tras anulación');
            addOption(reason,'','Seleccionar motivo');
            for(const [value,label] of Object.entries(responsivaChangeReasons))addOption(reason,value,label);
            actionLabel.append(action);reasonLabel.append(reason);view.append(actionLabel,reasonLabel);
          }
          const sourceLabel=el('label','Biblioteca aprobada'),select=el('select');
          addOption(select,'','Seleccionar biblioteca');
          data.sources.forEach((s,i)=>addOption(select,String(i),'Sitio '+s.web_id+' / Biblioteca '+s.library_id));sourceLabel.append(select);
          const fileLabel=el('label','Unique ID del archivo PDF'),file=el('input');
          file.type='text';file.maxLength=36;file.autocomplete='off';file.spellcheck=false;fileLabel.append(file);
          const sourceFields=el('div',null,'inv-dashboard-content');sourceFields.append(sourceLabel,fileLabel);
          const confirm=el('input');confirm.type='checkbox';const confirmation=el('label'),confirmText=doc.createTextNode('');
          confirmation.append(confirm,confirmText);
          const submit=btn('Confirmar operación',()=>{
            if(!current()||busy||reading||referencePending)return;
            try{
              const requestId=globalThis.crypto.randomUUID(),index=select.value===''?-1:Number(select.value),fileId=file.value.trim();
              referencePending=data.reference
                ?buildResponsivaChange(data,scope,action.value,reason.value,action.value==='void'?null:index,action.value==='void'?null:fileId,requestId,confirm.checked)
                :buildResponsivaReference(data,scope,index,fileId,requestId,confirm.checked);
              void saveReference();
            }catch(_){view.append(el('p','Revisa la operación, motivo, identificadores y confirmación.','inv-status'));}
          });
          const update=(reset=false)=>{
            if(reset)confirm.checked=false;
            const isVoid=action.value==='void',needsFile=!data.reference||!isVoid;
            sourceFields.hidden=!needsFile;select.disabled=!needsFile;file.disabled=!needsFile;
            confirmText.nodeValue=isVoid?' Confirmo que esta referencia debe dejar de estar vigente; no se eliminará ningún PDF ni el historial.'
              :' Confirmo que verifiqué manualmente el PDF firmado y la ubicación autorizada; esto no certifica firma.';
            submit.disabled=!confirm.checked||(data.reference&&(!action.value||!reason.value))||
              (needsFile&&(select.value===''||!uuid.test(file.value.trim())));
          };
          action.addEventListener('change',()=>update(true));reason.addEventListener('change',()=>update(true));
          select.addEventListener('change',()=>update(true));file.addEventListener('input',()=>update(true));confirm.addEventListener('change',()=>update());
          update();view.append(sourceFields,confirmation,submit);
          if(data.reference&&!state.active&&!data.sources.length)view.append(el('p','No hay bibliotecas aprobadas activas para registrar una nueva referencia.','inv-status'));
        }
        view.append(btn('Volver a movimientos',back));content.replaceChildren(view);
      }
      async function read(notice=null){
        if(!current()||reading||busy)return;
        reading=true;content.replaceChildren(el('p','Consultando referencia privada…','inv-muted'));
        try{
          const data=normalizeResponsivaReference(await api.responsivaReference(scope),scope);
          if(!current())return;
          if(referencePending){
            const request=referencePending,state=responsivaReferenceState(data,scope);
            const matched=request.action?data.changes.find(c=>c.request_id===request.requestId):data.reference?.request_id===request.requestId?data.reference:null;
            if(matched){
              const exact=matched.web_id===request.webId&&matched.library_id===request.libraryId&&matched.file_id===request.fileId&&
                (!request.action||(matched.action===request.action&&matched.reason===request.reason&&matched.previous_request_id===request.expectedId));
              referencePending=null;notice=exact?'Registro confirmado en el historial.':'La solicitud visible no coincide con la operación pendiente. Revisa el historial.';
            }else if(request.action?state.head?.request_id!==request.expectedId:!!data.reference){
              referencePending=null;notice='La referencia cambió. Revisa el historial antes de iniciar otra operación.';
            }
          }
          display(data,notice);
        }catch(_){
          if(current())content.replaceChildren(el('p','No se pudo verificar la referencia.','inv-status'),
            btn('Reintentar consulta',()=>void read(notice)),...(referencePending?[btn('Reintentar misma solicitud',()=>void saveReference())]:[]),btn('Volver a movimientos',back));
        }finally{reading=false;}
      }
      async function saveReference(){
        if(!current()||busy||reading||!referencePending)return;
        const request=referencePending;busy=true;content.replaceChildren(el('p','Registrando referencia privada…','inv-muted'));
        let result;
        try{result=await (request.action?api.changeResponsivaReference(request):api.registerResponsivaReference(request));}catch(_){result={status:'unknown'};}
        busy=false;if(!current())return;
        if(result?.status==='rejected'){referencePending=null;void read('Registro no aceptado. Revisa el estado antes de continuar.');return;}
        if(result?.status==='saved'&&result.resultId===request.requestId){void read();return;}
        void read('Resultado sin confirmar. No crees otra solicitud hasta verificar el registro.');
      }
      await read();
    }
    async function save(){
      if(!actions.valid()||busy||!pending)return;
      const token=++seq,request=pending;busy=true;content.replaceChildren(el('p','Registrando preparación…','inv-muted'));
      let result;
      try{result=await api.createResponsivaDraft(request);}catch(_){result={status:'unknown'};}
      busy=false;if(!actions.valid()||token!==seq)return;
      if(result?.status==='saved'&&result.resultId===request.requestId||result?.status==='rejected'){
        pending=null;void load(result.status==='rejected'?'La solicitud no fue aceptada. Revisa el estado actual antes de preparar otra.':null);return;
      }
      content.replaceChildren(el('p','Resultado sin verificar. Consulta el movimiento o reintenta exactamente la misma solicitud.','inv-status'),
        el('p','Solicitud: '+request.requestId,'inv-muted'),btn('Consultar',()=>load()),btn('Reintentar',save));
    }
    content.append(btn('Consultar responsivas',()=>load()));panel.append(content);
  }
  const inventoryTaskStatus=Object.freeze({todo:'Por hacer',doing:'En progreso',review:'En revisión',done:'Completada'});
  function normalizeAssetTaskHistory(data,assetId,offset){
    const id=v=>typeof v==='string'&&uuid.test(v);
    if(!id(assetId)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0||
      !data||data.asset_id!==assetId||data.offset!==offset||!Array.isArray(data.rows)||data.rows.length>25||
      typeof data.more!=='boolean'||data.more&&data.rows.length!==25)throw new Error('Historial de tareas inválido');
    const links=new Set(),active=new Set();let previous=null;
    for(const r of data.rows){
      if(!r||r.asset_id!==assetId||![r.link_id,r.task_id,r.linked_by].every(id)||links.has(r.link_id)||
        typeof r.title!=='string'||r.title.length<1||r.title.length>400||!Object.hasOwn(inventoryTaskStatus,r.status))
        throw new Error('Vínculo de tarea inválido');
      const time=custodyTime(r.linked_at);
      if(previous&&(time>previous.time||time===previous.time&&r.link_id>=previous.id))throw new Error('Orden de historial inválido');
      if(r.unlinked_at===null){
        if(r.unlinked_by!==null||r.unlink_request_id!==null||active.has(r.task_id))throw new Error('Vínculo vigente inválido');
        active.add(r.task_id);
      }else if(!id(r.unlinked_by)||!id(r.unlink_request_id)||custodyTime(r.unlinked_at)<time)
        throw new Error('Cierre de vínculo inválido');
      links.add(r.link_id);previous={id:r.link_id,time};
    }
    return data;
  }
  function normalizeTaskCandidates(data,assetId,after){
    const id=v=>typeof v==='string'&&uuid.test(v);
    if(!id(assetId)||(after!==null&&!id(after))||!data||data.asset_id!==assetId||data.after!==after||
      !Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||data.more&&data.rows.length!==25)
      throw new Error('Tareas candidatas inválidas');
    let previous=after;
    for(const r of data.rows){
      if(!r||!id(r.id)||previous!==null&&r.id<=previous||typeof r.title!=='string'||r.title.length<1||r.title.length>400||
        !Object.hasOwn(inventoryTaskStatus,r.status))throw new Error('Tarea candidata inválida');
      previous=r.id;
    }
    return data;
  }
  function buildTaskLinkRequest(assetId,action,page,rowId,requestId,confirmed){
    const id=v=>typeof v==='string'&&uuid.test(v);
    if(!id(rowId)||!id(requestId)||confirmed!==true||!['link','unlink'].includes(action))throw new Error('Vinculación inválida');
    const row=action==='link'?normalizeTaskCandidates(page,assetId,page?.after).rows.find(r=>r.id===rowId)
      :normalizeAssetTaskHistory(page,assetId,page?.offset).rows.find(r=>r.link_id===rowId&&r.unlinked_at===null);
    if(!row)throw new Error('Vínculo no verificable');
    return Object.freeze({requestId,assetId,taskId:action==='link'?row.id:row.task_id,action,linkId:action==='link'?null:row.link_id});
  }
  function normalizeTaskAssetHistory(data,taskId,offset){
    const id=v=>typeof v==='string'&&uuid.test(v),optional=(v,max)=>v===null||typeof v==='string'&&v.length>0&&v.length<=max;
    if(!id(taskId)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0||
      !data||data.task_id!==taskId||data.offset!==offset||!Array.isArray(data.rows)||data.rows.length>25||
      typeof data.more!=='boolean'||data.more&&data.rows.length!==25)throw new Error('Historial de activos inválido');
    const links=new Set(),active=new Set();let previous=null;
    for(const r of data.rows){
      if(!r||Object.keys(r).length!==11||r.task_id!==taskId||![r.link_id,r.asset_id].every(id)||links.has(r.link_id)||
        typeof r.category_code!=='string'||!/^[a-z][a-z0-9_]{1,39}$/.test(r.category_code)||
        typeof r.category_label!=='string'||r.category_label.length<1||r.category_label.length>160||
        !optional(r.brand,240)||!optional(r.model,320)||!optional(r.asset_tag,240)||!Object.hasOwn(states,r.operational_state))
        throw new Error('Activo vinculado inválido');
      const time=custodyTime(r.linked_at);
      if(previous&&(time>previous.time||time===previous.time&&r.link_id>=previous.id))throw new Error('Orden de historial inválido');
      if(r.unlinked_at===null){
        if(active.has(r.asset_id))throw new Error('Activo vigente repetido');
        active.add(r.asset_id);
      }else if(custodyTime(r.unlinked_at)<time)throw new Error('Cierre de vínculo inválido');
      links.add(r.link_id);previous={id:r.link_id,time};
    }
    return data;
  }
  function taskNavigationAssetId(data,taskId,offset,linkId,assetId){
    const page=normalizeTaskAssetHistory(data,taskId,offset);
    if(!page.rows.some(r=>r.link_id===linkId&&r.asset_id===assetId))throw new Error('Vínculo no verificable');
    return assetId;
  }
  function mountTaskAssetPanel(host,api,taskId,actions){
    if(!host||!host.ownerDocument||!api||typeof taskId!=='string'||!uuid.test(taskId)||
      typeof actions?.valid!=='function'||typeof actions?.openAsset!=='function')throw new Error('Consulta no disponible');
    const doc=host.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost btn-sm');n.type='button';n.addEventListener('click',fn);return n;};
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    let alive=true,seq=0,offset=0,requested=false,unsubscribe=null;
    const valid=token=>alive&&token===seq&&actions.valid();
    function destroy(){
      if(!alive)return;alive=false;seq++;if(unsubscribe)unsubscribe();host.replaceChildren();
    }
    async function load(notice=null){
      if(!alive||!actions.valid())return;
      requested=true;const token=++seq;content.replaceChildren(el('p','Consultando activos vinculados…','inv-muted'));
      try{
        const page=normalizeTaskAssetHistory(await api.taskAssetHistory(taskId,offset),taskId,offset);
        if(!valid(token))return;
        const view=el('div',null,'inv-dashboard-content');
        if(notice)view.append(el('p',notice,'inv-status'));
        if(!page.rows.length)view.append(el('p','No hay vínculos visibles en esta página.','inv-muted'));
        for(const r of page.rows){
          const item=el('div',null,'inv-panel');
          item.append(el('strong',[r.brand,r.model].filter(Boolean).join(' ')||r.category_label),
            el('p',r.category_label+' · Folio: '+(r.asset_tag||'Sin folio')+' · '+states[r.operational_state],'inv-muted'),
            el('p',r.unlinked_at?'Vínculo cerrado':'Vínculo vigente'),el('p','Vinculado: '+new Date(r.linked_at).toLocaleString('es-MX'),'inv-muted'));
          if(r.unlinked_at)item.append(el('p','Desvinculado: '+new Date(r.unlinked_at).toLocaleString('es-MX'),'inv-muted'));
          item.append(btn('Abrir ficha del activo',()=>void open(page,r)));view.append(item);
        }
        const controls=el('div',null,'inv-controls');
        if(offset>0)controls.append(btn('Anterior',()=>{offset-=25;void load();}));
        if(page.more&&offset<100000)controls.append(btn('Siguiente',()=>{offset+=25;void load();}));
        controls.append(btn('Actualizar',()=>void load()));view.append(controls);content.replaceChildren(view);
      }catch(_){if(valid(token))content.replaceChildren(el('p','No se pudo verificar el acceso a los activos relacionados.','inv-status'),btn('Reintentar',()=>void load()));}
    }
    async function open(page,row){
      if(!alive||!actions.valid())return;
      const token=++seq;content.replaceChildren(el('p','Verificando vínculo antes de abrir…','inv-muted'));
      try{
        const id=taskNavigationAssetId(await api.taskAssetHistory(taskId,page.offset),taskId,page.offset,row.link_id,row.asset_id);
        if(valid(token))actions.openAsset(id);
      }catch(_){if(valid(token))void load('El vínculo cambió o no pudo verificarse. Consulta de nuevo.');}
    }
    try{
      unsubscribe=api.onInvalidated(()=>{destroy();host.textContent='La sesión cambió. Vuelve a iniciar sesión.';});
      host.classList.add('inventory-workspace','inventory-import-view');host.replaceChildren(el('p','Activos relacionados con esta tarea. El cierre de un vínculo o de la tarea no certifica una reparación.','inv-muted'),content);
      content.append(btn('Consultar activos relacionados',()=>void load()));
      return Object.freeze({destroy,refresh(){if(requested&&alive)void load();}});
    }catch(e){destroy();throw e;}
  }
  const maintenanceKinds=Object.freeze({preventive:'Preventivo',corrective:'Correctivo',diagnostic:'Diagnóstico'});
  const maintenanceOutcomes=Object.freeze({work_completed:'Trabajo realizado',no_fault_found:'Sin falla identificada',not_resolved:'No resuelto',cancelled:'Cancelado'});
  function normalizeMaintenanceHistory(data,scope,offset){
    const id=v=>typeof v==='string'&&uuid.test(v);
    if(!scope||![scope.assetId,scope.taskId,scope.linkId].every(id)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0||
      !data||data.asset_id!==scope.assetId||data.task_id!==scope.taskId||data.link_id!==scope.linkId||data.offset!==offset||
      !Object.hasOwn(states,data.asset_state)||!Object.hasOwn(inventoryTaskStatus,data.task_status)||
      typeof data.link_active!=='boolean'||typeof data.can_start!=='boolean'||
      (data.open_cycle_id!==null&&!id(data.open_cycle_id))||
      (data.can_start&&(!data.link_active||data.open_cycle_id!==null||['retired','lost'].includes(data.asset_state)||data.task_status==='done'))||
      !Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||data.more&&data.rows.length!==25)
      throw new Error('Historial de mantenimiento inválido');
    const cycles=new Set();let previous=null;
    for(const r of data.rows){
      if(!r||Object.keys(r).length!==9||r.link_id!==scope.linkId||![r.cycle_id,r.started_by].every(id)||cycles.has(r.cycle_id)||
        !Object.hasOwn(maintenanceKinds,r.kind))throw new Error('Registro de mantenimiento inválido');
      const time=custodyTime(r.started_at);
      if(previous&&(time>previous.time||time===previous.time&&r.cycle_id>=previous.id))throw new Error('Orden de historial inválido');
      if(r.closed_at===null){
        if(r.cycle_id!==data.open_cycle_id||r.close_request_id!==null||r.outcome!==null||r.closed_by!==null)
          throw new Error('Registro abierto inválido');
      }else if(r.cycle_id===data.open_cycle_id||!id(r.close_request_id)||!id(r.closed_by)||
        !Object.hasOwn(maintenanceOutcomes,r.outcome)||custodyTime(r.closed_at)<time)throw new Error('Cierre de mantenimiento inválido');
      cycles.add(r.cycle_id);previous={id:r.cycle_id,time};
    }
    return data;
  }
  function buildMaintenanceRequest(data,scope,action,cycleId,kind,outcome,requestId,confirmed){
    const page=normalizeMaintenanceHistory(data,scope,data?.offset),id=v=>typeof v==='string'&&uuid.test(v);
    if(!id(requestId)||confirmed!==true||!['start','close'].includes(action)||
      (action==='start'?(!page.can_start||cycleId!==null||!Object.hasOwn(maintenanceKinds,kind)||outcome!==null):
        (!id(cycleId)||cycleId!==page.open_cycle_id||!page.rows.some(r=>r.cycle_id===cycleId&&r.closed_at===null)||
          kind!==null||!Object.hasOwn(maintenanceOutcomes,outcome))))throw new Error('Solicitud de mantenimiento inválida');
    return Object.freeze({requestId,assetId:scope.assetId,taskId:scope.taskId,linkId:scope.linkId,action,cycleId,kind,outcome,confirmed:true});
  }
  function mountMaintenancePanel(host,api,scope,manage,actions){
    const doc=host.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost btn-sm');n.type='button';n.addEventListener('click',fn);return n;};
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    let seq=0,busy=false,pending=null,offset=0;
    const valid=token=>actions.valid()&&token===seq;
    const noticeNode=notice=>el('p',notice,'inv-status');
    function makeForm(page,action,cycleId){
      const form=el('div',null,'inv-panel'),label=el('label',action==='start'?'Tipo de mantenimiento':'Resultado registrado');
      const select=el('select'),choices=action==='start'?maintenanceKinds:maintenanceOutcomes;
      for(const [value,text] of [['','Seleccionar'],...Object.entries(choices)]){const option=el('option',text);option.value=value;select.append(option);}
      label.append(select);const confirm=el('input');confirm.type='checkbox';
      const confirmLabel=el('label');
      confirmLabel.append(confirm,doc.createTextNode(action==='start'
        ?' Confirmo el inicio real del trabajo en este equipo y tarea.'
        :' Confirmo el resultado observado; no cambia el estado físico del equipo ni el estado de la tarea.'));
      const submit=btn(action==='start'?'Registrar inicio':'Registrar cierre',()=>{
        if(!actions.valid()||busy||pending||!manage)return;
        try{
          pending=buildMaintenanceRequest(page,scope,action,cycleId,action==='start'?select.value:null,
            action==='close'?select.value:null,globalThis.crypto.randomUUID(),confirm.checked);
          void save();
        }catch(_){form.append(noticeNode('Selecciona un valor y confirma la operación.'));}
      });
      const update=()=>{submit.disabled=!confirm.checked||!select.value;};
      submit.disabled=true;select.addEventListener('change',()=>{confirm.checked=false;update();});confirm.addEventListener('change',update);
      form.append(label,confirmLabel,submit);return form;
    }
    async function load(notice=null){
      if(!actions.valid()||busy)return;
      const token=++seq;content.replaceChildren(el('p','Consultando mantenimiento…','inv-muted'));
      try{
        const page=normalizeMaintenanceHistory(await api.maintenanceHistory(scope,offset),scope,offset);
        if(!valid(token))return;
        if(pending&&page.rows.some(r=>pending.action==='start'?r.cycle_id===pending.requestId&&r.kind===pending.kind:
          r.cycle_id===pending.cycleId&&r.close_request_id===pending.requestId&&r.outcome===pending.outcome)){
          pending=null;notice='Operación confirmada en el historial.';
        }
        const view=el('div',null,'inv-dashboard-content');
        if(notice)view.append(noticeNode(notice));
        view.append(el('p','Un cierre no certifica reparación ni cambia el estado físico, la custodia o la tarea.','inv-muted'));
        view.append(el('p','Estado físico actual: '+states[page.asset_state]+' · Tarea: '+inventoryTaskStatus[page.task_status]+
          ' · '+(page.link_active?'Vínculo vigente':'Vínculo cerrado'),'inv-muted'));
        if(!page.rows.length)view.append(el('p','Sin registros de mantenimiento visibles en esta página.','inv-muted'));
        for(const r of page.rows){
          const item=el('div',null,'inv-panel');item.append(el('strong',maintenanceKinds[r.kind]),
            el('p','Inicio: '+new Date(r.started_at).toLocaleString('es-MX')+' · Actor: '+r.started_by,'inv-muted'));
          if(r.closed_at)item.append(el('p','Resultado: '+maintenanceOutcomes[r.outcome]),
            el('p','Cierre: '+new Date(r.closed_at).toLocaleString('es-MX')+' · Actor: '+r.closed_by,'inv-muted'));
          else{
            item.append(el('p','Trabajo abierto'));
            if(manage&&!pending)item.append(makeForm(page,'close',r.cycle_id));
          }
          view.append(item);
        }
        if(manage&&!pending&&page.can_start&&offset===0)view.append(makeForm(page,'start',null));
        if(pending)view.append(noticeNode('Resultado sin verificar. Reintenta exactamente esta solicitud: '+pending.requestId),btn('Reintentar operación',()=>void save()));
        const controls=el('div',null,'inv-controls');
        if(offset>0)controls.append(btn('Anterior',()=>{offset-=25;void load();}));
        if(page.more&&offset<100000)controls.append(btn('Siguiente',()=>{offset+=25;void load();}));
        controls.append(btn('Actualizar',()=>void load()));view.append(controls);content.replaceChildren(view);
      }catch(_){
        if(valid(token))content.replaceChildren(noticeNode('No se pudo verificar el historial de mantenimiento.'),btn('Reintentar consulta',()=>void load(notice)),
          ...(pending?[btn('Reintentar operación',()=>void save())]:[]));
      }
    }
    async function save(){
      if(!actions.valid()||busy||!pending||!manage)return;
      const token=++seq,request=pending;busy=true;content.replaceChildren(el('p','Registrando mantenimiento…','inv-muted'));
      let result;try{result=await api.changeMaintenance(request);}catch(_){result={status:'unknown'};}
      busy=false;if(!valid(token))return;
      if(result?.status==='saved'&&result.resultId===(request.action==='start'?request.requestId:request.cycleId)){
        pending=null;offset=0;void load('Operación registrada.');return;
      }
      if(result?.status==='rejected'){pending=null;offset=0;void load('Operación no aceptada. Consulta el estado actual.');return;}
      void load('Resultado sin confirmar; no inicies otra operación antes de verificarlo.');
    }
    host.append(content);
    content.append(btn('Consultar mantenimiento',()=>void load()));
  }
  function mountAssetTaskLinks(panel,api,assetId,manage,retired,actions){
    const doc=panel.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    let seq=0,busy=false,pending=null,offset=0,query='',cursors=[null];
    const valid=token=>actions.valid()&&token===seq;
    const noticeNode=notice=>el('p',notice,'inv-status');
    function confirm(page,row,action){
      if(!actions.valid()||busy||pending||!manage)return;
      ++seq;
      const view=el('div',null,'inv-panel'),check=el('input');check.type='checkbox';
      const label=el('label');label.append(check,doc.createTextNode(action==='link'?' Confirmo que esta tarea corresponde al equipo seleccionado.':' Confirmo cerrar este vínculo; la tarea y el historial se conservarán.'));
      const submit=btn(action==='link'?'Confirmar vínculo':'Confirmar desvinculación',()=>{
        if(!actions.valid()||busy||pending)return;
        try{pending=buildTaskLinkRequest(assetId,action,page,action==='link'?row.id:row.link_id,globalThis.crypto.randomUUID(),check.checked);void save();}
        catch(_){view.append(noticeNode('Confirma la operación antes de continuar.'));}
      });
      submit.disabled=true;check.addEventListener('change',()=>{submit.disabled=!check.checked;});
      view.append(el('strong',row.title),el('p',inventoryTaskStatus[row.status],'inv-muted'),label,submit,
        btn('Cancelar',()=>action==='link'?void candidates():void history()));
      content.replaceChildren(view);
    }
    async function history(notice=null){
      if(!actions.valid()||busy)return;
      const token=++seq;content.replaceChildren(el('p','Consultando tareas vinculadas…','inv-muted'));
      try{
        const page=normalizeAssetTaskHistory(await api.assetTaskHistory(assetId,offset),assetId,offset);
        if(!valid(token))return;
        if(pending&&page.rows.some(r=>r.task_id===pending.taskId&&(pending.action==='link'?r.link_id===pending.requestId:
          r.link_id===pending.linkId&&r.unlink_request_id===pending.requestId))){
          pending=null;notice='Operación confirmada en el historial.';
        }
        const view=el('div',null,'inv-dashboard-content');
        if(notice)view.append(noticeNode(notice));
        if(!page.rows.length)view.append(el('p','No hay vínculos visibles en esta página.','inv-muted'));
        for(const r of page.rows){
          const item=el('div',null,'inv-panel');item.append(el('strong',r.title),el('p',inventoryTaskStatus[r.status]+' · '+(r.unlinked_at?'Vínculo cerrado':'Vínculo vigente'),'inv-muted'),
            el('p','Tarea: '+r.task_id,'inv-muted'),el('p','Vinculada: '+new Date(r.linked_at).toLocaleString('es-MX')+' · Actor: '+r.linked_by,'inv-muted'));
          if(r.unlinked_at)item.append(el('p','Desvinculada: '+new Date(r.unlinked_at).toLocaleString('es-MX')+' · Actor: '+r.unlinked_by,'inv-muted'));
          else if(manage&&!pending)item.append(btn('Desvincular tarea',()=>confirm(page,r,'unlink')));
          if(!pending&&typeof actions.openTask==='function')item.append(btn('Abrir tarea',()=>void openTask(page,r)));
          const work=el('div',null,'inv-dashboard-content');
          mountMaintenancePanel(work,api,Object.freeze({assetId,taskId:r.task_id,linkId:r.link_id}),manage,{valid:()=>valid(token)});
          item.append(work);
          view.append(item);
        }
        const controls=el('div',null,'inv-controls');
        if(offset>0)controls.append(btn('Anterior',()=>{offset-=25;void history();}));
        if(page.more&&offset<100000)controls.append(btn('Siguiente',()=>{offset+=25;void history();}));
        controls.append(btn('Actualizar',()=>void history()));
        if(manage&&!retired&&!pending)controls.append(btn('Vincular tarea existente',()=>{query='';cursors=[null];void candidates();}));
        if(pending)view.append(noticeNode('Resultado sin verificar. Conserva esta solicitud y reintenta exactamente la misma: '+pending.requestId),btn('Reintentar solicitud',()=>void save()));
        view.append(controls);content.replaceChildren(view);
      }catch(_){
        if(valid(token))content.replaceChildren(noticeNode('No se pudo verificar el historial.'),btn('Reintentar consulta',()=>void history(notice)),
          ...(pending?[btn('Reintentar solicitud',()=>void save())]:[]));
      }
    }
    async function openTask(page,row){
      if(!actions.valid()||busy||pending||typeof actions.openTask!=='function')return;
      const token=++seq;content.replaceChildren(el('p','Verificando tarea antes de abrir…','inv-muted'));
      try{
        const current=normalizeAssetTaskHistory(await api.assetTaskHistory(assetId,page.offset),assetId,page.offset);
        if(!valid(token))return;
        if(!current.rows.some(r=>r.link_id===row.link_id&&r.task_id===row.task_id))throw new Error('Vínculo no verificable');
        actions.openTask(row.task_id);
      }catch(_){if(valid(token))void history('El vínculo cambió o no pudo verificarse. Consulta de nuevo.');}
    }
    async function candidates(){
      if(!actions.valid()||!manage||retired||busy||pending)return;
      const token=++seq,after=cursors.at(-1);content.replaceChildren(el('p','Consultando tareas de IT…','inv-muted'));
      try{
        const page=normalizeTaskCandidates(await api.taskCandidates(assetId,query,after),assetId,after);
        if(!valid(token))return;
        const view=el('div',null,'inv-dashboard-content'),label=el('label','Buscar título o identificador de tarea'),input=el('input');
        input.type='text';input.maxLength=120;input.autocomplete='off';input.value=query;label.append(input);
        view.append(label,btn('Buscar',()=>{query=input.value.trim();cursors=[null];void candidates();}));
        if(!page.rows.length)view.append(el('p','No hay tareas de IT visibles disponibles con ese filtro.','inv-muted'));
        for(const r of page.rows){
          const item=el('div',null,'inv-panel');item.append(el('strong',r.title),el('p',inventoryTaskStatus[r.status]+' · '+r.id,'inv-muted'),
            btn('Seleccionar',()=>confirm(page,r,'link')));view.append(item);
        }
        const controls=el('div',null,'inv-controls');
        if(cursors.length>1)controls.append(btn('Anterior',()=>{cursors.pop();void candidates();}));
        if(page.more)controls.append(btn('Siguiente',()=>{cursors.push(page.rows.at(-1).id);void candidates();}));
        controls.append(btn('Volver al historial',()=>void history()));view.append(controls);content.replaceChildren(view);
      }catch(_){if(valid(token))content.replaceChildren(noticeNode('No se pudieron verificar las tareas candidatas.'),
        btn('Reintentar',()=>void candidates()),btn('Volver al historial',()=>void history()));}
    }
    async function save(){
      if(!actions.valid()||busy||!pending||!manage)return;
      const token=++seq,request=pending;busy=true;content.replaceChildren(el('p','Registrando vínculo de mantenimiento…','inv-muted'));
      let result;try{result=await api.changeTaskLink(request);}catch(_){result={status:'unknown'};}
      busy=false;if(!valid(token))return;
      if(result?.status==='saved'&&result.resultId===(request.action==='link'?request.requestId:request.linkId)){
        pending=null;offset=0;void history('Operación registrada.');return;
      }
      if(result?.status==='rejected'){pending=null;offset=0;void history('La operación no fue aceptada; consulta el estado actual.');return;}
      void history('Resultado sin confirmar; no inicies otra operación hasta verificarlo.');
    }
    panel.append(el('p','Se muestran tareas de IT actualmente visibles para tu sesión. El vínculo no cambia la tarea, su estado, responsable ni el estado del equipo.','inv-muted'));
    content.append(btn('Consultar tareas vinculadas',()=>void history()));panel.append(content);
  }
  function mountCatalog(host,api,manage,options={}){
    const doc=host.ownerDocument;
    const initial=options.assetFilter?decodeAssetFilter(options.assetFilter.kind,options.assetFilter.value):decodeAssetFilterFromHash(doc.defaultView?.location?.hash);
    let alive=true,seq=0,filters={query:'',category:initial?.kind==='categoria'?initial.value:'',state:initial?.kind==='estado'?initial.value:'',sort:'equipo',locationId:null,unlocated:false},cursors=[null],page=null;
    const root=doc.createElement('section');root.className='inventory-import-view';host.append(root);
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const form=el('form',null,'inv-panel'),controls=el('div',null,'inv-controls');
    const field=(label,node)=>{const wrap=el('label',label);wrap.append(node);controls.append(wrap);return node;};
    const query=field('Buscar equipo',el('input'));query.type='search';query.maxLength=180;query.placeholder='Serie, folio, teléfono, IMEI, ICCID o modelo';query.autocomplete='off';
    const category=field('Categoría',el('select')),state=field('Estado o disponibilidad',el('select')),order=field('Ordenar por',el('select'));
    function fillOptions(node,items,value){node.replaceChildren();for(const [key,label] of items){const o=el('option',label);o.value=key;node.append(o);}node.value=value;}
    fillOptions(category,[['','Todas'],...(filters.category?[[filters.category,'Categoría seleccionada']]:[])],filters.category);
    fillOptions(state,[['','Todos'],...Object.entries(assetListStates)],filters.state);
    fillOptions(order,[['equipo','Categoría y equipo'],['folio','Folio'],['serie','Serie'],['estado','Estado físico']],filters.sort);
    controls.append(btn('Limpiar filtros',()=>{
      live.cancel();
      if(initial&&typeof options.openCatalog==='function'){options.openCatalog();return;}
      query.value='';category.value='';state.value='';live.search();
    }));
    form.append(controls);
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    const catalogHeading=catalogHeader(el,'Catálogo de activos','Busca por serie, folio, modelo, IMEI, ICCID, teléfono o número de parte.',btn('Registrar activo',()=>void editor(null)));
    root.append(catalogHeading,form,content);
    const live=catalogSearch(form,query,[category,state,order],()=>{
      filters={query:query.value.trim(),category:category.value,state:state.value,sort:order.value,locationId:null,unlocated:false};cursors=[null];
    },()=>{seq++;busy();},load);
    const busy=()=>{content.replaceChildren(el('p','Consultando…','inv-panel'));};
    async function load(){
      if(!alive)return;const token=++seq;form.hidden=false;catalogHeading.hidden=false;busy();
      try{
        const data=normalizeAssetPage(await api.assetPage({...filters,cursor:cursors[cursors.length-1]}),filters);
        if(!alive||token!==seq)return;page=data;
        const choices=[['','Todas'],...data.categories.map(c=>[c.code,c.label])];
        if(filters.category&&!choices.some(([code])=>code===filters.category))choices.push([filters.category,'Categoría no disponible']);
        fillOptions(category,choices,filters.category);
        renderList();
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo consultar el catálogo.','inv-status'),btn('Reintentar',load));}
    }
    function renderList(){
      const wrap=el('div',null,'inv-table-wrap'),table=el('table',null,'inv-table'),thead=el('thead'),hr=el('tr');
      for(const label of ['Equipo','Categoría','Serie / folio','Estado físico','Ficha']){const h=el('th',label);h.scope='col';hr.append(h);}thead.append(hr);table.append(thead);
      const body=el('tbody');
      for(const a of page.rows){
        const tr=el('tr'),identity=el('td'),action=el('td');
        identity.append(el('div',a.serial_number||'Sin serie'),el('div',a.asset_tag||'Sin folio','inv-muted'));
        const numbers=visiblePhoneNumbers(a.phone_numbers);
        if(numbers.length)identity.append(el('div','Tel. '+numbers.join(' · '),'inv-muted'));
        action.append(btn('Ver ficha',()=>void detail(a.id)));
        tr.append(el('td',nameOf(a)),el('td',a.category_label),identity,el('td',states[a.operational_state]),action);body.append(tr);
      }
      if(!page.rows.length){const tr=el('tr'),td=el('td','No hay activos con estos filtros.');td.colSpan=5;tr.append(td);body.append(tr);}
      table.append(body);wrap.append(table);
      const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>{cursors.pop();void load();}),next=btn('Siguiente',()=>{if(typeof page.next_cursor==='string'){cursors.push(page.next_cursor);void load();}});
      prev.disabled=cursors.length===1;next.disabled=!page.more||typeof page.next_cursor!=='string';
      nav.append(prev,el('span','Página '+cursors.length),next);
      content.replaceChildren(wrap,nav);
    }
    function movement(data,choice){
      if(!alive)return;const token=++seq;form.hidden=true;
      try{mountAssignmentEditor(content,api,data,{valid:()=>alive&&token===seq,open:()=>void detail(data.asset.id)},choice);}
      catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo preparar el movimiento.','inv-status'),btn('Volver a la ficha',()=>void detail(data.asset.id)));}
    }
    function identifierEditor(data){
      if(!alive)return;const token=++seq;form.hidden=true;
      try{mountIdentifierEditor(content,api,data,{valid:()=>alive&&token===seq,open:()=>void detail(data.asset.id)});}
      catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo preparar el editor de identificadores.','inv-status'),btn('Volver a la ficha',()=>void detail(data.asset.id)));}
    }
    function linkEditor(data,linkId){
      if(!alive)return;const token=++seq;form.hidden=true;
      try{mountLinkEditor(content,api,data,linkId,{valid:()=>alive&&token===seq,open:()=>void detail(data.asset.id)});}
      catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo preparar el vínculo.','inv-status'),btn('Volver a la ficha',()=>void detail(data.asset.id)));}
    }
    async function editor(original){
      if(!alive)return;
      const token=++seq;live.cancel();form.hidden=true;catalogHeading.hidden=true;busy();
      try{
        const categories=original?[]:normalizeDashboard(await api.dashboard()).categories.filter(c=>c.active);
        if(!alive||token!==seq)return;
        if(!original&&!categories.length)throw new Error('Sin categorías activas');
        mountRecordEditor(content,api,'asset',original,categories,{
          valid:()=>alive&&token===seq,cancel:()=>original?void detail(original.id):void load(),open:id=>void detail(id)
        });
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo preparar el formulario.','inv-status'),btn('Volver',()=>original?void detail(original.id):void load()));}
    }
    function section(title,parent=content,extra=''){const panel=el('div',null,'inv-panel'+(extra?' '+extra:''));panel.append(el('h3',title));parent.append(panel);return panel;}
    function date(value){if(!value)return '—';const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('es-MX'):'—';}
    async function groupTransferEditor(data){
      if(!alive||!groupTransferEligible(data,manage))return;
      const token=++seq,a=data.asset;form.hidden=true;busy();
      try{
        const [raw,locations]=await Promise.all([api.groupTransferPreview(a.id),api.activeLocations()]);
        if(!alive||token!==seq)return;
        const group=normalizeGroupPreview(raw,a.id),origin=group.from_name+' · '+group.from_id;
        locationOptions(locations,null);
        const choices=locations.filter(l=>l.id!==group.from_id).map(l=>[l.id,l.name+' · '+l.id]);
        const memberText=m=>(m.asset_id===a.id?'Principal: ':'Accesorio: ')+m.category_label+' · '+[m.brand,m.model].filter(Boolean).join(' ')+
          ' · Serie '+(m.serial_number||'sin serie')+' · Folio '+(m.asset_tag||'sin folio')+' · UUID '+m.asset_id+' · Rev. '+m.revision+
          (m.link_id?' · Vínculo '+m.link_id:'');
        mountStockRequest(content,'Traslado coordinado de equipos',
          group.members.length+' equipos con el mismo origen registrado: '+origin+'. No cambia vínculos, custodia, stock ni estado físico.',
          (fields,el)=>{
            const list=el('ul',null,'inv-record-fields');
            for(const m of group.members)list.append(el('li',memberText(m)));
            const destinationLabel=el('label','Destino registrado'),destination=el('select');
            for(const [value,label] of [['','Selecciona el destino'],...choices]){const o=el('option',label);o.value=value;destination.append(o);}
            destination.required=true;destinationLabel.append(destination);
            const confirm=el('label',' Verifiqué físicamente todos los equipos, vínculos, origen y destino; ninguno tiene custodia vigente.');
            const check=el('input');check.type='checkbox';check.required=true;confirm.prepend(check);
            fields.append(list,destinationLabel,confirm);
            return ()=>{
              const request=buildGroupTransfer(group,a.id,locations,destination.value,check.checked,globalThis.crypto.randomUUID());
              return {request,summary:'Traslado de '+group.members.length+' equipos · '+origin+' → '+locations.find(l=>l.id===request.to).name+' · '+request.to+
                '. Se conservarán todos los vínculos. Revisa la lista completa antes de confirmar.'};
            };
          },request=>api.transferGroup(request),{valid:()=>alive&&token===seq,cancel:()=>void detail(a.id),open:()=>void detail(a.id),
            staleId:a.id,finishLabel:'Volver a la ficha',successMessage:'Traslado coordinado confirmado. Cada equipo conserva su historial y sus vínculos.',
            rejectMessage:'Traslado rechazado. Consulta de nuevo la ficha y verifica origen, destino, estado, vínculos y custodia.'});
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo verificar el conjunto. Todos los equipos deben tener el mismo origen activo, vínculos directos y ninguna custodia vigente.','inv-status'),btn('Volver a la ficha',()=>void detail(a.id)),btn('Reintentar',()=>void groupTransferEditor(data)));}
    }
    async function transferEditor(data){
      if(!alive||!transferEligible(data))return;
      const token=++seq,a=data.asset;form.hidden=true;busy();
      try{
        const locations=await api.activeLocations();
        if(!alive||token!==seq)return;
        locationOptions(locations,null); // Verify active, complete, unique UUIDs before displaying choices.
        const choices=locations.filter(l=>l.id!==a.location_id).map(l=>[l.id,l.name+' · '+l.id]);
        const origin=a.location_id===null?'Sin ubicación registrada':a.location_name+' · '+a.location_id;
        mountStockRequest(content,'Registrar cambio de ubicación',
          nameOf(a)+' · Serie '+(a.serial_number||'sin serie')+' · Folio '+(a.asset_tag||'sin folio')+' · UUID '+a.id+' · Revisión '+a.revision+'. Origen: '+origin+
          '. Solo cambia la ubicación registrada; no mueve stock ni modifica custodia, vínculos o estado físico.',
          (fields,el)=>{
            const reasonLabel=el('label','Motivo'),reason=el('select');
            for(const [value,label] of [['','Selecciona el motivo'],...Object.entries(transferReasons).filter(([value])=>value==='correction'||(a.location_id===null?value==='register':value==='relocation'))]){
              const o=el('option',label);o.value=value;reason.append(o);
            }
            reason.required=true;reasonLabel.append(reason);
            const destinationLabel=el('label','Destino registrado'),destination=el('select');
            for(const [value,label] of [['','Selecciona el destino'],...(a.location_id!==null?[['unlocated','Sin ubicación registrada (solo corrección)']]:[]),...choices]){
              const o=el('option',label);o.value=value;destination.append(o);
            }
            destination.required=true;destinationLabel.append(destination);
            const confirmation=el('label',' Verifiqué el equipo, su ubicación, el destino y el motivo; no hay custodia ni vínculos vigentes.');
            const check=el('input');check.type='checkbox';check.required=true;confirmation.prepend(check);
            fields.append(reasonLabel,destinationLabel,confirmation);
            return ()=>{
              const to=destination.value==='unlocated'?null:destination.value;
              const request=buildTransferRequest(data,locations,to,reason.value,check.checked,globalThis.crypto.randomUUID());
              const target=to===null?'Sin ubicación registrada':locations.find(l=>l.id===to).name+' · '+to;
              return {request,summary:transferReasons[request.reason]+' · Origen: '+origin+' · Destino: '+target+' · UUID '+a.id+' · Revisión '+request.expected+'. No se modifica la custodia.'};
            };
          },request=>api.transferAsset(request),{valid:()=>alive&&token===seq,cancel:()=>void detail(a.id),open:()=>void detail(a.id),
            finishLabel:'Ver ficha del activo',staleId:a.id,successMessage:'Cambio de ubicación confirmado. Consulta el historial de la ficha.',
            rejectMessage:'Cambio rechazado. Verifica destino activo, estado y custodia/vínculos; consulta de nuevo la ficha.'});
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo verificar el catálogo de ubicaciones.','inv-status'),btn('Volver a la ficha',()=>void detail(a.id)),btn('Reintentar',()=>void transferEditor(data)));}
    }
    function retirementEditor(data){
      if(!alive||!retirementEligible(data,manage))return;
      const token=++seq,a=data.asset;form.hidden=true;
      mountStockRequest(content,'Registrar baja definitiva',
        nameOf(a)+' · Serie '+(a.serial_number||'sin serie')+' · Folio '+(a.asset_tag||'sin folio')+' · UUID '+a.id+
        ' · Revisión '+a.revision+'. El activo quedará de solo lectura, sin eliminar datos, vínculos anteriores ni asignaciones. No certifica disposición física.',
        (fields,el)=>{
          const reasonLabel=el('label','Motivo de baja'),reason=el('select');
          for(const [value,label] of [['','Selecciona el motivo'],...Object.entries(retirementReasons)]){const o=el('option',label);o.value=value;reason.append(o);}
          reason.required=true;reasonLabel.append(reason);
          const confirmation=el('label',' Verifiqué físicamente el activo, no hay custodia ni vínculos vigentes y cuento con autorización para su baja.');
          const check=el('input');check.type='checkbox';check.required=true;confirmation.prepend(check);
          fields.append(reasonLabel,confirmation);
          return ()=>{
            const request=buildRetirementRequest(data,manage,reason.value,check.checked,globalThis.crypto.randomUUID());
            return {request,summary:'Baja definitiva · '+retirementReasons[request.reason]+' · '+nameOf(a)+' · UUID '+a.id+' · Revisión '+request.expected+'. Se conserva el registro y su historial; no se ofrece reactivación.'};
          };
        },request=>api.retireAsset(request),{valid:()=>alive&&token===seq,cancel:()=>void detail(a.id),open:()=>void detail(a.id),
          finishLabel:'Ver ficha del activo',staleId:a.id,successMessage:'Baja confirmada. El activo y su historial permanecen disponibles para consulta.',
          rejectMessage:'Baja rechazada. Verifica permisos, estado actual, custodia y vínculos; consulta de nuevo la ficha.'});
    }
    function backCatalog(){if(options.assetId&&typeof options.openCatalog==='function')options.openCatalog();else void load();}
    async function detail(id){
      if(!alive||!uuid.test(id))return;const token=++seq;live.cancel();form.hidden=true;catalogHeading.hidden=true;busy();
      try{
        const data=await api.assetDetail(id);
        if(!alive||token!==seq)return;
        if(!data||!data.asset||data.asset.id!==id||!Number.isSafeInteger(data.asset.revision)||data.asset.revision<1||!Object.hasOwn(states,data.asset.operational_state)||
          !['identifiers','custody','links','history'].every(k=>Array.isArray(data[k])))throw new Error('Ficha no disponible');
        const a=data.asset,retirement=normalizeRetirement(data.retirement,a);
        const header=el('div',null,'inv-asset-header'),identity=el('div',null,'inv-asset-identity'),actions=el('div',null,'inv-detail-actions');
        identity.append(btn('Volver al catálogo',backCatalog),el('h2',nameOf(a)),el('p',a.category_label,'inv-muted'));
        const state=el('span',states[a.operational_state],'inv-asset-state');state.dataset.state=a.operational_state;actions.append(state);
        if(a.operational_state!=='retired'){const edit=btn('Editar activo',()=>void editor(a));edit.className='btn btn-primary';actions.append(edit);}
        header.append(identity,actions);content.replaceChildren(header);
        const fields=section(a.category_code==='sim'?'Datos de la SIM':'Datos del equipo',content,'inv-asset-data'),dl=el('dl',null,'inv-asset-facts');
        const isMobile=['scanner','phone','tablet'].includes(a.category_code);
        const facts=[['Serie',a.serial_number],['Folio',a.asset_tag],['Marca',a.brand],['Modelo',a.model],['Número de modelo',a.model_number],['Nombre del equipo',a.device_name],['Revisión',a.revision]];
        if(a.category_code==='sim')facts.splice(3);
        if(a.category_code==='printer')facts.splice(facts.length-1,0,['Dirección IP',a.ip_address]);
        if(isMobile)facts.splice(2,0,['Número telefónico (SIM)',visiblePhoneNumbers(data.phone_numbers).join(' · ')||'Sin número registrado']);
        for(const [label,value] of facts){
          const fact=el('div',null,'inv-asset-fact');fact.append(el('dt',label),el('dd',value??'—'));dl.append(fact);
        }
        fields.append(dl);
        const cards=el('div',null,'inv-asset-cards');content.append(cards);
        if(a.operational_state==='retired'){
          const panel=section('Baja registrada',content,'inv-asset-retirement');
          if(retirement){
            const detail=el('dl',null,'inv-record-fields');
            for(const [label,value] of [['Motivo',retirementReasons[retirement.reason]],['Estado anterior',states[retirement.previous_state]],['Fecha de registro',date(retirement.occurred_at)],['Solicitud',retirement.request_id],['Revisión',retirement.new_revision]])
              detail.append(el('dt',label),el('dd',value));
            panel.append(detail);
          }else panel.append(el('p','Estado retirado sin solicitud de baja documentada por este flujo. No se infieren motivo ni fecha.','inv-muted'));
          panel.append(el('p','Registro de solo lectura. El historial se conserva.','inv-muted'));
        }
        const notesOnly=a.category_code==='computer';
        const ids=section(notesOnly?'Observaciones':'Identificadores y observaciones',cards,'inv-asset-card'),idList=el('dl',null,'inv-record-fields');
        const visibleIds=a.category_code==='sim'
          ?['iccid','chip_code','phone_number','notes'].map(kind=>data.identifiers.find(i=>i?.kind===kind)||{kind,value:'Sin registro'})
          :data.identifiers;
        for(const item of visibleIds)if(item&&Object.hasOwn(identifierSpecs,item.kind)&&typeof item.value==='string')idList.append(el('dt',identifierSpecs[item.kind].label),el('dd',item.value));
        ids.append(idList.children.length?idList:el('p',notesOnly?'Sin observaciones registradas.':'Sin identificadores visibles.','inv-muted'));
        try{
          normalizeIdentifierValues(a.category_code,data.identifiers);
          if(a.operational_state!=='retired')ids.append(btn(notesOnly?'Editar observaciones':'Editar identificadores y observaciones',()=>identifierEditor(data)));
        }catch(_){ids.append(el('p',notesOnly?'Hay observaciones no verificables; revisa su origen antes de editarlas.':'Hay identificadores no verificables; revisa su origen antes de editarlos.','inv-status'));}
        if(isMobile)ids.append(el('p','El ICCID y el número telefónico se administran desde la ficha de la SIM vinculada.','inv-muted'));
        const custody=section('Custodia actual',cards,'inv-asset-card');
        const choices=assignmentActions(data),shared=data.custody.length>1;
        if(shared)custody.append(el('p',data.custody.length+' responsables · Custodia compartida','inv-muted'));
        for(const item of [...data.custody].sort((a,b)=>String(a.display_name).localeCompare(String(b.display_name),'es-MX')||String(a.assignment_id).localeCompare(String(b.assignment_id)))){
          const row=el('div',null,'inv-category-row inv-custody-row'),info=el('div');
          info.append(el('strong',item.display_name),el('p',(item.mode==='linked'?'Por equipo principal vinculado':'Asignación directa')+' · '+date(item.assigned_at),'inv-muted'));
          row.append(info);
          const choice=choices.find(c=>c.action==='return'&&c.assignmentId===item.assignment_id);
          if(choice)row.append(btn(shared?'Retirar responsable':'Registrar devolución',()=>movement(data,choice)));
          custody.append(row);
        }
        if(!data.custody.length)custody.append(el('p','Sin custodia vigente registrada. Esto no implica disponibilidad.','inv-muted'));
        const addChoice=choices.find(c=>c.action==='assign');
        if(addChoice)custody.append(btn(data.custody.length?'Agregar responsable':'Registrar entrega',()=>movement(data,addChoice)));
        if(data.custody.some(item=>item.mode==='linked'))custody.append(el('p','La devolución se registra desde la ficha del equipo principal.','inv-muted'));
        const links=section('Equipos vinculados',cards,'inv-asset-card');
        for(const item of data.links){
          const row=el('div',null,'inv-category-row');
          row.append(el('span',(item.direction==='parent'?'Equipo principal: ':'Accesorio: ')+nameOf(item)+' · '+(item.serial_number||'Sin serie')+(item.asset_tag?' · '+item.asset_tag:'')));
          const actions=el('div',null,'inv-controls');
          if(uuid.test(item.id))actions.append(btn('Ver ficha',()=>void detail(item.id)));
          if(unlinkChoice(data,item.link_id))actions.append(btn('Desvincular',()=>linkEditor(data,item.link_id)));
          row.append(actions);links.append(row);
        }
        if(!data.links.length)links.append(el('p','Sin vínculos vigentes.','inv-muted'));
        if(data.links_more)links.append(el('p','Se muestran los 50 vínculos más recientes. Consulta el historial para encontrar otros.','inv-muted'));
        if(linkCategories(data).length)links.append(btn('Vincular accesorio',()=>linkEditor(data,null)));
        // Place the custody card first without changing its validation or handlers.
        cards.prepend(custody);
        const histories=section('Historial y mantenimiento',content,'inv-asset-histories');
        function disclosure(title){
          const item=el('details',null,'inv-asset-disclosure'),body=el('div',null,'inv-asset-disclosure-body');
          item.append(el('summary',title),body);histories.append(item);return body;
        }
        const linkHistory=disclosure('Historial de vínculos');
        mountLinkHistory(linkHistory,api,id,{valid:()=>alive&&token===seq,open:peer=>void detail(peer)});
        const maintenance=disclosure('Tareas relacionadas y mantenimiento');
        mountAssetTaskLinks(maintenance,api,id,manage,a.operational_state==='retired',{valid:()=>alive&&token===seq,openTask:options.openTask});
        const history=disclosure('Historial de asignaciones directas');
        for(const item of data.history){
          const row=el('div',null,'inv-panel');
          row.append(el('p',item.display_name+' · Entrega: '+date(item.assigned_at)+' · '+(item.returned_at?'Devolución: '+date(item.returned_at):'Vigente')));
          if(Object.hasOwn(responsivaFamilies,a.category_code)&&uuid.test(item.id)&&uuid.test(item.person_id))
            mountResponsivaEvents(row,api,{assignmentId:item.id,assetId:id,personId:item.person_id},{valid:()=>alive&&token===seq});
          history.append(row);
        }
        if(!data.history.length)history.append(el('p','Sin asignaciones directas registradas.','inv-muted'));
        if(data.history_more)history.append(el('p','Se muestran las 25 asignaciones más recientes.','inv-muted'));
        const indirect=disclosure('Historial de custodia indirecta como accesorio');
        mountLinkedCustodyHistory(indirect,api,{assetId:id},{valid:()=>alive&&token===seq,open:peer=>void detail(peer)});
        if(a.operational_state!=='retired'&&manage){
          const panel=section('Baja del activo',content,'inv-asset-retirement');
          if(retirementEligible(data,manage))panel.append(btn('Registrar baja definitiva',()=>retirementEditor(data)));
          else panel.append(el('p',a.operational_state==='lost'?'Activo extraviado: revisa y resuelve ese estado antes de una baja.':'No se admite baja con custodia o vínculos vigentes, o información incompleta.','inv-muted'));
        }
      }catch(_){if(alive&&token===seq)content.replaceChildren(btn('Volver al catálogo',backCatalog),el('p','Ficha no disponible o acceso no verificado.','inv-status'),btn('Reintentar',()=>void detail(id)));}
    }
    if(options.assetId)void detail(options.assetId);else void load();return Object.freeze({destroy(){live.destroy();alive=false;seq++;page=null;cursors=[];root.remove();},refresh(){}});
  }
  function normalizePeoplePage(data){
    if(!data||!Array.isArray(data.rows)||data.rows.length>25||typeof data.more!=='boolean'||
      (data.more&&data.rows.length!==25))throw new Error('Directorio inválido');
    const ids=new Set();
    for(const p of data.rows){
      if(!p||!uuid.test(p.id)||ids.has(p.id)||typeof p.display_name!=='string'||typeof p.active!=='boolean')
        throw new Error('Persona inválida');
      ids.add(p.id);
    }
    return data;
  }
  function normalizePersonDetail(data,id){
    if(!data||!data.person||data.person.id!==id||typeof data.person.display_name!=='string'||
      typeof data.person.active!=='boolean'||!Number.isSafeInteger(data.person.revision)||data.person.revision<1)
      throw new Error('Ficha no disponible');
    for(const k of ['direct_count','linked_count','custody_total','history_total'])
      if(!Number.isSafeInteger(data[k])||data[k]<0)throw new Error('Conteo inválido');
    if(data.direct_count+data.linked_count!==data.custody_total||
       !Array.isArray(data.custody)||!Array.isArray(data.history)||data.custody.length>25||data.history.length>25||
       data.custody.length>data.custody_total||data.history.length>data.history_total)throw new Error('Ficha inconsistente');
    const seen=new Set();
    for(const a of data.custody){
      if(!a||!uuid.test(a.asset_id)||seen.has(a.asset_id)||!['direct','linked'].includes(a.mode)||
        !Object.hasOwn(states,a.operational_state)||!uuid.test(a.assignment_id)||
        (a.mode==='linked'?!uuid.test(a.parent_asset_id):a.parent_asset_id!==null))throw new Error('Custodia inválida');
      seen.add(a.asset_id);
    }
    seen.clear();
    for(const a of data.history){
      if(!a||!uuid.test(a.id)||seen.has(a.id)||!uuid.test(a.asset_id))throw new Error('Historial inválido');
      seen.add(a.id);
    }
    return data;
  }
  function mountPeople(host,api){
    const doc=host.ownerDocument,root=doc.createElement('section');
    root.className='inventory-import-view';host.append(root);
    let alive=true,seq=0,page=null,cursors=[null],filters={query:'',active:null},current=null,custodyOffset=0,historyOffset=0;
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const form=el('form',null,'inv-panel'),controls=el('div',null,'inv-controls');
    const searchLabel=el('label','Buscar empleado'),query=el('input');query.type='search';query.maxLength=180;query.placeholder='Nombre, número o empresa';searchLabel.append(query);
    const statusLabel=el('label','Estado del registro'),status=el('select');
    for(const [v,label] of [['','Todos'],['true','Activos'],['false','Inactivos']]){const o=el('option',label);o.value=v;status.append(o);}
    statusLabel.append(status);
    controls.append(searchLabel,statusLabel,btn('Limpiar filtros',()=>{query.value='';status.value='';live.search();}));
    form.append(controls);
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    const heading=catalogHeader(el,'Empleados','Directorio interno de responsables de equipos. No son cuentas de acceso a Portal360.',btn('Registrar empleado',()=>editor(null)));
    root.append(heading,form,content);
    const live=catalogSearch(form,query,[status],()=>{
      filters={query:query.value.trim(),active:status.value===''?null:status.value==='true'};cursors=[null];
    },()=>{seq++;loading();},load);
    function loading(){content.replaceChildren(el('p','Consultando…','inv-panel'));}
    async function load(){
      if(!alive)return;const token=++seq;current=null;heading.hidden=form.hidden=false;loading();
      try{
        const data=normalizePeoplePage(await api.personPage({...filters,after:cursors[cursors.length-1]}));
        if(!alive||token!==seq)return;page=data;
        const wrap=el('div',null,'inv-table-wrap'),table=el('table',null,'inv-table'),thead=el('thead'),hr=el('tr');
        for(const label of ['Nombre','Número de empleado','Empresa','Estado','Ficha']){const h=el('th',label);h.scope='col';hr.append(h);}thead.append(hr);table.append(thead);
        const body=el('tbody');
        for(const p of data.rows){
          const tr=el('tr'),action=el('td');action.append(btn('Ver ficha',()=>open(p.id)));
          tr.append(el('td',p.display_name),el('td',p.employee_code||'—'),el('td',p.company||'—'),el('td',p.active?'Activo':'Inactivo'),action);body.append(tr);
        }
        if(!data.rows.length){const tr=el('tr'),td=el('td','No hay empleados con estos filtros.');td.colSpan=5;tr.append(td);body.append(tr);}
        table.append(body);wrap.append(table);
        const nav=el('div',null,'inv-controls inv-pagination'),prev=btn('Anterior',()=>{cursors.pop();void load();}),next=btn('Siguiente',()=>{cursors.push(page.rows[page.rows.length-1].id);void load();});
        prev.disabled=cursors.length===1;next.disabled=!data.more;
        nav.append(prev,el('span','Página '+cursors.length),next);content.replaceChildren(wrap,nav);
      }catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo consultar el directorio.','inv-status'),btn('Reintentar',load));}
    }
    function editor(original){
      if(!alive)return;
      const token=++seq;live.cancel();heading.hidden=form.hidden=true;
      try{mountRecordEditor(content,api,'person',original,[],{valid:()=>alive&&token===seq,cancel:()=>original?open(original.id):void load(),open});}
      catch(_){if(alive&&token===seq)content.replaceChildren(el('p','No se pudo preparar el formulario.','inv-status'),btn('Volver',()=>original?open(original.id):void load()));}
    }
    function open(id){if(!uuid.test(id))return;current=id;custodyOffset=0;historyOffset=0;void detail();}
    function date(value){if(!value)return '—';const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('es-MX'):'—';}
    function section(title){const panel=el('div',null,'inv-panel');panel.append(el('h3',title));content.append(panel);return panel;}
    function pager(panel,offset,total,change){
      const nav=el('div',null,'inv-controls inv-pagination');
      const prev=btn('Anterior',()=>change(Math.max(0,offset-25))),next=btn('Siguiente',()=>change(offset+25));
      prev.disabled=offset===0;next.disabled=offset+25>=total||offset+25>100000;
      nav.append(prev,el('span',total?'Página '+(Math.floor(offset/25)+1)+' · '+total+' registros':'0 registros'),next);panel.append(nav);
      if(offset+25>100000&&offset+25<total)panel.append(el('p','Se alcanzó el límite de consulta.','inv-muted'));
    }
    async function detail(){
      if(!alive||!current)return;
      const id=current,token=++seq,co=custodyOffset,ho=historyOffset;
      live.cancel();heading.hidden=form.hidden=true;loading();
      try{
        const data=normalizePersonDetail(await api.personDetail(id,co,ho),id);
        if(!alive||token!==seq)return;
        // If concurrent returns changed the total, move back to a valid page.
        const lastCo=Math.max(0,Math.floor((data.custody_total-1)/25)*25);
        const lastHo=Math.max(0,Math.floor((data.history_total-1)/25)*25);
        if(co>lastCo||ho>lastHo){custodyOffset=Math.min(co,lastCo);historyOffset=Math.min(ho,lastHo);void detail();return;}
        const p=data.person;
        content.replaceChildren(btn('Volver al directorio',load),el('h3',p.display_name),el('p',p.active?'Registro activo':'Registro inactivo · La custodia pendiente permanece visible','inv-muted'),btn('Editar empleado',()=>editor(p)));
        const stats=el('div',null,'inv-stats');
        for(const [label,k] of [['Activos en custodia','custody_total'],['Asignaciones directas','direct_count'],['Accesorios vinculados','linked_count'],['Asignaciones registradas','history_total']]){
          const card=el('div',null,'inv-panel');card.append(el('strong',data[k].toLocaleString('es-MX')),el('span',label,'inv-muted'));stats.append(card);
        }content.append(stats);
        const info=section('Datos del responsable'),dl=el('dl',null,'inv-record-fields');
        for(const [label,value] of [['Número de empleado',p.employee_code],['Empresa',p.company],['Estado',p.active?'Activo':'Inactivo']])dl.append(el('dt',label),el('dd',value??'—'));
        info.append(dl);
        const custody=section('Equipos y accesorios en custodia');
        for(const a of data.custody){
          const item=el('div',null,'inv-category-row'),details=el('div');
          details.append(el('strong',nameOf(a)),el('p',(a.serial_number||'Sin serie')+' · '+(a.asset_tag||'Sin folio'),'inv-muted'),el('p',states[a.operational_state]+' · Desde '+date(a.assigned_at),'inv-muted'));
          item.append(details,el('span',a.mode==='linked'?'Accesorio vinculado':'Directa','inv-muted'));custody.append(item);
        }
        if(!data.custody.length)custody.append(el('p','No hay equipos bajo custodia registrados.','inv-muted'));
        pager(custody,co,data.custody_total,v=>{custodyOffset=v;void detail();});
        const history=section('Historial de asignaciones directas');
        for(const a of data.history){
          const item=el('div',null,'inv-category-row'),details=el('div');
          details.append(el('strong',nameOf(a)),el('p',a.serial_number||'Sin serie','inv-muted'),el('p','Entrega: '+date(a.assigned_at),'inv-muted'));
          item.append(details,el('span',a.returned_at?'Devuelto: '+date(a.returned_at):'Vigente'));
          const record=el('div',null,'inv-panel');record.append(item);
          mountResponsivaEvents(record,api,{assignmentId:a.id,assetId:a.asset_id,personId:id},{valid:()=>alive&&token===seq});
          history.append(record);
        }
        if(!data.history.length)history.append(el('p','Sin asignaciones directas registradas.','inv-muted'));
        pager(history,ho,data.history_total,v=>{historyOffset=v;void detail();});
        history.append(el('p','Las asignaciones registradas no acreditan una firma.','inv-muted'));
        const indirect=section('Historial de custodia indirecta de accesorios');
        mountLinkedCustodyHistory(indirect,api,{personId:id},{valid:()=>alive&&token===seq});
      }catch(_){if(alive&&token===seq)content.replaceChildren(btn('Volver al directorio',load),el('p','Ficha no disponible o acceso no verificado.','inv-status'),btn('Reintentar',detail));}
    }
    void load();return Object.freeze({destroy(){live.destroy();alive=false;seq++;page=null;current=null;cursors=[];root.replaceChildren();root.remove();}});
  }
  const maintenanceAttentionLabels=Object.freeze({review:'Requiere revisión',overdue:'Tarea vencida',open:'Trabajo abierto'});
  function calendarDate(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(value+'T00:00:00Z');
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
  }
  function localCalendarDate(now=new Date()){
    return String(now.getFullYear()).padStart(4,'0')+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
  }
  function maintenanceAttention(row,asOf){
    return !row.link_active||row.task_status==='done'||['retired','lost'].includes(row.asset_state)?'review':
      row.due_date!==null&&row.due_date<asOf?'overdue':'open';
  }
  function normalizeMaintenanceAlerts(data,asOf,filter,offset){
    const id=v=>typeof v==='string'&&uuid.test(v);
    if(!calendarDate(asOf)||asOf<'2000-01-01'||asOf>'2100-12-31'||!['all','review','overdue','open'].includes(filter)||
      !Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0||!data||data.as_of!==asOf||data.filter!==filter||
      data.offset!==offset||!data.counts||!['review','overdue','open'].every(k=>Number.isSafeInteger(data.counts[k])&&data.counts[k]>=0)||
      !Array.isArray(data.rows)||typeof data.more!=='boolean')throw new Error('Seguimiento inválido');
    const count=filter==='all'?data.counts.review+data.counts.overdue+data.counts.open:data.counts[filter];
    if(!Number.isSafeInteger(count)||data.rows.length!==Math.min(25,Math.max(0,count-offset))||data.more!==(count>offset+25))throw new Error('Página de seguimiento inválida');
    const seen=new Set(),ranks={review:0,overdue:1,open:2};let previous=null;
    for(const r of data.rows){
      if(!r||Object.keys(r).length!==14||![r.cycle_id,r.link_id,r.asset_id,r.task_id].every(id)||seen.has(r.cycle_id)||
        !Object.hasOwn(maintenanceKinds,r.kind)||typeof r.category_label!=='string'||r.category_label.length<1||r.category_label.length>160||
        (r.asset_tag!==null&&(typeof r.asset_tag!=='string'||r.asset_tag.length<1||r.asset_tag.length>240))||
        !Object.hasOwn(states,r.asset_state)||typeof r.task_title!=='string'||r.task_title.length<1||r.task_title.length>400||
        !Object.hasOwn(inventoryTaskStatus,r.task_status)||(r.due_date!==null&&!calendarDate(r.due_date))||typeof r.link_active!=='boolean'||
        r.attention!==maintenanceAttention(r,asOf)||(filter!=='all'&&r.attention!==filter))throw new Error('Registro de seguimiento inválido');
      const rank=ranks[r.attention],time=custodyTime(r.started_at);
      if(previous&&(rank<previous.rank||rank===previous.rank&&(time<previous.time||time===previous.time&&r.cycle_id<=previous.id)))
        throw new Error('Orden de seguimiento inválido');
      seen.add(r.cycle_id);previous={rank,time,id:r.cycle_id};
    }
    return data;
  }
  function mountMaintenanceAlerts(host,api,actions){
    const doc=host.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==null&&text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const btn=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');
    let seq=0,requested=false,opening=false,offset=0,filter='all',asOf=localCalendarDate();
    const valid=token=>actions.valid()&&token===seq;
    const refresh=()=>{if(!actions.valid()||opening)return;const today=localCalendarDate();if(today!==asOf){asOf=today;offset=0;}void load();};
    async function load(notice=null){
      if(!actions.valid()||opening)return;
      requested=true;const token=++seq;content.replaceChildren(el('p','Consultando seguimiento…','inv-muted'));
      try{
        const page=normalizeMaintenanceAlerts(await api.maintenanceAlerts(asOf,filter,offset),asOf,filter,offset);
        if(!valid(token))return;
        const view=el('div',null,'inv-dashboard-content');
        if(notice)view.append(el('p',notice,'inv-status'));
        const stats=el('div',null,'inv-stats');
        for(const k of ['review','overdue','open']){
          const item=el('div',null,'inv-panel');item.append(el('strong',page.counts[k].toLocaleString('es-MX')),el('span',maintenanceAttentionLabels[k],'inv-muted'));stats.append(item);
        }
        view.append(stats,el('p','Fecha local de referencia: '+asOf+' · Conteos únicamente de trabajos abiertos actualmente visibles.','inv-muted'));
        const label=el('label','Mostrar'),select=el('select');
        for(const [k,text] of [['all','Todos'],...Object.entries(maintenanceAttentionLabels)]){const option=el('option',text);option.value=k;select.append(option);}
        select.value=filter;select.addEventListener('change',()=>{filter=select.value;offset=0;void load();});label.append(select);view.append(label);
        if(!page.rows.length)view.append(el('p','No hay trabajos visibles en esta página.','inv-muted'));
        for(const r of page.rows){
          const item=el('div',null,'inv-panel');item.append(el('strong',r.task_title),el('p',maintenanceAttentionLabels[r.attention]+' · '+maintenanceKinds[r.kind]),
            el('p',r.category_label+' · Folio: '+(r.asset_tag||'Sin folio')+' · '+states[r.asset_state],'inv-muted'),
            el('p','Tarea: '+inventoryTaskStatus[r.task_status]+' · '+(r.link_active?'Vínculo vigente':'Vínculo cerrado')+
              (r.due_date?' · Vencimiento: '+r.due_date:''),'inv-muted'),
            el('p','Inicio: '+new Date(r.started_at).toLocaleString('es-MX'),'inv-muted'));
          if(typeof actions.openAsset==='function')item.append(btn('Abrir ficha del equipo',()=>void open(page,r)));
          view.append(item);
        }
        const controls=el('div',null,'inv-controls');
        if(offset>0)controls.append(btn('Anterior',()=>{offset-=25;void load();}));
        if(page.more&&offset<100000)controls.append(btn('Siguiente',()=>{offset+=25;void load();}));
        controls.append(btn('Actualizar',refresh));view.append(controls);content.replaceChildren(view);
      }catch(_){if(valid(token))content.replaceChildren(el('p','No se pudo verificar el seguimiento.','inv-status'),btn('Reintentar',refresh));}
    }
    async function open(page,row){
      if(!actions.valid()||opening||typeof actions.openAsset!=='function')return;
      const token=++seq;opening=true;content.replaceChildren(el('p','Verificando trabajo antes de abrir…','inv-muted'));
      try{
        const latest=normalizeMaintenanceAlerts(await api.maintenanceAlerts(page.as_of,page.filter,page.offset),page.as_of,page.filter,page.offset);
        if(!valid(token))return;
        if(!latest.rows.some(r=>r.cycle_id===row.cycle_id&&r.link_id===row.link_id&&r.asset_id===row.asset_id))throw new Error('Trabajo no verificable');
        actions.openAsset(row.asset_id);
      }catch(_){opening=false;if(valid(token))void load('El trabajo cambió o dejó de estar visible.');}
      finally{opening=false;}
    }
    host.append(el('h3','Seguimiento de mantenimiento'),el('p','Bandeja privada de trabajo pendiente, sin envío de mensajes externos.','inv-muted'),content);
    content.append(btn('Consultar seguimiento',refresh));
    return Object.freeze({refresh(){if(requested&&!opening)refresh();}});
  }
  function mount(host,user,route,api,options={}){
    const key=contextKey(user,route,options.assetId??null,options.assetFilter??null);
    if(!key||!host||!host.ownerDocument||!api)throw new Error('Acceso a inventarios denegado');
    const doc=host.ownerDocument,root=doc.createElement('section');
    root.className='inventory-import-view inventory-workspace';host.replaceChildren(root);
    let alive=true,child=null,unsubscribe=null,request=0,batchRequest=0,recordRequest=0,alertView=null;
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined&&text!==null)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const button=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const link=(label,href,key)=>{const n=el('a',label,'inv-tab');n.href=href;if(route===key)n.setAttribute('aria-current','page');return n;};
    function destroy(){
      if(!alive)return;alive=false;request++;batchRequest++;recordRequest++;
      if(child)child.destroy();if(unsubscribe)unsubscribe();root.remove();host.replaceChildren();
    }
    try{
      unsubscribe=api.onInvalidated(function(){destroy();host.textContent='La sesión cambió. Vuelve a iniciar sesión.';});
      const nav=el('nav',null,'inv-tabs');nav.setAttribute('aria-label','Inventarios');
      nav.append(link('Resumen','#/inventarios','dashboard'),link('Activos','#/inventarios/activos','assets'),link('Existencias','#/inventarios/existencias','stock'),link('Empleados','#/inventarios/empleados','people'));
      if(access(user).manage)nav.append(link('Catálogos','#/inventarios/catalogos','catalogs'),link('Importaciones','#/inventarios/importar','import'));
      root.append(nav);
      if(route==='import'){
        const node=el('div');root.append(node);
        if(!globalThis.InventoryImportView)throw new Error('Vista no disponible');
        child=globalThis.InventoryImportView.mount(node,api.importFlow());
      }else if(route==='assets'){
        child=mountCatalog(root,api,access(user).manage,options);
      }else if(route==='people'){
        child=mountPeople(root,api);
      }else if(route==='catalogs'){
        child=mountReferenceCatalogs(root,api);
      }else if(route==='stock'){
        child=mountStock(root,api,access(user).manage);
      }else{
        const header=el('header',null,'inv-summary-header'),heading=el('div',null,'inv-summary-heading');
        heading.append(el('h2','Resumen de inventarios'),el('p','Consulta el estado, la custodia y las categorías de tus equipos.','inv-muted'));
        const refresh=button('Actualizar resumen',load);header.append(heading,refresh);
        const content=el('div',null,'inv-dashboard-content');content.setAttribute('aria-live','polite');root.append(header,content);
        function glyph(name,cls){
          const node=el('span',null,cls);node.setAttribute('aria-hidden','true');
          // Only code-owned icon names reach the shared SVG icon renderer.
          if(typeof globalThis.Icons?.icon==='function')node.innerHTML=globalThis.Icons.icon(name,20);
          return node;
        }
        function metricTile(label,count,icon,tone,href){
          const tile=el(href?'a':'div',null,'inv-metric-card');tile.dataset.tone=tone;
          if(href){tile.href=href;tile.setAttribute('aria-label','Ver '+label+': '+count.toLocaleString('es-MX'));}
          else tile.classList.add('is-empty');
          const top=el('div',null,'inv-metric-top');top.append(glyph(icon,'inv-metric-icon'));
          if(href)top.append(glyph('arrowRight','inv-tile-arrow'));
          tile.append(top,el('strong',count.toLocaleString('es-MX'),'inv-metric-value'),el('span',label,'inv-metric-label'));
          return tile;
        }
        function categoryTile(category){
          const href=dashboardCategoryHref(category),tile=el(href?'a':'div',null,'inv-summary-category');
          const [icon,tone]=Object.hasOwn(categoryVisuals,category.code)?categoryVisuals[category.code]:['package','slate'];
          tile.dataset.tone=tone;
          const label=category.label+(category.active?'':' · Inactiva');
          if(href){tile.href=href;tile.setAttribute('aria-label','Ver '+label+': '+category.total.toLocaleString('es-MX'));}
          else tile.classList.add('is-empty');
          const description=el('span',label,'inv-category-label');
          tile.append(glyph(icon,'inv-metric-icon'),description,el('strong',category.total.toLocaleString('es-MX'),'inv-category-count'));
          if(href)tile.append(glyph('arrowRight','inv-tile-arrow'));
          return tile;
        }
        function toolPanel(title,icon){
          const panel=el('details',null,'inv-summary-tool'),summary=el('summary');
          summary.append(glyph(icon,'inv-tool-icon'),el('span',title));
          const body=el('div',null,'inv-tool-body');panel.append(summary,body);return {panel,body};
        }
        async function load(){
          if(!alive)return;const seq=++request;refresh.disabled=true;
          content.replaceChildren(el('p','Consultando inventarios…','inv-panel'));
          try{
            const data=normalizeDashboard(await api.dashboard());
            if(!alive||seq!==request)return;
            const stats=el('div',null,'inv-summary-metrics');
            for(const [key,label,icon,tone] of dashboardMetrics)stats.append(metricTile(label,data[key],icon,tone,dashboardMetricHref(key,data[key])));
            const categories=el('section',null,'inv-summary-categories inv-panel');categories.append(el('h3','Activos por categoría'));
            const list=el('div',null,'inv-summary-category-grid');
            for(const c of data.categories)list.append(categoryTile(c));
            categories.append(list);
            const note=el('p','Disponibles: operativos o en resguardo, sin custodia ni vínculo como accesorio. El stock por cantidad se contabiliza aparte.','inv-summary-note inv-muted');
            content.replaceChildren(stats,note,categories);
          }catch(_){if(alive&&seq===request)content.replaceChildren(el('p','Resumen no disponible. Comprueba conexión, permisos y que la base de inventarios esté habilitada.','inv-status'));}
          finally{if(alive&&seq===request)refresh.disabled=false;}
        }
        const alerts=el('section',null,'inv-panel inv-summary-maintenance');root.append(alerts);
        alertView=mountMaintenanceAlerts(alerts,api,{valid:()=>alive,openAsset:options.openAsset});
        const tools=el('section',null,'inv-summary-utilities'),toolGrid=el('div',null,'inv-summary-tool-grid');
        tools.append(el('h3','Herramientas de consulta'),toolGrid);root.append(tools);
        const recordTool=toolPanel('Verificar una solicitud','search'),recordLookup=recordTool.body;
        toolGrid.append(recordTool.panel);
        const typeLabel=el('label','Tipo de solicitud'),recordType=el('select');
        for(const [value,label] of [['record','Guardado de datos, identificadores o alta de existencia'],['movement','Movimiento de inventario'],['stock-transfer','Transferencia de existencias'],['group-transfer','Traslado coordinado de equipos'],['stock-count','Conteo físico de existencias']]){const o=el('option',label);o.value=value;recordType.append(o);}typeLabel.append(recordType);
        const recordLabel=el('label','Identificador de solicitud'),recordInput=el('input');
        recordInput.type='text';recordInput.maxLength=36;recordInput.autocomplete='off';recordLabel.append(recordInput);
        const recordResult=el('p');recordResult.setAttribute('role','status');
        const recordSubmit=button('Consultar',async()=>{
          if(!alive)return;
          const seq=++recordRequest,type=recordType.value;recordSubmit.disabled=true;recordType.disabled=true;recordInput.disabled=true;recordResult.textContent='Consultando…';
          try{
            const id=recordInput.value.trim();
            const data=type==='movement'?await api.lookupMovement(id):type==='stock-transfer'?await api.lookupStockTransfer(id):type==='group-transfer'?await api.lookupGroupTransfer(id):type==='stock-count'?await api.lookupStockCount(id):await api.lookupRecord(id);
            if(!alive||seq!==recordRequest)return;
            recordResult.textContent=!data?'No se encontró una solicitud confirmada propia. Esto no demuestra que una solicitud todavía en curso haya fallado.'
              :type==='stock-count'?'Conteo confirmado · Existencia '+data.stock_id+' · Registrado '+data.registered_quantity+' · Contado '+data.counted_quantity+' · '+(data.action==='reconcile'?'Ajuste confirmado':'Solo registro')+' · '+new Date(data.occurred_at).toLocaleString('es-MX')
              :type==='group-transfer'?'Traslado confirmado · '+data.members.length+' equipos · Principal '+data.parent_asset_id+' · Origen '+data.from_id+' · Destino '+data.to_id+' · '+new Date(data.occurred_at).toLocaleString('es-MX')
              :type==='stock-transfer'?'Transferencia confirmada · '+data.units+' unidades · Origen '+data.from_stock_id+' · Destino '+data.to_stock_id+' · '+new Date(data.occurred_at).toLocaleString('es-MX')
              :type==='movement'&&data.action==='stock'?'Movimiento confirmado · '+stockReasons[data.reason]+' · Variación '+data.delta+' · Movimiento '+data.result_id+' · Existencia '+data.subject_id+' · '+new Date(data.occurred_at).toLocaleString('es-MX')
              :type==='movement'?'Movimiento confirmado · '+({assign:'Entrega',return:'Devolución',link:'Vinculación',unlink:'Desvinculación'}[data.action])+' · '+(['link','unlink'].includes(data.action)?'Vínculo ':'Asignación ')+data.result_id+' · Equipo '+data.subject_id+' · '+new Date(data.occurred_at).toLocaleString('es-MX')+(data.import_source_key?' · Origen '+data.import_source_key+' / fila '+data.import_source_row:'')
               :data.transfer_reason?'Cambio de ubicación confirmado · '+transferReasons[data.transfer_reason]+' · Origen '+(data.transfer_from_id||'sin ubicación')+' · Destino '+(data.transfer_to_id||'sin ubicación')+' · Activo '+data.record_id+' · Revisión '+data.new_revision+' · '+new Date(data.occurred_at).toLocaleString('es-MX')
              :data.retirement_reason?'Baja confirmada · '+retirementReasons[data.retirement_reason]+' · Activo '+data.record_id+' · Revisión '+data.new_revision+' · '+new Date(data.occurred_at).toLocaleString('es-MX')
              :'Guardado confirmado · '+({asset:'Activo',person:'Empleado',location:'Ubicación',product:'Producto',stock:'Existencia'}[data.entity])+' · Revisión '+data.new_revision+' · Registro '+data.record_id+' · '+new Date(data.occurred_at).toLocaleString('es-MX')+(data.import_source_key?' · Origen '+data.import_source_key+' / fila '+data.import_source_row:'');
          }catch(_){if(alive&&seq===recordRequest)recordResult.textContent='No se pudo verificar la solicitud.';}
          finally{if(alive&&seq===recordRequest){recordSubmit.disabled=false;recordType.disabled=false;recordInput.disabled=false;}}
        });
        recordLookup.append(typeLabel,recordLabel,recordSubmit,recordResult);
        if(access(user).manage){
          const batchTool=toolPanel('Consultar un lote de importación','fileText'),lookup=batchTool.body;
          lookup.append(el('p','Verifica el identificador antes de volver a importar si hubo una desconexión.','inv-muted'));
          const label=el('label','Identificador de lote');const input=el('input');input.type='text';input.maxLength=36;input.autocomplete='off';label.append(input);
          const result=el('p');result.setAttribute('role','status');
          const submit=button('Consultar',async()=>{
            if(!alive)return;const seq=++batchRequest;submit.disabled=true;result.textContent='Consultando…';
            try{const data=await api.lookupBatch(input.value.trim());
              if(!alive||seq!==batchRequest)return;
              result.textContent=data?'Lote confirmado · '+data.row_count+' registros · '+new Date(data.committed_at).toLocaleString('es-MX'):'No se encontró un lote confirmado visible. Esto no demuestra que una solicitud todavía en curso haya fallado.';
            }catch(_){if(alive&&seq===batchRequest)result.textContent='No se pudo verificar el lote.';}
            finally{if(alive&&seq===batchRequest)submit.disabled=false;}
          });
          lookup.append(label,submit,result);toolGrid.append(batchTool.panel);
        }
        void load();
      }
      return Object.freeze({destroy,refresh(){if(alive&&alertView)alertView.refresh();if(alive&&child?.refresh)child.refresh();}});
    }catch(e){destroy();throw e;}
  }
  return Object.freeze({access,contextKey,normalizeDashboard,normalizeAssetPage,visiblePhoneNumbers,decodeAssetFilter,decodeAssetFilterFromHash,dashboardMetricHref,dashboardCategoryHref,decodeLocationFilter,locationFilterChoices,normalizePeoplePage,normalizePersonDetail,bindSimPredictions,buildRecordFields,buildCatalogDeleteRequest,assignmentActions,buildAssignmentRequest,linkCategories,canLinkAccessory,unlinkChoice,buildLinkRequest,normalizeLinkHistory,identifierKinds,normalizeIdentifierValues,buildIdentifierFields,normalizeReferencePage,locationOptions,normalizeStockPage,normalizeStockDetail,buildStockCreate,buildStockMovement,normalizeStockTransferCandidates,buildStockTransfer,buildStockCount,normalizeStockCounts,productOptions,retirementEligible,buildRetirementRequest,normalizeRetirement,transferEligible,buildTransferRequest,groupTransferEligible,normalizeGroupPreview,buildGroupTransfer,normalizeTransferHistory,normalizeLinkedCustodyHistory,normalizeResponsivaEvents,buildResponsivaDraft,normalizeResponsivaReference,responsivaReferenceState,buildResponsivaReference,buildResponsivaChange,normalizeAssetTaskHistory,normalizeTaskCandidates,buildTaskLinkRequest,normalizeTaskAssetHistory,taskNavigationAssetId,mountTaskAssetPanel,normalizeMaintenanceHistory,buildMaintenanceRequest,localCalendarDate,maintenanceAttention,normalizeMaintenanceAlerts,mount});
});
