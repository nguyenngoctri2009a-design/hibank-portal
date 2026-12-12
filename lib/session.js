import {cleanupExpiredPending,isExpiredPending} from './pending-accounts.js';
import { currentMode } from './database.js';
import { passwordRevision, verifyPassword, isActivated } from './credentials.js';
import { databaseBase, databaseFetch } from './database.js';
import { randomBytes, createHash } from 'node:crypto';
const digest = value => createHash('sha256').update(value).digest('hex');
const credentialTag = (account, token) => digest(token + ':' + passwordRevision(account) + (account.authVersion ? ':' + account.authVersion : ''));
export function resolveIdentity(accounts, identity) {
  const query = String(identity || '').trim().toLowerCase();
  if (!query) return null;
  const entries = Object.entries(accounts);
  const names = entries.filter(([key, a]) => [key, a.TK, a.username].some(value => value && String(value).toLowerCase() === query));
  const matches = names.length ? names : entries.filter(([, a]) => [a.STK, a.accountNumber, a.stk, a.phone, a.sdt].some(value => value && String(value).toLowerCase() === query));
  return matches.length === 1 ? matches[0][1] : null;
}
export async function issueSession(account, { scope = 'app' } = {}) {
  if(isExpiredPending(account))throw Object.assign(new Error('Tài khoản chưa kích hoạt quá 24 giờ đã hết hạn'),{status:410});
  if (scope !== 'portal' && !isActivated(account)) throw Object.assign(new Error('Tài khoản chưa nhập key tiền để kích hoạt'),{status:403});
  const token = 'tok_' + currentMode() + '_' + account._folder + '_' + randomBytes(32).toString('hex');
  const response = await databaseFetch(databaseBase() + '/mbbank/auth_sessions/' + digest(token) + '.json', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner: account._folder, bank: currentMode(), scope, expiresAt: Date.now() + 86400000, credentialTag: credentialTag(account, token) })
  });
  if (!response.ok) throw new Error('Không tạo được phiên đăng nhập');
  return token;
}
export async function authenticatedAccount(req, accounts, requested, password) {
  const auth = String(req.headers?.authorization || '');
  if (auth) {
    const match = auth.match(/^Bearer (\S+)$/i);
    if (!match) return null;
    const token = match[1];
    const response = await databaseFetch(databaseBase() + '/mbbank/auth_sessions/' + digest(token) + '.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Không kiểm tra được phiên');
    const session = await response.json();
    if (!session || !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now() || !Object.hasOwn(accounts, session.owner)) return null;
    const account = accounts[session.owner];
    if(isExpiredPending(account)){await cleanupExpiredPending();return null;}
    if (account.locked===true) return null;
    if (session.bank !== currentMode() || session.credentialTag !== credentialTag(account, token)) return null;
    if (session.scope === 'portal' && req.portalAccess !== true) return null;
    if (!isActivated(account) && !(session.scope === 'portal' && req.portalAccess === true && req.allowPending === true)) return null;
    if (requested && resolveIdentity(accounts, requested)?._folder !== account._folder) return null;
    return account;
  }
  const account = resolveIdentity(accounts, requested);
  if(isExpiredPending(account)){await cleanupExpiredPending();return null;}
  return account && isActivated(account) && password && verifyPassword(account, password) ? account : null;
}

export async function loadAccounts() {
  const response = await databaseFetch(databaseBase() + '/.json?ts=' + Date.now(), { cache: 'no-store' });
  if (!response.ok) throw new Error('Không tải được tài khoản');
  const root = (await response.json()) || {};
  const ignored = new Set(['mbbank','api_logs','recipients','transactions','logs','config','balance','active_account']);
  const accountsMap = {};
  for (const [key, a] of Object.entries(root)) {
    if (!ignored.has(key) && a && typeof a === 'object' && !Array.isArray(a) && (a.TK || a.username || a.STK || a.accountNumber) && (a.passwordHash || a.MK || a.password)) accountsMap[key] = { ...a, _folder: key };
  }
  return { accountsMap };
}

