function shouldOfferIosInstall(device, standalone) {
 return !standalone && (/iPhone|iPad|iPod/i.test(device.userAgent || '') || (/Mac/i.test(device.platform || '') && device.maxTouchPoints > 1));
}
function showIosInstallPrompt() {
 const panel=document.getElementById('ios-install-prompt');
 if(!panel || typeof navigator==='undefined')return;
 const standalone=navigator.standalone===true || (typeof window.matchMedia==='function' && window.matchMedia('(display-mode: standalone)').matches);
 let dismissed=false;
 try{dismissed=sessionStorage.getItem('hi_ios_install_dismissed_v1')==='1';}catch{}
 panel.hidden=dismissed || !shouldOfferIosInstall(navigator,standalone);
 if(panel.hidden)return;
 const dismiss=document.getElementById('dismiss-ios-install');
 if(dismiss)dismiss.onclick=()=>{panel.hidden=true;try{sessionStorage.setItem('hi_ios_install_dismissed_v1','1');}catch{}};
}
