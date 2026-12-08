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
  const recipient = account.recipients?.[bankCode + '_' + query];
  if (recipient && String(recipient.bankCode || 'MB') === bankCode) return String(recipient.customerName || recipient.accountName || '').trim().toUpperCase() || null;
  const legacy = account.recipients?.[query];
  if (legacy && String(legacy.bankCode || 'MB') === bankCode) return String(legacy.customerName || legacy.accountName || '').trim().toUpperCase() || null;
  if (bankCode === String(account.bankCode || 'MB') && String(account.STK || account.accountNumber || account.stk || '') === query) {
    return String(account.customerName || account.accountName || '').trim().toUpperCase() || null;
  }
  return null;
}

export default async function handler(req, res) {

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
  const bankCode = String(body.bank_code || body.bankCode || b.bank_code || b.bankCode || req.query?.bank_code || req.query?.bankCode || 'MB').toUpperCase();

  if (!accNum) {
    return res.status(200).json({
      success: false,
      code: 1,
      status: 'error',
      message: 'Vui lòng nhập số tài khoản',
      account_name: 'Tài khoản không tồn tại',
      accountName: 'Tài khoản không tồn tại',
      customerName: 'Tài khoản không tồn tại',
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
      account_name: 'Tài khoản không tồn tại',
      accountName: 'Tài khoản không tồn tại',
      customerName: 'Tài khoản không tồn tại',
      customer_name: 'Tài khoản không tồn tại',
      beneficiaryName: 'Tài khoản không tồn tại',
      beneficiary_name: 'Tài khoản không tồn tại',
      receiverName: 'Tài khoản không tồn tại',
      receiver_name: 'Tài khoản không tồn tại',
      fullName: 'Tài khoản không tồn tại',
      full_name: 'Tài khoản không tồn tại',
      name: 'Tài khoản không tồn tại',
      bank_code: bankCode,
      bankCode: bankCode,
      data: null
    });
  }

  const bankNameMap = {
    'MB': 'NGAN HANG TMCP QUAN DOI (MB)',
    'VCB': 'NGAN HANG TMCP NGOAI THUONG VIET NAM (VIETCOMBANK)',
    'TCB': 'NGAN HANG TMCP KY THUONG VIET NAM (TECHCOMBANK)',
    'CTG': 'NGAN HANG TMCP CONG THUONG VIET NAM (VIETINBANK)',
    'BIDV': 'NGAN HANG TMCP DAU TU VA PHAT TRIEN VIET NAM',
    'VPB': 'NGAN HANG TMCP VIET NAM THINH VUONG (VPBANK)',
    'ACB': 'NGAN HANG TMCP A CHAU (ACB)',
    'TPB': 'NGAN HANG TMCP TIEN PHONG (TPBANK)',
    'STB': 'NGAN HANG TMCP SAIGON THUONG TIN (SACOMBANK)',
    'VIB': 'NGAN HANG TMCP QUOC TE VIET NAM (VIB)',
    'SHB': 'NGAN HANG TMCP SAI GON - HA NOI (SHB)',
    'MSB': 'NGAN HANG TMCP HANG HAI VIET NAM (MSB)',
    'HDB': 'NGAN HANG TMCP PHAT TRIEN TP.HCM (HDBANK)',
    'OCB': 'NGAN HANG TMCP PHUONG DONG (OCB)',
    'LPB': 'NGAN HANG TMCP LOC PHAT VIET NAM (LPBANK)'
  };

  const fullBankName = bankNameMap[bankCode] || `NGAN HANG ${bankCode}`;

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
