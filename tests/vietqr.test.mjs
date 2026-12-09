import test from 'node:test';
import assert from 'node:assert/strict';
import { BANKS } from '../lib/banks.js';
import { crc16, decodeVietQR } from '../lib/vietqr.js';
const field = (id, text) => id + String(text.length).padStart(2, '0') + text;
function qr(bin, account, extra = '') {
  const merchant = field('00', 'A000000727') + field('01', field('00', bin) + field('01', account)) + field('02', 'QRIBFTTA');
  const raw = field('00', '01') + field('01', '12') + field('38', merchant) + field('53', '704') + field('58', 'VN') + extra + '6304';
  return raw + crc16(raw);
}
test('CRC implementation matches the independent CCITT-FALSE reference vector', () => assert.equal(crc16('123456789'), '29B1'));
test('QR decoding supports all catalog BINs and preserves leading account zeros', () => {
  for (const bank of BANKS) {
    const result = decodeVietQR(qr(bank.bin, '0012345678'));
    assert.equal(result.bank.bin, bank.bin);
    assert.equal(result.accountNumber, '0012345678');
  }
});
test('QR returns optional amount and transfer note without trusting merchant name', () => {
  const result = decodeVietQR(qr('970422', '00123', field('54', '20000') + field('59', 'UNTRUSTED NAME') + field('62', field('08', 'Noi dung'))));
  assert.equal(result.amount, 20000);
  assert.equal(result.description, 'Noi dung');
  assert.equal(result.customerName, undefined);
});
test('invalid checksum, unknown bank, non-VietQR data and truncated TLV fail closed', () => {
  const good = qr('970422', '00123');
  assert.throws(() => decodeVietQR(good.slice(0, -4) + '0000'));
  assert.throws(() => decodeVietQR(qr('999999', '00123')));
  assert.throws(() => decodeVietQR('https://example.org/00123'));
  const raw = good.slice(0, -8) + '6299bad6304';
  assert.throws(() => decodeVietQR(raw + crc16(raw)));
});
