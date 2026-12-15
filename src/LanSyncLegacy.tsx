import {compactDescription,expandDescription} from './lan-compact';
import {syncSound} from './sound';
import {pairedChunkBytes} from './sound-protocol';
import {useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {visualFrames,VisualReceive,visualId} from './visual-protocol';
const prefix='SOUPLAN1:', zipped='SOUPLAN2:', slim='SOUPLAN3:';
const limit=360_000, step=8192;
async function encode(x:RTCSessionDescriptionInit){
 const compact=compactDescription(x);if(compact)return compact;
 const raw=JSON.stringify(x), plain=prefix+btoa(raw);
 if(!('CompressionStream' in globalThis))return plain;
 try{const data=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());const short=zipped+btoa(String.fromCharCode(...data));return short.length<plain.length?short:plain;}catch{return plain;}
}
async function decode(raw:string,type:'offer'|'answer'):Promise<RTCSessionDescriptionInit>{
 const s=raw.trim();if(s.startsWith(slim)&&s.length<1800)return expandDescription(s,type);if((!s.startsWith(prefix)&&!s.startsWith(zipped))||s.length>32000)throw new Error('Invalid pairing code');
 let rawJson=atob(s.slice(prefix.length));
 if(s.startsWith(zipped)){
  const bytes=Uint8Array.from(rawJson,c=>c.charCodeAt(0)),reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const dec=new TextDecoder('utf-8',{fatal:true});let n=0;rawJson='';
  try{while(true){const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>32000)throw new Error('Pairing code too large');rawJson+=dec.decode(r.value,{stream:true});}rawJson+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 }
 const d=JSON.parse(rawJson);if(d?.type!==type||typeof d.sdp!=='string'||!d.sdp.includes('a=fingerprint:')||!d.sdp.includes('m=application'))throw new Error('Invalid pairing code');
 return {type,sdp:d.sdp};
}
async function gather(pc:RTCPeerConnection){
 if(pc.iceGatheringState==='complete')return;
 await new Promise<void>(yes=>{const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);yes();};const check=()=>{if(pc.iceGatheringState==='complete')done();};const timer=setTimeout(done,4000);pc.addEventListener('icegatheringstatechange',check);});
}
export default function LanSync({note,meta,complete,undo}:{note:string;meta?:string;complete:(note:string)=>string;undo:()=>boolean}){
 const peer=useRef<RTCPeerConnection|null>(null),cam=useRef<MediaStream|null>(null),video=useRef<HTMLVideoElement>(null),scan=useRef<number|undefined>(undefined),timer=useRef<number|undefined>(undefined);
 const acoustic=useRef<{stop:()=>void;ready:Promise<void>}|null>(null);
 const [audioMode,setAudioMode]=useState<'play'|'listen'|''>(''),[audioProgress,setAudioProgress]=useState({done:0,total:0});
 function stopAudio(){acoustic.current?.stop();acoustic.current=null;setAudioMode('');}
 const [handling,setHandling]=useState(false),[showReply,setShowReply]=useState(false);
 const [mode,setMode]=useState<'idle'|'offer'|'answer'|'linked'>('idle'),[input,setInput]=useState(''),[code,setCode]=useState(''),[qr,setQr]=useState(''),[status,setStatus]=useState(''),[scanning,setScanning]=useState(false),[scanInfo,setScanInfo]=useState(''),[progress,setProgress]=useState({n:0,total:0});
 function endScan(){clearInterval(scan.current);cam.current?.getTracks().forEach(t=>t.stop());cam.current=null;if(video.current)video.current.srcObject=null;setScanning(false);}
 function clear(){clearTimeout(timer.current);peer.current?.close();peer.current=null;endScan();stopAudio();}
 useEffect(()=>()=>{clearTimeout(timer.current);clearInterval(scan.current);cam.current?.getTracks().forEach(t=>t.stop());peer.current?.close();peer.current=null;acoustic.current?.stop();},[]);
 useEffect(()=>{
  let alive=true, pos=0, busy=false;setQr('');if(!code)return;
  const frames=code.length>300?visualFrames(code,visualId()).frames.map(frame=>frame.replace(/^SQ1D/,'SL1D')):[code];
  const show=()=>{if(busy)return;busy=true;void QRCode.toDataURL(frames[pos++%frames.length],{width:680,margin:4,errorCorrectionLevel:'M'}).then(v=>{if(alive)setQr(v);}).catch(()=>{}).finally(()=>{busy=false;});};
  show();const timer=frames.length>1?setInterval(show,620):undefined;
  return()=>{alive=false;clearInterval(timer);};
 },[code]);
 async function scanCode(){
  try{endScan();setScanInfo('Opening camera…');const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});if(!video.current){stream.getTracks().forEach(t=>t.stop());return;}
   cam.current=stream;video.current.srcObject=stream;setScanning(true);await video.current.play();const {qrScanner}=await import('./qr-scan');if(cam.current!==stream)return;const decodeFrame=qrScanner();let busy=false,peerId='';const parts=new VisualReceive();
   scan.current=window.setInterval(async()=>{const v=video.current;if(busy||cam.current!==stream||!v?.videoWidth)return;busy=true;try{const {frame,method,found:detected}=await decodeFrame(v);if(cam.current!==stream)return;
    let found=detected;
    const piece=/^SL1D\|([a-f0-9]{16})\|/.exec(found??'');
    if(piece){if(!peerId)peerId=piece[1];const part=parts.add(found!.replace(/^SL1D/,'SQ1D'),peerId);
     if(!part?.text){setScanInfo(`${frame} frames · ${method} · Pairing QR ${parts.count}/${parts.total||'?'} parts`);return;}found=part.text;
    }
    if(found?.startsWith(prefix)||found?.startsWith(zipped)||found?.startsWith(slim)){setInput(found);endScan();setScanInfo(`${frame} frames · ${method} · Wi-Fi QR read`);setStatus('Code scanned. Continuing automatically…');}
    else if(found||frame%3===1)setScanInfo(`${frame} frames · ${method} · ${found?'QR read, but not a Soup Notes Wi-Fi code':'no readable QR yet'}`);
   }catch{setScanInfo('Camera is open but frames could not be read. Paste the code instead.');}finally{busy=false;}},210);
  }catch{endScan();setScanInfo('');setStatus('Camera unavailable. Paste the pairing code instead.');}
 }
 function wifiSound(role:'play'|'listen'){
  if(acoustic.current)return;
  endScan();setAudioMode(role);setAudioProgress({done:0,total:0});
  const progress=(done:number,total:number)=>setAudioProgress({done,total});
  const fail=()=>{stopAudio();setStatus('Could not exchange the Wi-Fi code over sound. Use QR or paste instead.');};
  try{
   const payload=role==='listen'?'':(code.startsWith(slim)?'SLC':code.startsWith(zipped)?'SLZ':'SLP')+code.slice(prefix.length);
   acoustic.current=syncSound(payload,msg=>setStatus(msg),(dir,done,total)=>{if(dir===(role==='listen'?'receive':'send'))progress(done,total);},raw=>{
    stopAudio();if(role==='play'){setStatus('Pairing code received by the other device.');return;}
    const kind=raw.slice(0,3);if(!['SLC','SLZ','SLP'].includes(kind)){setStatus('Heard sound, but not a Wi-Fi pairing code.');return;}
    setInput((kind==='SLC'?slim:kind==='SLZ'?zipped:prefix)+raw.slice(3));setStatus('Wi-Fi code received. Continuing automatically…');
   },fail,false,'high',undefined,undefined,undefined,true);
   setStatus(role==='play'?'Pairing with the listening device…':'Listening. On the other device, tap Play Code.');
   void acoustic.current.ready.catch(fail);
  }catch{fail();}
 }
 function connect(channel:RTCDataChannel,pc:RTCPeerConnection){
  const encoder=new TextEncoder(),plainBytes=encoder.encode(note),metaBytes=meta===undefined?undefined:encoder.encode(meta);
  const parts:Uint8Array<ArrayBuffer>[]=[];
  let expected=-1,received=0,remote='',remoteDone=false,ack=false,finished=false,peerV=0,opened=false,sent=false;
  channel.binaryType='arraybuffer';
  function fail(msg:string){if(peer.current!==pc)return;clear();setMode('idle');setCode('');setStatus(msg);}
  function maybeSend(){if(sent||!opened||!peerV)return;sent=true;const outgoing=peerV===3&&metaBytes?metaBytes:plainBytes;for(let i=0;i<outgoing.length;i+=step)channel.send(outgoing.slice(i,i+step));channel.send('end');}
  function done(){if(finished||!remoteDone||!ack)return;finished=true;clearTimeout(timer.current);setStatus(remote?complete(remote):'Local sync finished. No incoming lines.');}
  channel.onopen=()=>{if(peer.current!==pc)return;clearTimeout(timer.current);timer.current=window.setTimeout(()=>{if(!finished)fail('Local transfer timed out. No changes made.');},30000);try{setMode('linked');setCode('');endScan();setStatus('Direct connection open. Exchanging notes…');channel.send(JSON.stringify({size:plainBytes.length,...(metaBytes&&metaBytes.length<=limit?{v:3,metaSize:metaBytes.length}:{})}));opened=true;maybeSend();}catch{fail('Could not send the note. No changes made.');}};
  channel.onclose=()=>{if(!finished)fail('Local connection closed before confirmation. No changes made.');};
  channel.onerror=()=>{if(!finished)fail('Local transfer failed. No changes made.');};
  channel.onmessage=({data})=>{if(finished||peer.current!==pc)return;try{
   if(data==='ack'){ack=true;done();return;}
   if(data==='end'&&expected>=0&&received===expected&&!remoteDone){const joined=new Uint8Array(received);let at=0;for(const part of parts){joined.set(part,at);at+=part.length;}remote=new TextDecoder('utf-8',{fatal:true}).decode(joined);remoteDone=true;channel.send('ack');done();return;}
   if(typeof data==='string'&&expected<0){const {size,v,metaSize}=JSON.parse(data);if(!Number.isInteger(size)||size<0||size>limit)throw new Error('Invalid size');peerV=v===3&&metaBytes&&metaBytes.length<=limit?3:1;expected=peerV===3?metaSize:size;if(!Number.isInteger(expected)||expected<0||expected>limit)throw new Error('Invalid metadata size');setProgress({n:0,total:expected});maybeSend();return;}
   if(data instanceof ArrayBuffer&&expected>=0&&!remoteDone&&data.byteLength>0&&data.byteLength<=step&&received+data.byteLength<=expected){parts.push(new Uint8Array(data));received+=data.byteLength;setProgress({n:received,total:expected});return;}
   throw new Error('Invalid packet');
  }catch{fail('Invalid transfer data. No changes made.');}};
 }
 function create(){clear();setCode('');setProgress({n:0,total:0});const pc=new RTCPeerConnection({iceServers:[]});peer.current=pc;timer.current=window.setTimeout(()=>{if(peer.current!==pc)return;clear();setMode('idle');setCode('');setStatus('Could not connect directly. Ensure both devices are on the same network and it permits device-to-device traffic.');},8*60_000);return pc;}
 async function offer(){try{setInput('');setShowReply(false);setMode('offer');setStatus('Preparing a direct pairing code…');const pc=create();connect(pc.createDataChannel('soup-notes'),pc);await pc.setLocalDescription(await pc.createOffer());await gather(pc);if(peer.current===pc&&pc.localDescription){setCode(await encode(pc.localDescription.toJSON()));setStatus('Show this code to the other device.');}}catch{clear();setMode('idle');setStatus('This browser could not start a direct connection.');}}
 async function answer(raw:string){try{const offer=await decode(raw,'offer'),pc=create();pc.ondatachannel=e=>connect(e.channel,pc);await pc.setRemoteDescription(offer);await pc.setLocalDescription(await pc.createAnswer());await gather(pc);if(peer.current===pc&&pc.localDescription){setCode(await encode(pc.localDescription.toJSON()));setStatus('Show this reply code to the device that started sync.');}}catch{clear();setStatus('Could not read that offer. Ask the other device to create a fresh one.');}}
 async function applyReply(raw:string){try{const pc=peer.current;if(!pc)throw new Error('No offer');await pc.setRemoteDescription(await decode(raw,'answer'));setStatus('Connecting over the local network…');}catch{setStatus('Could not read that reply. Check that it belongs to this offer.');}}
 useEffect(()=>{
  if(handling||!input.trim()||mode==='idle'||mode==='linked'||(mode==='offer'&&!code)||(mode==='answer'&&code))return;
  const token=window.setTimeout(()=>{
   setHandling(true);
   void (mode==='offer'?applyReply(input):answer(input)).finally(()=>{setInput('');setHandling(false);});
  },250);
  return()=>clearTimeout(token);
 // Pairing is only armed after an explicit Create or Join tap.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[mode,input,code,handling]);
 const showCode=!!code&&(mode==='answer'||mode==='offer'&&!showReply);
 const receiveCode=mode==='answer'&&!code||mode==='offer'&&showReply;
 const heading=mode==='idle'?'Sync over Wi-Fi':mode==='linked'?'Transfer':mode==='answer'?(code?'Show your reply':'Scan the first device’s code'):(showReply?'Scan the reply':'Show this code');
 return <section className="camera-sync" aria-label="Local Wi-Fi Sync"><h3>{heading}</h3>
 {mode==='idle'&&<><p>Put both devices on the same Wi-Fi or hotspot. Start on one device and join on the other. No server or relay is used. This is same-network Wi-Fi, not Wi-Fi Direct. Only share codes with your intended device.</p><div className="row wrap"><button aria-label="CREATE OFFER" onClick={()=>void offer()} disabled={typeof RTCPeerConnection==='undefined'}>START ON THIS DEVICE</button><button aria-label="JOIN WITH OFFER" className="secondary" onClick={()=>{setMode('answer');setInput('');setStatus('Scan the code shown on the first device.');}}>JOIN FROM THIS DEVICE</button></div></>}
 {receiveCode&&<><button className="secondary" disabled={scanning||!navigator.mediaDevices?.getUserMedia} onClick={()=>void scanCode()}>SCAN CODE</button><button className="secondary" disabled={!!audioMode||!navigator.mediaDevices?.getUserMedia} onClick={()=>wifiSound('listen')}>LISTEN FOR CODE</button><details><summary>Paste a pairing code instead</summary><label>{mode==='offer'?'REPLY CODE':'OFFER CODE'}<textarea value={input} onChange={e=>setInput(e.target.value)} maxLength={32000}/></label></details></>}
 {scanInfo&&scanning&&<p className="meta">{scanInfo}</p>}<video className="local-preview" ref={video} hidden={!scanning} playsInline muted autoPlay/>{scanning&&<button className="secondary" onClick={endScan}>STOP SCANNING</button>}
 {showCode&&<>{qr?<figure><img src={qr} alt="Local connection pairing QR"/>{code.length>300&&<figcaption>Keep the other device pointed here while the QR cycles through its parts.</figcaption>}</figure>:<p className="meta">If no QR appears, share the text code below.</p>}<div className="row wrap"><button className="secondary" disabled={!!audioMode} onClick={()=>wifiSound('play')}>PLAY CODE</button><span className="meta">Brief audible controls, quiet data first · about {Math.ceil((Math.ceil((code.length-6)/pairedChunkBytes)*9+20)/5)*5} sec for this code before retries.</span></div><details><summary>Share the text code instead</summary><label>YOUR PAIRING CODE<textarea value={code} readOnly onFocus={e=>e.target.select()}/></label><button className="secondary" onClick={()=>void navigator.clipboard?.writeText(code).then(()=>setStatus('Pairing code copied.'),()=>setStatus('Select and copy the code above.'))}>COPY CODE</button></details></>}
 {mode==='offer'&&code&&!showReply&&<button onClick={()=>{setShowReply(true);setInput('');setStatus('Scan the reply shown on the other device.');}}>READY TO SCAN THE REPLY</button>}
 {mode==='offer'&&showReply&&<button className="secondary" onClick={()=>{endScan();setShowReply(false);setStatus('Showing your code again.');}}>SHOW MY CODE AGAIN</button>}
 {audioMode&&<div><progress aria-label="Sound pairing progress" max={Math.max(audioProgress.total,1)} value={audioProgress.total?audioProgress.done:undefined}/><button className="secondary" onClick={()=>{stopAudio();setStatus('Sound pairing stopped.');}}>STOP SOUND</button></div>}
 {mode==='linked'&&progress.total>0&&<><progress aria-label="Incoming Wi-Fi transfer" max={progress.total} value={progress.n}/><p className="meta">Received {progress.n}/{progress.total} bytes.</p></>}
 {mode!=='idle'&&<button className="secondary" onClick={()=>{clear();setMode('idle');setCode('');setInput('');setStatus('Connection closed.');}}>CLOSE CONNECTION</button>}
 {status&&<p className="notice" role="status">{status}{status.startsWith('Synced:')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
