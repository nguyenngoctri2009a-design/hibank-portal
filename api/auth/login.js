import {cleanupExpiredPending,isExpiredPending} from '../../lib/pending-accounts.js';
import { verifyPassword, isActivated } from '../../lib/credentials.js';
import { databaseBase, databaseFetch } from '../../lib/database.js';
import { issueSession, markSimulationResponse } from '../../lib/session.js';
/**
 * MB Bank Authentication API
 * SINGLE SOURCE OF TRUTH: Firebase Realtime Database
 */


const IGNORED_ROOT_KEYS = new Set(['mbbank', 'api_logs', 'recipients', 'transactions', 'logs', 'config']);

async function getLiveAccountsMap() {
  const response = await databaseFetch(databaseBase() + '/.json?ts=' + Date.now(), { cache: 'no-store' });
  if (!response.ok) throw new Error('Không đọc được dữ liệu tài khoản');
  const root = (await response.json()) || {};
  const accountsMap = {};
  for (const [key, value] of Object.entries(root)) {
    if (IGNORED_ROOT_KEYS.has(key) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    if ((value.TK || value.username || value.STK || value.accountNumber) && (value.passwordHash || value.MK || value.password)) {
      accountsMap[key] = { ...value, _folder: key };
    }
  }
  return { accountsMap };
}

function resolveAccount(accountsMap, query) {
  const value = String(query || '').trim().toLowerCase();
  if (!value) return null;
  const entries = Object.entries(accountsMap);
  // Exact usernames take precedence over account numbers and phone numbers.
  const identity = entries.filter(([key, account]) => [key, account.TK, account.username].some(item => item && String(item).toLowerCase() === value));
  if (identity.length) return identity.length === 1 ? identity[0][1] : null;
  const aliases = entries.filter(([, account]) => [account.STK, account.accountNumber, account.stk, account.phone, account.sdt].some(item => item && String(item).toLowerCase() === value));
  return aliases.length === 1 ? aliases[0][1] : null;
}

function buildAccountResponse(acc, token) {
  const folder = acc._folder || acc.TK || acc.username;
  const num = String(acc.STK || acc.accountNumber || acc.stk || folder).trim();
  const name = String(acc.customerName || acc.accountName || acc.TK || folder).trim().toUpperCase();
  const bal = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);
  const otp = String(acc.pin || acc.OTP || acc.otp || '111111').trim();
  const phone = String(acc.phone || acc.sdt || num).trim();
  const tier = acc.tier || 'MB Priority Digital';

  const userAccount = {
    id: 1,
    activated: isActivated(acc),
    activation_required: !isActivated(acc),
    _folder: folder,
    username: acc.TK || acc.username || folder,
    accountNumber: num,
    account_number: num,
    stk: num,
    so_tai_khoan: num,
    accountName: name,
    account_name: name,
    customerName: name,
    customer_name: name,
    fullName: name,
    full_name: name,
    custName: name,
    cust_name: name,
    name: name,
    displayName: name,
    display_name: name,
    ten_khach_hang: name,
    tenKhachHang: name,
    ten_ctk: name,
    clientName: name,
    client_name: name,
    ownerName: name,
    owner_name: name,
    senderName: name,
    sender_name: name,
    cif: num,
    phone: phone,
    sdt: phone,
    balance: bal,
    account_balance: bal,
    available_balance: bal,
    current_balance: bal,
    new_balance: bal,
    so_tien: bal,
    currency: 'VND',
    otp: otp,
    pin: otp,
    digital_otp: otp,
    digitalOtp: otp,
    mb_otp: otp,
    pin_code: otp,
    otp_code: otp,
    pinCode: otp,
    otpCode: otp,
    smart_otp: otp,
    smartOtp: otp,
    tier: tier,
    bankCode: 'MB',
    bank_code: 'MB',
    token: token
  };

  return {
    success: true,
    status: 'success',
    code: 0,
    message: 'Đăng nhập thành công',
    token: token,
    access_token: token,
    account_number: num,
    accountNumber: num,
    account_no: num,
    accountNo: num,
    stk: num,
    so_tai_khoan: num,
    soTaiKhoan: num,
    sotaikhoan: num,
    balance: bal,
    account_balance: bal,
    accountBalance: bal,
    available_balance: bal,
    availableBalance: bal,
    current_balance: bal,
    currentBalance: bal,
    new_balance: bal,
    so_tien: bal,
    sotien: bal,
    soTien: bal,
    currencyEquivalent: bal,
    name: name,
    customerName: name,
    customer_name: name,
    custName: name,
    fullName: name,
    full_name: name,
    accountName: name,
    account_name: name,
    displayName: name,
    display_name: name,
    tenKhachHang: name,
    ten_khach_hang: name,
    ten_ctk: name,
    cif: num,
    phone: phone,
    sdt: phone,
    otp: otp,
    pin: otp,
    digital_otp: otp,
    digitalOtp: otp,
    mb_otp: otp,
    pin_code: otp,
    otp_code: otp,
    pinCode: otp,
    otpCode: otp,
    smart_otp: otp,
    smartOtp: otp,
    tier: tier,
    currency: 'VND',
    bank_code: 'MB',
    bankCode: 'MB',
    category: 'CURRENT',
    account_status: 'ACTIVE',
    user_status: 'ACTIVE',
    status: 'success',
    data: userAccount,
    user: userAccount,
    account: userAccount,
    accounts: [ userAccount ],
    accountList: [ userAccount ],
    account_list: [ userAccount ],
    result: {
      responseCode: '00',
      message: 'Success',
      account_number: num,
      accountNumber: num,
      stk: num,
      balance: bal,
      account_balance: bal,
      accountBalance: bal,
      available_balance: bal,
      availableBalance: bal,
      current_balance: bal,
      currentBalance: bal,
      so_tien: bal,
      soTien: bal,
      data: userAccount,
      user: userAccount,
      account: userAccount,
      accounts: [ userAccount ],
      name: name,
      customerName: name,
      full_name: name,
      fullName: name
    }
  };
}

