import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { randomBytes, createHash } from 'node:crypto';
import { BANKS, findBank } from '../lib/banks.js';
import { decodeVietQR, crc16 } from '../lib/vietqr.js';

const sourceFor = async file => (await fs.readFile(new URL('../' + file, import.meta.url), 'utf8')).replace(/^import[^\n]+\n/gm, '').replaceAll('export default ', '').replaceAll('export ', '');
const loginSource = await sourceFor('api/auth/login.js');
const sessionSource = await sourceFor('lib/session.js');
const memberHtml = await fs.readFile(new URL('../index.html', import.meta.url), 'utf8');
const memberSource = memberHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
const account = { TK: 'alice', username: 'alice', MK: 'Correct Pass', STK: '123456', phone: '0900123456', balance: 0, OTP: '001234' };

const defaultDb = () => ({ mbbank: { active_account: 'bob' }, alice: { ...account }, bob: { ...account, TK: 'bob', username: 'bob', STK: '999999', phone: '0900999999', MK: 'Bob Pass', balance: 500 } });
function apiContext(source, db, options = {}) {
  const calls = [];
  const context = vm.createContext({ randomBytes, createHash, findBank, decodeVietQR, attachLookupDiagnostics() {}, console, fetch: async (url, init = {}) => {
    const method = init.method || 'GET'; calls.push({ url, method });
    if (options.failed || (options.failWrites && method !== 'GET')) return { ok: false, status: 503 };
    const parts = new URL(url).pathname.replace(/\.json$/, '').split('/').filter(Boolean).map(decodeURIComponent);
    let parent = db;
    for (const key of parts.slice(0, -1)) { if (method !== 'GET') parent[key] ||= {}; parent = parent?.[key]; }
    const key = parts.at(-1);
    const snapshot = structuredClone(parts.length ? parent?.[key] ?? null : db);
    const etag = value => '"' + createHash('sha256').update(JSON.stringify(value)).digest('hex') + '"';
    const version = etag(snapshot);
    if (init.headers?.['if-match'] && init.headers['if-match'] !== etag(parts.length ? parent?.[key] ?? null : db)) return { ok: false, status: 412 };
    if (method === 'PUT') parent[key] = JSON.parse(init.body);
    if (method === 'PATCH') { for (const [updateKey, value] of Object.entries(JSON.parse(init.body))) { let target = parent[key]; const path = updateKey.split('/'); for (const segment of path.slice(0, -1)) target = target[segment] ||= {}; target[path.at(-1)] = value; } }
    if (method === 'DELETE') delete parent[key];
    return { ok: true, status: 200, headers: { get: name => name.toLowerCase() === 'etag' && !options.noEtag ? version : null }, json: async () => snapshot };
  } });
  new vm.Script(sessionSource).runInContext(context);
  context.getLiveAccountsMap = context.loadAccounts;
  new vm.Script('this.handler = (function () {\n' + source + '\nreturn handler;})()').runInContext(context);
  return { context, calls };
}
async function invoke(api, body = {}, query = {}, headers = {}, method = 'POST') {
  const result = { setHeader() {}, status(code) { this.statusCode = code; return this; }, json(data) { this.data = data; return this; }, end() { return this; } };
  await api.context.handler({ method, body, headers, query }, result);
  return { ...result, calls: api.calls };
}
async function request(body, options = {}) {
  return invoke(apiContext(loginSource, options.accounts || defaultDb(), options), body);
}

for (const [name, body] of [
  ['empty credentials', {}], ['missing password', { username: 'alice' }], ['missing username', { password: 'Correct Pass' }],
  ['unknown account with a valid password', { username: '1111', password: 'Correct Pass' }],
  ['incorrect password', { username: 'alice', password: 'wrong' }],
  ['password with incorrect letter case', { username: 'alice', password: 'correct pass' }],
  ['partial account number', { username: '123', password: 'Correct Pass' }],
]) test('rejects ' + name, async () => { const result = await request(body); assert.equal(result.statusCode, 401); assert.equal(result.data.success, false); assert.equal(result.data.user, undefined); });

for (const username of ['alice', '123456', '0900123456']) test('accepts exact identity ' + username, async () => {
  const result = await request({ username, password: 'Correct Pass' });
  assert.equal(result.statusCode, 200); assert.equal(result.data.user.username, 'alice');
  assert.equal(result.data.user.otp, '001234'); assert.equal(result.data.user.balance, 0);
  assert.equal(result.data.user.password, undefined); assert.ok(result.calls.every(call => call.method === 'GET' || call.url.includes('/auth_sessions/')));
});

test('rejects ambiguous phone aliases', async () => {
  const result = await request({ username: '0900123456', password: 'Correct Pass' }, { accounts: { alice: account, bob: { ...account, TK: 'bob', username: 'bob', STK: '9999' } } });
  assert.equal(result.statusCode, 401);
});
test('database failure cannot become a successful login', async () => {
  const result = await request({ username: 'alice', password: 'Correct Pass' }, { failed: true });
  assert.equal(result.statusCode, 503); assert.equal(result.data.success, false);
});

function memberContext(response = { ok: false, data: { success: false, message: 'Sai thông tin' } }, tokenStorage = new Map()) {
  const elements = new Map(); const storage = new Map([['mb_member_session', JSON.stringify(account)]]);
  const getElementById = id => { if (!elements.has(id)) elements.set(id, { value: '', style: {}, children: [], replaceChildren(...items) { this.children = items; }, append(...items) { this.children.push(...items); }, addEventListener(event, callback) { this[event] = callback; } }); return elements.get(id); };
  const context = vm.createContext({ document: { getElementById, createElement: tag => ({ tag, style: {}, children: [], append(...items) { this.children.push(...items); } }) }, window: { addEventListener() {} }, sessionStorage: { getItem: key => tokenStorage.get(key), setItem: (key, value) => tokenStorage.set(key, value), removeItem: key => tokenStorage.delete(key) }, localStorage: { getItem: key => storage.get(key), removeItem: key => storage.delete(key), setItem: (key, value) => storage.set(key, value) }, fetch: async () => ({ ok: response.ok, json: async () => response.data }), console });
  new vm.Script(memberSource).runInContext(context);
  return { context, getElementById, storage, tokenStorage };
}

test('stored profile is not proof of login', () => {
  const { context, getElementById, storage } = memberContext();
  vm.runInContext('checkSession()', context);
  assert.equal(vm.runInContext('currentSession', context), null);
  assert.equal(getElementById('portal-view').style.display, 'none');
  assert.equal(getElementById('login-view').style.display, 'flex');
  assert.equal(storage.has('mb_member_session'), false);
});
test('failed credentials do not open the portal', async () => {
  const { context, getElementById, storage } = memberContext();
  getElementById('login-user').value = '1111'; getElementById('login-pass').value = '123456';
  await getElementById('member-login-form').submit({ preventDefault() {} });
  assert.equal(vm.runInContext('currentSession', context), null);
  assert.equal(getElementById('portal-view').style.display, 'none');
  assert.equal(getElementById('login-error').style.display, 'block');
  assert.equal(storage.has('mb_member_session'), false);
});
test('unauthenticated screen contains no shared account or balance banner', () => {
  assert.equal(memberHtml.includes('App MB Active'), false);
  assert.equal(memberHtml.includes('updateLoginBanner'), false);
});

