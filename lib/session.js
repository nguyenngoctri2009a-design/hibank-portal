import { randomBytes, createHash } from 'node:crypto';
const BASE = 'https://sfsdfsf-c4c13-default-rtdb.asia-southeast1.firebasedatabase.app';
const digest = value => createHash('sha256').update(value).digest('hex');
const credentialTag = (account, token) => digest(token + ':' + String(account.MK ?? account.password ?? ''));
export function resolveIdentity(accounts, identity) {
  const query = String(identity || '').trim().toLowerCase();
  if (!query) return null;
  const entries = Object.entries(accounts);
  const names = entries.filter(([key, a]) => [key, a.TK, a.username].some(value => value && String(value).toLowerCase() === query));
  const matches = names.length ? names : entries.filter(([, a]) => [a.STK, a.accountNumber, a.stk, a.phone, a.sdt].some(value => value && String(value).toLowerCase() === query));
  return matches.length === 1 ? matches[0][1] : null;
}
export async function issueSession(account) {
  const token = 'tok_mb_' + account._folder + '_' + randomBytes(32).toString('hex');
  const response = await fetch(BASE + '/mbbank/auth_sessions/' + digest(token) + '.json', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner: account._folder, expiresAt: Date.now() + 86400000, credentialTag: credentialTag(account, token) })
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
    const response = await fetch(BASE + '/mbbank/auth_sessions/' + digest(token) + '.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Không kiểm tra được phiên');
    const session = await response.json();
    if (!session || !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now() || !Object.hasOwn(accounts, session.owner)) return null;
    const account = accounts[session.owner];
    if (session.credentialTag !== credentialTag(account, token)) return null;
    if (requested && resolveIdentity(accounts, requested)?._folder !== account._folder) return null;
    return account;
  }
  const account = resolveIdentity(accounts, requested);
  return account && password && String(account.MK ?? account.password ?? '') === password ? account : null;
}

export async function loadAccounts() {
  const response = await fetch(BASE + '/.json?ts=' + Date.now(), { cache: 'no-store' });
  if (!response.ok) throw new Error('Không tải được tài khoản');
  const root = (await response.json()) || {};
  const ignored = new Set(['mbbank','api_logs','recipients','transactions','logs','config','balance','active_account']);
  const accountsMap = {};
  for (const [key, a] of Object.entries(root)) {
    if (!ignored.has(key) && a && typeof a === 'object' && !Array.isArray(a) && (a.TK || a.username || a.STK || a.accountNumber) && (a.MK || a.password)) accountsMap[key] = { ...a, _folder: key };
  }
  return { accountsMap };
}
