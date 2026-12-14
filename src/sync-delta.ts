// Transport-neutral, additive-only negotiation. This file is not wired into the UI yet.
const idKey='soup-sync-device:v1', pairKey='soup-sync-last-pair:v1';
const enc=new TextEncoder();
const hex=(buffer:ArrayBuffer|Uint8Array)=>Array.from(buffer instanceof Uint8Array?buffer:new Uint8Array(buffer),x=>x.toString(16).padStart(2,'0')).join('');
const ordered=(text:string)=>[...new Set(text.split('\n').filter(Boolean))].sort();
export type PairBaseline={self:string;peer:string;marker:string;lines:string[]};
export type PairOffer={id:string;expected:string;marker:string};
export function localDeviceId(storage:Storage):string{
 const old=storage.getItem(idKey);if(old&&/^[a-f0-9]{24}$/.test(old))return old;
 const next=hex(crypto.getRandomValues(new Uint8Array(12)));storage.setItem(idKey,next);return next;
}
export function readPair(storage:Storage,self:string):PairBaseline|undefined{
 try{
  const value=JSON.parse(storage.getItem(pairKey)??'null');
  if(value?.self===self&&typeof value.peer==='string'&&value.peer!==self&&/^[a-f0-9]{24}$/.test(value.peer)&&typeof value.marker==='string'&&/^[a-f0-9]{64}$/.test(value.marker)&&Array.isArray(value.lines)&&value.lines.length<=500&&value.lines.every((x:unknown)=>typeof x==='string'))return value;
 }catch{/* Without a reliable matching checkpoint, offer a full transfer. */}
}
export async function createBaseline(self:string,peer:string,agreedText:string):Promise<PairBaseline>{
 if(self===peer)throw new Error('Cannot pair a device with itself');
 const lines=ordered(agreedText);
 const marker=hex(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify([[self,peer].sort(),lines]))));
 return {self,peer,marker,lines};
}
export function savePair(storage:Storage,baseline:PairBaseline){try{storage.setItem(pairKey,JSON.stringify(baseline));return true;}catch{return false;}}
export function offerDelta(id:string,baseline:PairBaseline|undefined,note:string,asked:boolean):PairOffer{
 const now=new Set(ordered(note));
 if(!asked||!baseline||baseline.self!==id||!baseline.lines.every(line=>now.has(line)))return {id,expected:'',marker:''};
 return {id,expected:baseline.peer,marker:baseline.marker};
}
export function chooseDelta(local:PairOffer,remote:PairOffer,baseline:PairBaseline|undefined,note:string){
 const same=baseline&&local.id!==remote.id&&local.id===baseline.self&&remote.id===baseline.peer&&local.expected===remote.id&&remote.expected===local.id&&local.marker===baseline.marker&&remote.marker===baseline.marker;
 if(!same)return {mode:'full',note} as const;
 const known=new Set(baseline.lines), lines=note.split('\n').filter(Boolean);
 if(!baseline.lines.every(line=>lines.includes(line)))return {mode:'full',note} as const;
 return {mode:'delta',note:lines.filter(line=>!known.has(line)).join('\n')} as const;
}
