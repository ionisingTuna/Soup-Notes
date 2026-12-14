import {useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {visualFrames,visualId,VisualReceive} from './visual-protocol';
import {packSoundNote,unpackSoundNote} from './sound-compression';

type Props={note:string;complete:(text:string)=>string;undo:()=>boolean};
export default function CameraSync({note,complete,undo}:Props){
 const codeArea=useRef<HTMLDivElement>(null);
 const [qrSize,setQrSize]=useState(0);
 const screen=useRef<HTMLDialogElement>(null);
 const video=useRef<HTMLVideoElement>(null), qr=useRef<HTMLCanvasElement>(null);
 const run=useRef<{stop:()=>void}|null>(null);
 const [active,setActive]=useState(false),[status,setStatus]=useState(''),[progress,setProgress]=useState({count:0,total:0,eta:0}),[rear,setRear]=useState(false),[preview,setPreview]=useState(false),[compact,setCompact]=useState(false);
 useEffect(()=>{
  const area=codeArea.current,panel=screen.current;if(!active||!area||!panel)return;
  const viewport=window.visualViewport;
  const fit=()=>{const width=Math.floor(Math.min(window.innerWidth,viewport?.width??Infinity));const height=Math.floor(Math.min(window.innerHeight,viewport?.height??Infinity));
   panel.style.setProperty('--camera-vw',`${width}px`);panel.style.setProperty('--camera-vh',`${height}px`);
   panel.style.setProperty('--camera-x',`${Math.max(0,viewport?.offsetLeft??0)}px`);panel.style.setProperty('--camera-y',`${Math.max(0,viewport?.offsetTop??0)}px`);
   const size=Math.max(0,Math.floor(Math.min(area.clientWidth,width,area.clientHeight)-16));setQrSize(compact?Math.floor(size*.77):size);
  };
  const observer=new ResizeObserver(fit);observer.observe(area);fit();
  window.addEventListener('resize',fit);viewport?.addEventListener('resize',fit);viewport?.addEventListener('scroll',fit);
  return()=>{observer.disconnect();window.removeEventListener('resize',fit);viewport?.removeEventListener('resize',fit);viewport?.removeEventListener('scroll',fit);};
 },[active,compact]);
 useEffect(()=>{const panel=screen.current;if(active&&!panel?.open)panel?.showModal();else if(!active&&panel?.open)panel.close();},[active]);
 useEffect(()=>{const hidden=()=>{if(document.hidden&&run.current){run.current.stop();setActive(false);setStatus('Camera Sync stopped when the app was hidden. Start again on both devices.');}};document.addEventListener('visibilitychange',hidden);return()=>{document.removeEventListener('visibilitychange',hidden);run.current?.stop();};},[]);
 async function start(){
  if(run.current)return;
  setPreview(false);setActive(true);setStatus('Opening camera…');setProgress({count:0,total:0,eta:0});
  let closed=false, stream:MediaStream|undefined, clock:number|undefined, scan:number|undefined, timeout:number|undefined, linger:number|undefined;
  function stop(){closed=true;clearInterval(clock);clearInterval(scan);clearTimeout(timeout);clearTimeout(linger);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null;run.current=null;}
  run.current={stop};
  const fail=(message:string)=>{if(!closed){stop();setActive(false);setStatus(message);}};
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:rear?'environment':'user'},width:{ideal:900}}});
   if(closed){stream.getTracks().forEach(t=>t.stop());return;}
   const view=video.current,canvas=qr.current;
   if(!view||!canvas)throw new Error('Missing camera display');
   view.srcObject=stream;await view.play();
   const [decoder,packed]=await Promise.all([import('jsqr'),packSoundNote(note)]);
   if(closed)return;
   const id=visualId(), outgoing=visualFrames(packed,id), incoming=new VisualReceive();
   let peer='', peerAck=false, incomingText:string|undefined, incomingDigest='', pos=0, tick=0, firstAt=0, seenAt=0, result='', decoding=false;
   const cx=document.createElement('canvas'), ctx=cx.getContext('2d',{willReadFrequently:true});
   if(!ctx)throw new Error('Missing capture context');
   const show=()=>{
    if(closed)return;
    const ack=incomingText!==undefined&&peer?`SQ1A|${id}|${peer}|${incomingDigest}`:'';
    const code=!peer||tick%9===0?`SQ1H|${id}`:ack&&(peerAck||tick%3===0)?ack:outgoing.frames[pos++%outgoing.frames.length];
    tick++;void QRCode.toCanvas(canvas,code,{width:576,margin:4,errorCorrectionLevel:'M'}).catch(()=>fail('Could not show a QR. Use Sound or .txt instead.'));
   };
   function finish(){
    if(incomingText===undefined||!peerAck||result)return;
    result=incomingText?complete(incomingText):'Camera Sync finished. No incoming lines.';
    setStatus(`Both devices verified the transfer. Keep cameras pointed for a moment. ${result}`);
    clearTimeout(timeout);
    linger=window.setTimeout(()=>{stop();setActive(false);setStatus(result);},7000);
   }
   async function accept(raw:string){
    if(closed)return;
    const h=/^SQ1H\|([0-9a-f]{16})$/.exec(raw);
    if(h){if(!peer&&h[1]!==id){peer=h[1];setStatus('Paired. Keep each camera pointed at the other screen.');}return;}
    if(!peer)return;
    if(raw===`SQ1A|${peer}|${id}|${outgoing.digest}`){peerAck=true;finish();return;}
    if(decoding||incomingText!==undefined)return;
    const part=incoming.add(raw,peer);if(!part)return;
    const now=performance.now();if(!firstAt)firstAt=now;seenAt=now;
    const gap=incoming.count>1?(seenAt-firstAt)/(incoming.count-1):0;
    setProgress({count:incoming.count,total:incoming.total,eta:Math.ceil((incoming.total-incoming.count)*gap/1000)});
    if(part.text!==undefined){decoding=true;try{const text=await unpackSoundNote(part.text);if(closed)return;incomingText=text;incomingDigest=part.digest;setStatus('Incoming note verified. Waiting for the other device to verify yours…');finish();}catch{fail('Could not verify the scanned note. Nothing merged.');}finally{decoding=false;}}
   }
   scan=window.setInterval(()=>{
    if(closed||view.readyState<2||!view.videoWidth)return;
    const scale=Math.min(1,680/Math.max(view.videoWidth,view.videoHeight));
    cx.width=Math.round(view.videoWidth*scale);cx.height=Math.round(view.videoHeight*scale);
    ctx.drawImage(view,0,0,cx.width,cx.height);
    const pixels=ctx.getImageData(0,0,cx.width,cx.height);
    const code=decoder.default(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});
    if(code)void accept(code.data);
    if(seenAt&&performance.now()-seenAt>2200)setProgress(old=>old.eta?{...old,eta:0}:old);
   },145);
   show();clock=window.setInterval(show,480);
   timeout=window.setTimeout(()=>fail('Camera Sync timed out. Nothing merged. Try again, Sound or .txt.'),Math.min(20*60_000,Math.max(90_000,outgoing.frames.length*720+45_000)));
   setStatus('Looking for the other device’s QR…');
  }catch{fail('Could not open the camera. Check site camera permission, or use Sound or .txt.');}
 }
 return <section className="camera-sync" aria-label="Camera sync">
  <p>On both devices, open Camera Sync and point each camera at the other screen. The QR changes in place; the screen does not flash. Anyone who scans the codes could read the note.</p>
  <div className="row wrap"><button disabled={active||!navigator.mediaDevices?.getUserMedia} onClick={()=>void start()}>START CAMERA SYNC</button><label><input type="checkbox" checked={rear} disabled={active} onChange={e=>setRear(e.target.checked)}/> Try rear camera</label></div>
  {!navigator.mediaDevices?.getUserMedia&&<p>Camera access is unavailable here. Use Sound or .txt instead.</p>}
  <dialog ref={screen} className="camera-full" aria-label="Camera Sync full screen" onCancel={e=>{e.preventDefault();run.current?.stop();setActive(false);setStatus('Camera stopped.');}}>
    <div className="camera-full-tools"><button className="secondary" onClick={()=>{run.current?.stop();setActive(false);setStatus('Camera stopped.');}}>STOP CAMERA</button><button className="secondary" aria-pressed={preview} onClick={()=>setPreview(!preview)}>{preview?'HIDE PREVIEW':'SHOW PREVIEW'}</button><button className="secondary" aria-pressed={compact} onClick={()=>setCompact(!compact)}>{compact?'LARGER QR':'SMALLER QR'}</button></div>
    <div className="camera-full-code" ref={codeArea}><div className="camera-qr-size" style={{width:qrSize,height:qrSize}}><canvas ref={qr} aria-label="Outgoing QR code"/></div><video className={preview?'camera-visible':'camera-hidden'} muted playsInline autoPlay ref={video} aria-label="Camera preview"/></div>
    <div className="camera-full-status"><progress aria-label="Camera sync progress" max={Math.max(progress.total,1)} value={progress.total?progress.count:undefined}/>
    <p className="meta" role="status">{status}{progress.total>0&&<> · {progress.count}/{progress.total} chunks{progress.eta>0?` · About ${progress.eta} sec incoming`:''}</>}</p></div>
  </dialog>
  {!active&&status&&<p className="notice" role="status">{status}{status.startsWith('Synced: added')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