const bankSource = await sourceFor('api/app/user-bank-account.js');
const txSource = await sourceFor('api/app/transactions.js');
const transferSource = await sourceFor('api/app/transfer.js');
const recipientsSource = await sourceFor('api/app/recipients.js');
const findSource = await sourceFor('api/app/find_bank.js');
test('A and B sessions remain independent across profile refreshes', async () => {
  const db = defaultDb();
  const a = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const b = await invoke(apiContext(loginSource, db), { username: 'bob', password: 'Bob Pass' });
  assert.notEqual(a.data.token, b.data.token);
  assert.equal(db.mbbank.active_account, 'bob');
  for (const [token, username] of [[a.data.token, 'alice'], [b.data.token, 'bob'], [a.data.token, 'alice']]) {
    const result = await invoke(apiContext(bankSource, db), {}, {}, { authorization: 'Bearer ' + token }, 'GET');
    assert.equal(result.statusCode, 200); assert.equal(result.data.user.username, username);
  }
  const mismatch = await invoke(apiContext(bankSource, db), {}, { username: 'bob' }, { authorization: 'Bearer ' + a.data.token }, 'GET');
  assert.equal(mismatch.statusCode, 401);
});
test('missing, forged, expired and password-invalidated sessions fail closed', async () => {
  const db = defaultDb();
  for (const token of ['', 'tok_mb_alice_12345']) {
    const result = await invoke(apiContext(bankSource, db), {}, {}, token ? { authorization: 'Bearer ' + token } : {}, 'GET');
    assert.equal(result.statusCode, 401);
  }
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const headers = { authorization: 'Bearer ' + login.data.token };
  db.alice.MK = 'changed';
  assert.equal((await invoke(apiContext(bankSource, db), {}, {}, headers, 'GET')).statusCode, 401);
  db.alice.MK = 'Correct Pass';
  Object.values(db.mbbank.auth_sessions)[0].expiresAt = 1;
  assert.equal((await invoke(apiContext(bankSource, db), {}, {}, headers, 'GET')).statusCode, 401);
});
test('deleted account never falls back to B', async () => {
  const db = defaultDb();
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  delete db.alice;
  assert.equal((await invoke(apiContext(bankSource, db), {}, {}, { authorization: 'Bearer ' + login.data.token }, 'GET')).statusCode, 401);
});
test('recipient save, lookup, list and delete belong to the token owner', async () => {
  const db = defaultDb();
  db.bob.recipients = { MB_777: { accountNumber: '777', bankCode: 'MB', customerName: 'BOB NAME' } };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const headers = { authorization: 'Bearer ' + login.data.token };
  const payload = { accountNumber: '777', bankCode: 'MB', customerName: 'ALICE NAME' };
  assert.equal((await invoke(apiContext(recipientsSource, db), payload, {}, headers, 'PUT')).statusCode, 200);
  assert.equal(db.alice.recipients.MB_777.customerName, 'ALICE NAME');
  assert.equal(db.bob.recipients.MB_777.customerName, 'BOB NAME');
  const lookup = await invoke(apiContext(findSource, db), {}, { account_number: '777', bank_code: 'MB' }, headers, 'GET');
  assert.equal(lookup.data.account_name, 'ALICE NAME');
  const list = await invoke(apiContext(recipientsSource, db), {}, {}, headers, 'GET');
  assert.equal(list.data.recipients.MB_777.customerName, 'ALICE NAME');
  await invoke(apiContext(recipientsSource, db), payload, {}, headers, 'DELETE');
  assert.equal(db.alice.recipients.MB_777, undefined); assert.equal(db.bob.recipients.MB_777.customerName, 'BOB NAME');
});
test('history and transfer reject requests targeting a different account', async () => {
  const db = defaultDb();
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const headers = { authorization: 'Bearer ' + login.data.token };
  const history = await invoke(apiContext(txSource, db), {}, { username: 'bob' }, headers, 'GET');
  assert.equal(history.statusCode, 401);
  const transfer = await invoke(apiContext(transferSource, db), { sender_account: 'bob', amount: 1, pin: '001234' }, {}, headers);
  assert.equal(transfer.statusCode, 401); assert.equal(db.bob.balance, 500);
});
test('admin page offers independent accounts without activation', async () => {
  const html = await fs.readFile(new URL('../admin.html', import.meta.url), 'utf8');
  assert.equal(/setActiveAccount|check-set-active|Dự Phòng|Kích hoạt/.test(html), false);
});

const dispatchSource = await sourceFor('api/dispatch.js');
test('admin create and update keep accounts and balances separate', async () => {
  const db = defaultDb(); const headers = { 'x-admin-key': '2009' };
  const create = await invoke(apiContext(dispatchSource, db), { action: 'save_account', username: 'charlie', accountNumber: '333', password: '123456', otp: '000123', balance: 0, customerName: 'CHARLIE' }, {}, headers);
  assert.equal(create.statusCode, 200); assert.equal(db.charlie.MK, '123456'); assert.equal(db.charlie.OTP, '000123'); assert.equal(db.charlie.balance, 0); assert.equal(db.charlie.recipients, undefined);
  const update = await invoke(apiContext(dispatchSource, db), { action: 'update_balance', accountNumber: 'bob', balance: 100 }, {}, headers);
  assert.equal(update.statusCode, 200); assert.equal(db.bob.balance, 100); assert.equal(db.alice.balance, 0); assert.equal(db.mbbank.active_account, 'bob'); assert.equal(db.balance, undefined); assert.equal(db.mbbank.balance, undefined);
});
test('shared activation action is no longer available', async () => {
  const db = defaultDb();
  const result = await invoke(apiContext(dispatchSource, db), { action: 'set_active', accountNumber: 'alice' }, {}, { 'x-admin-key': '2009' });
  assert.equal(result.statusCode, 400); assert.equal(db.mbbank.active_account, 'bob');
});
test('account list requires the admin key', async () => {
  const result = await invoke(apiContext(dispatchSource, defaultDb()), {}, {}, {}, 'GET');
  assert.equal(result.statusCode, 401); assert.equal(result.data.accounts, undefined);
});

