import {checksum} from './sound-protocol.ts';
const chunk=220, limit=360_000, encoder=new TextEncoder();
export const visualId=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('');
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const un64=(s:string)=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
export function visualFrames(note:string,id:string){
 const bytes=encoder.encode(note);if(bytes.length>limit)throw new Error('Note too large for Camera Sync');
 const digest=checksum(bytes),total=Math.max(1,Math.ceil(bytes.length/chunk));
 return {digest,frames:Array.from({length:total},(_,i)=>{const b=bytes.subarray(i*chunk,(i+1)*chunk);return `SQ1D|${id}|${digest}|${i}|${total}|${checksum(b)}|${b64(b)}`;})};
}
export class VisualReceive {
 private parts=new Map<number,Uint8Array>();
 private digest='';total=0;
 get count(){return this.parts.size;}
 firstMissing(){for(let i=0;i<this.total;i++)if(!this.parts.has(i))return i;return -1;}
 mask(){const bytes=new Uint8Array(Math.ceil(this.total/8));for(const i of this.parts.keys())bytes[i>>3]|=1<<(i&7);return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');}
 add(packet:string,id:string):{text?:string;digest:string}|null {
  const m=/^SQ1D\|([a-f\d]{16})\|([a-f\d]{8})\|(\d{1,4})\|(\d{1,4})\|([a-f\d]{8})\|([\w-]{0,294})$/.exec(packet);
  if(!m||m[1]!==id)return null;
  const [, ,digest,idx,qty,partCRC,body]=m,i=Number(idx),n=Number(qty);
  if(n<1||n>Math.ceil(limit/chunk)||i>=n||this.parts.has(i)||(this.total!==0&&(n!==this.total||digest!==this.digest)))return null;
  try{
   const b=un64(body);if(b.length>chunk||(i<n-1&&b.length!==chunk)||checksum(b)!==partCRC)return null;
   this.total=n;this.digest=digest;this.parts.set(i,b);
   if(this.parts.size!==n)return {digest};
   const size=(n-1)*chunk+(this.parts.get(n-1)?.length??0);if(size>limit)return null;
   const bytes=new Uint8Array(size);for(const [p,data] of this.parts)bytes.set(data,p*chunk);
   if(checksum(bytes)!==digest)return null;
   return {digest,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)};
  }catch{return null;}
 }
}