export default async function handler(req, res) {
  markSimulationResponse(res);
  // Do not send credentials or authentication headers to the request log.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch(e) { body = {}; }
  }
  body = body || {};
  const b = (body && typeof body.data === 'object') ? body.data : body;

  const userParam = String(
    body.username ||
    body.bank_username ||
    body.tk ||
    body.accountNumber ||
    body.account_number ||
    body.stk ||
    body.phone ||
    body.sdt ||
    body.userId ||
    body.user ||
    b.username ||
    b.bank_username ||
    b.tk ||
    b.accountNumber ||
    b.account_number ||
    b.stk ||
    b.phone ||
    b.sdt ||
    b.userId ||
    req.query?.username ||
    req.query?.account_number ||
    req.query?.stk ||
    ''
  ).trim();

  const passParam = String(
    body.passwordLevelTwo ||
    body.password_level_two ||
    body.password ||
    body.mk ||
    body.mat_khau ||
    body.pass ||
    body.pin ||
    b.passwordLevelTwo ||
    b.password_level_two ||
    b.password ||
    b.mk ||
    b.mat_khau ||
    b.pass ||
    b.pin ||
    req.headers['x-password'] ||
    req.headers['x-pin'] ||
    req.query?.password ||
    ''
  );

  if (!userParam || !passParam) {
    return res.status(401).json({ success: false, code: 401, message: 'Vui lòng nhập đầy đủ tài khoản và mật khẩu' });
  }
  try {
    const { accountsMap } = await getLiveAccountsMap();
    const matched = resolveAccount(accountsMap, userParam);
    if (!matched || !verifyPassword(matched, passParam)) {
      return res.status(401).json({ success: false, code: 401, message: 'Tài khoản hoặc mật khẩu không chính xác' });
    }
    if(isExpiredPending(matched)){await cleanupExpiredPending();return res.status(410).json({success:false,code:410,message:'Tài khoản chưa kích hoạt quá 24 giờ đã hết hạn. Vui lòng đăng ký lại.'});}
    if (matched.locked===true) return res.status(403).json({success:false,code:403,message:'Tài khoản đang bị khóa. Liên hệ quản trị viên.'});
    if (!isActivated(matched) && req.portalAccess !== true) return res.status(403).json({ success:false, code:403, message:'Tài khoản chưa nhập key tiền để kích hoạt. Vui lòng kích hoạt trên web.' });
    // Login does not select a shared account for other devices.
    const token = await issueSession(matched, {scope:req.portalAccess === true ? 'portal' : 'app'});
    return res.status(200).json(buildAccountResponse(matched, token));
  } catch (error) {
    return res.status(503).json({ success: false, code: 503, message: 'Không xác thực được tài khoản. Vui lòng thử lại.' });
  }
}