test('logout clears the previous account log and balance comparison', () => {
  const { context, getElementById } = memberContext();
  vm.runInContext("currentSession = { username: 'alice', token: 'session-a' }; lastBalance = 100; log('ALICE ONLY');", context);
  assert.ok(getElementById('pipeline-log').textContent.includes('ALICE ONLY'));
  vm.runInContext('memberLogout()', context);
  assert.equal(getElementById('pipeline-log').textContent, '');
  assert.equal(vm.runInContext('lastBalance', context), null);
  vm.runInContext("currentSession = { username: 'bob', token: 'session-b' }; log('BOB ONLY'); log('STALE ALICE', 'session-a');", context);
  assert.ok(getElementById('pipeline-log').textContent.includes('BOB ONLY'));
  assert.ok(!getElementById('pipeline-log').textContent.includes('ALICE'));
});
test('late profile errors from A cannot appear in B log', async () => {
  const { context, getElementById } = memberContext();
  let rejectRequest;
  context.fetch = () => new Promise((resolve, reject) => { rejectRequest = reject; });
  vm.runInContext("currentSession = { username: 'alice', token: 'session-a' };", context);
  const pending = vm.runInContext('loadUserAccount()', context);
  vm.runInContext("memberLogout(); currentSession = { username: 'bob', token: 'session-b' }; log('BOB ONLY');", context);
  rejectRequest(new Error('ALICE REQUEST FAILED'));
  await pending;
  assert.ok(getElementById('pipeline-log').textContent.includes('BOB ONLY'));
  assert.ok(!getElementById('pipeline-log').textContent.includes('ALICE'));
});
test('late lookup response from A cannot appear in B log or result', async () => {
  const { context, getElementById } = memberContext();
  let finishRequest;
  context.fetch = () => new Promise(resolve => { finishRequest = resolve; });
  vm.runInContext("currentSession = { username: 'alice', token: 'session-a' };", context);
  getElementById('rec-bank').value = 'MB'; getElementById('rec-acc').value = '777';
  const pending = vm.runInContext('testLookup()', context);
  vm.runInContext("memberLogout(); currentSession = { username: 'bob', token: 'session-b' }; log('BOB ONLY');", context);
  finishRequest({ ok: true, json: async () => ({ success: true, account_name: 'ALICE RECIPIENT' }) });
  await pending;
  assert.ok(!getElementById('pipeline-log').textContent.includes('ALICE'));
  assert.equal(getElementById('test-result-display').textContent, '');
});

test('history returns recorded IN/OUT entries with original balances and stable IDs', async () => {
  const db = defaultDb();
  db.alice.transactions = {
    first: { accountNumber: '123456', type: 'IN', amount: 1000, balance: 1000, createdAt: '2026-12-01T01:00:00Z', description: 'credit' },
    second: { accountNumber: '123456', type: 'OUT', amount: 1000, balance: 0, createdAt: '2026-12-02T01:00:00Z', receiverName: 'ALICE RECIPIENT', receiverAccount: '0777', description: 'debit' }
  };
  db.bob.transactions = { other: { type: 'IN', amount: 999, balance: 999 } };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const result = await invoke(apiContext(txSource, db), {}, {}, { authorization: 'Bearer ' + login.data.token }, 'GET');
  assert.equal(result.statusCode, 200); assert.equal(result.data.transactions.length, 2);
  assert.equal(result.data.transactions[0].id, 'second'); assert.equal(result.data.transactions[0].type, 'OUT');
  assert.equal(result.data.transactions[0].balance, 0); assert.equal(result.data.transactions[1].balance, 1000);
  assert.equal(result.data.transactions[0].counterparty_account, '0777');
  assert.equal(result.data.transactions.some(item => item.id === 'other'), false);
});
test('empty history does not invent a deposit from the current balance', async () => {
  const db = defaultDb();
  const login = await invoke(apiContext(loginSource, db), { username: 'bob', password: 'Bob Pass' });
  const result = await invoke(apiContext(txSource, db), {}, {}, { authorization: 'Bearer ' + login.data.token }, 'GET');
  assert.equal(result.data.total, 0); assert.equal(result.data.transactions.length, 0);
});
test('blank recipient lookup explains what to select without sending an empty request', async () => {
  const { context, getElementById } = memberContext(); let calls = 0;
  context.fetch = async () => { calls++; throw new Error('should not fetch'); };
  vm.runInContext("currentSession = { username: 'alice', token: 'session-a' };", context);
  await vm.runInContext('testLookup()', context);
  assert.equal(calls, 0); assert.ok(getElementById('test-result-display').textContent.includes('Nhập STK'));
});
test('saved recipient lookup preserves the leading zero and selects its bank', async () => {
  const { context, getElementById } = memberContext(); let requested;
  context.fetch = async url => { requested = url; return { ok: true, status: 200, json: async () => ({ success: true, account_name: 'SAVED NAME' }) }; };
  vm.runInContext("currentSession = { username: 'alice', token: 'session-a' };", context);
  await vm.runInContext("lookupSavedRecipient('0886189378', 'MB')", context);
  assert.equal(getElementById('rec-acc').value, '0886189378'); assert.equal(getElementById('rec-bank').value, 'MB');
  assert.ok(requested.includes('account_number=0886189378')); assert.ok(getElementById('test-result-display').textContent.includes('SAVED NAME'));
});
test('old account history cannot render after switching account', async () => {
  const { context, getElementById } = memberContext(); let finish;
  context.fetch = () => new Promise(resolve => { finish = resolve; });
  vm.runInContext("currentSession = { username: 'alice', token: 'session-a' };", context);
  const pending = vm.runInContext('loadTransactions()', context);
  vm.runInContext("memberLogout(); currentSession = { username: 'bob', token: 'session-b' };", context);
  finish({ ok: true, status: 200, json: async () => ({ success: true, transactions: [{ id: 'alice-tx', type: 'OUT', amount: 10 }] }) });
  await pending; assert.equal(getElementById('transactions-list').children.length, 0);
});

test('copied legacy history is filtered by its original account instead of relabeled', async () => {
  const db = defaultDb();
  db.alice.transactions = {
    own: { accountNumber: '123456', type: 'IN', amount: 10, balance: 10 },
    copied: { accountNumber: '999999', type: 'OUT', amount: 20, balance: 480 },
    tagged: { ownerAccountId: 'bob', accountNumber: '123456', type: 'IN', amount: 30 },
    unassigned: { type: 'IN', amount: 40 },
    init: { id: 'TXN-INIT-bob', type: 'IN', amount: 50 }
  };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const result = await invoke(apiContext(txSource, db), {}, {}, { authorization: 'Bearer ' + login.data.token }, 'GET');
  assert.equal(result.data.transactions.length, 1);
  assert.equal(result.data.transactions[0].id, 'own');
  assert.equal(result.data.transactions[0].ownerAccountId, 'alice');
  assert.equal(db.alice.transactions.copied.accountNumber, '999999');
});

