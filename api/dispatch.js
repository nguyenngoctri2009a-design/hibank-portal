import vcbCompatibility from '../lib/vcb.js';
import { findBank } from '../lib/banks.js';
import { randomBytes } from 'node:crypto';
import { updateBalanceAtomically, markSimulationResponse } from '../lib/session.js';
async function firebaseFetch(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error("Không thể đọc/lưu dữ liệu (" + response.status + ")");
  return response;
}

/**
 * MB Bank Web & Admin Dispatch API
 * Central controller for managing accounts and beneficiaries directly on Firebase
 * Dedicated top-level folder per account: /<username>.json
 */

const FIREBASE_BASE = 'https://sfsdfsf-c4c13-default-rtdb.asia-southeast1.firebasedatabase.app';
const FIREBASE_URL = `${FIREBASE_BASE}/mbbank`;

const IGNORED_ROOT_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'balance', 'active_account', 'mbbank', 'api_logs', 'recipients', 'transactions', 'logs', 'config']);

async function getLiveAccountsMap() {
  const response = await firebaseFetch(FIREBASE_BASE + '/.json?ts=' + Date.now(), { cache: 'no-store' });
  const root = (await response.json()) || {};
  const accountsMap = {};
  for (const [key, value] of Object.entries(root)) {
    if (!IGNORED_ROOT_KEYS.has(key) && value && typeof value === 'object' && !Array.isArray(value) && (value.TK || value.username || value.STK || value.accountNumber) && (value.MK || value.password)) accountsMap[key] = { ...value, _folder: key };
  }
  return { accountsMap };
}

function resolveAccount(accountsMap, query) {
  if (query) {
    const q = String(query).trim();
    const qLower = q.toLowerCase();

    if (Object.hasOwn(accountsMap, q)) return accountsMap[q];

    for (const [key, acc] of Object.entries(accountsMap)) {
      if (key.toLowerCase() === qLower) return acc;
    }

    for (const acc of Object.values(accountsMap)) {
      const u = String(acc.TK || acc.username || '').toLowerCase();
      if (u === qLower) return acc;
    }

    for (const acc of Object.values(accountsMap)) {
      const stk = String(acc.STK || acc.accountNumber || acc.stk || '').toLowerCase();
      if (stk === qLower) return acc;
    }

    return null;
  }

  return null;
}

