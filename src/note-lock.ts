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
 if(!pass)throw new Error('Enter a non-empty passphrase.');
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
export async function rotatePassphrase(raw:string,currentPass:string,nextPass:string,store:(next:string)=>void){
 if(!nextPass)throw new Error('Enter a non-empty passphrase.');
 const box=unpack(raw,'SOUPDOC1'),old=await derive(currentPass,box.salt);
 let text:string;
 try{text=decrypt(box,old,'SOUPDOC1');}catch{throw new Error('Current passphrase did not match.');}finally{old.fill(0);}
 const salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(nextPass,salt),nonce=crypto.getRandomValues(new Uint8Array(24));
 try{
  const domain='SOUPDOC1',next=[domain,b64(salt),b64(nonce),b64(xchacha20poly1305(key,nonce,enc.encode(domain)).encrypt(enc.encode(text)))].join(':');
  if(decrypt(unpack(next,domain),key,domain)!==text)throw new Error('Verification failed');
  store(next);
 }catch(e){key.fill(0);throw e;}
 closeLock();active={salt,key};
}
export async function openTextBackup(raw:string,pass:string){
 const domain=raw.startsWith('SOUPDOC1:')?'SOUPDOC1':'SOUPTXT1';
 const box=unpack(raw.trim(),domain),key=await derive(pass,box.salt);
 try{const text=decrypt(box,key,domain);if(domain==='SOUPTXT1')return text;const {note}=JSON.parse(text);return note.lines.map((l:{date?:string;text:string})=>`${l.date?`[${l.date}] `:''}${l.text}`).join('\n');}finally{key.fill(0);}
}

export const passkeySlot='soup-notes:passkey:v1';
const passkeyAAD=enc.encode('soup-notes:passkey-wrap:v1');
function passkeyBytes(credential:PublicKeyCredential){
 const result=credential.getClientExtensionResults() as {prf?:{results?:{first?:ArrayBuffer}}};
 const value=result.prf?.results?.first;
 if(!value||value.byteLength!==32)throw new Error('Passkey encryption is unavailable here. Use your passphrase.');
 return new Uint8Array(value);
}
async function getPasskey(id:Uint8Array<ArrayBuffer>,input:Uint8Array<ArrayBuffer>){
 const credential=await navigator.credentials.get({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),userVerification:'required',allowCredentials:[{type:'public-key',id}],extensions:{prf:{eval:{first:input}}},timeout:60000}}) as PublicKeyCredential|null;
 if(!credential||b64(new Uint8Array(credential.rawId))!==b64(id))throw new Error('Passkey unavailable');
 return passkeyBytes(credential);
}
export async function enrollPasskey(raw:string){
 if(!active||typeof PublicKeyCredential==='undefined')throw new Error('Passkey encryption is unavailable here.');
 const rawCaps=await (PublicKeyCredential as unknown as {getClientCapabilities?:()=>Promise<Map<string,boolean>|Record<string,boolean>>}).getClientCapabilities?.().catch(()=>undefined);
 const prf=rawCaps&&(typeof (rawCaps as Map<string,boolean>).get==='function'?(rawCaps as Map<string,boolean>).get('extension:prf'):(rawCaps as Record<string,boolean>)['extension:prf']);
 if(prf===false)throw new Error('Passkeys on this device do not support encryption yet.');
 const current=active,input=crypto.getRandomValues(new Uint8Array(32));
 const credential=await navigator.credentials.create({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),rp:{name:'Soup Notes'},user:{id:crypto.getRandomValues(new Uint8Array(32)),name:'soup-notes',displayName:'Soup Notes'},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],attestation:'none',authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'preferred',userVerification:'required'},extensions:{prf:{}},timeout:60000}}) as PublicKeyCredential|null;
 if(!credential)throw new Error('Passkey unavailable');
 const id=new Uint8Array(credential.rawId),wrapping=await getPasskey(id,input);
 try{
  if(active!==current||!raw)throw new Error('Unlock first');
  const nonce=crypto.getRandomValues(new Uint8Array(24)),cipher=xchacha20poly1305(wrapping,nonce,passkeyAAD).encrypt(current.key);
  const recovered=xchacha20poly1305(wrapping,nonce,passkeyAAD).decrypt(cipher);
  try{decrypt(unpack(raw,'SOUPDOC1'),recovered,'SOUPDOC1');}finally{recovered.fill(0);}
  localStorage.setItem(passkeySlot,[id,input,nonce,cipher].map(b64).join(':'));
 }finally{wrapping.fill(0);}
}
export async function unlockWithPasskey(raw:string){
 const values=localStorage.getItem(passkeySlot)?.split(':');if(values?.length!==4)throw new Error('Passkey unavailable');
 const [id,input,nonce,cipher]=values.map(un64),box=unpack(raw,'SOUPDOC1');
 const wrapper=await getPasskey(id,input);
 try{
  const key=xchacha20poly1305(wrapper,nonce,passkeyAAD).decrypt(cipher);
  try{decrypt(box,key,'SOUPDOC1');}catch(error){key.fill(0);throw error;}
  closeLock();active={key,salt:box.salt};
 }finally{wrapper.fill(0);}
}
