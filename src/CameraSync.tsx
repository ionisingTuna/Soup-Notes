import {useEffect,useRef,useState} from 'react';
import {localDeviceId,readPair,createBaseline,savePair,offerDelta,chooseDelta,type PairOffer} from './sync-delta';
import {syncSound} from './sound';
import QRCode from 'qrcode';
import {visualFrames,visualId,VisualReceive} from './visual-protocol';
import {packSoundNote,unpackSoundNote} from './sound-compression';
import {verifyCode} from './sync-verify';
import {checksum} from './sound-protocol';
import {AdaptiveQR,gridSide} from './adaptive-qr';
import {colourQREncode,drawColourQR} from './colour-qr';

type Props={note:string;meta?:string;complete:(text:string)=>string;undo:()=>boolean;mixed?:boolean;grid?:boolean;turns?:boolean;colour?:boolean;simultaneous?:boolean};
export default function CameraSync({note,meta,complete,undo,mixed=false,grid=false,turns=false,colour=false,simultaneous=false}:Props){
 const advanced=turns||simultaneous;
 const codeArea=useRef<HTMLDivElement>(null);
 const [qrSize,setQrSize]=useState(0);
 const screen=useRef<HTMLDialogElement>(null);
 const video=useRef<HTMLVideoElement>(null), qr=useRef<HTMLCanvasElement>(null);
 const mosaic=useRef<HTMLDivElement>(null);
 const tiles=useRef<(HTMLCanvasElement|null)[]>([]);
 const [scanInfo,setScanInfo]=useState('');
 const [audioInfo,setAudioInfo]=useState('');
 const [audioProgress,setAudioProgress]=useState<Partial<Record<'send'|'receive',{n:number;t:number}>>>({});
 const [audioQuality,setAudioQuality]=useState<number>();
 const run=useRef<{stop:()=>void}|null>(null);
 const [active,setActive]=useState(false),[status,setStatus]=useState(''),[progress,setProgress]=useState({count:0,total:0,eta:0}),[rear,setRear]=useState(false),[preview,setPreview]=useState(true),[compact,setCompact]=useState(false),[same,setSame]=useState(false);
 const [hasPair,setHasPair]=useState(false);
 const [aim,setAim]=useState<{hint:string;locked:boolean}>({hint:'',locked:false});
 const [torch,setTorch]=useState(false);
 const streamRef=useRef<MediaStream|undefined>(undefined);
 useEffect(()=>{if(!mixed)try{setHasPair(!!readPair(localStorage,localDeviceId(localStorage)));}catch{/* full Camera Sync works without a saved pair */}},[mixed]);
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
 async function start(role:'first'|'second'='first'){
  if(run.current)return;
  setScanInfo('');setAudioProgress({});setAudioQuality(undefined);setAudioInfo('');setActive(true);setStatus('Opening camera…');setProgress({count:0,total:0,eta:0});
  let closed=false,cameraFailed=false,soundFailed=!mixed,merged=false, winner='', audio:ReturnType<typeof syncSound>|undefined, stream:MediaStream|undefined, clock:number|undefined, scan:number|undefined, timeout:number|undefined, linger:number|undefined, mixedLimit:number|undefined;
  function stopCamera(){clearInterval(clock);clearInterval(scan);clearTimeout(timeout);clearTimeout(linger);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null;}
  function stop(){closed=true;stopCamera();clearTimeout(mixedLimit);audio?.stop();run.current=null;}
  function finishMode(message:string){stop();setActive(false);setStatus(message);}
  function apply(text:string,path:string){if(!merged){merged=true;winner=text?complete(text):'Sync finished. No incoming lines.';setStatus(`${path} finished. ${winner}`);}return winner;}
  run.current={stop};
  const fail=(message:string)=>{if(closed)return;cameraFailed=true;stopCamera();if(!mixed||soundFailed)finishMode(winner||message);else setStatus('Camera unavailable. Continuing with sound.');};
  if(mixed){
   const failSound=()=>{if(closed)return;soundFailed=true;setAudioInfo('Sound unavailable. Camera can continue.');if(cameraFailed)finishMode(winner||'Neither sync path worked. Check permissions, or use .txt.');};
   try{
    audio=syncSound(note,msg=>setAudioInfo(msg),(direction,n,t)=>setAudioProgress(old=>({...old,[direction]:{n,t}})),text=>{
     if(closed)return;apply(text,'Sound');setAudioInfo('Sound verified.');
     if(cameraFailed)finishMode(winner);
     else mixedLimit=window.setTimeout(()=>finishMode(winner),15_000);
    },failSound,false,'high',undefined,undefined,(n,t)=>setAudioQuality(Math.round(n/t*100)));
    void audio.ready.catch(failSound);
   }catch{failSound();}
  }
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:rear?'environment':'user'},width:{ideal:1920},height:{ideal:1080}}});
   if(closed){stream.getTracks().forEach(t=>t.stop());return;}
   const view=video.current,canvas=qr.current;
   if(!view||!canvas)throw new Error('Missing camera display');
   view.srcObject=stream;await view.play();
   const [{qrScanner,qrGridScanner,adaptiveGridScanner},packed]=await Promise.all([import('./qr-scan'),packSoundNote(note)]);
   if(closed)return;
   const id=visualId();let incoming=new VisualReceive();
   let outgoing=visualFrames(packed,id), remoteId='', selecting=false, paired=false;
   let self='';try{if(!mixed)self=localDeviceId(localStorage);}catch{/* full transfer */}
   const baseline=self?readPair(localStorage,self):undefined;
   const offer=offerDelta(self,baseline,note,same);
   const helloBase=simultaneous?`SQ6C|${id}`:turns?`SQ3${role==='first'?'A':'B'}|${id}`:mixed?`SQ1H|${id}`:`SQ2H|${id}|${offer.id}|${offer.expected}|${offer.marker}`;
   const noteCode=verifyCode(note);
   const ticks=(t:number)=>t%2===0?`${helloBase}|${meta?'z2':'z1'}${noteCode}`:helloBase;
   let peerZ=false,sameNote=false,proto=0,sendText='',pairedAt=0;
   const noteLines=note.split('\n').map(l=>l.trim()).filter(Boolean);
   const lineHash=(l:string)=>parseInt(checksum(new TextEncoder().encode(l)),16);
   const summaryMode=!mixed&&!advanced&&noteLines.length>0&&noteLines.length<=200;
   const summaryText=()=>{const hashes=noteLines.map(lineHash).sort((a,b)=>a-b),bytes=new Uint8Array(hashes.length*4);hashes.forEach((h,i)=>{bytes[i*4]=h&255;bytes[i*4+1]=h>>8&255;bytes[i*4+2]=h>>16&255;bytes[i*4+3]=h>>24&255;});return 'SQ2M1:'+btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');};
   let phase=1,pendingOut:typeof outgoing|undefined;const doneDigests=new Set<string>();
   let peer='', peerAck=false, incomingText:string|undefined, incomingDigest='', pos=0, tick=0, firstAt=0, seenAt=0, result='', decoding=false, myVerify='', verifyDone=false;
   const single=qrScanner(),multiple=grid&&!advanced?qrGridScanner():undefined,adaptiveRead=advanced?adaptiveGridScanner(simultaneous):undefined;let reading=false;
   const fit=new AdaptiveQR();let remoteLimit=1,peerSide=1,feedback=0,modules=0,peerFrame='',lastQuality='',peerFeedback=-1,latestMissing=-1,lastGridRequest=0;
   const viewportLimit=()=>gridSide(canvas.parentElement?.clientWidth??0,modules||61,outgoing.frames.length);
   const tickHello=(t:number)=>advanced?`${helloBase}|z3${noteCode}|${viewportLimit()}`:ticks(t);
   let width:gridSize=grid?4:1,lastReport=0,requested=-1,reportAt=performance.now();
   type gridSize=1|2|4;
   function draw(target:HTMLCanvasElement,raw:string,raw2?:string){
    if(raw2){target.width=target.height=576;const layered=colourQREncode(raw,raw2);if(layered){drawColourQR(target,layered);return;}}
    void QRCode.toCanvas(target,raw,{width:576,margin:4,errorCorrectionLevel:'M'}).catch(()=>fail('Could not show a QR. Use Sound or .txt instead.'));
   }
   const show=()=>{
    if(closed)return;
    const ack=incomingDigest&&peer?`SQ1A|${id}|${peer}|${incomingDigest}`:'';
    if(grid&&!advanced&&paired&&performance.now()-reportAt>8500&&width>1){width=width===4?2:1;reportAt=performance.now();setStatus(`Scanning slowly. Showing ${width} ${width===1?'QR':'QRs'} per frame.`);}
    // Periodically show a large control QR. Payload slots keep advancing independently.
    const onReceiveTurn=turns&&(role==='second'?incomingText===undefined:peerAck);
    if(sameNote)return;
    const holding=!!meta&&paired&&!sameNote&&proto<2&&incoming.count===0&&performance.now()-pairedAt<2000;
    const vcode=myVerify?`SQ4V|${id}|${peer}|${myVerify}`:'';
    const ask=advanced&&paired&&(simultaneous||onReceiveTurn)&&incomingText===undefined?`SQ5G|${id}|${peer}|${fit.fit(remoteLimit,performance.now())}|${incoming.firstMissing()}|${feedback++}`:'';
    const control=vcode&&tick%2===0?vcode:!paired||holding||tick%11===0?(mixed?helloBase:tickHello(tick)):ack&&(advanced?tick%3===0:peerAck||tick%3===0)?ack:((!simultaneous||tick%3===0||peerAck)?ask:'')||(!turns&&grid&&tick%5===0?`SQ2P|${id}|${peer}|${incoming.count}|${incoming.firstMissing()}|${incoming.mask()}`:'');
    tick++;
    const host=mosaic.current;
    const showSingle=(raw:string)=>{if(canvas.parentElement)canvas.parentElement.dataset.layout='single';if(host)host.hidden=true;draw(canvas,raw);};
    if(advanced){
     if(control||onReceiveTurn||peerAck){showSingle(control||tickHello(tick));return;}
     const side=performance.now()-lastGridRequest<4500?Math.min(viewportLimit(),peerSide):1;
     const next=()=>outgoing.frames[pos++%outgoing.frames.length];
     const drawPayload=(target:HTMLCanvasElement,base:string)=>{
      const layer=simultaneous&&outgoing.frames.length>1?outgoing.frames[pos%outgoing.frames.length]:undefined;
      if(layer&&layer!==base){const sym=colourQREncode(base,layer);if(sym){pos++;target.width=target.height=576;drawColourQR(target,sym);return;}}
      draw(target,base);
     };
     const repair=latestMissing>=0&&tick%2===0?outgoing.frames[latestMissing]:undefined;
     if(side<2||!host){if(canvas.parentElement)canvas.parentElement.dataset.layout='single';if(host)host.hidden=true;drawPayload(canvas,repair??next());return;}
     if(canvas.parentElement)canvas.parentElement.dataset.layout='adaptive';
     host.hidden=false;host.style.gridTemplateColumns=`repeat(${side},minmax(0,1fr))`;host.style.gridTemplateRows=`repeat(${side},minmax(0,1fr))`;
     while(host.childElementCount<side*side)host.append(document.createElement('canvas'));
     while(host.childElementCount>side*side)host.lastElementChild?.remove();
     let first=true;for(const tile of host.children){drawPayload(tile as HTMLCanvasElement,(first&&repair)||next());first=false;}
     return;
    }
    const count=control||outgoing.frames.length===1?1:width===4&&outgoing.frames.length>=4?4:width>=2?2:1;
    if(count===1){if(canvas.parentElement)canvas.parentElement.dataset.layout='single';if(control){draw(canvas,control);return;}if(colour&&requested<0){draw(canvas,outgoing.frames[pos++%outgoing.frames.length],outgoing.frames[pos++%outgoing.frames.length]);return;}draw(canvas,outgoing.frames[requested>=0&&tick%2===0?requested:pos++%outgoing.frames.length]);return;}
    if(canvas.parentElement)canvas.parentElement.dataset.layout=String(count);
    for(let i=0;i<count;i++){const tile=tiles.current[i];if(tile)draw(tile,outgoing.frames[pos++%outgoing.frames.length],colour?outgoing.frames[pos++%outgoing.frames.length]:undefined);}

   };
   function finish(){
    if(incomingText===undefined||!peerAck||result)return;
    result=apply(incomingText,'Camera');
    if(self&&remoteId&&(result.startsWith('Synced: added')||result.startsWith('Already in sync')||result==='Sync finished. No incoming lines.')){void createBaseline(self,remoteId,[note,incomingText].filter(Boolean).join('\n')).then(next=>{if(savePair(localStorage,next))setHasPair(true);}).catch(()=>{});}
    const clean=/^(Synced:|Already in sync|Sync finished)/.test(result);
    if(clean)myVerify=/Final check code: ([a-f0-9]{8})/.exec(result)?.[1]??'';
    setStatus(clean?`Both devices verified the transfer. Exchanging final check… ${result}`:`Both devices verified the transfer. Keep cameras pointed for a moment. ${result}`);
    clearTimeout(timeout);
    linger=window.setTimeout(()=>finishMode(result),clean?15000:7000);
   }
   async function accept(raw:string){
    if(closed)return;
    if(advanced){
     const roleCode=role==='first'?'B':'A',peerHello=simultaneous?'SQ6C':`SQ3${roleCode}`;
     const h3=new RegExp(`^${peerHello}\\|([a-f0-9]{16})\\|z3[a-f0-9]{8}\\|(\\d{1,3})$`).exec(raw);
     if(h3&&h3[1]!==id){
      if(!paired){
       peer=h3[1];remoteLimit=Math.max(1,Number(h3[2]));
       try{outgoing=visualFrames(await packSoundNote(meta??note,true),id);modules=Math.max(...outgoing.frames.slice(0,Math.min(outgoing.frames.length,2)).map(frame=>QRCode.create(frame,{errorCorrectionLevel:'M'}).modules.size));}
       catch{fail('Could not prepare Take Turns. No changes made.');return;}
       paired=true;proto=3;pairedAt=performance.now();
       setStatus(simultaneous?'Connected. Both devices are showing and scanning codes.':role==='first'?'Turn 1: showing your note.':'Turn 1: scan the first device.');
      }else if(peer===h3[1])remoteLimit=Math.max(1,Number(h3[2]));
      return;
     }
     if(!simultaneous&&!paired&&raw.startsWith(`SQ3${roleCode}|`)&&!raw.includes('|z3')){
      setStatus('Update both devices to use Take Turns with deletion sync. No changes made.');return;
     }
     if(!paired)return;
     if(raw.startsWith(`SQ5G|${peer}|${id}|`)){
      const fields=raw.split('|'),side=Number(fields[3]),missing=Number(fields[4]),seq=Number(fields[5]);
      if(Number.isSafeInteger(seq)&&seq>peerFeedback&&Number.isSafeInteger(side)&&side>=1){
       peerFeedback=seq;lastGridRequest=performance.now();peerSide=Math.min(viewportLimit(),side);
       latestMissing=Number.isInteger(missing)&&missing>=0&&missing<outgoing.frames.length?missing:-1;
      }
      return;
     }
    }
    const h=advanced?null:mixed?/^SQ1H\|([a-f0-9]{16})$/.exec(raw):/^SQ2H\|([a-f0-9]{16})\|([a-f0-9]{24})?\|([a-f0-9]{24})?\|([a-f0-9]{64})?(?:\|(z[12])([a-f0-9]{8}))?$/.exec(raw);
    if(h){
     if(!paired&&!selecting&&h[1]!==id){
      selecting=true;peer=h[1];remoteId=turns?'':(h[2]??'');
      const remote:PairOffer={id:remoteId,expected:h[3]??'',marker:h[4]??''};
      const choice=chooseDelta(offer,remote,baseline,note);
      if(!mixed&&h[h.length-1]===noteCode&&h[h.length-2]==='z1'){
       sameNote=true;paired=true;setStatus('Already in sync. Nothing to send.');
       setTimeout(()=>{if(!closed)finishMode('Already in sync. No lines changed.');},4000);return;
      }
      try{proto=!mixed?(h[h.length-2]==='z2'?2:h[h.length-2]==='z1'?1:0):0;peerZ=proto>=1;
       sendText=choice.mode==='full'?(proto===2&&meta?meta:choice.note):choice.note;
       if(choice.mode==='delta'||peerZ){const wire=await packSoundNote(sendText,peerZ);if(closed)return;outgoing=visualFrames(wire,id);}
       if(choice.mode==='full'&&summaryMode&&proto<2){outgoing=visualFrames(summaryText(),id);}
       paired=true;pairedAt=performance.now();reportAt=performance.now();setStatus(turns?(role==='first'?'Turn 1: showing your note.':'Turn 1: scan the first device.'):(choice.mode==='delta'?'Same device verified. Sending only new lines.':'Paired. Sending a full copy.'));
      }catch{fail('Could not prepare Camera Sync. Nothing merged.');}
     }else if(paired&&h[1]===peer&&incoming.count===0&&!peerAck){
      const want=h[h.length-2]==='z2'?2:h[h.length-2]==='z1'?1:0;
      if(want>proto){proto=want;peerZ=want>=1;
       const useMeta=want===2&&meta;
       const nextText=useMeta?meta:sendText;
       if(nextText!==sendText||useMeta){sendText=nextText;try{const wire=await packSoundNote(sendText,peerZ);if(closed)return;outgoing=visualFrames(wire,id);pos=0;}catch{/* keep previous payload */}}
      }
     }
     return;
    }
    if(!paired)return;
    if(grid&&!advanced&&raw.startsWith(`SQ2P|${peer}|${id}|`)){const fields=raw.split('|'),n=Number(fields[3]),missing=Number(fields[4]);if(Number.isInteger(missing)&&missing>=0&&missing<outgoing.frames.length)requested=missing;else requested=-1;if(Number.isInteger(n)&&n>lastReport&&n<=outgoing.frames.length){lastReport=n;reportAt=performance.now();}return;}
    if(raw.startsWith(`SQ4V|${peer}|${id}|`)){const code=raw.split('|')[3]||'';if(code&&myVerify&&!verifyDone){verifyDone=true;clearTimeout(linger);const msg=code===myVerify?`Verified identical: both devices hold the same note. ${result}`:`Notes differ after sync. Compare the final check codes. You can undo the last sync if needed. ${result}`;setStatus(msg);linger=window.setTimeout(()=>finishMode(msg),6000);}return;}
    if(raw===`SQ1A|${peer}|${id}|${outgoing.digest}`){peerAck=true;reportAt=performance.now();
     if(summaryMode&&phase===1&&pendingOut){phase=2;peerAck=false;pos=0;outgoing=pendingOut;setStatus('Set check done. Sending the lines the other device lacks…');return;}
     if(turns&&role==='first'&&incomingText===undefined)setStatus('Turn 2: scan the other device.');finish();return;}
    if(decoding||incomingText!==undefined)return;
    if(turns&&role==='first'&&!peerAck)return;
    if(advanced&&proto!==3)return;
    const dm=/^SQ1D\|[a-f\d]{16}\|([a-f\d]{8})\|/.exec(raw);if(dm&&doneDigests.has(dm[1]))return;
    const part=incoming.add(raw,peer);if(!part)return;
    const now=performance.now();if(!firstAt)firstAt=now;seenAt=now;
    const gap=incoming.count>1?(seenAt-firstAt)/(incoming.count-1):0;
    setProgress({count:incoming.count,total:incoming.total,eta:Math.ceil((incoming.total-incoming.count)*gap/1000)});
    if(part.text!==undefined){decoding=true;try{const text=await unpackSoundNote(part.text);if(closed)return;
     if(summaryMode&&phase===1&&text.startsWith('SQ2M1:')){
      incomingDigest=part.digest;doneDigests.add(part.digest);
      const bytes=Uint8Array.from(atob(text.slice(6).replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
      const peerHashes=new Set<number>();for(let i=0;i+3<bytes.length;i+=4)peerHashes.add((bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16|bytes[i+3]<<24)>>>0);
      const missing=noteLines.filter(l=>!peerHashes.has(lineHash(l)));
      pendingOut=visualFrames(missing.length?await packSoundNote(missing.join('\n'),peerZ):'SQ2E|0',id);
      incoming=new VisualReceive();firstAt=0;seenAt=0;
      setStatus(`Set check done. ${missing.length} ${missing.length===1?'line':'lines'} to send once the other device confirms…`);
      return;
     }
     incomingText=text==='SQ2E|0'?'':text;incomingDigest=part.digest;reportAt=performance.now();setStatus(turns&&role==='second'?'Turn 2: showing your note.':'Incoming note verified. Waiting for the other device to verify yours…');finish();}catch{fail('Could not verify the scanned note. Nothing merged.');}finally{decoding=false;}}
   }
   let wasLocked=false,noReadSince=performance.now();
   const guide=(found:boolean,position?:{x:number;y:number;size:number})=>{
    const now=performance.now();
    if(found){noReadSince=0;
     if(position){const dx=position.x-.5,dy=position.y-.5,locked=Math.abs(dx)<.15&&Math.abs(dy)<.15&&position.size>.28;
      const hint=position.size<.24?'Move closer':Math.abs(dx)>.18?(dx>0?'Move left':'Move right'):Math.abs(dy)>.18?(dy>0?'Move up':'Move down'):locked?'Locked':'Nearly there';
      if(locked&&!wasLocked){try{navigator.vibrate?.(30);}catch{/* optional */}}
      wasLocked=locked;setAim(old=>old.hint===hint&&old.locked===locked?old:{hint,locked});return;}}
    if(!found){if(!noReadSince)noReadSince=now;if(now-noReadSince>4000)setAim(old=>old.hint.startsWith('Centre')?old:{hint:'Centre the square code in the frame. Laying the phones face to face can help.',locked:false});wasLocked=false;}
   };
   scan=window.setInterval(async()=>{
    if(closed||reading||view.readyState<2||!view.videoWidth)return;
    reading=true;try{const scanSide=fit.side;const before=incoming.count;const r=adaptiveRead?await adaptiveRead(view,scanSide):multiple?await multiple(view):await single(view).then(x=>({...x,codes:[x.found,x.extra].filter((c):c is string=>!!c)}));if(closed)return;
     guide(r.codes.length>0,(r as {position?:{x:number;y:number;size:number}}).position);
     for(const code of r.codes)await accept(code);
     if(advanced&&paired&&incomingText===undefined&&r.codes.some(code=>code.startsWith(`SQ1D|${peer}|`))){
      const signature=r.codes.filter(code=>code.startsWith(`SQ1D|${peer}|`)).sort().join(' ');
      if(signature!==peerFrame){peerFrame=signature;fit.observe(scanSide,incoming.count-before,r.frame,performance.now(),Math.min(remoteLimit,Math.floor(Math.sqrt(Math.max(1,incoming.total-incoming.count)))));}
     }
     if(advanced&&fit.side!==1){const detail=`${fit.side*fit.side} QR target · ${r.codes.length} read`;if(lastQuality!==detail){lastQuality=detail;setScanInfo(detail);}}
     if(r.codes.length||r.frame%3===1)setScanInfo(`${r.frame} frames · ${r.method} · ${r.codes.length?r.codes.length+' QR read this frame':'no readable QR yet'}`);
     if(seenAt&&performance.now()-seenAt>2200)setProgress(old=>old.eta?{...old,eta:0}:old);
    }catch{setScanInfo('Camera is open but frames could not be read.');}finally{reading=false;}
   },190);
   streamRef.current=stream;
   if(torch)try{const track=stream.getVideoTracks()[0] as MediaStreamTrack&{applyConstraints:(c:object)=>Promise<void>};void track.applyConstraints({advanced:[{torch:true}]}).catch(()=>setStatus('Torch is unavailable on this device.'));}catch{/* optional */}
   show();clock=window.setInterval(show,grid?680:480);
   timeout=window.setTimeout(()=>fail('Camera Sync timed out. Nothing merged. Try again, Sound or .txt.'),Math.min(20*60_000,Math.max(advanced?180_000:90_000,outgoing.frames.length*720+45_000)));
   setStatus('Looking for the other device’s QR…');
  }catch{fail('Could not open the camera. Check site camera permission, or use Sound or .txt.');}
 }
 return <section className="camera-sync" aria-label="Camera sync">
  <p>{simultaneous?'Choose Colour Grid on both devices, then start both. Each screen shows coloured codes while its camera scans the other. The grid grows on clean scans and shrinks if the connection struggles.':colour?'Colour Boost packs two chunks into each code using coloured squares. The plain black-and-white reading still works, so older versions can scan it at half speed.':turns?'Choose Show First on one device and Scan First on the other. Keep cameras aimed at each other for short receipt and repair codes. Only one device displays note data at a time. The roles switch automatically once the first note verifies. It starts with one code and adds readable codes as the scan improves.':grid?'Select Camera ×4 on both devices and aim at the whole grid. It falls back to fewer codes when the other device stops making progress. Smaller codes may scan worse on phones.':mixed?'Choose Mixed on both devices. Camera and sound run in parallel; the first complete transfer merges once. Both camera and microphone permissions may be requested.':'On both devices, open Camera Sync and point each camera at the other screen.'} The QR changes in place; the screen does not flash. Anyone nearby who scans or records a transfer could read the note. On current versions, latest edits and deletions win on both devices.</p>
  <div className="row wrap">{turns?<><button disabled={active||!navigator.mediaDevices?.getUserMedia} onClick={()=>void start('first')}>SHOW FIRST</button><button disabled={active||!navigator.mediaDevices?.getUserMedia} onClick={()=>void start('second')}>SCAN FIRST</button></>:<button disabled={active||!navigator.mediaDevices?.getUserMedia} onClick={()=>void start()}>{simultaneous?'START COLOUR GRID':mixed?'START MIXED SYNC':'START CAMERA SYNC'}</button>}<label><input type="checkbox" checked={rear} disabled={active} onChange={e=>setRear(e.target.checked)}/> Try rear camera</label></div>
  {!mixed&&!turns&&hasPair&&<label><input type="checkbox" checked={same} disabled={active} onChange={e=>setSame(e.target.checked)}/> Same device as last time? Try sending only new lines.</label>}
  {!navigator.mediaDevices?.getUserMedia&&<p>Camera access is unavailable here. Use Sound or .txt instead.</p>}
  <dialog ref={screen} className="camera-full" aria-label="Camera Sync full screen" onCancel={e=>{e.preventDefault();run.current?.stop();setActive(false);setStatus('Camera stopped.');}}>
    <div className="camera-full-tools"><button className="secondary" onClick={()=>{run.current?.stop();setActive(false);setStatus('Camera stopped.');}}>{mixed?'STOP SYNC':'STOP CAMERA'}</button><button className="secondary" aria-pressed={torch} onClick={()=>setTorch(t=>{const next=!t;try{const track=streamRef.current?.getVideoTracks()[0] as (MediaStreamTrack&{applyConstraints:(c:object)=>Promise<void>})|undefined;void track?.applyConstraints({advanced:[{torch:next}]}).catch(()=>setStatus('Torch is unavailable on this device.'));}catch{/* optional */}return next;})}>TORCH</button><button className="secondary" aria-pressed={preview} onClick={()=>setPreview(!preview)}>{preview?'HIDE PREVIEW':'SHOW PREVIEW'}</button><button className="secondary" aria-pressed={compact} onClick={()=>setCompact(!compact)}>{compact?'LARGER QR':'SMALLER QR'}</button></div>
    <div className="camera-full-code" ref={codeArea}><div className="camera-qr-size" style={{width:qrSize,height:qrSize}}><canvas ref={qr} aria-label="Outgoing QR code"/>{advanced&&<div ref={mosaic} hidden className="camera-adaptive-grid" aria-label="Adaptive QR grid"/>}{grid&&!advanced&&[0,1,2,3].map(i=><canvas key={i} ref={el=>{tiles.current[i]=el;}} aria-label={`Outgoing QR tile ${i+1}`}/>)}</div><video className={preview?'camera-visible':'camera-hidden'} muted playsInline autoPlay ref={video} aria-label="Camera preview"/>
    {preview&&<div className={aim.locked?'camera-aim locked':'camera-aim'} aria-hidden="true"><div className="camera-aim-box"/></div>}</div>
    <div className="camera-full-status"><progress aria-label="Camera sync progress" max={Math.max(progress.total,1)} value={progress.total?progress.count:undefined}/>
    {scanInfo&&<p className="meta">{scanInfo}</p>}
    {mixed&&<p className="meta">Sound: {audioInfo||'Opening microphone…'} {audioProgress.send&&audioProgress.receive?` · ${audioProgress.send.n+audioProgress.receive.n}/${audioProgress.send.t+audioProgress.receive.t} chunks`:''}{audioQuality!==undefined?` · ${audioQuality}% first pass`:''}</p>}
    {aim.hint&&<p className="meta" role="status">{aim.hint}</p>}<p className="meta" role="status">{status}{progress.total>0&&<> · {progress.count}/{progress.total} chunks{progress.eta>0?` · About ${progress.eta} sec incoming`:''}</>}</p></div>
  </dialog>
  {!active&&status&&<p className="notice" role="status">{status}{status.includes('Synced:')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
