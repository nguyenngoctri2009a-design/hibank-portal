import { createSign } from 'node:crypto';
import { getVercelOidcToken } from '@vercel/oidc';
const scopes=['https://www.googleapis.com/auth/firebase.database','https://www.googleapis.com/auth/userinfo.email'];
const failure=message=>Object.assign(new Error(message),{status:503});
// Cache only the short-lived Google access token, never the Vercel assertion.
export function createGoogleTokenProvider({env=process.env,fetchImpl=(...args)=>fetch(...args),oidcToken=getVercelOidcToken,now=()=>Date.now()}={}) {
 let cache;
 return async function accessToken(){
  const settings=[env.GCP_PROJECT_NUMBER,env.GCP_WORKLOAD_IDENTITY_POOL_ID,env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID,env.GCP_SERVICE_ACCOUNT_EMAIL];
  const federated=settings.some(Boolean),source=federated?JSON.stringify(settings):env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if(!source)throw failure('Máy chủ chưa cấu hình quyền Firebase bằng OIDC');
  if(cache?.source===source&&cache.expiresAt>now()+60000)return cache.token;
  let token,expiresAt;
  if(federated){
   const [project,pool,provider,email]=settings;
   if(!/^\d+$/.test(project||'')||![pool,provider].every(x=>/^[a-z0-9][a-z0-9-]{2,63}$/.test(x||''))||!/^[a-zA-Z0-9-]+@looo-9a595\.iam\.gserviceaccount\.com$/.test(email||''))throw failure('Cấu hình OIDC Firebase chưa đầy đủ hoặc sai project');
   let assertion;try{assertion=await oidcToken();}catch{throw failure('Chưa lấy được danh tính OIDC của Vercel');}if(!assertion)throw failure('Vercel chưa cấp danh tính OIDC');
   const audience='//iam.googleapis.com/projects/'+project+'/locations/global/workloadIdentityPools/'+pool+'/providers/'+provider;
   const exchanged=await fetchImpl('https://sts.googleapis.com/v1/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audience,grantType:'urn:ietf:params:oauth:grant-type:token-exchange',requestedTokenType:'urn:ietf:params:oauth:token-type:access_token',scope:'https://www.googleapis.com/auth/cloud-platform',subjectTokenType:'urn:ietf:params:oauth:token-type:jwt',subjectToken:assertion}),signal:AbortSignal.timeout(10000)});
   if(!exchanged.ok)throw failure('Google Cloud chưa chấp nhận danh tính Vercel');const federation=await exchanged.json();if(!federation.access_token)throw failure('Google Cloud không cấp token liên kết');
   const impersonated=await fetchImpl('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+encodeURIComponent(email)+':generateAccessToken',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+federation.access_token},body:JSON.stringify({scope:scopes,lifetime:'3600s'}),signal:AbortSignal.timeout(10000)});
   if(!impersonated.ok)throw failure('Vercel chưa được cấp quyền dùng tài khoản dịch vụ Firebase');const data=await impersonated.json();token=data.accessToken;expiresAt=Date.parse(data.expireTime);
  }else{
   // Compatibility for an already-configured deployment; no new key is needed
   // or generated when workload federation is configured.
   let service;try{service=JSON.parse(source);}catch{throw failure('Cấu hình Firebase không hợp lệ');}
   if(!service.client_email||!service.private_key||service.project_id!=='looo-9a595')throw failure('Sai tài khoản dịch vụ Firebase');
   const seconds=Math.floor(now()/1000),encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
   const unsigned=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:service.client_email,scope:scopes.join(' '),aud:'https://oauth2.googleapis.com/token',iat:seconds,exp:seconds+3600});
   const signer=createSign('RSA-SHA256');signer.update(unsigned);const assertion=unsigned+'.'+signer.sign(service.private_key,'base64url');
   const r=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw failure('Không xác thực được quyền máy chủ Firebase');const data=await r.json();token=data.access_token;expiresAt=now()+Number(data.expires_in)*1000;
  }
  if(typeof token!=='string'||!token||!Number.isFinite(expiresAt)||expiresAt<=now()+60000)throw failure('Google Cloud không cấp phiên truy cập hợp lệ');
  cache={source,token,expiresAt};return token;
 };
}
