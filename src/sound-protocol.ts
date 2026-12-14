const encoder = new TextEncoder();
export const chunkBytes = 60;
const maxBytes = 360_000;
const maxFrames = Math.ceil(maxBytes / chunkBytes);
export function checksum(bytes:Uint8Array) {
  let crc=0xffffffff;
  for(const byte of bytes) {crc ^= byte;for(let i=0;i<8;i++) crc=(crc>>>1) ^ (0xedb88320 & -(crc&1));}
  return ((crc^0xffffffff)>>>0).toString(16).padStart(8,'0');
}
const hex = (n:number) => n.toString(16).padStart(4,'0');
export function makeFrames(note:string, session = crypto.getRandomValues(new Uint8Array(3)).reduce((s,b)=>s+b.toString(16).padStart(2,'0'),'')) {
  const bytes=encoder.encode(note);
  if(!bytes.length || bytes.length>maxBytes) throw new Error('Unsupported note size');
  const count=Math.ceil(bytes.length/chunkBytes), whole=checksum(bytes);
  return Array.from({length:count},(_,index)=>{
    const part=bytes.subarray(index*chunkBytes,(index+1)*chunkBytes);
    const body=btoa(String.fromCharCode(...part)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    return `SN2${session}${hex(index)}${hex(count)}${whole}${checksum(part)}:${body}`;
  });
}
export class Assembly {
  private session = '';
  private parts = new Map<number, Uint8Array>();
  private total=0;
  missing(){return Array.from({length:this.total},(_,i)=>i+1).filter(n=>!this.parts.has(n-1));}
  add(packet:Int8Array|Uint8Array|null):{received:number;total:number;text?:string}|null {
    if(!packet || packet.length>114) return null;
    try {
      const frame=new TextDecoder('utf-8',{fatal:true}).decode(packet);
      const match=frame.match(/^SN2([a-f0-9]{6})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{8})([a-f0-9]{8}):([\w-]{1,80})$/);
      if(!match)return null;
      const [,id,i,n,whole,partCrc,body]=match;
      const index=parseInt(i,16), total=parseInt(n,16);
      if(!total || total>maxFrames || index>=total)return null;
      const part=Uint8Array.from(atob(body.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
      if(!part.length || part.length>chunkBytes || (index!==total-1 && part.length!==chunkBytes) || checksum(part)!==partCrc)return null;
      const session=`${id}:${n}:${whole}`;
      if(this.session && this.session!==session)return null;
      this.session=session;this.total=total;
      if(this.parts.has(index))return null;
      this.parts.set(index,part);
      if(this.parts.size!==total)return {received:this.parts.size,total};
      const bytes=new Uint8Array((total-1)*chunkBytes + this.parts.get(total-1)!.length);
      for (const [pos,segment] of this.parts)bytes.set(segment,pos*chunkBytes);
      if(checksum(bytes)!==whole)throw new Error('Whole-note checksum failed');
      return {received:total,total,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)};
    } catch {return null;}
  }
}
