export type PairedDevice={id:string;name:string;secret:string;role:'offer'|'answer'};
export type PairSettings={name:string;devices:PairedDevice[]};
const database='soup-paired-devices-v1',aad=new TextEncoder().encode(database);
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
type Box={iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer};
function open(){return new Promise<IDBDatabase>((yes,no)=>{const r=indexedDB.open(database,1);r.onupgradeneeded=()=>r.result.createObjectStore('private');r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);r.onblocked=()=>no(new Error('Browser storage is blocked'));});}
function get<T>(db:IDBDatabase,id:string){return new Promise<T|undefined>((yes,no)=>{const r=db.transaction('private').objectStore('private').get(id);r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);});}
function put(db:IDBDatabase,id:string,value:unknown,insert=false){return new Promise<void>((yes,no)=>{const tx=db.transaction('private','readwrite'),s=tx.objectStore('private');if(insert)s.add(value,id);else s.put(value,id);tx.oncomplete=()=>yes();tx.onabort=()=>no(tx.error);});}
async function key(db:IDBDatabase){
 const saved=await get<CryptoKey>(db,'key');if(saved)return saved;
 const candidate=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 try{await put(db,'key',candidate,true);return candidate;}catch(e){const concurrent=await get<CryptoKey>(db,'key');if(concurrent)return concurrent;throw e;}
}
export function cleanName(value:string){return value.replace(/[\p{C}]/gu,'').trim().slice(0,32);}
export function validName(value:unknown):value is string{return typeof value==='string'&&!!value&&value===cleanName(value);}
export function freshNonce(){return hex(crypto.getRandomValues(new Uint8Array(32)));}
export async function pairedIdentity(offerNonce:string,answerNonce:string){
 if(!/^[a-f0-9]{64}$/.test(offerNonce)||!/^[a-f0-9]{64}$/.test(answerNonce))throw new Error('Invalid device identity');
 const derive=async(label:string)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`soup-pair-v1:${label}:${offerNonce}:${answerNonce}`))));
 return {id:(await derive('id')).slice(0,32),secret:await derive('pair-key')};
}
export async function readPairSettings():Promise<PairSettings>{
 const db=await open();try{
  const data=await get<Box>(db,'settings');if(!data)return {name:'',devices:[]};
  const k=await get<CryptoKey>(db,'key');if(!k)throw new Error('Device storage could not be opened');
  const {name,devices}=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:data.iv,additionalData:aad},k,data.cipher))) as PairSettings;
  return {name,devices};
 }finally{db.close();}
}
export async function writePairSettings(settings:PairSettings){
 const db=await open();try{
  const k=await key(db),iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},k,new TextEncoder().encode(JSON.stringify(settings)));
  await put(db,'settings',{iv,cipher});
 }finally{db.close();}
}
