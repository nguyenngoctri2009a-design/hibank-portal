import {databaseBase,databaseFetch,currentMode} from './database.js';
export const PENDING_LIFETIME_MS=24*60*60*1000;
const reserved=new Set(['mbbank','activation_keys','api_logs','recipients','transactions','logs','config','balance','active_account']);
export function isExpiredPending(account,now=Date.now()){
 if(!account||typeof account!=='object'||Array.isArray(account)||!(account.TK||account.username)||!(account.passwordHash||account.MK||account.password))return false;
 // Only explicitly pending records may be deleted. Preserve legacy/ambiguous,
 // locked activated accounts and evidence of a previous activation.
 if(account.active!==false||account.activatedAt||(account.activationCreditTotal!==undefined&&account.activationCreditTotal!==0))return false;
 if(Object.keys(account.transactions||{}).some(id=>id.startsWith('ACT-')))return false;
 const created=typeof account.createdAt==='string'?Date.parse(account.createdAt):NaN;
 return Number.isFinite(created)&&Number.isFinite(now)&&now-created>=PENDING_LIFETIME_MS;
}
export function removeExpiredPending(root,now=Date.now()){
 const ids=Object.entries(root).filter(([id,a])=>!reserved.has(id)&&isExpiredPending(a,now)).map(([id])=>id);
 const owners=new Set(ids);let sessions=0;
 for(const [id,s]of Object.entries(root.mbbank?.auth_sessions||{})){if(owners.has(s?.owner)){delete root.mbbank.auth_sessions[id];sessions++;}}
 for(const id of ids)delete root[id];
 return {deleted:ids.length,sessions};
}
export async function cleanupExpiredPending({now=Date.now()}={}){
 const url=databaseBase('/.json');
 for(let attempt=0;attempt<8;attempt++){
  const r=await databaseFetch(url,{headers:{'X-Firebase-ETag':'true'},cache:'no-store'});
  if(!r.ok)throw Object.assign(new Error('Không đọc được dữ liệu để dọn tài khoản hết hạn'),{status:503});
  const root=(await r.json())||{};if(typeof root!=='object'||Array.isArray(root))throw Object.assign(new Error('Dữ liệu tài khoản không hợp lệ'),{status:503});
  const result=removeExpiredPending(root,now);
  if(!result.deleted)return {bank:currentMode(),...result};
  const etag=r.headers?.get('etag');if(!etag)throw Object.assign(new Error('Không kiểm tra được phiên bản dữ liệu; chưa xóa tài khoản'),{status:503});
  const saved=await databaseFetch(url,{method:'PUT',headers:{'Content-Type':'application/json','if-match':etag},body:JSON.stringify(root)});
  if(saved.status===412)continue;
  if(!saved.ok)throw Object.assign(new Error('Không lưu được thay đổi dọn tài khoản'),{status:503});
  return {bank:currentMode(),...result};
 }
 throw Object.assign(new Error('Dữ liệu đang thay đổi; vui lòng thử lại'),{status:409});
}
