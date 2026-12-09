import { findBank } from './banks.js';

export function crc16(value) {
  let crc = 0xffff;
  for (const byte of Buffer.from(value, 'utf8')) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(value) {
  const fields = Object.create(null);
  let cursor = 0;
  while (cursor < value.length) {
    const header = value.slice(cursor, cursor + 4);
    if (!/^\d{4}$/.test(header)) throw new Error('Cấu trúc QR không hợp lệ');
    const key = header.slice(0, 2), length = Number(header.slice(2));
    cursor += 4;
    if (!length || cursor + length > value.length || Object.hasOwn(fields, key)) throw new Error('Độ dài hoặc trường QR không hợp lệ');
    fields[key] = value.slice(cursor, cursor + length);
    cursor += length;
  }
  return fields;
}

export function decodeVietQR(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 4096 || !raw.startsWith('000201')) throw new Error('Mã không phải VietQR chuyển khoản');
  if (!/6304[0-9A-Fa-f]{4}$/.test(raw) || crc16(raw.slice(0, -4)) !== raw.slice(-4).toUpperCase()) throw new Error('Mã QR sai checksum');
  const fields = tlv(raw);
  if (fields['00'] !== '01' || fields['53'] !== '704' || fields['58'] !== 'VN') throw new Error('Mã QR không thuộc chuyển khoản VND tại Việt Nam');
  const merchant = tlv(fields['38'] || '');
  if (merchant['00'] !== 'A000000727' || !['QRIBFTTA', 'QRIBFTTC'].includes(merchant['02'])) throw new Error('Mã QR không chứa tài khoản chuyển khoản NAPAS');
  const target = tlv(merchant['01'] || '');
  const bank = findBank(target['00']);
  if (!bank) throw new Error('Chưa hỗ trợ ngân hàng trong mã QR');
  const accountNumber = target['01'] || '';
  if (!/^\d{1,34}$/.test(accountNumber)) throw new Error('Số tài khoản trong QR không hợp lệ');
  const amountText = fields['54'] || '0';
  const amount = Number(amountText);
  if (!/^\d+(?:\.0{1,2})?$/.test(amountText) || !Number.isSafeInteger(amount) || amount < 0) throw new Error('Số tiền trong QR không hợp lệ');
  const additional = fields['62'] ? tlv(fields['62']) : {};
  return { bank, accountNumber, amount, description: additional['08'] || '' };
}
