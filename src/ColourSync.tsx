import {packSoundNote,unpackSoundNote} from './sound-compression';
import {useEffect,useRef,useState} from 'react';
import {colourLimit,colourFrames,idealColourSeconds,colourPacket,colourSteps,colourSymbol,ColourReader,palette} from './colour-protocol';
type Props={note:string;complete:(text:string)=>string;undo:()=>boolean};
export default function ColourSync({note,complete,undo}:Props){
 const panel=useRef<HTMLDialogElement>(null),video=useRef<HTMLVideoElement>(null),run=useRef<(() => void)|undefined>(undefined);
 const [active,setActive]=useState(false),[status,setStatus]=useState(''),[symbol,setSymbol]=useState(4),[slow,setSlow]=useState(false),[rear,setRear]=useState(false);
 const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
 const [packed,setPacked]=useState<{note:string;text:string}>();
 useEffect(()=>{let live=true;void packSoundNote(note).then(text=>{if(live)setPacked({note,text});});return()=>{live=false;};},[note]);
 const bytes=new TextEncoder().encode(packed?.note===note?packed.text:note), allowed=bytes.length<=colourLimit;
 const delay=slow?850:525, estimate=idealColourSeconds(bytes.length,delay), format=(sec:number)=>sec<3600?`${Math.ceil(sec/60)} min`:`${(sec/3600).toFixed(1)} hours`;
 useEffect(()=>{const d=panel.current;try{if(active&&!d?.open)d?.showModal();else if(!active&&d?.open)d.close();}catch{run.current?.();setActive(false);setStatus('This browser could not open the colour screen. Try Camera, Sound or .txt.');}},[active]);
 useEffect(()=>{const hide=()=>{if(document.hidden&&run.current){run.current();setActive(false);setStatus('Colour Sync stopped when the app was hidden.');}};document.addEventListener('visibilitychange',hide);return()=>{document.removeEventListener('visibilitychange',hide);run.current?.();};},[]);
 function cancel(){run.current?.();setActive(false);setStatus('Colour Sync stopped.');}
 async function start(){
  if(!allowed||run.current)return;
  setActive(true);setSymbol(4);setProgress(null);setStatus('Opening camera…');
  let stream:MediaStream|undefined,timer:number|undefined,scan:number|undefined,closed=false;
  const stop=()=>{closed=true;clearInterval(timer);clearInterval(scan);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null;run.current=undefined;};run.current=stop;
  const finish=(msg:string)=>{stop();setActive(false);setStatus(msg);};
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:rear?'environment':'user'}}});
   if(closed){stream.getTracks().forEach(t=>t.stop());return;}
   const v=video.current;if(!v)throw new Error('No video');v.srcObject=stream;await v.play();if(closed)return;
   const id=crypto.getRandomValues(new Uint16Array(1))[0], data=colourFrames(bytes,id);
   const read=new ColourReader(),canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('No capture');
   const received:Uint8Array[]=[];
   let frame=data[0],pos=0,isAck=false,sendIndex=0,peer:number|undefined,peerTotal=0,incoming:string|undefined,unpacking=false, finalAcks=0, applied='', deadline=performance.now()+((12+64)*8+10)*delay*3;
   const extend=()=>{deadline=performance.now()+((12+64)*8+110)*delay*3;};
   timer=window.setInterval(()=>{
    if(performance.now()>deadline)return finish(applied||'Colour Sync stopped after several minutes without a new verified packet. Nothing merged.');
    if(pos>=frame.length){
     if(isAck&&received.length===peerTotal)finalAcks++;
     if(sendIndex===data.length&&incoming!==undefined&&finalAcks>=2&&!isAck)return finish(applied);
     const nextAck=peer!==undefined&&received.length>0&&(!isAck||sendIndex===data.length);
     isAck=nextAck;
     frame=nextAck?colourSteps(colourPacket(4,peer!,received.length-1,peerTotal)):(data[sendIndex]??data.at(-1)!);
     if(sendIndex===data.length&&incoming!==undefined&&finalAcks>=2)return finish(applied);
     pos=0;
    }
    setSymbol(frame[pos++]);
   },delay);
   let candidate=-1,stable=0;
   scan=window.setInterval(()=>{
    if(v.readyState<2||!v.videoWidth)return;
    try{
    const w=v.videoWidth*.12,h=v.videoHeight*.12;ctx.drawImage(v,(v.videoWidth-w)/2,(v.videoHeight-h)/2,w,h,0,0,16,16);
    const p=ctx.getImageData(0,0,16,16).data;let r=0,g=0,b=0;for(let i=0;i<p.length;i+=4){r+=p[i];g+=p[i+1];b+=p[i+2];}
    const s=colourSymbol(r/256,g/256,b/256);if(s===candidate)stable++;else{candidate=s;stable=1;}
    if(stable!==3)return;
    const packet=read.add(s);if(!packet)return;
    if(packet.kind===3&&packet.id!==id&&(peer===undefined||peer===packet.id)){
     if(peer===undefined){peer=packet.id;peerTotal=packet.total;}
     if(packet.total===peerTotal&&packet.index===received.length){
      received.push(packet.bytes);extend();
      setProgress({done:received.length,total:peerTotal});
      if(received.length===peerTotal&&!unpacking){
       unpacking=true;
       void (async()=>{try{
        const raw=new Uint8Array(received.reduce((sum,part)=>sum+part.length,0));let at=0;
        for(const part of received){raw.set(part,at);at+=part.length;}
        const text=await unpackSoundNote(new TextDecoder('utf-8',{fatal:true}).decode(raw));
        if(closed)return;incoming=text;maybeApply();
       }catch{if(!closed)finish('Could not verify the incoming note. Nothing merged.');}})();
      }
     }
    }
    if(packet.kind===4&&packet.id===id&&packet.total===data.length&&packet.index===sendIndex){sendIndex++;extend();}
    maybeApply();
    function maybeApply(){
     if(incoming!==undefined&&sendIndex===data.length&&!applied){applied=incoming?complete(incoming):'Colour Sync finished. No incoming lines.';setStatus('Both transfers verified. Keep cameras pointed while final confirmations repeat.');}
     else if(!applied)setStatus(`Sent ${sendIndex}/${data.length} verified packets · Received ${received.length}/${peerTotal||'?'} · Allow at least ${format(idealColourSeconds(Math.max(0,data.length-sendIndex)*64,delay))} for your remaining packets.`);
    }
    }catch{finish(applied||'Could not read the camera frames. Nothing merged. Try Camera, Sound or .txt.');}
   },75);

   setStatus('Aim at the middle of the other device’s colour screen. Keep both screens awake.');
  }catch{if(!closed)finish('Could not open the camera. Check permission or try Sound or .txt.');}
 }
 return <section className="camera-sync" aria-label="Colour Sync">
 <p><strong>Flashing colours.</strong> Do not use this mode if flashing or changing colours affect you or someone nearby. Camera and Sound are alternatives.</p>
 <p>Estimated minimum for this device’s note: {format(estimate)}. Setup, the other device’s note and retries can add time. Long notes can take hours; Camera QR, Sound or .txt are much faster. The colour stream is not encrypted.</p>
 {!allowed&&<p className="notice">This note is {bytes.length} bytes. Use Camera, Sound or .txt instead.</p>}
 <div className="row wrap"><button disabled={!allowed||packed?.note!==note||active||!navigator.mediaDevices?.getUserMedia} onClick={()=>void start()}>START COLOUR SYNC</button><label><input type="checkbox" disabled={active} checked={slow} onChange={e=>setSlow(e.target.checked)}/> Slower colours</label><label><input type="checkbox" disabled={active} checked={rear} onChange={e=>setRear(e.target.checked)}/> Try rear camera</label></div>
 <dialog ref={panel} className="colour-sync-dialog" aria-label="Colour Sync full screen" onCancel={e=>{e.preventDefault();cancel();}}>
 <div className="colour-field" aria-hidden="true" style={{backgroundColor:palette[symbol]}}/><video ref={video} muted autoPlay playsInline/>
 <div className="colour-sync-status"><button className="secondary" onClick={cancel}>STOP COLOUR SYNC</button><progress aria-label="Incoming colour frame" max={progress?.total??1} value={progress?.done}/><p className="meta" role="status">{status}</p></div>
 </dialog>
 {!active&&status&&<p className="notice" role="status">{status}{status.startsWith('Synced: added')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
