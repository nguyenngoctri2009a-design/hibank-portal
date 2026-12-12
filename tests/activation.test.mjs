import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import dispatch from '../api/dispatch.js';
import {withDatabase,response,adminSecret} from './database-fixture.mjs';
const fields={username:'alice',password:'Alice password 123',accountNumber:'00123456',customerName:'ALICE TEST',otp:'000123',pin:'009876'};
async function call(body={},query={},headers={},method='POST'){const res=response();const req=Object.assign(Object.create({headers}),{method,url:'/api/dispatch',body,query});await dispatch(req,res);return res;}
const register=(bank='mb',more={})=>call({action:'register',bank,...fields,...more});
const key=(bank='mb',amount=1000)=>call({action:'key_create',bank,amount},{},{'x-admin-key':adminSecret});
const webLogin=(bank='mb',more={})=>call({username:fields.username,password:fields.password,...more},{portalBank:bank,portalRoute:'api/auth/login'});
const redeem=async(code,bank='mb',more={})=>{const signed=await webLogin(bank,more);if(!signed.data.success)return signed;return call({action:'redeem',bank,activationCode:code},{},{authorization:'Bearer '+signed.data.token});};
const login=(bank='mb',more={})=>call({username:fields.username,phone:fields.username,password:fields.password,...more},bank==='vcb'?{vcbRoute:'api/auth/login'}:{mbRoute:'api/auth/login'});
const api=(bank,route,token,body={},method='GET')=>call(body,{portalBank:bank,portalRoute:route},{authorization:'Bearer '+token},method);
test('customer chooses MB or VCB; new accounts start at zero and neither app can log in before a key',()=>withDatabase(async db=>{
 for(const bank of ['mb','vcb']){const created=await register(bank);assert.equal(created.statusCode,201);assert.equal(created.data.activated,false);assert.equal(db[bank].alice.balance,0);assert.equal(db[bank].alice.active,false);assert.equal(db[bank].alice.STK,'00123456');assert.equal(db[bank].alice.OTP,'000123');assert.equal(db[bank].alice.pin,'009876');assert.ok(db[bank].alice.passwordHash.startsWith('scrypt$'));assert.equal(JSON.stringify(db[bank].alice).includes(fields.password),false);const blocked=await login(bank);assert.equal(blocked.statusCode,403);assert.equal(blocked.data.token,undefined);}
 const nativeVcb=await call({phone:'alice',password:fields.password},{vcbRoute:'api/auth/login'});assert.equal(nativeVcb.statusCode,403);assert.equal(nativeVcb.data.token,undefined);
}));
test('administrator can only create money keys; legacy create-account and direct-deposit operations are rejected',()=>withDatabase(async db=>{
 for(const action of ['save_account','update_account','update_balance','deposit','delete_account','set_active']){const r=await call({action,bank:'mb',...fields,balance:9999},{},{'x-admin-key':adminSecret});assert.equal(r.statusCode,400);assert.deepEqual(db,{mb:{},vcb:{}});}
 const denied=await call({action:'key_create',bank:'mb',amount:1000},{},{'x-admin-key':'wrong'});assert.equal(denied.statusCode,401);assert.deepEqual(db,{mb:{},vcb:{}});
 const k=await key();assert.equal(k.statusCode,201);assert.ok(k.data.code.startsWith('MB-'));assert.equal(JSON.stringify(db).includes(k.data.code),false);assert.equal(db.mb.alice,undefined);
}));
test('redeeming a money key credits and activates exactly once, with a stable server history record',()=>withDatabase(async db=>{
 await register();const code=(await key()).data.code;const results=await Promise.all([redeem(code),redeem(code)]);assert.equal(results.filter(r=>r.data.success).length,1);assert.equal(db.mb.alice.balance,1000);assert.equal(db.mb.alice.activationCreditTotal,1000);assert.equal(Object.values(db.mb.alice.transactions).length,1);
 const signed=await login();assert.equal(signed.data.success,true);const token=signed.data.token;
 const profile=await api('mb','api/app/user-bank-account',token);assert.equal(profile.data.balance,1000);assert.equal(profile.data.pin,'009876');assert.equal(profile.data.accountNumber,'00123456');
 const history=await api('mb','api/app/transactions',token);assert.equal(history.data.data.length,1);assert.equal(history.data.data[0].balance,1000);assert.equal(history.data.data[0].id,results.find(r=>r.data.success).data.transactionId);
 assert.equal((await redeem(code)).data.success,false);assert.equal(db.mb.alice.balance,1000);
}));
test('MB and VCB isolate identical usernames, keys, sessions, balances and history',()=>withDatabase(async db=>{
 await register('mb');await register('vcb');const mb=(await key('mb',1000)).data.code,vcb=(await key('vcb',2000)).data.code;
 assert.equal((await redeem(mb,'vcb')).data.success,false);assert.equal(db.vcb.alice.active,false);await redeem(mb,'mb');await redeem(vcb,'vcb');
 const m=(await login('mb')).data.token,v=(await login('vcb')).data.token;assert.notEqual(m,v);
 assert.equal((await api('mb','api/app/user-bank-account',m)).data.balance,1000);assert.equal((await api('vcb','api/app/user-bank-account',v)).data.balance,2000);
 assert.equal((await api('vcb','api/app/user-bank-account',m)).statusCode,401);assert.equal((await api('mb','api/app/user-bank-account',v)).statusCode,401);
 const tokenId=createHash('sha256').update(m).digest('hex');db.vcb.mbbank.auth_sessions[tokenId]=structuredClone(db.mb.mbbank.auth_sessions[tokenId]);assert.equal((await api('vcb','api/app/user-bank-account',m)).statusCode,401);
 const native=await call({},{vcbRoute:'api/user/me'},{authorization:'Bearer '+v},'GET');assert.equal(native.data.data.account_balance,2000);
}));
test('key redemption and app debit cannot overwrite each other; PIN is distinct from OTP',()=>withDatabase(async db=>{
 await register();await redeem((await key()).data.code);const token=(await login()).data.token,second=(await key('mb',250)).data.code;
 const transfer={recipient_account_number:'123456789',recipient_name:'DEMO RECIPIENT',bank_code:'VCB',amount:100,pin:fields.pin};
 assert.equal((await api('mb','api/app/transfer',token,{...transfer,pin:fields.otp},'POST')).data.success,false);
 const both=await Promise.all([redeem(second),api('mb','api/app/transfer',token,transfer,'POST')]);assert.ok(both.every(r=>r.data.success));assert.equal(db.mb.alice.balance,1150);assert.equal(Object.keys(db.mb.alice.transactions).length,3);
}));
test('invalid key, wrong password and revoked key never activate or credit',()=>withDatabase(async db=>{
 await register();const k=await key();assert.equal((await redeem(k.data.code,'mb',{password:'bad'})).statusCode,401);assert.equal(db.mb.alice.balance,0);
 const id=Object.keys(db.mb.activation_keys)[0];await call({action:'key_revoke',bank:'mb',id},{},{'x-admin-key':adminSecret});assert.equal((await redeem(k.data.code)).data.success,false);assert.equal((await login()).statusCode,403);
 assert.equal((await register('vcb',{activationCode:'VCB-invalid'})).data.success,false);assert.equal(db.vcb.alice,undefined);
}));
test('registration validates credentials and identity uniqueness within the selected bank',()=>withDatabase(async db=>{
 for(const change of [{username:'__proto__'},{username:'activation_keys'},{password:'short'},{accountNumber:'abc'},{otp:'1'},{pin:'12'},{bank:'wrong'}])assert.equal((await register('mb',change)).data.success,false);
 await register();assert.equal((await register('mb',{username:'charlie'})).statusCode,409);assert.equal((await register()).statusCode,409);assert.equal((await register('vcb')).statusCode,201);
}));
test('register with a valid key activates atomically, while no-ETag or failed writes fail closed',async()=>{
 await withDatabase(async db=>{const k=await key();const result=await register('mb',{activationCode:k.data.code});assert.equal(result.data.activated,true);assert.equal(db.mb.alice.balance,1000);});
 for(const options of [{noEtag:true},{failWrites:true}])await withDatabase(async db=>{const r=await register();assert.equal(r.data.success,false);assert.equal(db.mb.alice,undefined);},{mb:{},vcb:{}},options);
});
test('money keys reject invalid amounts and overflow without consuming the key',()=>withDatabase(async db=>{
 for(const amount of [0,-1,1.5,'bad',Number.MAX_SAFE_INTEGER+1])assert.equal((await key('mb',amount)).data.success,false);
 await register();await redeem((await key('mb',Number.MAX_SAFE_INTEGER)).data.code);const k=await key('mb',1);assert.equal((await redeem(k.data.code)).data.success,false);assert.equal(db.mb.alice.balance,Number.MAX_SAFE_INTEGER);const id=createHash('sha256').update(k.data.code).digest('hex');assert.equal(db.mb.activation_keys[id].usedAt,undefined);
}));
test('missing server credentials or admin configuration never falls back to a public database or hardcoded key',()=>withDatabase(async db=>{
 delete process.env.ADMIN_KEY;assert.equal((await key()).statusCode,503);delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;assert.equal((await register()).statusCode,503);assert.deepEqual(db,{mb:{},vcb:{}});
}));
test('customer page contains MB/VCB choices and separate OTP/PIN fields; admin exposes keys only',async()=>{
 const member=await fs.readFile(new URL('../index.html',import.meta.url),'utf8'),admin=await fs.readFile(new URL('../admin.html',import.meta.url),'utf8');
 for(const id of ['login-bank','reg-bank']){const select=member.match(new RegExp('<select[^>]*id="'+id+'"[^>]*>(.*?)</select>'));assert.ok(select);assert.ok(select[1].includes('value="mb"'));assert.ok(select[1].includes('value="vcb"'));}
 for(const id of ['reg-user','reg-pass','reg-otp','reg-pin','reg-acc','account-code'])assert.ok(member.includes('id="'+id+'"'));
 assert.ok(admin.includes('id="admin-create-key-form"'));assert.ok(admin.includes('id="key-amount"'));assert.equal(/id="(?:new-pass|new-otp|new-bal|btn-create-acc|deposit-amount)"/.test(admin),false);
});

