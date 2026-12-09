import jsQR from 'jsqr';
import { decodeVietQR, createVietQR } from '../lib/vietqr.js';
export { createVietQR };
export function decodePixels(data,width,height) {
 const code = jsQR(data,width,height,{inversionAttempts:'attemptBoth'});
 if (!code?.data) throw new Error('Không tìm thấy QR trong ảnh. Hãy chọn ảnh rõ mã, đủ bốn góc.');
 return decodeVietQR(code.data,{includeNameHint:true});
}
export async function readImage(file) {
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
     try{return decodePixels(pixels.data,pixels.width,pixels.height);}catch(error){
       if(!error.message.startsWith('Không tìm thấy QR') || scale===1 || maxEdge===2400)throw error;
     }
     await new Promise(resolve=>setTimeout(resolve,0));
   }
 } finally { URL.revokeObjectURL(url); }
}
