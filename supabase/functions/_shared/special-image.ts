/* Inspect the actual encoded container, not its declared MIME alone.
 * Input is the portal's canvas-reencoded WebP or PNG fallback.
 * This is a structural and metadata check, not a full image decoder. */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 1600;
const text = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i,i+n));
const dims = (w: number, h: number) => w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE;
const u24 = (b: Uint8Array, i: number) => b[i] + (b[i+1] << 8) + (b[i+2] << 16);

function png(b: Uint8Array, d: DataView): boolean {
  const sig = [137,80,78,71,13,10,26,10];
  if (!sig.every((v,i)=>b[i]===v)) return false;
  const allowed = new Set(['IHDR','PLTE','IDAT','IEND','tRNS','sRGB','gAMA','cHRM','pHYs']);
  let pos=8, chunks=0, data=false;
  while (pos+12<=b.length && ++chunks<=4096) {
    const size=d.getUint32(pos), kind=text(b,pos+4,4), start=pos+8;
    if (!allowed.has(kind) || size>b.length-start-4) return false;
    if (chunks===1) {
      if(kind!=='IHDR'||size!==13||!dims(d.getUint32(start),d.getUint32(start+4)))return false;
      if(b[start+10]!==0||b[start+11]!==0||b[start+12]>1)return false;
    } else if(kind==='IHDR')return false;
    if(kind==='IDAT'&&size>0)data=true;
    pos=start+size+4;
    if(kind==='IEND')return size===0&&data&&pos===b.length;
  }
  return false;
}

function webp(b: Uint8Array, d: DataView): boolean {
  if(text(b,0,4)!=='RIFF'||text(b,8,4)!=='WEBP'||d.getUint32(4,true)!==b.length-8)return false;
  let pos=12, count=0, image=false, extended=false;
  while(pos+8<=b.length&&++count<=16){
    const kind=text(b,pos,4), size=d.getUint32(pos+4,true), start=pos+8;
    const next=start+size+(size%2);
    if(next>b.length)return false;
    if(kind==='VP8X'){
      if(count!==1||extended||size!==10||(b[start]&~0x10)!==0||b[start+1]||b[start+2]||b[start+3])return false;
      if(!dims(u24(b,start+4)+1,u24(b,start+7)+1))return false;
      extended=true;
    }else if(kind==='ALPH'){
      if(!extended||image||!size)return false;
    }else if(kind==='VP8 '){
      if(image||size<10||b[start]&1||b[start+3]!==0x9d||b[start+4]!==1||b[start+5]!==0x2a)return false;
      if(!dims(d.getUint16(start+6,true)&0x3fff,d.getUint16(start+8,true)&0x3fff))return false;
      image=true;
    }else if(kind==='VP8L'){
      if(image||size<5||b[start]!==0x2f)return false;
      const bits=d.getUint32(start+1,true);
      if((bits>>>29)!==0||!dims((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1))return false;
      image=true;
    }else return false; // No animation, EXIF, XMP, arbitrary chunks or trailing bytes.
    pos=next;
  }
  return image&&pos===b.length;
}

export function validSpecialImage(bytes: Uint8Array, mime: string): boolean {
  if(bytes.length<20||bytes.length>MAX_BYTES)return false;
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  try {
    const type=String(mime||'').split(';')[0].trim().toLowerCase();
    // Extensionless object paths may be served as generic binary. Only
    // accept known containers after the same full structural checks;
    // a conflicting explicit MIME type remains forbidden.
    if(type==='image/png')return png(bytes,d);
    if(type==='image/webp')return webp(bytes,d);
    if(!type||type==='application/octet-stream')return png(bytes,d)||webp(bytes,d);
    return false;
  } catch { return false; }
}
