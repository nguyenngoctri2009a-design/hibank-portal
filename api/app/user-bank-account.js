import { isActivated } from '../../lib/credentials.js';
import { databaseBase, databaseFetch } from '../../lib/database.js';
import { authenticatedAccount, loadAccounts as getLiveAccountsMap, markSimulationResponse } from '../../lib/session.js';
/**
 * MB Bank User Bank Account API
 * Returns primary bank account information for App MB
 * SINGLE SOURCE OF TRUTH: Firebase Realtime Database
 */



function mapAccountObject(acc, id = 1, isDefault = true) {
  const folder = acc._folder || acc.TK || acc.username;
  const bal = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);
  const num = String(acc.STK || acc.accountNumber || acc.stk || folder).trim();
  const name = String(acc.customerName || acc.accountName || acc.TK || folder).trim().toUpperCase();
  const user = acc.TK || acc.username || folder;
  const otp = String(acc.pin || acc.OTP || acc.otp || '111111').trim();
  const phone = String(acc.phone || acc.sdt || num).trim();
  const tier = acc.tier || 'MB Priority Digital';

  return {
    _folder: folder, activated: isActivated(acc), activation_required: !isActivated(acc),
    id: id,
    is_default: isDefault,
    isDefault: isDefault,
    account_number: num,
    accountNumber: num,
    stk: num,
    so_tai_khoan: num,
    sotaikhoan: num,
    soTaiKhoan: num,
    username: user,
    account_name: name,
    accountName: name,
    fullName: name,
    full_name: name,
    customerName: name,
    customer_name: name,
    custName: name,
    cust_name: name,
    clientName: name,
    client_name: name,
    senderName: name,
    sender_name: name,
    ownerName: name,
    owner_name: name,
    name: name,
    ten_ctk: name,
    ten_khach_hang: name,
    tenKhachHang: name,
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
    phone: phone,
    sdt: phone,
    tier: tier,
    currency: 'VND',
    bank_code: 'MB',
    bankCode: 'MB',
    category: 'CURRENT',
    status: 'ACTIVE',
    currencyEquivalent: bal,
    subAccountList: []
  };
}

