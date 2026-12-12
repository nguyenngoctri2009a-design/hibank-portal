import { currentMode } from '../../lib/database.js';
import { passwordRevision } from '../../lib/credentials.js';
import { randomBytes } from 'node:crypto';
import { authenticatedAccount, loadAccounts as getLiveAccountsMap, updateBalanceAtomically, nativeNotificationTime, markSimulationResponse, simulationNotice } from '../../lib/session.js';
/**
 * MB Bank Transfer API
 * Deducts balance directly from the account folder on Firebase
 * Logs transaction directly to that account's /transactions on Firebase
 */


async function resolveRecipient(targetAcc, customName, bankCode, sender) {
  const number = String(targetAcc || '').trim();
  const recipient = sender.recipients?.[bankCode + '_' + number];
  return String(recipient?.customerName || recipient?.accountName || customName || number || 'NGUOI NHAN').trim().toUpperCase();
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

  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Chỉ hỗ trợ POST' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch(e) { body = {}; }
  }
  body = body || {};

  // 1. Tìm tài khoản người gửi trên Firebase
  let accountsMap;
  try { ({ accountsMap } = await getLiveAccountsMap()); }
  catch { return res.status(503).json({ success: false, message: 'Không tải được tài khoản' }); }
  const b = (body && typeof body.data === 'object') ? body.data : body;

  const rawSender = String(
    body.sender_account || 
    body.senderAccount || 
    body.source_account || 
    body.sourceAccount || 
    body.from_account || 
    body.fromAccount || 
    body.fromAccountNo ||
    body.source_account_number ||
    body.sourceAccountNumber ||
    b.sender_account || 
    b.senderAccount || 
    b.source_account || 
    b.sourceAccount || 
    b.from_account ||
    b.fromAccount ||
    b.fromAccountNo ||
    b.source_account_number ||
    b.sourceAccountNumber ||
    req.headers['x-account-number'] || 
    ''
  ).trim();

  let senderAcc;
  try { senderAcc = await authenticatedAccount(req, accountsMap, rawSender, ''); }
  catch { return res.status(503).json({ success: false, message: 'Không kiểm tra được phiên người gửi' }); }
  if (!senderAcc) return res.status(401).json({ success: false, message: 'Phiên đăng nhập không đúng tài khoản người gửi' });

  const folder = senderAcc._folder || senderAcc.TK || senderAcc.username;
  const senderBal = typeof senderAcc.balance === 'number' ? senderAcc.balance : (typeof senderAcc.TIEN === 'number' ? senderAcc.TIEN : 0);
  const senderName = String(senderAcc.customerName || senderAcc.accountName || senderAcc.TK || folder).trim().toUpperCase();
  const senderNum = senderAcc.STK || senderAcc.accountNumber || senderAcc.stk || folder;
  const expectedPin = String(senderAcc.pin || senderAcc.OTP || senderAcc.otp || '000000').trim();

  // 2. Require the PIN for this authenticated sender.
  const rawInputPin = String(
    body.passwordLevelTwo ||
    body.password_level_two ||
    body.passLevel2 ||
    body.levelTwo ||
    body.pin_code ||
    body.pinCode ||
    body.digital_otp ||
    body.digitalOtp ||
    body.otp_code ||
    body.otpCode ||
    body.pin ||
    body.otp ||
    body.mb_otp ||
    body.mbOtp ||
    body.smart_otp ||
    body.smartOtp ||
    body.pincode ||
    b.passwordLevelTwo ||
    b.password_level_two ||
    b.passLevel2 ||
    b.levelTwo ||
    b.pin_code ||
    b.pinCode ||
    b.digital_otp ||
    b.digitalOtp ||
    b.otp_code ||
    b.otpCode ||
    b.pin ||
    b.otp ||
    b.mb_otp ||
    b.mbOtp ||
    b.smart_otp ||
    b.smartOtp ||
    req.headers['x-pin'] ||
    req.headers['x-otp'] ||
    req.headers['x-mb-otp'] ||
    req.headers['x-digital-otp'] ||
    req.headers['pin'] ||
    req.headers['otp'] ||
    req.query?.pin ||
    req.query?.otp ||
    ''
  ).trim();

  if (!rawInputPin || rawInputPin !== expectedPin) {
    return res.status(401).json({
      success: false,
      status: 'error',
      code: 1,
      message: 'Mã PIN không chính xác, bạn vui lòng thử lại',
      error: 'Mã PIN không chính xác, bạn vui lòng thử lại',
      result: {
        responseCode: '401',
        message: 'Mã PIN không chính xác, bạn vui lòng thử lại',
        error: 'Mã PIN không chính xác, bạn vui lòng thử lại'
      }
    });
  }

  const amount = Number(
    body.amount || 
    body.pushAmount ||
    body.received_amount ||
    body.so_tien || 
    body.sotien || 
    body.transfer_amount || 
    body.transferAmount || 
    b.amount || 
    b.so_tien || 
    b.sotien || 
    b.transfer_amount || 
    b.transferAmount || 
    req.query?.amount || 
    req.query?.so_tien || 
    req.query?.sotien || 
    0
  );
  if (!Number.isSafeInteger(amount) || amount <= 0) return res.status(400).json({ success: false, message: 'Số tiền phải là số nguyên dương' });

  // 3. TRỪ TRỰC TIẾP VÀO SỐ DƯ GỐC CỦA MỤC TÀI KHOẢN TRÊN FIREBASE (KHÔNG TẠO FILE JSON, GỌI API CLOUD FIREBASE)
  let newBal = senderBal - amount;
  const targetAcc = String(
    body.recipient_account || 
    body.recipientAccount || 
    body.recipient_account_number || 
    body.receiver_account_number || 
    body.receiver_account || 
    body.receiverAccount || 
    body.account_number || 
    b.recipient_account || 
    b.recipientAccount || 
    b.recipient_account_number || 
    b.receiver_account_number || 
    b.receiver_account || 
    b.account_number || 
    ''
  ).trim();
  if (!/^\d+$/.test(targetAcc)) return res.status(400).json({ success: false, message: 'Nhập đúng số tài khoản người nhận' });
  const customReceiver = body.recipient_name || body.recipientName || body.receiver_name || body.receiverName || body.beneficiary_name || body.account_name || b.recipient_name || b.recipientName || b.receiver_name;
  const bankCode = body.bank_code || body.bankCode || body.bank_code_id || b.bank_code || b.bankCode || 'MB';
  const receiverName = await resolveRecipient(targetAcc, customReceiver, bankCode, senderAcc);

  const txnId = 'TXN-' + Date.now() + '-' + randomBytes(8).toString('hex');
  let desc = body.note || body.description || body.noi_dung || body.remark || b.note || b.description || b.noi_dung || b.remark || `${senderName} chuyen tien cho ${receiverName}`;

  const createdAt = new Date().toISOString();
  let txnRecord = {
    ownerAccountId: folder,
    ownerAccountNumber: String(senderNum),
    id: txnId,
    transaction_id: txnId,
    transactionId: txnId,
    trans_id: txnId,
    transactionCode: txnId,
    transaction_code: txnId,
    accountNumber: senderNum,
    account_number: senderNum,
    stk: senderNum,
    so_tai_khoan: senderNum,
    type: 'OUT',
    transaction_type: 'OUT',
    transactionType: 'OUT',
    amount: amount,
    so_tien: amount,
    soTien: amount,
    sotien: amount,
    balance: newBal,
    new_balance: newBal,
    account_balance: newBal,
    accountBalance: newBal,
    available_balance: newBal,
    availableBalance: newBal,
    current_balance: newBal,
    currentBalance: newBal,
    senderName, sender_name: senderName, senderAccount: String(senderNum), sender_account: String(senderNum),
    recipientName: receiverName, recipient_name: receiverName, recipientAccount: targetAcc, recipient_account: targetAcc,
    receiverName: receiverName,
    receiver_name: receiverName,
    beneficiaryName: receiverName,
    beneficiary_name: receiverName,
    counterpartyName: receiverName,
    counterparty_name: receiverName,
    receiverAccount: targetAcc,
    receiver_account: targetAcc,
    counterpartyAccount: targetAcc,
    counterparty_account: targetAcc,
    counterpartyBank: bankCode,
    counterparty_bank: bankCode,
    bankCode: bankCode,
    bank_code: bankCode,
    description: desc,
    noi_dung: desc,
    noidung: desc,
    remark: desc,
    transaction_note: desc,
    transactionNote: desc,
    createdAt,
    created_at: createdAt,
    transaction_date: createdAt,
    transactionDate: createdAt
  };

  // Commit against the latest balance, preserving concurrent admin deposits.
  try {
    const committed = await updateBalanceAtomically(folder, balance => balance - amount, txnRecord, {
      credentialVersion: passwordRevision(senderAcc), authVersion: String(senderAcc.authVersion||''), pin: rawInputPin
    });
    newBal = committed.balance;
    txnRecord = committed.transaction;
    desc = txnRecord.description;
  } catch (error) {
    return res.status(error.status || 503).json({ success: false, status: 'error', code: 1, message: error.message, error: error.message, result: { responseCode: String(error.status || 503), message: error.message } });
  }

  // Built only after the atomic balance/ledger commit succeeded.
  const accountInfo = {
    id: txnId, transaction_id: txnId, transactionId: txnId,
    type: 'OUT', tx_type: 'OUT', transaction_type: 'OUT',
    is_income: false, isIncome: false,
    targetAccount: String(senderNum), accountNumber: String(senderNum),
    amount, balance: newBal, account_balance: newBal, new_balance: newBal,
    senderName, senderAccount: String(senderNum), recipientName: receiverName, recipientAccount: targetAcc, recipientAcc: targetAcc, sourceAcc: targetAcc,
    content: desc, description: desc, ...nativeNotificationTime(txnRecord.createdAt),
    simulation: true, notice: simulationNotice
  };

  return res.status(200).json({
    success: true,
    status: 'success',
    code: 0,
    message: simulationNotice,
    transaction_id: txnId,
    transactionId: txnId,
    amount: amount,
    balance: newBal,
    new_balance: newBal,
    so_tien: newBal,
    description: desc,
    noi_dung: desc,
    data: {
      // Legacy MB treats account_info as a second notification event.
      // Keep the receipt separate; VCB still requires account_info internally.
      transaction_info: accountInfo,
      ...(currentMode() === 'vcb' ? { account_info: accountInfo } : {}),
      transactionId: txnId,
      transaction_id: txnId,
      amount: amount,
      balance: newBal,
      new_balance: newBal,
      so_tien: newBal,
      senderName: senderName,
      sender_name: senderName,
      senderAccount: senderNum,
      sender_account: senderNum,
      receiverName: receiverName,
      receiver_name: receiverName,
      beneficiaryName: receiverName,
      beneficiary_name: receiverName,
      receiverAccount: targetAcc,
      receiver_account: targetAcc,
      customerName: senderName,
      accountName: senderName,
      fullName: senderName,
      full_name: senderName,
      accountNumber: senderNum,
      account_number: senderNum,
      stk: senderNum,
      description: desc
    },
    result: {
      responseCode: '00',
      message: 'Success',
      data: {
        transactionId: txnId,
        balance: newBal,
        amount: amount
      }
    }
  });
}
