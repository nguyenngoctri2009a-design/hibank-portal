import jsQR from 'jsqr';
import { decodeVietQR, createVietQR } from '../lib/vietqr.js';
import { mbHeaderCrop, parseMBHeaderText } from '../lib/mb-qr-header.js';
export { createVietQR };
function scanPixels(data,width,height) {
 const code = jsQR(data,width,height,{inversionAttempts:'attemptBoth'});
 if (!code?.data) throw new Error('Không tìm thấy QR trong ảnh. Hãy chọn ảnh rõ mã, đủ bốn góc.');
 return {code, decoded:decodeVietQR(code.data,{includeNameHint:true,allowAccountAlias:true})};
}
export function decodePixels(data,width,height) { return scanPixels(data,width,height).decoded; }
export async function readImage(file,onProgress=()=>{}) {
 if (!file || !['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error('Chọn ảnh PNG, JPG hoặc WebP.');
 if (file.size > 12 * 1024 * 1024) throw new Error('Ảnh tối đa 12 MB.');
 const url = URL.createObjectURL(file);
 const image = new Image();
 try {
   image.src=url;
   await image.decode();
   if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40000000) throw new Error('Ảnh quá lớn. Hãy cắt phần QR rồi chọn lại.');
   const canvas=document.createElement('canvas');
   const context=canvas.getContext('2d',{willReadFrequently:true});
   if(!context) throw new Error('Trình duyệt chưa hỗ trợ đọc ảnh.');
   for (const maxEdge of [1400,2400]) {
     const scale=Math.min(1,maxEdge/Math.max(image.naturalWidth,image.naturalHeight));
     canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
     canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
     context.fillStyle='#fff'; context.fillRect(0,0,canvas.width,canvas.height);
     context.drawImage(image,0,0,canvas.width,canvas.height);
     const pixels=context.getImageData(0,0,canvas.width,canvas.height);
     try{
       const scanned=scanPixels(pixels.data,pixels.width,pixels.height);
       if(!scanned.decoded.qrAlias)return scanned.decoded;
       onProgress('QR MB dùng mã định danh. Đang đọc STK và tên in trên ảnh…');
       const region=mbHeaderCrop(scanned.code.location,canvas.width,canvas.height);
       const header=document.createElement('canvas');header.width=region.width*2;header.height=region.height*2;
       const headerContext=header.getContext('2d');
       if(!headerContext)return scanned.decoded;
       headerContext.drawImage(canvas,region.x,region.y,region.width,region.height,0,0,header.width,header.height);
       try {
         const {readText}=await import('/ocr/ocr-runtime.js');
         const text=await readText(header);
         return {...scanned.decoded,...parseMBHeaderText(text.text,text.confidence),fromImageText:true};
       } catch {return {...scanned.decoded,fromImageText:true};}
     }catch(error){
       if(!error.message.startsWith('Không tìm thấy QR') || scale===1 || maxEdge===2400)throw error;
     }
     await new Promise(resolve=>setTimeout(resolve,0));
   }
 } finally { URL.revokeObjectURL(url); }
}
