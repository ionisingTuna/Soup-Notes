import {xchacha20poly1305} from '@noble/ciphers/chacha.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export const lockedMarker='SOUP-LOCKED-v1';
const b64=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=4096)s+=String.fromCharCode(...b.subarray(i,i+4096));return btoa(s);};
const un64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
let active:{key:Uint8Array<ArrayBuffer>;salt:Uint8Array<ArrayBuffer>}|undefined;
async function derive(pass:string,salt:Uint8Array<ArrayBuffer>){
 const input=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},input,256));
}
function unpack(raw:string,domain:string){
 const [prefix,s,n,c,...rest]=raw.split(':');
 if(prefix!==domain||rest.length||!s||!n||!c||raw.length>8_000_000)throw new Error('Invalid encrypted data');
 const salt=un64(s),nonce=un64(n),cipher=un64(c);
 if(salt.length!==16||nonce.length!==24||cipher.length<16)throw new Error('Invalid encrypted data');
 return {salt,nonce,cipher};
}
const decrypt=(box:ReturnType<typeof unpack>,key:Uint8Array,domain:string)=>dec.decode(xchacha20poly1305(key,box.nonce,enc.encode(domain)).decrypt(box.cipher));
export function lockActive(){return !!active;}
export function closeLock(){active?.key.fill(0);active=undefined;}
export async function createLock(pass:string){
 if(pass.length<12||pass.length>256)throw new Error('Use 12 to 256 characters');
 const salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(pass,salt);closeLock();active={salt,key};
}
export async function unlockNote(raw:string,pass:string){
 const box=unpack(raw,'SOUPDOC1'),key=await derive(pass,box.salt);
 try{decrypt(box,key,'SOUPDOC1');}catch(e){key.fill(0);throw e;}
 closeLock();active={key,salt:box.salt};
}
export function readSealedNote(raw:string,domain='SOUPDOC1'){
 if(!active)throw new Error('Note locked');const box=unpack(raw,domain);
 if(b64(box.salt)!==b64(active.salt))throw new Error('Passphrase changed');
 return decrypt(box,active.key,domain);
}
export function sealNote(text:string,domain='SOUPDOC1'){
 if(!active)throw new Error('Note locked');
 const nonce=crypto.getRandomValues(new Uint8Array(24));
 return [domain,b64(active.salt),b64(nonce),b64(xchacha20poly1305(active.key,nonce,enc.encode(domain)).encrypt(enc.encode(text)))].join(':');
}
export async function openTextBackup(raw:string,pass:string){
 const domain=raw.startsWith('SOUPDOC1:')?'SOUPDOC1':'SOUPTXT1';
 const box=unpack(raw.trim(),domain),key=await derive(pass,box.salt);
 try{const text=decrypt(box,key,domain);if(domain==='SOUPTXT1')return text;const {note}=JSON.parse(text);return note.lines.map((l:{date?:string;text:string})=>`${l.date?`[${l.date}] `:''}${l.text}`).join('\n');}finally{key.fill(0);}
}
