// Colour-layer QR: a normal black-and-white QR (any reader can scan it) whose
// modules also carry one extra bit each in their colour: dark modules are black
// or dark red, light modules white or yellow. Calibration swatches sit in the
// quiet-zone corners so decoding adapts to screen/camera colour shifts.
import QRCode from 'qrcode';
import jsQR from 'jsqr';
const D0=[0,0,0],D1=[122,0,0],L0=[255,255,255],L1=[255,228,92];
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const ALIGN=[null,null,[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78]];
function functionModules(n:number,version:number):Uint8Array{
 const f=new Uint8Array(n*n),mark=(r:number,c:number,rad:number)=>{for(let y=Math.max(0,r-rad);y<=Math.min(n-1,r+rad);y++)for(let x=Math.max(0,c-rad);x<=Math.min(n-1,c+rad);x++)f[y*n+x]=1;};
 for(const [r,c] of [[3,3],[3,n-4],[n-4,3]])mark(r,c,4);
 mark(6,Math.floor(n/2),0);for(let i=0;i<n;i++){f[6*n+i]=1;f[i*n+6]=1;}
 for(let i=0;i<9;i++){f[8*n+i]=1;f[i*n+8]=1;}
 for(let i=0;i<8;i++){f[8*n+(n-1-i)]=1;f[(n-1-i)*n+8]=1;}
 const align=ALIGN[Math.min(version,ALIGN.length-1)]??[6,n-7];
 for(const r of align)for(const c of align){if((r===6||r===n-7)&&(c===6||c===n-7)&&(r===6||c===6))continue;if(f[r*n+c])continue;mark(r,c,2);}
 f[(n-8)*n+8]=1;
 return f;
}
function dataSlots(n:number,version:number){const f=functionModules(n,version),slots:number[]=[];for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(!f[r*n+c])slots.push(r*n+c);return slots;}
const crc8=(bytes:Uint8Array)=>{let c=0;for(const b of bytes)c=(c*31+b)&255;return c;};
export type ColourQR={n:number;version:number;cell:(i:number)=>0|1|2|3}; // 0 dark0 1 dark1 2 light0 3 light1
export function colourQREncode(base:string,extra:string,version?:number):ColourQR|null{
 const qr=QRCode.create(base,version?{version,errorCorrectionLevel:'M'}:{errorCorrectionLevel:'M'});
 const n=qr.modules.size,v=(n-17)/4,slots=dataSlots(n,v);
 const payload=encoder.encode(extra),head=new Uint8Array(3+payload.length);
 head[0]=payload.length>>8;head[1]=payload.length&255;head.set(payload,2);head[2+payload.length]=crc8(payload);
 if(slots.length<head.length*8)return null;
 const slotIndex=new Map(slots.map((s,i)=>[s,i]));
 return {n,version:v,cell:(i:number)=>{
  const mono=qr.modules.get(Math.floor(i/n),i%n)?0:2;
  const idx=slotIndex.get(i);if(idx===undefined||idx>=head.length*8)return mono as 0|2;
  const b=(head[idx>>3]>>(7-(idx&7)))&1;
  return (mono+b) as 0|1|2|3;
 }};
}
export function drawColourQR(canvas:HTMLCanvasElement,code:ColourQR):void{
 const q=4,total=code.n+q*2,scale=Math.max(1,Math.floor(canvas.width/total));
 canvas.width=canvas.height=total*scale;
 const ctx=canvas.getContext('2d');if(!ctx)return;
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 const colours=[D0,D1,L0,L1];
 for(let r=0;r<code.n;r++)for(let c=0;c<code.n;c++){const [R,G,B]=colours[code.cell(r*code.n+c)];ctx.fillStyle=`rgb(${R},${G},${B})`;ctx.fillRect((c+q)*scale,(r+q)*scale,scale,scale);}
 // Calibration swatches in the quiet-zone corners: dark0, dark1, light0, light1.
 const sw=scale*2,off=scale;
 [[D0,off,off],[D1,canvas.width-off-sw,off],[L0,off,canvas.height-off-sw],[L1,canvas.width-off-sw,canvas.height-off-sw]] as const;
 for(const [col,x,y] of [[D0,off,off],[D1,canvas.width-off-sw,off],[L0,off,canvas.height-off-sw],[L1,canvas.width-off-sw,canvas.height-off-sw]] as const){ctx.fillStyle=`rgb(${col[0]},${col[1]},${col[2]})`;ctx.fillRect(x,y,sw,sw);}
}
export function colourQRDecode(canvas:HTMLCanvasElement,decoded?:NonNullable<ReturnType<typeof jsQR>>,image?:ImageData):string|undefined{
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return undefined;
 const img=image??ctx.getImageData(0,0,canvas.width,canvas.height);
 const read=decoded??jsQR(img.data,img.width,img.height);if(!read)return undefined;
 const n=17+4*read.version,loc=read.location;
 const px=(r:number,c:number)=>{const t=(c)/n,u=(r)/n;const x=loc.topLeftCorner.x+(loc.topRightCorner.x-loc.topLeftCorner.x)*t+(loc.bottomLeftCorner.x-loc.topLeftCorner.x)*u;const y=loc.topLeftCorner.y+(loc.topRightCorner.y-loc.topLeftCorner.y)*t+(loc.bottomLeftCorner.y-loc.topLeftCorner.y)*u;return [Math.round(x),Math.round(y)] as const;};
 const sample=(r:number,c:number)=>{const [x,y]=px(r,c);if(x<0||y<0||x>=img.width-1||y>=img.height-1)return [0,0,0] as const;const at=(y*img.width+x)*4;return [img.data[at],img.data[at+1],img.data[at+2]] as const;};
 const refs=[[-2,-2],[-2,n+2],[n+2,-2],[n+2,n+2]].map(([r,c])=>sample(r,c));
 const dist=(a:readonly number[],b:readonly number[])=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
 const luma=(a:readonly number[])=>a[0]+a[1]+a[2];
 const midLuma=(luma(refs[0])+luma(refs[2]))/2;
 const slots=dataSlots(n,read.version);
 const bits:number[]=[];
 for(const i of slots){const r=Math.floor(i/n),c=i%n,col=sample(r+.5,c+.5);
  const dark=luma(col)<midLuma;
  const bit=dark?(dist(col,refs[1])<dist(col,refs[0])?1:0):(dist(col,refs[3])<dist(col,refs[2])?1:0);
  bits.push(bit);
  if(bits.length>=16){const want=((bits[0]<<7|bits[1]<<6|bits[2]<<5|bits[3]<<4|bits[4]<<3|bits[5]<<2|bits[6]<<1|bits[7])<<8)|(bits[8]<<7|bits[9]<<6|bits[10]<<5|bits[11]<<4|bits[12]<<3|bits[13]<<2|bits[14]<<1|bits[15]);if(bits.length>=8*(3+want))break;}}
 if(bits.length<24)return undefined;
 const len=(bits[0]<<7|bits[1]<<6|bits[2]<<5|bits[3]<<4|bits[4]<<3|bits[5]<<2|bits[6]<<1|bits[7])<<8|(bits[8]<<7|bits[9]<<6|bits[10]<<5|bits[11]<<4|bits[12]<<3|bits[13]<<2|bits[14]<<1|bits[15]);
 if(len<1||len>1200||bits.length<8*(3+len))return undefined;
 const bytes=new Uint8Array(len);
 for(let i=0;i<len;i++)for(let b=0;b<8;b++)bytes[i]|=bits[16+i*8+b]<<(7-b);
 let check=0;for(let b=0;b<8;b++)check|=bits[16+len*8+b]<<(7-b);
 if(check!==crc8(bytes))return undefined;
 try{return decoder.decode(bytes);}catch{return undefined;}
}
