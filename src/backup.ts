const tag = 'SOUP1:';
const enc = new TextEncoder();
const b64 = (data: Uint8Array) => { let out=''; for(const b of data) out+=String.fromCharCode(b); return btoa(out); };
const bytes = (s: string) => Uint8Array.from(atob(s), c=>c.charCodeAt(0));
async function key(pass:string,salt:Uint8Array<ArrayBuffer>) {
  const base=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function encryptBackup(note:string,pass:string) {
  if(pass.length<12) throw new Error('Use at least 12 characters');
  const salt=crypto.getRandomValues(new Uint8Array(16)), iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(tag)},await key(pass,salt),enc.encode(note));
  return tag+b64(salt)+':'+b64(iv)+':'+b64(new Uint8Array(cipher));
}
export async function decryptBackup(input:string,pass:string) {
  if(!input.startsWith(tag)||input.length>700000) throw new Error('Invalid backup');
  const [,s,v,c,...extra]=input.trim().split(':');
  if(!s||!v||!c||extra.length) throw new Error('Invalid backup');
  const salt=bytes(s),iv=bytes(v);
  if(salt.length!==16||iv.length!==12) throw new Error('Invalid backup');
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode(tag)},await key(pass,salt),bytes(c));
  return new TextDecoder('utf-8',{fatal:true}).decode(plain);
}