test('successful sender update writes balance and history only within that owner', async () => {
  const db = defaultDb(); db.alice.balance = 1000;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const api = apiContext(transferSource, db);
  const result = await invoke(api, { sender_account: 'alice', receiver_account_number: '0777', amount: 100, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token });
  assert.equal(result.statusCode, 200); assert.equal(db.alice.balance, 900); assert.equal(db.bob.balance, 500);
  const records = Object.values(db.alice.transactions);
  assert.equal(records.length, 1); assert.equal(records[0].ownerAccountId, 'alice'); assert.equal(records[0].balance, 900);
  const writes = api.calls.filter(call => call.method !== 'GET'); assert.equal(writes.length, 1); assert.ok(writes[0].url.endsWith('/alice.json'));
  assert.equal(db.balance, undefined); assert.equal(db.mbbank.balance, undefined);
});
test('failed transaction write is not returned as a completed transfer', async () => {
  const db = defaultDb(); db.alice.balance = 1000;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const result = await invoke(apiContext(transferSource, db, { failWrites: true }), { sender_account: 'alice', receiver_account_number: '0777', amount: 100, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token });
  assert.equal(result.statusCode, 503); assert.equal(result.data.success, false); assert.equal(db.alice.balance, 1000); assert.equal(db.alice.transactions, undefined);
});
test('negative and fractional amounts cannot alter a balance', async () => {
  const db = defaultDb(); db.alice.balance = 1000;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  for (const amount of [-100, 0, 1.5]) {
    const result = await invoke(apiContext(transferSource, db), { sender_account: 'alice', receiver_account_number: '0777', amount, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token });
    assert.equal(result.statusCode, 400); assert.equal(db.alice.balance, 1000);
  }
});
test('new account cannot reuse an existing account number', async () => {
  const db = defaultDb();
  const result = await invoke(apiContext(dispatchSource, db), { action: 'save_account', username: 'charlie', accountNumber: '123456', password: '123456', otp: '000123', balance: 0 }, {}, { 'x-admin-key': '2009' });
  assert.equal(result.statusCode, 409); assert.equal(db.charlie, undefined);
});

// App/web simulator balance synchronization regressions.
test('receiver account_number is not treated as the authenticated sender', async () => {
  const db = defaultDb(); db.alice.balance = 1000;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const result = await invoke(apiContext(transferSource, db), { account_number: '0777', amount: 100, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token });
  assert.equal(result.statusCode, 200); assert.equal(result.data.balance, 900);
  assert.equal(db.alice.balance, 900); assert.equal(db.bob.balance, 500);
  assert.equal(result.data.simulation, true); assert.ok(result.data.notice.includes('KHÔNG PHẢI TIỀN THẬT'));
});
test('admin deposit is returned by the same app account API and history', async () => {
  const db = defaultDb();
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const headers = { authorization: 'Bearer ' + login.data.token };
  const deposit = await invoke(apiContext(dispatchSource, db), { action: 'deposit', accountNumber: '123456', amount: 250 }, {}, { 'x-admin-key': '2009' });
  assert.equal(deposit.statusCode, 200); assert.equal(deposit.data.newBalance, 250);
  const profile = await invoke(apiContext(bankSource, db), {}, {}, headers, 'GET');
  assert.equal(profile.data.account.balance, 250); assert.equal(db.bob.balance, 500);
  const history = await invoke(apiContext(txSource, db), {}, {}, headers, 'GET');
  assert.equal(history.data.transactions.length, 1); assert.equal(history.data.transactions[0].amount, 250);
  assert.ok(history.data.transactions[0].description.includes('KHÔNG PHẢI TIỀN THẬT'));
  assert.equal(db.alice.available_balance, 250); assert.equal(db.alice.TIEN, 250);
});
test('simultaneous app debit and admin deposit preserve both balance changes and records', async () => {
  const db = defaultDb(); db.alice.balance = 1000;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const [debit, deposit] = await Promise.all([
    invoke(apiContext(transferSource, db), { account_number: '0777', amount: 100, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token }),
    invoke(apiContext(dispatchSource, db), { action: 'deposit', accountNumber: 'alice', amount: 250 }, {}, { 'x-admin-key': '2009' })
  ]);
  assert.equal(debit.statusCode, 200); assert.equal(deposit.statusCode, 200);
  assert.equal(db.alice.balance, 1150); assert.equal(db.alice.TIEN, 1150);
  assert.equal(Object.values(db.alice.transactions).length, 2); assert.equal(db.bob.balance, 500);
});
test('concurrent debits cannot spend the same balance twice', async () => {
  const db = defaultDb(); db.alice.balance = 100;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const results = await Promise.all([1,2].map(() => invoke(apiContext(transferSource, db), { account_number: '0777', amount: 80, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token })));
  assert.deepEqual(results.map(r => r.statusCode).sort(), [200,400]);
  assert.equal(db.alice.balance, 20); assert.equal(Object.keys(db.alice.transactions).length, 1);
});
test('missing ETag refuses a balance write instead of overwriting another update', async () => {
  const db = defaultDb(); db.alice.balance = 1000;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const result = await invoke(apiContext(transferSource, db, { noEtag: true }), { account_number: '0777', amount: 100, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token });
  assert.equal(result.statusCode, 503); assert.equal(db.alice.balance, 1000); assert.equal(db.alice.transactions, undefined);
});
test('admin deposit rejects overflow without changing the account', async () => {
  const db = defaultDb(); db.alice.balance = Number.MAX_SAFE_INTEGER;
  const result = await invoke(apiContext(dispatchSource, db), { action: 'deposit', accountNumber: 'alice', amount: 1 }, {}, { 'x-admin-key': '2009' });
  assert.equal(result.statusCode, 400); assert.equal(db.alice.balance, Number.MAX_SAFE_INTEGER);
});
test('GET cannot cause an app balance mutation', async () => {
  const db = defaultDb();
  const result = await invoke(apiContext(transferSource, db), { account_number: '0777', amount: 100, pin: '001234' }, {}, {}, 'GET');
  assert.equal(result.statusCode, 405); assert.equal(result.calls.length, 0);
});
test('member and admin pages visibly disclose simulated money', async () => {
  for (const page of ['index.html','admin.html']) {
    const html = await fs.readFile(new URL('../' + page, import.meta.url), 'utf8');
    assert.ok(html.includes('MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT'));
    assert.ok(html.includes('simulation-notice'));
  }
});

