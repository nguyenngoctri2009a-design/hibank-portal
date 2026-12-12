import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import dispatch from '../api/dispatch.js';
import {withDatabase,response,adminSecret} from './database-fixture.mjs';
import {sealKeyCode,openKeyCode} from '../lib/key-vault.js';
async function call(action,fields={},bank='mb',secret=adminSecret){const res=response();await dispatch({method:'POST',body:{action,bank,...fields},query:{},headers:{'x-admin-key':secret}},res);return res;}
const identity=code=>createHash('sha256').update(code).digest('hex');
test('new keys are encrypted at rest and only administrators can retrieve a complete code',()=>withDatabase(async db=>{
 const created=await call('key_create',{amount:100});assert.equal(created.statusCode,201);const code=created.data.code,id=identity(code);
 assert.ok(db.mb.activation_keys[id].sealedCode.startsWith('v1.'));assert.equal(JSON.stringify(db).includes(code),false);
 const list=await call('key_list');assert.equal(list.data.keys[0].canCopy,true);assert.equal(JSON.stringify(list.data).includes(code),false);assert.equal(JSON.stringify(list.data).includes('sealedCode'),false);
 const denied=await call('key_copy',{id},'mb','wrong');assert.equal(denied.statusCode,401);assert.equal(denied.data.code,undefined);
 const copied=await call('key_copy',{id});assert.equal(copied.data.code,code);assert.equal(copied.headers['Cache-Control'],'no-store');
 assert.equal((await call('key_copy',{id},'vcb')).statusCode,404);
 const sealed=db.mb.activation_keys[id].sealedCode;assert.throws(()=>openKeyCode(sealed,'vcb',id));assert.throws(()=>openKeyCode(sealed,'mb','0'.repeat(64)));
 const encrypted=sealKeyCode(code,'mb',id);assert.notEqual(encrypted,sealed);
}));
test('legacy hashes cannot be recovered and malformed or tampered vault values fail closed',()=>withDatabase(async db=>{
 const created=await call('key_create',{amount:10}),id=identity(created.data.code);delete db.mb.activation_keys[id].sealedCode;
 assert.equal((await call('key_copy',{id})).statusCode,409);assert.equal((await call('key_list')).data.keys[0].canCopy,false);
 db.mb.activation_keys[id].sealedCode='v1.invalid.invalid.invalid';const bad=await call('key_copy',{id});assert.equal(bad.statusCode,503);assert.equal(bad.data.code,undefined);
 delete process.env.KEY_VAULT_SECRET;assert.equal((await call('key_create',{amount:10})).statusCode,503);
}));
test('deleting an unused key revokes it, removes the vault and retains historical counts',()=>withDatabase(async db=>{
 const created=await call('key_create',{amount:200}),code=created.data.code,id=identity(code);
 assert.equal((await call('key_delete',{id})).statusCode,400);assert.equal(db.mb.activation_keys[id].deletedAt,undefined);
 assert.equal((await call('key_delete',{id,confirmKey:id},'mb','wrong')).statusCode,401);
 assert.equal((await call('key_delete',{id,confirmKey:id})).statusCode,200);
 const deleted=db.mb.activation_keys[id];assert.ok(deleted.deletedAt);assert.ok(deleted.revokedAt);assert.equal(deleted.sealedCode,undefined);
 assert.equal((await call('key_copy',{id})).statusCode,404);assert.equal((await call('key_delete',{id,confirmKey:id})).statusCode,200);
 const list=await call('key_list');assert.equal(list.data.keys.length,1);assert.equal(list.data.keys[0].deletedAt,deleted.deletedAt);
 const result=await call('register',{username:'testuser',password:'testpassword123',accountNumber:'123456',customerName:'DEMO',otp:'123456',pin:'123456',activationCode:code});assert.equal(result.data.success,false);assert.equal(db.mb.testuser,undefined);
}));
test('deleting a used key preserves credited balance and transaction history',()=>withDatabase(async db=>{
 const created=await call('key_create',{amount:300}),code=created.data.code,id=identity(code);
 const registered=await call('register',{username:'testuser',password:'testpassword123',accountNumber:'123456',customerName:'DEMO',otp:'123456',pin:'123456',activationCode:code});assert.equal(registered.statusCode,201);
 const before=structuredClone(db.mb.testuser);assert.equal((await call('key_delete',{id,confirmKey:id})).statusCode,200);
 assert.deepEqual(db.mb.testuser,before);assert.equal(db.mb.testuser.balance,300);assert.ok(db.mb.activation_keys[id].usedAt);assert.equal(db.mb.activation_keys[id].revokedAt,undefined);
}));
