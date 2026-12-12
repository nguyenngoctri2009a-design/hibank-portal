import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuthorized} from '../lib/activation.js';

test('optional secondary admin secret preserves primary and rejects blank, missing and incorrect keys',()=>{
 const primary=process.env.ADMIN_KEY,secondary=process.env.ADMIN_KEY_SECONDARY;
 try {
  process.env.ADMIN_KEY='test-primary-key-only';
  delete process.env.ADMIN_KEY_SECONDARY;
  assert.equal(adminAuthorized('test-primary-key-only'),true);
  assert.equal(adminAuthorized('test-secondary'),false);
  process.env.ADMIN_KEY_SECONDARY='test-secondary';
  assert.equal(adminAuthorized('test-primary-key-only'),true);
  assert.equal(adminAuthorized('test-secondary'),true);
  for(const value of ['',null,'test-secondar','TEST-SECONDARY',' test-secondary'])assert.equal(adminAuthorized(value),false);
  process.env.ADMIN_KEY_SECONDARY='1234';assert.equal(adminAuthorized('1234'),true);
  process.env.ADMIN_KEY_SECONDARY='';assert.equal(adminAuthorized(''),false);
  process.env.ADMIN_KEY_SECONDARY='123';assert.equal(adminAuthorized('123'),false);
  delete process.env.ADMIN_KEY;assert.throws(()=>adminAuthorized('123'),e=>e.status===503);
 } finally {if(primary===undefined)delete process.env.ADMIN_KEY;else process.env.ADMIN_KEY=primary;if(secondary===undefined)delete process.env.ADMIN_KEY_SECONDARY;else process.env.ADMIN_KEY_SECONDARY=secondary;}
});
