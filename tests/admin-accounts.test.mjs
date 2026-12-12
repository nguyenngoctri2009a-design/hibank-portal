import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import dispatch from '../api/dispatch.js';
import {withDatabase,response,adminSecret} from './database-fixture.mjs';
const account=()=>({TK:'alice',MK:'Alice password 123',STK:'00123456',customerName:'ALICE',pin:'123456',OTP:'654321',active:true,activationCreditTotal:1000,balance:1000});
const initial=()=>({mb:{alice:account()},vcb:{alice:{...account(),customerName:'VCB ALICE',balance:2000}}});
async function call(body={},query={},headers={},method='POST'){const r=response();await dispatch({body,query,headers,method,url:'/api/dispatch'},r);return r;}
const admin=(action,more={},bank='mb')=>call({action,bank,...more},{},{'x-admin-key':adminSecret});
const login=(bank='mb',password='Alice password 123',portal=false)=>call({username:'alice',password},portal?{portalBank:bank,portalRoute:'api/auth/login'}:{mbRoute:'api/auth/login'});
const profile=(token,bank='mb')=>call({},{portalBank:bank,portalRoute:'api/app/user-bank-account'},{authorization:'Bearer '+token},'GET');
test('account management requires admin auth and list/detail never disclose password, PIN, OTP or tokens',()=>withDatabase(async()=>{
 assert.equal((await call({action:'account_list',bank:'mb'})).statusCode,401);const r=await admin('account_list');assert.equal(r.data.accounts.length,1);assert.equal(r.data.accounts[0].balance,1000);const text=JSON.stringify((await admin('account_detail',{id:'alice'})).data);for(const secret of ['Alice password','"pin"','"OTP"','passwordHash','auth_sessions'])assert.equal(text.includes(secret),false);assert.equal((await admin('account_detail',{id:'missing'})).statusCode,404);
},initial()));
test('locking revokes existing app and portal sessions; unlocking does not revive sessions or affect VCB',()=>withDatabase(async db=>{
 const old=await login(),web=await login('mb','Alice password 123',true);assert.equal(old.statusCode,200);const tokenHash=createHash('sha256').update(old.data.token).digest('hex'),staleSession=structuredClone(db.mb.mbbank.auth_sessions[tokenHash]);await admin('account_lock',{id:'alice',locked:true});assert.equal((await profile(old.data.token)).statusCode,401);assert.equal((await profile(web.data.token)).statusCode,401);assert.equal((await login()).statusCode,403);assert.equal((await login('mb','Alice password 123',true)).statusCode,403);assert.equal(db.vcb.alice.locked,undefined);await admin('account_lock',{id:'alice',locked:false});db.mb.mbbank.auth_sessions[tokenHash]=staleSession;assert.equal((await profile(old.data.token)).statusCode,401);assert.equal((await login()).statusCode,200);
},initial()));
test('password change hashes new password, invalidates sessions and preserves other bank',()=>withDatabase(async db=>{
 const old=await login();await admin('account_password',{id:'alice',password:'New password 456'});assert.ok(db.mb.alice.passwordHash.startsWith('scrypt$'));assert.equal(db.mb.alice.MK,undefined);assert.equal((await login()).statusCode,401);assert.equal((await profile(old.data.token)).statusCode,401);assert.equal((await login('mb','New password 456')).statusCode,200);assert.equal(db.vcb.alice.MK,'Alice password 123');assert.equal((await admin('account_password',{id:'alice',password:'short'})).statusCode,400);
},initial()));
test('simultaneous duplicate gift credits once with exact sender snapshots and server balance',()=>withDatabase(async db=>{
 const gift={id:'alice',amount:500,requestId:'test-gift-request-0001'};const results=await Promise.all([admin('account_gift',gift),admin('account_gift',gift)]);assert.ok(results.every(r=>r.statusCode===200));assert.equal(db.mb.alice.balance,1500);const tx=Object.values(db.mb.alice.transactions);assert.equal(tx.length,1);assert.equal(tx[0].senderName,'CONG TY HUU HAN HI BANK VN');assert.equal(tx[0].recipientName,'ALICE');assert.equal(tx[0].recipientAccount,'00123456');assert.equal(tx[0].balance,1500);assert.equal(tx[0].description,'Tặng tiền');const signed=await login();const history=await call({},{mbRoute:'api/app/transactions'},{authorization:'Bearer '+signed.data.token},'GET');assert.equal(history.data.data[0].sender_name,'CONG TY HUU HAN HI BANK VN');assert.equal(history.data.data[0].recipientName,'ALICE');assert.equal(Object.hasOwn(history.data.data[0],'recipient_name'),false);assert.equal(db.vcb.alice.balance,2000);assert.equal((await admin('account_gift',{...gift,amount:600})).statusCode,409);for(const amount of [-1,0,0.5,Number.MAX_SAFE_INTEGER])assert.equal((await admin('account_gift',{...gift,amount,requestId:'test-invalid-'+String(amount)})).statusCode,400);
},initial()));
test('gifts cannot bypass activation or locked status and failed database writes never claim completion',()=>withDatabase(async db=>{db.mb.alice.active=false;db.mb.alice.activationCreditTotal=0;await admin('account_gift',{id:'alice',amount:100,requestId:'test-pending-gift-01'});assert.equal((await login()).statusCode,403);await admin('account_lock',{id:'alice',locked:true});assert.equal((await admin('account_gift',{id:'alice',amount:100,requestId:'test-locked-gift-01'})).statusCode,409);},initial()));
test('delete requires exact confirmation, revokes owner sessions and removes only selected bank account',()=>withDatabase(async db=>{const old=await login();assert.equal((await admin('account_delete',{id:'alice',confirmAccount:'wrong'})).statusCode,400);assert.ok(db.mb.alice);assert.equal((await admin('account_delete',{id:'alice',confirmAccount:'alice'})).statusCode,200);assert.equal(db.mb.alice,undefined);assert.ok(db.vcb.alice);assert.equal((await profile(old.data.token)).statusCode,401);assert.equal((await login()).statusCode,401);},initial()));
test('failed gift write preserves balance and history',()=>withDatabase(async db=>{const r=await admin('account_gift',{id:'alice',amount:100,requestId:'test-failed-write-001'});assert.equal(r.statusCode,503);assert.equal(db.mb.alice.balance,1000);assert.equal(db.mb.alice.transactions,undefined);},initial(),{failWrites:true}));

