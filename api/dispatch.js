import pendingCleanupCron from '../lib/pending-cleanup-cron.js';
import vcbCompatibility from '../lib/vcb.js';
import login from './auth/login.js';
import profile from './app/user-bank-account.js';
import history from './app/transactions.js';
import transfer from './app/transfer.js';
import lookup from './app/find_bank.js';
import recipients from './app/recipients.js';
import qrDecode from './vietQrDecode.js';
import { withBank } from '../lib/database.js';
import { activationHandler } from '../lib/activation.js';
import { markSimulationResponse } from '../lib/session.js';
const routes={'api/auth/login':login,'api/app/user-bank-account':profile,'api/app/transactions':history,'api/app/transfer':transfer,'api/app/find_bank':lookup,'api/app/recipients':recipients,'vietQrDecode':qrDecode,'api/vietQrDecode':qrDecode};
export default async function handler(req,res) {
 markSimulationResponse(res);res.setHeader('Cache-Control','no-store');
 res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, x-admin-key, x-pin');
 if(req.method==='OPTIONS')return res.status(204).end();
 try {
  let body=req.body||{};if(typeof body==='string'){try{body=JSON.parse(body);}catch{return res.status(400).json({success:false,message:'JSON không hợp lệ'});}}
  const query=req.query||{};
  if(query.cleanupPending==='1')return await pendingCleanupCron(req,res);
  const request={method:req.method,url:req.url,headers:req.headers||{},body,query};
  if(Object.hasOwn(query,'vcbRoute'))return await withBank('vcb',()=>vcbCompatibility(request,res));
  if(Object.hasOwn(query,'portalRoute')||Object.hasOwn(query,'mbRoute')) {
   const raw=query.portalRoute??query.mbRoute,route=(Array.isArray(raw)?raw.join('/'):String(raw)).replace(/^\/+|\/+$/g,'');
   const bank=Object.hasOwn(query,'mbRoute')?'mb':query.portalBank;
   const selected=routes[route];if(!selected)return res.status(404).json({success:false,message:'API không tồn tại'});
   const clean={...query};for(const k of ['portalRoute','portalBank','mbRoute'])delete clean[k];
   return await withBank(bank,()=>selected({...request,query:clean,portalAccess:Object.hasOwn(query,'portalRoute'),allowPending:route==='api/app/user-bank-account'},res));
  }
  return await withBank(body.bank,()=>activationHandler(request,res));
 } catch(error){return res.status(error.status||503).json({success:false,message:error.status?error.message:'Không kết nối được API. Vui lòng thử lại.'});}
}
