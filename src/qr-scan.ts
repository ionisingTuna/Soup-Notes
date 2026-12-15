import jsQR from 'jsqr';
import {colourQRDecode} from './colour-qr';
type NativeDetector={detect:(image:HTMLCanvasElement)=>Promise<Array<{rawValue?:string}>>};
export function qrScanner(readColour=true){
 const Native=(globalThis as typeof globalThis & {BarcodeDetector?:new(o:{formats:string[]})=>NativeDetector}).BarcodeDetector;
 let detector:NativeDetector|undefined;try{if(Native)detector=new Native({formats:['qr_code']});}catch{/* jsQR is always available */}
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas unavailable');
 let frames=0;
 return async(video:HTMLVideoElement)=>{
  const frame=++frames,side=Math.min(video.videoWidth,video.videoHeight),crop=frame%3===0?.72:0;
  const w=crop?side*crop:video.videoWidth,h=crop?side*crop:video.videoHeight;
  const scale=Math.min(1,(frame%3===1?900:1200)/Math.max(w,h));
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  ctx.drawImage(video,(video.videoWidth-w)/2,(video.videoHeight-h)/2,w,h,0,0,canvas.width,canvas.height);
  if(detector)try{const found=(await detector.detect(canvas))[0]?.rawValue;if(found&&!readColour)return {frame,method:'device detector',found};}catch{detector=undefined;}
  const img=ctx.getImageData(0,0,canvas.width,canvas.height);
  const read=jsQR(img.data,img.width,img.height,{inversionAttempts:frame%5===0?'attemptBoth':'dontInvert'});
  const found=read?.data;
  const loc=read?.location;
  const position=loc?{x:(loc.topLeftCorner.x+loc.bottomRightCorner.x)/2/canvas.width,y:(loc.topLeftCorner.y+loc.bottomRightCorner.y)/2/canvas.height,size:Math.hypot(loc.bottomRightCorner.x-loc.topLeftCorner.x,loc.bottomRightCorner.y-loc.topLeftCorner.y)/Math.hypot(canvas.width,canvas.height)}:undefined;
  const extra=readColour&&read?colourQRDecode(canvas,read,img):undefined;
  return {frame,method:'jsQR',found,position,extra};
 };
}

export function qrGridScanner(){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas unavailable');
 const single=qrScanner();let frames=0;
 return async(video:HTMLVideoElement)=>{
  const frame=++frames, found=new Set<string>(), w=video.videoWidth,h=video.videoHeight;
  const side=Math.min(w,h)*(frame%2===0?.86:1), x=(w-side)/2,y=(h-side)/2;
  const tile=(l:number,t:number,s:number)=>{
   const dim=Math.max(1,Math.round(Math.min(580,s)));canvas.width=dim;canvas.height=dim;
   ctx.drawImage(video,l,t,s,s,0,0,dim,dim);const img=ctx.getImageData(0,0,dim,dim);
   const code=jsQR(img.data,dim,dim,{inversionAttempts:'dontInvert'})?.data;if(code){found.add(code);const extra=colourQRDecode(canvas);if(extra)found.add(extra);}
  };
  for(let i=0;i<4;i++)tile(x+(i%2)*side*.46,y+Math.floor(i/2)*side*.46,side*.54);
  if(found.size<2){tile(x,y+side*.23,side*.54);tile(x+side*.46,y+side*.23,side*.54);}
  if(!found.size||frame%4===0){const one=await single(video);if(one.found){found.add(one.found);if(one.extra)found.add(one.extra);}}
  return {frame,method:'jsQR grid',codes:[...found]};
 };
}

export function adaptiveGridScanner(colour=false){
 const single=qrScanner(colour),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)throw new Error('Canvas unavailable');
 const Native=(globalThis as typeof globalThis & {BarcodeDetector?:new(o:{formats:string[]})=>NativeDetector}).BarcodeDetector;
 let native:NativeDetector|undefined;try{if(Native)native=new Native({formats:['qr_code']});}catch{/* tile fallback */}
 let frame=0;
 return async(video:HTMLVideoElement,side:number)=>{
  frame++;
  if(side===1){const r=await single(video);return {...r,codes:[r.found,r.extra].filter((c):c is string=>!!c)};}
  const w=video.videoWidth,h=video.videoHeight,n=Math.min(w,h),found=new Set<string>();
  // Native detection finds rotated/projected tiles without assuming alignment.
  if(native)try{
   const scale=Math.min(1,1500/Math.max(w,h));canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
   ctx.drawImage(video,0,0,canvas.width,canvas.height);
   for(const result of await native.detect(canvas))if(result.rawValue)found.add(result.rawValue);
  }catch{native=undefined;}
  // The fallback samples centred, square grids at alternating zooms. Large
  // control QRs remain readable with the original single-code scanner.
  if(colour||found.size<2){
   const square=n*(frame%2===0?.84:1),left=(w-square)/2,top=(h-square)/2,tile=square/side;
   const dim=Math.floor(Math.min(480,tile));
   if(dim>=36){canvas.width=dim;canvas.height=dim;
    for(let i=0;i<side*side;i++){
     ctx.drawImage(video,left+(i%side)*tile,top+Math.floor(i/side)*tile,tile,tile,0,0,dim,dim);
     const im=ctx.getImageData(0,0,dim,dim),read=jsQR(im.data,dim,dim,{inversionAttempts:'dontInvert'});
     if(read){found.add(read.data);const layer=colour?colourQRDecode(canvas,read,im):undefined;if(layer)found.add(layer);}
    }
   }
   if(!found.size||frame%3===0){const r=await single(video);if(r.found)found.add(r.found);if(r.extra)found.add(r.extra);}
  }
  return {frame,method:`adaptive QR ${side}×${side}`,codes:[...found]};
 };
}
