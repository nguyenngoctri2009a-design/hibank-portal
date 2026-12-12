import {sealKeyCode,openKeyCode} from './key-vault.js';
import {cleanupExpiredPending,isExpiredPending} from './pending-accounts.js';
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
 if(isExpiredPending(account))problem('Tài khoản chưa kích hoạt quá 24 giờ đã hết hạn. Vui lòng tạo lại tài khoản.',410);
 const value=String(code||'').trim();if(!value.startsWith(currentMode().toUpperCase()+'-'))problem('Key không thuộc chế độ đang chọn');
 const keyId=digest(value),key=root.activation_keys?.[keyId];
 if(!key||key.bank!==currentMode()||key.usedAt||key.revokedAt||key.deletedAt)problem('Key không hợp lệ, đã dùng hoặc đã bị thu hồi');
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
  if(['verify_key','key_create','key_list','key_revoke','key_copy','key_delete','account_list','account_detail','account_lock','account_password','account_delete','account_gift'].includes(action)) {
   if(!adminAuthorized(req.headers?.['x-admin-key']))return res.status(401).json({success:false,message:'Khóa quản trị không đúng'});
   if(action.startsWith('account_'))return await manageAccount(action,body,res);
   if(action==='verify_key')return res.status(200).json({success:true});
   if(action==='key_create') {
    const amount=Number(body.amount);if(!Number.isSafeInteger(amount)||amount<=0)problem('Số tiền key phải là số nguyên dương');
    const code=currentMode().toUpperCase()+'-'+randomBytes(24).toString('base64url'),id=digest(code),createdAt=new Date().toISOString();
    const sealedCode=sealKeyCode(code,currentMode(),id);
    await changeBank(root=>{root.activation_keys||={};root.activation_keys[id]={bank:currentMode(),amount,createdAt,sealedCode,label:code.slice(0,7)+'…'+code.slice(-4)};});
    return res.status(201).json({success:true,code,amount,bank:currentMode(),message:'Key đã được lưu bảo mật. Có thể sao chép lại trong danh sách.'});
   }
   if(action==='key_list') {
    const r=await databaseFetch(databaseBase('/activation_keys.json'),{cache:'no-store'});if(!r.ok)problem('Không tải được danh sách key',503);
    const data=(await r.json())||{};return res.status(200).json({success:true,bank:currentMode(),keys:Object.entries(data).map(([id,key])=>({id,label:key.label,amount:key.amount,createdAt:key.createdAt,usedAt:key.usedAt||null,usedBy:key.usedBy||null,revokedAt:key.revokedAt||null,deletedAt:key.deletedAt||null,canCopy:!!key.sealedCode&&!key.deletedAt})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))});
   }
   const id=String(body.id||'');if(!/^[a-f0-9]{64}$/.test(id))problem('Mã key không hợp lệ');
   if(action==='key_copy'){
    const r=await databaseFetch(databaseBase('/activation_keys/'+id+'.json'),{cache:'no-store'});if(!r.ok)problem('Không tải được key',503);
    const key=await r.json();if(!key||key.bank!==currentMode()||key.deletedAt)problem('Key không tồn tại hoặc đã xóa',404);
    if(!key.sealedCode)problem('Key cũ chỉ lưu bản băm, không khôi phục được mã đầy đủ.',409);
    let code;try{code=openKeyCode(key.sealedCode,currentMode(),id);}catch{problem('Không mở được mã key đã lưu. Vui lòng kiểm tra cấu hình máy chủ.',503);}
    res.setHeader('Cache-Control','no-store');return res.status(200).json({success:true,code});
   }
   await changeBank(root=>{
    const key=root.activation_keys?.[id];if(!key||key.bank!==currentMode())problem('Key không tồn tại',404);
    if(action==='key_delete'){
     if(body.confirmKey!==id)problem('Cần xác nhận đúng key trước khi xóa');
     if(!key.deletedAt){const now=new Date().toISOString();key.deletedAt=now;if(!key.usedAt&&!key.revokedAt)key.revokedAt=now;delete key.sealedCode;}
     return;
    }
    if(key.usedAt||key.revokedAt||key.deletedAt)problem('Chỉ thu hồi key chưa sử dụng');key.revokedAt=new Date().toISOString();
   });
   return res.status(200).json({success:true});
  }
  if(action==='register') {
   const account=registration(body);
   await cleanupExpiredPending();
   const result=await changeBank(root=>{
    if(Object.hasOwn(root,account.TK))problem('Tên đăng nhập đã tồn tại trong chế độ này',409);
    const identities=[account.TK,account.STK,account.phone].filter(Boolean);
    if(Object.values(root).some(a=>a&&typeof a==='object'&&[a.TK,a.username,a.STK,a.accountNumber,a.phone].filter(Boolean).some(value=>identities.includes(String(value).toLowerCase()))))problem('Tên đăng nhập, STK hoặc số điện thoại bị trùng trong chế độ này',409);
    root[account.TK]=structuredClone(account);
    return body.activationCode?redeem(root,root[account.TK],body.activationCode):{activated:false,bank:currentMode(),balance:0};
   });
   return res.status(201).json({success:true,username:account.TK,...result,message:result.activated?'Đã tạo và kích hoạt tài khoản. Bạn có thể đăng nhập app.':'Đã tạo tài khoản. Đăng nhập web rồi nhập code tiền để kích hoạt app.'});
  }
  if(action==='redeem') {
   if(!req.headers?.authorization)problem('Đăng nhập web để nhập code tiền',401);
   const {accountsMap}=await loadAccounts();const owner=await authenticatedAccount({...req,portalAccess:true,allowPending:true},accountsMap,null,'');if(!owner)problem('Phiên đăng nhập web không hợp lệ',401);
   const username=owner._folder,revision=passwordRevision(owner),authVersion=String(owner.authVersion||'');
   const result=await changeBank(root=>{const account=Object.hasOwn(root,username)?root[username]:null;if(!account||account.locked===true||String(account.authVersion||'')!==authVersion||passwordRevision(account)!==revision)problem('Phiên đăng nhập đã thay đổi',401);return redeem(root,account,body.activationCode);});
   return res.status(200).json({success:true,...result,message:'Đã nhập key tiền và kích hoạt tài khoản. Bạn có thể đăng nhập app.'});
  }
  return res.status(400).json({success:false,message:'Admin chỉ quản lý key; khách tự tạo và kích hoạt tài khoản'});
 } catch(error) { return res.status(error.status||503).json({success:false,message:error.status?error.message:'Không hoàn tất được thao tác với máy chủ. Vui lòng thử lại.'}); }
}

