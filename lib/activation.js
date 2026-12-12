import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { databaseBase, databaseFetch, currentMode } from './database.js';
import { hashPassword, verifyPassword, isActivated, passwordRevision } from './credentials.js';
import { balanceAliases, simulationNotice, authenticatedAccount, loadAccounts } from './session.js';
const digest=value=>createHash('sha256').update(value).digest('hex');
function problem(message,status=400) { throw Object.assign(new Error(message),{status}); }
export function adminAuthorized(value) {
 const expected=process.env.ADMIN_KEY; if(!expected || expected.length<12) problem('Máy chủ chưa cấu hình khóa quản trị riêng',503);
 const supplied=Buffer.from(String(value||''));
 const matches=secret=>{const candidate=Buffer.from(secret);return supplied.length===candidate.length&&timingSafeEqual(supplied,candidate);};
 const secondary=process.env.ADMIN_KEY_SECONDARY;
 return matches(expected) || (typeof secondary==='string' && secondary.length>=4 && matches(secondary));
}
async function changeBank(edit) {
 for(let attempt=0;attempt<8;attempt++) {
  const url=databaseBase('/.json'),r=await databaseFetch(url,{headers:{'X-Firebase-ETag':'true'},cache:'no-store'});
  if(!r.ok)problem('Không đọc được dữ liệu ngân hàng',503);const etag=r.headers.get('etag');if(!etag)problem('Không kiểm tra được phiên bản dữ liệu',503);
  const root=(await r.json())||{};if(typeof root!=='object'||Array.isArray(root))problem('Dữ liệu ngân hàng không hợp lệ',503);
  const result=edit(root);
  const save=await databaseFetch(url,{method:'PUT',headers:{'Content-Type':'application/json','if-match':etag},body:JSON.stringify(root)});
  if(save.status===412)continue;if(!save.ok)problem('Không lưu được thay đổi',503);return result;
 }
 problem('Dữ liệu đang được cập nhật, vui lòng thử lại',409);
}
function redeem(root,account,code) {
 const value=String(code||'').trim();if(!value.startsWith(currentMode().toUpperCase()+'-'))problem('Key không thuộc chế độ đang chọn');
 const keyId=digest(value),key=root.activation_keys?.[keyId];
 if(!key||key.bank!==currentMode()||key.usedAt||key.revokedAt)problem('Key không hợp lệ, đã dùng hoặc đã bị thu hồi');
 if(!Number.isSafeInteger(key.amount)||key.amount<=0)problem('Giá trị key không hợp lệ');
 const previous=account.balance??0,balance=previous+key.amount;if(!Number.isSafeInteger(balance))problem('Số dư vượt giới hạn hợp lệ');
 const now=new Date().toISOString(),id='ACT-'+keyId;
 Object.assign(account,balanceAliases(balance),{active:true,activatedAt:account.activatedAt||now,activationCreditTotal:(account.activationCreditTotal||0)+key.amount});
 if(!Number.isSafeInteger(account.activationCreditTotal))problem('Tổng giá trị kích hoạt không hợp lệ');
 account.transactions||={};account.transactions[id]={id,ownerAccountId:account.TK,ownerAccountNumber:account.STK,accountNumber:account.STK,type:'IN',transaction_type:'IN',senderName:'Nạp tiền bằng mã',senderAccount:'',recipientName:account.customerName,recipientAccount:account.STK,amount:key.amount,balance,account_balance:balance,createdAt:now,created_at:now,description:'Nạp tiền bằng mã',simulation:true};
 Object.assign(key,{usedAt:now,usedBy:account.TK,transactionId:id});
 return {activated:true,bank:currentMode(),creditedAmount:key.amount,balance,transactionId:id};
}
function registration(body) {
 const username=String(body.username||'').trim().toLowerCase(),password=String(body.password||''),number=String(body.accountNumber||'').trim(),name=String(body.customerName||'').trim().toUpperCase(),phone=String(body.phone||'').trim(),otp=String(body.otp||''),pin=String(body.pin||'');
 if(!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username)||['mbbank','activation_keys','api_logs','recipients','transactions','logs','config','balance','active_account','constructor','prototype','__proto__'].includes(username))problem('Tên đăng nhập gồm 3–32 ký tự chữ, số, gạch dưới hoặc gạch ngang');
 if(password.length<8||password.length>128)problem('Mật khẩu cần 8–128 ký tự');
 if(!/^\d{4,34}$/.test(number))problem('STK cần 4–34 chữ số');
 if(!name||name.length>100||/[\u0000-\u001f]/.test(name))problem('Nhập tên chủ tài khoản hợp lệ');
 if(phone&&!/^\d{8,15}$/.test(phone))problem('Số điện thoại không hợp lệ');
 if(!/^\d{6}$/.test(otp)||!/^\d{6}$/.test(pin))problem('OTP và PIN phải có 6 chữ số');
 return {TK:username,username,passwordHash:hashPassword(password),STK:number,accountNumber:number,customerName:name,phone,OTP:otp,pin,active:false,activationCreditTotal:0,...balanceAliases(0),bank:currentMode(),tier:currentMode()==='vcb'?'VCB DEMO':'MB DEMO',createdAt:new Date().toISOString(),simulation:true};
}
export async function activationHandler(req,res) {
 try {
  if(req.method!=='POST')return res.status(405).json({success:false,message:'Chỉ hỗ trợ POST'});
  const body=req.body||{},action=body.action;
  if(['verify_key','key_create','key_list','key_revoke'].includes(action)) {
   if(!adminAuthorized(req.headers?.['x-admin-key']))return res.status(401).json({success:false,message:'Khóa quản trị không đúng'});
   if(action==='verify_key')return res.status(200).json({success:true});
   if(action==='key_create') {
    const amount=Number(body.amount);if(!Number.isSafeInteger(amount)||amount<=0)problem('Số tiền key phải là số nguyên dương');
    const code=currentMode().toUpperCase()+'-'+randomBytes(24).toString('base64url'),id=digest(code),createdAt=new Date().toISOString();
    await changeBank(root=>{root.activation_keys||={};root.activation_keys[id]={bank:currentMode(),amount,createdAt,label:code.slice(0,7)+'…'+code.slice(-4)};});
    return res.status(201).json({success:true,code,amount,bank:currentMode(),message:'Key chỉ hiển thị đầy đủ một lần. Sao chép để cấp cho khách.'});
   }
   if(action==='key_list') {
    const r=await databaseFetch(databaseBase('/activation_keys.json'),{cache:'no-store'});if(!r.ok)problem('Không tải được danh sách key',503);
    const data=(await r.json())||{};return res.status(200).json({success:true,bank:currentMode(),keys:Object.entries(data).map(([id,key])=>({id,label:key.label,amount:key.amount,createdAt:key.createdAt,usedAt:key.usedAt||null,usedBy:key.usedBy||null,revokedAt:key.revokedAt||null})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))});
   }
   const id=String(body.id||'');if(!/^[a-f0-9]{64}$/.test(id))problem('Mã key không hợp lệ');
   await changeBank(root=>{const key=root.activation_keys?.[id];if(!key||key.usedAt||key.revokedAt)problem('Chỉ thu hồi key chưa sử dụng');key.revokedAt=new Date().toISOString();});
   return res.status(200).json({success:true});
  }
  if(action==='register') {
   const account=registration(body);
   const result=await changeBank(root=>{
    if(Object.hasOwn(root,account.TK))problem('Tên đăng nhập đã tồn tại trong chế độ này',409);
    const identities=[account.TK,account.STK,account.phone].filter(Boolean);
    if(Object.values(root).some(a=>a&&typeof a==='object'&&[a.TK,a.username,a.STK,a.accountNumber,a.phone].filter(Boolean).some(value=>identities.includes(String(value).toLowerCase()))))problem('Tên đăng nhập, STK hoặc số điện thoại bị trùng trong chế độ này',409);
    root[account.TK]=structuredClone(account);
    return body.activationCode?redeem(root,root[account.TK],body.activationCode):{activated:false,bank:currentMode(),balance:0};
   });
   return res.status(201).json({success:true,username:account.TK,...result,message:result.activated?'Đã tạo và kích hoạt tài khoản mô phỏng. Bạn có thể đăng nhập app.':'Đã tạo tài khoản. Đăng nhập web rồi nhập code tiền để kích hoạt app.'});
  }
  if(action==='redeem') {
   if(!req.headers?.authorization)problem('Đăng nhập web để nhập code tiền',401);
   const {accountsMap}=await loadAccounts();const owner=await authenticatedAccount({...req,portalAccess:true,allowPending:true},accountsMap,null,'');if(!owner)problem('Phiên đăng nhập web không hợp lệ',401);
   const username=owner._folder,revision=passwordRevision(owner);
   const result=await changeBank(root=>{const account=Object.hasOwn(root,username)?root[username]:null;if(!account||passwordRevision(account)!==revision)problem('Phiên đăng nhập đã thay đổi',401);return redeem(root,account,body.activationCode);});
   return res.status(200).json({success:true,...result,message:'Đã nhập key tiền và kích hoạt tài khoản mô phỏng. Bạn có thể đăng nhập app.'});
  }
  return res.status(400).json({success:false,message:'Admin chỉ quản lý key; khách tự tạo và kích hoạt tài khoản'});
 } catch(error) { return res.status(error.status||503).json({success:false,message:error.status?error.message:'Không hoàn tất được thao tác với máy chủ. Vui lòng thử lại.'}); }
}
