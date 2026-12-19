/* Local, bounded OOXML reader for inventory preview. No network or writes.
 * Supports ordinary ZIP32, stored/deflate entries, transitional Excel XML.
 * Never loads macros, external links, drawings or unselected sheets.
 * Reads only bounded style metadata to establish General numeric folios.
 */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./inventory-source-map.js'));
  else root.InventoryWorkbook=factory(root.InventorySourceMap);
})(typeof globalThis!=='undefined'?globalThis:this,function(mapping){
  'use strict';
  const MAX_FILE=20*1024*1024, MAX_PART=8*1024*1024, MAX_TOTAL=48*1024*1024;
  const MAIN='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG='http://schemas.openxmlformats.org/package/2006/relationships';
  const utf8=new TextDecoder('utf-8',{fatal:true});
  const fail=()=>{throw new Error('Archivo Excel incompatible, dañado o fuera de límites');};
  const crcTable=Uint32Array.from({length:256},(_,i)=>{
    let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;
  });
  function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
  function openZip(buffer){
    if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<22||buffer.byteLength>MAX_FILE)fail();
    const data=new Uint8Array(buffer),v=new DataView(buffer);
    const u16=p=>{if(p<0||p+2>data.length)fail();return v.getUint16(p,true);};
    const u32=p=>{if(p<0||p+4>data.length)fail();return v.getUint32(p,true);};
    let e=data.length-22;
    while(e>=Math.max(0,data.length-65557)&&(u32(e)!==0x06054b50||e+22+u16(e+20)!==data.length))e--;
    if(e<Math.max(0,data.length-65557)||u16(e+4)||u16(e+6)||u16(e+8)!==u16(e+10))fail();
    const count=u16(e+10),size=u32(e+12),start=u32(e+16);
    if(!count||count>512||start+size!==e)fail();
    const entries=new Map(),ranges=[];let p=start,total=0;
    for(let i=0;i<count;i++){
      if(p+46>e||u32(p)!==0x02014b50||u16(p+34)!==0)fail();
      const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),packed=u32(p+20),unpacked=u32(p+24);
      const n=u16(p+28),x=u16(p+30),c=u16(p+32),offset=u32(p+42),end=p+46+n+x+c;
      if(!n||end>e||flags&~0x080e||![0,8].includes(method)||unpacked>MAX_PART||packed>MAX_FILE)fail();
      const name=utf8.decode(data.subarray(p+46,p+46+n));
      if(name.startsWith('/')||name.includes('\\')||name.split('/').some(s=>s==='..'||s==='.')||/[\u0000-\u001f\u007f]/.test(name)||entries.has(name))fail();
      if(offset+30>start||u32(offset)!==0x04034b50||u16(offset+6)!==flags||u16(offset+8)!==method)fail();
      const localN=u16(offset+26),localX=u16(offset+28),from=offset+30+localN+localX;
      if(from+packed>start||utf8.decode(data.subarray(offset+30,offset+30+localN))!==name)fail();
      if(!(flags&8)&&(u32(offset+14)!==crc||u32(offset+18)!==packed||u32(offset+22)!==unpacked))fail();
      if(method===0&&packed!==unpacked)fail();
      total+=unpacked;if(total>MAX_TOTAL)fail();
      ranges.push([offset,from+packed]);entries.set(name,{method,crc,unpacked,from,packed});p=end;
    }
    if(p!==e)fail();
    ranges.sort((a,b)=>a[0]-b[0]);
    for(let i=1;i<ranges.length;i++)if(ranges[i][0]<ranges[i-1][1])fail();
    async function read(name){
      const entry=entries.get(name);if(!entry)fail();
      const input=data.subarray(entry.from,entry.from+entry.packed);
      let output;
      if(entry.method===0)output=input;
      else{
        if(typeof DecompressionStream!=='function')throw new Error('El navegador no admite descompresión local de Excel');
        const reader=new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        output=new Uint8Array(entry.unpacked);let used=0;
        try{
          while(true){const {done,value}=await reader.read();if(done)break;
            if(used+value.length>output.length){await reader.cancel();fail();}
            output.set(value,used);used+=value.length;
          }
          if(used!==output.length)fail();
        }finally{reader.releaseLock();}
      }
      if(crc32(output)!==entry.crc)fail();return output;
    }
    return {has:name=>entries.has(name),names:()=>Array.from(entries.keys()),read};
  }
  const children=(el,ns,tag)=>Array.from(el.children).filter(e=>e.namespaceURI===ns&&e.localName===tag);
  const one=(el,ns,tag)=>{const list=children(el,ns,tag);if(list.length>1)fail();return list[0]||null;};
  function xml(bytes,ns,tag){
    const text=utf8.decode(bytes);
    if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(text))fail();
    if(typeof DOMParser!=='function')throw new Error('Se necesita DOMParser del navegador');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    const el=doc.documentElement;
    if(!el||el.namespaceURI!==ns||el.localName!==tag||doc.getElementsByTagNameNS('*','parsererror').length)fail();
    return el;
  }
  function richText(el){
    let result='';
    for(const c of Array.from(el.children)){
      if(c.namespaceURI!==MAIN)continue;
      if(c.localName==='t')result+=c.textContent;
      else if(c.localName==='r'){const t=one(c,MAIN,'t');if(t)result+=t.textContent;}
    }
    if(result.length>32767)fail();return result;
  }
  function part(target,kind){
    if(typeof target!=='string')fail();
    const path=target.startsWith('/')?target.slice(1):'xl/'+target;
    if(kind==='worksheet'&&!/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(path))fail();
    if(kind==='sharedStrings'&&path!=='xl/sharedStrings.xml')fail();
    if(kind==='styles'&&path!=='xl/styles.xml')fail();
    return path;
  }
  // Explicit General format, including its parent style. Unknown, custom,
  // inherited non-General or malformed style indices cannot authorize coercion.
  function generalStyleIndices(styles){
    const general=new Set();
    if(!styles)return general;
    const formats=one(styles,MAIN,'cellXfs'),bases=one(styles,MAIN,'cellStyleXfs'),custom=one(styles,MAIN,'numFmts');
    if(!formats||!bases)return general;
    if(custom&&children(custom,MAIN,'numFmt').some(x=>x.getAttribute('numFmtId')==='0'))return general;
    const xf=children(formats,MAIN,'xf'),base=children(bases,MAIN,'xf');
    if(xf.length>10000||base.length>10000)fail();
    xf.forEach((x,i)=>{
      const parent=x.getAttribute('xfId');
      if(x.getAttribute('numFmtId')==='0'&&/^(?:0|[1-9][0-9]*)$/.test(parent||'')&&
          base[Number(parent)]?.getAttribute('numFmtId')==='0')general.add(String(i));
    });
    return general;
  }
  const BUILTIN_FOLIO_FORMATS = Object.freeze({ '1': '0' });
  // Conservative per-style folio formats: General/integer or pure zero padding.
  function folioStyleFormats(styles){
    const formats=new Map();
    if(!styles)return formats;
    const cellXfs=one(styles,MAIN,'cellXfs'),baseXfs=one(styles,MAIN,'cellStyleXfs'),numFmts=one(styles,MAIN,'numFmts');
    if(!cellXfs||!baseXfs)return formats;
    const custom=new Map();
    if(numFmts)for(const node of children(numFmts,MAIN,'numFmt')){
      const id=node.getAttribute('numFmtId'),code=node.getAttribute('formatCode');
      if(id==='0')return formats;
      if(/^(?:0|[1-9][0-9]*)$/.test(id||'')&&typeof code==='string'&&!custom.has(id))custom.set(id,code);
    }
    const xfs=children(cellXfs,MAIN,'xf'),bases=children(baseXfs,MAIN,'xf');
    if(xfs.length>10000||bases.length>10000)fail();
    xfs.forEach((x,i)=>{
      const parentRef=x.getAttribute('xfId'),parent=/^(?:0|[1-9][0-9]*)$/.test(parentRef||'')?bases[Number(parentRef)]:null;
      let id=x.getAttribute('numFmtId');
      if((x.getAttribute('applyNumberFormat')==='0'||id===null||id==='')&&parent)id=parent.getAttribute('numFmtId');
      if(!/^(?:0|[1-9][0-9]*)$/.test(id||''))return;
      if(id==='0'){formats.set(String(i),Object.freeze({kind:'general'}));return;}
      const code=custom.has(id)?custom.get(id):BUILTIN_FOLIO_FORMATS[id];
      if(typeof code!=='string')return;
      if(code==='0'){formats.set(String(i),Object.freeze({kind:'integer'}));return;}
      if(/^0+$/.test(code)&&code.length<=30)formats.set(String(i),Object.freeze({kind:'padded',padding:code.length}));
    });
    return formats;
  }
  function readCell(c,strings,generalStyles,folioFormats){
    if(one(c,MAIN,'f'))return {type:'formula',formula:true};
    const type=c.getAttribute('t')||'n',v=one(c,MAIN,'v'),raw=v?v.textContent:'';
    if(type==='s'){
      if(!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)>=strings.length)fail();
      return {type:'text',value:strings[Number(raw)]};
    }
    if(type==='inlineStr'){const is=one(c,MAIN,'is');return {type:'text',value:is?richText(is):''};}
    if(type==='str')return {type:'text',value:raw};
    if(!v||raw==='')return {type:'blank'};
    if(type==='n'){
      const style=c.getAttribute('s')||'0';
      return {type:'number',value:raw,generalFormat:generalStyles.has(style),folioFormat:folioFormats.get(style)||null};
    }
    return {type:'other'};
  }
  const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/\s+/g,' ');
  async function workbookMetadata(fileName,buffer){
    if(!mapping||typeof fileName!=='string'||! /\.xls(?:x|m)$/i.test(fileName))fail();
    const zip=openZip(buffer);
    const book=xml(await zip.read('xl/workbook.xml'),MAIN,'workbook');
    const list=one(book,MAIN,'sheets');if(!list)fail();
    const sheets=children(list,MAIN,'sheet');if(sheets.length>100)fail();
    const known=new Map(mapping.describe().map(x=>[x.key,x]));
    const seen=new Set(),entries=[];
    for(const sh of sheets){
      const name=sh.getAttribute('name'),key=norm(fileName)+'|'+norm(name||'');
      if(!name||seen.has(key))fail();seen.add(key);
      entries.push({key,fileName,sheetName:name,spec:known.get(key),id:sh.getAttributeNS(REL,'id')});
    }
    return {zip,entries};
  }
  async function discoverWorkbook(fileName,buffer){
    const {entries}=await workbookMetadata(fileName,buffer);
    return entries.map(({key,fileName,sheetName,spec})=>({key,fileName,sheetName,mode:spec?.mode||null,supported:!!spec}));
  }
  async function readWorkbook(fileName,buffer,selectedKeys=null){
    const {zip,entries}=await workbookMetadata(fileName,buffer);
    const selected=selectedKeys===null?entries:entries.filter(e=>selectedKeys.has(e.key)&&e.spec);
    if(!selected.length)return [];
    const rels=xml(await zip.read('xl/_rels/workbook.xml.rels'),PKG,'Relationships');
    const refs=new Map();let shared=null,stylePath=null;
    for(const r of children(rels,PKG,'Relationship')){
      const id=r.getAttribute('Id'),type=r.getAttribute('Type');
      if(type!==REL+'/worksheet'&&type!==REL+'/sharedStrings'&&type!==REL+'/styles')continue;
      if(r.getAttribute('TargetMode')==='External'||!id||refs.has(id))fail();
      const kind=type.slice(REL.length+1),path=part(r.getAttribute('Target'),kind);
      refs.set(id,{kind,path});if(kind==='sharedStrings'){if(shared)fail();shared=path;}
      if(kind==='styles'){if(stylePath)fail();stylePath=path;}
    }
    const strings=[];
    if(shared){
      const sst=xml(await zip.read(shared),MAIN,'sst');
      for(const si of children(sst,MAIN,'si')){if(strings.length>=100000)fail();strings.push(richText(si));}
    }
    const styleXml=stylePath?xml(await zip.read(stylePath),MAIN,'styleSheet'):null;
    const generalStyles=generalStyleIndices(styleXml);
    const folioFormats=folioStyleFormats(styleXml);
    const results=[];
    for(const {key,sheetName:name,spec,id} of selected){
      if(!spec){results.push({key,result:mapping.classify(fileName,name,{},[])});continue;}
      const ref=refs.get(id);if(!ref||ref.kind!=='worksheet')fail();
      const ws=xml(await zip.read(ref.path),MAIN,'worksheet'),sheetData=one(ws,MAIN,'sheetData');
      if(!sheetData)fail();
      const rows=[],seenRows=new Set();let header={},max=spec.headerRow;
      for(const row of children(sheetData,MAIN,'row')){
        const raw=row.getAttribute('r'),num=Number(raw);
        if(!/^[1-9]\d*$/.test(raw||'')||!Number.isSafeInteger(num)||num>spec.headerRow+10000||seenRows.has(num))fail();
        seenRows.add(num);if(num<spec.headerRow)continue;
        const out=Object.create(null),seenCells=new Set();
        for(const c of children(row,MAIN,'c')){
          const match=/^([A-Z]{1,3})([1-9]\d*)$/.exec(c.getAttribute('r')||'');
          if(!match||Number(match[2])!==num||seenCells.has(match[1]))fail();
          seenCells.add(match[1]);
          // Decode only mapped columns; never return secret columns or raw rows.
          if(spec.columns.includes(match[1])||(num===spec.headerRow&&spec.headerColumns.includes(match[1])))out[match[1]]=readCell(c,strings,generalStyles,folioFormats);
        }
        if(num===spec.headerRow)header=out;
        else{rows[num-spec.headerRow-1]=out;max=Math.max(max,num);}
      }
      const dense=Array.from({length:max-spec.headerRow},(_,i)=>rows[i]||{});
      results.push({key,result:mapping.classify(fileName,name,header,dense)});
    }
    return results;
  }
  // Read sequentially, retaining only approved preview fields. Do not pass
  // File objects or their bytes to the persistence layer.
  function validateFiles(files){
    if(!Array.isArray(files)||files.length<1||files.length>6)fail();
    const names=new Set();let total=0;
    for(const file of files){
      if(!file||typeof file.name!=='string'||typeof file.arrayBuffer!=='function'||
        !Number.isSafeInteger(file.size)||file.size<22||file.size>MAX_FILE)fail();
      const key=norm(file.name);
      if(names.has(key))fail();names.add(key);
      total+=file.size;if(total>40*1024*1024)fail();
    }
  }
  async function collectFiles(files,reader){
    validateFiles(files);
    const results=[];
    for(const file of files){
      const bytes=await file.arrayBuffer();
      if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==file.size)fail();
      results.push(...await reader(file.name,bytes));
      if(results.length>100)fail();
    }
    return results;
  }
  async function discoverFiles(files){return collectFiles(files,discoverWorkbook);}
  async function readFiles(files,keys){
    if(keys===undefined)return collectFiles(files,readWorkbook);
    if(!Array.isArray(keys)||!keys.length||keys.length>100||keys.some(k=>typeof k!=='string')||new Set(keys).size!==keys.length)fail();
    const selected=new Set(keys);
    const results=await collectFiles(files,(name,bytes)=>readWorkbook(name,bytes,selected));
    if(results.length!==selected.size||results.some(r=>!selected.has(r.key)))fail();
    return results;
  }
  return Object.freeze({openZip,readWorkbook,readFiles,discoverWorkbook,discoverFiles,generalStyleIndices,folioStyleFormats});
});
