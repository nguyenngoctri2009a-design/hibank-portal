import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
function vaultKey(){
 const secret=process.env.KEY_VAULT_SECRET;
 if(typeof secret!=='string'||secret.length<32)throw Object.assign(new Error('Máy chủ chưa cấu hình lưu key để sao chép lại'),{status:503});
 return createHash('sha256').update(secret).digest();
}
export function sealKeyCode(code,bank,id){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',vaultKey(),iv);
 cipher.setAAD(Buffer.from(bank+':'+id));
 const encrypted=Buffer.concat([cipher.update(code,'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
export function openKeyCode(sealed,bank,id){
 const [version,nonce,tag,payload,...extra]=String(sealed).split('.');
 if(version!=='v1'||!nonce||!tag||!payload||extra.length)throw new Error('Invalid key vault record');
 const decipher=createDecipheriv('aes-256-gcm',vaultKey(),Buffer.from(nonce,'base64url'));
 decipher.setAAD(Buffer.from(bank+':'+id));decipher.setAuthTag(Buffer.from(tag,'base64url'));
 const code=Buffer.concat([decipher.update(Buffer.from(payload,'base64url')),decipher.final()]).toString('utf8');
 if(createHash('sha256').update(code).digest('hex')!==id)throw new Error('Invalid key identity');
 return code;
}
