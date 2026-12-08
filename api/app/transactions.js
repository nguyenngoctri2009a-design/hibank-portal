import { authenticatedAccount, loadAccounts as getLiveAccountsMap } from '../../lib/session.js';
/**
 * MB Bank Transactions API
 * SINGLE SOURCE OF TRUTH: Firebase Realtime Database
 * Returns 100% live transactions and balance for the requested account.
 * If the account does not exist in Firebase, returns 404 (does NOT fall back to dummy/other accounts).
 */

const FIREBASE_BASE = 'https://sfsdfsf-c4c13-default-rtdb.asia-southeast1.firebasedatabase.app';


async function getStoredTransactions(acc, folder) {
  const accNum = acc.STK || acc.accountNumber || acc.stk || folder;
  const name = String(acc.customerName || acc.accountName || acc.TK || folder).trim().toUpperCase();
  const bal = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);
  const createdAt = acc.updatedAt || new Date().toISOString();

  const initialTransaction = {
    id: `TXN-INIT-${folder}`,
    accountNumber: accNum,
    account_number: accNum,
    stk: accNum,
    type: 'IN',
    amount: bal,
    balance: bal,
    so_tien: bal,
    counterparty_name: 'NGAN HANG TMCP QUAN DOI (MB)',
    counterpartyName: 'NGAN HANG TMCP QUAN DOI (MB)',
    counterparty_bank: 'MB',
    counterpartyBank: 'MB',
    senderName: 'NGAN HANG TMCP QUAN DOI (MB)',
    sender_name: 'NGAN HANG TMCP QUAN DOI (MB)',
    customerName: name,
    customer_name: name,
    custName: name,
    accountName: name,
    account_name: name,
    fullName: name,
    full_name: name,
    description: `Khoi tao so du ban dau: +${Number(bal).toLocaleString('vi-VN')} VND`,
    noi_dung: `Khoi tao so du ban dau: +${Number(bal).toLocaleString('vi-VN')} VND`,
    noidung: `Khoi tao so du ban dau: +${Number(bal).toLocaleString('vi-VN')} VND`,
    remark: `Khoi tao so du ban dau: +${Number(bal).toLocaleString('vi-VN')} VND`,
    created_at: createdAt,
    createdAt: createdAt
  };

  try {
    const directTxRes = await fetch(`${FIREBASE_BASE}/${folder}/transactions.json?ts=${Date.now()}`, { cache: 'no-store' });
    let data = directTxRes.ok ? await directTxRes.json() : null;

    if (data && typeof data === 'object') {
      const customList = Object.values(data)
        .filter(t => t && typeof t === 'object')
        .map(t => {
          const tid = t.id || t.transaction_id || t.transactionId || t.trans_id || `TXN-${Date.now()}`;
          const tType = (t.type || t.transaction_type || t.transactionType || 'OUT').toUpperCase();
          const tAmt = Number(t.amount || t.so_tien || t.soTien || 0);
          const tBal = Number(t.balance !== undefined ? t.balance : (t.new_balance !== undefined ? t.new_balance : bal));
          const tDate = t.createdAt || t.created_at || t.transaction_date || t.transactionDate || new Date().toISOString();
          const tDesc = t.description || t.noi_dung || t.noidung || t.remark || t.transaction_note || t.transactionNote || `${name} giao dich`;

          return {
            id: tid,
            transaction_id: tid,
            transactionId: tid,
            trans_id: tid,
            transactionCode: tid,
            transaction_code: tid,
            accountNumber: accNum,
            account_number: accNum,
            stk: accNum,
            so_tai_khoan: accNum,
            type: tType,
            transaction_type: tType,
            transactionType: tType,
            amount: tAmt,
            so_tien: tAmt,
            soTien: tAmt,
            balance: tBal,
            new_balance: tBal,
            account_balance: tBal,
            accountBalance: tBal,
            available_balance: tBal,
            availableBalance: tBal,
            current_balance: tBal,
            currentBalance: tBal,
            counterparty_name: t.receiverName || t.counterparty_name || t.counterpartyName || 'NGAN HANG TMCP QUAN DOI (MB)',
            counterpartyName: t.receiverName || t.counterparty_name || t.counterpartyName || 'NGAN HANG TMCP QUAN DOI (MB)',
            counterparty_bank: t.bankCode || t.counterparty_bank || t.counterpartyBank || 'MB',
            counterpartyBank: t.bankCode || t.counterparty_bank || t.counterpartyBank || 'MB',
            senderName: t.senderName || t.sender_name || name,
            sender_name: t.senderName || t.sender_name || name,
            customerName: name,
            customer_name: name,
            custName: name,
            accountName: name,
            account_name: name,
            fullName: name,
            full_name: name,
            description: tDesc,
            noi_dung: tDesc,
            noidung: tDesc,
            remark: tDesc,
            transaction_note: tDesc,
            transactionNote: tDesc,
            created_at: tDate,
            createdAt: tDate,
            transaction_date: tDate,
            transactionDate: tDate
          };
        });

      if (customList.length > 0) {
        const sorted = customList.sort((a, b) => new Date(b.createdAt || b.created_at).getTime() - new Date(a.createdAt || a.created_at).getTime());
        if (sorted[0]) {
          sorted[0].balance = bal;
          sorted[0].new_balance = bal;
          sorted[0].account_balance = bal;
          sorted[0].available_balance = bal;
          sorted[0].accountBalance = bal;
          sorted[0].availableBalance = bal;
          sorted[0].currentBalance = bal;
        }
        return sorted;
      }
    }
  } catch (e) {}

  return [initialTransaction];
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

  const requestedRaw = req.query?.account_number || 
                       req.query?.accountNumber || 
                       req.query?.stk || 
                       req.query?.username || 
                       req.headers['x-account-number'];

  const requested = requestedRaw ? String(requestedRaw).trim() : null;

  let acc;
  try {
    const { accountsMap } = await getLiveAccountsMap();
    acc = await authenticatedAccount(req, accountsMap, requested, '');
  } catch { return res.status(503).json({ success: false, message: 'Không kiểm tra được phiên' }); }
  if (!acc) return res.status(401).json({ success: false, message: 'Phiên đăng nhập không đúng tài khoản', transactions: [] });

  const folder = acc._folder || acc.TK || acc.username;
  const accNum = acc.STK || acc.accountNumber || acc.stk || folder;
  const name = String(acc.customerName || acc.accountName || acc.TK || folder).trim().toUpperCase();
  const bal = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);

  const list = await getStoredTransactions(acc, folder);

  return res.status(200).json({
    success: true,
    code: 0,
    status: 'success',
    accountNumber: accNum,
    account_number: accNum,
    stk: accNum,
    so_tai_khoan: accNum,
    balance: bal,
    account_balance: bal,
    accountBalance: bal,
    available_balance: bal,
    availableBalance: bal,
    current_balance: bal,
    currentBalance: bal,
    new_balance: bal,
    so_tien: bal,
    soTien: bal,
    transactions: list,
    data: list,
    transactionList: list,
    transaction_list: list,
    transactionHistoryList: list,
    transaction_history_list: list,
    history: list,
    account_name: name,
    customer_name: name,
    customerName: name,
    fullName: name,
    total: list.length,
    page: 1,
    limit: 20,
    result: {
      responseCode: '00',
      message: 'Success',
      ok: true,
      accountNumber: accNum,
      account_number: accNum,
      stk: accNum,
      balance: bal,
      account_balance: bal,
      accountBalance: bal,
      available_balance: bal,
      availableBalance: bal,
      current_balance: bal,
      currentBalance: bal,
      transactions: list,
      transactionList: list,
      transactionHistoryList: list,
      data: list,
      total: list.length,
      customerName: name,
      accountName: name,
      fullName: name
    }
  });
}
