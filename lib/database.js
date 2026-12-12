import { AsyncLocalStorage } from 'node:async_hooks';
import { createGoogleTokenProvider } from './google-auth.js';
const context = new AsyncLocalStorage();
export const DATABASE_URL = 'https://looo-9a595-default-rtdb.asia-southeast1.firebasedatabase.app';
export function normalizeMode(value) { const mode = String(value || '').toLowerCase(); if (!['mb','vcb'].includes(mode)) throw Object.assign(new Error('Chọn chế độ MB hoặc VCB'),{status:400}); return mode; }
export function currentMode() { return context.getStore() || 'mb'; }
export function withBank(mode, callback) { return context.run(normalizeMode(mode), callback); }
export function databaseBase(suffix = '') { return DATABASE_URL + '/' + currentMode() + suffix; }
const accessToken = createGoogleTokenProvider();
export async function databaseFetch(url, init = {}) {
 const destination=new URL(url);
 if(destination.origin!==DATABASE_URL || !['/mb/','/vcb/'].some(prefix=>destination.pathname.startsWith(prefix))) throw new Error('Đường dẫn dữ liệu không hợp lệ');
 const token=await accessToken();
 return fetch(destination,{...init,headers:{...init.headers,Authorization:'Bearer '+token}});
}