test('pending customer can log into web and enter a code, but the web session cannot bypass native app activation',()=>withDatabase(async db=>{
 await register('mb');const signed=await webLogin('mb');assert.equal(signed.data.success,true);const token=signed.data.token;
 const profile=await api('mb','api/app/user-bank-account',token);assert.equal(profile.statusCode,200);assert.equal(profile.data.account.activated,false);assert.equal(profile.data.balance,0);
 assert.equal((await call({portalAccess:true},{mbRoute:'api/app/user-bank-account'},{authorization:'Bearer '+token},'GET')).statusCode,401);
 assert.equal((await api('mb','api/app/transfer',token,{amount:1},'POST')).statusCode,401);
 assert.equal((await call({action:'redeem',bank:'mb',activationCode:'MB-test'})).statusCode,401);
 const code=(await key()).data.code;const activated=await call({action:'redeem',bank:'mb',activationCode:code,username:'someone_else'},{},{authorization:'Bearer '+token});assert.equal(activated.data.success,true);assert.equal(db.mb.alice.balance,1000);assert.equal(db.mb.someone_else,undefined);
 assert.equal((await login('mb')).data.success,true);const history=await api('mb','api/app/transactions',token);assert.equal(history.data.data[0].description,'Nạp tiền bằng mã');assert.equal(history.data.notice,'MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT');
}));
