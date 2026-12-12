import login from '../api/auth/login.js';
import profile from '../api/app/user-bank-account.js';
import history from '../api/app/transactions.js';
import transfer from '../api/app/transfer.js';
import lookup from '../api/app/find_bank.js';
import qrDecode from '../api/vietQrDecode.js';
import { findBank } from './banks.js';
import { createVietQR } from './vietqr.js';
import { markSimulationResponse } from './session.js';

// Compatibility boundary for the compiled VCB DEMO client. All account state
// stays in the same authenticated server handlers used by the MB demo and web.
export async function capture(handler, req) {
  let status = 200, payload;
  const headers = {};
  const response = { setHeader(k,v) { headers[k] = v; }, status(s) { status = s; return this; }, json(v) { payload = v; return this; }, end() { return this; } };
  await handler(req, response);
  return { status, payload, headers };
}
export function vcbAccount(a) {
  return { id: a.id, bank_username: a.username, bank_number: a.account_number,
    name: a.customerName || a.name, phone: a.phone, type: 'VCB', bank_type: 'VCB',
    account_balance: a.balance, password_level_two: a.pin, image: '', avatar: '',
    unlock_permanent: true, simulation: true };
}
export function vcbTransaction(t) {
  const incoming = t.type === 'IN';
  return { ...t, is_income: incoming, bank_name: findBank(t.counterparty_bank)?.name || t.counterparty_bank || '',
    created_at_fm: t.created_at || t.timestamp || '', note: t.description || '', transaction_note: t.description || '', account_number: t.account_number,
    account_balance: t.balance, transaction_code: t.id, reference: t.id,
    from_name: incoming ? t.counterparty_name || '' : '', from_number: incoming ? t.counterparty_account || '' : '',
    recipient_name: incoming ? '' : t.counterparty_name || '',
    recipient_account_number: incoming ? '' : t.counterparty_account || '', simulation: true };
}
export default async function handler(req, res) {
  markSimulationResponse(res);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-pin');
  if (req.method === 'OPTIONS') return res.status(204).end();
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ success: false, message: 'JSON không hợp lệ' }); } }
  const rawRoute = req.query?.vcbRoute ?? new URL(req.url || '/vcb', 'https://demo.invalid').pathname.replace(/^\/vcb\/?/, '');
  const route = (Array.isArray(rawRoute) ? rawRoute.join('/') : String(rawRoute)).replace(/^\/+|\/+$/g, '');
  // IncomingMessage exposes headers via its prototype. Object spread alone
  // drops authentication on the real server even though plain-object tests pass.
  const request = { method: req.method, url: req.url, headers: req.headers || {}, body, query: { ...req.query } };
  delete request.query.vcbRoute;
  // This public operation only constructs a QR payload from caller-supplied
  // data; it never looks up an account, writes a balance or returns a profile.
  if (!route || route === 'qr') {
    if (req.method !== 'POST') return res.status(405).json({ success: false });
    try {
      const qrCode = createVietQR(body.acqId, body.accountNo, body.accountName, { amount: body.amount, description: body.addInfo });
      return res.status(200).json({ success: true, code: '00', simulation: true, data: { qrCode } });
    } catch (error) { return res.status(400).json({ success: false, code: '99', message: error.message }); }
  }
  if (route === 'api/auth/login') {
    if (req.method !== 'POST') return res.status(405).json({ success: false });
    const r = await capture(login, request);
    if (!r.payload?.success) return res.status(r.status).json(r.payload);
    const a = vcbAccount(r.payload.account);
    return res.status(200).json({ success: true, token: r.payload.token, access_token: r.payload.token,
      simulation: true, notice: 'MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT', data: { ...a, active_bank_acount: a } });
  }
  if (route === 'api/app/find_bank') {
    const r = await capture(lookup, request);
    return res.status(r.status).json({ ...r.payload, code: r.payload?.success ? '00' : '99', simulation: true });
  }
  if (route === 'vietQrDecode') {
    const r = await capture(qrDecode, request);
    return res.status(r.status).json(r.payload?.success ? { ...r.payload, data: { ...r.payload.data, bankBin: r.payload.data.bin } } : r.payload);
  }
  const allowed = ['api/user/me', 'api/app/user-bank-account', 'api/user/me/key-status', 'api/app/transactions', 'api/app/transfer'];
  if (!allowed.includes(route)) return res.status(404).json({ success: false, message: 'Không có API mô phỏng này' });
  if (route === 'api/app/transfer' && req.method !== 'POST') return res.status(405).json({ success: false });
  // Validate the session before exposing any account details, including status.
  const p = await capture(profile, { ...request, method: 'GET', body: {} });
  if (!p.payload?.success) return res.status(p.status).json(p.payload);
  const a = vcbAccount(p.payload.account);
  const requestedId = request.query.user_bank_account_id;
  if (requestedId !== undefined && String(requestedId) !== String(a.id)) return res.status(403).json({ success: false, message: 'Sai tài khoản nguồn' });
  if (route === 'api/user/me') return res.status(200).json({ success: true, simulation: true, data: { ...a, active_bank_acount: a } });
  if (route === 'api/app/user-bank-account') return res.status(200).json({ success: true, simulation: true, data: [a] });
  if (route === 'api/user/me/key-status') return res.status(200).json({ success: true, simulation: true,
    data: { is_active: true, is_linked: true, expire_time: new Date(Date.now() + 86400000).toISOString(), message: 'Tài khoản mô phỏng' } });
  if (route === 'api/app/transactions') {
    const r = await capture(history, { ...request, method: 'GET', body: {} });
    return res.status(r.status).json(r.payload?.success ? { ...r.payload, data: r.payload.data.map(vcbTransaction), simulation: true } : r.payload);
  }
  const bank = findBank(body.bank?.code) || findBank(body.bank?.shortName) || findBank(body.bank?.bin) || findBank(body.bank_code_id);
  if (!bank) return res.status(400).json({ success: false, message: 'Ngân hàng người nhận không hợp lệ' });
  const r = await capture(transfer, { ...request, body: { ...body, bank_code: bank.code } });
  if (!r.payload?.success) return res.status(r.status).json(r.payload);
  const d = r.payload.data;
  const transaction = vcbTransaction({ ...d.account_info, id: r.payload.transaction_id, type: 'OUT',
    account_number: a.bank_number, counterparty_name: d.receiverName,
    counterparty_account: d.receiverAccount, counterparty_bank: bank.code, description: d.description, created_at: d.account_info.timestamp });
  const updated = { ...a, account_balance: r.payload.balance };
  return res.status(200).json({ ...r.payload, simulation: true, data: { ...d, success: true,
    account_balance: r.payload.balance, account_info: updated, transaction_info: transaction } });
}
