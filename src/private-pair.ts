const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ', enc=new TextEncoder();
export function newPairCode(){
 const b=crypto.getRandomValues(new Uint8Array(24));
 return [...b].map(v=>alphabet[v&31]).join('').match(/.{4}/g)!.join('-');
}
export function normalizePairCode(input:string){
 const code=input.toUpperCase().replace(/[\s-]/g,'').replaceAll('O','0').replace(/[IL]/g,'1');
 return /^[0-9A-HJKMNP-TV-Z]{24}$/.test(code)?code:'';
}
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const pack=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=4096)s+=String.fromCharCode(...b.subarray(i,i+4096));return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');};
const unpack=(s:string)=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
export function privatePair(input:string){
 const code=normalizePairCode(input);if(!code)throw new Error('Invalid pairing code');
 return roomAccess(code,'soup-notes-pair-v1');
}
export function repeatPair(secret:string,role:'offer'|'answer'){
 if(!/^[a-f0-9]{64}$/.test(secret))throw new Error('Invalid saved pairing');
 return roomAccess(`${secret}:${role}`,'soup-notes-remembered-v1');
}
async function roomAccess(seed:string,domain:string){
 const hash=(purpose:string)=>crypto.subtle.digest('SHA-256',enc.encode(`${domain}:${purpose}:${seed}`));
 const id=hex(await hash('room')).slice(0,40);
 const key=await crypto.subtle.importKey('raw',await hash('key'),'AES-GCM',false,['encrypt','decrypt']);
 const url=(slot:'offer'|'answer'|'invite')=>`/api/pair/${id}/${slot}`;
 return {
  async send(slot:'offer'|'answer'|'invite',payload:string,signal:AbortSignal){
   if(payload.length>32000)throw new Error('Pairing details too large');
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(slot)},key,enc.encode(payload)));
   const bytes=new Uint8Array(iv.length+encrypted.length);bytes.set(iv);bytes.set(encrypted,iv.length);
   const r=await fetch(url(slot),{method:'PUT',headers:{'Content-Type':'text/plain'},body:pack(bytes),cache:'no-store',signal});
   if(r.status!==204)throw new Error('Could not submit pairing details');
  },
  async receive(slot:'offer'|'answer'|'invite',signal:AbortSignal){
   const r=await fetch(url(slot),{cache:'no-store',signal});
   if(r.status===404)return undefined;
   if(!r.ok)throw new Error('Pairing service unavailable');
   const body=await r.text();if(!/^[A-Za-z0-9_-]{40,50000}$/.test(body))throw new Error('Invalid pairing response');
   const bytes=unpack(body),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:enc.encode(slot)},key,bytes.slice(12));
   return new TextDecoder('utf-8',{fatal:true}).decode(plain);
  }
 };
}
