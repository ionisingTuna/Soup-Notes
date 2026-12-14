import {useEffect,useRef,useState} from 'react';
import {colourLimit,colourPacket,colourSteps,colourSymbol,ColourReader,palette} from './colour-protocol';
type Props={note:string;complete:(text:string)=>string;undo:()=>boolean};
export default function ColourSync({note,complete,undo}:Props){
 const panel=useRef<HTMLDialogElement>(null),video=useRef<HTMLVideoElement>(null),run=useRef<(() => void)|undefined>(undefined);
 const [active,setActive]=useState(false),[status,setStatus]=useState(''),[symbol,setSymbol]=useState(4),[slow,setSlow]=useState(false),[rear,setRear]=useState(false);
 const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
 const bytes=new TextEncoder().encode(note), allowed=bytes.length<=colourLimit;
 useEffect(()=>{const d=panel.current;try{if(active&&!d?.open)d?.showModal();else if(!active&&d?.open)d.close();}catch{run.current?.();setActive(false);setStatus('This browser could not open the colour screen. Try Camera, Sound or .txt.');}},[active]);
 useEffect(()=>{const hide=()=>{if(document.hidden&&run.current){run.current();setActive(false);setStatus('Colour Sync stopped when the app was hidden.');}};document.addEventListener('visibilitychange',hide);return()=>{document.removeEventListener('visibilitychange',hide);run.current?.();};},[]);
 function cancel(){run.current?.();setActive(false);setStatus('Colour Sync stopped.');}
 async function start(){
  if(!allowed||run.current)return;
  setActive(true);setSymbol(4);setProgress(null);setStatus('Opening camera…');
  let stream:MediaStream|undefined,timer:number|undefined,scan:number|undefined,timeout:number|undefined,closed=false;
  const stop=()=>{closed=true;clearInterval(timer);clearInterval(scan);clearTimeout(timeout);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null;run.current=undefined;};run.current=stop;
  const finish=(msg:string)=>{stop();setActive(false);setStatus(msg);};
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:rear?'environment':'user'}}});
   if(closed){stream.getTracks().forEach(t=>t.stop());return;}
   const v=video.current;if(!v)throw new Error('No video');v.srcObject=stream;await v.play();if(closed)return;
   const id=crypto.getRandomValues(new Uint16Array(1))[0], data=colourSteps(colourPacket(1,id,bytes));
   const read=new ColourReader(),canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('No capture');
   let frame=data,pos=0,sendAck=false,peer:number|undefined,incoming:string|undefined,peerAck=false, acknowledgements=0, applied='';
   timer=window.setInterval(()=>{
    if(pos>=frame.length){if(frame!==data)acknowledgements++;
     if(peerAck&&incoming!==undefined&&acknowledgements>=2)return finish(applied);
     if(peer!==undefined){sendAck=!sendAck;frame=sendAck?colourSteps(colourPacket(2,peer)):data;}pos=0;}
    setSymbol(frame[pos++]);
   },slow?850:525);
   let candidate=-1,stable=0;
   scan=window.setInterval(()=>{
    if(v.readyState<2||!v.videoWidth)return;
    try{
    const w=v.videoWidth*.12,h=v.videoHeight*.12;ctx.drawImage(v,(v.videoWidth-w)/2,(v.videoHeight-h)/2,w,h,0,0,16,16);
    const p=ctx.getImageData(0,0,16,16).data;let r=0,g=0,b=0;for(let i=0;i<p.length;i+=4){r+=p[i];g+=p[i+1];b+=p[i+2];}
    const s=colourSymbol(r/256,g/256,b/256);if(s===candidate)stable++;else{candidate=s;stable=1;}
    if(stable!==3)return;
    const packet=read.add(s);setProgress(read.progress());
    if(packet?.kind===1&&packet.id!==id&&(peer===undefined||peer===packet.id)){peer=packet.id;incoming=packet.text;setStatus('Received your peer’s note. Waiting for their confirmation…');}
    if(packet?.kind===2&&packet.id===id)peerAck=true;
    if(incoming!==undefined&&peerAck&&!applied){applied=incoming?complete(incoming):'Colour Sync finished. No incoming lines.';setStatus('Both transfers verified. Keep pointing the cameras while the last confirmations repeat.');}
    }catch{finish(applied||'Could not read the camera frames. Nothing merged. Try Camera, Sound or .txt.');}
   },75);
   timeout=window.setTimeout(()=>finish(applied||'Colour Sync timed out. No changes made. Try Camera, Sound or .txt.'),12*60_000);
   setStatus('Aim at the middle of the other device’s colour screen. Keep both screens awake.');
  }catch{if(!closed)finish('Could not open the camera. Check permission or try Sound or .txt.');}
 }
 return <section className="camera-sync" aria-label="Colour Sync">
 <p><strong>Flashing colours.</strong> Do not use this mode if flashing or changing colours affect you or someone nearby. Camera and Sound are alternatives.</p>
 <p>For very short notes only: 32 UTF-8 bytes per device. It can take several minutes. Do not point the cameras at other people's screens. The colour stream is not encrypted.</p>
 {!allowed&&<p className="notice">This note is {bytes.length} bytes. Use Camera, Sound or .txt instead.</p>}
 <div className="row wrap"><button disabled={!allowed||active||!navigator.mediaDevices?.getUserMedia} onClick={()=>void start()}>START COLOUR SYNC</button><label><input type="checkbox" disabled={active} checked={slow} onChange={e=>setSlow(e.target.checked)}/> Slower colours</label><label><input type="checkbox" disabled={active} checked={rear} onChange={e=>setRear(e.target.checked)}/> Try rear camera</label></div>
 <dialog ref={panel} className="colour-sync-dialog" aria-label="Colour Sync full screen" onCancel={e=>{e.preventDefault();cancel();}}>
 <div className="colour-field" aria-hidden="true" style={{backgroundColor:palette[symbol]}}/><video ref={video} muted autoPlay playsInline/>
 <div className="colour-sync-status"><button className="secondary" onClick={cancel}>STOP COLOUR SYNC</button><progress aria-label="Incoming colour frame" max={progress?.total??1} value={progress?.done}/><p className="meta" role="status">{status}</p></div>
 </dialog>
 {!active&&status&&<p className="notice" role="status">{status}{status.startsWith('Synced: added')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
