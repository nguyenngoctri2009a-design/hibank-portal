import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import { decodePixels, readImage } from '../src/qr-reader.js';
import { createVietQR, decodeVietQR } from '../lib/vietqr.js';
import { BANKS } from '../lib/banks.js';
function imageFor(raw, inverted=false) {
 const qr=QRCode.create(raw,{errorCorrectionLevel:'M'});const scale=5,padding=4;
 const width=(qr.modules.size+padding*2)*scale;
 const data=new Uint8ClampedArray(width*width*4);
 for(let y=0;y<width;y++)for(let x=0;x<width;x++){
  const qx=Math.floor(x/scale)-padding,qy=Math.floor(y/scale)-padding;
  const dark=qx>=0&&qy>=0&&qx<qr.modules.size&&qy<qr.modules.size&&qr.modules.get(qy,qx);
  const color=(inverted?!dark:dark)?0:255;const p=(y*width+x)*4;
  data[p]=data[p+1]=data[p+2]=color;data[p+3]=255;
 }
 return {data,width};
}
test('generated VietQR has correct variable lengths and CRC for every catalog bank',()=>{
 for(const bank of BANKS){const raw=createVietQR(bank.code,'001800123123');const result=decodeVietQR(raw);assert.equal(result.bank.bin,bank.bin);assert.equal(result.accountNumber,'001800123123');}
});
for(const inverted of [false,true])test('read actual QR pixels and retain leading zero, bank and review-only name '+inverted,()=>{
 const raw=createVietQR('MBBank','001800123123','Nguyễn Ngọc Trí');const {data,width}=imageFor(raw,inverted);
 const result=decodePixels(data,width,width);assert.equal(result.bank.code,'MB');assert.equal(result.accountNumber,'001800123123');assert.equal(result.nameHint,'NGUYEN NGOC TRI');
 assert.equal(decodeVietQR(raw).nameHint,undefined);
});
test('blank images, unrelated QR and corrupt bank QR are rejected',()=>{
 assert.throws(()=>decodePixels(new Uint8ClampedArray(100*100*4).fill(255),100,100),/Không tìm thấy QR/);
 for(const raw of ['https://example.com',createVietQR('MB','123456').slice(0,-4)+'FFFF']){const {data,width}=imageFor(raw);assert.throws(()=>decodePixels(data,width,width));}
});
test('file import rejects unsupported formats and oversized images before decoding',async()=>{
 await assert.rejects(readImage({type:'image/svg+xml',size:100}),/PNG/);
 await assert.rejects(readImage({type:'image/png',size:13*1024*1024}),/12 MB/);
});
