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
  const rawMap = {};
  let active = '';
  try {
    const [rootRes, mbRes] = await Promise.all([
      firebaseFetch(`${FIREBASE_BASE}/.json?ts=${Date.now()}`, { cache: 'no-store' }),
      firebaseFetch(`${FIREBASE_URL}.json?ts=${Date.now()}`, { cache: 'no-store' })
    ]);
    const rootData = rootRes.ok ? (await rootRes.json()) || {} : {};
    const mbData = mbRes.ok ? (await mbRes.json()) || {} : {};

    // 1. Quét các mục tài khoản độc lập tại gốc Firebase (VD: /83860106209)
    for (const [k, v] of Object.entries(rootData)) {
      if (!IGNORED_ROOT_KEYS.has(k) && v && typeof v === 'object' && !Array.isArray(v)) {
        const hasIdent = Boolean(v.TK || v.username || v.STK || v.accountNumber || v.stk);
        const hasAuth = Boolean(v.MK || v.password || v.pass);
        const hasBalance = typeof v.balance === 'number' || typeof v.TIEN === 'number' || v.balance !== undefined || v.TIEN !== undefined;
        if (hasIdent && (hasAuth || hasBalance)) {
          rawMap[k] = { ...v, _folder: k };
        }
      }
    }

    if (mbData.active_account) {
      active = String(mbData.active_account).trim();
    }
  } catch (e) { throw e; }

  return { accountsMap: rawMap, activeAccount: active };
}

function resolveAccount(accountsMap, query, activeAccount) {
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

  if (activeAccount && accountsMap[activeAccount]) {
    return accountsMap[activeAccount];
  }
  const keys = Object.keys(accountsMap);
  if (keys.length > 0) {
    return accountsMap[keys[0]];
  }
  return null;
}