// Reload restores a server-validated token, never a cached account or balance.
const persistedTokenKey = 'mb_member_token_v1';
function restoreContext(token = 'session-a') {
  const tokenStorage = new Map([[persistedTokenKey, token]]);
  const member = memberContext(undefined, tokenStorage);
  vm.runInContext('loadRecipientsList = () => {}; loadTransactions = () => {};', member.context);
  return member;
}
test('successful login persists only its token for reload', async () => {
  const { context, getElementById, tokenStorage, storage } = memberContext();
  vm.runInContext('showPortalView = () => {};', context);
  context.fetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true, token: 'session-a', user: { username: 'alice', balance: 777 } }) });
  getElementById('login-user').value = 'alice'; getElementById('login-pass').value = 'Correct Pass';
  await getElementById('member-login-form').submit({ preventDefault() {} });
  assert.equal(tokenStorage.get(persistedTokenKey), 'session-a');
  assert.equal(tokenStorage.size, 1); assert.equal(storage.has('mb_member_session'), false);
  assert.equal(vm.runInContext('currentSession.token', context), 'session-a');
});
test('reload validates saved token and displays fresh API balance', async () => {
  const { context, getElementById, tokenStorage } = restoreContext(); let requested;
  context.fetch = async (url, options) => { requested = { url, options }; return { ok: true, status: 200, json: async () => ({ success: true, account: { username: 'alice', accountNumber: '123456', balance: 321 } }) }; };
  await vm.runInContext('checkSession()', context);
  assert.equal(requested.url, '/api/app/user-bank-account'); assert.equal(requested.options.headers.Authorization, 'Bearer session-a');
  assert.equal(getElementById('portal-view').style.display, 'flex');
  assert.equal(getElementById('stat-bal').textContent, '321 VND');
  assert.equal(vm.runInContext('currentSession.balance', context), 321);
  assert.equal(tokenStorage.get(persistedTokenKey), 'session-a');
});
test('invalid saved token is removed and cannot open the portal', async () => {
  const { context, getElementById, tokenStorage } = restoreContext();
  context.fetch = async () => ({ ok: false, status: 401, json: async () => ({ success: false }) });
  await vm.runInContext('checkSession()', context);
  assert.equal(tokenStorage.has(persistedTokenKey), false);
  assert.equal(getElementById('portal-view').style.display, 'none');
  assert.equal(vm.runInContext('currentSession', context), null);
});
test('network outage preserves saved token but never opens cached account', async () => {
  const { context, getElementById, tokenStorage } = restoreContext();
  context.fetch = async () => { throw new Error('offline'); };
  await vm.runInContext('checkSession()', context);
  assert.equal(tokenStorage.get(persistedTokenKey), 'session-a');
  assert.equal(getElementById('portal-view').style.display, 'none');
  assert.equal(vm.runInContext('currentSession', context), null);
  assert.ok(getElementById('login-error').textContent.includes('khôi phục phiên'));
});
test('logout removes saved token so refresh cannot log back in', async () => {
  const { context, tokenStorage } = restoreContext();
  vm.runInContext('memberLogout()', context);
  assert.equal(tokenStorage.has(persistedTokenKey), false);
});
test('a late restore cannot overwrite a newer account login', async () => {
  const { context, getElementById } = restoreContext(); let finish;
  context.fetch = () => new Promise(resolve => { finish = resolve; });
  const pending = vm.runInContext('checkSession()', context);
  vm.runInContext("memberLogout(); currentSession = { username: 'bob', token: 'session-b' };", context);
  finish({ ok: true, status: 200, json: async () => ({ success: true, account: { username: 'alice', accountNumber: '123456', balance: 888 } }) });
  await pending;
  assert.equal(vm.runInContext('currentSession.username', context), 'bob');
  assert.notEqual(getElementById('stat-bal').textContent, '888 VND');
});
test('overlapping profile refreshes share one request and one server balance', async () => {
  const { context } = memberContext(); let finish; let calls = 0;
  context.fetch = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  vm.runInContext("currentSession = { username: 'alice', token: 'session-a', balance: 999 };", context);
  const first = vm.runInContext('loadUserAccount(true)', context);
  const second = vm.runInContext('loadUserAccount(true)', context);
  assert.equal(first, second); assert.equal(calls, 1);
  finish({ ok: true, status: 200, json: async () => ({ success: true, account: { username: 'alice', accountNumber: '123456', balance: 123 } }) });
  await first; assert.equal(vm.runInContext('currentSession.balance', context), 123);
});

for (const [initial, amount, expected] of [[500000000, 200000000, 300000000], [545356206, 200000000, 345356206]]) {
  test('confirmed native notification uses committed ending balance ' + expected, async () => {
    const db = defaultDb(); db.alice.balance = initial;
    const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
    const result = await invoke(apiContext(transferSource, db), { account_number: '0777', amount, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token });
    assert.equal(result.statusCode, 200);
    const event = result.data.data.account_info;
    assert.equal(event.balance, expected); assert.equal(event.account_balance, expected); assert.equal(event.new_balance, expected);
    assert.equal(event.balance, db.alice.balance); assert.equal(event.amount, amount);
    assert.equal(event.type, 'OUT'); assert.equal(event.is_income, false); assert.equal(event.targetAccount, '123456');
    assert.equal(event.id, result.data.transaction_id); assert.equal(event.simulation, true);
    assert.ok(event.description.includes('KHÔNG PHẢI TIỀN THẬT'));
  });
}
test('failed commit never returns a confirmed notification payload', async () => {
  const db = defaultDb(); db.alice.balance = 500000000;
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const result = await invoke(apiContext(transferSource, db, { failWrites: true }), { account_number: '0777', amount: 200000000, pin: '001234' }, {}, { authorization: 'Bearer ' + login.data.token });
  assert.equal(result.statusCode, 503); assert.equal(result.data.data?.account_info, undefined); assert.equal(db.alice.balance, 500000000);
});


test('empty new-account address book cannot resolve names saved by another owner', async () => {
  const db = defaultDb();
  db.alice.recipients = {};
  db.bob.recipients = {
    MB_2: { accountNumber: '2', bankCode: 'MB', customerName: 'OLD OWNER NAME' },
    MB_987654: { accountNumber: '987654', bankCode: 'MB', customerName: 'OTHER SAVED NAME' }
  };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const headers = { authorization: 'Bearer ' + login.data.token };
  for (const number of ['2', '987654']) {
    const result = await invoke(apiContext(findSource, db), {}, { account_number: number, bank_code: 'MB' }, headers, 'GET');
    assert.equal(result.data.success, false);
    assert.equal(result.data.data, null);
    assert.ok(!JSON.stringify(result.data).includes('OLD OWNER NAME'));
    assert.ok(!JSON.stringify(result.data).includes('OTHER SAVED NAME'));
  }
});

