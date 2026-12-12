import {generateKeyPairSync,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
export const adminSecret='test-only-admin-key-not-production';
export async function withDatabase(callback,initial={mb:{},vcb:{}},options={}) {
 const previousFetch=globalThis.fetch,previousService=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,previousAdmin=process.env.ADMIN_KEY,previousVault=process.env.KEY_VAULT_SECRET;
 const db=structuredClone(initial),calls=[];
 process.env.KEY_VAULT_SECRET='test-only-vault-secret-not-production-12345';process.env.ADMIN_KEY=adminSecret;process.env.FIREBASE_SERVICE_ACCOUNT_JSON=JSON.stringify({project_id:'looo-9a595',client_email:'unit-test@looo-9a595.iam.gserviceaccount.com',private_key:privateKey});
 globalThis.fetch=async(url,init={})=>{
  const u=new URL(url),method=init.method||'GET';calls.push({url:u.href,method});
  if(u.hostname==='oauth2.googleapis.com')return {ok:true,json:async()=>({access_token:'unit-test-only-token',expires_in:3600})};
  assert.equal(u.origin,'https://looo-9a595-default-rtdb.asia-southeast1.firebasedatabase.app');assert.equal(init.headers.Authorization,'Bearer unit-test-only-token');
  if(options.failed)return {ok:false,status:503};
  const parts=u.pathname.replace(/\.json$/,'').split('/').filter(Boolean).map(decodeURIComponent);assert.ok(['mb','vcb'].includes(parts[0]));
  const read=()=>parts.reduce((v,k)=>v?.[k],db)??null;
  const etag=x=>'"'+createHash('sha256').update(JSON.stringify(x)).digest('hex')+'"';
  const snapshot=structuredClone(read()),version=etag(snapshot);
  if(init.headers?.['if-match']&&init.headers['if-match']!==etag(read()))return {ok:false,status:412};
  let parent=db;for(const part of parts.slice(0,-1)){if(method!=='GET')parent[part]||={};parent=parent?.[part];}const key=parts.at(-1);
  if(method==='PUT'){if(options.failWrites)return {ok:false,status:503};parent[key]=JSON.parse(init.body);}
  if(method==='DELETE')delete parent[key];
  if(method==='PATCH')Object.assign(parent[key],JSON.parse(init.body));
  return {ok:true,status:200,headers:{get:name=>name.toLowerCase()==='etag'&&!options.noEtag?version:null},json:async()=>snapshot};
 };
 try{return await callback(db,calls);}finally{globalThis.fetch=previousFetch;if(previousVault===undefined)delete process.env.KEY_VAULT_SECRET;else process.env.KEY_VAULT_SECRET=previousVault;if(previousService===undefined)delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;else process.env.FIREBASE_SERVICE_ACCOUNT_JSON=previousService;if(previousAdmin===undefined)delete process.env.ADMIN_KEY;else process.env.ADMIN_KEY=previousAdmin;}
}
export function response(){return {headers:{},setHeader(k,v){this.headers[k]=v;},status(s){this.statusCode=s;return this;},json(data){this.data=data;return this;},end(){return this;}};}
