/* Portal360 inventory labels. A bounded, local QR Model 2 encoder:
 * version 10-L, byte mode, four Reed-Solomon blocks, 4-module quiet zone.
 * No network, storage, vendor changes or personal information. */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.InventoryAssetQr=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const prefix='#/inventarios/activos/';
  const size=57, capacity=271, quiet=4;
  function routeAssetId(hash){
    if(typeof hash!=='string'||!hash.startsWith(prefix))return null;
    const id=hash.slice(prefix.length);
    return id.length===36&&uuid.test(id)?id.toLowerCase():null;
  }
  function assetUrl(pageHref,id){
    if(typeof id!=='string'||id.length!==36||!uuid.test(id)||typeof pageHref!=='string')throw new Error('Ruta de activo inválida.');
    const u=new URL(pageHref);
    if(u.protocol!=='https:'||u.username||u.password)throw new Error('El QR requiere el portal HTTPS.');
    u.search='';u.hash=prefix.slice(1)+id.toLowerCase();
    if(u.href.length>capacity||!/^[\x21-\x7e]+$/.test(u.href))throw new Error('Dirección del portal demasiado larga o inválida.');
    return u.href;
  }
  function verifiedAssetUrl(data,id,pageHref){
    if(!data||!data.asset||data.asset.id!==id)throw new Error('No se pudo verificar acceso al activo.');
    return assetUrl(pageHref,id);
  }
  function multiply(a,b){
    let out=0;
    while(b){if(b&1)out^=a;b>>>=1;a<<=1;if(a&256)a^=0x11d;}
    return out;
  }
  function correction(block){
    let gen=[1],root=1;
    for(let i=0;i<18;i++){
      const next=Array(gen.length+1).fill(0);
      for(let j=0;j<gen.length;j++){next[j]^=gen[j];next[j+1]^=multiply(gen[j],root);}
      gen=next;root=multiply(root,2);
    }
    const work=block.concat(Array(18).fill(0));
    for(let i=0;i<block.length;i++){
      const factor=work[i];
      for(let j=0;j<gen.length;j++)work[i+j]^=multiply(gen[j],factor);
    }
    return work.slice(block.length);
  }
  function codewords(value){
    const bytes=Array.from(value,c=>c.charCodeAt(0)),bits=[];
    if(!bytes.length||bytes.length>capacity||bytes.some(b=>b<33||b>126))throw new Error('Contenido QR inválido.');
    const append=(x,n)=>{for(let i=n-1;i>=0;i--)bits.push((x>>>i)&1);};
    append(4,4);append(bytes.length,16);
    for(const b of bytes)append(b,8);
    append(0,Math.min(4,274*8-bits.length));
    while(bits.length%8)bits.push(0);
    const data=[];
    for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((x,b)=>x*2+b,0));
    for(let pad=0;data.length<274;pad++)data.push(pad%2?0x11:0xec);
    const blocks=[],checks=[];let offset=0;
    for(const n of [68,68,69,69]){const b=data.slice(offset,offset+n);offset+=n;blocks.push(b);checks.push(correction(b));}
    const words=[];
    for(let i=0;i<69;i++)for(const b of blocks)if(i<b.length)words.push(b[i]);
    for(let i=0;i<18;i++)for(const b of checks)words.push(b[i]);
    return words;
  }
  function pattern(mask,x,y){
    switch(mask){
      case 0:return (x+y)%2===0;
      case 1:return y%2===0;
      case 2:return x%3===0;
      case 3:return (x+y)%3===0;
      case 4:return (Math.floor(y/2)+Math.floor(x/3))%2===0;
      case 5:return x*y%2+x*y%3===0;
      case 6:return (x*y%2+x*y%3)%2===0;
      case 7:return ((x+y)%2+x*y%3)%2===0;
    }
    throw new Error('Máscara inválida.');
  }
  function formatBits(mask){
    const info=8+mask;
    let r=info;
    for(let i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537);
    return ((info<<10)|r)^0x5412;
  }
  function matrix(words,mask){
    const m=Array.from({length:size},()=>Array(size).fill(null));
    const set=(x,y,v)=>{if(x>=0&&y>=0&&x<size&&y<size)m[y][x]=!!v;};
    const bit=(v,i)=>(v>>>i)&1;
    for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
    for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]]){
      for(let dx=-4;dx<=4;dx++)for(let dy=-4;dy<=4;dy++){
        const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4);
      }
    }
    for(const cx of [6,28,50])for(const cy of [6,28,50]){
      if((cx===6&&(cy===6||cy===50))||(cx===50&&cy===6))continue;
      for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++)set(cx+dx,cy+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
    }
    const f=formatBits(mask);
    for(let i=0;i<=5;i++)set(8,i,bit(f,i));
    set(8,7,bit(f,6));set(8,8,bit(f,7));set(7,8,bit(f,8));
    for(let i=9;i<15;i++)set(14-i,8,bit(f,i));
    for(let i=0;i<8;i++)set(size-1-i,8,bit(f,i));
    for(let i=8;i<15;i++)set(8,size-15+i,bit(f,i));
    set(8,size-8,true);
    for(let i=0;i<18;i++){const v=bit(0x0a4d3,i),a=size-11+i%3,b=Math.floor(i/3);set(a,b,v);set(b,a,v);}
    let n=0;
    for(let right=size-1;right>=1;right-=2){
      if(right===6)right=5;
      for(let i=0;i<size;i++){
        const y=((right+1)&2)===0?size-1-i:i;
        for(let j=0;j<2;j++){
          const x=right-j;if(m[y][x]!==null)continue;
          const v=n<words.length*8?bit(words[n>>3],7-(n&7)):0;
          set(x,y,!!v!==pattern(mask,x,y));n++;
        }
      }
    }
    if(n!==words.length*8)throw new Error('QR: geometría inconsistente.');
    return m;
  }
  function penalty(m){
    let p=0,dark=0;
    function line(values){
      let s=0,run=1;
      for(let i=1;i<values.length;i++){if(values[i]===values[i-1])run++;else{if(run>=5)s+=run-2;run=1;}}
      if(run>=5)s+=run-2;
      const str=values.map(v=>v?'1':'0').join('');
      for(let i=0;i<=str.length-11;i++)if(['00001011101','10111010000'].includes(str.slice(i,i+11)))s+=40;
      return s;
    }
    for(let y=0;y<size;y++){
      p+=line(m[y]);p+=line(m.map(r=>r[y]));
      for(let x=0;x<size;x++){
        if(m[y][x])dark++;
        if(x+1<size&&y+1<size&&m[y][x]===m[y][x+1]&&m[y][x]===m[y+1][x]&&m[y][x]===m[y+1][x+1])p+=3;
      }
    }
    return p+Math.floor(Math.abs(dark*20-size*size*10)/(size*size))*10;
  }
  function encodeAsset(pageHref,id){
    const words=codewords(assetUrl(pageHref,id));let best=null,score=Infinity;
    for(let mask=0;mask<8;mask++){
      const m=matrix(words,mask),s=penalty(m);
      if(s<score){score=s;best=m;}
    }
    return best;
  }
  function draw(canvas,m){
    if(!canvas||!Array.isArray(m)||m.length!==size||m.some(r=>!Array.isArray(r)||r.length!==size||r.some(v=>typeof v!=='boolean')))throw new Error('QR inválido.');
    const scale=8;canvas.width=canvas.height=(size+quiet*2)*scale;
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('No se pudo generar imagen.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#000';
    for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(m[y][x])ctx.fillRect((x+quiet)*scale,(y+quiet)*scale,scale,scale);
  }
  return Object.freeze({routeAssetId,assetUrl,verifiedAssetUrl,encodeAsset,draw});
});
