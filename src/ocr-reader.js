import { createWorker } from 'tesseract.js';
export async function readText(canvas) {
 const absolute = path => new URL(path,location.origin).href;
 const worker=await createWorker('eng',1,{workerPath:absolute('/ocr/worker.min.js'),corePath:absolute('/ocr/core'),langPath:absolute('/ocr/lang'),workerBlobURL:false,gzip:true,cacheMethod:'none'});
 try {const result=await worker.recognize(canvas);return {text:result.data.text,confidence:result.data.confidence};}finally{await worker.terminate();}
}
