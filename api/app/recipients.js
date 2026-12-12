import { databaseBase, databaseFetch } from '../../lib/database.js';
import { findBank } from '../../lib/banks.js';
import { authenticatedAccount, loadAccounts } from '../../lib/session.js';
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const { accountsMap } = await loadAccounts();
    const account = await authenticatedAccount(req, accountsMap, null, '');
    if (!account) return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập lại' });
    let body = req.body || {};
    if (typeof body === 'string') body = JSON.parse(body);
    if (req.method === 'GET') return res.status(200).json({ success: true, recipients: account.recipients || {} });
    if (!['PUT','DELETE'].includes(req.method)) return res.status(405).json({ success: false });
    const number = String(body.accountNumber || '').trim();
    const bank = findBank(body.bankCode || 'MB')?.code || ''; 
    const name = String(body.customerName || '').trim().toUpperCase();
    if (!/^\d+$/.test(number) || !/^[A-Z0-9]+$/.test(bank) || (req.method === 'PUT' && !name)) return res.status(400).json({ success: false, message: 'Nhập đúng STK, ngân hàng và tên riêng' });
    const recipient = { accountNumber: number, bankCode: bank, customerName: name, accountName: name };
    if (req.method === 'DELETE') {
      const keys = Object.entries(account.recipients || {}).filter(([key,item]) => {
        const target = String(item?.accountNumber || item?.account_number || (key === number ? key : key.slice(key.indexOf('_')+1)));
        return target === number && findBank(item?.bankCode || 'MB')?.code === bank;
      }).map(([key])=>key);
      for(const key of keys) {
        const deleted=await databaseFetch(databaseBase()+'/'+encodeURIComponent(account._folder)+'/recipients/'+encodeURIComponent(key)+'.json',{method:'DELETE'});
        if(!deleted.ok)throw new Error('Không xóa được danh bạ');
      }
      return res.status(200).json({success:true});
    }
    const existing = account.recipients?.[bank + '_' + number];
    const qrAlias = body.qrAlias === undefined ? existing?.qrAlias : String(body.qrAlias || '').trim();
    if (qrAlias && (bank !== 'MB' || !/^VQR[A-Z0-9]{4,31}$/.test(qrAlias))) return res.status(400).json({success:false,message:'Mã liên kết QR MB không hợp lệ'});
    if (req.method === 'PUT' && qrAlias) {
      if (Object.values(account.recipients || {}).some(item => item?.qrAlias === qrAlias && String(item.accountNumber) !== number)) return res.status(409).json({success:false,message:'QR này đã liên kết STK khác trong danh bạ. Xóa liên kết cũ trước khi lưu.'});
      recipient.qrAlias = qrAlias;
    }
    const response = await databaseFetch(databaseBase() + '/' + encodeURIComponent(account._folder) + '/recipients/' + bank + '_' + number + '.json', {
      method: req.method, headers: { 'Content-Type': 'application/json' }, body: req.method === 'PUT' ? JSON.stringify(recipient) : undefined
    });
    if (!response.ok) throw new Error('Không lưu được danh bạ');
    return res.status(200).json({ success: true });
  } catch { return res.status(503).json({ success: false, message: 'Không xử lý được danh bạ. Vui lòng thử lại.' }); }
}
