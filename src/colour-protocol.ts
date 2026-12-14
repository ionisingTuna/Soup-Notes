import {checksum} from './sound-protocol.ts';
export const colourChunk=64;
export const colourLimit=360_000;
// Near-equal luminance, with gray and a magenta start marker spaced apart from the data hues.
export const palette=['#c59932','#56b676','#57aadd','#a294e5','#a4a4a4','#e17eae'];
const hues=[44,140,203,252,0,330];
export function colourSymbol(r:number,g:number,b:number){
 const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
 if(hi<35||hi>251)return -1;
 if(d/hi<.15)return 4;
 let h=hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4;h=(h*60+360)%360;
 const options=[0,1,2,3,5].map(i=>({i,d:Math.min(Math.abs(h-hues[i]),360-Math.abs(h-hues[i]))})).sort((a,b)=>a.d-b.d);
 return options[0].d<=26&&options[1].d-options[0].d>=9?options[0].i:-1;
}
const crc=(b:Uint8Array)=>checksum(b).match(/.{2}/g)!.map(h=>parseInt(h,16));
export function colourPacket(kind:3|4,id:number,index:number,total:number,note=new Uint8Array()){
 const data=Uint8Array.of(kind,id>>8,id&255,index>>8,index&255,total>>8,total&255,note.length,...note);
 return Uint8Array.of(...data,...crc(data));
}
export function colourSteps(frame:Uint8Array){return [5,4,...[...frame].flatMap(b=>[b>>6,4,(b>>4)&3,4,(b>>2)&3,4,b&3,4])];}
export function colourFrames(bytes:Uint8Array,id:number){
 const total=Math.max(1,Math.ceil(bytes.length/colourChunk));
 return Array.from({length:total},(_,i)=>colourSteps(colourPacket(3,id,i,total,bytes.slice(i*colourChunk,(i+1)*colourChunk))));
}
export function idealColourSeconds(bytes:number,delay:number){const n=Math.max(1,Math.ceil(bytes/colourChunk));return Math.ceil((bytes*8+n*(98+98))*delay/1000);}
export class ColourReader {
 private bytes:number[]=[];private part=0;private digits=0;private last=-1;private armed=false;
 add(s:number){
  if(s===this.last||s<0)return;const prev=this.last;this.last=s;
  if(s===5){this.bytes=[];this.part=0;this.digits=0;this.armed=true;return;}
  if(!this.armed||s===4)return;
  if(prev!==4){this.armed=false;return;}
  this.part=(this.part<<2)|s;if(++this.digits%4)return;
  this.bytes.push(this.part);this.part=0;
  const [kind,a,b,hi,lo,thi,tlo,len]=this.bytes;
  if(this.bytes.length>=8&&(len>colourChunk||(kind!==3&&kind!==4)||(kind===4&&len!==0))){this.armed=false;return;}
  if(this.bytes.length!==12+len)return;
  this.armed=false;
  const body=Uint8Array.from(this.bytes.slice(0,8+len));if(!crc(body).every((x,i)=>x===this.bytes[8+len+i]))return;
  const total=(thi<<8)|tlo,index=(hi<<8)|lo;
  if(total<1||total>Math.ceil(colourLimit/colourChunk)||index>=total||(kind===3&&index+1<total&&len!==colourChunk))return;
  return {kind,id:(a<<8)|b,index,total,bytes:body.slice(8)};
 }
}
