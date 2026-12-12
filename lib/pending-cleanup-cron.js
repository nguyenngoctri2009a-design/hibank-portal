import {timingSafeEqual} from 'node:crypto';
import {withBank} from './database.js';
import {cleanupExpiredPending} from './pending-accounts.js';
export default async function pendingCleanupCron(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).json({success:false});
 const secret=process.env.CRON_SECRET;
 if(typeof secret!=='string'||secret.length<16)return res.status(503).json({success:false,message:'Chưa cấu hình lịch dọn tài khoản'});
 const actual=Buffer.from(String(req.headers?.authorization||'')),expected=Buffer.from('Bearer '+secret);
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return res.status(401).json({success:false});
 try{const results=await Promise.all(['mb','vcb'].map(bank=>withBank(bank,()=>cleanupExpiredPending())));return res.status(200).json({success:true,results});}
 catch(error){return res.status(error.status||503).json({success:false,message:'Chưa hoàn tất dọn tài khoản; sẽ thử lại ở lần tiếp theo.'});}
}
