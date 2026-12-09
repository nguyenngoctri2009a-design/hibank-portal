export function mbHeaderCrop(location,width,height) {
 const left=Math.min(location.topLeftCorner.x,location.bottomLeftCorner.x);
 const right=Math.max(location.topRightCorner.x,location.bottomRightCorner.x);
 const top=Math.min(location.topLeftCorner.y,location.topRightCorner.y);
 const edge=right-left;
 const x=Math.max(0,Math.round(left+edge*.04));
 const y=Math.max(0,Math.round(top-edge*.65));
 return {x,y,width:Math.max(1,Math.min(width-x,Math.round(edge*.96))),height:Math.max(1,Math.min(height-y,Math.round(top-edge*.2)-y))};
}
export function parseMBHeaderText(text,confidence) {
 if (confidence < 80) return {accountNumber:'',nameHint:''};
 const lines=String(text).split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const candidates=lines.map((line,index)=>({number:line.replace(/\s/g,''),index})).filter(row=>/^\d{6,34}$/.test(row.number));
 if(candidates.length!==1)return {accountNumber:'',nameHint:''};
 const {number,index}=candidates[0];
 const name=String(lines[index-1]||'').replace(/[^\p{L}\s.'-]/gu,' ').replace(/\s+/g,' ').trim().toUpperCase();
 return {accountNumber:number,nameHint:name.split(' ').length>=2&&!/VIETQR|BANK/.test(name)?name:''};
}