test('deleted recipient stops resolving even when another owner keeps the same number', async () => {
  const db = defaultDb();
  db.alice.recipients = { MB_2: { accountNumber: '2', bankCode: 'MB', customerName: 'ALICE RECIPIENT' } };
  db.bob.recipients = { MB_2: { accountNumber: '2', bankCode: 'MB', customerName: 'BOB RECIPIENT' } };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const headers = { authorization: 'Bearer ' + login.data.token };
  const before = await invoke(apiContext(findSource, db), {}, { account_number: '2', bank_code: 'MB' }, headers, 'GET');
  assert.equal(before.data.account_name, 'ALICE RECIPIENT');
  const removed = await invoke(apiContext(recipientsSource, db), { accountNumber: '2', bankCode: 'MB' }, {}, headers, 'DELETE');
  assert.equal(removed.statusCode, 200);
  const after = await invoke(apiContext(findSource, db), {}, { account_number: '2', bank_code: 'MB' }, headers, 'GET');
  assert.equal(after.data.success, false);
  assert.equal(after.data.data, null);
  assert.equal(db.bob.recipients.MB_2.customerName, 'BOB RECIPIENT');
});


test('expanded bank catalog saves and resolves recipients without mixing banks', async () => {
  const db = defaultDb();
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const headers = { authorization: 'Bearer ' + login.data.token };
  for (const code of ['BVB', 'KBHCM', 'BNPHN', 'AGR', 'CTG']) {
    const saved = await invoke(apiContext(recipientsSource, db), { accountNumber: '001122', bankCode: code, customerName: 'NAME ' + code }, {}, headers, 'PUT');
    assert.equal(saved.statusCode, 200);
    const found = await invoke(apiContext(findSource, db), {}, { account_number: '001122', bank_code: code }, headers, 'GET');
    assert.equal(found.data.success, true);
    assert.equal(found.data.account_name, 'NAME ' + code);
    assert.equal(found.data.bank_name, findBank(code).name);
  }
  for (const [alias, expected] of [['VBA', 'AGR'], ['ICB', 'CTG']]) {
    const found = await invoke(apiContext(findSource, db), {}, { account_number: '001122', bank_code: alias }, headers, 'GET');
    assert.equal(found.data.account_name, 'NAME ' + expected);
  }
});


const qrDecodeSource = await sourceFor('api/vietQrDecode.js');
function demoQr(bin, number) {
  const field = (id, text) => id + String(text.length).padStart(2, '0') + text;
  const merchant = field('00', 'A000000727') + field('01', field('00', bin) + field('01', number)) + field('02', 'QRIBFTTA');
  const raw = field('00', '01') + field('38', merchant) + field('53', '704') + field('58', 'VN') + field('59', 'FAKE QR NAME') + '6304';
  return raw + crc16(raw);
}
test('QR resolves only names saved in the authenticated owner web address book', async () => {
  const db = defaultDb();
  db.alice.recipients = { MB_00123: { accountNumber: '00123', bankCode: 'MB', customerName: 'ALICE SAVED NAME' } };
  db.bob.recipients = { MB_00123: { accountNumber: '00123', bankCode: 'MB', customerName: 'BOB SAVED NAME' } };
  const a = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const b = await invoke(apiContext(loginSource, db), { username: 'bob', password: 'Bob Pass' });
  const raw = demoQr('970422', '00123');
  for (const [token, name] of [[a.data.token, 'ALICE SAVED NAME'], [b.data.token, 'BOB SAVED NAME']]) {
    const result = await invoke(apiContext(qrDecodeSource, db), { code: raw, token, owner: 'bob' });
    assert.equal(result.statusCode, 200);
    assert.equal(result.data.success, true);
    assert.equal(result.data.data.account_number, '00123');
    assert.equal(result.data.data.account_name, name);
    assert.ok(!JSON.stringify(result.data).includes('FAKE QR NAME'));
  }
});
test('QR does not fall back to global contacts, a different bank or deleted recipients', async () => {
  const db = defaultDb();
  db.mbbank.recipients = { MB_00123: { bankCode: 'MB', accountNumber: '00123', customerName: 'GLOBAL NAME' } };
  db.bob.recipients = { MB_00123: { bankCode: 'MB', accountNumber: '00123', customerName: 'BOB NAME' } };
  db.alice.recipients = { BVB_00123: { bankCode: 'BVB', accountNumber: '00123', customerName: 'OTHER BANK' } };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const body = { code: demoQr('970422', '00123'), token: login.data.token };
  const missing = await invoke(apiContext(qrDecodeSource, db), body);
  assert.equal(missing.data.success, false); assert.equal(missing.data.data, null);
  assert.ok(!JSON.stringify(missing.data).includes('GLOBAL NAME'));
  db.alice.recipients.MB_00123 = { bankCode: 'MB', accountNumber: '00123', customerName: 'SAVED FROM WEB' };
  assert.equal((await invoke(apiContext(qrDecodeSource, db), body)).data.account_name, 'SAVED FROM WEB');
  delete db.alice.recipients.MB_00123;
  assert.equal((await invoke(apiContext(qrDecodeSource, db), body)).data.success, false);
});
test('QR requires a valid session and rejects malformed data without balance mutations', async () => {
  const db = defaultDb();
  const raw = demoQr('970422', '00123');
  for (const token of ['', 'forged']) assert.equal((await invoke(apiContext(qrDecodeSource, db), { code: raw, token })).statusCode, 401);
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const bad = await invoke(apiContext(qrDecodeSource, db), { code: raw.slice(0, -4) + '0000', token: login.data.token });
  assert.equal(bad.statusCode, 400);
  assert.equal(db.alice.balance, 0); assert.equal(db.bob.balance, 500);
  assert.equal(bad.calls.filter(c => c.method !== 'GET').length, 0);
});


test('QR matches a saved provider alias by BIN and refuses conflicting names', async () => {
  const db = defaultDb();
  db.alice.recipients = { VICASSO_00123: { bankCode: 'VICASSO', accountNumber: '00123', customerName: 'SAVED ALIAS' } };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const body = { code: demoQr('971022', '00123'), token: login.data.token };
  const result = await invoke(apiContext(qrDecodeSource, db), body);
  assert.equal(result.data.success, true); assert.equal(result.data.bank_code, 'VICASSO');
  const primary = findBank('971022').code;
  db.alice.recipients[primary + '_00123'] = { bankCode: primary, accountNumber: '00123', customerName: 'CONFLICTING NAME' };
  assert.equal((await invoke(apiContext(qrDecodeSource, db), body)).data.success, false);
});


test('legacy bank-list POST routes QR payloads to scoped QR lookup, not transfer', async () => {
  const db = defaultDb();
  db.alice.recipients = { MB_00123: { bankCode: 'MB', accountNumber: '00123', customerName: 'WEB CONTACT' } };
  const login = await invoke(apiContext(loginSource, db), { username: 'alice', password: 'Correct Pass' });
  const api = apiContext(qrDecodeSource, db);
  api.context.qrHandler = api.context.handler;
  api.context.BANKS = []; api.context.BANK_CATALOG_SOURCE = {};
  api.context.transferHandler = () => { throw new Error('QR must never be routed to transfer'); };
  const source = await sourceFor('api/vietqr-bank-all.js');
  new vm.Script('this.handler = (function () {\n' + source + '\nreturn handler;})()').runInContext(api.context);
  const response = await invoke(api, { code: demoQr('970422', '00123'), token: login.data.token });
  assert.equal(response.statusCode, 200); assert.equal(response.data.account_name, 'WEB CONTACT');
  assert.equal(db.alice.balance, 0);
});

