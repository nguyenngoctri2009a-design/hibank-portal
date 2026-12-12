import test from 'node:test';
import assert from 'node:assert/strict';
import {isExpiredPending,removeExpiredPending,cleanupExpiredPending,PENDING_LIFETIME_MS} from '../lib/pending-accounts.js';
import {withBank} from '../lib/database.js';
import {issueSession} from '../lib/session.js';
import {withDatabase,response,adminSecret} from './database-fixture.mjs';
import dispatch from '../api/dispatch.js';
const now=Date.now(),old=new Date(now-PENDING_LIFETIME_MS-1000).toISOString();
const pending=(createdAt=old)=>({TK:'old',MK:'Test password 123',STK:'00123456',customerName:'TEST',active:false,activationCreditTotal:0,balance:0,createdAt});
test('24h boundary is exact and missing/ambiguous/previously activated records are preserved',()=>{
 assert.equal(isExpiredPending(pending(new Date(now-PENDING_LIFETIME_MS+1).toISOString()),now),false);
 assert.equal(isExpiredPending(pending(new Date(now-PENDING_LIFETIME_MS).toISOString()),now),true);
 for(const extra of [{active:true,locked:true},{activatedAt:old},{activationCreditTotal:10},{activationCreditTotal:'10'},{active:undefined},{createdAt:'bad'},{createdAt:null},{transactions:{'ACT-test':{}}}])assert.equal(isExpiredPending({...pending(),...extra},now),false);
 assert.equal(isExpiredPending(pending(new Date(now+1000).toISOString()),now),false);
});
test('only expired pending accounts and their sessions are removed; keys stay intact',()=>{
 const root={old:pending(),fresh:pending(new Date(now).toISOString()),active:{...pending(),active:true,activationCreditTotal:100},activation_keys:{keep:{amount:100}},mbbank:{auth_sessions:{oldSession:{owner:'old'},activeSession:{owner:'active'}}}};
 assert.deepEqual(removeExpiredPending(root,now),{deleted:1,sessions:1});assert.equal(root.old,undefined);assert.ok(root.fresh);assert.ok(root.active);assert.ok(root.mbbank.auth_sessions.activeSession);assert.ok(root.activation_keys.keep);
});
test('database cleanup is idempotent, protected by ETag and leaves the other bank alone',()=>withDatabase(async db=>{
 const first=await withBank('mb',()=>cleanupExpiredPending({now}));assert.equal(first.deleted,1);assert.equal(db.mb.old,undefined);assert.ok(db.vcb.old);
 const second=await withBank('mb',()=>cleanupExpiredPending({now}));assert.equal(second.deleted,0);
},{mb:{old:pending()},vcb:{old:pending()}}));
test('activation racing cleanup wins after compare-and-swap retry',()=>withDatabase(async db=>{
 const mock=globalThis.fetch;let raced=false;
 globalThis.fetch=async(url,init)=>{if(init?.method==='PUT'&&String(url).includes('/mb/.json')&&!raced){raced=true;Object.assign(db.mb.old,{active:true,activationCreditTotal:100,activatedAt:new Date(now).toISOString()});}return mock(url,init);};
 const result=await withBank('mb',()=>cleanupExpiredPending({now}));assert.equal(result.deleted,0);assert.equal(db.mb.old.active,true);assert.equal(db.mb.old.activationCreditTotal,100);
},{mb:{old:pending()},vcb:{}}));
test('cleanup refuses writes without an ETag',()=>withDatabase(async db=>{
 await assert.rejects(()=>withBank('mb',()=>cleanupExpiredPending({now})),/phiên bản/);assert.ok(db.mb.old);
},{mb:{old:pending()},vcb:{}},{noEtag:true}));
test('authenticated account list cleans old pending accounts but keeps activated locked accounts',()=>withDatabase(async db=>{
 const res=response();await dispatch({method:'POST',headers:{'x-admin-key':adminSecret},query:{},body:{bank:'mb',action:'account_list'}},res);
 assert.equal(res.statusCode,200);assert.equal(db.mb.old,undefined);assert.equal(res.data.accounts.length,1);assert.equal(res.data.accounts[0].username,'active');
},{mb:{old:pending(),active:{...pending(),TK:'active',active:true,activationCreditTotal:100,locked:true}},vcb:{}}));
test('expired portal sessions cannot redeem activation keys',()=>withDatabase(async db=>{
 const account={...pending(new Date().toISOString()),_folder:'old'};
 const token=await withBank('mb',()=>issueSession(account,{scope:'portal'}));db.mb.old.createdAt=old;
 const res=response();await dispatch({method:'POST',headers:{authorization:'Bearer '+token},query:{},body:{bank:'mb',action:'redeem',activationCode:'MB-invalid-code'}},res);
 assert.equal(res.statusCode,401);assert.equal(db.mb.old,undefined);assert.equal(Object.keys(db.mb.mbbank.auth_sessions).length,0);
},{mb:{old:pending(new Date().toISOString())},vcb:{}}));
test('maintenance route requires the cron secret and returns counts only',()=>withDatabase(async db=>{
 const previous=process.env.CRON_SECRET;process.env.CRON_SECRET='unit-test-cron-secret-not-production';
 try{
  const bad=response();await dispatch({method:'GET',headers:{},query:{cleanupPending:'1'},body:{}},bad);assert.equal(bad.statusCode,401);assert.ok(db.mb.old);
  const good=response();await dispatch({method:'GET',headers:{authorization:'Bearer '+process.env.CRON_SECRET},query:{cleanupPending:'1'},body:{}},good);assert.equal(good.statusCode,200);assert.equal(db.mb.old,undefined);assert.equal(db.vcb.old,undefined);assert.equal(good.data.results.length,2);assert.equal(JSON.stringify(good.data).includes('Test password'),false);
 }finally{if(previous===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=previous;}
},{mb:{old:pending()},vcb:{old:pending()}}));