function managedAccount(value){return value&&typeof value==='object'&&!Array.isArray(value)&&(value.TK||value.username)&&(value.passwordHash||value.MK||value.password);}
function accountSummary(id,a){return {id,username:a.TK||a.username,accountNumber:String(a.STK||a.accountNumber||''),customerName:a.customerName||'',phone:a.phone||'',balance:a.balance??0,locked:a.locked===true,activated:isActivated(a),createdAt:a.createdAt||null,tier:a.tier||'',transactionCount:Object.keys(a.transactions||{}).length};}
function revokeSessions(root,id){for(const [key,session] of Object.entries(root.mbbank?.auth_sessions||{})){if(session?.owner===id)delete root.mbbank.auth_sessions[key];}}
async function manageAccount(action,body,res){
 if(action==='account_list'||action==='account_detail'){
  await cleanupExpiredPending();
  const r=await databaseFetch(databaseBase('/.json'),{cache:'no-store'});if(!r.ok)problem('Không tải được tài khoản',503);const root=await r.json()||{};
  if(action==='account_list')return res.status(200).json({success:true,bank:currentMode(),accounts:Object.entries(root).filter(([,a])=>managedAccount(a)).map(([id,a])=>accountSummary(id,a)).sort((a,b)=>a.username.localeCompare(b.username))});
  const a=Object.hasOwn(root,body.id)?root[body.id]:null;if(!managedAccount(a))problem('Tài khoản không tồn tại',404);
  return res.status(200).json({success:true,account:accountSummary(body.id,a)});
 }
 const id=String(body.id||'');if(!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(id))problem('Tài khoản không hợp lệ');
 let passwordHash;if(action==='account_password'){const password=String(body.password||'');if(password.length<8||password.length>128)problem('Mật khẩu cần 8–128 ký tự');passwordHash=hashPassword(password);}
 if(action==='account_lock'&&typeof body.locked!=='boolean')problem('Trạng thái khóa không hợp lệ');
 if(action==='account_delete'&&body.confirmAccount!==id)problem('Nhập đúng tên đăng nhập để xác nhận xóa');
 if(action==='account_gift'&&(!Number.isSafeInteger(body.amount)||body.amount<=0||!/^[a-zA-Z0-9-]{16,80}$/.test(body.requestId||'')))problem('Số tiền hoặc mã yêu cầu không hợp lệ');
 let giftDescription='Tặng tiền';
 if(action==='account_gift'){
  if(body.description!==undefined&&typeof body.description!=='string')problem('Nội dung tặng tiền không hợp lệ');
  const text=body.description??'';
  if(text.length>500||/[\u0000-\u001f\u007f]/.test(text))problem('Nội dung tặng tiền tối đa 500 ký tự và không chứa ký tự điều khiển');
  giftDescription=text.trim()||'Tặng tiền';
 }
 const result=await changeBank(root=>{
  const a=Object.hasOwn(root,id)?root[id]:null;if(!managedAccount(a))problem('Tài khoản không tồn tại',404);const now=new Date().toISOString();
  if(action==='account_delete'){revokeSessions(root,id);delete root[id];return {deleted:true,id};}
  if(action==='account_lock'){a.locked=body.locked;a.authVersion=randomBytes(16).toString('hex');a.updatedAt=now;revokeSessions(root,id);}
  if(action==='account_password'){a.authVersion=randomBytes(16).toString('hex');a.passwordHash=passwordHash;delete a.MK;delete a.password;a.updatedAt=now;revokeSessions(root,id);}
  if(action==='account_gift'){
   if(a.locked)problem('Mở khóa tài khoản trước khi tặng tiền',409);const txId='GIFT-'+body.requestId;
   const prior=a.transactions?.[txId];if(prior){if(prior.amount!==body.amount||(prior.description||'Tặng tiền')!==giftDescription)problem('Mã yêu cầu đã dùng cho số tiền hoặc nội dung khác',409);return {account:accountSummary(id,a),transactionId:txId,replayed:true};}
   const old=a.balance??0,next=old+body.amount;if(!Number.isSafeInteger(old)||old<0||!Number.isSafeInteger(next))problem('Số dư vượt giới hạn hợp lệ');
   Object.assign(a,balanceAliases(next),{updatedAt:now});a.transactions||={};a.transactions[txId]={id:txId,ownerAccountId:a.TK||id,ownerAccountNumber:a.STK,accountNumber:a.STK,type:'IN',transaction_type:'IN',senderName:'CONG TY HUU HAN HI BANK VN',senderAccount:'',recipientName:a.customerName,recipientAccount:a.STK,amount:body.amount,balance:next,account_balance:next,createdAt:now,created_at:now,description:giftDescription,simulation:true};
   return {account:accountSummary(id,a),transactionId:txId,replayed:false};
  }
  return {account:accountSummary(id,a)};
 });
 return res.status(200).json({success:true,...result});
}
