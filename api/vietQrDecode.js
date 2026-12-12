import { attachLookupDiagnostics } from '../lib/lookup-diagnostics.js';
import { authenticatedAccount, loadAccounts, markSimulationResponse, simulationNotice } from '../lib/session.js';
import { findBank } from '../lib/banks.js';
import { decodeVietQR } from '../lib/vietqr.js';

export default async function handler(req, res) {
  attachLookupDiagnostics(req, res, 'qr');
  markSimulationResponse(res);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ success: false, code: 1, message: 'Chỉ hỗ trợ GET hoặc POST' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
  const nested = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : {};
  const raw = body.qrCode || body.qr_code || body.code || body.content || (typeof body.data === 'string' ? body.data : '') || req.query?.qr || req.query?.code || '';
  // The iOS QR request sends the existing session token in JSON. A supplied
  // Authorization header always takes precedence; invalid headers fail closed.
  const token = typeof body.token === 'string' ? body.token : '';
  const headers = { ...(req.headers || {}) };
  if (!headers.authorization && token) headers.authorization = 'Bearer ' + token;
  let owner;
  try {
    const { accountsMap } = await loadAccounts();
    owner = await authenticatedAccount({ ...req, headers }, accountsMap, '', '');
  } catch { return res.status(503).json({ success: false, code: 1, message: 'Không tải được danh bạ của tài khoản' }); }
  if (!owner) return res.status(401).json({ success: false, code: 1, message: 'Vui lòng đăng nhập lại để quét QR', data: null });
  let decoded;
  try {
    if (raw) decoded = decodeVietQR(raw, { allowAccountAlias: true });
    else {
      const bank = findBank(body.bank_code || body.bankCode || nested.bank_code || req.query?.bank_code);
      const accountNumber = String(body.account_number || body.accountNumber || body.stk || nested.account_number || req.query?.account_number || '').trim();
      if (!bank || !/^\d{1,34}$/.test(accountNumber)) throw new Error('Thiếu ngân hàng hoặc số tài khoản hợp lệ');
      decoded = { bank, accountNumber, amount: 0, description: '' };
    }
  } catch (error) { return res.status(400).json({ success: false, code: 1, message: error.message, data: null }); }
  const { bank: decodedBank, amount, description, qrAlias } = decoded;
  let accountNumber = decoded.accountNumber;
  let bank = decodedBank;
  // Never search global contacts or another account's address book. Do not use
  // merchant-name text from the QR as proof of a saved recipient's identity.
  const entries = owner.recipients && typeof owner.recipients === 'object' ? Object.entries(owner.recipients) : [];
  const matches = entries.filter(([key, item]) => {
    if (!item || typeof item !== 'object') return false;
    const number = String(item.accountNumber || item.account_number || (key === accountNumber ? key : key.slice(key.indexOf('_') + 1)));
    return (qrAlias ? item.qrAlias === qrAlias : number === accountNumber) && findBank(item.bankCode || 'MB')?.bin === bank.bin;
  });
  const names = new Set(matches.map(([, item]) => String(item.customerName || item.accountName || '').trim().toUpperCase()).filter(Boolean));
  if (names.size > 1 || (qrAlias && new Set(matches.map(([,item])=>String(item.accountNumber || ''))).size > 1)) return res.status(200).json({ success: false, code: 1, message: 'Danh bạ có nhiều tên cho cùng ngân hàng và số tài khoản, vui lòng kiểm tra lại', data: null });
  const recipient = matches[0]?.[1];
  const customerName = String(recipient?.customerName || recipient?.accountName || '').trim().toUpperCase();
  if (!customerName) return res.status(200).json({ success: false, code: 1, message: qrAlias ? 'QR MB này chưa được liên kết. Thêm ảnh QR vào danh bạ trên web trước.' : 'Chưa lưu người nhận này trong danh bạ của bạn', account_number: accountNumber, bank_code: bank.code, data: null });
  if (qrAlias) {
    accountNumber = String(recipient.accountNumber || '');
    if (!/^\d{1,34}$/.test(accountNumber)) return res.status(200).json({ success:false, code:1, message:'STK liên kết QR không hợp lệ',data:null });
  }
  bank = findBank(recipient.bankCode || bank.code) || bank;
  const payload = {
    bank_code: bank.code, bankCode: bank.code, bin: bank.bin,
    bank_name: bank.name, bankName: bank.name,
    account_number: accountNumber, accountNumber, stk: accountNumber,
    customer_name: customerName, customerName, account_name: customerName, accountName: customerName,
    beneficiary_name: customerName, beneficiaryName: customerName, name: customerName,
    amount, so_tien: amount, description, noi_dung: description, note: description,
    simulation: true, notice: simulationNotice
  };
  return res.status(200).json({ success: true, code: 0, status: 'success', data: payload, result: payload, ...payload });
}
