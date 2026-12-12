import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
export function passwordRevision(account) { return String(account.passwordHash || account.MK || account.password || ''); }
export function hashPassword(value) { const salt=randomBytes(16).toString('hex');return 'scrypt$'+salt+'$'+scryptSync(value,salt,32).toString('hex'); }
export function verifyPassword(account,value) {
 const expected=passwordRevision(account), supplied=String(value || '');
 if(expected.startsWith('scrypt$')) { const [,salt,hash]=expected.split('$');if(!salt||!/^[a-f0-9]{64}$/.test(hash||''))return false;const calculated=scryptSync(supplied,salt,32),stored=Buffer.from(hash,'hex');return timingSafeEqual(calculated,stored); }
 return !!expected && expected===supplied;
}
export function isActivated(account) { return account?.locked!==true && account?.active===true && Number.isSafeInteger(account.activationCreditTotal) && account.activationCreditTotal>0; }
