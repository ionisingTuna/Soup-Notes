// Keep enough screen pixels for QR modules and its quiet zone. There is no
// fixed number of rows: the screen, remaining chunks and measured reads decide.
const minModulePixels=2.5;
export function gridSide(screenPixels:number,modules:number,chunks:number){
 return Math.max(1,Math.min(Math.floor(screenPixels/((modules+8)*minModulePixels)),Math.floor(Math.sqrt(chunks))));
}
export class AdaptiveQR {
 side=1;
 private wins=0;
 private sampled=0;
 private last=0;
 private prior=-1;
 observe(observedSide:number,fresh:number,frame:number,now:number,maxSide:number){
  if(observedSide!==this.side||frame===this.prior)return;
  this.prior=frame;
  this.sampled++;this.wins+=Math.min(fresh,this.side*this.side);
  if(fresh>0)this.last=now;
  if(this.sampled<3)return;
  const quality=this.wins/(this.sampled*this.side*this.side);
  this.sampled=0;this.wins=0;
  if(quality>=.8&&this.side<maxSide){this.side++;this.last=now;}
  else if(quality<.45&&this.side>1){this.side--;this.last=now;}
 }
 fit(maxSide:number,now:number){
  if(this.side>maxSide||(this.side>1&&now-this.last>5400)){
   this.side=Math.max(1,Math.min(this.side-1,maxSide));this.wins=0;this.sampled=0;this.last=now;
  }
  return this.side;
 }
}
