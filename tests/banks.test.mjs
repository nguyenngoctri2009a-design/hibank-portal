import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { BANKS, BANK_CATALOG_SOURCE, findBank } from '../lib/banks.js';
import bankHandler from '../api/vietqr-bank-all.js';

test('bank catalog has unique valid recipient codes and six-digit BINs', () => {
  assert.equal(BANKS.length, BANK_CATALOG_SOURCE.count);
  assert.equal(BANKS.length, 78);
  assert.equal(new Set(BANKS.map(bank => bank.code)).size, BANKS.length);
  for (const bank of BANKS) {
    assert.match(bank.code, /^[A-Z0-9]+$/);
    assert.match(bank.bin, /^\d{6}$/);
    assert.ok(bank.name && bank.shortName);
  }
});

test('legacy recipient codes and upstream aliases resolve to the same bank', () => {
  for (const [saved, source, bin] of [['CTG', 'ICB', '970415'], ['AGR', 'VBA', '970405']]) {
    assert.equal(findBank(source)?.code, saved);
    assert.equal(findBank(bin)?.code, saved);
    assert.equal(findBank(saved)?.bin, bin);
  }
  assert.equal(findBank('momo')?.code, 'MOMO');
  assert.equal(findBank('BNP HN')?.code, 'BNPHN');
  assert.equal(findBank('IBK - HCM')?.code, 'IBKHCM');
});

test('bank API serves the complete shared catalog in existing response fields', async () => {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.statusCode = code; return this; }, json(value) { this.data = value; return this; } };
  await bankHandler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.data.success, true);
  assert.deepEqual(res.data.banks, BANKS);
  assert.deepEqual(res.data.data.banks, BANKS);
});

test('member and admin bank selects contain every catalog option', async () => {
  for (const [file, id] of [['index.html', 'rec-bank'], ['admin.html', 'deposit-sender-bank']]) {
    const html = await fs.readFile(new URL('../' + file, import.meta.url), 'utf8');
    const select = html.match(new RegExp('<select[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</select>'));
    assert.ok(select, id);
    assert.equal((select[1].match(/<option /g) || []).length, BANKS.length);
    for (const bank of BANKS) assert.ok(select[1].includes('value="' + bank.code + '"'), bank.code);
    assert.ok(html.includes('const PORTAL_BANKS = '));
  }
});

test('iOS MBBank and MB Bank labels share the MB BIN',()=>{
 for(const alias of ['MBBank','MB Bank','mbbank',' MB Bank ']) {
  assert.equal(findBank(alias)?.code,'MB');
  assert.equal(findBank(alias)?.bin,'970422');
 }
 assert.equal(findBank('NOT A BANK'),undefined);
});
