import {checksum} from './sound-protocol.ts';
export const colourLimit=32;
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
export function colourPacket(kind:1|2,id:number,note=new Uint8Array()){
 const data=Uint8Array.of(kind,id>>8,id&255,note.length,...note);
 return Uint8Array.of(...data,...crc(data));
}
export function colourSteps(frame:Uint8Array){return [5,4,...[...frame].flatMap(b=>[b>>6,4,(b>>4)&3,4,(b>>2)&3,4,b&3,4])];}
export class ColourReader {
 private bytes:number[]=[];private part=0;private digits=0;private last=-1;private armed=false;
 add(s:number){
  if(s===this.last||s<0)return;const prev=this.last;this.last=s;
  if(s===5){this.bytes=[];this.part=0;this.digits=0;this.armed=true;return;}
  if(!this.armed||s===4)return;
  if(prev!==4){this.armed=false;return;}
  this.part=(this.part<<2)|s;if(++this.digits%4)return;
  this.bytes.push(this.part);this.part=0;
  const [kind,a,b,len]=this.bytes;
  if(this.bytes.length>=4&&(len>colourLimit||(kind!==1&&kind!==2)||(kind===2&&len!==0))){this.armed=false;return;}
  if(this.bytes.length!==8+len)return;
  this.armed=false;
  const body=Uint8Array.from(this.bytes.slice(0,4+len));if(!crc(body).every((x,i)=>x===this.bytes[4+len+i]))return;
  try{return {kind,id:(a<<8)|b,text:new TextDecoder('utf-8',{fatal:true}).decode(body.slice(4))};}catch{return;}
 }
 progress(){return this.armed&&this.bytes.length>=4?{done:this.bytes.length,total:(this.bytes[3]??0)+8}:null;}
}
