import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../src/auth-runtime.js',import.meta.url),'utf8');
function page(register,response){
 const elements=new Map(),storage=new Map(),navigation=[],requests=[];
 const get=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'Submit',hidden:true,disabled:false,addEventListener(name,callback){this[name]=callback;}});return elements.get(id);};
 const context=vm.createContext({document:{documentElement:{dataset:{authView:register?'register':'login'}},getElementById:get},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},window:{location:{assign:path=>navigation.push(path),replace:path=>navigation.push(path)}},fetch:async(url,init)=>{requests.push({url,body:JSON.parse(init.body)});return{ok:response.ok,json:async()=>response.data};}});
 vm.runInContext(source,context);return{get,storage,navigation,requests,submit:()=>get(register?'member-register-form':'member-login-form').submit({preventDefault(){}})};
}
test('standalone auth pages contain one form each and link to the opposite page',async()=>{
 const login=await fs.readFile(new URL('../dang-nhap.html',import.meta.url),'utf8');const registration=await fs.readFile(new URL('../dang-ky.html',import.meta.url),'utf8');
 assert.ok(login.includes('id="member-login-form"'));assert.equal(login.includes('id="member-register-form"'),false);assert.ok(login.includes('href="/dang-ky"'));
 assert.ok(registration.includes('id="member-register-form"'));assert.equal(registration.includes('id="member-login-form"'),false);assert.ok(registration.includes('href="/dang-nhap"'));
 for(const html of [login,registration])assert.equal(html.includes('class="auth-overlay"'),false);
 const home=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');assert.ok(home.includes('href="/dang-nhap"'));assert.match(home, /class="entry-panel-button" href="\/dang-nhap">Bắt đầu với MB Bank/);
});
test('successful login stores only session data before navigating to the member account',async()=>{
 const p=page(false,{ok:true,data:{success:true,token:'test-session',user:{username:'alice'}}});p.get('login-user').value=' alice ';p.get('login-pass').value='secret password';await p.submit();
 assert.deepEqual(p.navigation,['/member']);assert.equal(p.storage.get('mb_member_token_v1'),'test-session');assert.equal(p.get('login-pass').value,'');assert.equal(p.requests[0].url,'/portal/mb/api/auth/login');assert.equal(p.requests[0].body.username,'alice');assert.equal(JSON.stringify([...p.storage]).includes('secret password'),false);
});
test('rejected or malformed logins stay on the sign-in page and do not store tokens',async()=>{
 for(const response of [{ok:false,data:{success:false,message:'Sai thông tin'}},{ok:true,data:{success:true,token:'fake-without-user'}}]){const p=page(false,response);await p.submit();assert.deepEqual(p.navigation,[]);assert.equal(p.storage.size,0);assert.equal(p.get('auth-route-error').hidden,false);assert.equal(p.get('btn-login-submit').disabled,false);}
});
test('registration goes to the sign-in page without retaining a password or PIN',async()=>{
 const p=page(true,{ok:true,data:{success:true,username:'alice'}});for(const [id,value]of Object.entries({'reg-user':'alice','reg-pass':'Secret password','reg-name':'ALICE','reg-acc':'00123456','reg-phone':'','reg-pin':'123456'}))p.get(id).value=value;
 await p.submit();assert.deepEqual(p.navigation,['/dang-nhap']);assert.equal(p.storage.get('hi_registered_username'),'alice');assert.equal(p.get('reg-pass').value,'');assert.equal(p.get('reg-pin').value,'');assert.equal(JSON.stringify([...p.storage]).includes('123456'),false);assert.equal(p.requests[0].body.action,'register');
});

test('member route targets the deployed root page with clean URLs enabled', async()=>{
 const config=JSON.parse(await fs.readFile(new URL('../vercel.json',import.meta.url),'utf8'));
 assert.equal(config.cleanUrls,true);
 assert.equal(config.rewrites.find(route=>route.source==='/member')?.destination,'/');
 const home=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.ok(home.includes('id="portal-view"'));
});
