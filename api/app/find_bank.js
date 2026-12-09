import { attachLookupDiagnostics } from '../../lib/lookup-diagnostics.js';
import { findBank } from '../../lib/banks.js';
import { authenticatedAccount, loadAccounts } from '../../lib/session.js';
/**
 * MB Bank Find Bank & Beneficiary Lookup API
 * SINGLE SOURCE OF TRUTH: Firebase Realtime Database
 * Tra cứu 100% qua Firebase Realtime Database (không dùng dữ liệu ảo)
 */

const FIREBASE_BASE = 'https://sfsdfsf-c4c13-default-rtdb.asia-southeast1.firebasedatabase.app';
const FIREBASE_URL = `${FIREBASE_BASE}/mbbank`;

async function lookupFirebaseRecipient(query, bankCode, owner) {
  const response = await fetch(FIREBASE_BASE + '/.json?ts=' + Date.now(), { cache: 'no-store' });
  if (!response.ok) throw new Error('Không tải được danh bạ');
  const root = (await response.json()) || {};
  const folder = String(owner || '').trim();
  const account = root[folder];
  if (!account || typeof account !== 'object') return null;
  const entries = Object.entries(account.recipients || {});
  const matches = entries.filter(([key,item]) => {
    if (!item || typeof item !== 'object') return false;
    const number = String(item.accountNumber || item.account_number || (key === query ? key : key.slice(key.indexOf('_') + 1)));
    return number === query && findBank(item.bankCode || 'MB')?.code === bankCode;
  });
  const canonical = matches.find(([key,item])=>key===bankCode+'_'+query && item.bankCode===bankCode);
  const names = new Set((canonical ? [canonical] : matches).map(([,item])=>String(item.customerName || item.accountName || '').trim().toUpperCase()).filter(Boolean));
  if (names.size > 1) throw new Error('Danh bạ có nhiều tên cho cùng ngân hàng và STK. Kiểm tra lại người nhận.');
  if (names.size === 1) return [...names][0];
  if (bankCode === (findBank(account.bankCode || 'MB')?.code || '') && String(account.STK || account.accountNumber || account.stk || '') === query) {
    return String(account.customerName || account.accountName || '').trim().toUpperCase() || null;
  }
  return null;
}

export default async function handler(req, res) {
  attachLookupDiagnostics(req, res, 'manual');

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  let urlParams = {};
  try {
    const parsed = new URL(req.url || '', 'http://localhost');
    for (const [k, v] of parsed.searchParams.entries()) {
      urlParams[k] = v;
    }
  } catch(e) {}

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch(e) { body = {}; }
  }
  body = body || {};
  const b = (body && typeof body.data === 'object') ? body.data : body;

  const accNum = String(
    body.account ||
    body.accountNumber ||
    body.account_number ||
    body.toAccount ||
    body.to_account ||
    body.recipient_account ||
    body.recipientAccount ||
    body.recipient_account_number ||
    body.recipientAcc ||
    body.recipient_acc ||
    body.receiver_account ||
    body.receiverAccount ||
    body.beneficiary_account ||
    body.beneficiaryAccount ||
    body.account_number ||
    body.accountNumber ||
    body.stk ||
    body.acc ||
    b.recipient_account ||
    b.recipientAccount ||
    b.recipient_account_number ||
    b.recipientAcc ||
    b.recipient_acc ||
    b.receiver_account ||
    b.receiverAccount ||
    b.beneficiary_account ||
    b.beneficiaryAccount ||
    b.account_number ||
    b.accountNumber ||
    b.stk ||
    b.acc ||
    req.query?.recipient_account ||
    req.query?.recipientAccount ||
    req.query?.account_number ||
    req.query?.accountNumber ||
    req.query?.stk ||
    req.query?.acc ||
    req.query?.account ||
    req.query?.toAccount ||
    req.query?.to_account ||
    urlParams.account ||
    urlParams.stk ||
    urlParams.acc ||
    urlParams.account_number ||
    urlParams.accountNumber ||
    urlParams.toAccount ||
    urlParams.to_account ||
    urlParams.recipient_account ||
    ''
  ).trim();

  const clean = accNum;
  const rawBank = String(body.bank_code || body.bankCode || b.bank_code || b.bankCode || req.query?.bank_code || req.query?.bankCode || 'MB').trim();
  const bankCode = findBank(rawBank)?.code || rawBank.toUpperCase();

  if (!accNum) {
    return res.status(200).json({
      success: false,
      code: 1,
      status: 'error',
      message: 'Vui lòng nhập số tài khoản',
      account_name: '',
      accountName: '',
      customerName: '',
      data: null
    });
  }

  let resolvedName = null;
  try {
    const { accountsMap } = await loadAccounts();
    const owner = body.owner || b.owner || req.query?.owner || urlParams.owner || '';
    const account = await authenticatedAccount(req, accountsMap, owner, '');
    if (!account) return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập đúng tài khoản' });
    resolvedName = await lookupFirebaseRecipient(accNum, bankCode, account._folder);
  } catch (error) { return res.status(503).json({ success: false, message: error.message }); }

  if (!resolvedName) {
    return res.status(200).json({
      success: false,
      code: 1,
      status: 'error',
      message: 'Tài khoản không tồn tại',
      account_number: accNum,
      accountNumber: accNum,
      stk: accNum,
      account_name: '',
      accountName: '',
      customerName: '',
      customer_name: '',
      beneficiaryName: '',
      beneficiary_name: '',
      receiverName: '',
      receiver_name: '',
      fullName: '',
      full_name: '',
      name: '',
      bank_code: bankCode,
      bankCode: bankCode,
      data: null
    });
  }

  const fullBankName = findBank(bankCode)?.name || `NGAN HANG ${bankCode}`;

  const payload = {
    account_number: clean,
    accountNumber: clean,
    stk: clean,
    account_name: resolvedName,
    accountName: resolvedName,
    customerName: resolvedName,
    customer_name: resolvedName,
    beneficiaryName: resolvedName,
    beneficiary_name: resolvedName,
    receiverName: resolvedName,
    receiver_name: resolvedName,
    fullName: resolvedName,
    full_name: resolvedName,
    name: resolvedName,
    bank_code: bankCode,
    bankCode: bankCode,
    bank_name: fullBankName,
    bankName: fullBankName,
    status: 'ACTIVE'
  };

  return res.status(200).json({
    success: true,
    code: 0,
    status: 'success',
    data: payload,
    result: payload,
    ...payload
  });
}
