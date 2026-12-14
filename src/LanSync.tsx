import {useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
const prefix='SOUPLAN1:';
const limit=360_000, step=8192;
const encode=(x:RTCSessionDescriptionInit)=>prefix+btoa(JSON.stringify(x));
function decode(raw:string,type:'offer'|'answer'):RTCSessionDescriptionInit{
 const s=raw.trim();if(!s.startsWith(prefix)||s.length>32000)throw new Error('Invalid pairing code');
 const d=JSON.parse(atob(s.slice(prefix.length)));if(d?.type!==type||typeof d.sdp!=='string'||!d.sdp.includes('a=fingerprint:')||!d.sdp.includes('m=application'))throw new Error('Invalid pairing code');
 return {type,sdp:d.sdp};
}
async function gather(pc:RTCPeerConnection){
 if(pc.iceGatheringState==='complete')return;
 await new Promise<void>(yes=>{const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);yes();};const check=()=>{if(pc.iceGatheringState==='complete')done();};const timer=setTimeout(done,4000);pc.addEventListener('icegatheringstatechange',check);});
}
export default function LanSync({note,complete,undo}:{note:string;complete:(note:string)=>string;undo:()=>boolean}){
 const peer=useRef<RTCPeerConnection|null>(null),cam=useRef<MediaStream|null>(null),video=useRef<HTMLVideoElement>(null),scan=useRef<number|undefined>(undefined),timer=useRef<number|undefined>(undefined);
 const [mode,setMode]=useState<'idle'|'offer'|'answer'|'linked'>('idle'),[input,setInput]=useState(''),[code,setCode]=useState(''),[qr,setQr]=useState(''),[status,setStatus]=useState(''),[scanning,setScanning]=useState(false),[progress,setProgress]=useState({n:0,total:0});
 function endScan(){clearInterval(scan.current);cam.current?.getTracks().forEach(t=>t.stop());cam.current=null;if(video.current)video.current.srcObject=null;setScanning(false);}
 function clear(){clearTimeout(timer.current);peer.current?.close();peer.current=null;endScan();}
 useEffect(()=>()=>{clearTimeout(timer.current);clearInterval(scan.current);cam.current?.getTracks().forEach(t=>t.stop());peer.current?.close();peer.current=null;},[]);
 useEffect(()=>{let alive=true;setQr('');if(code)void QRCode.toDataURL(code,{width:420,margin:4,errorCorrectionLevel:'L'}).then(v=>{if(alive)setQr(v);}).catch(()=>{});return()=>{alive=false;};},[code]);
 async function scanCode(){try{endScan();const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});if(!video.current){stream.getTracks().forEach(t=>t.stop());return;}cam.current=stream;video.current.srcObject=stream;setScanning(true);await video.current.play();const {default:jsQR}=await import('jsqr');if(cam.current!==stream)return;const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('No canvas');scan.current=window.setInterval(()=>{const v=video.current;if(!v?.videoWidth)return;const w=Math.min(1000,v.videoWidth);canvas.width=w;canvas.height=Math.round(v.videoHeight*w/v.videoWidth);ctx.drawImage(v,0,0,canvas.width,canvas.height);const img=ctx.getImageData(0,0,canvas.width,canvas.height);const found=jsQR(img.data,img.width,img.height)?.data;if(found?.startsWith(prefix)){setInput(found);endScan();setStatus('Code scanned. Continue below.');}},240);}catch{endScan();setStatus('Camera unavailable. Paste the pairing code instead.');}}
 function connect(channel:RTCDataChannel,pc:RTCPeerConnection){
  const outgoing=new TextEncoder().encode(note),parts:Uint8Array<ArrayBuffer>[]=[];
  let expected=-1,received=0,remote='',remoteDone=false,ack=false,finished=false;
  channel.binaryType='arraybuffer';
  function fail(msg:string){if(peer.current!==pc)return;clear();setMode('idle');setCode('');setStatus(msg);}
  function done(){if(finished||!remoteDone||!ack)return;finished=true;clearTimeout(timer.current);setStatus(remote?complete(remote):'Local sync finished. No incoming lines.');}
  channel.onopen=()=>{if(peer.current!==pc)return;clearTimeout(timer.current);timer.current=window.setTimeout(()=>{if(!finished)fail('Local transfer timed out. No changes made.');},30000);try{setMode('linked');setCode('');endScan();setStatus('Direct connection open. Exchanging notes…');channel.send(JSON.stringify({size:outgoing.length}));for(let i=0;i<outgoing.length;i+=step)channel.send(outgoing.slice(i,i+step));channel.send('end');}catch{fail('Could not send the note. No changes made.');}};
  channel.onclose=()=>{if(!finished)fail('Local connection closed before confirmation. No changes made.');};
  channel.onerror=()=>{if(!finished)fail('Local transfer failed. No changes made.');};
  channel.onmessage=({data})=>{if(finished||peer.current!==pc)return;try{
   if(data==='ack'){ack=true;done();return;}
   if(data==='end'&&expected>=0&&received===expected&&!remoteDone){const joined=new Uint8Array(received);let at=0;for(const part of parts){joined.set(part,at);at+=part.length;}remote=new TextDecoder('utf-8',{fatal:true}).decode(joined);remoteDone=true;channel.send('ack');done();return;}
   if(typeof data==='string'&&expected<0){const {size}=JSON.parse(data);if(!Number.isInteger(size)||size<0||size>limit)throw new Error('Invalid size');expected=size;setProgress({n:0,total:size});return;}
   if(data instanceof ArrayBuffer&&expected>=0&&!remoteDone&&data.byteLength>0&&data.byteLength<=step&&received+data.byteLength<=expected){parts.push(new Uint8Array(data));received+=data.byteLength;setProgress({n:received,total:expected});return;}
   throw new Error('Invalid packet');
  }catch{fail('Invalid transfer data. No changes made.');}};
 }
 function create(){clear();setCode('');setProgress({n:0,total:0});const pc=new RTCPeerConnection({iceServers:[]});peer.current=pc;timer.current=window.setTimeout(()=>{if(peer.current!==pc)return;clear();setMode('idle');setCode('');setStatus('Could not connect directly. Ensure both devices are on the same network and it permits device-to-device traffic.');},180000);return pc;}
 async function offer(){try{setInput('');setMode('offer');setStatus('Preparing a direct pairing code…');const pc=create();connect(pc.createDataChannel('soup-notes'),pc);await pc.setLocalDescription(await pc.createOffer());await gather(pc);if(peer.current===pc&&pc.localDescription){setCode(encode(pc.localDescription.toJSON()));setStatus('Send this code to the other device, then paste or scan its reply.');}}catch{clear();setMode('idle');setStatus('This browser could not start a direct connection.');}}
 async function answer(){try{const offer=decode(input,'offer'),pc=create();pc.ondatachannel=e=>connect(e.channel,pc);await pc.setRemoteDescription(offer);await pc.setLocalDescription(await pc.createAnswer());await gather(pc);if(peer.current===pc&&pc.localDescription){setCode(encode(pc.localDescription.toJSON()));setStatus('Return this reply code to the device that created the offer.');}}catch{clear();setStatus('Could not read that offer. Ask the other device to create a fresh one.');}}
 async function applyReply(){try{const pc=peer.current;if(!pc)throw new Error('No offer');await pc.setRemoteDescription(decode(input,'answer'));setStatus('Connecting over the local network…');}catch{setStatus('Could not read that reply. Check that it belongs to this offer.');}}
 return <section className="camera-sync" aria-label="Local Wi-Fi Sync"><p>Connect both devices to the same Wi-Fi or hotspot. Exchange two pairing codes by QR or copy/paste. Notes travel directly between the devices; Soup Notes uses no signalling server or relay. Network isolation or browser restrictions can block the link. Only exchange codes with your intended device.</p>
 {mode==='idle'&&<div className="row wrap"><button onClick={()=>void offer()} disabled={typeof RTCPeerConnection==='undefined'}>CREATE OFFER</button><button className="secondary" onClick={()=>{setMode('answer');setInput('');setStatus('Scan or paste the offer from the other device.');}}>JOIN WITH OFFER</button></div>}
 {(mode==='offer'||mode==='answer')&&<><label>{mode==='offer'?'REPLY CODE':'OFFER CODE'}<textarea value={input} onChange={e=>setInput(e.target.value)} maxLength={32000}/></label><div className="row wrap"><button disabled={!input.trim()||(mode==='offer'&&!code)} onClick={()=>void (mode==='offer'?applyReply():answer())}>{mode==='offer'?'CONNECT WITH REPLY':'MAKE REPLY'}</button><button className="secondary" disabled={!navigator.mediaDevices?.getUserMedia} onClick={()=>void scanCode()}>SCAN CODE</button></div></>}
 <video className="local-preview" ref={video} hidden={!scanning} playsInline muted autoPlay/>{scanning&&<button className="secondary" onClick={endScan}>STOP SCANNING</button>}
 {code&&<><label>YOUR PAIRING CODE<textarea value={code} readOnly onFocus={e=>e.target.select()}/></label><button className="secondary" onClick={()=>void navigator.clipboard?.writeText(code).then(()=>setStatus('Pairing code copied.'),()=>setStatus('Select and copy the code above.'))}>COPY CODE</button>{qr?<figure><img src={qr} alt="Local connection pairing QR"/></figure>:<p className="meta">If no QR appears, use the text code above.</p>}</>}
 {mode==='linked'&&progress.total>0&&<><progress aria-label="Incoming Wi-Fi transfer" max={progress.total} value={progress.n}/><p className="meta">Received {progress.n}/{progress.total} bytes.</p></>}
 {mode!=='idle'&&<button className="secondary" onClick={()=>{clear();setMode('idle');setCode('');setInput('');setStatus('Connection closed.');}}>CLOSE CONNECTION</button>}
 {status&&<p className="notice" role="status">{status}{status.startsWith('Synced: added')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