// This backend is a simulator; no bank settlement is performed.
export const simulationNotice = 'MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT';
export function markSimulationResponse(res) {
  res.setHeader('X-Simulation', 'true');
  const json = res.json.bind(res);
  res.json = payload => json({ ...payload, simulation: true, notice: simulationNotice });
}
export function balanceAliases(balance) {
  return Object.fromEntries(['balance','TIEN','accountBalance','account_balance','availableBalance','available_balance','currentBalance','current_balance','new_balance','so_tien','soTien','sotien'].map(key => [key, balance]));
}
function balanceError(message, status = 503) { return Object.assign(new Error(message), { status }); }
// Firebase ETag/If-Match implements compare-and-swap across Vercel instances.
// Retry from the latest account snapshot so a deposit and debit cannot overwrite each other.
export async function updateBalanceAtomically(folder, change, record, credentials = {}) {
  const url = databaseBase() + '/' + encodeURIComponent(folder) + '.json';
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await databaseFetch(url, { headers: { 'X-Firebase-ETag': 'true' }, cache: 'no-store' });
    if (!response.ok) throw balanceError('Không tải được số dư');
    const etag = response.headers?.get('etag');
    if (!etag) throw balanceError('Không xác minh được phiên bản số dư');
    const current = await response.json();
    if (!current || typeof current !== 'object' || Array.isArray(current)) throw balanceError('Tài khoản không còn tồn tại', 404);
    if (!isActivated(current)) throw balanceError('Tài khoản chưa được kích hoạt', 403);
    if (credentials.authVersion !== undefined && String(current.authVersion||'') !== credentials.authVersion) throw balanceError('Phiên đăng nhập đã thay đổi',401);
    if (credentials.credentialVersion !== undefined && passwordRevision(current) !== credentials.credentialVersion) throw balanceError('Phiên đăng nhập đã thay đổi',401);
    if (credentials.password !== undefined && !verifyPassword(current, credentials.password)) throw balanceError('Phiên đăng nhập đã thay đổi', 401);
    if (credentials.pin !== undefined && String(current.pin || current.OTP || current.otp || '000000').trim() !== credentials.pin) throw balanceError('Mã PIN đã thay đổi', 401);
    if (Object.hasOwn(current.transactions || {}, record.id)) throw balanceError('Mã giao dịch đã tồn tại, vui lòng thử lại', 409);
    const previousBalance = current.balance ?? current.TIEN ?? 0;
    if (!Number.isSafeInteger(previousBalance) || previousBalance < 0) throw balanceError('Số dư lưu trữ không hợp lệ');
    const balance = change(previousBalance);
    if (!Number.isSafeInteger(balance)) throw balanceError('Số dư vượt giới hạn hợp lệ', 400);
    if (balance < 0) throw balanceError('Số dư không đủ', 400);
    const delta = balance - previousBalance;
    const adjustment = record.type === 'ADJUST';
    const transaction = { ...record, balance, new_balance: balance, account_balance: balance, accountBalance: balance, available_balance: balance, availableBalance: balance, current_balance: balance, currentBalance: balance, simulation: true, notice: simulationNotice };
    if (adjustment) {
      transaction.type = transaction.transaction_type = transaction.transactionType = delta >= 0 ? 'IN' : 'OUT';
      transaction.amount = transaction.so_tien = transaction.soTien = Math.abs(delta);
      transaction.description = delta >= 0 ? 'Điều chỉnh tăng số dư' : 'Điều chỉnh giảm số dư';
    }
    const description = String(transaction.description || 'Giao dịch');
    for (const field of ['description','noi_dung','noidung','remark','transaction_note','transactionNote']) transaction[field] = description;
    const updated = { ...current, ...balanceAliases(balance), simulation: true, updatedAt: new Date().toISOString() };
    if (delta !== 0) updated.transactions = { ...current.transactions, [record.id]: transaction };
    const saved = await databaseFetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'if-match': etag }, body: JSON.stringify(updated) });
    if (saved.status === 412) continue;
    if (!saved.ok) throw balanceError('Không lưu được số dư và giao dịch');
    return { previousBalance, balance, transaction: delta !== 0 ? transaction : null };
  }
  throw balanceError('Số dư đang thay đổi, vui lòng thử lại', 409);
}

// Legacy Dart notification formatters read DateTime fields without toLocal().
// Keep the UTC instant separately and supply Vietnam wall time only at this boundary.
export function nativeNotificationTime(value) {
  const instant = new Date(value === null || value === undefined || value === '' ? NaN : value);
  if (!Number.isFinite(instant.getTime())) return { timestamp: null, timestamp_utc: null, time_zone: 'Asia/Ho_Chi_Minh', date: null, time: null };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(instant).map(part => [part.type, part.value]));
  return {
    timestamp: parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute + ':' + parts.second,
    timestamp_utc: instant.toISOString(), time_zone: 'Asia/Ho_Chi_Minh',
    date: parts.day + '/' + parts.month + '/' + parts.year, time: parts.hour + ':' + parts.minute
  };
}
