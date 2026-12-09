import qrHandler from './vietQrDecode.js';
import transferHandler from './app/transfer.js';
import { BANKS, BANK_CATALOG_SOURCE } from '../lib/banks.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Nếu là POST request (giao dịch chuyển tiền từ App MB hoặc VietQR)
  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    if (body?.qrCode || body?.qr_code || (typeof body?.code === 'string' && body.code.startsWith('000201'))) return qrHandler(req, res);
    return transferHandler(req, res);
  }

  const banks = BANKS;

  return res.status(200).json({
    ok: true,
    success: true,
    code: 0,
    catalog: BANK_CATALOG_SOURCE,
    banks,
    data: { banks }
  });
}
