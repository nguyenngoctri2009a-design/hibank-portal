import test from 'node:test';
import assert from 'node:assert/strict';
import {transactionParties} from '../lib/transaction-parties.js';
import {withDatabase,response,adminSecret} from './database-fixture.mjs';
import dispatch from '../api/dispatch.js';
const owner={TK:'owner',STK:'8386',customerName:'OWNER NAME'};
test('outgoing and incoming history keep different sender/recipient names and account numbers',()=>{
 const out=transactionParties({type:'OUT',receiverName:'OTHER PERSON',receiverAccount:'001122'},owner);assert.equal(out.sender_name,'OWNER NAME');assert.equal(out.sender_account,'8386');assert.equal(out.recipient_name,'OTHER PERSON');assert.equal(out.recipient_account_number,'001122');
 const incoming=transactionParties({type:'IN',senderName:'BANK SOURCE',senderAccount:'9988'},owner);assert.equal(incoming.senderName,'BANK SOURCE');assert.equal(incoming.senderAccount,'9988');assert.equal(incoming.recipientName,'OWNER NAME');assert.equal(incoming.recipientAccount,'8386');
 assert.equal(transactionParties({type:'OUT'},owner).recipient_name,'—');assert.equal(transactionParties({type:'IN'},owner).sender_name,'—');
});
test('transaction details preserve committed party snapshots after profile/contact names change',()=>{
 const result=transactionParties({type:'OUT',senderName:'OLD OWNER',senderAccount:'8386',recipientName:'ORIGINAL RECEIVER',recipientAccount:'001122'}, {...owner,customerName:'RENAMED OWNER'});assert.equal(result.senderName,'OLD OWNER');assert.equal(result.recipientName,'ORIGINAL RECEIVER');
});
test('MB transfer bill response and API history agree on recipient instead of duplicating owner name',()=>withDatabase(async db=>{
 const call=async(body,query={},headers={},method='POST')=>{const res=response();await dispatch({body,query,headers,method,url:'/api/dispatch'},res);return res.data;};
 const fields={bank:'mb',username:'owner',password:'Owner password 123',customerName:'OWNER NAME',accountNumber:'8386',pin:'123456',otp:'654321'};
 await call({action:'register',...fields});const pending=await call({username:'owner',password:fields.password},{portalBank:'mb',portalRoute:'api/auth/login'});
 const key=await call({action:'key_create',bank:'mb',amount:1000},{},{'x-admin-key':adminSecret});await call({action:'redeem',bank:'mb',activationCode:key.code},{},{authorization:'Bearer '+pending.token});
 const logged=await call({username:'owner',password:fields.password},{mbRoute:'api/auth/login'}),auth={authorization:'Bearer '+logged.token};
 const bill=await call({recipient_account_number:'001122',recipient_name:'OTHER PERSON',bank_code:'VCB',amount:100,pin:'123456',note:'Payment description'},{mbRoute:'api/app/transfer'},auth);
 const history=await call({},{mbRoute:'api/app/transactions'},auth,'GET'),out=history.data.find(t=>t.type==='OUT'),incoming=history.data.find(t=>t.type==='IN');
 assert.deepEqual(bill.data.account_info,bill.data.transaction_info);
 assert.equal(bill.data.account_info.amount,100);
 assert.equal(bill.data.account_info.targetAccount,'8386');
 assert.equal(bill.data.transaction_info.id,bill.transaction_id);
 assert.equal(bill.balance,900);assert.equal(bill.data.balance,900);
 assert.equal(bill.data.transaction_info.balance,900);
 assert.equal(history.data.filter(t=>t.id===bill.transaction_id).length,1);
 assert.equal(out.amount,100);assert.equal(out.balance,900);
 assert.equal(out.sender_name,'OWNER NAME');assert.equal(out.sender_account,'8386');assert.equal(out.recipient_name,'OTHER PERSON');assert.equal(out.recipient_account_number,'001122');assert.equal(out.recipient_name,bill.data.receiverName);assert.equal(out.transactionCode,bill.transaction_id);
 assert.equal(incoming.sender_name,'Nạp tiền bằng mã');assert.equal(incoming.recipient_name,'OWNER NAME');assert.notEqual(incoming.sender_name,incoming.recipient_name);
 db.mb.owner.customerName='NEW PROFILE NAME';const refreshed=await call({},{mbRoute:'api/app/transactions'},auth,'GET');assert.equal(refreshed.data.find(t=>t.id===out.id).sender_name,'OWNER NAME');
}));
