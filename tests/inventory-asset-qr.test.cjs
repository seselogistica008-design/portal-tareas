const test=require('node:test');
const assert=require('node:assert/strict');
const {routeAssetId,assetUrl,verifiedAssetUrl,encodeAsset,draw}=require('../assets/inventory-asset-qr.js');
const jsQR=require('../assets/vendor/jsqr.js');
const id='00000000-0000-4000-8000-0000000000ab';
const page='https://portal.example/portal/index.html?temporary=remove#/inventarios';
const expected='https://portal.example/portal/index.html#/inventarios/activos/'+id;
test('QR URL is same HTTPS origin/path, opaque canonical UUID only',()=>{
  assert.equal(assetUrl(page,id.toUpperCase()),expected);
  assert.equal(routeAssetId(new URL(expected).hash),id);
  assert.equal(routeAssetId('#/inventarios/activos/'+id.toUpperCase()),id);
  for(const value of ['#/'+id,'#/inventarios/activos/'+id+'/','#/inventarios/activos/'+id+'?x=y','#/inventarios/activos/'+id+'\n',null])assert.equal(routeAssetId(value),null);
  for(const value of ['http://portal.example/','https://user:secret@portal.example/','javascript:alert(1)','file:///tmp/index.html','https://portal.example/'+ 'x'.repeat(300)])assert.throws(()=>assetUrl(value,id));
  for(const value of [id+'\n',id+'/x','https://example.org',null])assert.throws(()=>assetUrl(page,value));
});
test('verified asset response must match exact identifier; ignores all other data',()=>{
  assert.equal(verifiedAssetUrl({asset:{id,serial_number:'private',name:'private'}},id,page),expected);
  for(const value of [null,{}, {asset:{id:'00000000-0000-4000-8000-0000000000ac'}}])assert.throws(()=>verifiedAssetUrl(value,id,page));
});
test('local QR round trips through bundled independent decoder, including capacity limit',()=>{
  const short='https://portal.example/';
  const maxPage='https://portal.example/'+'a'.repeat(271-assetUrl(short,id).length);
  for(const [url,key] of [[page,id],[short,'ffffffff-ffff-4fff-8fff-ffffffffffff'],[maxPage,id]]){
    const m=encodeAsset(url,key);assert.equal(m.length,57);
    // Synthetic bitmap rasterized with the actual canvas drawing contract and quiet zone.
    let pixels,width,height,color;
    const canvas={getContext(){width=this.width;height=this.height;pixels=new Uint8ClampedArray(width*height*4);
      return {set fillStyle(v){color=v==='#fff'?255:0;},fillRect(x,y,w,h){for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){const k=(j*width+i)*4;pixels[k]=pixels[k+1]=pixels[k+2]=color;pixels[k+3]=255;}}};}};
    draw(canvas,m);assert.equal(width,520);assert.equal(height,520);
    for(let i=0;i<32;i++)assert.equal(pixels[i*4],255);
    const decoded=jsQR(pixels,width,height,{inversionAttempts:'dontInvert'});
    assert.ok(decoded,'QR must decode');assert.equal(decoded.data,assetUrl(url,key));
  }
});