export default async function handler(req, res) {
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
    try {
      const { accountsMap, activeAccount } = await getLiveAccountsMap();
      const currentActive = resolveAccount(accountsMap, null, activeAccount) || {};
      const actualBal = typeof currentActive.balance === 'number' 
        ? currentActive.balance 
        : (typeof currentActive.TIEN === 'number' ? currentActive.TIEN : 0);
      const actualName = currentActive.customerName || currentActive.accountName || currentActive.TK || 'THÀNH VIÊN MB';
      const actualNum = currentActive.STK || currentActive.accountNumber || currentActive.stk || currentActive._folder || '';

      return res.status(200).json({
        success: true,
        code: 0,
        active_account: activeAccount,
        activeAccount: activeAccount,
        accounts: accountsMap,
        balance: actualBal,
        customerName: actualName,
        accountNumber: actualNum
      });
    } catch (err) {
      return res.status(500).json({ success: false, code: 500, error: err.message });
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

  // ACTION: SET ACTIVE ACCOUNT
  if (action === 'set_active') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    if (!accKey) {
      return res.status(400).json({ success: false, code: 400, message: 'Thiếu số tài khoản / username' });
    }

    try {
      const { accountsMap } = await getLiveAccountsMap();
      const acc = resolveAccount(accountsMap, accKey, null);
      if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      const folder = acc._folder;

      await firebaseFetch(`${FIREBASE_URL}/active_account.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(folder)
      });

      return res.status(200).json({
        success: true,
        code: 0,
        message: `Đã kích hoạt tài khoản ${folder} làm tài khoản chính`,
        active_account: folder,
        account: acc
      });
    } catch (err) {
      return res.status(500).json({ success: false, code: 500, error: err.message });
    }
  }

  // ACTION: DEPOSIT / ADD FUNDS TO ACCOUNT (CỘNG TIỀN VÀO TÀI KHOẢN)
  if (action === 'deposit' || action === 'add_funds' || action === 'cong_tien') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    const addAmount = Number(body.amount !== undefined ? body.amount : (body.so_tien !== undefined ? body.so_tien : body.tien));

    if (!accKey) {
      return res.status(400).json({ success: false, code: 400, message: 'Vui lòng chọn tài khoản nhận tiền' });
    }
    if (!Number.isFinite(addAmount) || addAmount <= 0) {
      return res.status(400).json({ success: false, code: 400, message: 'Số tiền cộng vào tài khoản phải lớn hơn 0 VND' });
    }

    try {
      const { accountsMap, activeAccount } = await getLiveAccountsMap();
      const acc = resolveAccount(accountsMap, accKey, null);
      if (!acc) {
        return res.status(404).json({ success: false, code: 404, message: 'Không tìm thấy thông tin tài khoản trên hệ thống' });
      }

      const folder = acc._folder || acc.TK || acc.username || accKey;
      const currentBal = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);
      const newBal = currentBal + addAmount;

      const senderName = String(body.senderName || body.sender_name || body.counterparty_name || 'NGAN HANG TMCP QUAN DOI (MB)').trim().toUpperCase();
      const senderBank = String(body.senderBank || body.sender_bank || body.counterparty_bank || 'MB').trim();
      const senderAcc = String(body.senderAccount || body.sender_account || '').trim();
      const note = String(body.description || body.noi_dung || body.note || `Nhan tien tu ${senderName}: +${addAmount.toLocaleString('vi-VN')} VND`).trim();

      const patchData = {
        balance: newBal,
        TIEN: newBal,
        accountBalance: newBal,
        availableBalance: newBal,
        currentBalance: newBal,
        so_tien: newBal,
        soTien: newBal,
        updatedAt: new Date().toISOString()
      };

      const now = new Date();
      const txnId = `TXN-${now.getTime()}`;
      const txnRecord = {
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

      await Promise.all([
        firebaseFetch(`${FIREBASE_BASE}/${folder}.json`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchData)
        }),
        activeAccount === folder ? firebaseFetch(`${FIREBASE_URL}/balance.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newBal)
        }) : Promise.resolve(),
        activeAccount === folder ? firebaseFetch(`${FIREBASE_BASE}/balance.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newBal)
        }) : Promise.resolve(),
        firebaseFetch(`${FIREBASE_BASE}/${folder}/transactions/${txnId}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(txnRecord)
        })
      ]);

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
      return res.status(500).json({ success: false, code: 500, error: err.message });
    }
  }

  // ACTION: UPDATE BALANCE DIRECTLY ON THIS ACCOUNT
  if (action === 'update_balance') {
    const rawKey = body.accountNumber || body.account_number || body.stk || body.username || '';
    const accKey = String(rawKey).trim();
    const newBal = Number(body.balance !== undefined ? body.balance : (body.tien !== undefined ? body.tien : body.TIEN));

    if (!accKey || !Number.isFinite(newBal) || newBal < 0) {
      return res.status(400).json({ success: false, code: 400, message: 'Tài khoản hoặc số dư không hợp lệ' });
    }

    try {
      const { accountsMap, activeAccount } = await getLiveAccountsMap();
      const acc = resolveAccount(accountsMap, accKey, null);
      if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      const folder = acc._folder;
      const oldBal = typeof acc?.balance === 'number' ? acc.balance : (typeof acc?.TIEN === 'number' ? acc.TIEN : 0);
      const diff = newBal - oldBal;

      const patchData = {
        balance: newBal,
        TIEN: newBal,
        accountBalance: newBal,
        availableBalance: newBal,
        currentBalance: newBal,
        so_tien: newBal,
        soTien: newBal,
        updatedAt: new Date().toISOString()
      };

      const now = new Date();
      const txnId = `TXN-${now.getTime()}`;
      const txnRecord = {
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
        counterparty_name: 'NGAN HANG TMCP QUAN DOI (MB)',
        counterpartyName: 'NGAN HANG TMCP QUAN DOI (MB)',
        counterparty_bank: 'MB',
        counterpartyBank: 'MB',
        senderName: 'NGAN HANG TMCP QUAN DOI (MB)',
        sender_name: 'NGAN HANG TMCP QUAN DOI (MB)',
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

      await Promise.all([
        firebaseFetch(`${FIREBASE_BASE}/${folder}.json`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchData)
        }),
        activeAccount === folder ? firebaseFetch(`${FIREBASE_URL}/balance.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newBal)
        }) : Promise.resolve(),
        activeAccount === folder ? firebaseFetch(`${FIREBASE_BASE}/balance.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newBal)
        }) : Promise.resolve(),
        diff !== 0 ? firebaseFetch(`${FIREBASE_BASE}/${folder}/transactions/${txnId}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(txnRecord)
        }) : Promise.resolve()
      ]);

      return res.status(200).json({
        success: true,
        code: 0,
        message: `Đã cập nhật số dư mục tài khoản ${folder} thành ${newBal.toLocaleString('vi-VN')} VND`,
        balance: newBal,
        TIEN: newBal
      });
    } catch (err) {
      return res.status(500).json({ success: false, code: 500, error: err.message });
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
      return res.status(500).json({ success: false, code: 500, error: err.message });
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
      const { accountsMap, activeAccount } = await getLiveAccountsMap();
      const acc = resolveAccount(accountsMap, accKey, null);
      if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      const folder = acc._folder;

      await Promise.all([
        firebaseFetch(`${FIREBASE_BASE}/${folder}.json`, { method: 'DELETE' }),
        Promise.resolve()
      ]);

      if (activeAccount === folder || activeAccount === accKey) {
        const remainingKeys = Object.keys(accountsMap).filter(k => k !== folder && k !== accKey);
        const nextActive = remainingKeys.length > 0 ? remainingKeys[0] : '';
        await firebaseFetch(`${FIREBASE_URL}/active_account.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextActive)
        });
      }

      return res.status(200).json({ success: true, code: 0, message: `Đã xóa hoàn toàn tài khoản ${folder}` });
    } catch (err) {
      return res.status(500).json({ success: false, code: 500, error: err.message });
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
      return res.status(500).json({ success: false, code: 500, error: err.message });
    }
  }

  if (action === 'save_recipient' || action === 'delete_recipient') {
    try {
      const { accountsMap } = await getLiveAccountsMap();
      const account = resolveAccount(accountsMap, body.owner, null);
      if (!account) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản sở hữu' });
      const number = String(body.recipientNumber || '').trim();
      const bank = String(body.bankCode || 'MB').trim().toUpperCase();
      const name = String(body.customerName || '').trim().toUpperCase();
      if (!/^\d+$/.test(number) || !/^[A-Z0-9]+$/.test(bank) || (action === 'save_recipient' && !name)) {
        return res.status(400).json({ success: false, message: 'Nhập đúng STK, ngân hàng và tên riêng' });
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
  const setActive = body.set_active !== false;

  const nodeKey = username || stk;
  if (!password || !nodeKey || /[.#$\[\]\/\u0000-\u001f\u007f]/.test(nodeKey) || IGNORED_ROOT_KEYS.has(nodeKey) || !Number.isSafeInteger(bal) || bal < 0 || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ success: false, code: 400, message: 'Kiểm tra tên đăng nhập, số tiền nguyên không âm và PIN 6 chữ số' });
  }

  try {
    const { accountsMap } = await getLiveAccountsMap();
    const existing = resolveAccount(accountsMap, nodeKey, null);
    if (existing) return res.status(409).json({ success: false, message: 'Tên đăng nhập đã tồn tại. Hãy dùng chức năng Sửa.' });

    const mergedName = (name && name !== 'THÀNH VIÊN MB' && name !== username) ? name : (existing?.customerName || existing?.accountName || name);
    const mergedPass = password;
    const mergedPhone = (phone && phone !== username && phone !== stk) ? phone : (existing?.phone || existing?.sdt || phone);
    const mergedOtp = otp;
    const mergedBal = (body.balance !== undefined || body.tien !== undefined || body.TIEN !== undefined)
      ? bal 
      : (typeof existing?.balance === 'number' ? existing.balance : (typeof existing?.TIEN === 'number' ? existing.TIEN : bal));

    const accountRecord = {
      ...(existing || {}),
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
      transactions: existing?.transactions || {
        [`TXN-INIT-${nodeKey}`]: {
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

    if (setActive) {
      await firebaseFetch(`${FIREBASE_URL}/active_account.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nodeKey)
      });
    }

    return res.status(200).json({
      success: true,
      code: 0,
      status: 'success',
      message: `Đã tạo mục riêng cho tài khoản [${nodeKey}] thành công. Số dư: ${bal.toLocaleString('vi-VN')} VND`,
      data: accountRecord
    });
  } catch (err) {
    return res.status(500).json({ success: false, code: 500, error: err.message });
  }
}
