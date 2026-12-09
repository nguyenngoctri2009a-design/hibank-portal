const BASE = 'https://sfsdfsf-c4c13-default-rtdb.asia-southeast1.firebasedatabase.app';
// Keep only the latest lookup result per flow, without credentials, names or QR payloads.
export function attachLookupDiagnostics(req, res, flow) {
  const send = res.json.bind(res);
  res.json = async payload => {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    body = body && typeof body === 'object' ? body : {};
    const nested = body.data && typeof body.data === 'object' ? body.data : {};
    const header = String(req.headers?.authorization || '');
    const number = String(body.account_number || body.accountNumber || body.account || body.stk || nested.account_number || req.query?.account_number || payload.account_number || '');
    const entry = {
      time: new Date().toISOString(), flow, method: req.method,
      route: String(req.url || '').split('?')[0].slice(0,100),
      client: /iPhone|Dart|MBBankApp/i.test(String(req.headers?.['user-agent'] || '')) ? 'app' : 'web',
      queryKeys: Object.keys(req.query || {}).filter(k => /^[a-zA-Z_]{1,35}$/.test(k)).slice(0,20),
      status: res.statusCode || 200, success: payload.success === true,
      reason: String(payload.message || '').slice(0,180),
      hasAuthorization: !!header, bearerFormat: /^Bearer \S+$/i.test(header),
      hasBodyToken: typeof body.token === 'string' && !!body.token,
      bank: String(body.bank_code || body.bankCode || nested.bank_code || req.query?.bank_code || payload.bank_code || '').slice(0,30),
      accountLast4: number.slice(-4),
      inputKeys: Object.keys(body).filter(k => /^[a-zA-Z_]{1,35}$/.test(k)).slice(0,20)
    };
    try { await fetch(BASE + '/mbbank/lookup_diagnostics/' + flow + '_' + entry.client + '.json', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry), signal: AbortSignal.timeout(1000)
    }); } catch { /* Diagnostics must never change a lookup response. */ }
    return send(payload);
  };
}