export default async function handler(req, res) {
  if (Object.hasOwn(req.query || {}, 'vcbRoute')) return vcbCompatibility(req, res);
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

  // GET: Fetch all accounts and active account from Firebase
  if (req.method === 'GET') {
    if (String(req.headers['x-admin-key'] || '') !== '2009') return res.status(401).json({ success: false, message: 'Vui lòng xác thực quản trị viên' });
    try {
      const { accountsMap } = await getLiveAccountsMap();
      return res.status(200).json({ success: true, code: 0, accounts: accountsMap });
    } catch (err) {
      return res.status(err.status || 500).json({ success: false, code: err.status || 500, error: err.message });
    }
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  body = body || {};

  const adminKey = String(req.headers['x-admin-key'] || body.admin_key || body.adminKey || body.key || '').trim();
  if (adminKey !== '2009') {
    return res.status(401).json({ success: false, code: 401, message: 'Mã khóa bảo mật không chính xác' });
  }

  const action = body.action || 'save_account';

  if (action === 'verify_key') {
    return res.status(200).json({ success: true, code: 0, message: 'Xác thực thành công' });
  }

  // ACTION: DEPOSIT / ADD FUNDS TO ACCOUNT (CỘNG TIỀN VÀO TÀI KHOẢN)
  if (action === 'deposit' || action === 'add_funds' || action === 'cong_tien') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    const addAmount = Number(body.amount !== undefined ? body.amount : (body.so_tien !== undefined ? body.so_tien : body.tien));

    if (!accKey) {
      return res.status(400).json({ success: false, code: 400, message: 'Vui lòng chọn tài khoản nhận tiền' });
    }
    if (!Number.isSafeInteger(addAmount) || addAmount <= 0) {
      return res.status(400).json({ success: false, code: 400, message: 'Số tiền cộng vào tài khoản phải lớn hơn 0 VND' });
    }

    try {
      const { accountsMap } = await getLiveAccountsMap();
      const acc = resolveAccount(accountsMap, accKey, null);
      if (!acc) {
        return res.status(404).json({ success: false, code: 404, message: 'Không tìm thấy thông tin tài khoản trên hệ thống' });
      }

      const folder = acc._folder || acc.TK || acc.username || accKey;
      let currentBal = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);
      let newBal = currentBal + addAmount;

      const senderName = String(body.senderName || body.sender_name || body.counterparty_name || 'DEMO ADMIN').trim().toUpperCase();
      const senderBank = String(body.senderBank || body.sender_bank || body.counterparty_bank || 'MB').trim();
      const senderAcc = String(body.senderAccount || body.sender_account || '').trim();
      const note = String(body.description || body.noi_dung || body.note || `Nhan tien tu ${senderName}: +${addAmount.toLocaleString('vi-VN')} VND`).trim();

      const now = new Date();
      const txnId = `TXN-${now.getTime()}-${randomBytes(8).toString('hex')}`;
      let txnRecord = {
        ownerAccountId: folder,
        ownerAccountNumber: String(acc.STK || acc.accountNumber || folder),
        id: txnId,
        transaction_id: txnId,
        transactionId: txnId,
        trans_id: txnId,
        transactionCode: txnId,
        transaction_code: txnId,
        accountNumber: acc.accountNumber || acc.STK || folder,
        account_number: acc.accountNumber || acc.STK || folder,
        stk: acc.accountNumber || acc.STK || folder,
        so_tai_khoan: acc.accountNumber || acc.STK || folder,
        type: 'IN',
        transaction_type: 'IN',
        transactionType: 'IN',
        amount: addAmount,
        so_tien: addAmount,
        soTien: addAmount,
        balance: newBal,
        new_balance: newBal,
        account_balance: newBal,
        accountBalance: newBal,
        available_balance: newBal,
        availableBalance: newBal,
        current_balance: newBal,
        currentBalance: newBal,
        counterparty_name: senderName,
        counterpartyName: senderName,
        counterparty_bank: senderBank,
        counterpartyBank: senderBank,
        counterparty_account: senderAcc,
        counterpartyAccount: senderAcc,
        senderName: senderName,
        sender_name: senderName,
        senderBank: senderBank,
        sender_bank: senderBank,
        senderAccount: senderAcc,
        sender_account: senderAcc,
        customerName: acc.customerName || 'NGUYEN NGOC TRI',
        customer_name: acc.customerName || 'NGUYEN NGOC TRI',
        accountName: acc.customerName || 'NGUYEN NGOC TRI',
        fullName: acc.customerName || 'NGUYEN NGOC TRI',
        description: note,
        noi_dung: note,
        noidung: note,
        remark: note,
        transaction_note: note,
        transactionNote: note,
        createdAt: now.toISOString(),
        created_at: now.toISOString(),
        transaction_date: now.toISOString(),
        transactionDate: now.toISOString()
      };

      const committed = await updateBalanceAtomically(folder, balance => balance + addAmount, txnRecord);
      currentBal = committed.previousBalance;
      newBal = committed.balance;
      txnRecord = committed.transaction;

      return res.status(200).json({
        success: true,
        code: 0,
        message: `Đã cộng thành công ${addAmount.toLocaleString('vi-VN')} VND vào tài khoản [${folder}]. Số dư mới: ${newBal.toLocaleString('vi-VN')} VND`,
        accountNumber: folder,
        addedAmount: addAmount,
        previousBalance: currentBal,
        newBalance: newBal,
        balance: newBal,
        TIEN: newBal,
        transaction: txnRecord
      });
    } catch (err) {
      return res.status(err.status || 500).json({ success: false, code: err.status || 500, error: err.message });
    }
  }

  // ACTION: UPDATE BALANCE DIRECTLY ON THIS ACCOUNT
  if (action === 'update_balance') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    const newBal = Number(body.balance !== undefined ? body.balance : (body.tien !== undefined ? body.tien : body.TIEN));

    if (!accKey || !Number.isSafeInteger(newBal) || newBal < 0) {
      return res.status(400).json({ success: false, code: 400, message: 'Tài khoản hoặc số dư không hợp lệ' });
    }

    try {
      const { accountsMap } = await getLiveAccountsMap();
      const acc = resolveAccount(accountsMap, accKey, null);
      if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      const folder = acc._folder;
      const oldBal = typeof acc?.balance === 'number' ? acc.balance : (typeof acc?.TIEN === 'number' ? acc.TIEN : 0);
      const diff = newBal - oldBal;

      const now = new Date();
      const txnId = `TXN-${now.getTime()}-${randomBytes(8).toString('hex')}`;
      const txnRecord = {
        ownerAccountId: folder,
        ownerAccountNumber: String(acc.STK || acc.accountNumber || folder),
        id: txnId,
        transaction_id: txnId,
        transactionId: txnId,
        trans_id: txnId,
        transactionCode: txnId,
        transaction_code: txnId,
        accountNumber: acc?.accountNumber || acc?.STK || folder,
        account_number: acc?.accountNumber || acc?.STK || folder,
        stk: acc?.accountNumber || acc?.STK || folder,
        so_tai_khoan: acc?.accountNumber || acc?.STK || folder,
        type: diff >= 0 ? 'IN' : 'OUT',
        transaction_type: diff >= 0 ? 'IN' : 'OUT',
        transactionType: diff >= 0 ? 'IN' : 'OUT',
        amount: Math.abs(diff),
        so_tien: Math.abs(diff),
        soTien: Math.abs(diff),
        balance: newBal,
        new_balance: newBal,
        account_balance: newBal,
        accountBalance: newBal,
        available_balance: newBal,
        availableBalance: newBal,
        current_balance: newBal,
        currentBalance: newBal,
        counterparty_name: 'DEMO ADMIN',
        counterpartyName: 'DEMO ADMIN',
        counterparty_bank: 'MB',
        counterpartyBank: 'MB',
        senderName: 'DEMO ADMIN',
        sender_name: 'DEMO ADMIN',
        customerName: acc?.customerName || 'NGUYEN NGOC TRI',
        customer_name: acc?.customerName || 'NGUYEN NGOC TRI',
        accountName: acc?.customerName || 'NGUYEN NGOC TRI',
        fullName: acc?.customerName || 'NGUYEN NGOC TRI',
        description: diff >= 0 
          ? `Nap tien vao tai khoan: +${diff.toLocaleString('vi-VN')} VND`
          : `Dieu chinh giam so du: -${Math.abs(diff).toLocaleString('vi-VN')} VND`,
        noi_dung: diff >= 0 
          ? `Nap tien vao tai khoan: +${diff.toLocaleString('vi-VN')} VND`
          : `Dieu chinh giam so du: -${Math.abs(diff).toLocaleString('vi-VN')} VND`,
        noidung: diff >= 0 
          ? `Nap tien vao tai khoan: +${diff.toLocaleString('vi-VN')} VND`
          : `Dieu chinh giam so du: -${Math.abs(diff).toLocaleString('vi-VN')} VND`,
        remark: diff >= 0 
          ? `Nap tien vao tai khoan: +${diff.toLocaleString('vi-VN')} VND`
          : `Dieu chinh giam so du: -${Math.abs(diff).toLocaleString('vi-VN')} VND`,
        transaction_note: diff >= 0 
          ? `Nap tien vao tai khoan: +${diff.toLocaleString('vi-VN')} VND`
          : `Dieu chinh giam so du: -${Math.abs(diff).toLocaleString('vi-VN')} VND`,
        transactionNote: diff >= 0 
          ? `Nap tien vao tai khoan: +${diff.toLocaleString('vi-VN')} VND`
          : `Dieu chinh giam so du: -${Math.abs(diff).toLocaleString('vi-VN')} VND`,
        createdAt: now.toISOString(),
        created_at: now.toISOString(),
        transaction_date: now.toISOString(),
        transactionDate: now.toISOString()
      };

      await updateBalanceAtomically(folder, () => newBal, { ...txnRecord, type: 'ADJUST' });

      return res.status(200).json({
        success: true,
        code: 0,
        message: `Đã cập nhật số dư mục tài khoản ${folder} thành ${newBal.toLocaleString('vi-VN')} VND`,
        balance: newBal,
        TIEN: newBal
      });
    } catch (err) {
      return res.status(err.status || 500).json({ success: false, code: err.status || 500, error: err.message });
    }
  }

  // ACTION: UPDATE FULL ACCOUNT DETAILS
  if (action === 'update_account') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    if (!accKey) {
      return res.status(400).json({ success: false, code: 400, message: 'Thiếu số tài khoản / username' });
    }

    try {
      const { accountsMap } = await getLiveAccountsMap();
      const existing = resolveAccount(accountsMap, accKey, null);
      if (!existing) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      const folder = existing._folder;

      const name = String(body.customerName || body.accountName || existing?.customerName || folder).trim().toUpperCase();
      const pass = String(body.password ?? body.mk ?? existing?.MK ?? existing?.password ?? '');
      const phone = String(body.phone || body.sdt || existing?.phone || accKey).trim();
      const otp = String(body.otp || body.OTP || existing?.otp || '111111').trim();
      const bal = body.balance === undefined ? Number(existing.balance ?? existing.TIEN ?? 0) : Number(body.balance);
      if (!pass || !Number.isSafeInteger(bal) || bal < 0 || !/^\d{6}$/.test(otp)) return res.status(400).json({ success: false, message: 'Kiểm tra mật khẩu, số tiền và PIN 6 chữ số' });
      const tier = body.tier || existing?.tier || 'MB Priority Digital';

      const updateData = {
        accountName: name,
        customerName: name,
        fullName: name,
        password: pass,
        MK: pass,
        phone: phone,
        sdt: phone,
        otp: otp,
        OTP: otp,
        balance: bal,
        TIEN: bal,
        accountBalance: bal,
        availableBalance: bal,
        currentBalance: bal,
        so_tien: bal,
        soTien: bal,
        tier: tier,
        updatedAt: new Date().toISOString()
      };

      await firebaseFetch(FIREBASE_BASE + '/' + encodeURIComponent(folder) + '.json', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updateData)
      });

      return res.status(200).json({
        success: true,
        code: 0,
        message: `Đã cập nhật thông tin tài khoản [${folder}] thành công`,
        data: { ...existing, ...updateData }
      });
    } catch (err) {
      return res.status(err.status || 500).json({ success: false, code: err.status || 500, error: err.message });
    }
  }

  // ACTION: DELETE ACCOUNT
  if (action === 'delete_account') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    if (!accKey) {
      return res.status(400).json({ success: false, code: 400, message: 'Thiếu số tài khoản' });
    }
    try {
      const { accountsMap } = await getLiveAccountsMap();
      const acc = resolveAccount(accountsMap, accKey, null);
      if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      const folder = acc._folder;

      await Promise.all([
        firebaseFetch(`${FIREBASE_BASE}/${folder}.json`, { method: 'DELETE' }),
        Promise.resolve()
      ]);



      return res.status(200).json({ success: true, code: 0, message: `Đã xóa hoàn toàn tài khoản ${folder}` });
    } catch (err) {
      return res.status(err.status || 500).json({ success: false, code: err.status || 500, error: err.message });
    }
  }

  // ACTION: CLEAR TRANSACTIONS
  if (action === 'clear_transactions') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    try {
      if (accKey) {
        const { accountsMap } = await getLiveAccountsMap();
        const acc = resolveAccount(accountsMap, accKey, null);
        if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      const folder = acc._folder;

        await firebaseFetch(`${FIREBASE_BASE}/${folder}/transactions.json`, { method: 'DELETE' });
      }
      return res.status(200).json({ success: true, code: 0, message: 'Đã xóa toàn bộ lịch sử giao dịch' });
    } catch (err) {
      return res.status(err.status || 500).json({ success: false, code: err.status || 500, error: err.message });
    }
  }

  if (action === 'save_recipient' || action === 'delete_recipient') {
    try {
      const { accountsMap } = await getLiveAccountsMap();
      const account = resolveAccount(accountsMap, body.owner, null);
      if (!account) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản sở hữu' });
      const number = String(body.recipientNumber || '').trim();
      const bank = findBank(body.bankCode || 'MB')?.code || ''; 
      const name = String(body.customerName || '').trim().toUpperCase();
      if (!/^\d+$/.test(number) || !/^[A-Z0-9]+$/.test(bank) || (action === 'save_recipient' && !name)) {
        return res.status(400).json({ success: false, message: 'Nhập đúng STK, ngân hàng và tên riêng' });
      }
      if (action === 'delete_recipient') {
        for (const [key,item] of Object.entries(account.recipients || {})) {
          const target=String(item?.accountNumber || item?.account_number || (key===number?key:key.slice(key.indexOf('_')+1)));
          if(target!==number || findBank(item?.bankCode || 'MB')?.code!==bank)continue;
          await firebaseFetch(FIREBASE_BASE+'/'+encodeURIComponent(account._folder)+'/recipients/'+encodeURIComponent(key)+'.json',{method:'DELETE'});
        }
        return res.status(200).json({success:true});
      }
      const recipient = { accountNumber: number, bankCode: bank, customerName: name, accountName: name };
      await firebaseFetch(FIREBASE_BASE + '/' + encodeURIComponent(account._folder) + '/recipients/' + bank + '_' + number + '.json', {
        method: action === 'delete_recipient' ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json' }, body: action === 'delete_recipient' ? undefined : JSON.stringify(recipient)
      });
      return res.status(200).json({ success: true, data: recipient });
    } catch (error) { return res.status(500).json({ success: false, message: error.message }); }
  }
  if (action !== 'save_account') return res.status(400).json({ success: false, message: 'Thao tác không hợp lệ' });

  // DEFAULT ACTION: CREATE / SAVE ACCOUNT IN ITS OWN DEDICATED TOP-LEVEL NODE
  const username = String(body.username || body.tk || body.TK || body.accountNumber || body.stk || '').trim();
  const stk = String(body.stk || body.STK || body.accountNumber || body.account_number || username).trim();
  const password = String(body.password ?? body.mk ?? body.MK ?? body.mat_khau ?? '');
  const otp = String(body.otp || body.OTP || body.ma_otp || '111111').trim();
  const name = String(body.customerName || body.accountName || body.name || username || 'THÀNH VIÊN MB').trim().toUpperCase();
  const phone = String(body.phone || body.sdt || stk || username).trim();
  const bal = Number(body.balance ?? body.tien ?? body.TIEN ?? 0);
  const tier = body.tier || 'MB Priority Digital';

  const nodeKey = username || stk;
  if (!password || !nodeKey || /[.#$\[\]\/\u0000-\u001f\u007f]/.test(nodeKey) || IGNORED_ROOT_KEYS.has(nodeKey) || !Number.isSafeInteger(bal) || bal < 0 || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ success: false, code: 400, message: 'Kiểm tra tên đăng nhập, số tiền nguyên không âm và PIN 6 chữ số' });
  }

  try {
    const { accountsMap } = await getLiveAccountsMap();
    const existing = resolveAccount(accountsMap, nodeKey, null);
    if (existing) return res.status(409).json({ success: false, message: 'Tên đăng nhập đã tồn tại. Hãy dùng chức năng Sửa.' });
    if (Object.values(accountsMap).some(account => String(account.STK || account.accountNumber || '') === stk)) return res.status(409).json({ success: false, message: 'Số tài khoản đã thuộc một acc khác' });

    const mergedName = (name && name !== 'THÀNH VIÊN MB' && name !== username) ? name : (existing?.customerName || existing?.accountName || name);
    const mergedPass = password;
    const mergedPhone = (phone && phone !== username && phone !== stk) ? phone : (existing?.phone || existing?.sdt || phone);
    const mergedOtp = otp;
    const mergedBal = (body.balance !== undefined || body.tien !== undefined || body.TIEN !== undefined)
      ? bal 
      : (typeof existing?.balance === 'number' ? existing.balance : (typeof existing?.TIEN === 'number' ? existing.TIEN : bal));

    const accountRecord = {
      _folder: nodeKey,
      TK: username || nodeKey,
      MK: mergedPass,
      OTP: mergedOtp,
      TIEN: mergedBal,
      STK: stk || nodeKey,
      username: username || nodeKey,
      accountNumber: stk || nodeKey,
      stk: stk || nodeKey,
      password: mergedPass,
      otp: mergedOtp,
      phone: mergedPhone,
      sdt: mergedPhone,
      accountName: mergedName,
      customerName: mergedName,
      fullName: mergedName,
      balance: mergedBal,
      accountBalance: mergedBal,
      availableBalance: mergedBal,
      currentBalance: mergedBal,
      so_tien: mergedBal,
      soTien: mergedBal,
      tier: tier,
      bankCode: 'MB',
      transactions: {
        [`TXN-INIT-${nodeKey}`]: {
          ownerAccountId: nodeKey,
          ownerAccountNumber: String(stk || nodeKey),
          id: `TXN-INIT-${nodeKey}`,
          accountNumber: stk || nodeKey,
          amount: mergedBal,
          balance: mergedBal,
          type: 'IN',
          description: `Khoi tao so du ban dau: +${mergedBal.toLocaleString('vi-VN')} VND`,
          createdAt: new Date().toISOString()
        }
      },
      updatedAt: new Date().toISOString()
    };

    // TẠO MỤC RIÊNG VỚI TÊN TÀI KHOẢN ĐÓ NGAY GỐC FIREBASE: /<nodeKey>.json (Ví dụ: /TRI.json)
    await firebaseFetch(`${FIREBASE_BASE}/${nodeKey}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(accountRecord)
    });



    return res.status(200).json({
      success: true,
      code: 0,
      status: 'success',
      message: `Đã tạo mục riêng cho tài khoản [${nodeKey}] thành công. Số dư: ${bal.toLocaleString('vi-VN')} VND`,
      data: accountRecord
    });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, code: err.status || 500, error: err.message });
  }
}
