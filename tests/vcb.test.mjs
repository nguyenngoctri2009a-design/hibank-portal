import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import handler from '../lib/vcb.js';
import { createVietQR, decodeVietQR } from '../lib/vietqr.js';
const base = () => ({ alice: { TK:'alice', MK:'Alice Pass', STK:'0123456', phone:'0901234567', customerName:'ALICE', balance:1000, OTP:'123456', recipients:{ vcb:{ bankCode:'VCB', accountNumber:'1065690104', customerName:'TRI' } } }, bob: { TK:'bob', MK:'Bob Pass', STK:'9999', customerName:'BOB', balance:250, OTP:'654321' } });
async function withDb(fn) {
 const db=base(), previous=globalThis.fetch;
 globalThis.fetch=async(url, init={})=>{
  const u=new URL(url); assert.equal(u.hostname,'sfsdfsf-c4c13-default-rtdb.asia-southeast1.firebasedatabase.app');
  const parts=u.pathname.replace(/\.json$/,'').split('/').filter(Boolean).map(decodeURIComponent), method=init.method||'GET';
  let parent=db; for(const p of parts.slice(0,-1)){ if(method!=='GET') parent[p]||={}; parent=parent?.[p]; }
  const key=parts.at(-1), snapshot=structuredClone(parts.length?parent?.[key]??null:db);
  const version='"'+createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')+'"';
  if(init.headers?.['if-match']&&init.headers['if-match']!==version)return {ok:false,status:412};
  if(method==='PUT')parent[key]=JSON.parse(init.body);
  if(method==='DELETE')delete parent[key];
  return {ok:true,status:200,headers:{get:n=>n.toLowerCase()==='etag'?version:null},json:async()=>snapshot};
 };
 try { await fn(db); } finally { globalThis.fetch=previous; }
}
async function invoke(route, {body={},token='',method='GET',query={}}={}) {
 const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(s){this.statusCode=s;return this;},json(p){this.data=p;return this;},end(){return this;}};
 const req=Object.assign(Object.create({headers:{authorization:token?'Bearer '+token:''}}),{url:'/vcb/'+route,method,body,query:{vcbRoute:route,...query}});
 await handler(req,res);return res;
}
const login=async(name)=>invoke('api/auth/login',{method:'POST',body:{phone:name,password:name==='alice'?'Alice Pass':'Bob Pass',type:'VCB'}});
test('VCB API uses isolated live accounts, not a shared activation or profile file',()=>withDb(async db=>{
 const a=await login('alice'),b=await login('bob'); assert.equal(a.data.data.bank_number,'0123456');assert.equal(b.data.data.bank_number,'9999');
 const token=a.data.token; db.alice.balance=1800;
 assert.equal((await invoke('api/user/me',{token})).data.data.active_bank_acount.account_balance,1800);
 assert.equal((await invoke('api/user/me',{token:b.data.token})).data.data.account_balance,250);
 assert.equal((await invoke('api/user/me')).statusCode,401);
 assert.equal((await invoke('api/user/me/key-status',{token:'forged'})).statusCode,401);
 assert.equal((await invoke('api/app/transactions',{token,query:{account_number:'9999'}})).statusCode,401);
 assert.equal((await invoke('api/app/transactions',{token,query:{user_bank_account_id:9}})).statusCode,403);
 delete db.alice; assert.equal((await invoke('api/user/me',{token})).statusCode,401);
}));
test('VCB transfer returns committed balance and a stable server history record',()=>withDb(async db=>{
 const token=(await login('alice')).data.token;
 const body={recipient_account_number:'1065690104',recipient_name:'TRI',bank:{shortName:'Vietcombank',code:'VCB',bin:'970436'},amount:100,note:'demo',password_level_two:'123456'};
 const bad=await invoke('api/app/transfer',{token,method:'POST',body:{...body,password_level_two:'bad'}});assert.equal(bad.data.success,false);assert.equal(db.alice.balance,1000);
 const sent=await invoke('api/app/transfer',{token,method:'POST',body});assert.equal(sent.data.success,true);assert.equal(db.alice.balance,900);
 assert.equal(sent.data.data.account_info.account_balance,900);assert.equal(sent.data.data.account_balance,900);
 const history=(await invoke('api/app/transactions',{token})).data.data;assert.equal(history.length,1);assert.equal(history[0].id,sent.data.transaction_id);assert.equal(history[0].account_balance,900);assert.equal(history[0].is_income,false);
 assert.equal((await invoke('api/app/transactions',{token:(await login('bob')).data.token})).data.data.length,0);
}));
test('VCB QR generation retains amount and note without accessing account state',async()=>{
 const qr=await invoke('qr',{method:'POST',body:{acqId:'970436',accountNo:'0012345',accountName:'TEST',amount:200,addInfo:'Test QR'}});
 const decoded=decodeVietQR(qr.data.data.qrCode); assert.equal(decoded.accountNumber,'0012345');assert.equal(decoded.bank.code,'VCB');assert.equal(decoded.amount,200);assert.equal(decoded.description,'Test QR');
 assert.throws(()=>createVietQR('VCB','1','',{amount:-1}));
});

test('VCB lookup and QR read only the signed-in owner address book',()=>withDb(async db=>{
 const token=(await login('alice')).data.token, bob=(await login('bob')).data.token;
 const body={accountNumber:'1065690104',bin:'970436',bankCode:'Vietcombank'};
 const found=await invoke('api/app/find_bank',{token,method:'POST',body});assert.equal(found.data.code,'00');assert.equal(found.data.data.accountName,'TRI');
 assert.equal((await invoke('api/app/find_bank',{token:bob,method:'POST',body})).data.success,false);
 const code=createVietQR('VCB','1065690104');
 const qr=await invoke('vietQrDecode',{token,method:'POST',body:{code}});assert.equal(qr.data.success,true);assert.equal(qr.data.data.accountNumber,'1065690104');assert.equal(qr.data.data.bankBin,'970436');
 assert.equal((await invoke('vietQrDecode',{token:bob,method:'POST',body:{code}})).data.success,false);
 delete db.alice.recipients;assert.equal((await invoke('api/app/find_bank',{token,method:'POST',body})).data.success,false);
}));
