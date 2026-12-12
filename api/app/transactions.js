import { transactionParties } from '../../lib/transaction-parties.js';
import { currentMode, databaseBase, databaseFetch } from '../../lib/database.js';
import { authenticatedAccount, loadAccounts as getLiveAccountsMap, nativeNotificationTime, markSimulationResponse } from '../../lib/session.js';
/**
 * MB Bank Transactions API
 * SINGLE SOURCE OF TRUTH: Firebase Realtime Database
 * Returns 100% live transactions and balance for the requested account.
 * If the account does not exist in Firebase, returns 404 (does NOT fall back to dummy/other accounts).
 */



function getStoredTransactions(acc, folder, legacyMB = false) {
  const number = String(acc.STK || acc.accountNumber || acc.stk || folder);
  const records = acc.transactions;
  if (!records || typeof records !== 'object') return [];
  return Object.entries(records).filter(([key, item]) => {
    if (!item || typeof item !== 'object') return false;
    // Do not relabel copied legacy history as belonging to the current account.
    if (item.ownerAccountId) return String(item.ownerAccountId) === String(folder);
    const originalNumber = item.ownerAccountNumber ?? item.accountNumber ?? item.account_number ?? item.stk ?? item.so_tai_khoan;
    if (originalNumber !== undefined && originalNumber !== null && String(originalNumber) !== '') return String(originalNumber) === number;
    const id = String(item.id || key);
    return id === 'TXN-INIT-' + folder;
  })
    .map(([key, item]) => {
      const id = String(item.id || item.transaction_id || item.transactionId || item.trans_id || key);
      const type = String(item.type || item.transaction_type || item.transactionType || 'UNKNOWN').toUpperCase();
      const amount = Number(item.amount ?? item.so_tien ?? item.soTien);
      const rawBalance = item.balance ?? item.new_balance ?? item.account_balance;
      const balance = rawBalance === undefined || rawBalance === null ? null : Number(rawBalance);
      const date = item.createdAt || item.created_at || item.transaction_date || item.transactionDate || null;
      const description = String(item.description || item.noi_dung || item.noidung || item.remark || item.transaction_note || item.transactionNote || '');
      const counterpartyName = String(item.counterparty_name || item.counterpartyName || (type === 'IN' ? item.senderName || item.sender_name : item.receiverName || item.receiver_name) || '');
      const counterpartyAccount = String(item.counterparty_account || item.counterpartyAccount || (type === 'IN' ? item.senderAccount || item.sender_account : item.receiverAccount || item.receiver_account) || '');
      const bank = String(item.counterparty_bank || item.counterpartyBank || item.bankCode || item.bank_code || '');
      const clock = nativeNotificationTime(date);
      // The pre-VCB MB client treats party aliases as notification text. Keep
      // its original history schema; web and VCB retain detailed party aliases.
      const parties = legacyMB && type === 'OUT' ? {} : transactionParties(item, acc);
      const adminGift = type === 'IN' && id.startsWith('GIFT-');
      // Legacy MB prefixes description with these recipient-name aliases,
      // including on incoming gifts. Keep identities in their separate fields.
      if (legacyMB && adminGift) {
        delete parties.recipient_name;
        delete parties.receiver_name;
        delete parties.to_name;
      }
      const giftContent = adminGift ? { transaction_note: description, transactionNote: description, note: description, content: description, remark: description } : {};
      const displayDate = legacyMB ? clock.timestamp : date;
      return { ...parties, ...clock, ...giftContent, id, transaction_id: id, transactionId: id, trans_id: id, transactionCode: id, transaction_code: id,
        ownerAccountId: folder, ownerAccountNumber: number, accountNumber: number, account_number: number, stk: number, so_tai_khoan: number,
        type, transaction_type: type, transactionType: type, amount, so_tien: amount, soTien: amount,
        balance: Number.isFinite(balance) ? balance : null, new_balance: Number.isFinite(balance) ? balance : null,
        account_balance: Number.isFinite(balance) ? balance : null,
        counterparty_name: counterpartyName, counterpartyName, counterparty_account: counterpartyAccount, counterpartyAccount,
        counterparty_bank: bank, counterpartyBank: bank, description, noi_dung: description,
        createdAt: displayDate, created_at: displayDate, transaction_date: displayDate, transactionDate: displayDate };
    }).filter(item => Number.isFinite(item.amount))
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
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

  const list = await getStoredTransactions(acc, folder, currentMode() === 'mb' && req.portalAccess !== true);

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