test('custom gift description survives retries and appears in app history',()=>withDatabase(async db=>{
 const gift={id:'alice',amount:250,description:'  Thưởng tháng 12 — cảm ơn bạn  ',requestId:'test-gift-custom-note-001'};
 const results=await Promise.all([admin('account_gift',gift),admin('account_gift',gift)]);
 assert.ok(results.every(r=>r.statusCode===200));assert.equal(db.mb.alice.balance,1250);
 const transactions=Object.values(db.mb.alice.transactions);assert.equal(transactions.length,1);
 assert.equal(transactions[0].description,'Thưởng tháng 12 — cảm ơn bạn');
 const signed=await login();const history=await call({},{mbRoute:'api/app/transactions'},{authorization:'Bearer '+signed.data.token},'GET');
 assert.equal(history.data.data[0].description,transactions[0].description);
 assert.equal(history.data.data[0].noi_dung,transactions[0].description);
 const entry=history.data.data[0];
 for(const key of ['transaction_note','transactionNote','note','content','remark'])assert.equal(entry[key],transactions[0].description);
 for(const key of ['recipient_name','receiver_name','to_name'])assert.equal(Object.hasOwn(entry,key),false);
 assert.equal(entry.recipientName,'ALICE');assert.equal(entry.sender_name,'CONG TY HUU HAN HI BANK VN');
 const webHistory=await call({},{portalBank:'mb',portalRoute:'api/app/transactions'},{authorization:'Bearer '+signed.data.token},'GET');
 assert.equal(webHistory.data.data[0].recipient_name,'ALICE');
 assert.equal(webHistory.data.data[0].description,transactions[0].description);
 assert.equal((await admin('account_gift',{...gift,description:'Nội dung khác'})).statusCode,409);
 assert.equal(db.mb.alice.balance,1250);
},initial()));
test('gift descriptions validate before writing and blank text retains default',()=>withDatabase(async db=>{
 for(const description of [42,{},null,'a'.repeat(501),'bad\ntext','bad\u0000text']){
  const result=await admin('account_gift',{id:'alice',amount:100,description,requestId:'test-invalid-note-001'});
  assert.equal(result.statusCode,400);assert.equal(db.mb.alice.balance,1000);assert.equal(db.mb.alice.transactions,undefined);
 }
 const result=await admin('account_gift',{id:'alice',amount:100,description:'   ',requestId:'test-blank-gift-note-001'});
 assert.equal(result.statusCode,200);assert.equal(Object.values(db.mb.alice.transactions)[0].description,'Tặng tiền');
},initial()));

test('a new admin gift follows a debit with fresh profile balance and appears first in API history',()=>withDatabase(async db=>{
 db.mb.alice.balance=5000517424;
 const signed=await login();const auth={authorization:'Bearer '+signed.data.token};
 const sent=await call({amount:200000,recipient_account:'0777',recipient_name:'OTHER PERSON',pin:'123456',description:'chuyen tien'},{mbRoute:'api/app/transfer'},auth);
 assert.equal(sent.statusCode,200);assert.equal(sent.data.balance,5000317424);
 const debit=db.mb.alice.transactions[sent.data.transaction_id];
 const earlier=new Date(Date.now()-60000).toISOString();
 for(const key of ['createdAt','created_at','transaction_date','transactionDate'])debit[key]=earlier;
 const gift=await admin('account_gift',{id:'alice',amount:1222222222,description:'HI BANK TANG TIEN',requestId:'test-new-gift-after-debit-001'});
 assert.equal(gift.statusCode,200);assert.equal(gift.data.account.balance,6222539646);
 const fresh=await profile(signed.data.token);assert.equal(fresh.data.balance,6222539646);
 const history=await call({},{mbRoute:'api/app/transactions'},auth,'GET');
 assert.equal(history.data.balance,6222539646);
 assert.equal(history.data.data[0].id,gift.data.transactionId);
 assert.equal(history.data.data[0].description,'HI BANK TANG TIEN');
 assert.equal(history.data.data[0].balance,6222539646);
 assert.equal(history.data.data[1].id,sent.data.transaction_id);
 assert.equal(history.data.data[1].balance,5000317424);
 assert.equal(db.mb.alice.balance,6222539646);
},initial()));
