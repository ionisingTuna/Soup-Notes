// Unwired migration primitive: never deletes or updates plaintext.
const name='soup-notes-device-vault-v1';
const aad=new TextEncoder().encode('soup-notes-device-vault:snapshot:v1');
type Sealed={iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer};
function openVault(){return new Promise<IDBDatabase>((resolve,reject)=>{const request=indexedDB.open(name,1);request.onupgradeneeded=()=>request.result.createObjectStore('vault');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('Device vault is blocked'));});}
function read<T>(db:IDBDatabase,id:string){return new Promise<T|undefined>((yes,no)=>{const req=db.transaction('vault').objectStore('vault').get(id);req.onsuccess=()=>yes(req.result as T|undefined);req.onerror=()=>no(req.error);});}
function add(db:IDBDatabase,id:string,value:unknown){return new Promise<void>((yes,no)=>{const tx=db.transaction('vault','readwrite');tx.objectStore('vault').add(value,id);tx.oncomplete=()=>yes();tx.onabort=()=>no(tx.error);tx.onerror=()=>no(tx.error);});}
async function deviceKey(db:IDBDatabase){
 const stored=await read<CryptoKey>(db,'key');if(stored)return stored;
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 try{await add(db,'key',key);return key;}catch(error){const winner=await read<CryptoKey>(db,'key');if(winner)return winner;throw error;}
}
async function unseal(key:CryptoKey,s:Sealed){const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:s.iv,additionalData:aad},key,s.cipher);return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
export async function prepareEncryptedCopy(raw:string){
 const db=await openVault();try{
  const key=await deviceKey(db),id=`candidate:${crypto.randomUUID()}`;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,new TextEncoder().encode(raw));
  await add(db,id,{iv,cipher});
  const stored=await read<Sealed>(db,id);
  if(!stored||await unseal(key,stored)!==raw)throw new Error('Encrypted copy did not verify');
  return id;
 }finally{db.close();}
}
export async function readEncryptedCopy(id:string){
 const db=await openVault();try{const key=await read<CryptoKey>(db,'key'),record=await read<Sealed>(db,id);if(!key||!record)throw new Error('Encrypted copy unavailable');return unseal(key,record);}finally{db.close();}
}
