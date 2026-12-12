import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../src/ios-install-runtime.js',import.meta.url),'utf8');
function context(device, standalone=false, dismissed=false){
 const panel={hidden:true},button={},values=new Map(dismissed?[['hi_ios_install_dismissed_v1','1']]:[]);
 const scope=vm.createContext({navigator:device,document:{getElementById:id=>id==='ios-install-prompt'?panel:button},window:{matchMedia:()=>({matches:standalone})},sessionStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}});
 vm.runInContext(source,scope);return{scope,panel,button,values};
}
test('install offer distinguishes iPhone, iPad desktop mode, Android and desktop',()=>{
 for(const device of [{userAgent:'Mozilla iPhone Safari'},{userAgent:'Mozilla iPad Safari'},{userAgent:'Mozilla Macintosh',platform:'MacIntel',maxTouchPoints:5}]){
 const c=context(device);c.scope.showIosInstallPrompt();assert.equal(c.panel.hidden,false);
 }
 for(const device of [{userAgent:'Mozilla Android Chrome'},{userAgent:'Mozilla Windows Chrome'},{userAgent:'Mozilla Macintosh',platform:'MacIntel',maxTouchPoints:0}]){
 const c=context(device);c.scope.showIosInstallPrompt();assert.equal(c.panel.hidden,true);
 }
});
test('installed standalone web app and previously dismissed prompts stay hidden',()=>{
 for(const c of [context({userAgent:'iPhone',standalone:true}),context({userAgent:'iPhone'},true),context({userAgent:'iPhone'},false,true)]){c.scope.showIosInstallPrompt();assert.equal(c.panel.hidden,true);}
 const c=context({userAgent:'iPhone'});c.scope.showIosInstallPrompt();c.button.onclick();assert.equal(c.panel.hidden,true);assert.equal(c.values.get('hi_ios_install_dismissed_v1'),'1');c.scope.showIosInstallPrompt();assert.equal(c.panel.hidden,true);
});
test('member page includes the profile link while auth and admin do not offer installation',async()=>{
 const member=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');assert.ok(member.includes('href="/HI.BANK.mobileconfig"'));assert.ok(member.includes('id="ios-install-prompt"'));assert.ok(member.includes('typeof showIosInstallPrompt'));
 for(const page of ['admin.html','dang-nhap.html','dang-ky.html']){const html=await fs.readFile(new URL('../'+page,import.meta.url),'utf8');assert.equal(html.includes('href="/HI.BANK.mobileconfig"'),false);}
 const profile=await fs.readFile(new URL('../assets/HI.BANK.mobileconfig',import.meta.url));const deployed=await fs.readFile(new URL('../public/HI.BANK.mobileconfig',import.meta.url));assert.deepEqual(profile,deployed);
});
