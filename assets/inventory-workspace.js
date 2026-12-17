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
  function contextKey(user,route){
    const p=access(user);
    if(!p.read||!user.id||!['dashboard','import'].includes(route)||route==='import'&&!p.manage)return null;
    return JSON.stringify([user.id,user.role,user.department,user.isSuperAdmin===true,route]);
  }
  function normalizeDashboard(value){
    const keys=['total','in_custody','available','repair','unknown','retired','lost','stock_units'];
    if(!value||typeof value!=='object'||!Array.isArray(value.categories))throw new Error('Resumen inválido');
    const out={};for(const k of keys){
      if(!Number.isSafeInteger(value[k])||value[k]<0)throw new Error('Resumen inválido');
      out[k]=value[k];
    }
    const seen=new Set();
    out.categories=value.categories.map(c=>{
      if(!c||typeof c.code!=='string'||seen.has(c.code)||typeof c.label!=='string'||typeof c.active!=='boolean'||!Number.isSafeInteger(c.total)||c.total<0)
        throw new Error('Categoría inválida');
      seen.add(c.code);return {code:c.code,label:c.label,active:c.active,total:c.total};
    });
    if(out.categories.reduce((a,c)=>a+c.total,0)!==out.total||
      out.available+out.in_custody>out.total||out.repair+out.unknown+out.retired+out.lost>out.total)
      throw new Error('Resumen inconsistente');
    return out;
  }
  function mount(host,user,route,api){
    const key=contextKey(user,route);
    if(!key||!host||!host.ownerDocument||!api)throw new Error('Acceso a inventarios denegado');
    const doc=host.ownerDocument,root=doc.createElement('section');
    root.className='inventory-import-view inventory-workspace';host.replaceChildren(root);
    let alive=true,child=null,unsubscribe=null,request=0,batchRequest=0;
    const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined&&text!==null)n.textContent=String(text);if(cls)n.className=cls;return n;};
    const button=(label,fn)=>{const n=el('button',label,'btn btn-ghost');n.type='button';n.addEventListener('click',fn);return n;};
    const link=(label,href)=>{const n=el('a',label,'btn btn-ghost');n.href=href;return n;};
    function destroy(){
      if(!alive)return;alive=false;request++;batchRequest++;
      if(child)child.destroy();if(unsubscribe)unsubscribe();root.remove();host.replaceChildren();
    }
    try{
      unsubscribe=api.onInvalidated(function(){destroy();host.textContent='La sesión cambió. Vuelve a iniciar sesión.';});
      const nav=el('nav',null,'inv-controls');nav.setAttribute('aria-label','Inventarios');
      nav.append(link('Resumen','#/inventarios'));
      if(access(user).manage)nav.append(link('Importaciones','#/inventarios/importar'));
      root.append(nav);
      if(route==='import'){
        const node=el('div');root.append(node);
        if(!globalThis.InventoryImportView)throw new Error('Vista no disponible');
        child=globalThis.InventoryImportView.mount(node,api.importFlow());
      }else{
        root.append(el('h2','Inventarios'),el('p','Gestión interna de Sistemas · Consulta de activos y existencias.','inv-muted'));
        const content=el('div',null,'inv-dashboard-content');root.append(content);
        const refresh=button('Actualizar resumen',load);root.append(refresh);
        async function load(){
          if(!alive)return;const seq=++request;refresh.disabled=true;
          content.replaceChildren(el('p','Consultando inventarios…','inv-panel'));
          try{
            const data=normalizeDashboard(await api.dashboard());
            if(!alive||seq!==request)return;
            const stats=el('div',null,'inv-stats');
            for(const [label,k] of [['Activos individuales','total'],['En custodia','in_custody'],['Disponibles','available'],['En reparación','repair'],['Estado por verificar','unknown'],['Retirados','retired'],['Extraviados','lost'],['Unidades de stock','stock_units']]){
              const card=el('div',null,'inv-panel');card.append(el('strong',data[k].toLocaleString('es-MX')),el('span',label,'inv-muted'));stats.append(card);
            }
            const categories=el('div',null,'inv-panel');categories.append(el('h3','Activos por categoría'));
            const list=el('ul',null,'inv-file-list');
            for(const c of data.categories){const li=el('li',null,'inv-category-row');li.append(el('span',c.label+(c.active?'':' · Inactiva')),el('strong',c.total.toLocaleString('es-MX')));list.append(li);}
            categories.append(list);
            content.replaceChildren(stats,el('p','La custodia puede coincidir con un estado físico. El stock por cantidad se contabiliza aparte.','inv-muted'),categories);
          }catch(_){if(alive&&seq===request)content.replaceChildren(el('p','Resumen no disponible. Comprueba conexión, permisos y que la base de inventarios esté habilitada.','inv-status'));}
          finally{if(alive&&seq===request)refresh.disabled=false;}
        }
        if(access(user).manage){
          const lookup=el('div',null,'inv-panel');lookup.append(el('h3','Consultar un lote de importación'),el('p','Verifica el identificador antes de volver a importar si hubo una desconexión.','inv-muted'));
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
          lookup.append(label,submit,result);root.append(lookup);
        }
        void load();
      }
      return Object.freeze({destroy});
    }catch(e){destroy();throw e;}
  }
  return Object.freeze({access,contextKey,normalizeDashboard,mount});
});
