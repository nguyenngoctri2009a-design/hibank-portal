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

import { parseMBHeaderText, mbHeaderCrop } from '../lib/mb-qr-header.js';
import { crc16 } from '../lib/vietqr.js';
test('MB alphanumeric target is an explicit alias, never a fabricated STK',()=>{
 const field=(id,v)=>id+String(v.length).padStart(2,'0')+v;
 const raw=field('00','01')+field('38',field('00','A000000727')+field('01',field('00','970422')+field('01','VQRDEMOABC001'))+field('02','QRIBFTTA'))+field('53','704')+field('58','VN')+'6304';
 const payload=raw+crc16(raw);assert.throws(()=>decodeVietQR(payload),/Số tài khoản/);
 const {data,width}=imageFor(payload);const result=decodePixels(data,width,width);assert.equal(result.bank.code,'MB');assert.equal(result.accountNumber,'');assert.equal(result.qrAlias,'VQRDEMOABC001');
});
test('OCR header uses only one confident numeric line and preserves zero',()=>{
 assert.deepEqual(parseMBHeaderText('DEMO CONTACT\n00123456\n',94),{accountNumber:'00123456',nameHint:'DEMO CONTACT'});
 assert.equal(parseMBHeaderText('DEMO CONTACT\n00123456',49).accountNumber,'');
 assert.equal(parseMBHeaderText('DEMO CONTACT\n00123456\n99999999',94).accountNumber,'');
 const region=mbHeaderCrop({topLeftCorner:{x:136,y:307},bottomLeftCorner:{x:136,y:722},topRightCorner:{x:552,y:307},bottomRightCorner:{x:552,y:722}},635,816);assert.ok(region.x>145);assert.ok(region.y+region.height<245);
});

test('MB QR can contain a present but empty transfer-note tag',()=>{
 const field=(id,v)=>id+String(v.length).padStart(2,'0')+v;
 const raw=field('00','01')+field('38',field('00','A000000727')+field('01',field('00','970422')+field('01','VQRDEMOABC001'))+field('02','QRIBFTTA'))+field('53','704')+field('58','VN')+field('62',field('01','NPS0000')+'0800')+'6304';
 const result=decodeVietQR(raw+crc16(raw),{allowAccountAlias:true});assert.equal(result.qrAlias,'VQRDEMOABC001');assert.equal(result.description,'');
});

test('actual QR images decode for every catalog bank',()=>{
 for(const bank of BANKS){const raw=createVietQR(bank.code,'0012345678','DEMO CONTACT');const {data,width}=imageFor(raw);const result=decodePixels(data,width,width);assert.equal(result.bank.bin,bank.bin,bank.code);assert.equal(result.accountNumber,'0012345678',bank.code);}
});