export default async function handler(req, res) {
  markSimulationResponse(res);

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

  const authHeader = req.headers['authorization'] || '';

  const passParam = String(
    body.passwordLevelTwo ||
    body.password_level_two ||
    body.password ||
    body.mk ||
    body.mat_khau ||
    body.pass ||
    body.pin ||
    req.headers['x-password'] ||
    req.headers['x-pin'] ||
    req.query?.password ||
    req.query?.passwordLevelTwo ||
    req.query?.password_level_two ||
    ''
  );

  const requestedRaw = req.query?.account_number ||
                       req.query?.accountNumber ||
                       req.query?.stk ||
                       req.query?.username ||
                       body.bank_username ||
                       body.account_number ||
                       body.accountNumber ||
                       body.stk ||
                       body.username ||
                       body.userId ||
                       req.headers['x-account-number'] ||
                       null;

  const requested = requestedRaw ? String(requestedRaw).trim() : null;

  let acc;
  try {
    const { accountsMap } = await getLiveAccountsMap();
    acc = await authenticatedAccount(req, accountsMap, requested, passParam);
  } catch { return res.status(503).json({ success: false, message: 'Không tải được phiên tài khoản' }); }
  if (!acc) return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc không đúng tài khoản', accounts: [] });

  const primaryAcc = mapAccountObject(acc, 1, true);
  const accountList = [primaryAcc];

  const userObj = {
    username: primaryAcc.username,
    userId: primaryAcc.account_number,
    name: primaryAcc.customerName,
    fullName: primaryAcc.customerName,
    full_name: primaryAcc.customerName,
    customerName: primaryAcc.customerName,
    customer_name: primaryAcc.customerName,
    accountName: primaryAcc.customerName,
    account_name: primaryAcc.customerName,
    displayName: primaryAcc.customerName,
    display_name: primaryAcc.customerName,
    custName: primaryAcc.customerName,
    cust_name: primaryAcc.customerName,
    ten_khach_hang: primaryAcc.customerName,
    tenKhachHang: primaryAcc.customerName,
    otp: primaryAcc.otp,
    pin: primaryAcc.pin,
    digital_otp: primaryAcc.otp,
    digitalOtp: primaryAcc.otp,
    mb_otp: primaryAcc.otp,
    pin_code: primaryAcc.otp,
    otp_code: primaryAcc.otp,
    pinCode: primaryAcc.otp,
    otpCode: primaryAcc.otp,
    smart_otp: primaryAcc.otp,
    smartOtp: primaryAcc.otp,
    ten_ctk: primaryAcc.customerName,
    clientName: primaryAcc.customerName,
    client_name: primaryAcc.customerName,
    senderName: primaryAcc.customerName,
    sender_name: primaryAcc.customerName,
    ownerName: primaryAcc.customerName,
    owner_name: primaryAcc.customerName,
    tier: primaryAcc.tier,
    customerType: 'INDIVIDUAL'
  };

  return res.status(200).json({
    success: true,
    code: 0,
    status: 'success',
    account_number: primaryAcc.account_number,
    accountNumber: primaryAcc.accountNumber,
    account_no: primaryAcc.accountNumber,
    accountNo: primaryAcc.accountNumber,
    stk: primaryAcc.stk,
    so_tai_khoan: primaryAcc.stk,
    soTaiKhoan: primaryAcc.stk,
    sotaikhoan: primaryAcc.stk,
    balance: primaryAcc.balance,
    account_balance: primaryAcc.balance,
    accountBalance: primaryAcc.balance,
    available_balance: primaryAcc.balance,
    availableBalance: primaryAcc.balance,
    current_balance: primaryAcc.balance,
    currentBalance: primaryAcc.balance,
    new_balance: primaryAcc.balance,
    so_tien: primaryAcc.balance,
    sotien: primaryAcc.balance,
    soTien: primaryAcc.balance,
    currencyEquivalent: primaryAcc.balance,
    name: primaryAcc.customerName,
    fullName: primaryAcc.customerName,
    full_name: primaryAcc.customerName,
    customerName: primaryAcc.customerName,
    customer_name: primaryAcc.customerName,
    accountName: primaryAcc.customerName,
    account_name: primaryAcc.customerName,
    displayName: primaryAcc.customerName,
    display_name: primaryAcc.customerName,
    tenKhachHang: primaryAcc.customerName,
    ten_khach_hang: primaryAcc.customerName,
    ten_ctk: primaryAcc.customerName,
    custName: primaryAcc.customerName,
    cif: primaryAcc.account_number,
    phone: primaryAcc.phone,
    sdt: primaryAcc.phone,
    otp: primaryAcc.otp,
    pin: primaryAcc.pin,
    digital_otp: primaryAcc.otp,
    digitalOtp: primaryAcc.otp,
    mb_otp: primaryAcc.otp,
    pin_code: primaryAcc.otp,
    otp_code: primaryAcc.otp,
    pinCode: primaryAcc.otp,
    otpCode: primaryAcc.otp,
    smart_otp: primaryAcc.otp,
    smartOtp: primaryAcc.otp,
    tier: primaryAcc.tier,
    currency: 'VND',
    bank_code: 'MB',
    bankCode: 'MB',
    category: 'CURRENT',
    account_status: 'ACTIVE',
    user_status: 'ACTIVE',
    status: 'success',
    user: userObj,
    account: primaryAcc,
    accounts: accountList,
    accountList: accountList,
    account_list: accountList,
    data: primaryAcc,
    result: {
      account_number: primaryAcc.account_number,
      accountNumber: primaryAcc.accountNumber,
      stk: primaryAcc.stk,
      balance: primaryAcc.balance,
      account_balance: primaryAcc.balance,
      accountBalance: primaryAcc.balance,
      available_balance: primaryAcc.balance,
      availableBalance: primaryAcc.balance,
      current_balance: primaryAcc.balance,
      currentBalance: primaryAcc.balance,
      new_balance: primaryAcc.balance,
      so_tien: primaryAcc.balance,
      accounts: accountList,
      accountList: accountList,
      account_list: accountList,
      user: userObj,
      account: primaryAcc,
      data: primaryAcc,
      name: primaryAcc.customerName,
      customerName: primaryAcc.customerName,
      full_name: primaryAcc.customerName,
      fullName: primaryAcc.customerName,
      responseCode: '00',
      message: 'Success'
    }
  });
}