test('iOS MBBank lookup resolves the MB contact saved on web', async () => {
 const db = defaultDb();
 db.alice.recipients = { MB_1800123123: { bankCode:'MB', accountNumber:'1800123123', customerName:'WEB NAME' } };
 const login = await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});
 const headers = {authorization:'Bearer '+login.data.token};
 for (const alias of ['MBBank','MB Bank','mbbank','970422']) {
   const result = await invoke(apiContext(findSource,db),{bank_code:alias,account_number:'1800123123'},{},headers);
   assert.equal(result.data.success,true,alias);
   assert.equal(result.data.account_name,'WEB NAME',alias);
   assert.equal(result.data.bank_code,'MB',alias);
 }
 const wrongBank = await invoke(apiContext(findSource,db),{bank_code:'NCB',account_number:'1800123123'},{},headers);
 assert.equal(wrongBank.data.success,false);
});

test('QR image fills web form, uses saved name first and does not auto-save',async()=>{
 const {context,getElementById}=memberContext();context.AbortSignal=AbortSignal;
 context.window.PortalQR={readImage:async()=>({bank:{code:'MB'},accountNumber:'001800123123',nameHint:'QR HINT'})};
 const requests=[];context.fetch=async(url,init)=>{requests.push({url,init});return {ok:true,status:200,json:async()=>({success:true,account_name:'SAVED NAME'})};};
 vm.runInContext("currentSession={token:'session-a',username:'alice'}",context);
 await vm.runInContext("importRecipientQR({type:'image/png'})",context);
 assert.equal(getElementById('rec-bank').value,'MB');assert.equal(getElementById('rec-acc').value,'001800123123');assert.equal(getElementById('rec-name').value,'SAVED NAME');
 assert.equal(requests.length,1);assert.ok(requests[0].url.includes('001800123123'));assert.equal(requests[0].init.method,undefined);assert.equal(getElementById('btn-save-rec').disabled,false);
});
test('QR without a name clears previous name and asks for a name',async()=>{
 const {context,getElementById}=memberContext();context.AbortSignal=AbortSignal;
 context.window.PortalQR={readImage:async()=>({bank:{code:'NCB'},accountNumber:'00777',nameHint:''})};
 context.fetch=async()=>({ok:true,status:200,json:async()=>({success:false})});
 vm.runInContext("currentSession={token:'session-a',username:'alice'}",context);getElementById('rec-name').value='OLD NAME';
 await vm.runInContext("importRecipientQR({type:'image/png'})",context);
 assert.equal(getElementById('rec-name').value,'');assert.match(getElementById('rec-qr-status').textContent,/nhập tên người nhận/);
});
test('late QR image from A cannot fill the form after switching to B',async()=>{
 const {context,getElementById}=memberContext();let finish;
 context.window.PortalQR={readImage:()=>new Promise(resolve=>{finish=resolve;})};
 context.fetch=async()=>{throw Error('No old owner request allowed');};
 vm.runInContext("currentSession={token:'session-a',username:'alice'}",context);
 const pending=vm.runInContext("importRecipientQR({type:'image/png'})",context);
 vm.runInContext("memberLogout();currentSession={token:'session-b',username:'bob'}",context);
 finish({bank:{code:'MB'},accountNumber:'001800123123',nameHint:'ALICE NAME'});await pending;
 assert.equal(getElementById('rec-acc').value,'');assert.equal(getElementById('rec-name').value,'');assert.equal(getElementById('rec-qr-status').textContent,'');
});
test('late QR name lookup from A cannot overwrite B form',async()=>{
 const {context,getElementById}=memberContext();context.AbortSignal=AbortSignal;let finish;
 context.window.PortalQR={readImage:async()=>({bank:{code:'MB'},accountNumber:'001800123123',nameHint:'A HINT'})};
 context.fetch=()=>new Promise(resolve=>{finish=resolve;});
 vm.runInContext("currentSession={token:'session-a',username:'alice'}",context);
 const pending=vm.runInContext("importRecipientQR({type:'image/png'})",context);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof finish,'function');
 vm.runInContext("memberLogout();currentSession={token:'session-b',username:'bob'}",context);
 finish({ok:true,status:200,json:async()=>({success:true,account_name:'A NAME'})});await pending;
 assert.equal(getElementById('rec-name').value,'');assert.equal(getElementById('rec-acc').value,'');
});

test('save an MB QR alias from web then resolve it only for that owner in app',async()=>{
 const db=defaultDb();const login=await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});const headers={authorization:'Bearer '+login.data.token};
 const body={accountNumber:'00123456',bankCode:'MB',customerName:'DEMO HEADER NAME',qrAlias:'VQRDEMOABC001'};
 const raw=demoQr('970422',body.qrAlias);
 assert.equal((await invoke(apiContext(qrDecodeSource,db),{code:raw,token:login.data.token})).data.success,false);
 assert.equal((await invoke(apiContext(recipientsSource,db),body,{},headers,'PUT')).data.success,true);
 const result=await invoke(apiContext(qrDecodeSource,db),{code:raw,token:login.data.token});
 assert.equal(result.data.success,true);assert.equal(result.data.account_number,'00123456');assert.equal(result.data.account_name,'DEMO HEADER NAME');
 const other=await invoke(apiContext(loginSource,db),{username:'bob',password:'Bob Pass'});
 assert.equal((await invoke(apiContext(qrDecodeSource,db),{code:raw,token:other.data.token})).data.success,false);
 const conflict=await invoke(apiContext(recipientsSource,db),{...body,accountNumber:'999999'},{},headers,'PUT');assert.equal(conflict.statusCode,409);
 const edited={...body,customerName:'EDITED NAME'};delete edited.qrAlias;
 await invoke(apiContext(recipientsSource,db),edited,{},headers,'PUT');assert.equal(db.alice.recipients.MB_00123456.qrAlias,body.qrAlias);
 await invoke(apiContext(recipientsSource,db),body,{},headers,'DELETE');assert.equal((await invoke(apiContext(qrDecodeSource,db),{code:raw,token:login.data.token})).data.success,false);
});
test('non-MB contacts cannot bind an MB QR alias',async()=>{
 const db=defaultDb();const login=await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});
 const result=await invoke(apiContext(recipientsSource,db),{accountNumber:'00123456',bankCode:'VCB',customerName:'DEMO',qrAlias:'VQRDEMOABC001'},{},{authorization:'Bearer '+login.data.token},'PUT');assert.equal(result.statusCode,400);
});
test('QR import keeps a reviewed MB alias for saving in the same account',async()=>{
 const {context,getElementById}=memberContext();context.AbortSignal=AbortSignal;
 context.window.PortalQR={readImage:async()=>({bank:{code:'MB'},accountNumber:'00123456',nameHint:'OCR DEMO',qrAlias:'VQRDEMOABC001'})};
 context.fetch=async()=>({ok:true,status:200,json:async()=>({success:false})});vm.runInContext("currentSession={token:'session-a',username:'alice'}",context);
 await vm.runInContext("importRecipientQR({type:'image/png'})",context);
 assert.equal(getElementById('rec-acc').value,'00123456');assert.equal(vm.runInContext('importedQrAlias.alias',context),'VQRDEMOABC001');
 vm.runInContext('memberLogout()',context);assert.equal(vm.runInContext('importedQrAlias',context),null);
});

