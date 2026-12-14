import jsQR from 'jsqr';
type NativeDetector={detect:(image:HTMLCanvasElement)=>Promise<Array<{rawValue?:string}>>};
export function qrScanner(){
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
  if(detector)try{const found=(await detector.detect(canvas))[0]?.rawValue;if(found)return {frame,method:'device detector',found};}catch{detector=undefined;}
  const img=ctx.getImageData(0,0,canvas.width,canvas.height);
  const found=jsQR(img.data,img.width,img.height,{inversionAttempts:frame%5===0?'attemptBoth':'dontInvert'})?.data;
  return {frame,method:'jsQR',found};
 };
}
