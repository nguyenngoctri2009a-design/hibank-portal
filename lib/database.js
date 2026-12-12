import { AsyncLocalStorage } from 'node:async_hooks';
import { createSign } from 'node:crypto';
const context = new AsyncLocalStorage();
export const DATABASE_URL = 'https://looo-9a595-default-rtdb.asia-southeast1.firebasedatabase.app';
export function normalizeMode(value) { const mode = String(value || '').toLowerCase(); if (!['mb','vcb'].includes(mode)) throw Object.assign(new Error('Chọn chế độ MB hoặc VCB'),{status:400}); return mode; }
export function currentMode() { return context.getStore() || 'mb'; }
export function withBank(mode, callback) { return context.run(normalizeMode(mode), callback); }
export function databaseBase(suffix = '') { return DATABASE_URL + '/' + currentMode() + suffix; }
let credentialCache;
async function accessToken() {
 const source = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
 if (!source) throw Object.assign(new Error('Máy chủ chưa được cấu hình quyền Firebase'),{status:503});
 if (credentialCache?.source === source && credentialCache.expiresAt > Date.now()+60000) return credentialCache.token;
 let service; try { service=JSON.parse(source); } catch { throw new Error('Cấu hình Firebase không hợp lệ'); }
 if (!service.client_email || !service.private_key || service.project_id !== 'looo-9a595') throw new Error('Sai tài khoản dịch vụ Firebase');
 const now=Math.floor(Date.now()/1000), encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const unsigned=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:service.client_email,scope:'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const signer=createSign('RSA-SHA256'); signer.update(unsigned); const jwt=unsigned+'.'+signer.sign(service.private_key,'base64url');
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt})});
 if (!r.ok) throw new Error('Không xác thực được quyền máy chủ Firebase'); const data=await r.json();
 credentialCache={source,token:data.access_token,expiresAt:Date.now()+Number(data.expires_in)*1000};return credentialCache.token;
}
export async function databaseFetch(url, init = {}) {
 const destination=new URL(url);
 if(destination.origin!==DATABASE_URL || !['/mb/','/vcb/'].some(prefix=>destination.pathname.startsWith(prefix))) throw new Error('Đường dẫn dữ liệu không hợp lệ');
 const token=await accessToken();
 return fetch(destination,{...init,headers:{...init.headers,Authorization:'Bearer '+token}});
}