test('all catalog banks save and resolve by code, source code, short name and unique BIN',async()=>{
 const db=defaultDb();const login=await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});const headers={authorization:'Bearer '+login.data.token};
 for(const bank of BANKS){
  const saved=await invoke(apiContext(recipientsSource,db),{accountNumber:'0012345678',bankCode:bank.sourceCode,customerName:'NAME '+bank.code},{},headers,'PUT');
  assert.equal(saved.statusCode,200,bank.code+' save');
  assert.ok(db.alice.recipients[bank.code+'_0012345678'],bank.code+' canonical key');
  for(const alias of new Set([bank.code,bank.sourceCode,bank.shortName,...(BANKS.filter(b=>b.bin===bank.bin).length===1?[bank.bin]:[])])){
   const result=await invoke(apiContext(findSource,db),{bank_code:alias,account_number:'0012345678'},{},headers);
   assert.equal(result.data.success,true,bank.code+' '+alias);assert.equal(result.data.account_name,'NAME '+bank.code,alias);assert.equal(result.data.account_number,'0012345678');
  }
 }
});
test('legacy saved bank aliases remain searchable without matching another bank',async()=>{
 const db=defaultDb();db.alice.recipients={ICB_00777:{accountNumber:'00777',bankCode:'ICB',customerName:'LEGACY CTG'},VBA_00777:{accountNumber:'00777',bankCode:'VBA',customerName:'LEGACY AGR'},MBBANK_00777:{accountNumber:'00777',bankCode:'MBBank',customerName:'LEGACY MB'}};
 const login=await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});const headers={authorization:'Bearer '+login.data.token};
 for(const [bank,name] of [['CTG','LEGACY CTG'],['AGR','LEGACY AGR'],['MB','LEGACY MB']]){
  const r=await invoke(apiContext(findSource,db),{bank_code:bank,account_number:'00777'},{},headers);assert.equal(r.data.account_name,name,bank);
 }
 const r=await invoke(apiContext(findSource,db),{bank_code:'VCB',account_number:'00777'},{},headers);assert.equal(r.data.success,false);
});

test('deleting a legacy bank alias removes that owner bank only',async()=>{
 const db=defaultDb();db.alice.recipients={ICB_00777:{accountNumber:'00777',bankCode:'ICB',customerName:'OLD CTG'},CTG_00777:{accountNumber:'00777',bankCode:'CTG',customerName:'NEW CTG'},VCB_00777:{accountNumber:'00777',bankCode:'VCB',customerName:'VCB NAME'}};
 db.bob.recipients={ICB_00777:{accountNumber:'00777',bankCode:'ICB',customerName:'BOB CTG'}};
 const login=await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});const headers={authorization:'Bearer '+login.data.token};
 const removed=await invoke(apiContext(recipientsSource,db),{accountNumber:'00777',bankCode:'ICB'},{},headers,'DELETE');assert.equal(removed.data.success,true);
 assert.equal(db.alice.recipients.ICB_00777,undefined);assert.equal(db.alice.recipients.CTG_00777,undefined);assert.ok(db.alice.recipients.VCB_00777);assert.ok(db.bob.recipients.ICB_00777);
});
test('web saved-recipient lookup selects a canonical bank for legacy aliases',async()=>{
 const {context,getElementById}=memberContext();context.fetch=async()=>({ok:true,status:200,json:async()=>({success:true,account_name:'LEGACY NAME'})});
 vm.runInContext("currentSession={token:'session-a',username:'alice'}",context);
 for(const [alias,canonical]of [['ICB','CTG'],['VBA','AGR'],['MBBank','MB'],['BNP HN','BNPHN']]){
  context.alias=alias;await vm.runInContext("lookupSavedRecipient('00777',alias)",context);assert.equal(getElementById('rec-bank').value,canonical);
 }
});

test('app QR resolves the saved bank and name separately for every catalog entry',async()=>{
 const db=defaultDb();const login=await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});const headers={authorization:'Bearer '+login.data.token};
 for(const bank of BANKS){
  db.alice.recipients={};
  const saved=await invoke(apiContext(recipientsSource,db),{accountNumber:'0012345678',bankCode:bank.sourceCode,customerName:'NAME '+bank.code},{},headers,'PUT');assert.equal(saved.data.success,true,bank.code);
  const r=await invoke(apiContext(qrDecodeSource,db),{code:demoQr(bank.bin,'0012345678'),token:login.data.token});
  assert.equal(r.data.success,true,bank.code);assert.equal(r.data.bank_code,bank.code);assert.equal(r.data.account_name,'NAME '+bank.code);assert.equal(r.data.account_number,'0012345678');
 }
});
test('failed lookup never returns an error sentence as a beneficiary name',async()=>{
 const db=defaultDb();const login=await invoke(apiContext(loginSource,db),{username:'alice',password:'Correct Pass'});const headers={authorization:'Bearer '+login.data.token};
 for(const number of ['','00111111']){
  const r=await invoke(apiContext(findSource,db),{account_number:number,bank_code:'MB'},{},headers);assert.equal(r.data.success,false);assert.ok(r.data.message);
  for(const key of ['account_name','accountName','customerName','customer_name','beneficiaryName','beneficiary_name','receiverName','receiver_name','fullName','full_name','name'])assert.ok(!r.data[key],key);
 }
});

test('admin delete removes legacy aliases of the selected bank without deleting another bank',async()=>{
 const db=defaultDb();db.alice.recipients={ICB_00777:{accountNumber:'00777',bankCode:'ICB',customerName:'OLD CTG'},VCB_00777:{accountNumber:'00777',bankCode:'VCB',customerName:'KEEP VCB'}};
 const r=await invoke(apiContext(dispatchSource,db),{action:'delete_recipient',owner:'alice',recipientNumber:'00777',bankCode:'VietinBank'},{},{'x-admin-key':'2009'});
 assert.equal(r.data.success,true);assert.equal(db.alice.recipients.ICB_00777,undefined);assert.ok(db.alice.recipients.VCB_00777);
});
